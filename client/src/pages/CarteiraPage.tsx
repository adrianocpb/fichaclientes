import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorBox, Spinner } from '../components/ui';
import { api, type ClientList, type ClientSummary, type Color, type Company, type Indicator } from '../lib/api';
import { useAuth } from '../lib/auth';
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
  const { user } = useAuth();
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
      { key: 'nps', label: 'NPS', first: 'asc', value: (c) => c.nps?.average ?? null },
      { key: 'pos', label: 'Pós-venda', first: 'asc', value: (c) => c.pos_venda?.last_score ?? null },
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
        const hay = [c.name, c.pam_code ?? '', ...c.aliases.map((a) => a.name)]
          .join(' ')
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (f('empresa') && !c.companies.some((co) => String(co.id) === f('empresa'))) return false;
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
  const pos = active.filter((c) => c.pos_venda).map((c) => c.pos_venda!.average);
  const posAvg = pos.length ? pos.reduce((s, n) => s + n, 0) / pos.length : null;
  const riskHigh = risco ? active.filter((c) => c.values[String(risco.id)]?.color === 'vermelho').length : 0;
  const exitRed = active.filter((c) => c.signals_color === 'vermelho').length;
  const pNps = list.data!.portfolio_nps.nps;
  const pct = active.length ? Math.round((complete / active.length) * 100) : 0;

  const headline =
    exitRed > 0
      ? `Carteira: ${exitRed} ${exitRed === 1 ? 'cliente' : 'clientes'} no vermelho do radar de saída`
      : `Carteira: ${active.length} clientes, nenhum no vermelho do radar de saída`;

  const tiles: { label: string; value: string; color: Color }[] = [
    { label: 'Clientes ativos', value: String(active.length), color: 'neutro' },
    { label: 'Fichas completas', value: `${pct}%`, color: pct >= 90 ? 'verde' : pct >= 60 ? 'amarelo' : 'vermelho' },
    { label: `NPS ${list.data!.nps_year} (carteira)`, value: pNps === null ? '—' : String(pNps), color: npsPortfolioColor(pNps) },
    { label: 'Pós-venda média', value: fmtScore(posAvg === null ? null : Math.round(posAvg * 10) / 10), color: posAvg === null ? 'neutro' : posAvg >= 9 ? 'verde' : posAvg >= 7 ? 'amarelo' : 'vermelho' },
    { label: 'Risco do negócio alto', value: String(riskHigh), color: riskHigh ? 'vermelho' : 'verde' },
    { label: 'No vermelho do radar', value: String(exitRed), color: exitRed ? 'vermelho' : 'verde' },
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

  const select = (k: string, label: string, options: [string, string][], wide = false) => (
    <label className={`flex flex-col gap-1 ${wide ? 'min-w-[200px] flex-1' : ''}`}>
      <span className="label mb-0">{label}</span>
      <select className={`input ${f(k) ? 'border-action ring-1 ring-action' : ''}`} value={f(k)} onChange={(e) => set(k, e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[32px] leading-tight font-bold text-balance">{headline}</h1>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="card px-4 py-3">
            <p className="text-[13px] text-muted">{t.label}</p>
            <p className={`mt-1 text-[28px] font-bold t-${t.color}`}>{t.value}</p>
          </div>
        ))}
      </div>

      <div className="card flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[220px] flex-[2] flex-col gap-1">
            <span className="label mb-0">Buscar cliente, razão social ou código PAM</span>
            <input className="input" value={f('q')} onChange={(e) => set('q', e.target.value)} placeholder="Ex.: Sol Nascente" />
          </label>
          {select('empresa', 'Empresa', [['', 'Todas'], ...(companies.data ?? []).map((c) => [String(c.id), c.name] as [string, string])])}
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
          <button className="btn-ghost" onClick={() => setMore(!more)}>
            {more ? '− menos filtros' : '+ filtros por termômetro'}
          </button>
        </div>
        {more && (
          <div className="flex flex-wrap items-end gap-3 border-t border-line pt-3">
            {optionInds.map((ind) =>
              select(`i${ind.id}`, ind.name, [['', 'Todos'], ['vazio', 'Não preenchido'], ...ind.options.filter((o) => o.active).map((o) => [String(o.id), o.label] as [string, string])]),
            )}
            <label className="flex items-center gap-2 pb-2 text-[15px]">
              <input type="checkbox" className="size-5" checked={!!f('inativos')} onChange={(e) => set('inativos', e.target.checked ? '1' : '')} />
              Incluir inativos
            </label>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">
        <span>Mapa de calor:</span>
        <span className="chip c-verde">bom</span>
        <span className="chip c-amarelo">atenção</span>
        <span className="chip c-vermelho">agir</span>
        <span className="chip c-azul">informativo</span>
        <span className="chip c-neutro">não preenchido</span>
        <span>· clique no cliente para abrir a ficha</span>
        {[...params.keys()].some((k) => !VIEW_KEYS.includes(k)) && (
          <button
            className="btn-ghost ml-auto text-sm"
            onClick={() => setParams(new URLSearchParams([...params].filter(([k]) => VIEW_KEYS.includes(k) && k !== 'pag')), { replace: true })}
          >
            Limpar filtros
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <label className="flex items-center gap-2 text-sm text-muted">
          Mostrar
          <select className="input w-auto py-1.5" value={perPage} onChange={(e) => set('por', e.target.value === String(DEFAULT_PAGE_SIZE) ? '' : e.target.value)}>
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          por página
        </label>
        <button className="btn-secondary" disabled={!rows.length || exportXlsx.isPending} onClick={() => exportXlsx.mutate()}>
          <Download size={18} />
          {exportXlsx.isPending ? 'Gerando…' : `Exportar Excel (${rows.length})`}
        </button>
      </div>
      <ErrorBox error={exportXlsx.error} />

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1000px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {columns.map((col) => {
                const on = col.key === sortKey;
                const Icon = on ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th key={col.key} className="th p-0" aria-sort={on ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined} title={col.title}>
                    <button
                      className={`flex w-full items-center gap-1 px-3 py-2.5 text-left whitespace-nowrap hover:text-ink ${on ? 'text-ink' : ''}`}
                      onClick={() => sortBy(col)}
                    >
                      {col.label}
                      <Icon size={14} className={on ? 'text-action' : 'opacity-40'} aria-hidden />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((c) => {
              const pct = c.completeness.total ? Math.round((c.completeness.filled / c.completeness.total) * 100) : 100;
              return (
                <tr key={c.id} className="hover:bg-paper">
                  <th scope="row" className="td text-left font-medium">
                    <a
                      href={`/ficha/${c.id}`}
                      className="text-action hover:underline"
                      onClick={(e) => {
                        e.preventDefault();
                        open(c);
                      }}
                    >
                      {c.name}
                    </a>
                    {!c.active && <span className="ml-2 text-xs text-muted">inativo</span>}
                  </th>
                  <td className={`td whitespace-nowrap c-${c.health} font-semibold`}>{HEALTH_LABEL[c.health]}</td>
                  <td className={`td c-${c.signals_color} font-semibold`}>{c.signals_count}</td>
                  <td className="td whitespace-nowrap">{c.companies.map((co) => co.code).join(' · ') || '—'}</td>
                  <td className={`td c-${c.nps?.color ?? 'neutro'} font-semibold`}>{fmtScore(c.nps?.average)}</td>
                  <td className={`td c-${c.pos_venda?.color ?? 'neutro'} font-semibold`}>{fmtScore(c.pos_venda?.last_score)}</td>
                  {optionInds.map((i) => {
                    const v = c.values[String(i.id)];
                    return (
                      <td key={i.id} className={`td whitespace-nowrap c-${v?.color ?? 'neutro'} ${v?.color && v.color !== 'azul' ? 'font-semibold' : ''}`}>
                        {v?.label ?? '—'}
                      </td>
                    );
                  })}
                  <td className={`td font-semibold c-${pct >= 100 ? 'verde' : pct >= 60 ? 'amarelo' : 'vermelho'}`}>{pct}%</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td className="td py-8 text-center text-muted" colSpan={columns.length}>
                  Nenhum cliente com esses filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
        <span>
          {rows.length ? `${(page - 1) * perPage + 1}–${Math.min(page * perPage, rows.length)} de ${rows.length}` : '0'} clientes
          {rows.length !== active.length ? ` (filtrados de ${active.length} ativos)` : ''}
        </span>
        {pages > 1 && (
          <span className="flex items-center gap-1">
            <button className="btn-secondary px-3 py-1" disabled={page <= 1} onClick={() => set('pag', String(page - 1))}>
              Anterior
            </button>
            <span className="px-2">
              Página {page} de {pages}
            </span>
            <button className="btn-secondary px-3 py-1" disabled={page >= pages} onClick={() => set('pag', String(page + 1))}>
              Próxima
            </button>
          </span>
        )}
        {user?.role !== 'colaborador' && (
          <Link to="/importar" className="ml-auto text-action">
            Importar pesquisas
          </Link>
        )}
      </div>
    </div>
  );
}
