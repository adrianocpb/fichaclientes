import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import type { Color } from '../lib/api';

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
  size?: 'sm' | 'md' | 'lg';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#17202a]/55 p-4 sm:p-10">
      <div className="fixed inset-0" onClick={onClose} />
      <div className={`relative w-full ${width} rounded-xl bg-white shadow-xl`} role="dialog" aria-modal="true">
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0 text-xl font-semibold">{title}</div>
          <button className="btn-ghost -mr-2 p-1" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Chip({ color, children, className = '' }: { color: Color; children: ReactNode; className?: string }) {
  return <span className={`chip c-${color} ${className}`}>{children}</span>;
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

/** Barrinha de sinais do radar (um quadrado por sinal, vermelho quando marcado). */
export function SignalBar({ count, total }: { count: number; total: number }) {
  return (
    <span className="inline-flex gap-1" aria-label={`${count} de ${total} sinais`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`size-4 rounded-[4px] ${i < count ? 'bg-[#d92d20]' : 'bg-[#e6eaee]'}`} />
      ))}
    </span>
  );
}
