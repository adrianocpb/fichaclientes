import { useQuery } from '@tanstack/react-query';
import { MessageSquareQuote, ThumbsDown, ThumbsUp, Lightbulb } from 'lucide-react';
import { useState } from 'react';
import { ErrorBox, Modal, Spinner } from '../components/ui';
import { api, type Color, type CompanyScore, type PosVendaScore, type Settings, type SurveyResponse } from '../lib/api';
import { fmtDate, fmtScore, NPS_LABEL } from '../lib/format';

export type PesquisaAlvo = { kind: 'nps'; score: CompanyScore } | { kind: 'pos_venda'; score: PosVendaScore };

/** Janela sobreposta com a pesquisa de onde saiu a nota: cada resposta, com as perguntas, notas e comentários. */
export function PesquisaModal({ clientId, alvo, onClose }: { clientId: number; alvo: PesquisaAlvo; onClose: () => void }) {
  const { kind, score } = alvo;
  const q = useQuery({
    queryKey: ['pesquisas', clientId, kind, score.company_id],
    queryFn: () => api.get<SurveyResponse[]>(`/clients/${clientId}/pesquisas?kind=${kind}&company_id=${score.company_id ?? ''}`),
  });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/catalog/settings') });
  const [selected, setSelected] = useState<number | null>(null);

  const colorOf = (s: number | null): Color => {
    if (s === null) return 'neutro';
    const green = Number(settings.data?.score_green_min ?? 9);
    const amber = Number(settings.data?.score_amber_min ?? 7);
    return s >= green ? 'verde' : s >= amber ? 'amarelo' : 'vermelho';
  };

  const company = score.company_name ?? 'Sem empresa definida';
  const title = kind === 'nps' ? `NPS ${score.year} · ${company}` : `Pós-venda · ${company}`;
  const list = q.data ?? [];
  // Respostas que formam a nota: NPS = as do ano; pós-venda = só a última.
  const counted = new Set(kind === 'nps' ? list.filter((r) => r.year === score.year).map((r) => r.id) : list.slice(0, 1).map((r) => r.id));
  const current = list.find((r) => r.id === selected) ?? list[0];

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={
        <span>
          {title}
          <span className="sub mt-0.5 block font-normal">
            {kind === 'nps'
              ? `Média ${fmtScore(score.average)} (${NPS_LABEL[score.class].toLowerCase()}) de ${score.count} ${score.count === 1 ? 'resposta' : 'respostas'} em ${score.year}. É a nota que aparece na ficha.`
              : `A ficha mostra a última nota: ${fmtScore((score as PosVendaScore).last_score)}, em ${fmtDate((score as PosVendaScore).last_date)}.`}
          </span>
        </span>
      }
    >
      {q.isLoading && <Spinner />}
      <ErrorBox error={q.error} />
      {q.data && !list.length && <p className="text-muted">Nenhuma resposta encontrada.</p>}
      {current && (
        <div className="flex flex-col gap-5">
          {list.length > 1 && (
            <div className="flex flex-col gap-2">
              <p className="eyebrow text-muted">{list.length} respostas · escolha uma para ver</p>
              <div className="flex flex-wrap gap-2">
                {list.map((r) => {
                  const on = r.id === current.id;
                  return (
                    <button
                      key={r.id}
                      onClick={() => setSelected(r.id)}
                      aria-pressed={on}
                      className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-left text-[13px] transition ${
                        on ? 'border-action bg-paper' : 'border-line-2 hover:bg-hover'
                      } ${counted.has(r.id) ? '' : 'opacity-60'}`}
                    >
                      <span className={`chip c-${colorOf(r.score)}`}>{fmtScore(r.score)}</span>
                      <span>
                        <span className="block font-medium text-ink">{fmtDate(r.responded_at)}</span>
                        <span className="block text-muted">{r.respondent_name ?? r.respondent_company}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {kind === 'pos_venda' && <p className="sub">Só a mais recente conta na ficha; as anteriores ficam como histórico.</p>}
              {kind === 'nps' && list.some((r) => !counted.has(r.id)) && <p className="sub">As respostas mais apagadas são de anos anteriores e não entram na média de {score.year}.</p>}
            </div>
          )}

          <Resposta r={current} colorOf={colorOf} />

          <details className="sub border-t border-line pt-4">
            <summary className="cursor-pointer font-medium text-body">De onde vêm esses dados?</summary>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
              <li>
                <strong className="font-medium text-body">Nota geral:</strong> coluna “Evaluation” da planilha. É a pergunta principal da pesquisa, a mesma que a ferramenta usa para classificar
                promotor, neutro e detrator (coluna “Nps Status”). O texto dessa pergunta não vem na exportação.
              </li>
              <li>
                <strong className="font-medium text-body">Comentário em destaque:</strong> coluna “Nps Comment”, o comentário da pergunta principal.
              </li>
              <li>
                <strong className="font-medium text-body">Perguntas:</strong> colunas “&lt;pergunta&gt; Evaluation” (nota) e “&lt;pergunta&gt; Comment” (comentário daquela pergunta), na ordem da planilha.
              </li>
              <li>
                <strong className="font-medium text-body">Comentários classificados:</strong> colunas como “Comunicação” e “Conhecimento Técnico”, em que a ferramenta marca elogio, reclamação ou sugestão.
              </li>
            </ul>
          </details>
        </div>
      )}
    </Modal>
  );
}

const TAG_ICON: Record<string, typeof ThumbsUp> = { Elogio: ThumbsUp, Reclamação: ThumbsDown, Sugestão: Lightbulb };
const TAG_COLOR: Record<string, Color> = { Elogio: 'verde', Reclamação: 'vermelho', Sugestão: 'azul' };

function Resposta({ r, colorOf }: { r: SurveyResponse; colorOf: (s: number | null) => Color }) {
  const notas = r.answers.filter((a) => a.kind === 'nota');
  const textos = r.answers.filter((a) => a.kind === 'texto');
  const etiquetas = r.answers.filter((a) => a.kind === 'etiqueta');
  const geral = colorOf(r.score);

  return (
    <article className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-5 rounded-md bg-paper px-5 py-4">
        <span className={`flex size-16 shrink-0 flex-col items-center justify-center rounded-md c-${geral}`}>
          <span className="text-[26px] leading-none font-semibold">{fmtScore(r.score)}</span>
          <span className="text-[11px]">de 10</span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="h-item">Nota geral da experiência</p>
          <p className="sub">
            {r.survey_name} · respondida em {fmtDate(r.responded_at)}
          </p>
          <p className="sub">
            {r.respondent_company}
            {r.respondent_name ? ` · ${r.respondent_name}` : ''}
          </p>
        </div>
      </div>

      {r.comment && (
        <blockquote className="flex gap-3 border-l-2 border-line-2 pl-4">
          <MessageSquareQuote size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />
          <p className="text-ink italic">“{r.comment}”</p>
        </blockquote>
      )}

      {notas.length > 0 ? (
        <section>
          <h3 className="eyebrow mb-2 text-muted">Perguntas</h3>
          <ul className="rounded-md border border-line">
            {notas.map((a, i) => {
              const c = colorOf(a.score);
              return (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-line px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_160px_40px]">
                  <span className="text-ink">{a.question}</span>
                  <span className="hidden h-1.5 overflow-hidden rounded-full bg-[#e3e3de] sm:block" aria-hidden>
                    {a.score !== null && <span className={`block h-full rounded-full dot-${c}`} style={{ width: `${a.score * 10}%` }} />}
                  </span>
                  <span className={`chip justify-self-end c-${c}`}>{a.score === null ? 'N/A' : fmtScore(a.score)}</span>
                  {a.answer && <span className="sub col-span-full">“{a.answer}”</span>}
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <p className="sub rounded-md border border-dashed border-line-2 px-4 py-3">
          Esta resposta foi importada antes de o sistema guardar as perguntas. Importe a planilha de novo para completar: as notas não são duplicadas.
        </p>
      )}

      {textos.map((a, i) => (
        <section key={i}>
          <h3 className="eyebrow mb-1 text-muted">{a.question}</h3>
          <p>{a.answer}</p>
        </section>
      ))}

      {etiquetas.length > 0 && (
        <section>
          <h3 className="eyebrow mb-2 text-muted">Comentários classificados</h3>
          <ul className="flex flex-col gap-2">
            {etiquetas.map((a, i) => {
              const tipo = a.question.split(' · ')[0];
              const Icon = TAG_ICON[tipo] ?? MessageSquareQuote;
              return (
                <li key={i} className="flex gap-3">
                  <span className={`chip h-fit c-${TAG_COLOR[tipo] ?? 'neutro'}`}>
                    <Icon size={13} aria-hidden />
                    {a.question}
                  </span>
                  <span>{a.answer}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </article>
  );
}
