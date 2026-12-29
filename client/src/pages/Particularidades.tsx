import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Circle, KeyRound, Lock, Minus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ErrorBox } from '../components/ui';
import { api, type ChecklistAnswer, type ChecklistItem, type Particularidades } from '../lib/api';
import { fmtDate } from '../lib/format';

const isDone = (a: ChecklistAnswer | undefined) => !!a && (a.not_applicable || !!a.value || !!a.note);

export function countParticularidades(p: Particularidades) {
  const items = p.sections.flatMap((s) => s.items);
  return { filled: items.filter((i) => isDone(p.answers[i.key])).length, total: items.length };
}

/** Aba "Particularidades": checklist por seção, salvo campo a campo ao sair do campo. */
export function ParticularidadesTab({ clientId, data }: { clientId: number; data: Particularidades }) {
  const [onlyMissing, setOnlyMissing] = useState(false);
  const total = countParticularidades(data);
  const pct = total.total ? Math.round((total.filled / total.total) * 100) : 0;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="card flex flex-col gap-4 p-5 lg:sticky lg:top-24">
        <div>
          <p className="sub font-medium text-body">Checklist preenchido</p>
          <p className="kpi">{pct}%</p>
          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[#e3e3de]">
            <span className="block h-full rounded-full bg-action" style={{ width: `${pct}%` }} />
          </span>
          <p className="sub mt-1">
            {total.filled} de {total.total} itens
          </p>
        </div>
        <nav className="-mx-2 flex flex-col" aria-label="Seções do checklist">
          {data.sections.map((s) => {
            const done = s.items.filter((i) => isDone(data.answers[i.key])).length;
            return (
              <a key={s.key} href={`#sec-${s.key}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[14px] text-body hover:bg-hover">
                {s.title}
                <span className={`text-[13px] ${done === s.items.length ? 't-verde font-medium' : 'text-muted'}`}>
                  {done}/{s.items.length}
                </span>
              </a>
            );
          })}
        </nav>
        <label className="flex items-center gap-2 border-t border-line pt-4 text-[14px]">
          <input type="checkbox" className="size-[18px] accent-[#0e0e0e]" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
          Mostrar só o que falta
        </label>
      </aside>

      <div className="flex flex-col gap-6">
        {data.sections.map((s) => {
          const items = onlyMissing ? s.items.filter((i) => !isDone(data.answers[i.key])) : s.items;
          const done = s.items.filter((i) => isDone(data.answers[i.key])).length;
          return (
            <section key={s.key} id={`sec-${s.key}`} className="card scroll-mt-24" aria-labelledby={`sec-${s.key}-t`}>
              <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5 pb-4">
                <div className="min-w-0">
                  <h2 id={`sec-${s.key}-t`} className="h-card flex items-center gap-2">
                    {s.key === 'acessos' && <Lock size={18} strokeWidth={1.75} aria-hidden />}
                    {s.title}
                  </h2>
                  {s.description && <p className="sub max-w-[680px]">{s.description}</p>}
                </div>
                <span className={`chip ${done === s.items.length ? 'c-verde' : 'c-neutro'}`}>
                  {done} de {s.items.length}
                </span>
              </div>
              {items.length ? (
                <ul className="border-t border-line">
                  {items.map((i) => (
                    <ChecklistRow key={i.key} clientId={clientId} item={i} answer={data.answers[i.key]} />
                  ))}
                </ul>
              ) : (
                <p className="border-t border-line px-6 py-4 text-muted">Tudo preenchido nesta seção.</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function ChecklistRow({ clientId, item, answer }: { clientId: number; item: ChecklistItem; answer?: ChecklistAnswer }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(answer?.value ?? '');
  const [note, setNote] = useState(answer?.note ?? '');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => {
    setValue(answer?.value ?? '');
    setNote(answer?.note ?? '');
  }, [answer?.value, answer?.note]);
  useEffect(() => {
    if (!savedAt) return;
    const t = setTimeout(() => setSavedAt(null), 3000);
    return () => clearTimeout(t);
  }, [savedAt]);

  const save = useMutation({
    mutationFn: (body: { value: string; note: string; not_applicable: boolean }) => api.put(`/clients/${clientId}/particularidades/${item.key}`, body),
    onSuccess: () => {
      setSavedAt(Date.now());
      qc.invalidateQueries({ queryKey: ['particularidades', clientId] });
      qc.invalidateQueries({ queryKey: ['client', clientId] });
    },
  });
  const na = !!answer?.not_applicable;
  const done = isDone(answer);
  const commit = (next: { value?: string; note?: string; not_applicable?: boolean } = {}) => {
    const body = { value: next.value ?? value, note: next.note ?? note, not_applicable: next.not_applicable ?? false };
    const same = body.value.trim() === (answer?.value ?? '') && body.note.trim() === (answer?.note ?? '') && body.not_applicable === na;
    if (!same) save.mutate(body);
  };

  const id = `p-${item.key}`;
  return (
    <li className="group grid gap-x-6 gap-y-2 border-b border-line px-6 py-4 last:border-b-0 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
      <div className="flex gap-3">
        <span
          className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ${done ? (na ? 'bg-[#dcdcda] text-muted' : 'bg-[#28c76f] text-white') : 'text-[#b5b5b0]'}`}
          aria-label={done ? (na ? 'Não se aplica' : 'Preenchido') : 'Pendente'}
        >
          {done ? na ? <Minus size={12} strokeWidth={3} /> : <Check size={12} strokeWidth={3} /> : <Circle size={18} strokeWidth={1.5} />}
        </span>
        <div className="min-w-0">
          <label htmlFor={id} className="h-item block">
            {item.label}
          </label>
          {item.hint && <p className="sub">{item.hint}</p>}
        </div>
      </div>

      <div className="flex flex-col gap-2 pl-8 md:pl-0">
        {na ? (
          <p className="flex h-[38px] items-center text-muted">Não se aplica a este cliente.</p>
        ) : item.kind === 'opcao' ? (
          <>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby={id}>
              {item.options!.map((o) => (
                <button
                  key={o}
                  id={o === item.options![0] ? id : undefined}
                  role="radio"
                  aria-checked={value === o}
                  className={`h-[34px] rounded-md border px-3 text-[14px] transition ${
                    value === o ? 'border-action bg-action font-medium text-on-action' : 'border-line-2 bg-white text-body hover:bg-hover'
                  }`}
                  onClick={() => {
                    const v = value === o ? '' : o;
                    setValue(v);
                    commit({ value: v });
                  }}
                >
                  {o}
                </button>
              ))}
            </div>
            <input className="input h-[34px] text-[14px]" placeholder="Observação (opcional)" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => commit()} />
          </>
        ) : item.kind === 'acesso' ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <input id={id} className="input h-[34px] text-[14px]" placeholder="Login ou forma de acesso" value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => commit()} autoComplete="off" />
            <span className="relative">
              <KeyRound size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
              <input
                className="input h-[34px] pl-9 text-[14px]"
                placeholder="Onde está a senha (ex.: cofre › pasta)"
                aria-label={`${item.label}: onde está a senha`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onBlur={() => commit()}
                autoComplete="off"
              />
            </span>
          </div>
        ) : item.kind === 'longo' ? (
          <textarea id={id} className="input min-h-[76px] text-[14px]" rows={3} value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => commit()} />
        ) : (
          <input id={id} className="input h-[34px] text-[14px]" value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => commit()} />
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
          <label className={`flex items-center gap-1.5 transition ${na ? '' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'}`}>
            <input
              type="checkbox"
              className="size-4 accent-[#0e0e0e]"
              checked={na}
              onChange={(e) => {
                if (!e.target.checked) commit({ value: '', note: '', not_applicable: false });
                else save.mutate({ value: '', note: '', not_applicable: true });
              }}
            />
            Não se aplica
          </label>
          {save.isPending ? (
            <span>Salvando…</span>
          ) : savedAt ? (
            <span className="t-verde">Salvo</span>
          ) : (
            answer && (
              <span>
                {answer.updated_by_name ?? '—'} · {fmtDate(answer.updated_at)}
              </span>
            )
          )}
        </div>
        <ErrorBox error={save.error} />
      </div>
    </li>
  );
}
