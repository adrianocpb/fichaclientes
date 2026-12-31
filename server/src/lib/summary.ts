import type { DB } from '../db/connection.js';
import { type Color, scoreColor, signalsColor, worst, npsClass } from './colors.js';
import { getThresholds } from './settings.js';

export interface IndicatorDef {
  id: number;
  key: string;
  name: string;
  kind: 'options' | 'options_text' | 'text';
  source: 'equipe' | 'segmentacao';
  help: string | null;
  counts_for_completeness: number;
  in_health: number;
  position: number;
  active: number;
  options: OptionDef[];
}

export interface OptionDef {
  id: number;
  indicator_id: number;
  label: string;
  description: string | null;
  /** Interpretação curta usada no resumo da ficha. */
  interpretation: string | null;
  color: Color;
  position: number;
  active: number;
}

export interface ValueSummary {
  option_id: number | null;
  label: string | null;
  color: Color;
  text: string | null;
  updated_at: string;
  updated_by_name: string | null;
}

export interface ScoreSummary {
  year: number;
  average: number;
  count: number;
  color: Color;
  /** Classificação da média: promotor (verde), neutro (amarelo), detrator (vermelho). */
  class: 'promotor' | 'neutro' | 'detrator';
}

/** Nota de uma empresa do grupo (pesquisas da RC, da DPI etc. contam separadas). */
export interface CompanyScore extends ScoreSummary {
  company_id: number | null;
  company_code: string | null;
  company_name: string | null;
}

export interface PosVendaScore extends CompanyScore {
  last_score: number | null;
  last_date: string | null;
}

export interface ClientSummary {
  id: number;
  name: string;
  pam_code: string | null;
  /** Grupo de empresas (filiais): só para navegar; as notas continuam sendo de cada ficha. */
  group_id: number | null;
  group_name: string | null;
  active: number;
  origin: string;
  client_since: string | null;
  companies: { id: number; code: string; name: string }[];
  aliases: { id: number; name: string }[];
  values: Record<string, ValueSummary>;
  /** NPS do ano por empresa; `nps` é a pior delas (é a que conta na saúde e na ordenação). */
  nps_by_company: CompanyScore[];
  nps: CompanyScore | null;
  /** Última nota de pós-venda por empresa; `pos_venda` é a pior delas. */
  pos_by_company: PosVendaScore[];
  pos_venda: PosVendaScore | null;
  signals_count: number;
  signals_color: Color;
  health: Color;
  completeness: { filled: number; total: number; missing: string[] };
}

