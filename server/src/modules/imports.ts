import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { DB } from '../db/connection.js';
import { HttpError, badRequest } from '../lib/http.js';
import { normalizeName, similarity } from '../lib/names.js';
import { nowIso } from '../lib/time.js';
import { addAlias, logChange } from './clients.js';
import { refNorms, rememberPairs, suggestRelations } from '../lib/relations.js';
import { setClientGroup } from './groups.js';

/**
 * Importação da planilha exportada do sistema de pesquisa (todas as pesquisas juntas).
 *
 * Colunas usadas (primeira ocorrência de cada nome no cabeçalho):
 *  - Name: razão social do cliente (é a chave: conferida contra os nomes cadastrados de cada ficha)
 *  - Response Company Unit Name: nome da pesquisa → tipo (anual = NPS, pós-venda) e empresa
 *  - Response Created At: identifica a resposta (reimportar não duplica)
 *  - Replied At: data da resposta (se vazia, usa Response Created At)
 *  - Evaluation: nota 0–10 · Nps Comment: comentário · REPRESENTANTE: quem respondeu
 * E-mail, telefone, IP e navegador do respondente NÃO são lidos nem guardados (LGPD).
 */

export interface ParsedRow {
  company: string;
  norm: string;
  survey: string;
  createdKey: string;
  respondedAt: string;
  year: number;
  score: number | null;
  comment: string | null;
  respondent: string | null;
  answers: ParsedAnswer[];
}

export interface ParsedAnswer {
  kind: 'nota' | 'texto' | 'etiqueta';
  question: string;
  score: number | null;
  answer: string | null;
}

/** Campos de cadastro do contato que aparecem entre as colunas da pesquisa: não são perguntas. */
const NOT_QUESTIONS = new Set(['CLIENTE', 'EMPRESA', 'INICIO CONTRATO', 'REPRESENTANTE', 'SERVIÇO']);

const TAG_TYPES: Record<string, string> = { COMPLIMENT: 'Elogio', COMPLAINT: 'Reclamação', SUGGESTION: 'Sugestão' };

/** Lê as perguntas da pesquisa (colunas depois de SERVIÇO, ou depois de Ip). */
function questionColumns(names: Map<number, string>) {
  const cols = [...names.entries()].sort((a, b) => a[0] - b[0]);
  const startName = cols.find(([, n]) => n === 'SERVIÇO') ?? cols.find(([, n]) => n === 'Ip');
  const start = startName ? startName[0] : Infinity;
  const out: { kind: 'par' | 'livre'; question: string; evalCol?: number; commentCol?: number; col?: number }[] = [];
  for (const [col, raw] of cols) {
    if (col <= start) continue;
    const name = raw.replace(/\s+/g, ' ').trim();
    if (NOT_QUESTIONS.has(name.toUpperCase()) || Object.values(COLUMNS).includes(name)) continue;
    const m = name.match(/^(.*?)\s*(Evaluation|Comment)$/);
    if (m) {
      const question = m[1].replace(/^[.\s]+$/, '').trim();
      if (!question || m[2] === 'Comment') continue;
      const next = names.get(col + 1)?.replace(/\s+/g, ' ').trim();
      out.push({ kind: 'par', question, evalCol: col, commentCol: next === `${m[1]} Comment`.replace(/\s+/g, ' ').trim() ? col + 1 : undefined });
    } else out.push({ kind: 'livre', question: name, col });
  }
  return out;
}

const COLUMNS = {
  name: 'Name',
  survey: 'Response Company Unit Name',
  created: 'Response Created At',
  replied: 'Replied At',
  score: 'Evaluation',
  comment: 'Nps Comment',
  respondent: 'REPRESENTANTE',
};

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    // exceljs devolve datas como UTC "de parede": mantemos o horário como está na planilha.
    return v.toISOString().slice(0, 19).replace('T', ' ');
  }
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v && typeof v.text === 'string') return v.text;
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue);
    return '';
  }
  return String(v).trim();
}

/** "2026-10-20 10:00:00" ou "20/10/2026 10:00" → "2026-10-20T10:00:00" (horário local, sem fuso). */
export function parseDateTime(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? '00'}:${m[5] ?? '00'}:${m[6] ?? '00'}`;
  m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}T${m[4] ?? '00'}:${m[5] ?? '00'}:${m[6] ?? '00'}`;
  return null;
}

