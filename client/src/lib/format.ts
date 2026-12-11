import type { Color } from './api';

const tz = 'America/Sao_Paulo';

/** "2026-12-02T13:14:00.000Z" (instante) ou "2026-12-02T10:14:00" (horário local da planilha). */
export function fmtDateTime(s: string | null | undefined) {
  if (!s) return '—';
  const local = !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s);
  const d = new Date(local ? `${s}-03:00` : s);
  return d.toLocaleString('pt-BR', { timeZone: tz, day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function fmtDate(s: string | null | undefined) {
  if (!s) return '—';
  const local = !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s);
  const d = new Date(local ? `${s.length === 10 ? `${s}T12:00:00` : s}-03:00` : s);
  return d.toLocaleDateString('pt-BR', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' });
}

export const fmtScore = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }));

export const HEALTH_LABEL: Record<Color, string> = {
  verde: 'Tranquilo',
  amarelo: 'Atenção',
  vermelho: 'Agir agora',
  azul: 'Informativo',
  neutro: 'Sem dados',
};

export const NPS_LABEL = { promotor: 'Promotor', neutro: 'Neutro', detrator: 'Detrator' } as const;

export const ROLE_LABEL = { admin: 'Admin', gestor: 'Gestor', colaborador: 'Colaborador' } as const;

export const COLOR_LABEL: Record<Color, string> = { verde: 'Verde · bom', amarelo: 'Amarelo · atenção', vermelho: 'Vermelho · agir', azul: 'Azul · informativo', neutro: 'Sem cor' };
