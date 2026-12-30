import type { ClientDetail, Color } from './api';
import { fmtDate, fmtScore, HEALTH_LABEL, NPS_LABEL } from './format';

/**
 * Resumo da ficha, montado por regras a partir do que está preenchido (sem IA: nada sai do sistema).
 * Cada item traz o dado e a sua interpretação: a das opções e sinais vem do cadastro (editável em
 * Admin); a do NPS e do pós-venda, das regras abaixo. Termômetros novos entram sozinhos, pela cor.
 */
export interface ResumoItem {
  /** O dado, ex.: "Risco do negócio: Alto". */
  head: string;
  /** O que isso quer dizer para o atendimento. */
  meaning?: string | null;
  /** Detalhe registrado pela equipe ou comentário do cliente. */
  note?: string | null;
  color: Color;
}

export interface Resumo {
  lead: string;
  next: string;
  atencao: ResumoItem[];
  bem: ResumoItem[];
  perfil: ResumoItem[];
  faltam: string[];
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

const NPS_MEANING = {
  promotor: 'o cliente recomendaria a empresa; é um bom momento para pedir indicações.',
  neutro: 'satisfeito, mas sem encanto; fica mais sensível a ofertas da concorrência.',
  detrator: 'o cliente está insatisfeito e pode falar mal da empresa; vale uma conversa para entender o motivo.',
} as const;

const POS_MEANING: Partial<Record<Color, string>> = {
  verde: 'a última entrega foi bem avaliada.',
  amarelo: 'a última entrega deixou a desejar em algum ponto; veja o comentário.',
  vermelho: 'a última entrega foi mal avaliada; retome o contato e trate o problema.',
};

export function buildResumo(c: ClientDetail): Resumo {
  const atencao: ResumoItem[] = [];
  const bem: ResumoItem[] = [];
  const perfil: ResumoItem[] = [];
  const motivos: { text: string; color: Color }[] = [];

  // Radar de saída
  const marcados = c.signals.filter((s) => s.marked);
  const signalColor: Color = c.signals_color === 'vermelho' ? 'vermelho' : 'amarelo';
  for (const s of marcados) atencao.push({ head: `Sinal de saída: ${s.label}`, meaning: s.interpretation, note: s.note, color: signalColor });
  if (marcados.length && (c.signals_color === 'vermelho' || c.signals_color === 'amarelo')) {
    motivos.push({ text: `${plural(marcados.length, 'sinal', 'sinais')} de saída no radar`, color: c.signals_color });
  }
  if (!marcados.length && c.signals.length) {
    bem.push({ head: 'Radar de saída: nenhum sinal marcado', meaning: 'sem indícios de que o cliente pense em sair.', color: 'verde' });
  }

  // Satisfação: cada empresa conta separada (a nota de uma não esconde a da outra).
  const multi = (c.nps_by_company.length + c.pos_by_company.length > 1) || c.companies.length > 1;
  const tag = (code: string | null) => (multi && code ? ` ${code}` : '');

  // NPS (média do ano mais recente de cada empresa)
  for (const n of c.nps_by_company) {
    const item: ResumoItem = {
      head: `NPS${tag(n.company_code)} ${n.year}: ${fmtScore(n.average)} (${lower(NPS_LABEL[n.class])}, ${plural(n.count, 'resposta', 'respostas')})`,
      meaning: NPS_MEANING[n.class],
      color: n.color,
    };
    if (n.color === 'verde') bem.push(item);
    else {
      atencao.push(item);
      motivos.push({ text: `NPS${tag(n.company_code)} ${fmtScore(n.average)}`, color: n.color });
    }
  }

  // Pós-venda (a última nota de cada empresa)
  for (const p of c.pos_by_company) {
    if (p.last_score === null) continue;
    const last = c.responses
      .filter((r) => r.kind === 'pos_venda' && r.company_code === p.company_code)
      .sort((a, b) => b.responded_at.localeCompare(a.responded_at))[0];
    const item: ResumoItem = {
      head: `Pós-venda${tag(p.company_code)}: última nota ${fmtScore(p.last_score)}, em ${fmtDate(p.last_date)}`,
      meaning: POS_MEANING[p.color],
      note: last?.comment ? `“${last.comment}”` : null,
      color: p.color,
    };
    if (p.color === 'verde') bem.push(item);
    else {
      atencao.push(item);
      motivos.push({ text: `pós-venda${tag(p.company_code)} ${fmtScore(p.last_score)}`, color: p.color });
    }
  }

  // Termômetros, pela cor da opção escolhida
  for (const ind of c.indicators) {
    const v = c.values[String(ind.id)];
    if (ind.kind === 'text') {
      if (v?.text?.trim()) perfil.push({ head: ind.name, note: `“${v.text.trim()}”`, color: 'azul' });
      continue;
    }
    if (!v?.label) continue;
    const opt = ind.options.find((o) => o.id === v.option_id);
    const item: ResumoItem = { head: `${ind.name}: ${v.label}`, meaning: opt?.interpretation, note: v.text, color: v.color };
    if (v.color === 'vermelho' || v.color === 'amarelo') {
      atencao.push(item);
      if (ind.in_health) motivos.push({ text: `${lower(ind.name)} ${lower(v.label)}`, color: v.color });
    } else if (v.color === 'verde') bem.push(item);
    else perfil.push(item);
  }

  atencao.sort((a, b) => (a.color === b.color ? 0 : a.color === 'vermelho' ? -1 : 1));

  let lead: string;
  let next: string;
  if (c.health === 'vermelho' || c.health === 'amarelo') {
    const of = (color: Color) => motivos.filter((m) => m.color === color).map((m) => m.text);
    const main = of(c.health);
    const extra = c.health === 'vermelho' ? of('amarelo') : [];
    lead = `${HEALTH_LABEL[c.health]}${main.length ? `: ${main.join(', ')}.` : '.'}${extra.length ? ` Pede atenção: ${extra.join(', ')}.` : ''}`;
    next =
      c.health === 'vermelho'
        ? 'Priorize uma conversa com o cliente, de preferência com quem decide, para tratar os pontos de atenção.'
        : 'Acompanhe de perto e trate os pontos em amarelo antes que piorem.';
  } else if (c.health === 'verde') {
    lead = atencao.length ? 'Tranquilo no geral, com alguns pontos para acompanhar.' : 'Tranquilo: nada no vermelho ou no amarelo.';
    next = c.nps?.class === 'promotor' ? 'Relação saudável: mantenha o ritmo e aproveite para pedir indicações.' : 'Relação saudável: mantenha o ritmo de atendimento.';
  } else {
    lead = 'Ainda sem dados para avaliar a saúde: sem pesquisa respondida e sem sinais no radar.';
    next = 'Preencha os termômetros e acompanhe a próxima pesquisa para ter uma leitura da saúde.';
  }

  return { lead, next, atencao, bem, perfil, faltam: c.completeness.missing };
}
