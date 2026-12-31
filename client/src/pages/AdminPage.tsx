import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Chip, ErrorBox, Field, Modal, PageHeader, Spinner, Tabs } from '../components/ui';
import { api, type ClientList, type ClientSummary, type Color, type Company, type Group, type Indicator, type Option, type Role, type Settings } from '../lib/api';
import { COLOR_LABEL, fmtDateTime, ROLE_LABEL } from '../lib/format';

const TABS = [
  ['clientes', 'Clientes'],
  ['usuarios', 'Usuários'],
  ['termometros', 'Termômetros'],
  ['radar', 'Radar e cores'],
  ['empresas', 'Empresas'],
] as const;
type Tab = (typeof TABS)[number][0];
const COLORS: Color[] = ['verde', 'amarelo', 'vermelho', 'azul', 'neutro'];

export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('aba') as Tab) || 'clientes';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Administração" subtitle="Cadastros de clientes e usuários, termômetros, radar de saída e empresas do grupo." />
      <Tabs items={TABS.map(([key, label]) => ({ key, label }))} current={tab} onChange={(key) => setParams({ aba: key })} />
      {tab === 'clientes' && <ClientsTab />}
      {tab === 'usuarios' && <UsersTab />}
      {tab === 'termometros' && <IndicatorsTab />}
      {tab === 'radar' && <RadarTab />}
      {tab === 'empresas' && <CompaniesTab />}
    </div>
  );
}

function useCompanies() {
  return useQuery({ queryKey: ['companies'], queryFn: () => api.get<(Company & { keywords: string; active: number })[]>('/catalog/companies') });
}

// ---------------------------------------------------------------- Clientes

