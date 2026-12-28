import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Bookmark,
  CalendarDays,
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
  const {
    profile,
    mode,
    history,
    favorites,
    mangaHistory,
    mangaProgress,
    settings,
    updateServer,
    userDataPath,
    logout,
    showToast,
  } = useApp();
  const navigate = useNavigate();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const stats = useMemo(() => {
    let inProgress = 0;
    let completed = 0;
    let watchedSeconds = 0;
    let weekSeconds = 0;
    let monthSeconds = 0;

    // Semana atual começando na segunda-feira; mês atual desde o dia 1.
    const now = new Date();
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    startOfWeek.setDate(startOfWeek.getDate() - ((startOfWeek.getDay() + 6) % 7));
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const weekStart = startOfWeek.getTime();
    const monthStart = startOfMonth.getTime();

    const perAnime = new Map<string, { animeId: string; title: string; seconds: number }>();
    for (const h of history) {
      const seconds = Math.max(0, Math.min(h.position, h.duration > 0 ? h.duration : h.position));
      if (h.percentage >= 0.95) completed += 1;
      else if (h.percentage > 0.004) inProgress += 1;
      watchedSeconds += seconds;
      if (h.updatedAt >= weekStart) weekSeconds += seconds;
      if (h.updatedAt >= monthStart) monthSeconds += seconds;
      const entry = perAnime.get(h.animeId) ?? { animeId: h.animeId, title: h.animeTitle, seconds: 0 };
      entry.seconds += seconds;
      if (h.animeTitle) entry.title = h.animeTitle;
      perAnime.set(h.animeId, entry);
    }
    const topAnimes = [...perAnime.values()]
      .filter((a) => a.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 5);

    const mangaCompletedChapters = mangaHistory.filter((h) => h.completed).length;
    const mangaList = [...mangaProgress].sort((a, b) => b.updatedAt - a.updatedAt);
    const mangaInProgress = mangaList.filter((p) => !p.completed).length;

    return {
      inProgress,
      completed,
      watchedSeconds,
      weekSeconds,
      monthSeconds,
      topAnimes,
      mangaCompletedChapters,
      mangaInProgress,
      mangaList,
    };
  }, [history, mangaHistory, mangaProgress]);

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
        <div className="stat-card stat-card-time">
          <span className="stat-icon">
            <Clock3 size={19} />
          </span>
          <span className="stat-value" data-testid="stat-week-value">{watchTimeLabel(stats.weekSeconds)}</span>
          <span className="stat-label">Tempo nesta semana</span>
        </div>
        <div className="stat-card stat-card-time">
          <span className="stat-icon">
            <CalendarDays size={19} />
          </span>
          <span className="stat-value" data-testid="stat-month-value">{watchTimeLabel(stats.monthSeconds)}</span>
          <span className="stat-label">Tempo neste mês</span>
        </div>
      </section>

      <section className="profile-insights" data-testid="profile-insights" aria-label="Estatísticas detalhadas">
        <div className="panel-card stat-panel">
          <div className="panel-card-head">
            <h3>
              <MonitorPlay size={18} /> Tempo assistido
            </h3>
          </div>
          <div className="period-stats" data-testid="stats-periods">
            <div className="period-stat">
              <span>Esta semana</span>
              <strong data-testid="stats-week">{watchTimeLabel(stats.weekSeconds)}</strong>
              <small>desde segunda-feira</small>
            </div>
            <div className="period-stat">
              <span>Este mês</span>
              <strong data-testid="stats-month">{watchTimeLabel(stats.monthSeconds)}</strong>
              <small>desde o dia 1</small>
            </div>
            <div className="period-stat">
              <span>Episódios concluídos</span>
              <strong data-testid="stats-episodes-completed">{stats.completed}</strong>
              <small>{stats.inProgress} em andamento</small>
            </div>
          </div>

          <h4 className="stats-subheading">Animes mais assistidos</h4>
          {stats.topAnimes.length > 0 ? (
            <div className="top-animes" data-testid="stats-top-animes">
              {stats.topAnimes.map((a, i) => {
                const max = stats.topAnimes[0]?.seconds || 1;
                const pct = Math.max(4, Math.round((a.seconds / max) * 100));
                return (
                  <Link
                    key={a.animeId}
                    to={`/anime/${encodeURIComponent(a.animeId)}`}
                    className="top-anime-row"
                    data-testid={`stats-top-anime-${i}`}
                  >
                    <span className="top-anime-rank">{i + 1}</span>
                    <span className="top-anime-title" title={a.title}>
                      {a.title}
                    </span>
                    <span className="top-anime-bar" aria-hidden="true">
                      <span style={{ width: `${pct}%` }} />
                    </span>
                    <span className="top-anime-time">{watchTimeLabel(a.seconds)}</span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="panel-hint" data-testid="stats-top-animes-empty">
              Assista episódios para ver seus animes mais assistidos.
            </p>
          )}
        </div>

        <div className="panel-card stat-panel">
          <div className="panel-card-head">
            <h3>
              <BookOpen size={18} /> Progresso de mangás
            </h3>
            <InfoPill>{stats.mangaList.length} {stats.mangaList.length === 1 ? 'mangá' : 'mangás'}</InfoPill>
          </div>
          <div className="period-stats manga-stats" data-testid="stats-manga">
            <div className="period-stat">
              <span>Capítulos concluídos</span>
              <strong data-testid="stats-manga-completed">{stats.mangaCompletedChapters}</strong>
              <small>no histórico de mangás</small>
            </div>
            <div className="period-stat">
              <span>Em leitura</span>
              <strong data-testid="stats-manga-reading">{stats.mangaInProgress}</strong>
              <small>mangás em andamento</small>
            </div>
          </div>
          {stats.mangaList.length > 0 ? (
            <div className="manga-progress-list" data-testid="stats-manga-list">
              {stats.mangaList.slice(0, 6).map((p) => {
                const fraction = p.completed ? 1 : Math.max(0, Math.min(1, p.pageProgress));
                const pct = Math.round(fraction * 100);
                return (
                  <Link
                    key={p.mangaId}
                    to={`/manga/${encodeURIComponent(p.mangaId)}`}
                    className="manga-progress-row"
                    data-testid={`stats-manga-${p.mangaId}`}
                  >
                    <span className="manga-progress-cover">
                      {p.mangaCover ? <img src={p.mangaCover} alt="" loading="lazy" /> : <BookOpen size={16} />}
                    </span>
                    <span className="manga-progress-info">
                      <strong title={p.mangaTitle}>{p.mangaTitle}</strong>
                      <small>
                        {p.chapterTitle}
                        {p.chapterNumber ? ` · Cap. ${p.chapterNumber}` : ''}
                      </small>
                      <span className="manga-progress-bar" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                    <span className="manga-progress-value">{p.completed ? 'Concluído' : `${pct}%`}</span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="panel-hint" data-testid="stats-manga-empty">
              Nenhuma leitura de mangá registrada ainda.
            </p>
          )}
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
