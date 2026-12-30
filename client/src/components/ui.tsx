import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Color } from '../lib/api';

/** Cabeçalho de página: trilha (opcional), título h4, subtítulo de uma linha e ações à direita. */
export function PageHeader({
  title,
  subtitle,
  crumbs,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  crumbs?: { label: string; to?: string }[];
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {crumbs && (
          <nav aria-label="Trilha" className="sub mb-1 flex flex-wrap items-center gap-1.5">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1.5">
                {i > 0 && <span aria-hidden>/</span>}
                {c.to ? (
                  <Link to={c.to} className="hover:text-ink hover:underline">
                    {c.label}
                  </Link>
                ) : (
                  <span>{c.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}
        <h1 className="h-page text-balance">{title}</h1>
        {subtitle && <p className="sub mt-0.5 text-[15px] leading-[22px]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Card com cabeçalho (título h5 + subtítulo de uma linha + ações). O título fica sempre dentro do card. */
export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
  bodyClassName = 'px-6 pb-6',
  id,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`card ${className}`} aria-labelledby={id && title ? `${id}-titulo` : undefined}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-6 pt-5 pb-4">
          <div className="min-w-0">
            {title && (
              <h2 id={id ? `${id}-titulo` : undefined} className="h-card">
                {title}
              </h2>
            )}
            {subtitle && <p className="sub">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={title || actions ? bodyClassName : 'p-6'}>{children}</div>
    </section>
  );
}

/** Abas de página (links de âncora/rota); a atual fica com traço preto embaixo. */
export function Tabs({ items, current, onChange }: { items: { key: string; label: ReactNode }[]; current: string; onChange: (key: string) => void }) {
  return (
    <div className="flex gap-1 border-b border-line-2" role="tablist">
      {items.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={current === t.key}
          className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-[15px] font-medium transition ${
            current === t.key ? 'border-action text-ink' : 'border-transparent text-muted hover:text-ink'
          }`}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  useEffect(() => {
    if (!open) return;
    // Trava a rolagem da página por trás enquanto a janela está aberta.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-4xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0e0e0e]/35 p-4 backdrop-blur-[6px] sm:p-10">
      <div className="fixed inset-0" onClick={onClose} />
      <div className={`relative w-full ${width} rounded-lg bg-white shadow-pop`} role="dialog" aria-modal="true">
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
          <div className="h-card min-w-0">{title}</div>
          <button className="-mr-2 rounded-md p-1.5 text-muted hover:bg-hover hover:text-ink" onClick={onClose} aria-label="Fechar">
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>
        <div className="px-6 pt-2 pb-6">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Chip({ color, children, className = '' }: { color: Color; children: ReactNode; className?: string }) {
  return <span className={`chip c-${color} ${className}`}>{children}</span>;
}

/** Status com ponto colorido + palavra (a cor nunca vai sozinha). */
export function Status({ color, children }: { color: Color; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium t-${color === 'neutro' ? 'neutro' : color}`}>
      <span className={`size-2 rounded-full dot-${color}`} aria-hidden />
      {children}
    </span>
  );
}

/** Cores das empresas (identidade visual RC+): o + endossado de cada uma. */
const COMPANY_COLOR: Record<string, string> = { RC: '#6666CC', DPI: '#FF0A14', BKP: '#0F96FF', STX: '#EB5A02' };

export function CompanyTag({ code, name }: { code: string; name?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-line-2 bg-white px-2 py-0.5 text-[13px] leading-5 font-medium text-ink">
      <span className="size-2 rounded-[2px]" style={{ background: COMPANY_COLOR[code] ?? '#5c5c58' }} aria-hidden />
      {name ?? code}
    </span>
  );
}

export function Spinner({ label = 'Carregando…' }: { label?: string }) {
  return <div className="p-10 text-center text-muted">{label}</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="rounded-md c-vermelho px-3 py-2 text-sm">{(error as Error).message}</div>;
}

export function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

/** Barrinha de sinais do radar (um segmento por sinal; marcados na cor do radar). */
export function SignalBar({ count, total, color = 'vermelho' }: { count: number; total: number; color?: Color }) {
  return (
    <span className="inline-flex gap-1" aria-label={`${count} de ${total} sinais`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-2 w-4 rounded-full ${i < count ? `dot-${color}` : 'bg-[#e3e3de]'}`} />
      ))}
    </span>
  );
}
