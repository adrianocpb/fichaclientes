/**
 * Dados de DEMONSTRAÇÃO, todos fictícios. `npm run seed` APAGA o banco local e recria com eles.
 * Nunca rode em produção. Nada aqui vem das planilhas reais de pesquisa.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { hashPassword } from '../lib/auth.js';
import { normalizeName } from '../lib/names.js';
import { nowIso } from '../lib/time.js';
import { bootstrap } from './bootstrap.js';
import { type DB, migrate, openDatabase } from './connection.js';

export const DEMO_PASSWORD = 'demo1234';

interface DemoClient {
  name: string;
  pam: string;
  /** Quem preencheu os termômetros e o radar (só para o histórico da demonstração). */
  autor: string;
  companies: string[];
  aliases?: string[];
  /** Grupo de empresas (filiais): cada ficha tem as suas notas; o grupo é só para navegar. */
  group?: string;
  values: Record<string, string | [string, string]>;
  signals?: [number, string][];
  nps?: number[];
  pos?: number[];
  /** Pós-venda da Rui Cadete de um cliente que também tem o da DPI (`pos`). */
  posRc?: number[];
}

/** Perguntas fictícias de cada pesquisa (no formato da ferramenta de pesquisa). */
const QUESTIONS = {
  nps: ['Atendimento', 'Cordialidade', 'Retorno das Solicitações', 'Qualidade das informações', 'Impostos entregues no prazo', 'Balancetes mensais entregues'],
  posDpi: ['Atendimento', 'Cordialidade', 'Retorno das Solicitações', 'Folhas e impostos entregues no prazo', 'Admissões entregues no prazo', 'O que foi contratado está atendendo a sua expectativa?'],
  posRc: ['Atendimento', 'Cordialidade', 'Retorno das Solicitações', 'Implantação do Balancete inicial', 'O que foi contratado está atendendo a sua expectativa?'],
};

