import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ErrorBox, Spinner } from './components/ui';
import './index.css';
import { api } from './lib/api';
import { AuthProvider, useAuth } from './lib/auth';
import { AdminPage } from './pages/AdminPage';
import { CarteiraPage } from './pages/CarteiraPage';
import { FichaPage } from './pages/FichaPage';
import { ImportPage } from './pages/ImportPage';
import { LoginPage } from './pages/LoginPage';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true } },
});

/** Link do PAM: /cliente/<código PAM> abre a ficha correspondente. */
function PamLink() {
  const { code } = useParams();
  const q = useQuery({ queryKey: ['by-code', code], queryFn: () => api.get<{ id: number }>(`/clients/by-code/${encodeURIComponent(code!)}`) });
  if (q.isLoading) return <Spinner />;
  if (q.error)
    return (
      <div className="flex flex-col gap-3">
        <ErrorBox error={q.error} />
        <p className="text-muted">Confira o código no PAM ou peça ao administrador para cadastrá-lo na ficha do cliente.</p>
      </div>
    );
  return <Navigate to={`/ficha/${q.data!.id}`} replace />;
}

function App() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <LoginPage />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<CarteiraPage />} />
        <Route path="cliente/:code" element={<PamLink />} />
        <Route path="ficha/:id" element={<FichaPage />} />
        {user.role !== 'colaborador' && <Route path="importar" element={<ImportPage />} />}
        {user.role === 'admin' && <Route path="admin" element={<AdminPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
