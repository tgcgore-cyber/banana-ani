import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpCircle,
  Bell,
  BookOpen,
  Clapperboard,
  Download,
  Heart,
  History,
  House,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  UserRound,
  X,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { initials } from '../lib/format';
import {
  isUpdateInstallFor,
  isUpdateInstallRunning,
  updateInstallPhaseText,
  updateProgressPercent,
} from '../lib/updates';
import { api } from '../api';
import { LogoMark } from './ui';

const DISMISSED_UPDATE_KEY = 'bananaani.dismissedUpdateVersion';
const LEGACY_DISMISSED_UPDATE_KEY = 'tomapc.dismissedUpdateVersion';

/** Lê a dispensa do aviso de atualização, migrando a chave salva pelo TomaPC 1.3.0. */
function loadDismissedUpdateVersion(): string {
  try {
    const current = window.localStorage.getItem(DISMISSED_UPDATE_KEY);
    if (current !== null) return current;
    const legacy = window.localStorage.getItem(LEGACY_DISMISSED_UPDATE_KEY);
    if (legacy === null) return '';
    window.localStorage.setItem(DISMISSED_UPDATE_KEY, legacy);
    window.localStorage.removeItem(LEGACY_DISMISSED_UPDATE_KEY);
    return legacy;
  } catch {
    return '';
  }
}

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  end?: boolean;
  badge?: number;
  testId?: string;
}

function Sidebar() {
  const { settings, toggleSidebar, profile, favorites, updates, downloads, logout, showToast } = useApp();
  const navigate = useNavigate();
  const collapsed = settings.sidebarCollapsed;
  const activeDownloads = downloads.filter((d) => d.status === 'queued' || d.status === 'downloading' || d.status === 'processing').length;
  const mainNav: NavItem[] = [
    { to: '/', label: 'Início', icon: House, end: true },
    { to: '/catalogo', label: 'Catálogo', icon: Clapperboard },
    { to: '/buscar', label: 'Buscar', icon: Search },
    { to: '/mangas', label: 'Mangás', icon: BookOpen },
  ];
  const libNav: NavItem[] = [
    { to: '/favoritos', label: 'Favoritos', icon: Heart, badge: favorites.length },
    { to: '/historico', label: 'Histórico', icon: History },
    { to: '/downloads', label: 'Downloads', icon: Download, badge: activeDownloads || undefined, testId: 'nav-downloads' },
  ];
  const accountNav: NavItem[] = [
    { to: '/perfil', label: 'Perfil', icon: UserRound },
    { to: '/configuracoes', label: 'Configurações', icon: Settings },
  ];

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    return (
      <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`} title={collapsed ? item.label : undefined} data-testid={item.testId}>
        <span className="nav-icon">
          <Icon size={19} strokeWidth={2} />
        </span>
        <span className="nav-label">{item.label}</span>
        {!!item.badge && item.badge > 0 && <span className="nav-badge">{item.badge > 99 ? '99+' : item.badge}</span>}
        {/* badge permanece para leitura rápida da lista de favoritos */}
      </NavLink>
    );
  };

  const handleLogout = async () => {
    await logout();
    try {
      window.localStorage.removeItem('bananaani:lastScreen:v1');
    } catch {
      /* ignore */
    }
    showToast('Você saiu da conta.', 'info');
    navigate('/login', { replace: true });
  };

  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`} aria-label="Navegação principal">
      <div className="sidebar-brand">
        <div className="brand-mark">
          <LogoMark size={34} />
        </div>
        <div className="brand-text">
          <span className="brand-name">Banana</span>{' '}
          <span className="brand-tag">Ani</span>
        </div>
      </div>

      <nav className="sidebar-nav">
        <div className="nav-section">
          {mainNav.map(renderItem)}
        </div>
        <div className="nav-section">
          {libNav.map(renderItem)}
          <NavLink
            to="/atualizacoes"
            className={({ isActive }) => `nav-updates-item ${isActive ? 'is-active' : ''}`}
            title={collapsed ? 'Atualizações' : undefined}
            data-testid="nav-updates"
          >
            <span className="nav-icon">
              <Bell size={19} strokeWidth={2} />
            </span>
            <span className="nav-label">Atualizações</span>
            {!!updates?.unseen && updates.unseen > 0 && (
              <span className="updates-badge">{updates.unseen > 99 ? '99+' : updates.unseen}</span>
            )}
          </NavLink>
        </div>
        <div className="nav-section">
          {accountNav.map(renderItem)}
        </div>
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-profile">
          <NavLink to="/perfil" className="profile-mini" title="Abrir perfil">
            {profile?.avatar ? (
              <img src={profile.avatar} alt="" className="avatar avatar-sm" draggable={false} />
            ) : (
              <span className="avatar avatar-sm avatar-initials">{initials(profile?.name ?? 'Visitante')}</span>
            )}
            <span className="profile-mini-text">
              <strong>{profile?.name ?? 'Conta'}</strong>
              <small>{profile?.email ?? 'Banana Ani'}</small>
            </span>
          </NavLink>
          <button type="button" className="icon-btn" onClick={handleLogout} title="Sair da conta" aria-label="Sair da conta">
            <LogOut size={17} />
          </button>
        </div>

        <button type="button" className="sidebar-collapse" onClick={toggleSidebar} title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'} aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}>
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          <span>{collapsed ? '' : 'Recolher menu'}</span>
        </button>
      </div>
    </aside>
  );
}

function Topbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useApp();
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (location.pathname === '/buscar') {
      const query = new URLSearchParams(location.search).get('q') ?? '';
      setQ(query);
    } else if (location.pathname !== '/buscar') {
      setQ('');
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.body.dataset.recordingShortcut === '1') return;
      // Ctrl+K (ou Cmd+K) abre/foca a busca global de qualquer tela.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }
      if (e.key !== '/' || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = q.trim();
    if (!query) {
      navigate('/buscar');
      inputRef.current?.focus();
      return;
    }
    navigate(`/buscar?q=${encodeURIComponent(query)}`);
  };

  return (
    <header className="topbar">
      <div className="topbar-history">
        <button type="button" className="icon-btn topbar-nav-btn" onClick={() => navigate(-1)} title="Voltar" aria-label="Voltar">
          <ArrowLeft size={17} />
        </button>
        <button type="button" className="icon-btn topbar-nav-btn" onClick={() => navigate(1)} title="Avançar" aria-label="Avançar">
          <ArrowRight size={17} />
        </button>
      </div>

      <form className="topbar-search" onSubmit={submit} role="search">
        <Search size={16} className="topbar-search-icon" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar animes por nome, gênero..."
          aria-label="Buscar animes"
          spellCheck={false}
          autoComplete="off"
          data-testid="topbar-search-input"
        />
        {q ? (
          <button type="button" className="topbar-search-clear" onClick={() => { setQ(''); inputRef.current?.focus(); }} aria-label="Limpar busca">
            <X size={14} />
          </button>
        ) : (
          <kbd className="topbar-kbd">/</kbd>
        )}
      </form>

      <div className="topbar-spacer" />
      <div className="topbar-window-space" aria-hidden="true" />
    </header>
  );
}

