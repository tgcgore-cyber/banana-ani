import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  CheckCircle2,
  ClipboardCopy,
  Clock3,
  ExternalLink,
  Film,
  FolderOpen,
  Heart,
  History as HistoryIcon,
  Info,
  LogOut,
  MonitorPlay,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { APP_NAME, APP_SITE, APP_VERSION } from '@shared/defaults';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { formatTime, initials } from '../lib/format';
import { updateServerSourceLabel } from '../lib/updates';
import { ConfirmDialog, InfoPill } from '../components/ui';

function watchTimeLabel(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0 min';
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.round((totalSeconds % 3600) / 60);
  if (hours <= 0) return `${Math.max(1, minutes)} min`;
  return minutes ? `${hours}h ${minutes}min` : `${hours}h`;
}

export default function ProfilePage() {
  const { profile, mode, history, favorites, settings, updateServer, userDataPath, logout, showToast } = useApp();
  const navigate = useNavigate();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const stats = useMemo(() => {
    let inProgress = 0;
    let completed = 0;
    let watchedSeconds = 0;
    for (const h of history) {
      if (h.percentage >= 0.95) completed += 1;
      else if (h.percentage > 0.004) inProgress += 1;
      watchedSeconds += Math.min(h.position, h.duration || h.position);
    }
    return { inProgress, completed, watchedSeconds };
  }, [history]);

  const handleOpenFolder = async () => {
    setBusy('folder');
    try {
      await api().openDataFolder();
      showToast('Pasta de dados aberta no Explorador de Arquivos.', 'info');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível abrir a pasta de dados.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleCopyDiagnostics = async () => {
    setBusy('diag');
    try {
      const text = [
        `${APP_NAME} ${APP_VERSION}`,
        `Modo: ${mode === 'live' ? 'Conta oficial (live)' : 'Desconectado'}`,
        `Plataforma: ${navigator.userAgent}`,
        `Pasta de dados: ${userDataPath}`,
        `Histórico: ${history.length} episódios (${stats.inProgress} em andamento, ${stats.completed} concluídos)`,
        `Favoritos: ${favorites.length}`,
        `Tempo assistido (aprox.): ${watchTimeLabel(stats.watchedSeconds)}`,
        `Atualização automática: ${settings.autoUpdate ? 'ativada' : 'desativada'}`,
        `Servidor de atualizações: ${
          updateServer.url ? `${updateServer.url} (${updateServerSourceLabel(updateServer.source)})` : 'não configurado'
        }`,
      ].join('\n');
      await api().copyText(text);
      showToast('Informações de diagnóstico copiadas (sem senha ou token).', 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível copiar as informações.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleOpenSite = async () => {
    try {
      await api().openExternal(APP_SITE);
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível abrir o site no navegador.'), 'error');
    }
  };

  const handleLogout = async () => {
    setConfirmOpen(false);
    await logout();
    showToast('Você saiu da conta.', 'info');
    navigate('/login', { replace: true });
  };

  const name = profile?.name || 'Visitante';
  const statCards = [
    { label: 'Episódios no histórico', value: history.length, icon: <HistoryIcon size={19} />, to: '/historico' },
    { label: 'Em andamento', value: stats.inProgress, icon: <Clock3 size={19} />, to: '/historico' },
    { label: 'Concluídos', value: stats.completed, icon: <CheckCircle2 size={19} />, to: '/historico' },
    { label: 'Favoritos', value: favorites.length, icon: <Heart size={19} />, to: '/favoritos' },
  ];

  return (
    <div className="page profile-page" data-testid="profile-page">
      <header className="page-header">
        <div>
          <span className="page-eyebrow">
            <UserRound size={15} /> Sua conta
          </span>
          <h1>Perfil</h1>
          <p className="page-subtitle">Resumo da sua atividade e dados salvos neste computador.</p>
        </div>
      </header>

      <section className="profile-hero">
        <div className="profile-identity">
          <div className="profile-avatar">
            {profile?.avatar ? (
              <img src={profile.avatar} alt="" draggable={false} />
            ) : (
              <span>{initials(name)}</span>
            )}
          </div>
          <div className="profile-identity-text">
            <div className="profile-name-row">
              <h2 data-testid="profile-name">{name}</h2>
              <span className="mode-pill is-live">
                <span className="live-dot" />
                Conta conectada
              </span>
            </div>
            {profile?.email && <p className="profile-email">{profile.email}</p>}
            <p className="profile-bio">
              {profile?.bio ||
                'Conectado à API oficial do Tomato Animes. Histórico, favoritos e preferências ficam salvos neste computador.'}
            </p>
          </div>
        </div>
        <div className="profile-hero-actions">
          <button type="button" className="btn btn-glass" onClick={() => void handleOpenFolder()} disabled={busy === 'folder'} data-testid="profile-open-folder">
            <FolderOpen size={17} /> Abrir pasta de dados
          </button>
          <button type="button" className="btn btn-glass" onClick={() => void handleCopyDiagnostics()} disabled={busy === 'diag'} data-testid="profile-copy-diag">
            <ClipboardCopy size={17} /> Copiar diagnóstico
          </button>
          <button type="button" className="btn btn-danger-ghost" onClick={() => setConfirmOpen(true)} data-testid="profile-logout">
            <LogOut size={17} /> Sair da conta
          </button>
        </div>
      </section>

      <section className="stats-grid" aria-label="Estatísticas">
        {statCards.map((s) => (
          <Link key={s.label} to={s.to} className="stat-card">
            <span className="stat-icon">{s.icon}</span>
            <span className="stat-value" data-testid={`stat-${s.label.toLowerCase().replace(/\s+/g, '-')}`}>
              {s.value}
            </span>
            <span className="stat-label">{s.label}</span>
          </Link>
        ))}
        <div className="stat-card stat-card-time">
          <span className="stat-icon">
            <MonitorPlay size={19} />
          </span>
          <span className="stat-value">{watchTimeLabel(stats.watchedSeconds)}</span>
          <span className="stat-label">Tempo assistido (aprox.)</span>
        </div>
      </section>

      <div className="profile-grid">
        <section className="panel-card">
          <div className="panel-card-head">
            <h3>
              <Film size={18} /> Sua biblioteca
            </h3>
          </div>
          <p className="panel-card-text">
            Continue de onde parou ou veja os títulos que você marcou como favoritos. Tudo é atualizado automaticamente conforme você assiste.
          </p>
          <div className="profile-links">
            <Link to="/historico" className="profile-link-card">
              <span className="profile-link-icon">
                <HistoryIcon size={19} />
              </span>
              <span>
                <strong>Histórico e continuar assistindo</strong>
                <small>{history.length > 0 ? `${history.length} episódios registrados` : 'Nenhum episódio assistido ainda'}</small>
              </span>
            </Link>
            <Link to="/favoritos" className="profile-link-card">
              <span className="profile-link-icon">
                <Bookmark size={19} />
              </span>
              <span>
                <strong>Favoritos</strong>
                <small>{favorites.length > 0 ? `${favorites.length} animes salvos` : 'Sua lista está vazia'}</small>
              </span>
            </Link>
          </div>
        </section>

        <section className="panel-card">
          <div className="panel-card-head">
            <h3>
              <ShieldCheck size={18} /> Dados e privacidade
            </h3>
            <InfoPill tone="success">Local</InfoPill>
          </div>
          <p className="panel-card-text">
            Seu histórico, favoritos, progresso, cache e preferências ficam em um banco SQLite dentro da pasta de dados do aplicativo. O token de acesso é guardado criptografado pelo Windows.
          </p>
          <dl className="profile-data-list">
            <div>
              <dt>Pasta de dados</dt>
              <dd title={userDataPath}>{userDataPath || '—'}</dd>
            </div>
            <div>
              <dt>Versão</dt>
              <dd>{APP_VERSION}</dd>
            </div>
            <div>
              <dt>Modo atual</dt>
              <dd>Online (API oficial)</dd>
            </div>
          </dl>
          <div className="profile-privacy-note">
            <Info size={15} />
            <span>
              O {APP_NAME} é um cliente desktop independente e não oficial. Nenhum dado é enviado a servidores nossos; apenas a API oficial do Tomato é consultada.
            </span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleOpenSite()} data-testid="profile-site">
            <ExternalLink size={15} /> Abrir site do Tomato Animes
          </button>
        </section>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Sair da conta?"
        description="Você voltará para a tela de entrada. Histórico, favoritos e progresso permanecem salvos localmente neste computador."
        confirmLabel="Sair"
        danger
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleLogout}
      />
    </div>
  );
}
