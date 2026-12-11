import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import type { DB } from '../db/connection.js';
import { SESSION_COOKIE, checkPassword, createSession, hashPassword } from '../lib/auth.js';
import { HttpError } from '../lib/http.js';
import { LoginThrottle } from '../lib/security.js';
import { nowIso } from '../lib/time.js';

export function authRouter(db: DB, throttle = new LoginThrottle()) {
  const r = Router();

  r.post('/login', (req, res) => {
    const { email, password, remember } = z
      .object({ email: z.string().trim().toLowerCase(), password: z.string(), remember: z.boolean().optional() })
      .parse(req.body);
    // Bloqueia após muitas senhas erradas (por IP e por e-mail) para dificultar adivinhação.
    const keys = [`ip:${req.ip}`, `email:${email}`];
    const wait = throttle.blockedFor(keys);
    if (wait) throw new HttpError(429, `Muitas tentativas de login. Tente novamente em ${wait} minuto(s).`);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      | { id: number; name: string; email: string; role: string; active: number; password_hash: string }
      | undefined;
    if (!user || !user.active || !checkPassword(password, user.password_hash)) {
      throttle.fail(keys);
      throw new HttpError(401, 'E-mail ou senha inválidos.');
    }
    throttle.succeed([`email:${email}`]);
    const keep = remember ?? true;
    const { token, expiresAt } = createSession(db, user.id, keep);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), user.id);
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      // Sem "manter conectado": cookie de sessão (some ao fechar o navegador).
      ...(keep ? { expires: expiresAt } : {}),
    });
    res.json({ id: user.id, name: user.name, email: user.email, role: user.role });
  });

  r.post('/logout', (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.clearCookie(SESSION_COOKIE);
    res.status(204).end();
  });

  r.get('/me', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Não autenticado.');
    res.json(req.user);
  });

  /** Troca da própria senha. */
  r.post('/password', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Não autenticado.');
    const { current, next } = z.object({ current: z.string(), next: z.string().min(8, 'mínimo de 8 caracteres') }).parse(req.body);
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id) as { password_hash: string };
    if (!checkPassword(current, row.password_hash)) throw new HttpError(400, 'Senha atual incorreta.');
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hashPassword(next), nowIso(), req.user.id);
    res.status(204).end();
  });

  return r;
}
