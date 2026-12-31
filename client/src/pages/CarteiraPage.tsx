import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Download, SlidersHorizontal, Users, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CompanyTag, ErrorBox, PageHeader, SignalBar, Spinner, Status } from '../components/ui';
import { api, type ClientList, type ClientSummary, type Color, type Company, type Indicator } from '../lib/api';
import { fmtScore, HEALTH_LABEL } from '../lib/format';

const RANK: Record<Color, number> = { vermelho: 3, amarelo: 2, verde: 1, azul: 0, neutro: 0 };

/** Lista filtrada guardada para o "anterior / próximo" da ficha. */
export function rememberList(ids: number[], search: string) {
  try {
    sessionStorage.setItem('fc:list', JSON.stringify({ ids, search }));
  } catch {
    /* sem sessionStorage: a navegação entre fichas fica indisponível */
  }
}

const PAGE_SIZES = [10, 30, 50, 100];
const DEFAULT_PAGE_SIZE = 30;
/** Parâmetros de visualização (ordem e paginação), que "Limpar filtros" mantém. */
const VIEW_KEYS = ['ordem', 'dir', 'por', 'pag'];

/** Rótulo curto da coluna no painel. */
const SHORT: Record<string, string> = { risco: 'Risco negócio', perfil: 'Perfil', retorno: 'Retorno', reclamacao: 'Recl.' };

type SortValue = string | number | null;
interface Column {
  key: string;
  label: string;
  title?: string;
  /** Direção do primeiro clique: os piores primeiro, quando faz sentido. */
  first: 'asc' | 'desc';
  value: (c: ClientSummary) => SortValue;
}

/** Compara mantendo os vazios sempre no fim, em qualquer direção. */
function compare(a: SortValue, b: SortValue, dir: 'asc' | 'desc') {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const r = typeof a === 'string' || typeof b === 'string' ? String(a).localeCompare(String(b), 'pt-BR') : a - b;
  return dir === 'asc' ? r : -r;
}

const pctOf = (c: ClientSummary) => (c.completeness.total ? c.completeness.filled / c.completeness.total : 1);

function npsPortfolioColor(n: number | null): Color {
  if (n === null) return 'neutro';
  if (n >= 50) return 'verde';
  if (n >= 0) return 'amarelo';
  return 'vermelho';
}

