import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBox, PageHeader } from '../components/ui';
import { api, type ClientList, type Company } from '../lib/api';
import { fmtDateTime } from '../lib/format';

interface Preview {
  token: string;
  file_name: string;
  total: number;
  invalid: number;
  duplicates: number;
  surveys: { name: string; rows: number; known: boolean; kind: Kind; company_id: number | null }[];
  names: {
    name: string;
    norm: string;
    rows: number;
    status: 'reconhecido' | 'parecido' | 'nao_encontrado';
    client_id: number | null;
    client_name: string | null;
    suggestions: { client_id: number; client_name: string; similarity: number }[];
  }[];
  /** Validação prévia: nomes novos que parecem a mesma empresa escrita diferente. */
  same: { a: string; b: string; name_a: string; name_b: string }[];
  /** Validação prévia: empresas que parecem do mesmo grupo (filiais). */
  groups: {
    key: string;
    suggested_name: string;
    group_id: number | null;
    members: { ref: string; name: string; is_new: boolean; group_id: number | null; group_name: string | null }[];
  }[];
}
type SameChoice = 'mesma' | 'outra' | '';
interface GroupChoice {
  decision: 'agrupar' | 'nao' | '';
  name: string;
  members: string[];
}
type Kind = 'nps' | 'pos_venda' | 'ignorar';
interface Decision {
  action: 'link' | 'create' | 'ignore';
  client_id: number | null;
}
interface Result {
  new: number;
  duplicate: number;
  ignored: number;
  clients_created: number;
  names_linked: number;
  clients_grouped: number;
}

const KIND_LABEL: Record<Kind, string> = { nps: 'NPS (anual)', pos_venda: 'Pós-venda', ignorar: 'Não importar' };
const STATUS: Record<Preview['names'][number]['status'], [string, string]> = {
  reconhecido: ['Reconhecido', 'c-verde'],
  parecido: ['Parecido, confirmar', 'c-amarelo'],
  nao_encontrado: ['Não encontrado', 'c-vermelho'],
};

/** Botões de escolha única (segmentado). */
function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-md bg-paper p-1" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          className={`rounded-[4px] px-3 py-1.5 text-[13px] leading-5 transition ${value === v ? 'bg-white font-medium text-ink shadow-card' : 'text-body hover:text-ink'}`}
          onClick={() => onChange(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="card flex flex-col gap-4 p-6">
      <div className="flex items-center gap-2.5">
        <span className="flex size-7 flex-none items-center justify-center rounded-full bg-action text-[13px] font-semibold text-on-action">{n}</span>
        <h2 className="h-card">{title}</h2>
      </div>
      {children}
    </section>
  );
}

