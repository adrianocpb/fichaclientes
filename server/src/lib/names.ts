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