function ClientsTab() {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<ClientSummary | 'new' | null>(null);
  const list = useQuery({ queryKey: ['clients'], queryFn: () => api.get<ClientList>('/clients') });
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (list.data?.clients ?? [])
      .filter((c) => !term || c.name.toLowerCase().includes(term) || c.pam_code?.includes(term) || c.group_name?.toLowerCase().includes(term) || c.aliases.some((a) => a.name.toLowerCase().includes(term)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [list.data, q]);
  if (list.isLoading) return <Spinner />;
  // Mantém o modal com os dados mais novos depois de salvar razões sociais.
  const current = editing && editing !== 'new' ? (list.data?.clients.find((c) => c.id === editing.id) ?? editing) : editing;
  return (
    <section className="card p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <input className="input max-w-sm" placeholder="Buscar por nome, razão social, grupo ou código PAM" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-primary" onClick={() => setEditing('new')}>
          <Plus size={18} /> Novo cliente
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="th">Cliente</th>
              <th className="th">Código PAM</th>
              <th className="th">Empresas</th>
              <th className="th">Grupo</th>
              <th className="th text-right">Razões sociais</th>
              <th className="th">Origem</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={c.active ? '' : 'text-muted'}>
                <td className="td">
                  <Link to={`/ficha/${c.id}`} className="font-semibold hover:underline">
                    {c.name}
                  </Link>
                  {!c.active && <span className="ml-2 text-xs">(inativo)</span>}
                </td>
                <td className="td">{c.pam_code ?? <span className="t-vermelho font-semibold">sem código</span>}</td>
                <td className="td">{c.companies.map((x) => x.code).join(', ') || '—'}</td>
                <td className="td">{c.group_name ?? '—'}</td>
                <td className="td text-right">{c.aliases.length}</td>
                <td className="td">{c.origin === 'importacao' ? 'Importação' : 'Manual'}</td>
                <td className="td text-right">
                  <button className="btn-ghost text-sm" onClick={() => setEditing(c)}>
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {current && <ClientModal client={current === 'new' ? null : current} onClose={() => setEditing(null)} />}
    </section>
  );
}

function ClientModal({ client, onClose }: { client: ClientSummary | null; onClose: () => void }) {
  const qc = useQueryClient();
  const companies = useCompanies();
  const groups = useQuery({ queryKey: ['groups'], queryFn: () => api.get<Group[]>('/groups') });
  const [form, setForm] = useState({
    name: client?.name ?? '',
    pam_code: client?.pam_code ?? '',
    client_since: client?.client_since ?? '',
    group_name: client?.group_name ?? '',
    active: client ? !!client.active : true,
    company_ids: client?.companies.map((c) => c.id) ?? [],
  });
  const [alias, setAlias] = useState('');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['clients'] });
    qc.invalidateQueries({ queryKey: ['client'] });
  };
  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, pam_code: form.pam_code || null, client_since: form.client_since || null, group_name: form.group_name.trim() || null };
      return client ? api.put(`/clients/${client.id}`, body) : api.post('/clients', body);
    },
    onSuccess: () => {
      refresh();
      qc.invalidateQueries({ queryKey: ['groups'] });
      onClose();
    },
  });
  const addAlias = useMutation({
    mutationFn: () => api.post(`/clients/${client!.id}/aliases`, { name: alias }),
    onSuccess: () => {
      setAlias('');
      refresh();
    },
  });
  const removeAlias = useMutation({ mutationFn: (aliasId: number) => api.del(`/clients/${client!.id}/aliases/${aliasId}`), onSuccess: refresh });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm({ ...form, [k]: v });

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={client ? `Editar ${client.name}` : 'Novo cliente'}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={save.isPending || !form.name.trim()} onClick={() => save.mutate()}>
            Salvar
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome na ficha" className="sm:col-span-2">
          <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Código no PAM">
          <input className="input" value={form.pam_code} onChange={(e) => set('pam_code', e.target.value)} placeholder="ex.: 10432" />
        </Field>
        <Field label="Cliente desde">
          <input className="input" type="date" value={form.client_since} onChange={(e) => set('client_since', e.target.value)} />
        </Field>
        <Field label="Grupo (filiais, mesmo dono)">
          <input className="input" list="admin-grupos" value={form.group_name} onChange={(e) => set('group_name', e.target.value)} placeholder="Sem grupo" />
          <datalist id="admin-grupos">
            {(groups.data ?? []).map((g) => (
              <option key={g.id} value={g.name} />
            ))}
          </datalist>
        </Field>
        <div className="flex flex-col justify-end gap-2 text-[15px]">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4" checked={form.active} onChange={(e) => set('active', e.target.checked)} /> Cliente ativo
          </label>
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="label">Empresas que atendem</legend>
          <div className="flex flex-wrap gap-4 text-[15px]">
            {(companies.data ?? []).map((c) => (
              <label key={c.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={form.company_ids.includes(c.id)}
                  onChange={(e) => set('company_ids', e.target.checked ? [...form.company_ids, c.id] : form.company_ids.filter((x) => x !== c.id))}
                />
                {c.name}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {client && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="font-semibold">Razões sociais ligadas</h3>
          <p className="mb-3 text-[13px] text-muted">Toda resposta de pesquisa com um destes nomes cai nesta ficha. Use para nomes diferentes da mesma empresa (nome antigo, erro de digitação). Filiais têm ficha própria, no mesmo grupo.</p>
          <ul className="mb-3 flex flex-col gap-1">
            {client.aliases.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 rounded-md bg-paper px-3 py-1.5 text-sm">
                {a.name}
                <button
                  className="btn-ghost p-1 text-muted"
                  aria-label={`Desligar ${a.name}`}
                  title="Desligar: as respostas desse nome voltam a esperar conciliação"
                  onClick={() => confirm(`Desligar "${a.name}" desta ficha? As respostas desse nome saem da ficha.`) && removeAlias.mutate(a.id)}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (alias.trim()) addAlias.mutate();
            }}
          >
            <input className="input" placeholder="Outra razão social do grupo" value={alias} onChange={(e) => setAlias(e.target.value)} />
            <button className="btn-secondary whitespace-nowrap" disabled={!alias.trim() || addAlias.isPending}>
              Ligar
            </button>
          </form>
          <ErrorBox error={addAlias.error ?? removeAlias.error} />
        </div>
      )}
      <div className="mt-4">
        <ErrorBox error={save.error} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Usuários

interface UserRow {
  id: number;
  name: string;
  email: string;
  role: Role;
  active: number;
  last_login_at: string | null;
}

function UsersTab() {
  const [editing, setEditing] = useState<UserRow | 'new' | null>(null);
  const users = useQuery({ queryKey: ['users', 'admin'], queryFn: () => api.get<UserRow[]>('/users') });
  if (users.isLoading) return <Spinner />;
  return (
    <section className="card p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Administrador: tudo. Gestor: preenche as fichas e importa pesquisas. Colaborador: preenche as fichas (termômetros e radar).
        </p>
        <button className="btn-primary" onClick={() => setEditing('new')}>
          <Plus size={18} /> Novo usuário
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="th">Nome</th>
              <th className="th">E-mail</th>
              <th className="th">Perfil</th>
              <th className="th">Último acesso</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {users.data!.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'text-muted'}>
                <td className="td font-semibold">
                  {u.name}
                  {!u.active && <span className="ml-2 text-xs font-normal">(inativo)</span>}
                </td>
                <td className="td">{u.email}</td>
                <td className="td">{ROLE_LABEL[u.role]}</td>
                <td className="td">{u.last_login_at ? fmtDateTime(u.last_login_at) : '—'}</td>
                <td className="td text-right">
                  <button className="btn-ghost text-sm" onClick={() => setEditing(u)}>
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <UserModal user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function UserModal({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: user?.name ?? '', email: user?.email ?? '', role: user?.role ?? ('colaborador' as Role), active: user ? !!user.active : true, password: '' });
  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, password: form.password || undefined };
      return user ? api.put(`/users/${user.id}`, body) : api.post('/users', body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={user ? `Editar ${user.name}` : 'Novo usuário'}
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
      <div className="grid gap-4">
        <Field label="Nome">
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="E-mail">
          <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Perfil">
          <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={user ? 'Nova senha (deixe em branco para manter)' : 'Senha inicial (mínimo de 8 caracteres)'}>
          <input className="input" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        {user && (
          <label className="flex items-center gap-2 text-[15px]">
            <input type="checkbox" className="size-4" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Usuário ativo
          </label>
        )}
        <ErrorBox error={save.error} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Termômetros

const KIND_LABEL: Record<Indicator['kind'], string> = { options: 'Opções', options_text: 'Opções + detalhe em texto', text: 'Texto livre' };

function IndicatorsTab() {
  const [editing, setEditing] = useState<Indicator | 'new' | null>(null);
  const indicators = useQuery({ queryKey: ['indicators', 'all'], queryFn: () => api.get<Indicator[]>('/catalog/indicators') });
  if (indicators.isLoading) return <Spinner />;
  const current = editing && editing !== 'new' ? (indicators.data!.find((i) => i.id === editing.id) ?? editing) : editing;
  return (
    <section className="card p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Novos termômetros aparecem em todas as fichas. O tipo não muda depois de criado; opções em uso são desativadas, nunca apagadas.</p>
        <button className="btn-primary" onClick={() => setEditing('new')}>
          <Plus size={18} /> Novo termômetro
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="th">Termômetro</th>
              <th className="th">Tipo</th>
              <th className="th">Opções</th>
              <th className="th">Entra na saúde</th>
              <th className="th">Conta no preenchimento</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {indicators.data!.map((i) => (
              <tr key={i.id} className={i.active ? '' : 'text-muted'}>
                <td className="td font-semibold">
                  {i.name}
                  {!i.active && <span className="ml-2 text-xs font-normal">(inativo)</span>}
                  {i.source === 'segmentacao' && <span className="ml-2 text-xs font-normal text-muted">vem da segmentação</span>}
                </td>
                <td className="td">{KIND_LABEL[i.kind]}</td>
                <td className="td">
                  <div className="flex flex-wrap gap-1">
                    {i.options
                      .filter((o) => o.active)
                      .map((o) => (
                        <Chip key={o.id} color={o.color}>
                          {o.label}
                        </Chip>
                      ))}
                  </div>
                </td>
                <td className="td">{i.in_health ? 'Sim' : 'Não'}</td>
                <td className="td">{i.counts_for_completeness ? 'Sim' : 'Não'}</td>
                <td className="td text-right">
                  <button className="btn-ghost text-sm" onClick={() => setEditing(i)}>
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {current && <IndicatorModal indicator={current === 'new' ? null : current} onClose={() => setEditing(null)} />}
    </section>
  );
}

function IndicatorModal({ indicator, onClose }: { indicator: Indicator | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: indicator?.name ?? '',
    kind: indicator?.kind ?? ('options' as Indicator['kind']),
    source: indicator?.source ?? ('equipe' as Indicator['source']),
    help: indicator?.help ?? '',
    in_health: !!indicator?.in_health,
    counts_for_completeness: indicator ? !!indicator.counts_for_completeness : true,
    active: indicator ? !!indicator.active : true,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['indicators'] });
    qc.invalidateQueries({ queryKey: ['clients'] });
    qc.invalidateQueries({ queryKey: ['client'] });
  };
  const save = useMutation({
    mutationFn: () => {
      const { kind, ...rest } = form;
      const body = { ...rest, help: form.help || null };
      return indicator ? api.put<Indicator>(`/catalog/indicators/${indicator.id}`, body) : api.post<Indicator>('/catalog/indicators', { ...body, kind });
    },
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={indicator ? `Termômetro: ${indicator.name}` : 'Novo termômetro'}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Fechar
          </button>
          <button className="btn-primary" disabled={save.isPending || !form.name.trim()} onClick={() => save.mutate()}>
            {indicator ? 'Salvar termômetro' : 'Criar e adicionar opções'}
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" className="sm:col-span-2">
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Tipo">
          <select className="input" disabled={!!indicator} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Indicator['kind'] })}>
            {(Object.keys(KIND_LABEL) as Indicator['kind'][]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Quem preenche">
          <select className="input" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value as Indicator['source'] })}>
            <option value="equipe">Equipe de atendimento</option>
            <option value="segmentacao">Vem da segmentação</option>
          </select>
        </Field>
        <Field label="Ajuda (aparece ao preencher)" className="sm:col-span-2">
          <textarea className="input min-h-16" value={form.help} onChange={(e) => setForm({ ...form, help: e.target.value })} />
        </Field>
        <div className="flex flex-col gap-2 text-[15px] sm:col-span-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4" checked={form.in_health} onChange={(e) => setForm({ ...form, in_health: e.target.checked })} />
            Entra na cor de saúde do cliente (a pior cor manda)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              checked={form.counts_for_completeness}
              onChange={(e) => setForm({ ...form, counts_for_completeness: e.target.checked })}
            />
            Conta para "ficha completa"
          </label>
          {indicator && (
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Ativo
            </label>
          )}
        </div>
      </div>
      <div className="mt-3">
        <ErrorBox error={save.error} />
      </div>
      {indicator && indicator.kind !== 'text' && <OptionsEditor indicator={indicator} onChange={refresh} />}
      {!indicator && form.kind !== 'text' && <p className="mt-4 text-sm text-muted">Depois de criar, edite o termômetro para cadastrar as opções.</p>}
    </Modal>
  );
}

function OptionsEditor({ indicator, onChange }: { indicator: Indicator; onChange: () => void }) {
  const empty = { label: '', interpretation: '', description: '', color: 'azul' as Color };
  const [draft, setDraft] = useState(empty);
  const add = useMutation({
    mutationFn: () =>
      api.post(`/catalog/indicators/${indicator.id}/options`, { ...draft, interpretation: draft.interpretation || null, description: draft.description || null }),
    onSuccess: () => {
      setDraft(empty);
      onChange();
    },
  });
  return (
    <div className="mt-6 border-t border-line pt-5">
      <h3 className="font-semibold">Opções</h3>
      <p className="mb-3 text-[13px] text-muted">
        A cor diz o que a opção significa: verde bom, amarelo atenção, vermelho risco, azul só informa. A interpretação aparece no resumo da ficha, depois do
        valor (ex.: "Risco do negócio: Alto — o cliente demanda atenção…").
      </p>
      <div className="flex flex-col gap-3">
        {indicator.options.map((o) => (
          <OptionRow key={o.id} option={o} indicatorName={indicator.name} onChange={onChange} />
        ))}
      </div>
      <div className="mt-4 grid gap-2 rounded-md bg-paper p-3 sm:grid-cols-[1fr_160px_auto]">
        <input className="input" placeholder="Nova opção" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
        <ColorSelect value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
        <button className="btn-secondary" disabled={!draft.label.trim() || add.isPending} onClick={() => add.mutate()}>
          Adicionar
        </button>
        <input
          className="input sm:col-span-3"
          placeholder="Interpretação no resumo (o que isso quer dizer para o atendimento)"
          maxLength={300}
          value={draft.interpretation}
          onChange={(e) => setDraft({ ...draft, interpretation: e.target.value })}
        />
        <textarea
          className="input min-h-14 sm:col-span-3"
          placeholder="Como atender (opcional, aparece em destaque na ficha)"
          value={draft.description}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        />
      </div>
      <ErrorBox error={add.error} />
    </div>
  );
}

function OptionRow({ option, indicatorName, onChange }: { option: Option; indicatorName: string; onChange: () => void }) {
  const fromOption = () => ({
    label: option.label,
    interpretation: option.interpretation ?? '',
    description: option.description ?? '',
    color: option.color,
    active: !!option.active,
  });
  const [form, setForm] = useState(fromOption);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setForm(fromOption()), [option]);
  const dirty = JSON.stringify(form) !== JSON.stringify(fromOption());
  const save = useMutation({
    mutationFn: () => api.put(`/catalog/options/${option.id}`, { ...form, interpretation: form.interpretation || null, description: form.description || null }),
    onSuccess: onChange,
  });
  return (
    <div className={`grid gap-2 rounded-md border border-line p-3 sm:grid-cols-[1fr_160px_auto_auto] ${form.active ? '' : 'opacity-60'}`}>
      <input className="input" aria-label="Nome da opção" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
      <ColorSelect value={form.color} onChange={(color) => setForm({ ...form, color })} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Ativa
      </label>
      <button className="btn-secondary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
        Salvar
      </button>
      <label className="sm:col-span-4">
        <span className="label">
          Interpretação no resumo: "{indicatorName}: {form.label} — …"
        </span>
        <input
          className="input"
          maxLength={300}
          placeholder="O que isso quer dizer para o atendimento"
          value={form.interpretation}
          onChange={(e) => setForm({ ...form, interpretation: e.target.value })}
        />
      </label>
      <label className="sm:col-span-4">
        <span className="label">Como atender (opcional, aparece em destaque na ficha)</span>
        <textarea className="input min-h-14" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </label>
      <div className="sm:col-span-4">
        <ErrorBox error={save.error} />
      </div>
    </div>
  );
}

function ColorSelect({ value, onChange }: { value: Color; onChange: (c: Color) => void }) {
  return (
    <select className={`input font-semibold c-${value}`} aria-label="Cor" value={value} onChange={(e) => onChange(e.target.value as Color)}>
      {COLORS.map((c) => (
        <option key={c} value={c} className="bg-white text-ink">
          {COLOR_LABEL[c]}
        </option>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------- Radar e cores

interface SignalDef {
  id: number;
  label: string;
  interpretation: string | null;
  position: number;
  active: number;
}

function RadarTab() {
  const qc = useQueryClient();
  const signals = useQuery({ queryKey: ['signals'], queryFn: () => api.get<SignalDef[]>('/catalog/signals') });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/catalog/settings') });
  const [newSignal, setNewSignal] = useState('');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['signals'] });
    qc.invalidateQueries({ queryKey: ['clients'] });
    qc.invalidateQueries({ queryKey: ['client'] });
  };
  const add = useMutation({
    mutationFn: () => api.post('/catalog/signals', { label: newSignal }),
    onSuccess: () => {
      setNewSignal('');
      refresh();
    },
  });
  if (signals.isLoading || settings.isLoading) return <Spinner />;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <section className="card p-6">
        <h2 className="h-card">Sinais do radar de saída</h2>
        <p className="mb-3 text-sm text-muted">Sinal desativado some das fichas, mas o que já foi marcado continua no histórico.</p>
        <div className="flex flex-col gap-2">
          {signals.data!.map((s) => (
            <SignalRowEdit key={s.id} signal={s} onChange={refresh} />
          ))}
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (newSignal.trim()) add.mutate();
          }}
        >
          <input className="input" placeholder="Novo sinal" value={newSignal} onChange={(e) => setNewSignal(e.target.value)} />
          <button className="btn-secondary" disabled={!newSignal.trim() || add.isPending}>
            Adicionar
          </button>
        </form>
        <ErrorBox error={add.error} />
      </section>
      <ThresholdsForm settings={settings.data!} />
    </div>
  );
}

