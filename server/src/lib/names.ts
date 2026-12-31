/**
 * Normalização e semelhança de razões sociais, usadas para reconhecer o cliente na planilha
 * de pesquisas (a chave é o nome, não um código).
 */

/** Sufixos societários que não ajudam a distinguir empresas. */
const LEGAL = new Set(['LTDA', 'ME', 'EPP', 'EIRELI', 'SA', 'SS', 'S', 'A', 'CIA', 'LIMITADA', 'MEI', 'SLU', 'DE', 'DA', 'DO', 'DOS', 'DAS', 'E']);

/** Maiúsculas, sem acentos e pontuação, espaços únicos. Ex.: "Açaí & Cia. Ltda." → "ACAI CIA LTDA". */
export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function coreTokens(norm: string): string[] {
  const tokens = norm.split(' ').filter((t) => t && !LEGAL.has(t));
  return tokens.length ? tokens : norm.split(' ');
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Semelhança de 0 a 1 (coeficiente de Dice sobre bigramas, ignorando sufixos societários). */
export function similarity(aNorm: string, bNorm: string): number {
  const a = coreTokens(aNorm).join('');
  const b = coreTokens(bNorm).join('');
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const [g, n] of A) inter += Math.min(n, B.get(g) ?? 0);
  const total = Math.max(a.length - 1, 0) + Math.max(b.length - 1, 0);
  return total ? (2 * inter) / total : 0;
}

/**
 * Palavras que descrevem o ramo ou a forma da empresa e não a identificam: "AGIR Administração Imobiliária"
 * e "GESF Administração Imobiliária" não têm nada em comum além disso.
 */
const GENERIC = new Set([
  ...LEGAL,
  'EM', 'PARA', 'COM', 'NO', 'NA', 'NOS', 'NAS', 'O', 'OS', 'AS', 'I', 'II',
  'GRUPO', 'HOLDING', 'INSTITUTO', 'CONSORCIO', 'COOPERATIVA', 'ASSOCIACAO', 'FUNDACAO', 'SINDICATO', 'CONDOMINIO', 'IGREJA', 'SOCIEDADE',
  'INDIVIDUAL', 'SIMPLES', 'CENTRO', 'COLEGIO', 'ESCOLA', 'FACULDADE', 'CLINICA', 'HOSPITAL', 'LABORATORIO', 'FARMACIA', 'DROGARIA', 'POSTO',
  'SUPERMERCADO', 'MERCADINHO', 'MERCADO', 'PADARIA', 'RESTAURANTE', 'HOTEL', 'HOTEIS', 'POUSADA', 'CONSTRUTORA', 'CONSTRUCOES', 'CONSTRUCAO',
  'IMOBILIARIA', 'IMOBILIARIO', 'IMOBILIARIOS', 'DISTRIBUIDORA', 'DISTRIBUICAO', 'INDUSTRIA', 'INDUSTRIAS', 'INDUSTRIAL', 'INDUSTRIAIS',
  'COMERCIO', 'COMERCIAL', 'ATACADISTA', 'VAREJISTA', 'SERVICO', 'SERVICOS', 'TRANSPORTE', 'TRANSPORTES', 'LOGISTICA', 'AGROPECUARIA',
  'EMPREENDIMENTO', 'EMPREENDIMENTOS', 'PARTICIPACAO', 'PARTICIPACOES', 'SOCIETARIAS', 'INVESTIMENTO', 'INVESTIMENTOS', 'ADMINISTRACAO',
  'ADMINISTRADORA', 'GESTAO', 'INCORPORADORA', 'INCORPORACAO', 'INCORPORACOES', 'CONSULTORIA', 'ASSESSORIA', 'ADVOCACIA', 'ADVOGADOS',
  'ADVOGADOS', 'CONTABILIDADE', 'CONTABIL', 'TECNOLOGIA', 'SOLUCOES', 'SISTEMAS', 'SOFTWARE', 'INFORMATICA', 'ENGENHARIA', 'EDUCACAO',
  'EDUCACIONAL', 'SAUDE', 'MEDICOS', 'MEDICA', 'MEDICINA', 'ODONTOLOGIA', 'ODONTOLOGICA', 'ALIMENTOS', 'ALIMENTACAO', 'PRODUTOS', 'IMPORTADOS',
  'IMPORTACAO', 'EXPORTACAO', 'REPRESENTACOES', 'REPRESENTACAO', 'COMUNICACAO', 'INTEGRADA', 'MARKETING', 'PUBLICIDADE', 'EVENTOS', 'TURISMO',
  'VEICULOS', 'AUTO', 'PECAS', 'MATERIAIS', 'EQUIPAMENTOS', 'MAQUINAS', 'ENERGIA', 'SOLAR', 'AMBIENTAL', 'SEGUROS', 'CORRETORA', 'NEGOCIOS',
  'COMPARTILHADOS', 'CIVIS', 'BRASIL', 'NORDESTE', 'NORTE', 'SUL', 'NACIONAL', 'INTERNACIONAL',
]);

/** A parte do nome que identifica a empresa: "OMNI NATAL TECNOLOGIA LTDA" → ["OMNI", "NATAL"]. */
export function distinctiveTokens(norm: string): string[] {
  return norm.split(' ').filter((t) => t && !GENERIC.has(t));
}

function charSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const [g, n] of A) inter += Math.min(n, B.get(g) ?? 0);
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

/**
 * Como dois nomes da pesquisa se relacionam:
 * - "mesma_empresa": quase o mesmo nome, com diferença de digitação ("AMERICA … LRDA" × "AMERICAN … LTDA");
 * - "mesmo_grupo": mesmo nome próprio, resto diferente ("OMNI NATAL …" × "OMNI SALVADOR …");
 * - null: nada em comum além de palavras genéricas.
 */
export function relation(aNorm: string, bNorm: string): 'mesma_empresa' | 'mesmo_grupo' | null {
  if (aNorm === bNorm) return 'mesma_empresa';
  const a = distinctiveTokens(aNorm);
  const b = distinctiveTokens(bNorm);
  if (!a.length || !b.length) return null;
  const da = a.join(' ');
  const db = b.join(' ');
  const full = similarity(aNorm, bNorm);
  // Nome próprio igual ou quase (erro de digitação) e o resto do nome também quase igual.
  if (full >= 0.85 && charSimilarity(da.replace(/ /g, ''), db.replace(/ /g, '')) >= 0.85) return 'mesma_empresa';
  if (full >= 0.88 && charSimilarity(a[0], b[0]) >= 0.8) return 'mesma_empresa';
  if (a[0] === b[0] && a[0].length >= 3) return 'mesmo_grupo';
  return null;
}

/** Nome sugerido para o grupo: o nome próprio em comum, com só a inicial maiúscula ("OMNI" → "Omni"). */
export function groupNameFor(norms: string[]): string {
  const first = distinctiveTokens(norms[0]);
  let common = first;
  for (const n of norms.slice(1)) {
    const t = distinctiveTokens(n);
    let i = 0;
    while (i < common.length && i < t.length && common[i] === t[i]) i++;
    common = common.slice(0, i);
  }
  const words = common.length ? common : first.slice(0, 1);
  return words.map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(' ');
}
