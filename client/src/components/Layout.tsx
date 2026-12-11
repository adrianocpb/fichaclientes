import { LogOut } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { APP_NAME } from '../lib/brand';
import { ROLE_LABEL } from '../lib/format';

/** Marca RC+ e nome do sistema (barra branca: marca preta, conforme o manual da marca). */
export function Brand() {
  return (
    <span className="flex items-center gap-3">
      <img src="/rcplus.svg" alt="RC+" className="h-7 w-auto" />
      <span className="h-6 w-px bg-line-2" aria-hidden />
      <span className="text-base font-bold text-ink">{APP_NAME}</span>
    </span>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const link = ({ isActive }: { isActive: boolean }) =>
    `relative rounded px-2.5 py-1.5 text-[15px] font-medium hover:bg-paper ${
      isActive ? 'text-action after:absolute after:inset-x-2.5 after:-bottom-[13px] after:h-[3px] after:rounded-full after:bg-action' : 'text-muted hover:text-ink'
    }`;
  return (
    <div className="min-h-full">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-white px-[max(3vw,16px)] py-3">
        <NavLink to="/" aria-label={`${APP_NAME}: carteira`}>
          <Brand />
        </NavLink>
        <nav className="flex flex-wrap gap-1">
          <NavLink to="/" end className={link}>
            Carteira
          </NavLink>
          {user?.role !== 'colaborador' && (
            <NavLink to="/importar" className={link}>
              Importar
            </NavLink>
          )}
          {user?.role === 'admin' && (
            <NavLink to="/admin" className={link}>
              Admin
            </NavLink>
          )}
        </nav>
        <span className="ml-auto flex items-center gap-2 text-sm text-muted">
          <span>
            <span className="font-medium text-ink">{user?.name}</span> · {user && ROLE_LABEL[user.role]}
          </span>
          <button className="rounded p-1.5 text-muted hover:bg-paper hover:text-ink" onClick={logout} aria-label="Sair" title="Sair">
            <LogOut size={18} />
          </button>
        </span>
      </header>
      <main className="mx-auto max-w-[1240px] px-[max(3vw,16px)] pt-5 pb-12">
        <Outlet />
      </main>
    </div>
  );
}