const CLIENTS: DemoClient[] = [
  {
    name: 'Sol Nascente Natal',
    pam: '10432',
    autor: 'Ana Souza',
    companies: ['RC', 'DPI'],
    posRc: [6],
    group: 'Sol Nascente',
    // Nome atual e nome antigo da mesma empresa (a filial de Mossoró tem ficha própria).
    aliases: ['SOL NASCENTE NATAL LTDA', 'SOL NASCENTE COMERCIO LTDA'],
    values: { risco: 'Alto', perfil: 'Conservador', atendimento: 'Alto', retorno: 'Menos de 24h', reclamacao: ['Sim', 'Atraso na folha de outubro'], segmento: 'High touch' },
    signals: [
      [1, '2 reclamações de folha em outubro e novembro'],
      [3, 'Pediu backup do sistema contábil e acesso ao e-CAC'],
      [5, 'Faltou às duas últimas reuniões mensais'],
    ],
    nps: [10, 9],
    pos: [10, 8],
  },
  {
    name: 'Construtora Horizonte',
    pam: '10377',
    autor: 'Bruno Lima',
    companies: ['RC'],
    aliases: ['CONSTRUTORA HORIZONTE LTDA'],
    values: { risco: 'Alto', perfil: 'Arrojado', atendimento: 'Médio', retorno: 'Mais de 24h', reunioes: 'Trimestral', reclamacao: 'Não', segmento: 'Mid touch', observacao: 'Gosta de receber o relatório antes da reunião.' },
    signals: [
      [2, 'Pediu revisão do contrato'],
      [4, 'Balancetes de setembro e outubro chegaram atrasados'],
      [6, 'Duas mensalidades em aberto'],
      [7, 'Novo diretor financeiro desde novembro'],
    ],
    nps: [3],
  },
  {
    name: 'Alfa Distribuidora',
    pam: '10218',
    autor: 'Carla Mendes',
    companies: ['RC', 'BKP'],
    aliases: ['ALFA DISTRIBUIDORA DE ALIMENTOS EIRELI'],
    values: { risco: 'Alto', perfil: 'Prático', atendimento: 'Médio', retorno: 'Menos de 24h', reunioes: 'Mensal', reclamacao: 'Não', segmento: 'Mid touch', observacao: 'Responde rápido pelo WhatsApp.' },
    signals: [[1, 'Reclamou duas vezes do prazo do fechamento']],
    nps: [7],
    pos: [10],
  },
  {
    name: 'Clínica Vida Plena',
    pam: '10611',
    autor: 'Ana Souza',
    companies: ['RC'],
    values: { risco: 'Alto', atendimento: 'Baixo', retorno: 'Mais de 24h', reclamacao: ['Sim', 'Erro na guia de ISS'] },
    signals: [
      [1, ''],
      [3, 'Pediu cópia de todos os arquivos'],
      [4, ''],
      [5, ''],
      [6, ''],
    ],
  },
  {
    name: 'TechNorte Software',
    pam: '10501',
    autor: 'Bruno Lima',
    companies: ['RC'],
    aliases: ['TECHNORTE SOFTWARE LTDA'],
    values: { risco: 'Baixo', perfil: 'Arrojado', atendimento: 'Alto', retorno: 'Menos de 24h', reunioes: 'Semanal', reclamacao: 'Não', segmento: 'High touch', observacao: 'Valoriza indicadores mensais em painel.' },
    nps: [8, 9],
    pos: [9],
  },
  {
    name: 'Padaria Trigo Fino',
    pam: '10125',
    autor: 'Carla Mendes',
    companies: ['RC'],
    aliases: ['PADARIA TRIGO FINO LTDA ME'],
    values: { risco: 'Médio', perfil: 'Prático', atendimento: 'Médio', retorno: 'Menos de 24h', reunioes: 'Semestral', reclamacao: 'Não', segmento: 'Low touch' },
    nps: [10],
  },
  {
    name: 'Mercantil Costa Branca',
    pam: '10740',
    autor: 'Ana Souza',
    companies: ['RC', 'DPI'],
    aliases: ['MERCANTIL COSTA BRANCA LTDA'],
    values: { risco: 'Alto', perfil: 'Conservador', atendimento: 'Médio', retorno: 'Mais de 24h', reunioes: 'Mensal', reclamacao: 'Não', segmento: 'Mid touch' },
    signals: [
      [2, 'Comparou nosso valor com outro escritório'],
      [4, ''],
      [5, 'Não respondeu os últimos e-mails'],
    ],
    pos: [7],
  },
  {
    name: 'Ótica Visão Clara',
    pam: '10803',
    autor: 'Bruno Lima',
    companies: ['RC'],
    values: { risco: 'Baixo', perfil: 'Prático', atendimento: 'Alto', retorno: 'Menos de 24h', reunioes: 'Trimestral', reclamacao: 'Não', segmento: 'Low touch', observacao: 'Prefere reuniões curtas por vídeo.' },
    nps: [9],
  },
  {
    name: 'Agropecuária Serra Verde',
    pam: '10955',
    autor: 'Carla Mendes',
    companies: ['RC', 'STX'],
    values: { risco: 'Médio', perfil: 'Conservador', atendimento: 'Alto', retorno: 'Menos de 24h', reunioes: 'Mensal', reclamacao: 'Não', segmento: 'High touch' },
    signals: [[7, 'Filho do fundador assumiu a gestão']],
    nps: [8],
  },
  {
    name: 'Sol Nascente Mossoró',
    pam: '10433',
    autor: 'Ana Souza',
    companies: ['RC'],
    group: 'Sol Nascente',
    aliases: ['SOL NASCENTE MOSSORO LTDA'],
    values: { risco: 'Médio', perfil: 'Prático', atendimento: 'Médio', retorno: 'Menos de 24h', reunioes: 'Mensal', reclamacao: 'Não', segmento: 'Mid touch' },
    nps: [9],
  },
];