export function ImportPage() {
  const qc = useQueryClient();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [surveys, setSurveys] = useState<Preview['surveys']>([]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [showKnown, setShowKnown] = useState(false);
  const [sameChoice, setSameChoice] = useState<Record<string, SameChoice>>({});
  const [groupChoice, setGroupChoice] = useState<Record<string, GroupChoice>>({});
  const companies = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/catalog/companies') });
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => api.get<ClientList>('/clients') });
  const history = useQuery({ queryKey: ['imports'], queryFn: () => api.get<{ id: number; file_name: string; user_name: string; rows_new: number; rows_duplicate: number; rows_ignored: number; created_at: string }[]>('/imports') });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api.upload<Preview>('/imports/preview', form);
    },
    onSuccess: (p) => {
      setPreview(p);
      setResult(null);
      setSurveys(p.surveys);
      const d: Record<string, Decision> = {};
      for (const n of p.names) {
        if (n.status === 'parecido') d[n.norm] = { action: 'link', client_id: n.suggestions[0].client_id };
        if (n.status === 'nao_encontrado') d[n.norm] = { action: 'create', client_id: null };
      }
      setDecisions(d);
      setSameChoice({});
      setGroupChoice(Object.fromEntries(p.groups.map((g) => [g.key, { decision: '', name: g.suggested_name, members: g.members.map((m) => m.ref) }])));
    },
  });

  const commit = useMutation({
    mutationFn: () =>
      api.post<Result>(`/imports/${preview!.token}/commit`, {
        surveys: surveys.map(({ name, kind, company_id }) => ({ name, kind, company_id })),
        names: Object.entries(decisions).map(([norm, d]) => ({ norm, ...d })),
        same: preview!.same.filter((x) => sameChoice[`${x.a}|${x.b}`]).map((x) => ({ a: x.a, b: x.b, decision: sameChoice[`${x.a}|${x.b}`] })),
        groups: preview!.groups
          .filter((g) => groupChoice[g.key]?.decision)
          .map((g) => ({ ...groupChoice[g.key], all: g.members.map((m) => m.ref) })),
      }),
    onSuccess: (r) => {
      setResult(r);
      setPreview(null);
      qc.invalidateQueries({ queryKey: ['clients'] });
      qc.invalidateQueries({ queryKey: ['imports'] });
    },
  });

  const pending = preview?.names.filter((n) => n.status !== 'reconhecido') ?? [];
  const known = preview?.names.filter((n) => n.status === 'reconhecido') ?? [];
  const count = (s: Preview['names'][number]['status']) => preview?.names.filter((n) => n.status === s).length ?? 0;
  const surveyRows = (kind: Kind) => surveys.filter((s) => s.kind === kind).reduce((t, s) => t + s.rows, 0);
  const missingLink = Object.values(decisions).some((d) => d.action === 'link' && !d.client_id);
  const badGroup = Object.values(groupChoice).some((g) => g.decision === 'agrupar' && (!g.name.trim() || g.members.length < 2));
  const checks = (preview?.same.length ?? 0) + (preview?.groups.length ?? 0);
  const decided =
    (preview?.same.filter((x) => sameChoice[`${x.a}|${x.b}`]).length ?? 0) + (preview?.groups.filter((g) => groupChoice[g.key]?.decision).length ?? 0);
  const setGroup = (key: string, patch: Partial<GroupChoice>) => setGroupChoice({ ...groupChoice, [key]: { ...groupChoice[key], ...patch } });
  const allClients = (clients.data?.clients ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="flex max-w-[1100px] flex-col gap-6">
      <PageHeader title="Importar pesquisas" subtitle="Carregue a planilha de respostas (NPS e pós-venda), confira os nomes e importe. Respostas repetidas são ignoradas." />

      {result && (
        <div className="card c-verde flex flex-wrap items-center justify-between gap-3 p-4 text-[15px]">
          <span>
            <strong>Importação concluída:</strong> {result.new} respostas novas · {result.duplicate} já importadas antes · {result.ignored} não importadas
            {result.clients_created ? ` · ${result.clients_created} clientes criados` : ''}
            {result.names_linked ? ` · ${result.names_linked} razões sociais ligadas` : ''}
            {result.clients_grouped ? ` · ${result.clients_grouped} empresas em grupos` : ''}
          </span>
          <Link to="/" className="font-medium underline">
            Ver carteira
          </Link>
        </div>
      )}

      <Step n={1} title="Arquivo">
        <label className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-md border-2 border-dashed border-line-2 p-5 hover:bg-paper">
          <span className="text-[15px]">
            {preview ? (
              <>
                <strong>{preview.file_name}</strong> · {preview.total} respostas{preview.invalid ? ` · ${preview.invalid} linhas sem nome, pesquisa ou data` : ''}
              </>
            ) : upload.isPending ? (
              'Lendo a planilha…'
            ) : (
              'Escolha o .xlsx exportado do sistema de pesquisa'
            )}
          </span>
          <span className="btn-secondary">{preview ? 'Trocar arquivo' : 'Escolher arquivo'}</span>
          <input
            type="file"
            accept=".xlsx"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = '';
            }}
          />
        </label>
        <p className="text-[13px] text-muted">
          Colunas usadas: Name (razão social), Response Company Unit Name (pesquisa), Response Created At, Replied At, Evaluation (nota), Nps Comment e REPRESENTANTE. E-mail,
          telefone e IP não são guardados.
        </p>
        <ErrorBox error={upload.error} />
      </Step>

      {preview && (
        <>
          <Step n={2} title="Pesquisas encontradas: confira o tipo e a empresa">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr>
                    <th className="th w-[44%]">Pesquisa (na planilha)</th>
                    <th className="th">Vira indicador</th>
                    <th className="th">Empresa</th>
                    <th className="th text-right">Respostas</th>
                  </tr>
                </thead>
                <tbody>
                  {surveys.map((s, i) => (
                    <tr key={s.name}>
                      <td className="td">
                        {s.name}
                        {s.known && <span className="ml-2 text-xs text-muted">regra salva</span>}
                      </td>
                      <td className="td">
                        <select
                          className="input py-1.5"
                          aria-label={`Tipo de ${s.name}`}
                          value={s.kind}
                          onChange={(e) => setSurveys(surveys.map((x, j) => (j === i ? { ...x, kind: e.target.value as Kind } : x)))}
                        >
                          {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                            <option key={k} value={k}>
                              {KIND_LABEL[k]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="td">
                        <select
                          className="input py-1.5"
                          aria-label={`Empresa de ${s.name}`}
                          value={s.company_id ?? ''}
                          onChange={(e) => setSurveys(surveys.map((x, j) => (j === i ? { ...x, company_id: e.target.value ? Number(e.target.value) : null } : x)))}
                        >
                          <option value="">Sem empresa</option>
                          {(companies.data ?? []).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="td text-right">{s.rows}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[13px] text-muted">
              Sugestão pelo nome: "Anual" vira NPS, "Pós Vendas" vira pós-venda; Rui Cadete, BKP, DPI e STX viram a empresa. A regra fica salva para as próximas importações.
            </p>
          </Step>

          <Step n={3} title="Conciliar clientes pela razão social">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
              <div className="rounded-md c-verde p-3">
                <p className="text-[13px]">Reconhecidos</p>
                <p className="kpi">{count('reconhecido')}</p>
              </div>
              <div className="rounded-md c-amarelo p-3">
                <p className="text-[13px]">Parecidos, confirmar</p>
                <p className="kpi">{count('parecido')}</p>
              </div>
              <div className="rounded-md c-vermelho p-3">
                <p className="text-[13px]">Não encontrados</p>
                <p className="kpi">{count('nao_encontrado')}</p>
              </div>
            </div>
            {pending.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr>
                      <th className="th w-[36%]">Nome na planilha</th>
                      <th className="th">Situação</th>
                      <th className="th w-[48%]">Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pending.map((n) => {
                      const d = decisions[n.norm];
                      const value = d.action === 'link' ? `link:${d.client_id ?? ''}` : d.action;
                      const suggested = new Set(n.suggestions.map((s) => s.client_id));
                      return (
                        <tr key={n.norm}>
                          <td className="td">
                            {n.name}
                            <span className="ml-2 text-xs text-muted">
                              {n.rows} {n.rows === 1 ? 'resposta' : 'respostas'}
                            </span>
                          </td>
                          <td className="td">
                            <span className={`chip ${STATUS[n.status][1]}`}>{STATUS[n.status][0]}</span>
                          </td>
                          <td className="td">
                            <select
                              className="input py-1.5"
                              aria-label={`Ação para ${n.name}`}
                              value={value}
                              onChange={(e) => {
                                const v = e.target.value;
                                setDecisions({
                                  ...decisions,
                                  [n.norm]: v.startsWith('link:') ? { action: 'link', client_id: Number(v.slice(5)) || null } : { action: v as Decision['action'], client_id: null },
                                });
                              }}
                            >
                              {n.suggestions.map((s) => (
                                <option key={s.client_id} value={`link:${s.client_id}`}>
                                  Vincular a: {s.client_name} ({Math.round(s.similarity * 100)}%)
                                </option>
                              ))}
                              <option value="create">Criar cliente novo</option>
                              <option value="ignore">Não importar</option>
                              <optgroup label="Vincular a outro cliente">
                                {allClients
                                  .filter((c) => !suggested.has(c.id))
                                  .map((c) => (
                                    <option key={c.id} value={`link:${c.id}`}>
                                      {c.name}
                                    </option>
                                  ))}
                              </optgroup>
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {known.length > 0 && (
              <div>
                <button className="btn-ghost text-sm" onClick={() => setShowKnown(!showKnown)}>
                  {showKnown ? 'Esconder reconhecidos' : `Ver os ${known.length} reconhecidos`}
                </button>
                {showKnown && (
                  <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-x-6 gap-y-1 text-sm">
                    {known.map((n) => (
                      <li key={n.norm}>
                        {n.name} → <strong>{n.client_name}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <p className="text-[13px] text-muted">Ao vincular, o nome vira mais uma razão social do cliente e é reconhecido sozinho nas próximas importações.</p>
          </Step>

          {checks > 0 && (
            <Step n={4} title="Validação: mesma empresa ou mesmo grupo?">
              <p className="text-[15px]">
                Encontramos nomes parecidos. Confirme o que é cada caso; o que você deixar para depois aparece de novo na próxima importação, e o "não" não é perguntado de novo.
                <span className="ml-2 chip c-neutro">
                  {decided} de {checks} decididos
                </span>
              </p>

              {preview.same.length > 0 && (
                <div className="flex flex-col gap-3">
                  <h3 className="h-item">Parece a mesma empresa, escrita diferente</h3>
                  {preview.same.map((x) => {
                    const k = `${x.a}|${x.b}`;
                    const v = sameChoice[k] ?? '';
                    return (
                      <div key={k} className="flex flex-col gap-3 rounded-md border border-line p-4">
                        <div className="flex flex-col gap-1 text-[15px]">
                          <span className="font-medium text-ink">{x.name_a}</span>
                          <span className="font-medium text-ink">{x.name_b}</span>
                        </div>
                        <Choice
                          label={`${x.name_a} e ${x.name_b}`}
                          value={v}
                          onChange={(nv) => setSameChoice({ ...sameChoice, [k]: nv })}
                          options={[
                            ['mesma', 'É a mesma empresa (uma ficha só)'],
                            ['outra', 'São empresas diferentes'],
                            ['', 'Decidir depois'],
                          ]}
                        />
                        {v === 'mesma' && <p className="sub">Uma ficha com os dois nomes: "{x.name_a}". As respostas dos dois caem nela.</p>}
                      </div>
                    );
                  })}
                </div>
              )}

              {preview.groups.length > 0 && (
                <div className="flex flex-col gap-3">
                  <h3 className="h-item">Parecem do mesmo grupo (filiais, mesmo dono)</h3>
                  <p className="sub -mt-2">Cada empresa continua com a sua ficha e as suas notas. O grupo serve para filtrar a carteira e mostrar as outras empresas do grupo na ficha.</p>
                  {preview.groups.map((g) => {
                    const ch = groupChoice[g.key] ?? { decision: '', name: g.suggested_name, members: g.members.map((m) => m.ref) };
                    return (
                      <div key={g.key} className="flex flex-col gap-3 rounded-md border border-line p-4">
                        <ul className="flex flex-col gap-1.5">
                          {g.members.map((m) => (
                            <li key={m.ref}>
                              <label className={`flex items-center gap-2 text-[15px] ${ch.decision === 'agrupar' ? 'cursor-pointer' : ''}`}>
                                {ch.decision === 'agrupar' && (
                                  <input
                                    type="checkbox"
                                    className="size-4 accent-[#0e0e0e]"
                                    checked={ch.members.includes(m.ref)}
                                    onChange={(e) => setGroup(g.key, { members: e.target.checked ? [...ch.members, m.ref] : ch.members.filter((r) => r !== m.ref) })}
                                  />
                                )}
                                <span className="font-medium text-ink">{m.name}</span>
                                {!m.is_new && <span className="chip c-neutro">já cadastrada{m.group_name ? ` · grupo ${m.group_name}` : ''}</span>}
                              </label>
                            </li>
                          ))}
                        </ul>
                        <Choice
                          label={`Grupo ${g.suggested_name}`}
                          value={ch.decision}
                          onChange={(nv) => setGroup(g.key, { decision: nv })}
                          options={[
                            ['agrupar', g.group_id ? `Incluir no grupo ${g.suggested_name}` : 'Criar grupo'],
                            ['nao', 'Não são do mesmo grupo'],
                            ['', 'Decidir depois'],
                          ]}
                        />
                        {ch.decision === 'agrupar' && (
                          <label className="flex max-w-sm flex-col">
                            <span className="label">Nome do grupo</span>
                            <input className="input" value={ch.name} onChange={(e) => setGroup(g.key, { name: e.target.value })} />
                            {ch.members.length < 2 && <span className="sub mt-1 t-vermelho">Marque pelo menos duas empresas.</span>}
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Step>
          )}

          <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
            <span className="flex items-center gap-2.5 text-[15px]">
              <span className="flex size-7 items-center justify-center rounded-full bg-action text-[13px] font-semibold text-on-action">{checks > 0 ? 5 : 4}</span>
              {surveyRows('nps')} respostas de NPS · {surveyRows('pos_venda')} de pós-venda · {preview.duplicates} já importadas antes (serão ignoradas)
            </span>
            <button className="btn-primary" disabled={commit.isPending || missingLink || badGroup} onClick={() => commit.mutate()}>
              {commit.isPending ? 'Importando…' : 'Importar'}
            </button>
            <div className="w-full">
              <ErrorBox error={commit.error} />
            </div>
          </section>
        </>
      )}

      {(history.data?.length ?? 0) > 0 && (
        <section className="card overflow-x-auto p-6">
          <h2 className="h-card mb-3">Importações anteriores</h2>
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="th">Quando</th>
                <th className="th">Arquivo</th>
                <th className="th">Quem</th>
                <th className="th text-right">Novas</th>
                <th className="th text-right">Já existiam</th>
                <th className="th text-right">Não importadas</th>
              </tr>
            </thead>
            <tbody>
              {history.data!.map((h) => (
                <tr key={h.id}>
                  <td className="td whitespace-nowrap">{fmtDateTime(h.created_at)}</td>
                  <td className="td">{h.file_name}</td>
                  <td className="td">{h.user_name}</td>
                  <td className="td text-right">{h.rows_new}</td>
                  <td className="td text-right">{h.rows_duplicate}</td>
                  <td className="td text-right">{h.rows_ignored}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
