import { Router, type Request } from 'express';
import { z } from 'zod';
import type { DB } from '../db/connection.js';
import { requireAdmin, type AuthUser } from '../lib/auth.js';
import { HttpError, badRequest, idParam, notFound } from '../lib/http.js';
import { normalizeName } from '../lib/names.js';
import { buildSummaries, loadIndicators, portfolioNps } from '../lib/summary.js';
import { nowIso, todayLocal } from '../lib/time.js';
import { bool, optionalId, optionalText, requiredText, sentOnly } from '../lib/validation.js';

/** Colaborador edita as fichas da sua carteira (ou sem responsável); gestor e admin, todas. */
export function canEditClient(user: AuthUser, responsibleId: number | null) {
  return user.role !== 'colaborador' || responsibleId === null || responsibleId === user.id;
}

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
  const row = db.prepare('SELECT id, name, responsible_id FROM clients WHERE id = ?').get(id) as
    | { id: number; name: string; responsible_id: number | null }
    | undefined;
  if (!row) throw notFound('Cliente');
  return row;
}

function assertCanEdit(req: Request, responsibleId: number | null) {
  if (!canEditClient(req.user!, responsibleId)) {
    throw new HttpError(403, 'Você só pode editar as fichas da sua carteira. Peça ao gestor ou ao responsável.');
  }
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
        `SELECT s.id, s.label, cs.note, cs.marked_at, u.name AS marked_by_name, CASE WHEN cs.signal_id IS NULL THEN 0 ELSE 1 END AS marked
           FROM signals s
           LEFT JOIN client_signals cs ON cs.signal_id = s.id AND cs.client_id = ?
           LEFT JOIN users u ON u.id = cs.marked_by
          WHERE s.active = 1 ORDER BY s.position, s.id`,
      )
      .all(id);
    const log = db.prepare('SELECT * FROM change_log WHERE client_id = ? ORDER BY created_at DESC, id DESC LIMIT 200').all(id);
    res.json({
      ...summary,
      responses,
      signals,
      log,
      indicators: loadIndicators(db, { activeOnly: true }).map((i) => ({ ...i, options: i.options.filter((o) => o.active) })),
      can_edit: canEditClient(req.user!, summary.responsible_id),
    });
  });

  // ---------- Termômetros e radar (equipe) ----------

  r.put('/:id/values/:indicatorId', (req, res) => {
    const client = clientRow(db, idParam(req));
    assertCanEdit(req, client.responsible_id);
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
    assertCanEdit(req, client.responsible_id);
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
    responsible_id: optionalId,
    client_since: optionalText(20),
    is_group: bool.default(false),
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
          `INSERT INTO clients (name, pam_code, responsible_id, client_since, is_group, active, origin, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'manual', ?, ?)`,
        )
        .run(d.name, d.pam_code, d.responsible_id, d.client_since, d.is_group, d.active, now, now).lastInsertRowid;
      setCompanies(newId, d.company_ids);
      for (const a of new Set([d.name, ...d.aliases])) addAlias(db, newId, a);
      return newId;
    })();
    res.status(201).json(buildSummaries(db, [id])[0]);
  });

  r.put('/:id', requireAdmin, (req, res) => {
    const id = idParam(req);
    const before = db.prepare('SELECT c.*, u.name AS responsible_name FROM clients c LEFT JOIN users u ON u.id = c.responsible_id WHERE c.id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!before) throw notFound('Cliente');
    const d = sentOnly(clientSchema.partial().parse(req.body), req.body);
    db.transaction(() => {
      const sets: string[] = [];
      const params: unknown[] = [];
      for (const k of ['name', 'pam_code', 'responsible_id', 'client_since', 'is_group', 'active'] as const) {
        if (k in d) {
          sets.push(`${k} = ?`);
          params.push(d[k]);
        }
      }
      if (sets.length) db.prepare(`UPDATE clients SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...params, nowIso(), id);
      if (d.company_ids) setCompanies(id, d.company_ids);
      if ('responsible_id' in d && d.responsible_id !== before.responsible_id) {
        const to = d.responsible_id ? ((db.prepare('SELECT name FROM users WHERE id = ?').get(d.responsible_id) as { name: string } | undefined)?.name ?? null) : null;
        logChange(db, req.user, id, 'Responsável', (before.responsible_name as string | null) ?? null, to);
      }
      if (d.name && d.name !== before.name) logChange(db, req.user, id, 'Nome na ficha', before.name as string, d.name);
    })();
    res.json(buildSummaries(db, [id])[0]);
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