function SignalRowEdit({ signal, onChange }: { signal: SignalDef; onChange: () => void }) {
  const [label, setLabel] = useState(signal.label);
  const [meaning, setMeaning] = useState(signal.interpretation ?? '');
  const dirty = label !== signal.label || meaning !== (signal.interpretation ?? '');
  const save = useMutation({
    mutationFn: (body: Partial<{ label: string; interpretation: string | null; active: boolean }>) => api.put(`/catalog/signals/${signal.id}`, body),
    onSuccess: onChange,
  });
  return (
    <div className={`grid gap-2 rounded-md border border-line p-3 sm:grid-cols-[1fr_auto_auto] ${signal.active ? '' : 'opacity-60'}`}>
      <input className="input" aria-label="Sinal" value={label} onChange={(e) => setLabel(e.target.value)} />
      <button className="btn-secondary" disabled={!dirty || !label.trim() || save.isPending} onClick={() => save.mutate({ label, interpretation: meaning || null })}>
        Salvar
      </button>
      <label className="flex items-center gap-1.5 text-sm whitespace-nowrap">
        <input type="checkbox" className="size-4" checked={!!signal.active} onChange={(e) => save.mutate({ active: e.target.checked })} /> Ativo
      </label>
      <input
        className="input sm:col-span-3"
        aria-label={`Interpretação de ${signal.label}`}
        placeholder="Interpretação no resumo (o que esse sinal costuma indicar)"
        maxLength={300}
        value={meaning}
        onChange={(e) => setMeaning(e.target.value)}
      />
    </div>
  );
}

