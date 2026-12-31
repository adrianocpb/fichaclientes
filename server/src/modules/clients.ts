import { Router } from 'express';
import { z } from 'zod';
import type { DB } from '../db/connection.js';
import { requireAdmin, type AuthUser } from '../lib/auth.js';
import { HttpError, badRequest, idParam, notFound } from '../lib/http.js';
import { normalizeName } from '../lib/names.js';
import { buildSummaries, loadIndicators, portfolioNps } from '../lib/summary.js';
import { nowIso, todayLocal } from '../lib/time.js';
import { carteiraWorkbook } from '../lib/export.js';
import { CHECKLIST, CHECKLIST_ITEMS } from '../lib/particularidades.js';
import { bool, optionalId, optionalText, requiredText, sentOnly } from '../lib/validation.js';
import { setClientGroup } from './groups.js';

export function logChange(
  db: DB,
  user: AuthUser | undefined,
  clientId: number,
  field: string,
  from: string | null,
  to: string | null,
  reason: string | null = null,
) {
  if ((from ?? '') === (to ?? '')) return;
  db.prepare(
    'INSERT INTO change_log (client_id, field, from_value, to_value, reason, user_id, user_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(clientId, field, from, to, reason, user?.id ?? null, user?.name ?? null, nowIso());
}

/** Cadastra um nome de pesquisa para o cliente e liga a ele as respostas já importadas com esse nome. */
export function addAlias(db: DB, clientId: number, name: string) {
  const norm = normalizeName(name);
  if (!norm) throw badRequest('Nome vazio.');
  const existing = db.prepare('SELECT client_id FROM client_aliases WHERE norm = ?').get(norm) as { client_id: number } | undefined;
  if (existing && existing.client_id !== clientId) throw new HttpError(409, 'Esse nome já está ligado a outro cliente.');
  if (!existing) db.prepare('INSERT INTO client_aliases (client_id, name, norm) VALUES (?, ?, ?)').run(clientId, name.trim(), norm);
  db.prepare('UPDATE responses SET client_id = ? WHERE company_norm = ?').run(clientId, norm);
}

function clientRow(db: DB, id: number) {
  const row = db.prepare('SELECT id, name FROM clients WHERE id = ?').get(id) as { id: number; name: string } | undefined;
  if (!row) throw notFound('Cliente');
  return row;
}

export function clientsRouter(db: DB) {
  const r = Router();

  r.get('/', (_req, res) => {
    const year = Number(todayLocal().slice(0, 4));
    const lastNpsYear = (db.prepare(`SELECT MAX(r.year) AS y FROM responses r JOIN surveys s ON s.id = r.survey_id WHERE s.kind = 'nps'`).get() as {
      y: number | null;
    }).y;
    const npsYear = lastNpsYear ?? year;
    res.json({ nps_year: npsYear, portfolio_nps: portfolioNps(db, npsYear), clients: buildSummaries(db) });
  });

  /** Exporta a carteira em Excel, com os clientes na ordem do painel (ids filtrados e ordenados no front). */
  r.post('/export', async (req, res) => {
    const { ids } = z.object({ ids: z.array(z.number().int().positive()).max(10000) }).parse(req.body);
    const byId = new Map(buildSummaries(db, ids).map((c) => [c.id, c]));
    const ordered = ids.map((id) => byId.get(id)).filter((c) => c !== undefined);
    const buffer = await carteiraWorkbook(ordered, loadIndicators(db), `${req.protocol}://${req.get('host')}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="carteira-${todayLocal()}.xlsx"`);
    res.send(buffer);
  });

  /** Link do PAM: /cliente/<código PAM> → id da ficha. */
  r.get('/by-code/:code', (req, res) => {
    const row = db.prepare('SELECT id FROM clients WHERE pam_code = ?').get(String(req.params.code).trim()) as { id: number } | undefined;
    if (!row) throw notFound('Cliente com esse código PAM');
    res.json(row);
  });

  r.get('/:id', (req, res) => {
    const id = idParam(req);
    const [summary] = buildSummaries(db, [id]);
    if (!summary) throw notFound('Cliente');
    const responses = db
      .prepare(
        `SELECT r.id, r.respondent_company, r.respondent_name, r.responded_at, r.year, r.score, r.scale_max, r.comment,
                s.name AS survey_name, s.kind, co.code AS company_code, co.name AS company_name
           FROM responses r JOIN surveys s ON s.id = r.survey_id LEFT JOIN companies co ON co.id = s.company_id
          WHERE r.client_id = ? AND s.kind IN ('nps', 'pos_venda') ORDER BY r.responded_at DESC`,
      )
      .all(id);
    const signals = db
      .prepare(
        `SELECT s.id, s.label, s.interpretation, cs.note, cs.marked_at, u.name AS marked_by_name, CASE WHEN cs.signal_id IS NULL THEN 0 ELSE 1 END AS marked
           FROM signals s
           LEFT JOIN client_signals cs ON cs.signal_id = s.id AND cs.client_id = ?
           LEFT JOIN users u ON u.id = cs.marked_by
          WHERE s.active = 1 ORDER BY s.position, s.id`,
      )
      .all(id);
    const log = db.prepare('SELECT * FROM change_log WHERE client_id = ? ORDER BY created_at DESC, id DESC LIMIT 200').all(id);
    // Outras empresas do mesmo grupo, cada uma com a sua saúde e as suas notas (o grupo não tem nota própria).
    const memberIds = summary.group_id
      ? (db.prepare('SELECT id FROM clients WHERE group_id = ? AND id <> ?').all(summary.group_id, id) as { id: number }[]).map((m) => m.id)
      : [];
    const group_members = memberIds.length
      ? buildSummaries(db, memberIds).map((m) => ({
          id: m.id,
          name: m.name,
          active: m.active,
          health: m.health,
          nps: m.nps,
          nps_by_company: m.nps_by_company,
          pos_venda: m.pos_venda,
          pos_by_company: m.pos_by_company,
          signals_count: m.signals_count,
          signals_color: m.signals_color,
        }))
      : [];
    res.json({
      ...summary,
      group_members,
      responses,
      signals,
      log,
      indicators: loadIndicators(db, { activeOnly: true }).map((i) => ({ ...i, options: i.options.filter((o) => o.active) })),
      // Todos os perfis preenchem termômetros e radar (quem atende cada cliente está no PAM).
      can_edit: true,
    });
  });

  // ---------- Pesquisas: respostas completas (janela da nota) ----------

  /** Respostas de um tipo de pesquisa de uma empresa, com cada pergunta (a mais recente primeiro). */
  r.get('/:id/pesquisas', (req, res) => {
    const client = clientRow(db, idParam(req));
    const q = z
      .object({ kind: z.enum(['nps', 'pos_venda']), company_id: z.preprocess((v) => (v === '' || v === undefined || v === 'null' ? null : Number(v)), z.number().int().positive().nullable()) })
      .parse(req.query);
    const responses = db
      .prepare(
        `SELECT r.id, r.respondent_company, r.respondent_name, r.responded_at, r.year, r.score, r.comment, s.name AS survey_name
           FROM responses r JOIN surveys s ON s.id = r.survey_id
          WHERE r.client_id = ? AND s.kind = ? AND s.company_id IS ?
          ORDER BY r.responded_at DESC, r.id DESC`,
      )
      .all(client.id, q.kind, q.company_id) as { id: number }[];
    const answers = responses.length
      ? (db
          .prepare(`SELECT response_id, kind, question, score, answer FROM response_answers WHERE response_id IN (${responses.map(() => '?').join(',')}) ORDER BY position`)
          .all(...responses.map((x) => x.id)) as { response_id: number }[])
      : [];
    res.json(responses.map((x) => ({ ...x, answers: answers.filter((a) => a.response_id === x.id) })));
  });

  // ---------- Particularidades (checklist) ----------

  interface ParticularityRow {
    item_key: string;
    value: string | null;
    note: string | null;
    not_applicable: number;
    updated_by_name: string | null;
    updated_at: string;
  }

  r.get('/:id/particularidades', (req, res) => {
    const client = clientRow(db, idParam(req));
    const rows = db
      .prepare('SELECT item_key, value, note, not_applicable, updated_by_name, updated_at FROM client_particularities WHERE client_id = ?')
      .all(client.id) as unknown as ParticularityRow[];
    const answers = Object.fromEntries(rows.filter((row) => CHECKLIST_ITEMS.has(row.item_key)).map((row) => [row.item_key, { ...row, not_applicable: !!row.not_applicable }]));
    res.json({ sections: CHECKLIST, answers });
  });

  r.put('/:id/particularidades/:key', (req, res) => {
    const client = clientRow(db, idParam(req));
    const item = CHECKLIST_ITEMS.get(String(req.params.key));
    if (!item) throw notFound('Item do checklist');
    const body = z
      .object({ value: optionalText(4000), note: optionalText(500), not_applicable: bool.optional() })
      .parse(req.body);
    if (item.kind === 'opcao' && body.value && !item.options?.includes(body.value)) throw badRequest('Opção inválida.');
    const prev = db.prepare('SELECT value, note, not_applicable FROM client_particularities WHERE client_id = ? AND item_key = ?').get(client.id, item.key) as
      | { value: string | null; note: string | null; not_applicable: number }
      | undefined;
    const na = body.not_applicable ?? false;
    const value = na ? null : body.value;
    const note = na ? null : body.note;
    const user = req.user;
    if (!value && !note && !na) {
      db.prepare('DELETE FROM client_particularities WHERE client_id = ? AND item_key = ?').run(client.id, item.key);
    } else {
      db.prepare(
        `INSERT INTO client_particularities (client_id, item_key, value, note, not_applicable, updated_by, updated_by_name, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (client_id, item_key) DO UPDATE SET value = excluded.value, note = excluded.note, not_applicable = excluded.not_applicable,
           updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name, updated_at = excluded.updated_at`,
      ).run(client.id, item.key, value, note, na ? 1 : 0, user?.id ?? null, user?.name ?? null, nowIso());
    }
    const show = (v: { value: string | null; note: string | null; not_applicable: number } | undefined) =>
      !v ? null : v.not_applicable ? 'Não se aplica' : [v.value, v.note].filter(Boolean).join(' · ') || null;
    logChange(db, user, client.id, `Particularidades › ${item.label}`, show(prev), show({ value, note, not_applicable: na ? 1 : 0 }));
    res.json({ ok: true });
  });

  // ---------- Termômetros e radar (equipe) ----------

  r.put('/:id/values/:indicatorId', (req, res) => {
    const client = clientRow(db, idParam(req));
    const indicatorId = Number(req.params.indicatorId);
    const ind = loadIndicators(db).find((i) => i.id === indicatorId && i.active);
    if (!ind) throw notFound('Indicador');
    const d = z.object({ option_id: optionalId, text: optionalText(2000), reason: optionalText(500) }).parse(req.body);
    if (ind.kind === 'text') d.option_id = null;
    if (ind.kind === 'options') d.text = null;
    const opt = d.option_id ? ind.options.find((o) => o.id === d.option_id) : null;
    if (d.option_id && !opt) throw badRequest('Opção inválida para este indicador.');

    const before = db.prepare('SELECT option_id, text FROM client_values WHERE client_id = ? AND indicator_id = ?').get(client.id, ind.id) as
      | { option_id: number | null; text: string | null }
      | undefined;
    const describe = (optionId: number | null | undefined, text: string | null | undefined) => {
      const label = optionId ? (ind.options.find((o) => o.id === optionId)?.label ?? null) : null;
      return [label, text].filter(Boolean).join(' · ') || null;
    };
    db.transaction(() => {
      if (!d.option_id && !d.text) {
        db.prepare('DELETE FROM client_values WHERE client_id = ? AND indicator_id = ?').run(client.id, ind.id);
      } else {
        db.prepare(
          `INSERT INTO client_values (client_id, indicator_id, option_id, text, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (client_id, indicator_id) DO UPDATE SET option_id = excluded.option_id, text = excluded.text,
             updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        ).run(client.id, ind.id, d.option_id, d.text, req.user!.id, nowIso());
      }
      logChange(db, req.user, client.id, ind.name, describe(before?.option_id, before?.text), describe(d.option_id, d.text), d.reason);
    })();
    res.json(buildSummaries(db, [client.id])[0]);
  });

  r.put('/:id/signals/:signalId', (req, res) => {
    const client = clientRow(db, idParam(req));
    const signal = db.prepare('SELECT id, label FROM signals WHERE id = ? AND active = 1').get(Number(req.params.signalId)) as
      | { id: number; label: string }
      | undefined;
    if (!signal) throw notFound('Sinal');
    const d = z.object({ marked: z.boolean(), note: optionalText(1000), reason: optionalText(500) }).parse(req.body);
    const before = db.prepare('SELECT note FROM client_signals WHERE client_id = ? AND signal_id = ?').get(client.id, signal.id) as
      | { note: string | null }
      | undefined;
    if (!d.marked && before && !d.reason) throw badRequest('Informe o motivo para desmarcar o sinal.');
    const field = `Radar · ${signal.label}`;
    db.transaction(() => {
      if (d.marked) {
        db.prepare(
          `INSERT INTO client_signals (client_id, signal_id, note, marked_by, marked_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (client_id, signal_id) DO UPDATE SET note = excluded.note`,
        ).run(client.id, signal.id, d.note, req.user!.id, nowIso());
        if (!before) logChange(db, req.user, client.id, field, 'Não', d.note ? `Sim · ${d.note}` : 'Sim', d.reason);
        else logChange(db, req.user, client.id, `${field} (observação)`, before.note, d.note, d.reason);
      } else if (before) {
        db.prepare('DELETE FROM client_signals WHERE client_id = ? AND signal_id = ?').run(client.id, signal.id);
        logChange(db, req.user, client.id, field, before.note ? `Sim · ${before.note}` : 'Sim', 'Não', d.reason);
      }
    })();
    res.json(buildSummaries(db, [client.id])[0]);
  });

  // ---------- Cadastro (administrador) ----------

  const clientSchema = z.object({
    name: requiredText(200),
    pam_code: optionalText(40),
    client_since: optionalText(20),
    /** Nome do grupo (cria se não existir); vazio tira a ficha do grupo. */
    group_name: optionalText(120),
    active: bool.default(true),
    company_ids: z.array(z.number().int().positive()).default([]),
    aliases: z.array(z.string().trim().min(1).max(200)).default([]),
  });

  const setCompanies = (clientId: number, ids: number[]) => {
    db.prepare('DELETE FROM client_companies WHERE client_id = ?').run(clientId);
    const ins = db.prepare('INSERT OR IGNORE INTO client_companies (client_id, company_id) VALUES (?, ?)');
    for (const c of ids) ins.run(clientId, c);
  };

  r.post('/', requireAdmin, (req, res) => {
    const d = clientSchema.parse(req.body);
    const now = nowIso();
    const id = db.transaction(() => {
      const newId = db
        .prepare(
          `INSERT INTO clients (name, pam_code, client_since, active, origin, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'manual', ?, ?)`,
        )
        .run(d.name, d.pam_code, d.client_since, d.active, now, now).lastInsertRowid;
      setCompanies(newId, d.company_ids);
      if (d.group_name) setClientGroup(db, req.user, Number(newId), d.group_name);
      for (const a of new Set([d.name, ...d.aliases])) addAlias(db, newId, a);
      return newId;
    })();
    res.status(201).json(buildSummaries(db, [id])[0]);
  });

  r.put('/:id', requireAdmin, (req, res) => {
    const id = idParam(req);
    const before = db.prepare('SELECT * FROM clients WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!before) throw notFound('Cliente');
    const d = sentOnly(clientSchema.partial().parse(req.body), req.body);
    db.transaction(() => {
      const sets: string[] = [];
      const params: unknown[] = [];
      for (const k of ['name', 'pam_code', 'client_since', 'active'] as const) {
        if (k in d) {
          sets.push(`${k} = ?`);
          params.push(d[k]);
        }
      }
      if (sets.length) db.prepare(`UPDATE clients SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...params, nowIso(), id);
      if (d.company_ids) setCompanies(id, d.company_ids);
      if ('group_name' in d) setClientGroup(db, req.user, id, d.group_name ?? null);
      if (d.name && d.name !== before.name) logChange(db, req.user, id, 'Nome na ficha', before.name as string, d.name);
    })();
    res.json(buildSummaries(db, [id])[0]);
  });

  /** Inclui a ficha num grupo (cria pelo nome se não existir) ou tira do grupo (nome vazio). */
  r.put('/:id/group', requireAdmin, (req, res) => {
    const client = clientRow(db, idParam(req));
    const { name } = z.object({ name: optionalText(120) }).parse(req.body);
    db.transaction(() => setClientGroup(db, req.user, client.id, name))();
    res.json(buildSummaries(db, [client.id])[0]);
  });

  /**
   * Junta outra ficha nesta: é a mesma empresa cadastrada duas vezes (para filiais, use o grupo).
   * Leva razões sociais, notas, empresas, particularidades, radar, termômetros e histórico. Se as duas
   * têm o mesmo campo preenchido, fica o desta ficha e o valor da outra vai para o histórico.
   */
  r.post('/:id/merge', requireAdmin, (req, res) => {
    const target = clientRow(db, idParam(req));
    const { from_id } = z.object({ from_id: z.number().int().positive() }).parse(req.body);
    if (from_id === target.id) throw badRequest('Escolha outra ficha.');
    const source = db.prepare('SELECT * FROM clients WHERE id = ?').get(from_id) as
      | { id: number; name: string; pam_code: string | null; client_since: string | null; group_id: number | null }
      | undefined;
    if (!source) throw notFound('Ficha a juntar');
    const t = db.prepare('SELECT pam_code, client_since, group_id FROM clients WHERE id = ?').get(target.id) as {
      pam_code: string | null;
      client_since: string | null;
      group_id: number | null;
    };
    const user = req.user;
    const now = nowIso();
    db.transaction(() => {
      const kept: string[] = [];
      // Termômetros: os que só a outra ficha tem vêm junto; os que as duas têm ficam como estão.
      const indName = new Map((db.prepare('SELECT id, name FROM indicators').all() as { id: number; name: string }[]).map((i) => [i.id, i.name]));
      const optLabel = new Map((db.prepare('SELECT id, label FROM indicator_options').all() as { id: number; label: string }[]).map((o) => [o.id, o.label]));
      const theirs = db.prepare('SELECT indicator_id, option_id, text FROM client_values WHERE client_id = ?').all(source.id) as {
        indicator_id: number;
        option_id: number | null;
        text: string | null;
      }[];
      const mine = new Set((db.prepare('SELECT indicator_id FROM client_values WHERE client_id = ?').all(target.id) as { indicator_id: number }[]).map((v) => v.indicator_id));
      for (const v of theirs) {
        if (mine.has(v.indicator_id)) {
          const shown = [v.option_id ? optLabel.get(v.option_id) : null, v.text].filter(Boolean).join(' · ');
          if (shown) kept.push(`${indName.get(v.indicator_id)}: ${shown}`);
        }
      }
      db.prepare(
        `INSERT OR IGNORE INTO client_values (client_id, indicator_id, option_id, text, updated_by, updated_at)
         SELECT ?, indicator_id, option_id, text, updated_by, updated_at FROM client_values WHERE client_id = ?`,
      ).run(target.id, source.id);
      db.prepare(
        `INSERT OR IGNORE INTO client_signals (client_id, signal_id, note, marked_by, marked_at)
         SELECT ?, signal_id, note, marked_by, marked_at FROM client_signals WHERE client_id = ?`,
      ).run(target.id, source.id);
      const partTheirs = db.prepare('SELECT item_key, value, note, not_applicable FROM client_particularities WHERE client_id = ?').all(source.id) as {
        item_key: string;
        value: string | null;
        note: string | null;
        not_applicable: number;
      }[];
      const partMine = new Set((db.prepare('SELECT item_key FROM client_particularities WHERE client_id = ?').all(target.id) as { item_key: string }[]).map((p) => p.item_key));
      for (const p of partTheirs) {
        if (partMine.has(p.item_key)) {
          const shown = p.not_applicable ? 'Não se aplica' : [p.value, p.note].filter(Boolean).join(' · ');
          if (shown) kept.push(`Particularidades › ${CHECKLIST_ITEMS.get(p.item_key)?.label ?? p.item_key}: ${shown}`);
        }
      }
      db.prepare(
        `INSERT OR IGNORE INTO client_particularities (client_id, item_key, value, note, not_applicable, updated_by, updated_by_name, updated_at)
         SELECT ?, item_key, value, note, not_applicable, updated_by, updated_by_name, updated_at FROM client_particularities WHERE client_id = ?`,
      ).run(target.id, source.id);
      db.prepare('INSERT OR IGNORE INTO client_companies (client_id, company_id) SELECT ?, company_id FROM client_companies WHERE client_id = ?').run(target.id, source.id);
      db.prepare('UPDATE client_aliases SET client_id = ? WHERE client_id = ?').run(target.id, source.id);
      db.prepare('UPDATE responses SET client_id = ? WHERE client_id = ?').run(target.id, source.id);
      db.prepare('UPDATE change_log SET client_id = ? WHERE client_id = ?').run(target.id, source.id);
      // Código PAM, "cliente desde" e grupo: completa só o que esta ficha não tem.
      const pam = t.pam_code ?? source.pam_code;
      db.prepare('UPDATE clients SET pam_code = NULL WHERE id = ?').run(source.id);
      db.prepare('UPDATE clients SET pam_code = ?, client_since = ?, group_id = ?, updated_at = ? WHERE id = ?').run(
        pam,
        t.client_since ?? source.client_since,
        t.group_id ?? source.group_id,
        now,
        target.id,
      );
      if (t.pam_code && source.pam_code && t.pam_code !== source.pam_code) kept.push(`Código PAM: ${source.pam_code}`);
      db.prepare('DELETE FROM clients WHERE id = ?').run(source.id);
      if (source.group_id && source.group_id !== (t.group_id ?? source.group_id)) {
        const n = (db.prepare('SELECT COUNT(*) AS n FROM clients WHERE group_id = ?').get(source.group_id) as { n: number }).n;
        if (!n) db.prepare('DELETE FROM client_groups WHERE id = ?').run(source.group_id);
      }
      logChange(
        db,
        user,
        target.id,
        'Ficha juntada',
        null,
        source.name,
        kept.length ? `Valores da ficha juntada que não foram usados (esta ficha já tinha): ${kept.join(' | ')}` : null,
      );
    })();
    res.json(buildSummaries(db, [target.id])[0]);
  });

  r.post('/:id/aliases', requireAdmin, (req, res) => {
    const client = clientRow(db, idParam(req));
    const { name } = z.object({ name: requiredText(200) }).parse(req.body);
    db.transaction(() => {
      addAlias(db, client.id, name);
      logChange(db, req.user, client.id, 'Razão social ligada', null, name);
    })();
    res.status(201).json(buildSummaries(db, [client.id])[0]);
  });

  r.delete('/:id/aliases/:aliasId', requireAdmin, (req, res) => {
    const client = clientRow(db, idParam(req));
    const alias = db.prepare('SELECT * FROM client_aliases WHERE id = ? AND client_id = ?').get(Number(req.params.aliasId), client.id) as
      | { id: number; name: string; norm: string }
      | undefined;
    if (!alias) throw notFound('Razão social');
    db.transaction(() => {
      db.prepare('DELETE FROM client_aliases WHERE id = ?').run(alias.id);
      // As respostas desse nome deixam a ficha e voltam a esperar conciliação.
      db.prepare('UPDATE responses SET client_id = NULL WHERE company_norm = ? AND client_id = ?').run(alias.norm, client.id);
      logChange(db, req.user, client.id, 'Razão social desligada', alias.name, null);
    })();
    res.json(buildSummaries(db, [client.id])[0]);
  });

  return r;
}
