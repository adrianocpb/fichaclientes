import { LayoutList, LogOut, Menu, Search, Settings, Upload, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { APP_NAME } from '../lib/brand';
import { ROLE_LABEL } from '../lib/format';

/** Marca RC+ e nome do sistema (marca preta sobre fundo claro, conforme o manual). */
export function Brand() {
  return (
    <span className="flex items-center gap-3">
      <img src="/rcplus.svg" alt="RC+" className="h-6 w-auto" />
      <span className="h-5 w-px bg-line-2" aria-hidden />
      <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{APP_NAME}</span>
    </span>
  );
}

const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

function NavItem({ to, icon: Icon, label, end }: { to: string; icon: LucideIcon; label: string; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex h-[38px] items-center gap-3 rounded-md px-3 text-[15px] transition ${
          isActive ? 'bg-action font-medium text-on-action shadow-action' : 'text-body hover:bg-hover'
        }`
      }
    >
      <Icon size={20} strokeWidth={1.75} aria-hidden />
      {label}
    </NavLink>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  return (
    <div className="flex h-full flex-col" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavigate?.()}>
      <NavLink to="/" className="flex h-16 items-center px-6" aria-label={`${APP_NAME}: carteira`}>
        <Brand />
      </NavLink>
      <nav className="flex flex-1 flex-col gap-1 px-4 pt-2" aria-label="Menu principal">
        <p className="eyebrow px-3 pt-2 pb-1 text-muted">Clientes</p>
        <NavItem to="/" end icon={LayoutList} label="Carteira" />
        {user?.role !== 'colaborador' && <NavItem to="/importar" icon={Upload} label="Importar pesquisas" />}
        {user?.role === 'admin' && (
          <>
            <p className="eyebrow px-3 pt-5 pb-1 text-muted">Configuração</p>
            <NavItem to="/admin" icon={Settings} label="Administração" />
          </>
        )}
      </nav>
      <div className="m-4 flex items-center gap-3 rounded-md bg-paper p-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-action text-[13px] font-semibold text-on-action" aria-hidden>
          {initials(user?.name)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="h-item block truncate">{user?.name}</span>
          <span className="sub block">{user && ROLE_LABEL[user.role]}</span>
        </span>
        <button className="rounded-md p-2 text-muted hover:bg-white hover:text-ink" onClick={logout} aria-label="Sair" title="Sair">
          <LogOut size={18} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

/** Busca rápida: leva à carteira já filtrada pelo nome (Ctrl+K foca o campo). */
function QuickSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('busca-rapida')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <form
      role="search"
      className="relative w-full max-w-[420px]"
      onSubmit={(e) => {
        e.preventDefault();
        navigate(q.trim() ? `/?q=${encodeURIComponent(q.trim())}` : '/');
        setQ('');
      }}
    >
      <Search size={18} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
      <input
        id="busca-rapida"
        className="h-[38px] w-full rounded-md border-0 bg-transparent pr-14 pl-10 text-[15px] text-ink placeholder:text-muted focus:bg-paper focus:outline-none"
        placeholder="Buscar cliente, razão social ou código PAM"
        aria-label="Buscar cliente"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-sm border border-line-2 px-1.5 text-[11px] text-muted sm:block">Ctrl K</kbd>
    </form>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="min-h-full lg:pl-[260px]">
      {/* Menu lateral fixo (telas grandes) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[260px] bg-white shadow-card lg:block">
        <Sidebar />
      </aside>

      {/* Menu em gaveta (telas pequenas) */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-[#0e0e0e]/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[280px] bg-white shadow-pop">
            <button className="absolute top-4 right-3 rounded-md p-1.5 text-muted hover:bg-hover" onClick={() => setOpen(false)} aria-label="Fechar menu">
              <X size={20} />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="mx-auto max-w-[1440px] px-4 pb-16 sm:px-6">
        <div className="sticky top-0 z-20 -mx-4 bg-paper/90 px-4 pt-4 pb-2 backdrop-blur sm:-mx-6 sm:px-6">
          <div className="flex h-14 items-center gap-2 rounded-md bg-white px-2 shadow-pop">
            <button className="rounded-md p-2 text-ink hover:bg-hover lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menu">
              <Menu size={20} />
            </button>
            <QuickSearch />
          </div>
        </div>
        <main className="pt-4">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
