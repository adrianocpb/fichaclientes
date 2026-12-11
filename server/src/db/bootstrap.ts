import { hashPassword } from '../lib/auth.js';
import type { Color } from '../lib/colors.js';
import { DEFAULT_SETTINGS } from '../lib/settings.js';
import { nowIso } from '../lib/time.js';
import type { DB } from './connection.js';

export const DEFAULT_COMPANIES: [code: string, name: string, keywords: string][] = [
  ['RC', 'Rui Cadete', 'RUI CADETE'],
  ['BKP', 'BKP', 'BKP|BOOKEEPING'],
  ['DPI', 'DPI', 'DPI|DP INOVACAO'],
  ['STX', 'STX', 'STX'],
];

type Opt = [label: string, color: Color, description?: string];
interface IndicatorSeed {
  key: string;
  name: string;
  kind: 'options' | 'options_text' | 'text';
  source?: 'equipe' | 'segmentacao';
  help?: string;
  inHealth?: boolean;
  options?: Opt[];
}

export const DEFAULT_INDICATORS: IndicatorSeed[] = [
  {
    key: 'risco',
    name: 'Risco do negócio',
    kind: 'options',
    help: 'Risco do negócio do cliente (perfil tributário específico, operação arriscada etc.). Não é o risco de sair da carteira: isso é o radar de saída.',
    options: [
      ['Baixo', 'verde'],
      ['Médio', 'amarelo'],
      ['Alto', 'vermelho'],
    ],
  },
  {
    key: 'perfil',
    name: 'Perfil do cliente',
    kind: 'options',
    options: [
      ['Prático', 'azul', 'Quer resolver rápido. Prefere WhatsApp e e-mails curtos, reuniões objetivas e online. Mande a resposta, não o processo.'],
      ['Conservador', 'azul', 'Valoriza formalidade e previsibilidade. Receba na recepção, pelo nome e no horário; sala de reunião organizada, com café e material impresso; pauta antes e ata depois; evite mudanças de última hora.'],
      ['Arrojado', 'azul', 'Gosta de novidade e de números. Leve indicadores e propostas de melhoria; aceita testar ferramentas e caminhos novos.'],
    ],
  },
  {
    key: 'reunioes',
    name: 'Reuniões',
    kind: 'options',
    options: [
      ['Semanal', 'azul'],
      ['Mensal', 'azul'],
      ['Trimestral', 'azul'],
      ['Semestral', 'azul'],
    ],
  },
  {
    key: 'atendimento',
    name: 'Atendimento',
    kind: 'options',
    options: [
      ['Baixo', 'azul'],
      ['Médio', 'azul'],
      ['Alto', 'azul'],
    ],
  },
  {
    key: 'retorno',
    name: 'Retorno cliente → empresa',
    kind: 'options',
    options: [
      ['Menos de 24h', 'verde'],
      ['Mais de 24h', 'vermelho'],
    ],
  },
  {
    key: 'reclamacao',
    name: 'Reclamação recente',
    kind: 'options_text',
    help: 'Se sim, descreva a reclamação.',
    options: [
      ['Não', 'verde'],
      ['Sim', 'vermelho'],
    ],
  },
  {
    key: 'segmento',
    name: 'Segmento',
    kind: 'options',
    source: 'segmentacao',
    options: [
      ['Low touch', 'azul'],
      ['Mid touch', 'azul'],
      ['High touch', 'azul'],
    ],
  },
  {
    key: 'observacao',
    name: 'Observação qualitativa',
    kind: 'text',
    help: 'Há algo no seu jeito de atender esse cliente que o deixa satisfeito? O quê?',
  },
];

export const DEFAULT_SIGNALS = [
  'Reclamações repetidas',
  'Pedido de redução de honorário',
  'Pedido de documentos, backups ou acessos',
  'Atraso ou queda no envio de informações',
  'Cliente deixa de responder ou some das reuniões',
  'Atraso no pagamento',
  'Mudança de sócio, gestor(a) ou responsável financeiro no cliente',
];

/**
 * Primeira execução num banco vazio: cria o administrador inicial, as empresas, os termômetros
 * padrão, os sinais do radar e os limites de cor. Não mexe em nada que já exista.
 */
export function bootstrap(db: DB) {
  const now = nowIso();
  const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

  db.transaction(() => {
    if (count('users') === 0) {
      const email = (process.env.ADMIN_EMAIL ?? 'admin@empresa.com').toLowerCase();
      if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSWORD) {
        throw new Error('Defina ADMIN_PASSWORD (segredo) para criar o primeiro administrador em produção.');
      }
      const password = process.env.ADMIN_PASSWORD ?? 'admin123';
      db.prepare(
        `INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, 'admin', 1, ?, ?)`,
      ).run('Administrador', email, hashPassword(password), now, now);
      if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
        console.log(`Administrador inicial criado: ${email} (troque a senha em Admin › Usuários).`);
      }
    }
    if (count('companies') === 0) {
      const ins = db.prepare('INSERT INTO companies (code, name, keywords, position) VALUES (?, ?, ?, ?)');
      DEFAULT_COMPANIES.forEach(([code, name, kw], i) => ins.run(code, name, kw, i + 1));
    }
    if (count('indicators') === 0) {
      const insI = db.prepare(
        `INSERT INTO indicators (key, name, kind, source, help, in_health, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const insO = db.prepare(
        'INSERT INTO indicator_options (indicator_id, label, color, description, position) VALUES (?, ?, ?, ?, ?)',
      );
      DEFAULT_INDICATORS.forEach((ind, i) => {
        const id = insI.run(ind.key, ind.name, ind.kind, ind.source ?? 'equipe', ind.help ?? null, ind.inHealth ? 1 : 0, i + 1, now, now)
          .lastInsertRowid;
        (ind.options ?? []).forEach(([label, color, desc], j) => insO.run(id, label, color, desc ?? null, j + 1));
      });
    }
    if (count('signals') === 0) {
      const ins = db.prepare('INSERT INTO signals (label, position) VALUES (?, ?)');
      DEFAULT_SIGNALS.forEach((s, i) => ins.run(s, i + 1));
    }
    const insS = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insS.run(k, v);
  })();
}
