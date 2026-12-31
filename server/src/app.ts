import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { config } from './config.js';
import type { DB } from './db/connection.js';
import { requireAuth, requireManager, sessionMiddleware } from './lib/auth.js';
import { errorHandler, HttpError } from './lib/http.js';
import { securityHeaders } from './lib/security.js';
import { todayLocal } from './lib/time.js';
import { authRouter } from './modules/auth.js';
import { catalogRouter } from './modules/catalog.js';
import { clientsRouter } from './modules/clients.js';
import { groupsRouter } from './modules/groups.js';
import { importsRouter } from './modules/imports.js';
import { usersRouter } from './modules/users.js';

export function createApp(db: DB) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(sessionMiddleware(db));

  const api = express.Router();
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use('/auth', authRouter(db));
  api.use(requireAuth);
  api.get('/config', (_req, res) => res.json({ timezone: config.timezone, today: todayLocal() }));
  api.use('/clients', clientsRouter(db));
  api.use('/groups', groupsRouter(db));
  api.use('/catalog', catalogRouter(db));
  api.use('/users', usersRouter(db));
  api.use('/imports', requireManager, importsRouter(db));
  api.use((_req, _res, next) => next(new HttpError(404, 'Rota não encontrada.')));
  app.use('/api', api);

  // Em produção o próprio servidor entrega o frontend compilado (um único processo para deploy).
  if (fs.existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
