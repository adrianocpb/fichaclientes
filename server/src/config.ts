import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// server/src (dev) ou server/dist (build) → raiz do repositório
const repoRoot = path.resolve(here, '..', '..');

/** Configuração central. Todas as variáveis de ambiente são lidas apenas aqui. */
export const config = {
  port: Number(process.env.PORT ?? 3002),
  dbPath: process.env.DB_PATH ?? path.join(repoRoot, 'data', 'app.db'),
  timezone: process.env.APP_TIMEZONE ?? 'America/Sao_Paulo',
  /** "Manter conectado": duração da sessão em dias. Sem marcar, a sessão dura 12 horas. */
  rememberHours: Number(process.env.SESSION_REMEMBER_HOURS ?? 24),
  shortSessionHours: Number(process.env.SESSION_SHORT_HOURS ?? 12),
  clientDist: path.join(repoRoot, 'client', 'dist'),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true',
  backupDir: process.env.BACKUP_DIR ?? '',
  backupKeep: Number(process.env.BACKUP_KEEP ?? 7),
};
