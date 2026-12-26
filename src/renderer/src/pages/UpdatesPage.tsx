import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpCircle,
  Bell,
  BookOpen,
  CheckCheck,
  Download,
  ExternalLink,
  Eye,
  RefreshCw,
  Server,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { formatDate } from '../lib/format';
import {
  formatBytes,
  isUpdateInstallFor,
  isUpdateInstallRunning,
  updateAvailableHint,
  updateInstallPhaseText,
  updateProgressPercent,
  updateServerSourceLabel,
  updateStatusText,
} from '../lib/updates';
import { api } from '../api';
import { EmptyState, LazyImage, Spinner } from '../components/ui';
import { UpdateNotes } from '../components/UpdateNotes';

export default function UpdatesPage() {
  const {
    updates,
    refreshUpdates,
    markUpdatesSeen,
    showToast,
    mode,
    settings,
    updateCheck,
    updateBusy,
    updateServer,
    updateInstall,
    checkForUpdates,
    installUpdate,
    version,
  } = useApp();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      try {
        const feed = await refreshUpdates({ refresh });
        if (refresh) {
          if (!feed) showToast('Não foi possível verificar os capítulos novos agora.', 'error');
          else if (feed.followedCount === 0) showToast('Favorite ou leia um mangá para acompanhar atualizações.', 'info');
          else if (feed.items.length === 0) showToast('Nenhum capítulo novo por enquanto.', 'success');
          else showToast(`${feed.unseen} ${feed.unseen === 1 ? 'capítulo novo encontrado' : 'capítulos novos encontrados'}.`, 'success');
        }
      } finally {
        setLoading(false);
      }
    },
    [refreshUpdates, showToast],
  );

  useEffect(() => {
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const handleMarkAll = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    try {
      const feed = await markUpdatesSeen();
      if (feed) showToast('Atualizações marcadas como vistas.', 'success');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleMarkOne = async (mangaId: string) => {
    if (markingId) return;
    setMarkingId(mangaId);
    try {
      await markUpdatesSeen(mangaId);
    } finally {
      setMarkingId(null);
    }
  };

  const handleCheckAppUpdates = async () => {
    if (updateBusy) return;
    try {
      await checkForUpdates();
    } catch {
      /* o estado compartilhado já mostra o erro da checagem */
    }
  };

  const handleOpenUpdateUrl = async (url: string) => {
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

  const handleConfigureServer = () => {
    navigate('/configuracoes', { state: { focusUpdateServer: true } });
  };

  const installForVersion = isUpdateInstallFor(updateCheck, updateInstall) ? updateInstall : null;
  const installRunning = isUpdateInstallRunning(installForVersion);
  const installFailed = installForVersion?.phase === 'error';
  const installPercent = updateProgressPercent(installForVersion);
  const installText = installForVersion ? updateInstallPhaseText(installForVersion) : '';

  const openChapter = (mangaId: string, chapterId: string, mangaTitle: string) => {
    setMarkingId(mangaId);
    void markUpdatesSeen(mangaId).finally(() => setMarkingId(null));
    navigate(`/manga/${encodeURIComponent(mangaId)}/capitulo/${encodeURIComponent(chapterId)}`, {
      state: { mangaTitle },
    });
  };

  const items = updates?.items ?? [];
  const unseen = updates?.unseen ?? 0;
  const followed = updates?.followedCount ?? 0;
  const totalNew = items.reduce((sum, item) => sum + item.newChapters.length, 0);
  const mangaSummary =
    followed === 0
      ? 'Favorite ou comece a ler um mangá para acompanhar os capítulos novos por aqui.'
      : totalNew > 0
        ? `${totalNew} ${totalNew === 1 ? 'capítulo novo' : 'capítulos novos'} em ${items.length} ${items.length === 1 ? 'mangá acompanhado' : 'mangás acompanhados'}.`
        : `${followed} ${followed === 1 ? 'mangá acompanhado' : 'mangás acompanhados'} sem capítulos novos por enquanto.`;

  return (
    <div className="page updates-page" data-testid="updates-page">
      <header className="page-header">
        <div>
          <span className="page-eyebrow">
            <Bell size={15} /> Central de atualizações
          </span>
          <h1>Atualizações</h1>
          <p className="page-subtitle">
            Avisos de novas versões do Banana Ani e capítulos novos dos mangás que você acompanha.
          </p>
        </div>
      </header>

      <section
        className={`app-update-card ${updateCheck?.status === 'available' ? 'is-available' : ''} ${
          installRunning ? 'is-installing' : ''
        }`}
        id="app-update"
        data-testid="app-update-section"
        data-status={updateCheck?.status ?? 'idle'}
        data-install-phase={installForVersion?.phase ?? 'idle'}
        aria-labelledby="app-update-title"
      >
        <div className="app-update-main">
          <span className="app-update-icon" aria-hidden="true">
            <ArrowUpCircle size={19} />
          </span>
          <div className="app-update-text">
            <h2 id="app-update-title">
              Aplicativo
              <span className="app-update-version" data-testid="app-update-current-version">
                Banana Ani {version}
              </span>
            </h2>
            <p
              className="app-update-status"
              role="status"
              aria-live="polite"
              data-testid="app-update-status"
              data-status={updateCheck?.status ?? 'idle'}
            >
              {updateCheck
                ? updateStatusText(updateCheck)
                : 'A verificação automática acontece ao abrir o app e a cada 6 horas.'}
            </p>
            <p className="app-update-source" data-testid="app-update-server" data-source={updateServer.source}>
              <Server size={13} aria-hidden="true" />
              <span>
                {updateServer.url ? (
                  <>
                    Servidor de atualizações: <span className="app-update-source-url">{updateServer.url}</span> (
                    {updateServerSourceLabel(updateServer.source)})
                  </>
                ) : (
                  'Nenhum servidor de atualizações configurado.'
                )}
              </span>
            </p>
            {updateCheck?.status === 'available' && updateCheck.url && (
              <p className="app-update-meta" data-testid="app-update-meta">
                <span>Tamanho: {updateCheck.size ? formatBytes(updateCheck.size) : 'não informado'}</span>
                <span>
                  SHA-256:{' '}
                  <code title={updateCheck.sha256}>
                    {updateCheck.sha256 ? `${updateCheck.sha256.slice(0, 12)}…` : 'não informado'}
                  </code>
                </span>
              </p>
            )}
            {updateCheck?.status === 'available' && (
              <UpdateNotes version={updateCheck.latestVersion} notes={updateCheck.notes} testId="app-update-notes" />
            )}
            {installForVersion && (installRunning || installFailed) && (
              <div
                className={`app-update-install ${installFailed ? 'is-error' : ''}`}
                data-testid="app-update-install-status"
                data-phase={installForVersion.phase}
              >
                {installRunning && (
                  <div
                    className={`app-update-progress ${installPercent === null ? 'is-indeterminate' : ''}`}
                    role="progressbar"
                    aria-label="Progresso do download da atualização"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={installPercent ?? undefined}
                    data-testid="app-update-install-progress"
                  >
                    <span style={installPercent === null ? undefined : { width: `${installPercent}%` }} />
                  </div>
                )}
                <p className="app-update-install-text" role="status" aria-live="polite">
                  {installText}
                </p>
              </div>
            )}
            {updateCheck?.status === 'available' && !installFailed && (
              <p className="app-update-hint" data-testid="app-update-hint">
                {installRunning
                  ? 'O Banana Ani baixa o instalador oficial, confere o SHA-256 e reinicia para concluir a atualização. Seus dados locais são preservados.'
                  : updateAvailableHint(updateCheck, settings.autoUpdate)}
              </p>
            )}
          </div>
        </div>
        <div className="app-update-actions">
          {updateCheck?.checkedAt ? (
            <span className="app-update-checked" data-testid="app-update-checked-at">
              {formatDate(updateCheck.checkedAt)}
            </span>
          ) : null}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handleConfigureServer}
            title="Abrir em Configurações o campo do servidor de atualizações"
            data-testid="app-update-config-btn"
          >
            <Server size={15} /> Configurar servidor
          </button>
          <button
            type="button"
            className="btn btn-glass btn-sm"
            onClick={() => void handleCheckAppUpdates()}
            disabled={updateBusy}
            data-testid="app-update-check-btn"
          >
            <RefreshCw size={15} className={updateBusy ? 'spin' : ''} />{' '}
            {updateBusy ? 'Verificando...' : 'Verificar agora'}
          </button>
          {updateCheck?.status === 'available' && updateCheck.canAutoUpdate && (
            installRunning ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled
                data-testid="app-update-installing-btn"
              >
                <RefreshCw size={15} className="spin" /> Atualizando...
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleInstallUpdate()}
                title="Baixa o instalador, confere o SHA-256, instala e reinicia o Banana Ani"
                data-testid="app-update-install-btn"
              >
                {installFailed ? <RefreshCw size={15} /> : <Download size={15} />}{' '}
                {installFailed ? 'Tentar novamente' : 'Baixar e instalar'}
              </button>
            )
          )}
          {updateCheck?.status === 'available' && updateCheck.url && (!updateCheck.canAutoUpdate || installFailed) && (
            <button
              type="button"
              className={`btn btn-sm ${updateCheck.canAutoUpdate ? 'btn-glass' : 'btn-primary'}`}
              onClick={() => void handleOpenUpdateUrl(updateCheck.url as string)}
              data-testid="app-update-download-btn"
            >
              <ExternalLink size={15} /> Abrir página de download
            </button>
          )}
        </div>
      </section>

      <section className="updates-manga-section" aria-labelledby="updates-manga-title">
        <div className="updates-section-head">
          <div>
            <h2 id="updates-manga-title">
              <BookOpen size={18} /> Novidades dos mangás
            </h2>
            <p className="updates-section-sub">{mangaSummary}</p>
          </div>
          <div className="updates-section-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void load(true)}
              disabled={loading}
              data-testid="updates-refresh"
            >
              {loading ? <Spinner size={15} /> : <RefreshCw size={15} className={loading ? 'spin' : ''} />}
              {loading ? 'Verificando...' : 'Verificar atualizações'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void handleMarkAll()}
              disabled={markingAll || unseen === 0}
              data-testid="updates-mark-all"
            >
              <CheckCheck size={15} /> Marcar tudo como visto
            </button>
          </div>
        </div>

        <div className="updates-summary" data-testid="updates-summary">
          <span className={`updates-summary-pill ${unseen > 0 ? 'has-new' : ''}`} data-testid="updates-unseen-count" data-unseen={unseen}>
            {unseen > 0 ? (
              <>
                <Sparkles size={15} /> {unseen} {unseen === 1 ? 'capítulo não visto' : 'capítulos não vistos'}
              </>
            ) : (
              <>
                <CheckCheck size={15} /> Tudo em dia
              </>
            )}
          </span>
          {updates?.checkedAt ? (
            <span className="updates-checked-at">Última verificação: {formatDate(updates.checkedAt)}</span>
          ) : null}
        </div>

        {!updates && loading && (
          <div className="updates-loading" role="status" aria-live="polite">
            <Spinner size={22} /> Verificando capítulos novos...
          </div>
        )}

        {updates && items.length === 0 && (
          <EmptyState
            icon={followed === 0 ? <BookOpen size={30} /> : <Bell size={30} />}
            title={followed === 0 ? 'Acompanhe seus mangás' : 'Nenhum capítulo novo por enquanto'}
            description={
              followed === 0
                ? 'Ao favoritar um mangá ou ler um capítulo, o Banana Ani passa a verificar se saíram capítulos novos. Você pode forçar a verificação quando quiser.'
                : 'Quando um mangá acompanhado publicar um capítulo novo, ele aparece aqui com um atalho para ler. Use “Verificar atualizações” para consultar agora.'
            }
            action={
              followed === 0 ? (
                <Link to="/mangas" className="btn btn-primary">
                  <BookOpen size={17} /> Explorar mangás
                </Link>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => void load(true)} disabled={loading}>
                  <RefreshCw size={16} /> Verificar atualizações
                </button>
              )
            }
          />
        )}

        {items.length > 0 && (
          <div className="updates-list" data-testid="updates-list">
            {items.map((item) => {
              const firstNew = item.newChapters[0];
              return (
                <article className="update-card" key={item.mangaId} data-testid={`update-item-${item.mangaId}`}>
                  <Link
                    to={`/manga/${encodeURIComponent(item.mangaId)}`}
                    className="update-cover"
                    aria-label={`Abrir ${item.mangaTitle}`}
                  >
                    <LazyImage src={item.mangaCover} alt={`Capa de ${item.mangaTitle}`} />
                  </Link>
                  <div className="update-body">
                    <div className="update-head">
                      <div>
                        <h3>
                          <Link to={`/manga/${encodeURIComponent(item.mangaId)}`}>{item.mangaTitle}</Link>
                        </h3>
                        <p>
                          {item.newChapters.length} {item.newChapters.length === 1 ? 'capítulo novo' : 'capítulos novos'}
                          {item.updatedAt ? ` • ${formatDate(item.updatedAt)}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void handleMarkOne(item.mangaId)}
                        disabled={markingId === item.mangaId}
                        data-testid={`update-mark-seen-${item.mangaId}`}
                        title="Marcar os capítulos novos deste mangá como vistos"
                      >
                        <Eye size={15} /> Visto
                      </button>
                    </div>
                    <div className="update-chapters">
                      {item.newChapters.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          className="update-chapter"
                          onClick={() => openChapter(item.mangaId, ch.id, item.mangaTitle)}
                          data-testid={`update-chapter-${item.mangaId}-${ch.id}`}
                        >
                          <BookOpen size={15} />
                          <span>{ch.title}</span>
                          <ArrowRight size={14} />
                        </button>
                      ))}
                    </div>
                    {firstNew && (
                      <Link
                        to={`/manga/${encodeURIComponent(item.mangaId)}`}
                        className="update-manga-link"
                      >
                        Ver detalhes do mangá
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
