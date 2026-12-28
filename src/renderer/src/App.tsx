import React, { Component, Suspense, lazy, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { AppProvider, useApp } from './state/AppContext';
import { AppLayout } from './components/Layout';
import { LogoMark, Spinner, Toasts } from './components/ui';
import { api } from './api';
import { isMiniPlayerWindow } from './lib/mini';

const LAST_SCREEN_KEY = 'bananaani:lastScreen:v1';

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
const DownloadsPage = lazy(() => import('./pages/DownloadsPage'));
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

function AppNavigation() {
  const navigate = useNavigate();
  const location = useLocation();
  const { ready, mode, settings } = useApp();
  const restoredRef = useRef(false);
  const restorePendingRef = useRef<string | null>(null);
  const mini = isMiniPlayerWindow();

  // Botões voltar/avançar do mouse e cliques em notificações nativas.
  useEffect(() => {
    let offNav: (() => void) | null = null;
    let offOpen: (() => void) | null = null;
    try {
      offNav = api().onNavigate((command) => {
        if (command?.action === 'back') navigate(-1);
        else if (command?.action === 'forward') navigate(1);
      });
      offOpen = api().onOpenRoute((route) => {
        if (typeof route === 'string' && route.startsWith('/') && !route.startsWith('//')) navigate(route);
      });
    } catch {
      /* ponte indisponível */
    }
    return () => {
      offNav?.();
      offOpen?.();
    };
  }, [navigate]);

  // Restaura a última tela visitada antes de o efeito de gravação rodar.
  useEffect(() => {
    if (mini || !ready || mode === 'none' || restoredRef.current) return;
    restoredRef.current = true;
    if (!settings.rememberLastScreen) return;
    if (location.pathname !== '/') return;
    let saved = '';
    try {
      saved = window.localStorage.getItem(LAST_SCREEN_KEY) || '';
    } catch {
      saved = '';
    }
    if (!saved || !saved.startsWith('/') || saved.startsWith('//')) return;
    if (saved.startsWith('/login') || saved.startsWith('/assistir/')) return;
    if (saved === location.pathname + location.search) return;
    restorePendingRef.current = saved;
    navigate(saved, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, mode, mini, settings.rememberLastScreen]);

  // Lembra a última tela visitada (exceto login/player) para reabrir nela.
  useEffect(() => {
    if (mini || !ready) return;
    if (mode === 'none') {
      restorePendingRef.current = null;
      try {
        window.localStorage.removeItem(LAST_SCREEN_KEY);
      } catch {
        /* ignore */
      }
      return;
    }
    const current = location.pathname + location.search;
    // Enquanto a rota restaurada não é aplicada, não sobrescreve a tela salva com "/".
    if (restorePendingRef.current) {
      if (current === restorePendingRef.current) restorePendingRef.current = null;
      return;
    }
    if (location.pathname === '/login' || location.pathname.startsWith('/assistir/')) return;
    try {
      window.localStorage.setItem(LAST_SCREEN_KEY, current);
    } catch {
      /* ignore */
    }
  }, [mini, ready, mode, location.pathname, location.search]);

  return null;
}

function AppRoutes() {
  const { ready, fatalError } = useApp();
  if (fatalError) return <FatalScreen message={fatalError} />;

  return (
    <>
    <AppNavigation />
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
        <Route path="/downloads" element={withSuspense(<DownloadsPage />)} />
        <Route path="/perfil" element={withSuspense(<ProfilePage />)} />
        <Route path="/configuracoes" element={withSuspense(<SettingsPage />)} />
      </Route>
      <Route path="*" element={ready ? <Navigate to="/" replace /> : <BootSplash />} />
    </Routes>
    </>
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
  const mini = isMiniPlayerWindow();
  useEffect(() => {
    if (mini) document.documentElement.dataset.miniPlayer = 'true';
  }, [mini]);
  return (
    <>
      {ready ? <AppRoutes /> : <BootSplash />}
      {!mini && <Toasts />}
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