export function CarteiraPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [more, setMore] = useState(() => [...params.keys()].some((k) => k.startsWith('i')));
  const list = useQuery({ queryKey: ['clients'], queryFn: () => api.get<ClientList>('/clients') });
  const indicators = useQuery({ queryKey: ['indicators'], queryFn: () => api.get<Indicator[]>('/catalog/indicators') });
  const companies = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/catalog/companies') });

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'pag') p.delete('pag');
    setParams(p, { replace: true });
  };
  const f = (k: string) => params.get(k) ?? '';

  const optionInds = (indicators.data ?? []).filter((i) => i.active && i.kind !== 'text');
  const risco = optionInds.find((i) => i.key === 'risco');

  const columns = useMemo<Column[]>(
    () => [
      { key: 'nome', label: 'Cliente', first: 'asc', value: (c) => c.name },
      { key: 'saude', label: 'Saúde', first: 'desc', value: (c) => (c.health === 'neutro' ? null : RANK[c.health]) },
      { key: 'sinais', label: 'Sinais', first: 'desc', value: (c) => c.signals_count },
      { key: 'empresas', label: 'Empresas', first: 'asc', value: (c) => c.companies.map((co) => co.code).join(' ') || null },
      { key: 'nps', label: 'NPS', title: 'Média do ano por empresa; ordena pela pior', first: 'asc', value: (c) => c.nps?.average ?? null },
      { key: 'pos', label: 'Pós-venda', title: 'Última nota de cada empresa; ordena pela pior', first: 'asc', value: (c) => c.pos_venda?.last_score ?? null },
      ...optionInds.map(
        (i): Column => ({
          key: `i${i.id}`,
          label: SHORT[i.key] ?? i.name,
          title: i.name,
          first: 'asc',
          value: (c) => {
            const id = c.values[String(i.id)]?.option_id;
            const pos = i.options.findIndex((o) => o.id === id);
            return pos < 0 ? null : pos;
          },
        }),
      ),
      { key: 'ficha', label: 'Preenchida', title: 'Quanto da ficha está preenchido: termômetros preenchidos ÷ termômetros que contam para a ficha completa', first: 'asc', value: pctOf },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [indicators.data],
  );
  const sortKey = f('ordem') || 'sinais';
  const sortDir: 'asc' | 'desc' = f('dir') === 'asc' || f('dir') === 'desc' ? (f('dir') as 'asc' | 'desc') : (columns.find((c) => c.key === sortKey)?.first ?? 'desc');

  const rows = useMemo(() => {
    const all = (list.data?.clients ?? []).filter((c) => (f('inativos') ? true : c.active));
    const q = f('q')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
    const out = all.filter((c) => {
      if (q) {
        const hay = [c.name, c.pam_code ?? '', c.group_name ?? '', ...c.aliases.map((a) => a.name)]
          .join(' ')
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (f('empresa') && !c.companies.some((co) => String(co.id) === f('empresa'))) return false;
      if (f('grupo') === 'com' && !c.group_id) return false;
      if (f('grupo') === 'sem' && c.group_id) return false;
      if (f('grupo') && !['com', 'sem'].includes(f('grupo')) && String(c.group_id) !== f('grupo')) return false;
      if (f('saude') && c.health !== f('saude')) return false;
      if (f('sinais') === '1' && c.signals_count < 1) return false;
      if (f('sinais') === 'vermelho' && c.signals_color !== 'vermelho') return false;
      if (f('sinais') === '0' && c.signals_count > 0) return false;
      if (f('nps') === 'sem' ? c.nps !== null : f('nps') && c.nps?.class !== f('nps')) return false;
      if (f('ficha') === 'incompletas' && c.completeness.filled >= c.completeness.total) return false;
      for (const ind of optionInds) {
        const want = f(`i${ind.id}`);
        if (!want) continue;
        const v = c.values[String(ind.id)];
        if (want === 'vazio' ? v?.option_id : String(v?.option_id ?? '') !== want) return false;
      }
      return true;
    });
    const col = columns.find((c) => c.key === sortKey);
    out.sort((a, b) => {
      if (col) {
        const r = compare(col.value(a), col.value(b), sortDir);
        if (r) return r;
      }
      return b.signals_count - a.signals_count || RANK[b.health] - RANK[a.health] || a.name.localeCompare(b.name, 'pt-BR');
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, params, indicators.data, columns]);

  /** Exporta todos os clientes filtrados (não só a página), na ordem do painel. */
  const exportXlsx = useMutation({ mutationFn: () => api.download('/clients/export', { ids: rows.map((r) => r.id) }, 'carteira.xlsx') });

  if (list.isLoading || indicators.isLoading) return <Spinner />;
  if (list.error) return <ErrorBox error={list.error} />;

  const active = (list.data?.clients ?? []).filter((c) => c.active);
  const complete = active.filter((c) => c.completeness.total && c.completeness.filled >= c.completeness.total).length;
  // Média das últimas notas de pós-venda (uma por empresa de cada cliente).
  const pos = active.flatMap((c) => c.pos_by_company.map((p) => p.last_score)).filter((n): n is number => n !== null);
  const posAvg = pos.length ? pos.reduce((s, n) => s + n, 0) / pos.length : null;
  const riskHigh = risco ? active.filter((c) => c.values[String(risco.id)]?.color === 'vermelho').length : 0;
  const exitRed = active.filter((c) => c.signals_color === 'vermelho').length;
  const pNps = list.data!.portfolio_nps.nps;
  const pct = active.length ? Math.round((complete / active.length) * 100) : 0;

  const headline =
    exitRed > 0
      ? `${exitRed} ${exitRed === 1 ? 'cliente está' : 'clientes estão'} no vermelho do radar de saída e ${exitRed === 1 ? 'pede' : 'pedem'} ação agora.`
      : `Nenhum dos ${active.length} clientes ativos está no vermelho do radar de saída.`;

  const tiles: { label: string; value: string; color: Color; hint: string; filter?: [string, string] }[] = [
    { label: 'No vermelho do radar', value: String(exitRed), color: exitRed ? 'vermelho' : 'verde', hint: '3 sinais de saída ou mais', filter: ['sinais', 'vermelho'] },
    { label: `NPS ${list.data!.nps_year}`, value: pNps === null ? '—' : String(pNps), color: npsPortfolioColor(pNps), hint: 'da carteira, de −100 a 100' },
    { label: 'Pós-venda', value: fmtScore(posAvg === null ? null : Math.round(posAvg * 10) / 10), color: posAvg === null ? 'neutro' : posAvg >= 9 ? 'verde' : posAvg >= 7 ? 'amarelo' : 'vermelho', hint: 'média das últimas notas, de 0 a 10' },
    { label: 'Risco do negócio alto', value: String(riskHigh), color: riskHigh ? 'amarelo' : 'verde', hint: 'perfil exige mais cuidado', filter: risco ? [`i${risco.id}`, String(risco.options.find((o) => o.color === 'vermelho')?.id ?? '')] : undefined },
    { label: 'Fichas completas', value: `${pct}%`, color: pct >= 90 ? 'verde' : pct >= 60 ? 'amarelo' : 'vermelho', hint: `${complete} de ${active.length} clientes ativos`, filter: ['ficha', 'incompletas'] },
  ];

  const open = (c: ClientSummary) => {
    rememberList(
      rows.map((r) => r.id),
      params.toString(),
    );
    navigate(`/ficha/${c.id}`);
  };

  const perPage = PAGE_SIZES.includes(Number(f('por'))) ? Number(f('por')) : DEFAULT_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const page = Math.min(pages, Math.max(1, Number(f('pag')) || 1));
  const pageRows = rows.slice((page - 1) * perPage, page * perPage);

  const sortBy = (col: Column) => {
    const p = new URLSearchParams(params);
    const dir = col.key === sortKey ? (sortDir === 'asc' ? 'desc' : 'asc') : col.first;
    p.set('ordem', col.key);
    p.set('dir', dir);
    p.delete('pag');
    setParams(p, { replace: true });
  };

  const select = (k: string, label: string, options: [string, string][]) => (
    <label className="flex max-w-[240px] min-w-[150px] flex-1 flex-col">
      <span className="label">{label}</span>
      <select className={`input ${f(k) ? 'border-action bg-paper font-medium' : ''}`} value={f(k)} onChange={(e) => set(k, e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
  const filtering = [...params.keys()].some((k) => !VIEW_KEYS.includes(k));

  // Grupos presentes na carteira (para o filtro) e o grupo escolhido, se houver.
  const groupList = [...new Map(active.filter((c) => c.group_id).map((c) => [c.group_id!, c.group_name!])).entries()]
    .map(([id, name]) => ({ id, name, n: active.filter((c) => c.group_id === id).length }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const chosenGroup = groupList.find((g) => String(g.id) === f('grupo'));
  const groupHealth = chosenGroup
    ? (['vermelho', 'amarelo', 'verde'] as Color[])
        .map((color) => [color, rows.filter((r) => r.health === color).length] as const)
        .filter(([, n]) => n > 0)
    : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Carteira"
        subtitle={headline}
        actions={
          <button className="btn-secondary" disabled={!rows.length || exportXlsx.isPending} onClick={() => exportXlsx.mutate()}>
            <Download size={18} strokeWidth={1.75} />
            {exportXlsx.isPending ? 'Gerando…' : 'Exportar Excel'}
          </button>
        }
      />
      <ErrorBox error={exportXlsx.error} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((t) => {
          const body = (
            <>
              <p className="sub font-medium text-body">{t.label}</p>
              <p className={`kpi mt-1 t-${t.color}`}>{t.value}</p>
              <p className="sub">{t.hint}</p>
            </>
          );
          return t.filter && t.filter[1] ? (
            <button
              key={t.label}
              className="card px-5 py-4 text-left transition hover:shadow-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              onClick={() => set(t.filter![0], f(t.filter![0]) === t.filter![1] ? '' : t.filter![1])}
              aria-pressed={f(t.filter[0]) === t.filter[1]}
              title="Filtrar a lista"
            >
              {body}
            </button>
          ) : (
            <div key={t.label} className="card px-5 py-4">
              {body}
            </div>
          );
        })}
      </div>

      <section className="card" aria-labelledby="lista-titulo">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5 pb-4">
          <div>
            <h2 id="lista-titulo" className="h-card">
              Clientes
            </h2>
            <p className="sub">
              {rows.length === active.length ? `${active.length} clientes ativos` : `${rows.length} de ${active.length} clientes ativos`} · clique no nome para abrir a ficha
            </p>
          </div>
          <div className="flex items-center gap-2">
            {filtering && (
              <button
                className="btn-ghost"
                onClick={() => setParams(new URLSearchParams([...params].filter(([k]) => VIEW_KEYS.includes(k) && k !== 'pag')), { replace: true })}
              >
                Limpar filtros
              </button>
            )}
            <button className={`btn-secondary ${more ? 'bg-paper' : ''}`} onClick={() => setMore(!more)} aria-expanded={more}>
              <SlidersHorizontal size={18} strokeWidth={1.75} />
              Termômetros
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-4 border-t border-line px-6 py-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-[240px] flex-[2] flex-col">
              <span className="label">Buscar</span>
              <input className="input" value={f('q')} onChange={(e) => set('q', e.target.value)} placeholder="Nome, razão social ou código PAM" />
            </label>
            {select('empresa', 'Empresa', [['', 'Todas'], ...(companies.data ?? []).map((c) => [String(c.id), c.name] as [string, string])])}
            {select('grupo', 'Grupo', [
              ['', 'Todos'],
              ['com', 'Em algum grupo'],
              ['sem', 'Sem grupo'],
              ...groupList.map((g) => [String(g.id), `${g.name} (${g.n})`] as [string, string]),
            ])}
            {select('saude', 'Saúde', [
              ['', 'Todas'],
              ['vermelho', 'Agir agora'],
              ['amarelo', 'Atenção'],
              ['verde', 'Tranquilo'],
            ])}
            {select('sinais', 'Radar de saída', [
              ['', 'Todos'],
              ['vermelho', 'No vermelho'],
              ['1', '1 sinal ou mais'],
              ['0', 'Sem sinais'],
            ])}
            {select('nps', 'NPS', [
              ['', 'Todos'],
              ['promotor', 'Promotores'],
              ['neutro', 'Neutros'],
              ['detrator', 'Detratores'],
              ['sem', 'Sem resposta'],
            ])}
            {select('ficha', 'Ficha', [
              ['', 'Todas'],
              ['incompletas', 'Incompletas'],
            ])}
          </div>
          {more && (
            <div className="flex flex-wrap items-end gap-3">
              {optionInds.map((ind) =>
                select(`i${ind.id}`, ind.name, [['', 'Todos'], ['vazio', 'Não preenchido'], ...ind.options.filter((o) => o.active).map((o) => [String(o.id), o.label] as [string, string])]),
              )}
              <label className="flex h-[38px] items-center gap-2 text-[15px]">
                <input type="checkbox" className="size-[18px] accent-[#0e0e0e]" checked={!!f('inativos')} onChange={(e) => set('inativos', e.target.checked ? '1' : '')} />
                Incluir inativos
              </label>
            </div>
          )}
        </div>

        {chosenGroup && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-paper px-6 py-3 text-[14px]">
            <Users size={18} strokeWidth={1.75} aria-hidden />
            <span>
              <strong className="font-semibold">Grupo {chosenGroup.name}</strong> · {chosenGroup.n} {chosenGroup.n === 1 ? 'empresa' : 'empresas'}, cada uma com a sua ficha e as suas notas
            </span>
            {groupHealth.map(([color, n]) => (
              <Status key={color} color={color}>
                {HEALTH_LABEL[color]}: {n}
              </Status>
            ))}
            <button className="btn-ghost ml-auto h-[30px] text-[13px]" onClick={() => set('grupo', '')}>
              <X size={14} /> Ver todos
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-separate border-spacing-0">
            <thead>
              <tr className="bg-[#f7f7f5]">
                {columns.map((col) => {
                  const on = col.key === sortKey;
                  const Icon = on ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
                  return (
                    <th key={col.key} className="th border-t p-0" aria-sort={on ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined} title={col.title}>
                      <button className={`flex w-full items-center gap-1 px-4 py-3 text-left uppercase hover:text-ink ${on ? 'text-ink' : ''}`} onClick={() => sortBy(col)}>
                        {col.label}
                        <Icon size={13} className={on ? '' : 'opacity-40'} aria-hidden />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((c) => {
                const pct = c.completeness.total ? Math.round((c.completeness.filled / c.completeness.total) * 100) : 100;
                const pctColor: Color = pct >= 100 ? 'verde' : pct >= 60 ? 'amarelo' : 'vermelho';
                return (
                  <tr key={c.id} className="group hover:bg-hover">
                    <th scope="row" className="td min-w-[220px] text-left font-normal">
                      <a
                        href={`/ficha/${c.id}`}
                        className="h-item hover:underline"
                        onClick={(e) => {
                          e.preventDefault();
                          open(c);
                        }}
                      >
                        {c.name}
                      </a>
                      {(c.pam_code || c.group_name) && (
                        <span className="sub mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                          {c.pam_code && <span>PAM {c.pam_code}</span>}
                          {c.group_name && (
                            <button
                              className="inline-flex items-center gap-1 rounded-[4px] bg-paper px-1.5 py-0.5 text-[12px] font-medium text-body hover:bg-line hover:text-ink"
                              onClick={() => set('grupo', String(c.group_id))}
                              title={`Ver as empresas do grupo ${c.group_name}`}
                            >
                              <Users size={12} strokeWidth={2} aria-hidden />
                              {c.group_name}
                            </button>
                          )}
                        </span>
                      )}
                      {!c.active && <span className="chip c-neutro mt-1">Inativo</span>}
                    </th>
                    <td className="td whitespace-nowrap">
                      {c.health === 'neutro' ? <span className="text-muted">—</span> : <Status color={c.health}>{HEALTH_LABEL[c.health]}</Status>}
                    </td>
                    <td className="td whitespace-nowrap">
                      <span className="flex items-center gap-2">
                        <span className={`w-3 text-right font-semibold t-${c.signals_count ? c.signals_color : 'neutro'}`}>{c.signals_count}</span>
                        <SignalBar count={c.signals_count} total={7} color={c.signals_color === 'neutro' ? 'verde' : c.signals_color} />
                      </span>
                    </td>
                    <td className="td">
                      <span className="flex flex-wrap gap-1">{c.companies.length ? c.companies.map((co) => <CompanyTag key={co.id} code={co.code} />) : <span className="text-muted">—</span>}</span>
                    </td>
                    <td className="td">
                      <PerCompany multi={c.nps_by_company.length > 1} items={c.nps_by_company.map((n) => ({ code: n.company_code, value: n.average, color: n.color }))} />
                    </td>
                    <td className="td">
                      <PerCompany multi={c.pos_by_company.length > 1} items={c.pos_by_company.map((p) => ({ code: p.company_code, value: p.last_score, color: p.color }))} />
                    </td>
                    {optionInds.map((i) => {
                      const v = c.values[String(i.id)];
                      return <td key={i.id} className="td">{v?.label ? <span className={`chip c-${v.color}`}>{v.label}</span> : <span className="text-muted">—</span>}</td>;
                    })}
                    <td className="td">
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 w-12 overflow-hidden rounded-full bg-[#e3e3de]">
                          <span className={`block h-full rounded-full dot-${pctColor}`} style={{ width: `${pct}%` }} />
                        </span>
                        <span className={`text-[13px] font-medium t-${pctColor}`}>{pct}%</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
              {!rows.length && (
                <tr>
                  <td className="td py-12 text-center text-muted" colSpan={columns.length}>
                    Nenhum cliente com esses filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <span className="chip c-verde">bom</span>
            <span className="chip c-amarelo">atenção</span>
            <span className="chip c-vermelho">agir</span>
            <span className="chip c-azul">informativo</span>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-4 text-[13px] text-muted">
            <label className="flex items-center gap-2">
              Linhas por página
              <select className="input h-[30px] w-auto px-2 text-[13px]" value={perPage} onChange={(e) => set('por', e.target.value === String(DEFAULT_PAGE_SIZE) ? '' : e.target.value)}>
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <span>{rows.length ? `${(page - 1) * perPage + 1}–${Math.min(page * perPage, rows.length)} de ${rows.length}` : '0 de 0'}</span>
            <span className="flex gap-1">
              <button className="btn-secondary h-[30px] px-2" disabled={page <= 1} onClick={() => set('pag', String(page - 1))} aria-label="Página anterior">
                <ChevronLeft size={16} />
              </button>
              <button className="btn-secondary h-[30px] px-2" disabled={page >= pages} onClick={() => set('pag', String(page + 1))} aria-label="Próxima página">
                <ChevronRight size={16} />
              </button>
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

/** Nota de cada empresa (RC 9 · DPI 6); com uma empresa só, mostra só a nota. */
function PerCompany({ items, multi }: { items: { code: string | null; value: number | null; color: Color }[]; multi: boolean }) {
  if (!items.length) return <span className="text-muted">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((it, i) => (
        <span key={i} className={`chip c-${it.color}`} title={it.code ?? undefined}>
          {multi && it.code && <span className="font-normal opacity-80">{it.code}</span>}
          {fmtScore(it.value)}
        </span>
      ))}
    </span>
  );
}
