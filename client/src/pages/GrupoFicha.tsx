import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, ErrorBox, Modal, Status } from '../components/ui';
import { api, type ClientDetail, type ClientList, type ClientSummary, type Color, type Group } from '../lib/api';
import { fmtScore, HEALTH_LABEL } from '../lib/format';

/** Nota de cada empresa (RC 9 · DPI 6). */
function Notes({ items }: { items: { code: string | null; value: number | null; color: Color }[] }) {
  if (!items.length) return <span className="text-muted">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((it, i) => (
        <span key={i} className={`chip c-${it.color}`}>
          {items.length > 1 && it.code && <span className="font-normal opacity-80">{it.code}</span>}
          {fmtScore(it.value)}
        </span>
      ))}
    </span>
  );
}

/**
 * Outras empresas do mesmo grupo, cada uma com a sua saúde e as suas notas. O grupo não tem nota:
 * serve para perceber que uma nota ruim aqui pode respingar nas outras empresas.
 */
export function GrupoCard({ c, isAdmin, onEdit }: { c: ClientDetail; isAdmin: boolean; onEdit: () => void }) {
  if (!c.group_id) return null;
  const members = c.group_members;
  const worst = members.filter((m) => m.health === 'vermelho').length;
  return (
    <Card
      title={`Outras empresas do grupo ${c.group_name}`}
      subtitle={
        members.length
          ? worst
            ? `${worst} ${worst === 1 ? 'empresa do grupo está' : 'empresas do grupo estão'} em "agir agora". Cada empresa tem a sua ficha e as suas notas.`
            : 'Cada empresa tem a sua ficha e as suas notas. Uma nota ruim aqui pode respingar nas outras.'
          : 'Só esta empresa está no grupo por enquanto.'
      }
      bodyClassName=""
      actions={
        <span className="flex items-center gap-1">
          {isAdmin && (
            <button className="btn-ghost text-[13px]" onClick={onEdit}>
              Trocar grupo
            </button>
          )}
          <Link to={`/?grupo=${c.group_id}`} className="btn-ghost text-[13px]">
            Ver na carteira <ArrowRight size={14} />
          </Link>
        </span>
      }
    >
      {members.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0">
            <thead>
              <tr className="bg-[#f7f7f5]">
                <th className="th border-t">Empresa</th>
                <th className="th border-t">Saúde</th>
                <th className="th border-t">Sinais</th>
                <th className="th border-t">NPS</th>
                <th className="th border-t">Pós-venda</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className="hover:bg-hover">
                  <th scope="row" className="td text-left font-normal">
                    <Link to={`/ficha/${m.id}`} className="h-item hover:underline">
                      {m.name}
                    </Link>
                    {!m.active && <span className="chip c-neutro ml-2">Inativo</span>}
                  </th>
                  <td className="td whitespace-nowrap">{m.health === 'neutro' ? <span className="text-muted">—</span> : <Status color={m.health}>{HEALTH_LABEL[m.health]}</Status>}</td>
                  <td className={`td font-semibold t-${m.signals_count ? m.signals_color : 'neutro'}`}>{m.signals_count}</td>
                  <td className="td">
                    <Notes items={m.nps_by_company.map((n) => ({ code: n.company_code, value: n.average, color: n.color }))} />
                  </td>
                  <td className="td">
                    <Notes items={m.pos_by_company.map((p) => ({ code: p.company_code, value: p.last_score, color: p.color }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Incluir a ficha num grupo (existente ou novo) ou tirar do grupo. */
export function GrupoModal({ c, onClose, onSaved }: { c: ClientDetail; onClose: () => void; onSaved: () => void }) {
  const groups = useQuery({ queryKey: ['groups'], queryFn: () => api.get<Group[]>('/groups') });
  const [name, setName] = useState(c.group_name ?? '');
  const save = useMutation({
    mutationFn: (value: string | null) => api.put(`/clients/${c.id}/group`, { name: value }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const exists = (groups.data ?? []).some((g) => g.name.toLowerCase() === name.trim().toLowerCase());
  return (
    <Modal
      open
      onClose={onClose}
      title="Grupo da empresa"
      size="sm"
      footer={
        <>
          {c.group_id && (
            <button className="btn-ghost mr-auto" disabled={save.isPending} onClick={() => save.mutate(null)}>
              Tirar do grupo
            </button>
          )}
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!name.trim() || save.isPending || name.trim() === c.group_name} onClick={() => save.mutate(name.trim())}>
            Salvar
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="sub">
          Use o grupo para filiais e empresas do mesmo dono. Cada empresa continua com a sua ficha e as suas notas; o grupo serve para filtrar a carteira e mostrar as outras empresas na ficha.
        </p>
        <label className="flex flex-col">
          <span className="label">Nome do grupo</span>
          <input className="input" list="grupos-existentes" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Omni" autoFocus />
          <datalist id="grupos-existentes">
            {(groups.data ?? []).map((g) => (
              <option key={g.id} value={g.name}>
                {g.clients} {g.clients === 1 ? 'empresa' : 'empresas'}
              </option>
            ))}
          </datalist>
          {name.trim() && name.trim() !== c.group_name && <span className="sub mt-1">{exists ? 'Entra no grupo que já existe.' : 'Cria um grupo novo com esse nome.'}</span>}
        </label>
        <ErrorBox error={save.error} />
      </div>
    </Modal>
  );
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Juntar outra ficha nesta: a mesma empresa cadastrada duas vezes. */
export function JuntarModal({ c, onClose, onSaved }: { c: ClientDetail; onClose: () => void; onSaved: () => void }) {
  const list = useQuery({ queryKey: ['clients'], queryFn: () => api.get<ClientList>('/clients') });
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<ClientSummary | null>(null);
  const merge = useMutation({
    mutationFn: () => api.post(`/clients/${c.id}/merge`, { from_id: pick!.id }),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const found = useMemo(() => {
    const term = plain(q.trim());
    if (term.length < 2) return [];
    return (list.data?.clients ?? [])
      .filter((x) => x.id !== c.id && plain([x.name, x.pam_code ?? '', ...x.aliases.map((a) => a.name)].join(' ')).includes(term))
      .slice(0, 8);
  }, [q, list.data, c.id]);

  return (
    <Modal
      open
      onClose={onClose}
      title="Juntar com outra ficha"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={!pick || merge.isPending} onClick={() => merge.mutate()}>
            {merge.isPending ? 'Juntando…' : 'Juntar nesta ficha'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="sub">
          Para quando a <strong className="font-medium text-body">mesma empresa</strong> tem duas fichas (por exemplo, o nome veio escrito diferente na pesquisa). Para filiais, use o grupo.
        </p>
        <label className="flex flex-col">
          <span className="label">Ficha que vai ser juntada nesta</span>
          <input
            className="input"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPick(null);
            }}
            placeholder="Nome, razão social ou código PAM"
            autoFocus
          />
        </label>
        {!pick && found.length > 0 && (
          <ul className="flex flex-col rounded-md border border-line">
            {found.map((x) => (
              <li key={x.id} className="border-b border-line last:border-b-0">
                <button className="flex w-full flex-col px-3 py-2 text-left hover:bg-hover" onClick={() => setPick(x)}>
                  <span className="font-medium text-ink">{x.name}</span>
                  <span className="sub">
                    {x.pam_code ? `PAM ${x.pam_code} · ` : ''}
                    {x.aliases.length} {x.aliases.length === 1 ? 'nome' : 'nomes'} nas pesquisas
                    {x.group_name ? ` · grupo ${x.group_name}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {pick && (
          <div className="rounded-md bg-paper p-4 text-[14px]">
            <p>
              A ficha <strong className="font-semibold">{pick.name}</strong> deixa de existir. Tudo o que é dela vem para <strong className="font-semibold">{c.name}</strong>: razões sociais,
              notas e pesquisas, empresas, radar, termômetros, particularidades e histórico.
            </p>
            <p className="sub mt-2">Se as duas têm o mesmo campo preenchido, fica o desta ficha, e o valor da outra é anotado no histórico.</p>
          </div>
        )}
        <ErrorBox error={merge.error} />
      </div>
    </Modal>
  );
}

export function GrupoChip({ c }: { c: ClientDetail }) {
  if (!c.group_id) return null;
  return (
    <Link to={`/?grupo=${c.group_id}`} className="chip c-neutro gap-1 hover:bg-line" title="Ver as empresas do grupo na carteira">
      <Users size={13} strokeWidth={2} aria-hidden />
      Grupo {c.group_name}
    </Link>
  );
}
