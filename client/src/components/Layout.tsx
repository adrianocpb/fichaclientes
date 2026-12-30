import { ChevronLeft, ChevronRight, LayoutList, LogOut, Menu, Search, Settings, Upload, X, type LucideIcon } from 'lucide-react';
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

function NavItem({ to, icon: Icon, label, end, mini }: { to: string; icon: LucideIcon; label: string; end?: boolean; mini?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      title={mini ? label : undefined}
      aria-label={mini ? label : undefined}
      className={({ isActive }) =>
        `flex h-[38px] items-center gap-3 rounded-md text-[15px] transition ${mini ? 'justify-center' : 'px-3'} ${
          isActive ? 'bg-action font-medium text-on-action shadow-action' : 'text-body hover:bg-hover'
        }`
      }
    >
      <Icon size={20} strokeWidth={1.75} aria-hidden />
      {!mini && label}
    </NavLink>
  );
}

function Sidebar({ onNavigate, mini = false }: { onNavigate?: () => void; mini?: boolean }) {
  const { user, logout } = useAuth();
  const group = (label: string, first = false) =>
    mini ? <hr className={`mx-2 border-line ${first ? 'my-2 border-transparent' : 'my-3'}`} /> : <p className={`eyebrow px-3 pb-1 text-muted ${first ? 'pt-2' : 'pt-5'}`}>{label}</p>;
  return (
    <div className="flex h-full flex-col" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavigate?.()}>
      <div className={`flex h-16 items-center ${mini ? 'justify-center' : 'px-6'}`}>
        <NavLink to="/" aria-label={`${APP_NAME}: carteira`} title={mini ? APP_NAME : undefined}>
          {mini ? <img src="/rcplus.svg" alt="RC+" className="h-5 w-auto" /> : <Brand />}
        </NavLink>
      </div>
      <nav className={`flex flex-1 flex-col gap-1 pt-2 ${mini ? 'px-3' : 'px-4'}`} aria-label="Menu principal">
        {group('Clientes', true)}
        <NavItem mini={mini} to="/" end icon={LayoutList} label="Carteira" />
        {user?.role !== 'colaborador' && <NavItem mini={mini} to="/importar" icon={Upload} label="Importar pesquisas" />}
        {user?.role === 'admin' && (
          <>
            {group('Configuração')}
            <NavItem mini={mini} to="/admin" icon={Settings} label="Administração" />
          </>
        )}
      </nav>
      {mini ? (
        <div className="mb-4 flex flex-col items-center gap-2">
          <span
            className="flex size-9 items-center justify-center rounded-full bg-action text-[13px] font-semibold text-on-action"
            title={`${user?.name ?? ''} · ${user ? ROLE_LABEL[user.role] : ''}`}
          >
            {initials(user?.name)}
          </span>
          <button className="rounded-md p-2 text-muted hover:bg-hover hover:text-ink" onClick={logout} aria-label="Sair" title="Sair">
            <LogOut size={18} strokeWidth={1.75} />
          </button>
        </div>
      ) : (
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
      )}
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
  // Menu recolhido (só ícones): a escolha fica salva neste navegador.
  const [mini, setMini] = useState(() => localStorage.getItem('fc:menu') === 'mini');
  const toggle = () => {
    setMini(!mini);
    localStorage.setItem('fc:menu', mini ? 'full' : 'mini');
  };
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className={`min-h-full transition-[padding] ${mini ? 'lg:pl-[76px]' : 'lg:pl-[260px]'}`}>
      {/* Menu lateral fixo (telas grandes) */}
      <aside className={`fixed inset-y-0 left-0 z-30 hidden bg-white shadow-card transition-[width] lg:block ${mini ? 'w-[76px]' : 'w-[260px]'}`}>
        <Sidebar mini={mini} />
        {/* Bolinha na borda do menu: recolhe e expande. Acompanha a borda, sempre na altura do logo. */}
        <button
          className="absolute top-5 -right-3 flex size-6 items-center justify-center rounded-full border border-line-2 bg-white text-muted shadow-card transition hover:border-action hover:bg-action hover:text-on-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          onClick={toggle}
          aria-label={mini ? 'Expandir menu' : 'Recolher menu'}
          title={mini ? 'Expandir menu' : 'Recolher menu'}
          aria-expanded={!mini}
        >
          {mini ? <ChevronRight size={14} strokeWidth={2.25} /> : <ChevronLeft size={14} strokeWidth={2.25} />}
        </button>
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
