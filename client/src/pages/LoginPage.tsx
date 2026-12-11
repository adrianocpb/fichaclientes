import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Brand } from '../components/Layout';
import { useAuth } from '../lib/auth';

/** Login. Fica no endereço pedido: depois de entrar, abre a ficha que veio pelo link do PAM. */
export function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fromPam = location.pathname.startsWith('/cliente/');

  return (
    <div className="flex min-h-full flex-col">
      <div className="border-b border-line bg-white px-[max(3vw,16px)] py-3">
        <Brand />
      </div>
      <div className="flex flex-1 items-start justify-center px-4 py-12 sm:items-center">
        <form
          className="card flex w-full max-w-[420px] flex-col gap-4 p-8"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await login(email, password, remember);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <h1 className="text-[32px] leading-tight font-bold">Entrar</h1>
          {fromPam && <p className="text-[15px] text-muted">Depois de entrar, a ficha do cliente aberta no PAM aparece direto.</p>}
          <label className="flex flex-col gap-1.5">
            <span className="label mb-0">E-mail da empresa</span>
            <input className="input h-11" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label mb-0">Senha</span>
            <input className="input h-11" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <label className="flex items-center gap-2 text-[15px]">
            <input type="checkbox" className="size-5" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Manter conectado por 24 h neste computador
          </label>
          {error && <div className="rounded-md c-vermelho px-3 py-2 text-sm">{error}</div>}
          <button className="btn-primary h-12 text-base" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
          <p className="text-sm text-muted">Esqueceu a senha ou não tem acesso? Fale com o administrador.</p>
        </form>
      </div>
    </div>
  );
}