/** Popula um banco já migrado (usado pelo `npm run seed` e pelos testes). */
export function seedDemo(db: DB) {
  bootstrap(db);
  const now = nowIso();
  const users = [
    ['Ana Souza', 'ana@demo.com', 'colaborador'],
    ['Bruno Lima', 'bruno@demo.com', 'gestor'],
    ['Carla Mendes', 'carla@demo.com', 'colaborador'],
  ];
  const userId = new Map<string, number>();
  for (const [name, email, role] of users) {
    const id = db
      .prepare('INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)')
      .run(name, email, hashPassword(DEMO_PASSWORD), role, now, now).lastInsertRowid;
    userId.set(name, id);
  }
  const company = new Map((db.prepare('SELECT id, code FROM companies').all() as { id: number; code: string }[]).map((c) => [c.code, c.id]));
  const indicators = db.prepare('SELECT id, key FROM indicators').all() as { id: number; key: string }[];
  const optionId = db.prepare('SELECT id FROM indicator_options WHERE indicator_id = ? AND label = ?');
  const signals = db.prepare('SELECT id FROM signals ORDER BY position').all() as { id: number }[];

  const surveyIns = db.prepare('INSERT INTO surveys (name, kind, company_id, created_at) VALUES (?, ?, ?, ?)');
  const npsSurvey = surveyIns.run('Pesquisa Anual - RUI CADETE', 'nps', company.get('RC'), now).lastInsertRowid;
  const posSurvey = surveyIns.run('Pós Vendas - DPI', 'pos_venda', company.get('DPI'), now).lastInsertRowid;
  const posRcSurvey = surveyIns.run('Pós Vendas - RUI CADETE', 'pos_venda', company.get('RC'), now).lastInsertRowid;
  const answerIns = db.prepare('INSERT INTO response_answers (response_id, position, kind, question, score, answer) VALUES (?, ?, ?, ?, ?, ?)');
  /** Notas das perguntas em torno da nota geral; a mais baixa ganha um comentário. */
  const addAnswers = (responseId: number | bigint, questions: string[], score: number, seed: number) => {
    const notes = questions.map((_, i) => Math.max(0, Math.min(10, score + ([0, 1, -1, 0, -2, 1][(i + seed) % 6] ?? 0))));
    const low = notes.indexOf(Math.min(...notes));
    questions.forEach((q, i) => answerIns.run(responseId, i, 'nota', q, notes[i], i === low && notes[i] < 9 ? 'Prazo apertado no último mês.' : null));
    if (score >= 9) answerIns.run(responseId, questions.length, 'etiqueta', 'Elogio · Comunicação', null, 'Equipe sempre disponível e atenciosa.');
  };
  const respIns = db.prepare(
    `INSERT INTO responses (survey_id, client_id, respondent_company, company_norm, respondent_name, created_key, responded_at, year, score, comment)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  CLIENTS.forEach((c, ci) => {
    const id = db
      .prepare(`INSERT INTO clients (name, pam_code, client_since, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
      .run(c.name, c.pam, `${2018 + (ci % 6)}-03`, now, now).lastInsertRowid;
    if (c.group) {
      db.prepare('INSERT OR IGNORE INTO client_groups (name, created_at) VALUES (?, ?)').run(c.group, now);
      db.prepare('UPDATE clients SET group_id = (SELECT id FROM client_groups WHERE name = ?) WHERE id = ?').run(c.group, id);
    }
    for (const code of c.companies) db.prepare('INSERT INTO client_companies (client_id, company_id) VALUES (?, ?)').run(id, company.get(code));
    for (const a of new Set([c.name, ...(c.aliases ?? [])])) {
      db.prepare('INSERT INTO client_aliases (client_id, name, norm) VALUES (?, ?, ?)').run(id, a, normalizeName(a));
    }
    for (const [key, v] of Object.entries(c.values)) {
      const ind = indicators.find((i) => i.key === key)!;
      const [label, text] = Array.isArray(v) ? v : key === 'observacao' ? [null, v] : [v, null];
      const opt = label ? (optionId.get(ind.id, label) as { id: number }).id : null;
      db.prepare('INSERT INTO client_values (client_id, indicator_id, option_id, text, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        ind.id,
        opt,
        text,
        userId.get(c.autor),
        now,
      );
    }
    for (const [n, note] of c.signals ?? []) {
      db.prepare('INSERT INTO client_signals (client_id, signal_id, note, marked_by, marked_at) VALUES (?, ?, ?, ?, ?)').run(
        id,
        signals[n - 1].id,
        note || null,
        userId.get(c.autor),
        now,
      );
    }
    const alias = (c.aliases ?? [c.name])[0];
    (c.nps ?? []).forEach((score, i) => {
      const at = `2026-10-${String(10 + i * 3 + ci).padStart(2, '0')}T10:00:00`;
      const r = respIns.run(npsSurvey, id, alias, normalizeName(alias), `Contato ${i + 1}`, at, at, 2026, score, score >= 9 ? 'Confiança no trabalho da equipe.' : 'Pode melhorar o prazo de retorno.');
      addAnswers(r.lastInsertRowid, QUESTIONS.nps, score, ci + i);
    });
    // Pós-venda da DPI para quem tem DPI; senão, da Rui Cadete (coerente com as empresas do cliente).
    const posOf = c.companies.includes('DPI') ? { survey: posSurvey, questions: QUESTIONS.posDpi } : { survey: posRcSurvey, questions: QUESTIONS.posRc };
    (c.pos ?? []).forEach((score, i) => {
      const at = `2026-${String(9 + i).padStart(2, '0')}-${String(5 + ci).padStart(2, '0')}T15:00:00`;
      const r = respIns.run(posOf.survey, id, alias, normalizeName(alias), `Contato ${i + 1}`, at, at, 2026, score, score >= 9 ? 'Atendimento atencioso e proativo.' : 'Processos dependem de uma pessoa só.');
      addAnswers(r.lastInsertRowid, posOf.questions, score, ci + i + 2);
    });
    (c.posRc ?? []).forEach((score, i) => {
      const at = `2026-10-0${1 + i}T09:00:00`;
      const r = respIns.run(posRcSurvey, id, alias, normalizeName(alias), 'Financeiro', at, at, 2026, score, 'A implantação do balancete atrasou e faltou retorno nas primeiras semanas.');
      addAnswers(r.lastInsertRowid, QUESTIONS.posRc, score, i + 3);
    });
    if (ci === 0) {
      const ins = db.prepare(
        'INSERT INTO client_particularities (client_id, item_key, value, note, not_applicable, updated_by, updated_by_name, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const [key, value, note, na] of DEMO_PARTICULARITIES) ins.run(id, key, value, note, na ? 1 : 0, userId.get(c.autor), c.autor, now);
    }
  });
}

/** Particularidades fictícias do primeiro cliente da demonstração. */
const DEMO_PARTICULARITIES: [string, string | null, string | null, boolean?][] = [
  ['regime', 'Lucro Real', null],
  ['tipo_societario', 'S.A.', null],
  ['contatos_cliente', 'Marina (controller) e Paulo (financeiro), pelos contatos cadastrados no PAM.', null],
  ['canal_preferido', 'Prefere e-mail para documentos e WhatsApp só para urgências. Não ligar antes das 10h.', null],
  ['ecac', 'Procuração eletrônica', 'Procuração ativa até 03/2027'],
  ['pgdas', null, null, true],
  ['sefaz', 'SP · login da matriz', 'Cofre de senhas › Sol Nascente'],
  ['certificado', 'A1 da matriz', 'Vence em 15/02/2027'],
  ['beneficios', 'Sim', 'PAT'],
  ['retencoes', 'Sim', 'Retém ISS e CSRF de prestadores.'],
  ['emissao_notas', 'Sistema específico', 'ERP próprio, integrado por arquivo XML.'],
  ['processos', 'Não', null],
  ['datas_importantes', 'Alvará da filial vence em março. Licença ambiental renova em julho.', null],
  ['escrituracao_contabil', 'Mensal', null],
  ['prazo_documentos', 'Até o dia 5 do mês seguinte', null],
  ['funcionarios', '84', null],
  ['folha', 'Mensal', 'Adiantamento no dia 20.'],
];

// `npm run seed`: recria o banco local com os dados de demonstração.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(config.dbPath + suffix, { force: true });
  const db = openDatabase();
  migrate(db);
  seedDemo(db);
  console.log(`Banco de demonstração criado em ${config.dbPath}.`);
  console.log(`Entre com admin@empresa.com / admin123, ou ana@demo.com, bruno@demo.com, carla@demo.com (senha ${DEMO_PASSWORD}).`);
}