function ThresholdsForm({ settings }: { settings: Settings }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(settings);
  const save = useMutation({
    mutationFn: () => api.put<Settings>('/catalog/settings', form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings'] });
      qc.invalidateQueries({ queryKey: ['clients'] });
      qc.invalidateQueries({ queryKey: ['client'] });
    },
  });
  const num = (k: keyof Settings, min: number, max: number) => (
    <input type="number" min={min} max={max} className="input w-20 text-center" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
  );
  const g = Number(form.score_green_min);
  const a = Number(form.score_amber_min);
  return (
    <section className="card flex flex-col gap-4 p-6">
      <h2 className="h-card">Limites das cores</h2>
      <div>
        <h3 className="mb-2 font-semibold">Notas (NPS e pós-venda, 0 a 10)</h3>
        <div className="flex flex-col gap-2 text-[15px]">
          <span className="flex items-center gap-2">
            <Chip color="verde">Verde</Chip> nota a partir de {num('score_green_min', 0, 10)}
          </span>
          <span className="flex items-center gap-2">
            <Chip color="amarelo">Amarelo</Chip> nota a partir de {num('score_amber_min', 0, 10)}
          </span>
          <span className="flex items-center gap-2">
            <Chip color="vermelho">Vermelho</Chip> abaixo de {Number.isFinite(a) ? a : '—'}
          </span>
        </div>
        <p className="mt-2 text-[13px] text-muted">
          Padrão do NPS: {g === 9 && a === 7 ? 'em uso' : '9–10 promotor, 7–8 neutro, 0–6 detrator'}. O NPS da carteira continua sendo % promotores − % detratores.
        </p>
      </div>
      <div>
        <h3 className="mb-2 font-semibold">Radar de saída (sinais marcados)</h3>
        <div className="flex flex-col gap-2 text-[15px]">
          <span className="flex items-center gap-2">
            <Chip color="amarelo">Amarelo</Chip> a partir de {num('signals_amber', 1, 20)} sinais
          </span>
          <span className="flex items-center gap-2">
            <Chip color="vermelho">Vermelho</Chip> a partir de {num('signals_red', 1, 20)} sinais
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>
          Salvar limites
        </button>
        {save.isSuccess && <span className="t-verde text-sm font-semibold">Salvo</span>}
      </div>
      <ErrorBox error={save.error} />
    </section>
  );
}