function readAnswers(row: ExcelJS.Row, questions: ReturnType<typeof questionColumns>): ParsedAnswer[] {
  const answers: ParsedAnswer[] = [];
  const text = (col?: number) => (col ? cellText(row.getCell(col).value) : '');
  for (const q of questions) {
    if (q.kind === 'par') {
      const raw = text(q.evalCol);
      const comment = text(q.commentCol);
      if (!raw && !comment) continue;
      const n = Number(raw.replace(',', '.'));
      const score = raw !== '' && !Number.isNaN(n) && n >= 0 && n <= 10 ? n : null;
      // Sem nota numérica (ex.: N/A), guarda o que veio como resposta.
      answers.push({ kind: 'nota', question: q.question, score, answer: [score === null ? raw : '', comment].filter(Boolean).join(' · ') || null });
    } else {
      const v = text(q.col);
      if (!v) continue;
      const tag = v.match(/^(COMPLIMENT|COMPLAINT|SUGGESTION):\s*(.*)$/s);
      if (tag) answers.push({ kind: 'etiqueta', question: `${TAG_TYPES[tag[1]]} · ${q.question}`, score: null, answer: tag[2].trim() || null });
      else answers.push({ kind: 'texto', question: q.question, score: null, answer: v });
    }
  }
  return answers;
}

export async function parseWorkbook(buffer: Buffer): Promise<{ rows: ParsedRow[]; invalid: number }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw badRequest('Não consegui ler o arquivo. Envie o .xlsx exportado do sistema de pesquisa.');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw badRequest('A planilha está vazia.');
  const header = ws.getRow(1);
  const index: Record<string, number> = {};
  const names = new Map<number, string>();
  header.eachCell({ includeEmpty: false }, (cell, col) => {
    const name = cellText(cell.value);
    if (name) names.set(col, name);
    if (name && !(name in index)) index[name] = col;
  });
  const questions = questionColumns(names);
  for (const required of [COLUMNS.name, COLUMNS.survey, COLUMNS.created, COLUMNS.score]) {
    if (!index[required]) throw badRequest(`A planilha não tem a coluna "${required}".`);
  }
  const rows: ParsedRow[] = [];
  let invalid = 0;
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const get = (col: string) => (index[col] ? cellText(row.getCell(index[col]).value) : '');
    const company = get(COLUMNS.name);
    const survey = get(COLUMNS.survey);
    const created = parseDateTime(get(COLUMNS.created));
    if (!company || !survey || !created) {
      invalid++;
      return;
    }
    const replied = parseDateTime(get(COLUMNS.replied)) ?? created;
    const rawScore = get(COLUMNS.score).replace(',', '.');
    const score = rawScore === '' || Number.isNaN(Number(rawScore)) ? null : Number(rawScore);
    rows.push({
      company,
      norm: normalizeName(company),
      survey,
      // Envio + resposta: dois contatos do mesmo cliente recebem a pesquisa no mesmo envio (mesmo "Response Created At")
      // e respondem em horas diferentes; só o envio faria o segundo parecer duplicado.
      createdKey: replied === created ? created : `${created}|${replied}`,
      respondedAt: replied,
      year: Number(replied.slice(0, 4)),
      score: score !== null && score >= 0 && score <= 10 ? score : null,
      comment: get(COLUMNS.comment) || null,
      respondent: get(COLUMNS.respondent) || null,
      answers: readAnswers(row, questions),
    });
  });
  return { rows, invalid };
}

/** Sugestão pelo nome da pesquisa: "Anual" → NPS, "Pós Venda(s)" → pós-venda; empresa pelas palavras-chave. */
export function suggestSurvey(db: DB, name: string): { kind: 'nps' | 'pos_venda' | 'ignorar'; company_id: number | null } {
  const norm = normalizeName(name);
  const kind = /\bANUAL\b/.test(norm) ? 'nps' : /\bPOS ?VENDAS?\b/.test(norm) ? 'pos_venda' : 'ignorar';
  const companies = db.prepare('SELECT id, keywords FROM companies WHERE active = 1 ORDER BY position').all() as { id: number; keywords: string }[];
  const company = companies.find((c) =>
    c.keywords
      .split('|')
      .map((k) => normalizeName(k))
      .filter(Boolean)
      .some((k) => ` ${norm} `.includes(` ${k} `)),
  );
  return { kind, company_id: company?.id ?? null };
}

