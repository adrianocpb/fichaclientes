import { LogOut } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { ROLE_LABEL } from '../lib/format';

export function Layout() {
  const { user, logout } = useAuth();
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded px-2 py-1 text-[15px] text-white hover:bg-white/10 ${isActive ? 'underline underline-offset-4' : ''}`;
  return (
    <div className="min-h-full">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 bg-navy px-[max(3vw,16px)] py-3 text-white">
        <NavLink to="/" className="text-base font-bold text-white">
          Ficha do cliente
        </NavLink>
        <nav className="flex flex-wrap gap-2">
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
        <span className="ml-auto flex items-center gap-3 text-sm text-[#c9d6e3]">
          {user?.name} · {user && ROLE_LABEL[user.role]}
          <button className="rounded p-1 text-white hover:bg-white/10" onClick={logout} aria-label="Sair" title="Sair">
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
