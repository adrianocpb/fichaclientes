import { Router } from 'express';
import { z } from 'zod';
import type { DB } from '../db/connection.js';
import { requireAdmin, type AuthUser } from '../lib/auth.js';
import { HttpError, idParam, notFound } from '../lib/http.js';
import { nowIso } from '../lib/time.js';
import { requiredText } from '../lib/validation.js';
import { logChange } from './clients.js';

/**
 * Grupos de empresas (filiais, empresas do mesmo dono). A ficha e as notas são de cada empresa;
 * o grupo serve para filtrar a carteira e mostrar, na ficha, como estão as outras empresas do grupo.
 */

/** Põe a ficha no grupo com esse nome (cria se não existir), ou tira de qualquer grupo (nome nulo). */
export function setClientGroup(db: DB, user: AuthUser | undefined, clientId: number, groupName: string | null) {
  const before = db
    .prepare('SELECT c.group_id, g.name FROM clients c LEFT JOIN client_groups g ON g.id = c.group_id WHERE c.id = ?')
    .get(clientId) as { group_id: number | null; name: string | null } | undefined;
  if (!before) throw notFound('Cliente');
  let groupId: number | null = null;
  const name = groupName?.trim() || null;
  if (name) {
    const found = db.prepare('SELECT id FROM client_groups WHERE name = ?').get(name) as { id: number } | undefined;
    groupId = found?.id ?? Number(db.prepare('INSERT INTO client_groups (name, created_at) VALUES (?, ?)').run(name, nowIso()).lastInsertRowid);
  }
  if (groupId === before.group_id) return;
  db.prepare('UPDATE clients SET group_id = ?, updated_at = ? WHERE id = ?').run(groupId, nowIso(), clientId);
  const after = groupId ? (db.prepare('SELECT name FROM client_groups WHERE id = ?').get(groupId) as { name: string }).name : null;
  logChange(db, user, clientId, 'Grupo', before.name, after);
  if (before.group_id) dropIfEmpty(db, before.group_id);
}

function dropIfEmpty(db: DB, groupId: number) {
  const n = (db.prepare('SELECT COUNT(*) AS n FROM clients WHERE group_id = ?').get(groupId) as { n: number }).n;
  if (!n) db.prepare('DELETE FROM client_groups WHERE id = ?').run(groupId);
}

export function groupsRouter(db: DB) {
  const r = Router();

  r.get('/', (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT g.id, g.name, COUNT(c.id) AS clients FROM client_groups g LEFT JOIN clients c ON c.group_id = g.id
            GROUP BY g.id ORDER BY g.name COLLATE NOCASE`,
        )
        .all(),
    );
  });

  /** Renomeia o grupo (vale para todas as fichas dele). */
  r.put('/:id', requireAdmin, (req, res) => {
    const id = idParam(req);
    const group = db.prepare('SELECT id, name FROM client_groups WHERE id = ?').get(id) as { id: number; name: string } | undefined;
    if (!group) throw notFound('Grupo');
    const { name } = z.object({ name: requiredText(120) }).parse(req.body);
    const clash = db.prepare('SELECT id FROM client_groups WHERE name = ? AND id <> ?').get(name, id);
    if (clash) throw new HttpError(409, 'Já existe um grupo com esse nome.');
    db.transaction(() => {
      db.prepare('UPDATE client_groups SET name = ? WHERE id = ?').run(name, id);
      const members = db.prepare('SELECT id FROM clients WHERE group_id = ?').all(id) as { id: number }[];
      for (const m of members) logChange(db, req.user, m.id, 'Grupo', group.name, name);
    })();
    res.json({ ok: true });
  });

  return r;
}
