import { Router } from 'express';
import { z } from 'zod';
import type { DB } from '../db/connection.js';
import { hashPassword, requireAdmin } from '../lib/auth.js';
import { idParam, notFound } from '../lib/http.js';
import { nowIso } from '../lib/time.js';
import { bool, requiredText, sentOnly } from '../lib/validation.js';

const ROLES = ['admin', 'gestor', 'colaborador'] as const;
const COLS = 'id, name, email, role, active, last_login_at, created_at';

export function usersRouter(db: DB) {
  const r = Router();

  /** Lista curta para escolher responsável (todos os perfis). */
  r.get('/options', (_req, res) => {
    res.json(db.prepare('SELECT id, name FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE').all());
  });

  r.get('/', requireAdmin, (_req, res) => {
    res.json(db.prepare(`SELECT ${COLS} FROM users ORDER BY active DESC, name COLLATE NOCASE`).all());
  });

  const schema = z.object({
    name: requiredText(120),
    email: z.string().trim().toLowerCase().email('e-mail inválido'),
    role: z.enum(ROLES),
    active: bool.default(true),
    password: z.string().min(8, 'mínimo de 8 caracteres').optional(),
  });

  r.post('/', requireAdmin, (req, res) => {
    const d = schema.extend({ password: z.string().min(8, 'mínimo de 8 caracteres') }).parse(req.body);
    const now = nowIso();
    const id = db
      .prepare('INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(d.name, d.email, hashPassword(d.password), d.role, d.active, now, now).lastInsertRowid;
    res.status(201).json(db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(id));
  });

  r.put('/:id', requireAdmin, (req, res) => {
    const id = idParam(req);
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw notFound('Usuário');
    const d = sentOnly(schema.partial().parse(req.body), req.body);
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const k of ['name', 'email', 'role', 'active'] as const) {
      if (k in d) {
        sets.push(`${k} = ?`);
        params.push(d[k]);
      }
    }
    if (d.password) {
      sets.push('password_hash = ?');
      params.push(hashPassword(d.password));
    }
    if (sets.length) db.prepare(`UPDATE users SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...params, nowIso(), id);
    // Desativado ou senha trocada: derruba as sessões abertas.
    if (d.active === false || d.password) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    res.json(db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(id));
  });

  return r;
}
