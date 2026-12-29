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
    <div className="flex min-h-full flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex justify-center">
          <Brand />
        </div>
        <form
          className="card flex flex-col gap-5 p-8"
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
          <div>
            <h1 className="h-page">Boas-vindas</h1>
            <p className="sub mt-1 text-[15px] leading-[22px]">
              {fromPam ? 'Entre para abrir a ficha do cliente que você clicou no PAM.' : 'Entre com o seu e-mail da empresa.'}
            </p>
          </div>
          <label className="block">
            <span className="label">E-mail</span>
            <input className="input" type="email" autoComplete="username" placeholder="nome@rcmais.com" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </label>
          <label className="block">
            <span className="label">Senha</span>
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <label className="flex items-center gap-2 text-[15px]">
            <input type="checkbox" className="size-[18px] accent-[#0e0e0e]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Manter conectado por 24 h
          </label>
          {error && <div className="rounded-md c-vermelho px-3 py-2 text-[13px]">{error}</div>}
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <p className="sub mt-4 text-center">Esqueceu a senha ou não tem acesso? Fale com o administrador.</p>
      </div>
    </div>
  );
}
