import { createApp } from './app.js';
import { config } from './config.js';
import { applyPendingImport, dailyBackup } from './db/backup.js';
import { bootstrap } from './db/bootstrap.js';
import { migrate, openDatabase } from './db/connection.js';

if (applyPendingImport()) console.log('Banco importado de app-import.db (o anterior foi guardado em backups/).');
const db = openDatabase();
const applied = migrate(db);
if (applied.length) console.log(`Migrations aplicadas: ${applied.join(', ')}`);
bootstrap(db);

// Backup: uma cópia por dia do banco (na subida e a cada hora verifica se a do dia já existe).
const backup = () => {
  try {
    const file = dailyBackup(db);
    if (file) console.log(`Backup do banco: ${file}`);
  } catch (err) {
    console.error('Falha no backup do banco:', err);
  }
};
backup();
setInterval(backup, 60 * 60 * 1000).unref();

createApp(db).listen(config.port, () => {
  console.log(`API em http://localhost:${config.port} (fuso: ${config.timezone}, banco: ${config.dbPath})`);
});
