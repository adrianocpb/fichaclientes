/**
 * Validação prévia da importação: aponta nomes da planilha que parecem a mesma empresa escrita de outro
 * jeito, ou empresas que parecem do mesmo grupo (filiais). Quem decide é a pessoa; o "não" fica salvo
 * em name_pairs para não ser perguntado de novo.
 */
import type { DB } from '../db/connection.js';
import { distinctiveTokens, groupNameFor, relation } from './names.js';

export interface FileName {
  norm: string;
  name: string;
  status: 'reconhecido' | 'parecido' | 'nao_encontrado';
  client_id: number | null;
}

export interface SameSuggestion {
  a: string;
  b: string;
  name_a: string;
  name_b: string;
}

export interface GroupMember {
  /** "n:<nome normalizado>" para um nome novo da planilha; "c:<id>" para uma ficha que já existe. */
  ref: string;
  name: string;
  is_new: boolean;
  group_id: number | null;
  group_name: string | null;
}

export interface GroupSuggestion {
  key: string;
  suggested_name: string;
  group_id: number | null;
  members: GroupMember[];
}

interface Entity {
  ref: string;
  name: string;
  norms: string[];
  isNew: boolean;
  groupId: number | null;
  groupName: string | null;
}

const pairKey = (x: string, y: string) => (x < y ? [x, y] : [y, x]);

export function dismissedPairs(db: DB) {
  const rows = db.prepare('SELECT a, b, kind FROM name_pairs').all() as { a: string; b: string; kind: string }[];
  const set = new Set(rows.map((r) => `${r.kind}|${r.a}|${r.b}`));
  return (kind: 'outra_empresa' | 'outro_grupo', xs: string[], ys: string[]) =>
    xs.some((x) => ys.some((y) => set.has(`${kind}|${pairKey(x, y).join('|')}`)));
}

export function rememberPairs(db: DB, kind: 'outra_empresa' | 'outro_grupo', xs: string[], ys: string[], now: string) {
  const ins = db.prepare('INSERT OR IGNORE INTO name_pairs (a, b, kind, created_at) VALUES (?, ?, ?, ?)');
  for (const x of xs) for (const y of ys) if (x !== y) ins.run(...pairKey(x, y), kind, now);
}

/** Nomes normalizados de uma referência ("n:…" ou "c:<id>"). */
export function refNorms(db: DB, ref: string): string[] {
  if (ref.startsWith('n:')) return [ref.slice(2)];
  return (db.prepare('SELECT norm FROM client_aliases WHERE client_id = ?').all(Number(ref.slice(2))) as { norm: string }[]).map((r) => r.norm);
}

export function suggestRelations(db: DB, names: FileName[]): { same: SameSuggestion[]; groups: GroupSuggestion[] } {
  const dismissed = dismissedPairs(db);
  const fresh = names.filter((n) => n.status !== 'reconhecido');

  // Mesma empresa escrita diferente, entre nomes novos da mesma planilha (contra fichas que já existem,
  // a sugestão "parecido" da conciliação já cobre).
  const same: SameSuggestion[] = [];
  const inSame = new Set<string>();
  for (let i = 0; i < fresh.length; i++) {
    for (let j = i + 1; j < fresh.length; j++) {
      const [x, y] = [fresh[i], fresh[j]];
      if (relation(x.norm, y.norm) !== 'mesma_empresa' || dismissed('outra_empresa', [x.norm], [y.norm])) continue;
      // O nome com mais respostas costuma ser o certo: fica como "a" (a ficha), o outro vira só um nome dela.
      same.push({ a: x.norm, b: y.norm, name_a: x.name, name_b: y.name });
      inSame.add(x.norm).add(y.norm);
    }
  }

  // Grupos: entre os nomes da planilha e as fichas que já existem.
  const clients = db
    .prepare(
      `SELECT c.id, c.name, c.group_id, g.name AS group_name, a.norm
         FROM clients c JOIN client_aliases a ON a.client_id = c.id LEFT JOIN client_groups g ON g.id = c.group_id`,
    )
    .all() as { id: number; name: string; group_id: number | null; group_name: string | null; norm: string }[];
  const byClient = new Map<number, Entity>();
  for (const c of clients) {
    const e = byClient.get(c.id) ?? { ref: `c:${c.id}`, name: c.name, norms: [], isNew: false, groupId: c.group_id, groupName: c.group_name };
    e.norms.push(c.norm);
    byClient.set(c.id, e);
  }
  const freshEntities: Entity[] = fresh.map((n) => ({ ref: `n:${n.norm}`, name: n.name, norms: [n.norm], isNew: true, groupId: null, groupName: null }));
  const fileClientIds = new Set(names.filter((n) => n.status === 'reconhecido' && n.client_id).map((n) => n.client_id!));
  const entities = [...freshEntities, ...byClient.values()];

  const related = (x: Entity, y: Entity) =>
    x.norms.some((a) => y.norms.some((b) => relation(a, b) === 'mesmo_grupo')) &&
    !(x.groupId && x.groupId === y.groupId) &&
    !dismissed('outro_grupo', x.norms, y.norms) &&
    !(x.norms.some((a) => inSame.has(a)) && y.norms.some((b) => inSame.has(b)));

  // Só compara quem tem o mesmo nome próprio (primeira palavra que identifica a empresa).
  const buckets = new Map<string, Entity[]>();
  for (const e of entities) {
    for (const first of new Set(e.norms.map((n) => distinctiveTokens(n)[0]).filter(Boolean))) buckets.set(first, [...(buckets.get(first) ?? []), e]);
  }
  const parent = new Map<string, string>(entities.map((e) => [e.ref, e.ref]));
  const find = (r: string): string => (parent.get(r) === r ? r : find(parent.get(r)!));
  // Só pergunta o que envolve esta planilha: um nome novo, ou uma ficha que apareceu nela.
  const touches = (e: Entity) => e.isNew || fileClientIds.has(Number(e.ref.slice(2)));
  for (const bucket of buckets.values()) {
    for (let i = 0; i < bucket.length; i++) {
      for (let j = i + 1; j < bucket.length; j++) {
        const [x, y] = [bucket[i], bucket[j]];
        if ((touches(x) || touches(y)) && related(x, y)) parent.set(find(x.ref), find(y.ref));
      }
    }
  }
  const clusters = new Map<string, Entity[]>();
  for (const e of entities) clusters.set(find(e.ref), [...(clusters.get(find(e.ref)) ?? []), e]);
  const groups: GroupSuggestion[] = [];
  for (const members of clusters.values()) {
    if (members.length < 2) continue;
    // Uma ficha que já está num grupo: a sugestão é incluir os outros nele.
    const existing = members.find((m) => m.groupId);
    const key = members.map((m) => m.ref).sort().join(',');
    groups.push({
      key,
      suggested_name: existing?.groupName ?? groupNameFor(members.map((m) => m.norms[0])),
      group_id: existing?.groupId ?? null,
      members: members.map((m) => ({ ref: m.ref, name: m.name, is_new: m.isNew, group_id: m.groupId, group_name: m.groupName })),
    });
  }
  groups.sort((a, b) => a.suggested_name.localeCompare(b.suggested_name));
  return { same, groups };
}
