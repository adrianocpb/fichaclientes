import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Combine, Lightbulb, Pencil, Users } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Card, Chip, CompanyTag, ErrorBox, Modal, PageHeader, SignalBar, Spinner, Tabs } from '../components/ui';
import { api, type ClientDetail, type Color, type Indicator, type Particularidades, type Settings, type SignalRow } from '../lib/api';
import { countParticularidades, ParticularidadesTab } from './Particularidades';
import { PesquisaModal, type PesquisaAlvo } from './PesquisaModal';
import { GrupoCard, GrupoChip, GrupoModal, JuntarModal } from './GrupoFicha';
import { useAuth } from '../lib/auth';
import { fmtDate, fmtDateTime, fmtScore, HEALTH_LABEL, NPS_LABEL } from '../lib/format';
import { buildResumo, type ResumoItem } from '../lib/resumo';

function useSavedList() {
  try {
    return JSON.parse(sessionStorage.getItem('fc:list') ?? 'null') as { ids: number[]; search: string } | null;
  } catch {
    return null;
  }
}

type Aba = 'ficha' | 'particularidades' | 'historico';

export function FichaPage() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const q = useQuery({ queryKey: ['client', id], queryFn: () => api.get<ClientDetail>(`/clients/${id}`) });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/catalog/settings') });
  const parts = useQuery({ queryKey: ['particularidades', id], queryFn: () => api.get<Particularidades>(`/clients/${id}/particularidades`) });
  const [editing, setEditing] = useState<Indicator | null>(null);
  const [pesquisa, setPesquisa] = useState<PesquisaAlvo | null>(null);
  const [allResponses, setAllResponses] = useState(false);
  const [grupoOpen, setGrupoOpen] = useState(false);
  const [juntarOpen, setJuntarOpen] = useState(false);
  const isAdmin = useAuth().user?.role === 'admin';
  const saved = useSavedList();
  const aba = (['ficha', 'particularidades', 'historico'].includes(params.get('aba') ?? '') ? params.get('aba') : 'ficha') as Aba;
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
  const pctColor = pct >= 100 ? 'verde' : pct >= 60 ? 'amarelo' : 'vermelho';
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
  const partsCount = parts.data ? countParticularidades(parts.data) : null;
  const setAba = (a: string) => {
    const p = new URLSearchParams(params);
    if (a === 'ficha') p.delete('aba');
    else p.set('aba', a);
    setParams(p, { replace: true });
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        crumbs={[{ label: 'Carteira', to: back }, { label: 'Ficha do cliente' }]}
        title={c.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span>
              PAM {c.pam_code ?? '—'}
              {c.client_since ? ` · cliente desde ${c.client_since}` : ''}
            </span>
            <span className="flex flex-wrap gap-1.5">
              {c.companies.map((co) => (
                <CompanyTag key={co.id} code={co.code} name={co.name} />
              ))}
              {segValue?.label && <span className="chip c-neutro">{segValue.label}</span>}
              <GrupoChip c={c} />
              {!c.active && <span className="chip c-neutro">Inativo</span>}
            </span>
          </span>
        }
        actions={
          <span className="flex flex-wrap items-center justify-end gap-3">
          {isAdmin && (
            <span className="flex gap-1">
              <button className="btn-ghost text-[13px]" onClick={() => setGrupoOpen(true)} title="Incluir em um grupo de empresas (filiais)">
                <Users size={15} strokeWidth={1.75} />
                {c.group_id ? 'Grupo' : 'Incluir em grupo'}
              </button>
              <button className="btn-ghost text-[13px]" onClick={() => setJuntarOpen(true)} title="A mesma empresa tem duas fichas">
                <Combine size={15} strokeWidth={1.75} />
                Juntar fichas
              </button>
            </span>
          )}
          {pos >= 0 && (
            <span className="flex items-center gap-2 text-[13px] text-muted">
              {pos + 1} de {saved!.ids.length}
              <span className="flex gap-1">
                {prev ? (
                  <Link to={`/ficha/${prev}${aba !== 'ficha' ? `?aba=${aba}` : ''}`} className="btn-secondary h-[30px] px-2" aria-label="Cliente anterior">
                    <ChevronLeft size={16} />
                  </Link>
                ) : (
                  <button className="btn-secondary h-[30px] px-2" disabled aria-label="Cliente anterior">
                    <ChevronLeft size={16} />
                  </button>
                )}
                {next ? (
                  <Link to={`/ficha/${next}${aba !== 'ficha' ? `?aba=${aba}` : ''}`} className="btn-secondary h-[30px] px-2" aria-label="Próximo cliente">
                    <ChevronRight size={16} />
                  </Link>
                ) : (
                  <button className="btn-secondary h-[30px] px-2" disabled aria-label="Próximo cliente">
                    <ChevronRight size={16} />
                  </button>
                )}
              </span>
            </span>
          )}
          </span>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Kpi label="Saúde do cliente">
          <span className={`kpi t-${c.health}`}>{HEALTH_LABEL[c.health]}</span>
        </Kpi>
        <Kpi label="Radar de saída" hint={<SignalBar count={c.signals_count} total={c.signals.length} color={c.signals_color === 'neutro' ? 'verde' : c.signals_color} />}>
          <span className={`kpi t-${c.signals_count ? c.signals_color : 'neutro'}`}>
            {c.signals_count}
            <span className="text-lg text-muted"> de {c.signals.length} sinais</span>
          </span>
        </Kpi>
        <Kpi label="NPS" hint={c.nps_by_company.length ? 'clique para ver a pesquisa' : 'sem resposta'}>
          <ScoreLines
            items={c.nps_by_company.map((n) => ({ key: n.company_id, code: n.company_code, value: n.average, color: n.color, open: () => setPesquisa({ kind: 'nps', score: n }) }))}
          />
        </Kpi>
        <Kpi label="Pós-venda" hint={c.pos_by_company.length ? 'última de cada empresa' : 'sem resposta'}>
          <ScoreLines
            items={c.pos_by_company.map((p) => ({ key: p.company_id, code: p.company_code, value: p.last_score, color: p.color, open: () => setPesquisa({ kind: 'pos_venda', score: p }) }))}
          />
        </Kpi>
        <Kpi
          label="Ficha preenchida"
          hint={
            <span className="block h-1.5 overflow-hidden rounded-full bg-[#e3e3de]">
              <span className={`block h-full rounded-full dot-${pctColor}`} style={{ width: `${pct}%` }} />
            </span>
          }
        >
          <span className={`kpi t-${pctColor}`}>
            {pct}%<span className="text-lg text-muted"> · {c.completeness.filled} de {c.completeness.total}</span>
          </span>
        </Kpi>
      </div>

      <Tabs
        current={aba}
        onChange={setAba}
        items={[
          { key: 'ficha', label: 'Ficha' },
          {
            key: 'particularidades',
            label: (
              <>
                Particularidades
                {partsCount && <span className="chip c-neutro font-normal">{partsCount.filled}/{partsCount.total}</span>}
              </>
            ),
          },
          {
            key: 'historico',
            label: (
              <>
                Histórico
                {c.log.length > 0 && <span className="chip c-neutro font-normal">{c.log.length}</span>}
              </>
            ),
          },
        ]}
      />

      {aba === 'particularidades' && (parts.data ? <ParticularidadesTab clientId={c.id} data={parts.data} /> : <Spinner />)}

      {aba === 'historico' && (
        <Card title="Histórico de alterações" subtitle="Termômetros, radar, particularidades e cadastro: quem mudou, quando e por quê" bodyClassName="">
          {c.log.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-separate border-spacing-0">
                <thead>
                  <tr className="bg-[#f7f7f5]">
                    <th className="th border-t">Quando</th>
                    <th className="th border-t">Quem</th>
                    <th className="th border-t">Campo</th>
                    <th className="th border-t">De → para</th>
                    <th className="th border-t">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {c.log.map((l) => (
                    <tr key={l.id}>
                      <td className="td text-[13px] whitespace-nowrap text-muted">{fmtDateTime(l.created_at)}</td>
                      <td className="td">{l.user_name ?? '—'}</td>
                      <td className="td font-medium text-ink">{l.field}</td>
                      <td className="td">
                        <span className="text-muted line-through decoration-[#b5b5b0]">{l.from_value ?? '—'}</span> → {l.to_value ?? '—'}
                      </td>
                      <td className="td text-muted">{l.reason ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-6 pb-6 text-muted">Nenhuma alteração registrada ainda.</p>
          )}
        </Card>
      )}

      {aba === 'ficha' && (
        <>
          <ResumoCard c={c} />

          <GrupoCard c={c} isAdmin={isAdmin} onEdit={() => setGrupoOpen(true)} />

          <Radar client={c} onChange={refresh} />

          <section className="flex flex-col gap-4" aria-labelledby="termometros-titulo">
            <div>
              <h2 id="termometros-titulo" className="h-card">
                Termômetros
              </h2>
              <p className="sub">Preenchidos pela equipe. Cada mudança vai para o histórico.</p>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(340px,100%),1fr))] gap-4">
              {c.indicators.map((ind) => {
                const v = c.values[String(ind.id)];
                const filled = ind.kind === 'text' ? !!v?.text : !!v?.option_id;
                return (
                  <div key={ind.id} className="card flex flex-col gap-3 p-5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="h-item">{ind.name}</h3>
                      {c.can_edit && (
                        <button className="btn-ghost -my-1 -mr-2 text-[13px]" onClick={() => setEditing(ind)}>
                          <Pencil size={14} />
                          {filled ? 'Editar' : 'Preencher'}
                        </button>
                      )}
                    </div>
                    {ind.kind !== 'text' && (
                      <div className="flex gap-1 rounded-md bg-paper p-1">
                        {ind.options.map((o) => (
                          <span
                            key={o.id}
                            className={`flex-1 rounded-[4px] px-1 py-1.5 text-center text-[13px] leading-5 ${v?.option_id === o.id ? `on-${o.color} shadow-card` : 'text-muted'}`}
                          >
                            {o.label}
                          </span>
                        ))}
                      </div>
                    )}
                    {ind.kind === 'text' && <p>{v?.text ?? <span className="text-muted">{ind.help ?? 'Não preenchido'}</span>}</p>}
                    {ind.kind === 'options_text' && v?.text && <p className="text-[13px]">{v.text}</p>}
                    <span className="sub mt-auto">{filled ? `${v!.updated_by_name ?? '—'} · ${fmtDate(v!.updated_at)}` : 'Ainda não preenchido'}</span>
                  </div>
                );
              })}
            </div>
          </section>

          {guides.map(({ ind, opt }) => (
            <section key={ind.id} className="card flex gap-4 p-5">
              <span className="flex size-[38px] shrink-0 items-center justify-center rounded-md c-azul" aria-hidden>
                <Lightbulb size={20} strokeWidth={1.75} />
              </span>
              <div>
                <h3 className="h-item">
                  {ind.name}: como atender um cliente {opt!.label.toLowerCase()}
                </h3>
                <p className="mt-1">{opt!.description}</p>
              </div>
            </section>
          ))}

          <section className="flex flex-col gap-4" aria-labelledby="satisfacao-titulo">
            <div>
              <h2 id="satisfacao-titulo" className="h-card">
                Satisfação
              </h2>
              <p className="sub">Vem da importação das pesquisas; não é editável aqui.</p>
            </div>
            {c.nps_by_company.length + c.pos_by_company.length === 0 ? (
              <p className="card px-6 py-5 text-muted">Ainda sem resposta de NPS ou de pós-venda.</p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
                {c.nps_by_company.map((n) => {
                  const anos = npsYears
                    .map((y) => {
                      const rs = nps.filter((r) => r.year === y && r.company_code === n.company_code && r.score !== null);
                      return { y, avg: rs.length ? Math.round((rs.reduce((sum, r) => sum + r.score!, 0) / rs.length) * 10) / 10 : null };
                    })
                    .filter((x) => x.avg !== null && x.y !== n.year);
                  return (
                    <ScoreCard
                      key={`nps-${n.company_id}`}
                      title={`NPS · ${n.company_name ?? 'sem empresa'}`}
                      value={fmtScore(n.average)}
                      color={n.color}
                      detail={`${NPS_LABEL[n.class]} · média de ${n.count} ${n.count === 1 ? 'resposta' : 'respostas'} em ${n.year}`}
                      extra={anos.length ? `Anos anteriores: ${anos.map((x) => `${x.y}: ${fmtScore(x.avg)}`).join(' · ')}` : undefined}
                      onOpen={() => setPesquisa({ kind: 'nps', score: n })}
                    />
                  );
                })}
                {c.pos_by_company.map((p) => {
                  const last = posV.find((r) => r.company_code === p.company_code);
                  return (
                    <ScoreCard
                      key={`pos-${p.company_id}`}
                      title={`Pós-venda · ${p.company_name ?? 'sem empresa'}`}
                      value={fmtScore(p.last_score)}
                      color={p.color}
                      detail={`Última resposta, em ${fmtDate(p.last_date)}`}
                      extra={last?.comment ? `“${last.comment}”` : undefined}
                      onOpen={() => setPesquisa({ kind: 'pos_venda', score: p })}
                    />
                  );
                })}
              </div>
            )}
            {c.responses.length > 0 && (
              <div>
                <button className="btn-ghost" onClick={() => setAllResponses(!allResponses)} aria-expanded={allResponses}>
                  {allResponses ? 'Esconder respostas' : `Ver todas as respostas (${c.responses.length})`}
                </button>
                {allResponses && (
                  <div className="card mt-2 overflow-x-auto">
                    <table className="w-full min-w-[720px] border-separate border-spacing-0">
                      <thead>
                        <tr className="bg-[#f7f7f5]">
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
                              {r.respondent_name && <span className="sub block">{r.respondent_name}</span>}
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
          </section>

          {c.aliases.length > 1 && (
            <Card title="Razões sociais" subtitle="Nomes ligados a este cliente nas pesquisas e no PAM">
              <ul className="flex flex-wrap gap-2">
                {c.aliases.map((a) => (
                  <li key={a.id} className="chip c-neutro font-normal">
                    {a.name}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {pesquisa && <PesquisaModal clientId={c.id} alvo={pesquisa} onClose={() => setPesquisa(null)} />}
      {grupoOpen && <GrupoModal c={c} onClose={() => setGrupoOpen(false)} onSaved={() => { refresh(); qc.invalidateQueries({ queryKey: ['groups'] }); }} />}
      {juntarOpen && <JuntarModal c={c} onClose={() => setJuntarOpen(false)} onSaved={refresh} />}
      {editing && <EditIndicator client={c} indicator={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}

/** Notas por empresa dentro de um indicador do topo: cada linha abre a pesquisa. */
function ScoreLines({ items }: { items: { key: number | null; code: string | null; value: number | null; color: Color; open: () => void }[] }) {
  if (!items.length) return <span className="kpi text-muted">—</span>;
  if (items.length === 1) {
    const it = items[0];
    return (
      <button className={`kpi rounded-md px-1 -mx-1 text-left hover:bg-hover t-${it.color}`} onClick={it.open} title="Ver a pesquisa">
        {fmtScore(it.value)}
        {it.code && <span className="ml-2 text-[15px] font-medium text-muted">{it.code}</span>}
      </button>
    );
  }
  return (
    <span className="-mx-1 flex flex-col">
      {items.map((it) => (
        <button key={it.key ?? 'x'} className="flex items-baseline justify-between gap-3 rounded-md px-1 py-0.5 text-left hover:bg-hover" onClick={it.open} title="Ver a pesquisa">
          <span className="text-[13px] font-medium text-muted">{it.code ?? '—'}</span>
          <span className={`text-[22px] leading-8 font-medium t-${it.color}`}>{fmtScore(it.value)}</span>
        </button>
      ))}
    </span>
  );
}

function ScoreCard({ title, value, color, detail, extra, onOpen }: { title: string; value: string; color: Color; detail: string; extra?: string; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="card group flex flex-col gap-2 p-5 text-left transition hover:shadow-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action">
      <span className="h-item">{title}</span>
      <span className="flex items-center gap-3">
        <span className={`flex size-14 items-center justify-center rounded-md text-[22px] font-semibold c-${color}`}>{value}</span>
        <span className="sub">{detail}</span>
      </span>
      {extra && <span className="sub line-clamp-2">{extra}</span>}
      <span className="mt-auto flex items-center gap-1 pt-1 text-[13px] font-medium text-ink group-hover:underline">
        Ver pesquisa completa
        <ChevronRight size={14} />
      </span>
    </button>
  );
}

function Kpi({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="card flex flex-col gap-1 px-5 py-4">
      <span className="sub font-medium text-body">{label}</span>
      <span className="whitespace-nowrap">{children}</span>
      {hint && <span className="sub mt-auto">{hint}</span>}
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
        <p className="sub text-[15px]">
          {client.name}
          {current ? ` · atual: ${[current.label, current.text].filter(Boolean).join(' · ') || '—'} (${current.updated_by_name ?? '—'}, ${fmtDate(current.updated_at)})` : ' · ainda não preenchido'}
        </p>
        {indicator.kind !== 'text' &&
          indicator.options.map((o) => (
            <label
              key={o.id}
              className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 ${optionId === o.id ? `on-${o.color} border-current` : 'border-line-2 hover:bg-hover'}`}
            >
              <input type="radio" name="opt" className="mt-0.5 size-[18px] accent-[#0e0e0e]" checked={optionId === o.id} onChange={() => setOptionId(o.id)} />
              <span>
                <strong>{o.label}</strong>
                {o.description && <span className="mt-0.5 block text-[13px] font-normal text-body">{o.description}</span>}
              </span>
            </label>
          ))}
        {indicator.kind !== 'text' && optionId && (
          <button className="btn-ghost self-start text-[13px]" onClick={() => setOptionId(null)}>
            Limpar escolha
          </button>
        )}
        {indicator.kind !== 'options' && (
          <label className="block">
            <span className="label">{indicator.help ?? 'Texto'}</span>
            <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        )}
        <label className="block">
          <span className="label">Por que mudou? (opcional, vai para o histórico)</span>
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
    <Card
      id="radar"
      title="Radar de saída"
      subtitle="Sinais de que o cliente pode estar pensando em sair. Marque e registre o que foi observado."
      bodyClassName=""
      actions={
        <span className={`chip c-${client.signals_color}`}>
          {client.signals_count} {client.signals_count === 1 ? 'sinal' : 'sinais'} · {HEALTH_LABEL[client.signals_color].toLowerCase()}
        </span>
      }
    >
      <ul className="border-t border-line">
        {client.signals.map((s) => (
          <SignalLine key={s.id} client={client} signal={s} onChange={onChange} onUnmark={() => setUnmark(s)} />
        ))}
      </ul>
      {unmark && <UnmarkModal client={client} signal={unmark} onClose={() => setUnmark(null)} onDone={onChange} />}
    </Card>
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
    <li
      className={`grid grid-cols-[24px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b border-line px-6 py-3 last:border-b-0 md:grid-cols-[24px_minmax(0,1.1fr)_minmax(0,1.6fr)_150px] ${
        marked ? 'bg-[#fff5f5]' : ''
      }`}
    >
      <input
        type="checkbox"
        className="size-[18px] accent-[#ba373b]"
        aria-label={signal.label}
        checked={marked}
        disabled={!client.can_edit || save.isPending}
        onChange={() => (marked ? onUnmark() : save.mutate({ marked: true, note }))}
      />
      <span className={marked ? 'font-medium t-vermelho' : 'text-ink'}>{signal.label}</span>
      <span className="col-start-2 flex gap-2 md:col-start-auto">
        <input
          className="input h-[34px] text-[14px]"
          aria-label={`Observação: ${signal.label}`}
          placeholder={marked ? 'O que foi observado?' : 'Observação (marque o sinal para salvar)'}
          value={note}
          disabled={!client.can_edit}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && marked && dirty && save.mutate({ marked: true, note })}
        />
        {dirty && (
          <button className="btn-primary h-[34px] px-3 text-[13px]" onClick={() => save.mutate({ marked: true, note })}>
            Salvar
          </button>
        )}
      </span>
      <span className="sub col-start-2 md:col-start-auto md:text-right">{marked ? `${signal.marked_by_name ?? '—'} · ${fmtDate(signal.marked_at)}` : ''}</span>
      {save.error && (
        <div className="col-span-full">
          <ErrorBox error={save.error} />
        </div>
      )}
    </li>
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
        <label className="block">
          <span className="label">Motivo (obrigatório, fica no histórico)</span>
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
  // Recolhido, mostra só a frase principal; a escolha fica salva neste navegador e vale para todas as fichas.
  const [open, setOpen] = useState(() => localStorage.getItem('fc:resumo') !== 'fechado');
  const toggle = () => {
    setOpen(!open);
    localStorage.setItem('fc:resumo', open ? 'fechado' : 'aberto');
  };
  const item = (it: ResumoItem, i: number) => (
    <li key={i} className="flex gap-2.5">
      <span className={`mt-[8px] size-1.5 shrink-0 rounded-full dot-${it.color}`} aria-hidden />
      <span>
        <span className="font-medium text-ink">{it.head}</span>
        {it.meaning && <> — {it.meaning}</>}
        {it.note && <span className="sub block">Registro: {it.note}</span>}
      </span>
    </li>
  );
  const block = (title: string, icon: ReactNode, items: ResumoItem[]) =>
    items.length > 0 && (
      <div className="flex flex-col gap-2.5">
        <h3 className="eyebrow flex items-center gap-2 text-muted">
          {icon}
          {title}
        </h3>
        <ul className="flex flex-col gap-2">{items.map(item)}</ul>
      </div>
    );
  return (
    <Card
      title="Resumo"
      subtitle={open ? 'Leitura automática do que está preenchido na ficha' : <span className={`font-medium t-${c.health}`}>{r.lead}</span>}
      bodyClassName={open ? 'px-6 pb-6' : 'hidden'}
      actions={
        <button className="btn-ghost text-[13px]" onClick={toggle} aria-expanded={open}>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          {open ? 'Recolher' : 'Expandir'}
        </button>
      }
    >
      <div className="flex flex-col gap-6">
        <div className={`rounded-md px-5 py-4 c-${c.health}`}>
          <p className="text-[17px] leading-6 font-medium">{r.lead}</p>
          <p className="mt-1 text-ink">
            <span className="font-medium">Próximo passo:</span> {r.next}
          </p>
        </div>
        {block('Pontos de atenção', <AlertTriangle size={16} className="t-vermelho" />, r.atencao)}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(380px,100%),1fr))] gap-x-10 gap-y-6">
          {block('Vai bem', <CheckCircle2 size={16} className="t-verde" />, r.bem)}
          {block('Como é o cliente', <Users size={16} className="t-azul" />, r.perfil)}
        </div>
        {r.faltam.length > 0 && <p className="sub border-t border-line pt-4">Falta preencher: {r.faltam.join(', ')}. O resumo fica mais completo com a ficha preenchida.</p>}
      </div>
    </Card>
  );
}
