/**
 * Lógica de cores da ficha. Verde = bom, amarelo = atenção, vermelho = agir,
 * azul = informativo (sem juízo), neutro = sem cor / não preenchido.
 */
export type Color = 'verde' | 'amarelo' | 'vermelho' | 'azul' | 'neutro';

const RANK: Record<Color, number> = { neutro: 0, azul: 0, verde: 1, amarelo: 2, vermelho: 3 };

/** Pior cor entre as informadas (as informativas não contam). */
export function worst(colors: (Color | null | undefined)[]): Color {
  let best: Color = 'neutro';
  for (const c of colors) if (c && RANK[c] > RANK[best]) best = c;
  return best;
}

export interface Thresholds {
  scoreGreenMin: number;
  scoreAmberMin: number;
  signalsAmber: number;
  signalsRed: number;
}

/** Nota 0–10 (NPS e pós-venda): 9–10 verde, 7–8 amarelo, 0–6 vermelho (limites configuráveis). */
export function scoreColor(score: number | null | undefined, t: Thresholds): Color {
  if (score === null || score === undefined || Number.isNaN(score)) return 'neutro';
  if (score >= t.scoreGreenMin) return 'verde';
  if (score >= t.scoreAmberMin) return 'amarelo';
  return 'vermelho';
}

/** Classificação NPS de uma nota individual. */
export function npsClass(score: number, t: Thresholds): 'promotor' | 'neutro' | 'detrator' {
  if (score >= t.scoreGreenMin) return 'promotor';
  if (score >= t.scoreAmberMin) return 'neutro';
  return 'detrator';
}

export function signalsColor(count: number, t: Thresholds): Color {
  if (count >= t.signalsRed) return 'vermelho';
  if (count >= t.signalsAmber) return 'amarelo';
  return 'verde';
}