export function AppLayout() {
  const { settings, showToast, authNotice, clearAuthNotice, updateCheck, updateInstall, installUpdate } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const contentRef = useRef<HTMLElement>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState<string>(loadDismissedUpdateVersion);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    if (authNotice) {
      showToast(authNotice, 'error');
      clearAuthNotice();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authNotice]);

  const installForVersion = isUpdateInstallFor(updateCheck, updateInstall) ? updateInstall : null;
  const installRunning = isUpdateInstallRunning(installForVersion);
  const installFailed = installForVersion?.phase === 'error';
  const installPercent = updateProgressPercent(installForVersion);
  const installText = installForVersion ? updateInstallPhaseText(installForVersion) : '';
  const showUpdateBanner =
    updateCheck?.status === 'available' &&
    !!updateCheck.latestVersion &&
    (updateCheck.latestVersion !== dismissedUpdate || installRunning);

  const dismissUpdateBanner = () => {
    const dismissed = updateCheck?.latestVersion;
    if (!dismissed) return;
    setDismissedUpdate(dismissed);
    try {
      window.localStorage.setItem(DISMISSED_UPDATE_KEY, dismissed);
      window.localStorage.removeItem(LEGACY_DISMISSED_UPDATE_KEY);
    } catch {
      /* a dispensa continua valendo apenas nesta sessão */
    }
  };

  const openUpdateDownload = async (url: string) => {
    try {
      await api().openExternal(url);
    } catch {
      showToast('Não foi possível abrir o endereço de download.', 'error');
    }
  };

  const handleInstallUpdate = async () => {
    try {
      await installUpdate();
    } catch {
      /* o toast de erro já foi exibido pelo AppContext */
    }
  };

  return (
    <div className={`app-shell ${settings.sidebarCollapsed ? 'sidebar-collapsed' : ''} ${settings.reduceMotion ? 'reduce-motion' : ''}`}>
      <Sidebar />
      <div className="app-main">
        <Topbar />
        {showUpdateBanner && updateCheck && (
          <section
            className={`app-update-banner ${installRunning ? 'is-installing' : ''} ${installFailed ? 'is-error' : ''}`}
            aria-label={installRunning ? 'Atualização do aplicativo em andamento' : 'Atualização do aplicativo disponível'}
            data-testid="app-update-banner"
            data-version={updateCheck.latestVersion}
            data-install-phase={installForVersion?.phase ?? 'idle'}
          >
            <span className="app-update-banner-icon" aria-hidden="true">
              {installRunning ? <RefreshCw size={17} className="spin" /> : <ArrowUpCircle size={17} />}
            </span>
            <p className="app-update-banner-text" role="status" aria-live="polite">
              <strong>
                {installRunning ? 'Atualizando o Banana Ani' : installFailed ? 'Atualização não concluída' : 'Atualização disponível'}
              </strong>
              <span>
                {installRunning || installFailed
                  ? installText
                  : `Banana Ani ${updateCheck.latestVersion} — você está na ${updateCheck.currentVersion}.`}
              </span>
            </p>
            <div className="app-update-banner-actions">
              {installRunning ? (
                <button
                  type="button"
                  className="btn btn-glass btn-sm"
                  onClick={() => navigate('/atualizacoes')}
                  data-testid="update-banner-details"
                >
                  Ver detalhes
                </button>
              ) : (
                <>
                  {installFailed && updateCheck.canAutoUpdate && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleInstallUpdate()}
                      title="Baixa o instalador de novo, confere o SHA-256 e reinicia o Banana Ani para atualizar"
                      data-testid="update-banner-retry"
                    >
                      <RefreshCw size={14} /> Tentar novamente
                    </button>
                  )}
                  {!installFailed && updateCheck.canAutoUpdate && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleInstallUpdate()}
                      title="Baixa o instalador, confere o SHA-256 e reinicia o Banana Ani para atualizar"
                      data-testid="update-banner-install"
                    >
                      <Download size={14} /> Baixar e instalar
                    </button>
                  )}
                  {updateCheck.url && (!updateCheck.canAutoUpdate || installFailed) && (
                    <button
                      type="button"
                      className={`btn btn-sm ${updateCheck.canAutoUpdate ? 'btn-glass' : 'btn-primary'}`}
                      onClick={() => void openUpdateDownload(updateCheck.url as string)}
                      title="Abre a página de download no navegador"
                      data-testid="update-banner-download"
                    >
                      <Download size={14} /> {installFailed ? 'Abrir página' : 'Baixar atualização'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    onClick={() => navigate('/atualizacoes')}
                    data-testid="update-banner-details"
                  >
                    Ver detalhes
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={dismissUpdateBanner}
                    aria-label="Dispensar aviso de atualização"
                    title="Agora não"
                    data-testid="update-banner-dismiss"
                  >
                    <X size={15} />
                  </button>
                </>
              )}
            </div>
            {installRunning && (
              <div
                className={`app-update-progress ${installPercent === null ? 'is-indeterminate' : ''}`}
                role="progressbar"
                aria-label="Progresso do download da atualização"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={installPercent ?? undefined}
                data-testid="update-install-progress"
              >
                <span style={installPercent === null ? undefined : { width: `${installPercent}%` }} />
              </div>
            )}
          </section>
        )}
        <main className="app-content" ref={contentRef} id="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
