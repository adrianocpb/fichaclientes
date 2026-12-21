import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Chip, ErrorBox, Modal, SignalBar, Spinner } from '../components/ui';
import { api, type ClientDetail, type Indicator, type Settings, type SignalRow } from '../lib/api';
import { fmtDate, fmtDateTime, fmtScore, HEALTH_LABEL, NPS_LABEL } from '../lib/format';
import { buildResumo, type ResumoItem } from '../lib/resumo';

function useSavedList() {
  try {
    return JSON.parse(sessionStorage.getItem('fc:list') ?? 'null') as { ids: number[]; search: string } | null;
  } catch {
    return null;
  }
}

export function FichaPage() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['client', id], queryFn: () => api.get<ClientDetail>(`/clients/${id}`) });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/catalog/settings') });
  const [editing, setEditing] = useState<Indicator | null>(null);
  const [allResponses, setAllResponses] = useState(false);
  const saved = useSavedList();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['client', id] });
    qc.invalidateQueries({ queryKey: ['clients'] });
  };

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const c = q.data!;
  const pos = saved?.ids.indexOf(id) ?? -1;
  const prev = pos > 0 ? saved!.ids[pos - 1] : null;
  const next = pos >= 0 && pos < saved!.ids.length - 1 ? saved!.ids[pos + 1] : null;
  const back = `/${saved?.search ? `?${saved.search}` : ''}`;
  const pct = c.completeness.total ? Math.round((c.completeness.filled / c.completeness.total) * 100) : 100;
  const segment = c.indicators.find((i) => i.key === 'segmento');
  const segValue = segment ? c.values[String(segment.id)] : undefined;
  const nps = c.responses.filter((r) => r.kind === 'nps');
  const posV = c.responses.filter((r) => r.kind === 'pos_venda');
  const npsYears = [...new Set(nps.map((r) => r.year))].sort((a, b) => b - a);
  const scoreColorOf = (s: number | null) => {
    if (s === null || !settings.data) return 'neutro';
    return s >= Number(settings.data.score_green_min) ? 'verde' : s >= Number(settings.data.score_amber_min) ? 'amarelo' : 'vermelho';
  };
  const guides = c.indicators
    .map((i) => ({ ind: i, opt: i.options.find((o) => o.id === c.values[String(i.id)]?.option_id) }))
    .filter((g) => g.opt?.description);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link to={back} className="text-action">
          ← Voltar à carteira
        </Link>
        {pos >= 0 && (
          <span className="ml-auto flex items-center gap-3">
            {prev ? <Link to={`/ficha/${prev}`} className="text-action">‹ Anterior</Link> : <span className="text-muted">‹ Anterior</span>}
            <span>
              {pos + 1} de {saved!.ids.length}
            </span>
            {next ? <Link to={`/ficha/${next}`} className="text-action">Próximo ›</Link> : <span className="text-muted">Próximo ›</span>}
          </span>
        )}
      </div>

      <section className="card flex flex-wrap items-start gap-x-8 gap-y-4 p-5">
        <div className="flex min-w-[min(420px,100%)] flex-1 flex-col gap-2">
          <h1 className="text-[32px] leading-tight font-bold">{c.name}</h1>
          <div className="flex flex-wrap gap-2">
            {c.is_group ? <Chip color="azul">Grupo · {c.aliases.length} razões sociais</Chip> : null}
            {c.companies.map((co) => (
              <Chip key={co.id} color="azul">
                {co.name}
              </Chip>
            ))}
            {segValue?.label && <Chip color="azul">{segValue.label}</Chip>}
            {!c.active && <Chip color="neutro">Inativo</Chip>}
          </div>
          <p className="text-sm text-muted">
            Código PAM {c.pam_code ?? '—'}
            {c.client_since ? ` · Cliente desde ${c.client_since}` : ''}
          </p>
          {c.aliases.length > 1 && <p className="text-sm text-muted">Razões sociais: {c.aliases.map((a) => a.name).join('; ')}</p>}
        </div>
        <div className="flex w-full max-w-[300px] flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-muted">Saúde do cliente</span>
            <Chip color={c.health}>{HEALTH_LABEL[c.health]}</Chip>
          </div>
          <a href="#radar" className={`text-sm font-semibold t-${c.signals_color}`}>
            {c.signals_count} de {c.signals.length} sinais de saída marcados
          </a>
          <span className="mt-1 text-[13px] text-muted">
            Ficha completa · {c.completeness.filled} de {c.completeness.total} campos
          </span>
          <div className="h-2.5 rounded-full bg-[#e6eaee]">
            <div className={`h-2.5 rounded-full ${pct >= 100 ? 'bg-[#1f9d55]' : pct >= 60 ? 'bg-[#e0a100]' : 'bg-[#d92d20]'}`} style={{ width: `${pct}%` }} />
          </div>
          {c.completeness.missing.length > 0 && <span className="text-[13px] text-muted">Falta: {c.completeness.missing.join(', ')}</span>}
        </div>
      </section>

      <ResumoCard c={c} />

      <h2 className="mt-2 text-xl font-bold">
        Satisfação <span className="text-[13px] font-normal text-muted">vem da importação da planilha, não é editável</span>
      </h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(340px,100%),1fr))] gap-4">
        <div className="card flex flex-col gap-3 p-4">
          <span className="text-[13px] text-muted">NPS · pesquisa anual</span>
          {c.nps ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className={`text-[44px] leading-none font-bold t-${c.nps.color}`}>{fmtScore(c.nps.average)}</span>
              <Chip color={c.nps.color}>{NPS_LABEL[c.nps.class]}</Chip>
              <span className="text-sm text-muted">
                {c.nps.count} {c.nps.count === 1 ? 'resposta' : 'respostas'} em {c.nps.year}
              </span>
            </div>
          ) : (
            <p className="text-muted">Ainda sem resposta na pesquisa anual.</p>
          )}
          {npsYears.length > 0 && (
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="th">Ano</th>
                  <th className="th">Média</th>
                  <th className="th">Respostas</th>
                  <th className="th">Pesquisa</th>
                </tr>
              </thead>
              <tbody>
                {npsYears.map((y) => {
                  const rs = nps.filter((r) => r.year === y && r.score !== null);
                  const avg = rs.length ? Math.round((rs.reduce((s, r) => s + r.score!, 0) / rs.length) * 10) / 10 : null;
                  return (
                    <tr key={y}>
                      <td className="td">{y}</td>
                      <td className="td">
                        <Chip color={scoreColorOf(avg)}>{fmtScore(avg)}</Chip>
                      </td>
                      <td className="td">{rs.length}</td>
                      <td className="td">{[...new Set(nps.filter((r) => r.year === y).map((r) => r.survey_name))].join('; ')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="card flex flex-col gap-3 p-4">
          <span className="text-[13px] text-muted">Pós-venda · última resposta</span>
          {c.pos_venda ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className={`text-[44px] leading-none font-bold t-${c.pos_venda.color}`}>{fmtScore(c.pos_venda.last_score)}</span>
              <span className="text-sm text-muted">
                {fmtDate(c.pos_venda.last_date)} · média {c.pos_venda.year}: {fmtScore(c.pos_venda.average)}
              </span>
            </div>
          ) : (
            <p className="text-muted">Ainda sem resposta de pós-venda.</p>
          )}
          {posV.length > 0 && (
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="th">Data</th>
                  <th className="th">Nota</th>
                  <th className="th">Comentário</th>
                </tr>
              </thead>
              <tbody>
                {posV.slice(0, 3).map((r) => (
                  <tr key={r.id}>
                    <td className="td whitespace-nowrap">
                      {fmtDate(r.responded_at)}
                      {r.company_code ? ` · ${r.company_code}` : ''}
                    </td>
                    <td className="td">
                      <Chip color={scoreColorOf(r.score)}>{fmtScore(r.score)}</Chip>
                    </td>
                    <td className="td">{r.comment ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {c.responses.length > 0 && (
        <div>
          <button className="btn-ghost text-sm" onClick={() => setAllResponses(!allResponses)}>
            {allResponses ? 'Esconder respostas' : `Ver todas as respostas (${c.responses.length})`}
          </button>
          {allResponses && (
            <div className="card mt-2 overflow-x-auto">
              <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr>
                    <th className="th">Data</th>
                    <th className="th">Pesquisa</th>
                    <th className="th">Razão social / quem respondeu</th>
                    <th className="th">Nota</th>
                    <th className="th">Comentário</th>
                  </tr>
                </thead>
                <tbody>
                  {c.responses.map((r) => (
                    <tr key={r.id}>
                      <td className="td whitespace-nowrap">{fmtDate(r.responded_at)}</td>
                      <td className="td">{r.survey_name}</td>
                      <td className="td">
                        {r.respondent_company}
                        {r.respondent_name ? ` · ${r.respondent_name}` : ''}
                      </td>
                      <td className="td">
                        <Chip color={scoreColorOf(r.score)}>{fmtScore(r.score)}</Chip>
                      </td>
                      <td className="td">{r.comment ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Radar client={c} onChange={refresh} />

      <h2 className="mt-2 text-xl font-bold">
        Termômetros <span className="text-[13px] font-normal text-muted">preenchidos pela equipe{c.can_edit ? ' · clique em Editar' : ''}</span>
      </h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(340px,100%),1fr))] gap-4">
        {c.indicators.map((ind) => {
          const v = c.values[String(ind.id)];
          const filled = ind.kind === 'text' ? !!v?.text : !!v?.option_id;
          return (
            <div key={ind.id} className={`card flex flex-col gap-2.5 p-4 ${filled ? '' : 'border-dashed'}`}>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[13px] text-muted">{ind.name}</span>
                {c.can_edit && (
                  <button className="btn-ghost -my-1 py-1 text-sm" onClick={() => setEditing(ind)}>
                    {filled ? 'Editar' : 'Preencher'}
                  </button>
                )}
              </div>
              {ind.kind !== 'text' && (
                <div className="flex overflow-hidden rounded-md border border-line-2">
                  {ind.options.map((o, i) => (
                    <span
                      key={o.id}
                      className={`flex-1 px-1 py-2 text-center text-[13px] ${i ? 'border-l border-line-2' : ''} ${v?.option_id === o.id ? `on-${o.color}` : 'text-muted'}`}
                    >
                      {o.label}
                    </span>
                  ))}
                </div>
              )}
              {ind.kind === 'text' && <p className="text-[15px]">{v?.text ?? <span className="text-muted">{ind.help ?? 'Não preenchido'}</span>}</p>}
              {ind.kind === 'options_text' && v?.text && <p className="text-sm">{v.text}</p>}
              <span className="text-[13px] text-muted">{filled ? `${v!.updated_by_name ?? '—'} · ${fmtDate(v!.updated_at)}` : 'Não preenchido'}</span>
            </div>
          );
        })}
      </div>

      {guides.map(({ ind, opt }) => (
        <section key={ind.id} className="card c-azul border-[#c4d4f3] p-4">
          <p className="text-[13px] font-semibold">
            {ind.name}: como atender um cliente {opt!.label}
          </p>
          <p className="mt-1 text-[15px] leading-relaxed text-ink">{opt!.description}</p>
        </section>
      ))}

      <section className="card flex flex-col gap-2 p-4">
        <span className="text-[13px] text-muted">Histórico de alterações (termômetros, radar e cadastro)</span>
        {c.log.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="th">Quando</th>
                  <th className="th">Quem</th>
                  <th className="th">Campo</th>
                  <th className="th">De → Para</th>
                  <th className="th">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {c.log.map((l) => (
                  <tr key={l.id}>
                    <td className="td whitespace-nowrap">{fmtDateTime(l.created_at)}</td>
                    <td className="td">{l.user_name ?? '—'}</td>
                    <td className="td">{l.field}</td>
                    <td className="td">
                      {l.from_value ?? '—'} → {l.to_value ?? '—'}
                    </td>
                    <td className="td">{l.reason ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted">Nenhuma alteração registrada ainda.</p>
        )}
      </section>

      {editing && <EditIndicator client={c} indicator={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}

function EditIndicator({ client, indicator, onClose, onSaved }: { client: ClientDetail; indicator: Indicator; onClose: () => void; onSaved: () => void }) {
  const current = client.values[String(indicator.id)];
  const [optionId, setOptionId] = useState<number | null>(current?.option_id ?? null);
  const [text, setText] = useState(current?.text ?? '');
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => api.put(`/clients/${client.id}/values/${indicator.id}`, { option_id: optionId, text, reason }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={indicator.name}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>
            Salvar
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-[15px] text-muted">
          {client.name}
          {current ? ` · atual: ${[current.label, current.text].filter(Boolean).join(' · ') || '—'} (${current.updated_by_name ?? '—'}, ${fmtDate(current.updated_at)})` : ' · ainda não preenchido'}
        </p>
        {indicator.kind !== 'text' &&
          indicator.options.map((o) => (
            <label
              key={o.id}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-[15px] ${optionId === o.id ? `on-${o.color} border-2 border-current` : 'border-line'}`}
            >
              <input type="radio" name="opt" className="mt-0.5 size-5" checked={optionId === o.id} onChange={() => setOptionId(o.id)} />
              <span>
                <strong>{o.label}</strong>
                {o.description && <span className="mt-1 block text-sm font-normal text-ink">{o.description}</span>}
              </span>
            </label>
          ))}
        {indicator.kind !== 'text' && optionId && (
          <button className="btn-ghost self-start text-sm" onClick={() => setOptionId(null)}>
            Limpar escolha
          </button>
        )}
        {indicator.kind !== 'options' && (
          <label className="flex flex-col gap-1">
            <span className="label mb-0">{indicator.help ?? 'Texto'}</span>
            <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="label mb-0">Por que mudou? (opcional, vai para o histórico)</span>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <ErrorBox error={save.error} />
      </div>
    </Modal>
  );
}

function Radar({ client, onChange }: { client: ClientDetail; onChange: () => void }) {
  const [unmark, setUnmark] = useState<SignalRow | null>(null);
  return (
    <section id="radar" className="card flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">
          Radar de saída <span className="text-[13px] font-normal text-muted">sinais de que o cliente pode estar pensando em sair</span>
        </h2>
        <span className="flex items-center gap-2.5">
          <SignalBar count={client.signals_count} total={client.signals.length} />
          <Chip color={client.signals_color}>
            {client.signals_count} {client.signals_count === 1 ? 'sinal' : 'sinais'} · {HEALTH_LABEL[client.signals_color].toLowerCase()}
          </Chip>
        </span>
      </div>
      <div className="hidden grid-cols-[28px_minmax(0,1.2fr)_minmax(0,1.6fr)_minmax(0,0.8fr)] gap-3 px-3 text-[13px] text-muted md:grid">
        <span />
        <span>Sinal</span>
        <span>Observação</span>
        <span>Marcado por</span>
      </div>
      {client.signals.map((s) => (
        <SignalLine key={s.id} client={client} signal={s} onChange={onChange} onUnmark={() => setUnmark(s)} />
      ))}
      {unmark && <UnmarkModal client={client} signal={unmark} onClose={() => setUnmark(null)} onDone={onChange} />}
    </section>
  );
}

function SignalLine({ client, signal, onChange, onUnmark }: { client: ClientDetail; signal: SignalRow; onChange: () => void; onUnmark: () => void }) {
  const [note, setNote] = useState(signal.note ?? '');
  useEffect(() => setNote(signal.note ?? ''), [signal.note]);
  const save = useMutation({
    mutationFn: (body: { marked: boolean; note: string }) => api.put(`/clients/${client.id}/signals/${signal.id}`, body),
    onSuccess: onChange,
  });
  const marked = !!signal.marked;
  const dirty = marked && note !== (signal.note ?? '');
  return (
    <div className={`grid grid-cols-[28px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 md:grid-cols-[28px_minmax(0,1.2fr)_minmax(0,1.6fr)_minmax(0,0.8fr)] ${marked ? 'c-vermelho border-[#f5c2bc]' : 'border-[#e6eaee]'}`}>
      <input
        type="checkbox"
        className="size-5"
        aria-label={signal.label}
        checked={marked}
        disabled={!client.can_edit || save.isPending}
        onChange={() => (marked ? onUnmark() : save.mutate({ marked: true, note }))}
      />
      <span className={`text-[15px] ${marked ? 'font-semibold' : 'text-ink'}`}>{signal.label}</span>
      <span className="col-start-2 flex gap-2 md:col-start-auto">
        <input
          className="input py-1.5"
          aria-label={`Observação: ${signal.label}`}
          placeholder="Observação"
          value={note}
          disabled={!client.can_edit}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && marked && dirty && save.mutate({ marked: true, note })}
        />
        {dirty && (
          <button className="btn-primary px-3 py-1.5 text-sm" onClick={() => save.mutate({ marked: true, note })}>
            Salvar
          </button>
        )}
      </span>
      <span className="col-start-2 text-[13px] text-muted md:col-start-auto">{marked ? `${signal.marked_by_name ?? '—'} · ${fmtDate(signal.marked_at)}` : '—'}</span>
      {save.error && (
        <div className="col-span-full">
          <ErrorBox error={save.error} />
        </div>
      )}
    </div>
  );
}

function UnmarkModal({ client, signal, onClose, onDone }: { client: ClientDetail; signal: SignalRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => api.put(`/clients/${client.id}/signals/${signal.id}`, { marked: false, reason }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  return (
    <Modal
      open
      size="sm"
      onClose={onClose}
      title="Desmarcar sinal"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!reason.trim() || save.isPending} onClick={() => save.mutate()}>
            Desmarcar
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-[15px]">
          <strong>{signal.label}</strong>
          {signal.note ? ` · ${signal.note}` : ''}
        </p>
        <label className="flex flex-col gap-1">
          <span className="label mb-0">Motivo (obrigatório, fica no histórico)</span>
          <input className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: resolvido na reunião de 10/12" />
        </label>
        <ErrorBox error={save.error} />
      </div>
    </Modal>
  );
}

/** Resumo em texto, montado a partir do que está preenchido na ficha, com a interpretação de cada ponto. */
function ResumoCard({ c }: { c: ClientDetail }) {
  const r = buildResumo(c);
  const item = (it: ResumoItem, i: number) => (
    <li key={i} className={`t-${it.color === 'neutro' ? 'neutro' : it.color} marker:text-current`}>
      <span className="text-ink">
        <strong className="font-semibold">{it.head}</strong>
        {it.meaning && <> — {it.meaning}</>}
        {it.note && <span className="text-muted"> Registro: {it.note}</span>}
      </span>
    </li>
  );
  const block = (title: string, items: ResumoItem[], cls: string) =>
    items.length > 0 && (
      <div className="flex flex-col gap-1.5">
        <h3 className={`text-[13px] font-semibold tracking-wide uppercase ${cls}`}>{title}</h3>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-snug">{items.map(item)}</ul>
      </div>
    );
  return (
    <section className="card flex flex-col gap-4 p-5" aria-labelledby="resumo-titulo">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="resumo-titulo" className="text-xl font-bold">
          Resumo
        </h2>
        <span className="text-[13px] text-muted">gerado a partir do que está preenchido na ficha</span>
      </div>
      <div className="flex flex-col gap-1">
        <p className={`text-[17px] font-semibold t-${c.health === 'neutro' ? 'neutro' : c.health}`}>{r.lead}</p>
        <p className="text-[15px]">
          <strong className="font-semibold">Próximo passo:</strong> {r.next}
        </p>
      </div>
      {block('Pontos de atenção', r.atencao, 't-vermelho')}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(380px,100%),1fr))] gap-x-8 gap-y-4">
        {block('Vai bem', r.bem, 't-verde')}
        {block('Como é o cliente', r.perfil, 't-azul')}
      </div>
      {r.faltam.length > 0 && (
        <p className="text-sm text-muted">
          Falta preencher: {r.faltam.join(', ')}. O resumo fica mais completo com a ficha preenchida.
        </p>
      )}
    </section>
  );
}