interface Pending {
  rows: ParsedRow[];
  invalid: number;
  fileName: string;
  userId: number;
  at: number;
}

const PENDING_TTL = 60 * 60 * 1000;

export function importsRouter(db: DB) {
  const r = Router();
  const pending = new Map<string, Pending>();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

  const cleanup = () => {
    const now = Date.now();
    for (const [k, p] of pending) if (now - p.at > PENDING_TTL) pending.delete(k);
  };

  r.get('/', (_req, res) => {
    res.json(db.prepare('SELECT * FROM imports ORDER BY created_at DESC LIMIT 50').all());
  });

  /** Passo 1: lê o arquivo e devolve o que encontrou, sem gravar nada. */
  r.post('/preview', upload.single('file'), async (req, res) => {
    cleanup();
    if (!req.file) throw badRequest('Envie o arquivo .xlsx.');
    const { rows, invalid } = await parseWorkbook(req.file.buffer);
    if (!rows.length) throw badRequest('Nenhuma resposta encontrada na planilha.');
    const token = crypto.randomBytes(16).toString('hex');
    pending.set(token, { rows, invalid, fileName: req.file.originalname, userId: req.user!.id, at: Date.now() });

    const surveysKnown = new Map(
      (db.prepare('SELECT id, name, kind, company_id FROM surveys').all() as { id: number; name: string; kind: string; company_id: number | null }[]).map(
        (s) => [s.name, s],
      ),
    );
    const surveyNames = [...new Set(rows.map((r) => r.survey))].sort();
    const surveys = surveyNames.map((name) => {
      const known = surveysKnown.get(name);
      const sug = known ? { kind: known.kind, company_id: known.company_id } : suggestSurvey(db, name);
      return { name, rows: rows.filter((r) => r.survey === name).length, known: !!known, ...sug };
    });

    const exists = db.prepare('SELECT 1 FROM responses WHERE survey_id = ? AND company_norm = ? AND created_key = ?');
    const duplicates = rows.filter((r) => {
      const s = surveysKnown.get(r.survey);
      return s && exists.get(s.id, r.norm, r.createdKey);
    }).length;

    const aliases = db
      .prepare('SELECT a.norm, a.client_id, c.name AS client_name FROM client_aliases a JOIN clients c ON c.id = a.client_id')
      .all() as { norm: string; client_id: number; client_name: string }[];
    const byNorm = new Map(aliases.map((a) => [a.norm, a]));
    const groups = new Map<string, { name: string; norm: string; rows: number }>();
    for (const row of rows) {
      const g = groups.get(row.norm) ?? { name: row.company, norm: row.norm, rows: 0 };
      g.rows++;
      groups.set(row.norm, g);
    }
    const names = [...groups.values()]
      .map((g) => {
        const hit = byNorm.get(g.norm);
        if (hit) return { ...g, status: 'reconhecido' as const, client_id: hit.client_id, client_name: hit.client_name, suggestions: [] };
        const best = new Map<number, { client_id: number; client_name: string; similarity: number }>();
        for (const a of aliases) {
          const sim = similarity(g.norm, a.norm);
          if (sim >= 0.6 && sim > (best.get(a.client_id)?.similarity ?? 0)) {
            best.set(a.client_id, { client_id: a.client_id, client_name: a.client_name, similarity: Math.round(sim * 100) / 100 });
          }
        }
        const suggestions = [...best.values()].sort((a, b) => b.similarity - a.similarity).slice(0, 3);
        const status = suggestions[0]?.similarity >= 0.8 ? ('parecido' as const) : ('nao_encontrado' as const);
        return { ...g, status, client_id: null, client_name: null, suggestions };
      })
      .sort((a, b) => {
        const order = { parecido: 0, nao_encontrado: 1, reconhecido: 2 };
        return order[a.status] - order[b.status] || a.name.localeCompare(b.name);
      });

    // Validação prévia: nomes que parecem a mesma empresa, e empresas que parecem do mesmo grupo.
    const relations = suggestRelations(db, names);
    res.json({ token, file_name: req.file.originalname, total: rows.length, invalid, duplicates, surveys, names, ...relations });
  });

  const commitSchema = z.object({
    surveys: z.array(
      z.object({
        name: z.string().min(1),
        kind: z.enum(['nps', 'pos_venda', 'ignorar']),
        company_id: z.number().int().positive().nullable(),
      }),
    ),
    names: z
      .array(
        z.object({
          norm: z.string().min(1),
          action: z.enum(['link', 'create', 'ignore']),
          client_id: z.number().int().positive().nullable().optional(),
        }),
      )
      .default([]),
    /** "Mesma empresa escrita diferente": b vira um nome da ficha de a. "outra": não perguntar de novo. */
    same: z
      .array(z.object({ a: z.string().min(1), b: z.string().min(1), decision: z.enum(['mesma', 'outra']) }))
      .default([]),
    /** "Mesmo grupo": agrupa as referências marcadas (n:<nome> ou c:<id>); as desmarcadas ficam fora e não são perguntadas de novo. */
    groups: z
      .array(
        z.object({
          decision: z.enum(['agrupar', 'nao']),
          name: z.string().trim().max(120).default(''),
          members: z.array(z.string().min(3)).default([]),
          all: z.array(z.string().min(3)).min(2),
        }),
      )
      .default([]),
  });

  /** Passo 2: grava pesquisas, conciliações e respostas novas (as já importadas são ignoradas). */
  r.post('/:token/commit', (req, res) => {
    const p = pending.get(String(req.params.token));
    if (!p) throw new HttpError(410, 'A pré-visualização expirou. Envie o arquivo de novo.');
    const d = commitSchema.parse(req.body);
    const now = nowIso();
    const result = db.transaction(() => {
      // Pesquisas: cria ou atualiza o tipo e a empresa (a regra fica salva para as próximas importações).
      const surveyIds = new Map<string, { id: number; kind: string; company_id: number | null }>();
      const upsert = db.prepare(
        `INSERT INTO surveys (name, kind, company_id, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET kind = excluded.kind, company_id = excluded.company_id`,
      );
      for (const s of d.surveys) {
        upsert.run(s.name, s.kind, s.company_id, now);
        const row = db.prepare('SELECT id FROM surveys WHERE name = ?').get(s.name) as { id: number };
        surveyIds.set(s.name, { id: row.id, kind: s.kind, company_id: s.company_id });
      }
      const missingSurvey = [...new Set(p.rows.map((r) => r.survey))].find((n) => !surveyIds.has(n));
      if (missingSurvey) throw badRequest(`Defina o tipo da pesquisa "${missingSurvey}".`);

      // Conciliação de nomes. Quem foi apontado como "mesma empresa" de outro nome da planilha entra depois,
      // como um nome a mais da ficha do outro.
      const sameAs = new Map(d.same.filter((x) => x.decision === 'mesma' && x.a !== x.b).map((x) => [x.b, x.a]));
      const ignored = new Set<string>();
      let created = 0;
      let linked = 0;
      for (const n of d.names) {
        const row = p.rows.find((r) => r.norm === n.norm);
        if (!row) continue;
        if (sameAs.has(n.norm) && n.action !== 'ignore') continue;
        // Nome que só aparece em pesquisas "não importar" não vira cliente nem razão social.
        const onlyIgnored = p.rows.every((r) => r.norm !== n.norm || surveyIds.get(r.survey)!.kind === 'ignorar');
        if (n.action === 'ignore' || onlyIgnored) ignored.add(n.norm);
        else if (n.action === 'link') {
          if (!n.client_id || !db.prepare('SELECT 1 FROM clients WHERE id = ?').get(n.client_id)) throw badRequest(`Escolha o cliente para "${row.company}".`);
          addAlias(db, n.client_id, row.company);
          logChange(db, req.user, n.client_id, 'Razão social ligada', null, `${row.company} (importação)`);
          linked++;
        } else {
          const id = db
            .prepare(`INSERT INTO clients (name, origin, created_at, updated_at) VALUES (?, 'importacao', ?, ?)`)
            .run(row.company, now, now).lastInsertRowid;
          addAlias(db, id, row.company);
          created++;
        }
      }

      const aliasOf = db.prepare('SELECT client_id FROM client_aliases WHERE norm = ?');
      for (const [b, a] of sameAs) {
        const row = p.rows.find((r) => r.norm === b);
        const target = (aliasOf.get(a) as { client_id: number } | undefined)?.client_id;
        if (!row || !target || (aliasOf.get(b) as { client_id: number } | undefined)) continue;
        addAlias(db, target, row.company);
        logChange(db, req.user, target, 'Razão social ligada', null, `${row.company} (importação, mesma empresa)`);
        linked++;
      }
      for (const x of d.same.filter((y) => y.decision === 'outra')) rememberPairs(db, 'outra_empresa', [x.a], [x.b], now);

      // Grupos.
      let grouped = 0;
      const clientOfRef = (ref: string) =>
        ref.startsWith('c:') ? Number(ref.slice(2)) : ((aliasOf.get(ref.slice(2)) as { client_id: number } | undefined)?.client_id ?? null);
      for (const g of d.groups) {
        const inside = g.decision === 'agrupar' ? g.members.filter((m) => g.all.includes(m)) : [];
        const outside = g.all.filter((m) => !inside.includes(m));
        if (inside.length >= 2) {
          if (!g.name) throw badRequest('Dê um nome ao grupo.');
          for (const ref of inside) {
            const clientId = clientOfRef(ref);
            if (clientId && db.prepare('SELECT 1 FROM clients WHERE id = ?').get(clientId)) {
              setClientGroup(db, req.user, clientId, g.name);
              grouped++;
            }
          }
        }
        // O que ficou fora não é perguntado de novo junto com os outros.
        const normsOf = (refs: string[]) => refs.flatMap((r) => refNorms(db, r));
        if (inside.length >= 2) rememberPairs(db, 'outro_grupo', normsOf(inside), normsOf(outside), now);
        else for (let i = 0; i < g.all.length; i++) rememberPairs(db, 'outro_grupo', normsOf([g.all[i]]), normsOf(g.all.slice(i + 1)), now);
      }
      const insert = db.prepare(
        `INSERT OR IGNORE INTO responses (survey_id, client_id, respondent_company, company_norm, respondent_name, created_key, responded_at, year, score, comment, import_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const addCompany = db.prepare('INSERT OR IGNORE INTO client_companies (client_id, company_id) VALUES (?, ?)');
      const importId = db
        .prepare(
          `INSERT INTO imports (file_name, user_id, user_name, rows_total, rows_new, rows_duplicate, rows_ignored, created_at) VALUES (?, ?, ?, ?, 0, 0, 0, ?)`,
        )
        .run(p.fileName, req.user!.id, req.user!.name, p.rows.length + p.invalid, now).lastInsertRowid;
      const findId = db.prepare('SELECT id FROM responses WHERE survey_id = ? AND company_norm = ? AND created_key = ?');
      const hasAnswers = db.prepare('SELECT 1 FROM response_answers WHERE response_id = ? LIMIT 1');
      const addAnswer = db.prepare('INSERT INTO response_answers (response_id, position, kind, question, score, answer) VALUES (?, ?, ?, ?, ?, ?)');
      let fresh = 0;
      let duplicate = 0;
      let skipped = p.invalid;
      for (const row of p.rows) {
        const s = surveyIds.get(row.survey)!;
        if (s.kind === 'ignorar' || ignored.has(row.norm)) {
          skipped++;
          continue;
        }
        const clientId = (aliasOf.get(row.norm) as { client_id: number } | undefined)?.client_id ?? null;
        const r = insert.run(s.id, clientId, row.company, row.norm, row.respondent, row.createdKey, row.respondedAt, row.year, row.score, row.comment, importId);
        if (r.changes) {
          fresh++;
          if (clientId && s.company_id) addCompany.run(clientId, s.company_id);
        } else duplicate++;
        // Perguntas e respostas: gravadas na primeira vez (também completa respostas importadas antes desta versão).
        const responseId = (findId.get(s.id, row.norm, row.createdKey) as { id: number }).id;
        if (row.answers.length && !hasAnswers.get(responseId)) row.answers.forEach((a, i) => addAnswer.run(responseId, i, a.kind, a.question, a.score, a.answer));
      }
      db.prepare('UPDATE imports SET rows_new = ?, rows_duplicate = ?, rows_ignored = ? WHERE id = ?').run(fresh, duplicate, skipped, importId);
      return { import_id: importId, new: fresh, duplicate, ignored: skipped, clients_created: created, names_linked: linked, clients_grouped: grouped };
    })();
    pending.delete(String(req.params.token));
    res.json(result);
  });

  return r;
}
