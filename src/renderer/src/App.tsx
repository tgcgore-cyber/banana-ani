import React, { Component, Suspense, lazy, type ErrorInfo, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { AppProvider, useApp } from './state/AppContext';
import { AppLayout } from './components/Layout';
import { LogoMark, Spinner, Toasts } from './components/ui';

// Páginas carregadas sob demanda (code splitting por rota): reduz o bundle
// inicial e isola dependências pesadas, como o hls.js no player.
const LoginPage = lazy(() => import('./pages/LoginPage'));
const HomePage = lazy(() => import('./pages/HomePage'));
const CatalogPage = lazy(() => import('./pages/CatalogPage'));
const SearchPage = lazy(() => import('./pages/SearchPage'));
const MangaPage = lazy(() => import('./pages/MangaPage'));
const MangaDetailPage = lazy(() => import('./pages/MangaDetailPage'));
const MangaReaderPage = lazy(() => import('./pages/MangaReaderPage'));
const AnimePage = lazy(() => import('./pages/AnimePage'));
const FavoritesPage = lazy(() => import('./pages/FavoritesPage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const UpdatesPage = lazy(() => import('./pages/UpdatesPage'));
const PlayerPage = lazy(() => import('./pages/PlayerPage'));

function RouteLoader({ full = false }: { full?: boolean }) {
  return (
    <div className={`route-loading${full ? ' is-full' : ''}`} role="status" aria-live="polite">
      <Spinner size={18} label="Carregando..." />
    </div>
  );
}

function withSuspense(node: ReactNode, full = false) {
  return <Suspense fallback={<RouteLoader full={full} />}>{node}</Suspense>;
}

function BootSplash({ label = 'Preparando seu catálogo...' }: { label?: string }) {
  return (
    <div className="boot-splash" role="status" aria-live="polite">
      <div className="boot-logo">
        <LogoMark size={64} />
      </div>
      <div className="boot-title">
        Banana <span>Ani</span>
      </div>
      <Spinner size={20} label={label} />
    </div>
  );
}

function FatalScreen({ message }: { message: string }) {
  return (
    <div className="boot-splash boot-error" role="alert">
      <div className="boot-logo boot-logo-error">
        <AlertTriangle size={36} />
      </div>
      <h1>Não foi possível iniciar o Banana Ani</h1>
      <p>{message}</p>
      <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
        <RotateCcw size={17} /> Tentar novamente
      </button>
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { ready, mode } = useApp();
  const location = useLocation();
  if (!ready) return <BootSplash />;
  if (mode === 'none') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { ready, mode } = useApp();
  if (!ready) return <BootSplash />;
  if (mode !== 'none') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  const { ready, fatalError } = useApp();
  if (fatalError) return <FatalScreen message={fatalError} />;

  return (
    <Routes>
      <Route
        path="/login"
        element={
          <GuestOnly>
            {withSuspense(<LoginPage />, true)}
          </GuestOnly>
        }
      />
      <Route
        path="/assistir/:episodeId"
        element={
          <RequireAuth>
            {withSuspense(<PlayerPage />, true)}
          </RequireAuth>
        }
      />
      <Route
        path="/manga/:mangaId/capitulo/:chapterId"
        element={
          <RequireAuth>
            {withSuspense(<MangaReaderPage />, true)}
          </RequireAuth>
        }
      />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route path="/" element={withSuspense(<HomePage />)} />
        <Route path="/catalogo" element={withSuspense(<CatalogPage />)} />
        <Route path="/buscar" element={withSuspense(<SearchPage />)} />
        <Route path="/mangas" element={withSuspense(<MangaPage />)} />
        <Route path="/manga/:mangaId" element={withSuspense(<MangaDetailPage />)} />
        <Route path="/anime/:animeId" element={withSuspense(<AnimePage />)} />
        <Route path="/favoritos" element={withSuspense(<FavoritesPage />)} />
        <Route path="/historico" element={withSuspense(<HistoryPage />)} />
        <Route path="/atualizacoes" element={withSuspense(<UpdatesPage />)} />
        <Route path="/perfil" element={withSuspense(<ProfilePage />)} />
        <Route path="/configuracoes" element={withSuspense(<SettingsPage />)} />
      </Route>
      <Route path="*" element={ready ? <Navigate to="/" replace /> : <BootSplash />} />
    </Routes>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[renderer] erro não tratado:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="boot-splash boot-error" role="alert">
          <div className="boot-logo boot-logo-error">
            <AlertTriangle size={36} />
          </div>
          <h1>Algo saiu do esperado</h1>
          <p>{this.state.error.message || 'Ocorreu um erro inesperado na interface.'}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              this.setState({ error: null });
              window.location.hash = '#/';
              window.location.reload();
            }}
          >
            <RotateCcw size={17} /> Voltar ao início
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppShell() {
  const { ready } = useApp();
  return (
    <>
      {ready ? <AppRoutes /> : <BootSplash />}
      <Toasts />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <AppProvider>
          <AppShell />
        </AppProvider>
      </HashRouter>
    </ErrorBoundary>
  );
}
