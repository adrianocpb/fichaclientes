import { Router } from 'express';
import { z } from 'zod';
import type { DB } from '../db/connection.js';
import { requireAdmin } from '../lib/auth.js';
import { badRequest, idParam, notFound } from '../lib/http.js';
import { DEFAULT_SETTINGS, getSettings } from '../lib/settings.js';
import { loadIndicators } from '../lib/summary.js';
import { nowIso } from '../lib/time.js';
import { bool, optionalText, requiredText, sentOnly } from '../lib/validation.js';

const COLORS = ['verde', 'amarelo', 'vermelho', 'azul', 'neutro'] as const;

/** Catálogo configurável: termômetros e opções, sinais do radar, empresas e limites de cor. */
export function catalogRouter(db: DB) {
  const r = Router();

  r.get('/indicators', (_req, res) => res.json(loadIndicators(db)));
  r.get('/signals', (_req, res) => res.json(db.prepare('SELECT * FROM signals ORDER BY position, id').all()));
  r.get('/companies', (_req, res) => res.json(db.prepare('SELECT * FROM companies ORDER BY position, id').all()));
  r.get('/settings', (_req, res) => res.json(getSettings(db)));

  // ---------- Administração ----------
  const indicatorSchema = z.object({
    name: requiredText(120),
    kind: z.enum(['options', 'options_text', 'text']),
    source: z.enum(['equipe', 'segmentacao']).default('equipe'),
    help: optionalText(500),
    counts_for_completeness: bool.default(true),
    in_health: bool.default(false),
    position: z.number().int().optional(),
    active: bool.default(true),
  });

  r.post('/indicators', requireAdmin, (req, res) => {
    const d = indicatorSchema.parse(req.body);
    const now = nowIso();
    const pos = d.position ?? ((db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM indicators').get() as { p: number }).p);
    const key = `ind_${Date.now().toString(36)}`;
    const id = db
      .prepare(
        `INSERT INTO indicators (key, name, kind, source, help, counts_for_completeness, in_health, position, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(key, d.name, d.kind, d.source, d.help, d.counts_for_completeness, d.in_health, pos, d.active, now, now).lastInsertRowid;
    res.status(201).json(loadIndicators(db).find((i) => i.id === id));
  });

  r.put('/indicators/:id', requireAdmin, (req, res) => {
    const id = idParam(req);
    if (!db.prepare('SELECT 1 FROM indicators WHERE id = ?').get(id)) throw notFound('Indicador');
    const d = sentOnly(indicatorSchema.partial().parse(req.body), req.body);
    if ('kind' in d) throw badRequest('O tipo de um indicador não muda depois de criado (o histórico depende dele).');
    const sets = Object.keys(d).map((k) => `${k} = ?`);
    if (sets.length) db.prepare(`UPDATE indicators SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...Object.values(d), nowIso(), id);
    res.json(loadIndicators(db).find((i) => i.id === id));
  });

  const optionSchema = z.object({
    label: requiredText(80),
    description: optionalText(2000),
    interpretation: optionalText(300),
    color: z.enum(COLORS).default('azul'),
    position: z.number().int().optional(),
    active: bool.default(true),
  });

  r.post('/indicators/:id/options', requireAdmin, (req, res) => {
    const id = idParam(req);
    const ind = loadIndicators(db).find((i) => i.id === id);
    if (!ind) throw notFound('Indicador');
    if (ind.kind === 'text') throw badRequest('Indicador de texto livre não tem opções.');
    const d = optionSchema.parse(req.body);
    const pos = d.position ?? ind.options.length + 1;
    db.prepare('INSERT INTO indicator_options (indicator_id, label, description, interpretation, color, position, active) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      id,
      d.label,
      d.description,
      d.interpretation,
      d.color,
      pos,
      d.active,
    );
    res.status(201).json(loadIndicators(db).find((i) => i.id === id));
  });

  /** Opção em uso não é apagada: só desativada (active = false), para não quebrar o histórico. */
  r.put('/options/:id', requireAdmin, (req, res) => {
    const id = idParam(req);
    const opt = db.prepare('SELECT indicator_id FROM indicator_options WHERE id = ?').get(id) as { indicator_id: number } | undefined;
    if (!opt) throw notFound('Opção');
    const d = sentOnly(optionSchema.partial().parse(req.body), req.body);
    const sets = Object.keys(d).map((k) => `${k} = ?`);
    if (sets.length) db.prepare(`UPDATE indicator_options SET ${sets.join(', ')} WHERE id = ?`).run(...Object.values(d), id);
    res.json(loadIndicators(db).find((i) => i.id === opt.indicator_id));
  });

  const signalSchema = z.object({ label: requiredText(200), interpretation: optionalText(300), position: z.number().int().optional(), active: bool.default(true) });

  r.post('/signals', requireAdmin, (req, res) => {
    const d = signalSchema.parse(req.body);
    const pos = d.position ?? ((db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM signals').get() as { p: number }).p);
    const id = db.prepare('INSERT INTO signals (label, interpretation, position, active) VALUES (?, ?, ?, ?)').run(d.label, d.interpretation, pos, d.active).lastInsertRowid;
    res.status(201).json(db.prepare('SELECT * FROM signals WHERE id = ?').get(id));
  });

  r.put('/signals/:id', requireAdmin, (req, res) => {
    const id = idParam(req);
    if (!db.prepare('SELECT 1 FROM signals WHERE id = ?').get(id)) throw notFound('Sinal');
    const d = sentOnly(signalSchema.partial().parse(req.body), req.body);
    const sets = Object.keys(d).map((k) => `${k} = ?`);
    if (sets.length) db.prepare(`UPDATE signals SET ${sets.join(', ')} WHERE id = ?`).run(...Object.values(d), id);
    res.json(db.prepare('SELECT * FROM signals WHERE id = ?').get(id));
  });

  r.put('/settings', requireAdmin, (req, res) => {
    const num = z.preprocess((v) => (v === '' || v === undefined ? undefined : Number(v)), z.number().int().min(0).max(100).optional());
    const d = z
      .object({ score_green_min: num, score_amber_min: num, signals_amber: num, signals_red: num })
      .parse(req.body);
    const merged = { ...getSettings(db), ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])) };
    if (Number(merged.score_amber_min) > Number(merged.score_green_min)) throw badRequest('A nota mínima do amarelo deve ser menor que a do verde.');
    if (Number(merged.signals_amber) > Number(merged.signals_red)) throw badRequest('O limite do amarelo deve ser menor que o do vermelho.');
    const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
    for (const k of Object.keys(DEFAULT_SETTINGS)) up.run(k, merged[k as keyof typeof merged]);
    res.json(getSettings(db));
  });

  const companySchema = z.object({ code: requiredText(10), name: requiredText(80), keywords: z.string().max(300).default(''), active: bool.default(true) });

  r.put('/companies/:id', requireAdmin, (req, res) => {
    const id = idParam(req);
    if (!db.prepare('SELECT 1 FROM companies WHERE id = ?').get(id)) throw notFound('Empresa');
    const d = sentOnly(companySchema.partial().parse(req.body), req.body);
    const sets = Object.keys(d).map((k) => `${k} = ?`);
    if (sets.length) db.prepare(`UPDATE companies SET ${sets.join(', ')} WHERE id = ?`).run(...Object.values(d), id);
    res.json(db.prepare('SELECT * FROM companies WHERE id = ?').get(id));
  });

  return r;
}
