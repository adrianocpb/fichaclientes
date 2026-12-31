/**
 * Migrations versionadas. Cada entrada é aplicada uma única vez, em ordem, e registrada em
 * schema_migrations. Para evoluir o banco, adicione uma nova entrada ao final — nunca altere
 * uma migration já aplicada.
 */
export interface Migration {
  id: string;
  sql: string;
  /** Desliga as chaves estrangeiras durante a migration (troca de tabela). */
  foreignKeysOff?: boolean;
}

export const migrations: Migration[] = [
  {
    id: '001_inicial',
    sql: `
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  -- admin: tudo · gestor: edita todas as fichas e importa · colaborador: edita as fichas da sua carteira
  role TEXT NOT NULL CHECK (role IN ('admin', 'gestor', 'colaborador')),
  active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Empresas do grupo (Rui Cadete, BKP, DPI, STX). "keywords" reconhece a empresa no nome da pesquisa.
CREATE TABLE companies (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  -- Código do cliente no PAM: é o que vai no link (/cliente/<codigo>).
  pam_code TEXT UNIQUE,
  client_since TEXT,
  is_group INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'importacao')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE client_companies (
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  PRIMARY KEY (client_id, company_id)
);

-- Razões sociais / nomes que aparecem nas pesquisas. "norm" é o nome normalizado (chave da importação).
CREATE TABLE client_aliases (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  norm TEXT NOT NULL UNIQUE
);
CREATE INDEX client_aliases_client ON client_aliases(client_id);

-- Termômetros da ficha, configuráveis pelo administrador.
CREATE TABLE indicators (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  -- options: escolhe uma opção · options_text: opção + texto · text: só texto livre
  kind TEXT NOT NULL CHECK (kind IN ('options', 'options_text', 'text')),
  source TEXT NOT NULL DEFAULT 'equipe' CHECK (source IN ('equipe', 'segmentacao')),
  help TEXT,
  counts_for_completeness INTEGER NOT NULL DEFAULT 1,
  -- Entra no cálculo da "saúde do cliente" (pior cor entre os que entram).
  in_health INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE indicator_options (
  id INTEGER PRIMARY KEY,
  indicator_id INTEGER NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  -- Boas práticas / significado da opção (aparece na ficha e no modal de edição).
  description TEXT,
  color TEXT NOT NULL DEFAULT 'azul' CHECK (color IN ('verde', 'amarelo', 'vermelho', 'azul', 'neutro')),
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

-- Valor atual de cada termômetro por cliente (o histórico fica em change_log).
CREATE TABLE client_values (
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  indicator_id INTEGER NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
  option_id INTEGER REFERENCES indicator_options(id),
  text TEXT,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (client_id, indicator_id)
);

-- Radar de saída: sinais configuráveis; um sinal marcado para um cliente é uma linha em client_signals.
CREATE TABLE signals (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE client_signals (
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  signal_id INTEGER NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
  note TEXT,
  marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  marked_at TEXT NOT NULL,
  PRIMARY KEY (client_id, signal_id)
);

-- Log de alterações de termômetros, radar e cadastro da ficha (quem, de → para, quando, por quê).
CREATE TABLE change_log (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  from_value TEXT,
  to_value TEXT,
  reason TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX change_log_client ON change_log(client_id, created_at);

-- Pesquisas encontradas nas planilhas: nome → tipo (NPS anual / pós-venda) e empresa.
CREATE TABLE surveys (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('nps', 'pos_venda', 'ignorar')),
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE imports (
  id INTEGER PRIMARY KEY,
  file_name TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT,
  rows_total INTEGER NOT NULL,
  rows_new INTEGER NOT NULL,
  rows_duplicate INTEGER NOT NULL,
  rows_ignored INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- Respostas importadas (série completa: nunca são sobrescritas). Sem e-mail, telefone ou IP (LGPD).
CREATE TABLE responses (
  id INTEGER PRIMARY KEY,
  survey_id INTEGER NOT NULL REFERENCES surveys(id),
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  respondent_company TEXT NOT NULL,
  company_norm TEXT NOT NULL,
  respondent_name TEXT,
  created_key TEXT NOT NULL,
  responded_at TEXT NOT NULL,
  year INTEGER NOT NULL,
  scale_max INTEGER NOT NULL DEFAULT 10,
  score REAL,
  comment TEXT,
  import_id INTEGER REFERENCES imports(id) ON DELETE SET NULL,
  UNIQUE (survey_id, company_norm, created_key)
);
CREATE INDEX responses_client ON responses(client_id, responded_at);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
  },
  {
    // Risco passa a ser do negócio do cliente (não entra mais na saúde) e o atendimento vira informativo.
    id: '002_risco_negocio_atendimento_informativo',
    sql: `
UPDATE indicators SET in_health = 0,
  help = 'Risco do negócio do cliente (perfil tributário específico, operação arriscada etc.). Não é o risco de sair da carteira: isso é o radar de saída.'
  WHERE key = 'risco';
UPDATE indicator_options SET color = 'azul' WHERE indicator_id IN (SELECT id FROM indicators WHERE key = 'atendimento');
`,
  },
  {
    // Interpretação curta de cada opção e de cada sinal, usada no resumo da ficha.
    id: '003_interpretacoes',
    sql: `
ALTER TABLE indicator_options ADD COLUMN interpretation TEXT;
ALTER TABLE signals ADD COLUMN interpretation TEXT;
`,
  },
  {
    // Checklist de particularidades do cliente (o modelo fica em lib/particularidades.ts).
    // Acessos guardam o login (value) e onde a senha está guardada (note): senha não entra aqui.
    id: '004_particularidades',
    sql: `
CREATE TABLE client_particularities (
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  value TEXT,
  note TEXT,
  not_applicable INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by_name TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (client_id, item_key)
);
`,
  },
  {
    // Detalhe de cada resposta: as perguntas da pesquisa com nota e comentário, e a classificação
    // dos comentários feita na ferramenta de pesquisa (elogio, reclamação, sugestão).
    id: '005_respostas_detalhe',
    sql: `
CREATE TABLE response_answers (
  id INTEGER PRIMARY KEY,
  response_id INTEGER NOT NULL REFERENCES responses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('nota', 'texto', 'etiqueta')),
  question TEXT NOT NULL,
  score REAL,
  answer TEXT
);
CREATE INDEX response_answers_response ON response_answers(response_id, position);
`,
  },
  {
    // A chave de duplicidade passa a ser envio + resposta (antes só o envio): contatos diferentes do mesmo
    // cliente no mesmo envio deixam de ser descartados. Ajusta as respostas já gravadas para a nova chave,
    // para que reimportar a planilha não as duplique.
    id: '006_chave_envio_resposta',
    sql: `
UPDATE responses SET created_key = created_key || '|' || responded_at
WHERE responded_at <> created_key AND instr(created_key, '|') = 0;
`,
  },
  {
    // Grupos: a ficha é de cada empresa (filial, razão social); o grupo só junta fichas para navegar e
    // perceber o efeito de uma nota ruim nas outras empresas. O grupo não tem nota própria.
    // As fichas que estavam marcadas como "grupo" viram um grupo com aquela ficha.
    // name_pairs guarda o "não" da importação (não é a mesma empresa / não são do mesmo grupo),
    // para não perguntar de novo; a = b em ordem alfabética.
    id: '007_grupos',
    sql: `
CREATE TABLE client_groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL
);
ALTER TABLE clients ADD COLUMN group_id INTEGER REFERENCES client_groups(id) ON DELETE SET NULL;
CREATE INDEX clients_group ON clients(group_id);
INSERT OR IGNORE INTO client_groups (name, created_at) SELECT name, MIN(created_at) FROM clients WHERE is_group = 1 GROUP BY name;
UPDATE clients SET group_id = (SELECT g.id FROM client_groups g WHERE g.name = clients.name) WHERE is_group = 1;
UPDATE clients SET is_group = 0;
CREATE TABLE name_pairs (
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('outra_empresa', 'outro_grupo')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (a, b, kind)
);
`,
  },
];