export function loadIndicators(db: DB, { activeOnly = false } = {}): IndicatorDef[] {
  const inds = db
    .prepare(`SELECT * FROM indicators ${activeOnly ? 'WHERE active = 1' : ''} ORDER BY position, id`)
    .all() as unknown as IndicatorDef[];
  const opts = db.prepare('SELECT * FROM indicator_options ORDER BY position, id').all() as unknown as OptionDef[];
  for (const i of inds) i.options = opts.filter((o) => o.indicator_id === i.id);
  return inds;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

interface RespRow {
  client_id: number;
  year: number;
  score: number;
  responded_at: string;
  kind: 'nps' | 'pos_venda';
  company_id: number | null;
  company_code: string | null;
  company_name: string | null;
  company_position: number | null;
}

/** Resumo de cada cliente (ficha, carteira e mapa de calor). Sem ids: todos os clientes. */
export function buildSummaries(db: DB, ids?: number[]): ClientSummary[] {
  const t = getThresholds(db);
  const where = ids ? `WHERE c.id IN (${ids.map(() => '?').join(',') || 'NULL'})` : '';
  const clients = db
    .prepare(
      `SELECT c.id, c.name, c.pam_code, c.client_since, c.active, c.origin, c.created_at, c.updated_at, c.group_id, g.name AS group_name
         FROM clients c LEFT JOIN client_groups g ON g.id = c.group_id ${where} ORDER BY c.name COLLATE NOCASE`,
    )
    .all(...(ids ?? [])) as unknown as Omit<ClientSummary, 'companies' | 'aliases' | 'values' | 'nps' | 'nps_by_company' | 'pos_by_company' | 'pos_venda' | 'signals_count' | 'signals_color' | 'health' | 'completeness'>[];
  if (!clients.length) return [];
  const idList = clients.map((c) => c.id);
  const inList = `(${idList.map(() => '?').join(',')})`;

  const indicators = loadIndicators(db, { activeOnly: true });
  const optById = new Map<number, OptionDef>();
  for (const i of indicators) for (const o of i.options) optById.set(o.id, o);

  const companies = db
    .prepare(`SELECT cc.client_id, co.id, co.code, co.name FROM client_companies cc JOIN companies co ON co.id = cc.company_id WHERE cc.client_id IN ${inList} ORDER BY co.position`)
    .all(...idList) as { client_id: number; id: number; code: string; name: string }[];
  const aliases = db
    .prepare(`SELECT client_id, id, name FROM client_aliases WHERE client_id IN ${inList} ORDER BY name`)
    .all(...idList) as { client_id: number; id: number; name: string }[];
  const values = db
    .prepare(
      `SELECT v.*, u.name AS updated_by_name FROM client_values v LEFT JOIN users u ON u.id = v.updated_by WHERE v.client_id IN ${inList}`,
    )
    .all(...idList) as { client_id: number; indicator_id: number; option_id: number | null; text: string | null; updated_at: string; updated_by_name: string | null }[];
  const signalCounts = db
    .prepare(
      `SELECT cs.client_id, COUNT(*) AS n FROM client_signals cs JOIN signals s ON s.id = cs.signal_id AND s.active = 1 WHERE cs.client_id IN ${inList} GROUP BY cs.client_id`,
    )
    .all(...idList) as { client_id: number; n: number }[];
  const responses = db
    .prepare(
      `SELECT r.client_id, r.year, r.score, r.responded_at, s.kind, s.company_id, co.code AS company_code, co.name AS company_name, co.position AS company_position
         FROM responses r JOIN surveys s ON s.id = r.survey_id LEFT JOIN companies co ON co.id = s.company_id
        WHERE r.client_id IN ${inList} AND r.score IS NOT NULL AND s.kind IN ('nps', 'pos_venda') ORDER BY r.responded_at, r.id`,
    )
    .all(...idList) as unknown as RespRow[];

  const by = <T extends { client_id: number }>(rows: T[]) => {
    const m = new Map<number, T[]>();
    for (const r of rows) (m.get(r.client_id) ?? m.set(r.client_id, []).get(r.client_id)!).push(r);
    return m;
  };
  const compBy = by(companies);
  const aliasBy = by(aliases);
  const valBy = by(values);
  const respBy = by(responses);
  const sigBy = new Map(signalCounts.map((s) => [s.client_id, s.n]));

  /** Agrupa as respostas por empresa da pesquisa, na ordem das empresas. */
  const perCompany = (rows: RespRow[]) => {
    const m = new Map<number | null, RespRow[]>();
    for (const r of rows) (m.get(r.company_id) ?? m.set(r.company_id, []).get(r.company_id)!).push(r);
    return [...m.values()].sort((a, b) => (a[0].company_position ?? 99) - (b[0].company_position ?? 99));
  };
  const companyOf = (r: RespRow) => ({ company_id: r.company_id, company_code: r.company_code, company_name: r.company_name });

  const scoreOf = (rows: { year: number; score: number }[]): ScoreSummary | null => {
    if (!rows.length) return null;
    const year = Math.max(...rows.map((r) => r.year));
    const ofYear = rows.filter((r) => r.year === year);
    const average = round1(ofYear.reduce((s, r) => s + r.score, 0) / ofYear.length);
    return { year, average, count: ofYear.length, color: scoreColor(average, t), class: npsClass(average, t) };
  };

  return clients.map((c) => {
    const vals: Record<string, ValueSummary> = {};
    for (const v of valBy.get(c.id) ?? []) {
      const opt = v.option_id ? optById.get(v.option_id) : undefined;
      vals[String(v.indicator_id)] = {
        option_id: v.option_id,
        label: opt?.label ?? null,
        color: opt?.color ?? 'neutro',
        text: v.text,
        updated_at: v.updated_at,
        updated_by_name: v.updated_by_name,
      };
    }
    const resp = respBy.get(c.id) ?? [];
    // NPS: média do ano mais recente de cada empresa.
    const nps_by_company = perCompany(resp.filter((r) => r.kind === 'nps')).map((rows) => ({ ...companyOf(rows[0]), ...scoreOf(rows)! }));
    // Pós-venda: a última resposta de cada empresa (uma não apaga a outra).
    const pos_by_company = perCompany(resp.filter((r) => r.kind === 'pos_venda')).map((rows) => {
      const last = rows.at(-1)!;
      return { ...companyOf(last), ...scoreOf(rows)!, last_score: last.score, last_date: last.responded_at, color: scoreColor(last.score, t) };
    });
    // A pior empresa representa o cliente na saúde, na carteira e na ordenação.
    const nps = nps_by_company.reduce<CompanyScore | null>((w, x) => (!w || x.average < w.average ? x : w), null);
    const pos_venda = pos_by_company.reduce<PosVendaScore | null>((w, x) => (!w || (x.last_score ?? 11) < (w.last_score ?? 11) ? x : w), null);
    const signals_count = sigBy.get(c.id) ?? 0;
    const signals_color = signalsColor(signals_count, t);

    const counted = indicators.filter((i) => i.counts_for_completeness);
    const missing = counted
      .filter((i) => {
        const v = vals[String(i.id)];
        if (!v) return true;
        return i.kind === 'text' ? !v.text : !v.option_id;
      })
      .map((i) => i.name);

    const healthColors: Color[] = [...nps_by_company.map((x) => x.color), ...pos_by_company.map((x) => x.color), signals_color];
    for (const i of indicators) if (i.in_health) healthColors.push(vals[String(i.id)]?.color ?? 'neutro');

    return {
      ...c,
      companies: (compBy.get(c.id) ?? []).map(({ id, code, name }) => ({ id, code, name })),
      aliases: (aliasBy.get(c.id) ?? []).map(({ id, name }) => ({ id, name })),
      values: vals,
      nps_by_company,
      nps,
      pos_by_company,
      pos_venda,
      signals_count,
      signals_color,
      health: worst(healthColors),
      completeness: { filled: counted.length - missing.length, total: counted.length, missing },
    };
  });
}

/** NPS da carteira (fórmula oficial): % promotores − % detratores das respostas do ano. */
export function portfolioNps(db: DB, year: number): { nps: number | null; responses: number } {
  const t = getThresholds(db);
  const rows = db
    .prepare(
      `SELECT r.score FROM responses r JOIN surveys s ON s.id = r.survey_id JOIN clients c ON c.id = r.client_id
        WHERE s.kind = 'nps' AND r.year = ? AND r.score IS NOT NULL AND c.active = 1`,
    )
    .all(year) as { score: number }[];
  if (!rows.length) return { nps: null, responses: 0 };
  const prom = rows.filter((r) => r.score >= t.scoreGreenMin).length;
  const det = rows.filter((r) => r.score < t.scoreAmberMin).length;
  return { nps: Math.round(((prom - det) / rows.length) * 100), responses: rows.length };
}
