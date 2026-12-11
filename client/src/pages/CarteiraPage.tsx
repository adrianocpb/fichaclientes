import { useQuery } from '@tanstack/react-query';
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
  const users = useQuery({ queryKey: ['users-options'], queryFn: () => api.get<{ id: number; name: string }[]>('/users/options') });

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const f = (k: string) => params.get(k) ?? '';

  const optionInds = (indicators.data ?? []).filter((i) => i.active && i.kind !== 'text');
  const risco = optionInds.find((i) => i.key === 'risco');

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
      if (f('resp') === 'sem' ? c.responsible_id !== null : f('resp') && String(c.responsible_id) !== f('resp')) return false;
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
    const sort = f('ordem') || 'sinais';
    out.sort((a, b) => {
      if (sort === 'nome') return a.name.localeCompare(b.name);
      if (sort === 'nps') return (a.nps?.average ?? 99) - (b.nps?.average ?? 99) || a.name.localeCompare(b.name);
      if (sort === 'ficha') return a.completeness.filled / (a.completeness.total || 1) - b.completeness.filled / (b.completeness.total || 1);
      return b.signals_count - a.signals_count || RANK[b.health] - RANK[a.health] || a.name.localeCompare(b.name);
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, params, indicators.data]);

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
    { label: 'Risco alto', value: String(riskHigh), color: riskHigh ? 'vermelho' : 'verde' },
    { label: 'No vermelho do radar', value: String(exitRed), color: exitRed ? 'vermelho' : 'verde' },
  ];

  const open = (c: ClientSummary) => {
    rememberList(
      rows.map((r) => r.id),
      params.toString(),
    );
    navigate(`/ficha/${c.id}`);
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
          {select('resp', 'Responsável', [['', 'Todos'], ['sem', 'Sem responsável'], ...(users.data ?? []).map((u) => [String(u.id), u.name] as [string, string])])}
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
            {select('ordem', 'Ordenar por', [
              ['', 'Sinais de saída'],
              ['nome', 'Nome'],
              ['nps', 'NPS (menor primeiro)'],
              ['ficha', 'Ficha menos completa'],
            ])}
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
        {[...params.keys()].length > 0 && (
          <button className="btn-ghost ml-auto text-sm" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
            Limpar filtros
          </button>
        )}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1000px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="th">Cliente</th>
              <th className="th">Saúde</th>
              <th className="th">Sinais</th>
              <th className="th">Empresas</th>
              <th className="th">Resp.</th>
              <th className="th">NPS</th>
              <th className="th">Pós-venda</th>
              {optionInds.map((i) => (
                <th key={i.id} className="th">
                  {i.name.replace('Retorno cliente → empresa', 'Retorno').replace('Risco do negócio', 'Risco').replace('Perfil do cliente', 'Perfil').replace('Reclamação recente', 'Recl.')}
                </th>
              ))}
              <th className="th">Ficha</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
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
                  <td className={`td c-${c.health} font-semibold`}>{HEALTH_LABEL[c.health]}</td>
                  <td className={`td c-${c.signals_color} font-semibold`}>{c.signals_count}</td>
                  <td className="td whitespace-nowrap">{c.companies.map((co) => co.code).join(' · ') || '—'}</td>
                  <td className="td whitespace-nowrap">{c.responsible_name?.split(' ').map((p, i) => (i ? `${p[0]}.` : p)).join(' ') ?? '—'}</td>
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
                <td className="td py-8 text-center text-muted" colSpan={8 + optionInds.length}>
                  Nenhum cliente com esses filtros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted">
        {rows.length} de {active.length} clientes ativos.{' '}
        {user?.role !== 'colaborador' && (
          <Link to="/importar" className="text-action">
            Importar pesquisas
          </Link>
        )}
      </p>
    </div>
  );
}