// ---------------------------------------------------------------- Empresas

function CompaniesTab() {
  const companies = useCompanies();
  if (companies.isLoading) return <Spinner />;
  return (
    <section className="card p-6">
      <p className="mb-3 text-sm text-muted">
        As palavras-chave ligam uma pesquisa à empresa pelo nome da pesquisa na planilha (separe por |). Ex.: "Pesquisa Anual - RUI CADETE" contém RUI CADETE.
      </p>
      <div className="flex flex-col gap-2">
        {companies.data!.map((c) => (
          <CompanyRow key={c.id} company={c} />
        ))}
      </div>
    </section>
  );
}

function CompanyRow({ company }: { company: Company & { keywords: string; active: number } }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ code: company.code, name: company.name, keywords: company.keywords });
  const dirty = form.code !== company.code || form.name !== company.name || form.keywords !== company.keywords;
  const save = useMutation({ mutationFn: () => api.put(`/catalog/companies/${company.id}`, form), onSuccess: () => qc.invalidateQueries({ queryKey: ['companies'] }) });
  return (
    <div className="grid gap-2 sm:grid-cols-[90px_1fr_2fr_auto]">
      <input className="input" aria-label="Sigla" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
      <input className="input" aria-label="Nome" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <input className="input" aria-label="Palavras-chave" value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
      <button className="btn-secondary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
        Salvar
      </button>
      <div className="sm:col-span-4">
        <ErrorBox error={save.error} />
      </div>
    </div>
  );
}
