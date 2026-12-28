import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  HardDrive,
  Play,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  Trash2,
  X,
} from 'lucide-react';
import type { DownloadItem, DownloadStatus, StorageUsage } from '@shared/types';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { formatBytes } from '../lib/updates';
import { EmptyState, ErrorState, InfoPill, LazyImage, Spinner } from '../components/ui';

type FilterId = 'all' | 'active' | 'completed' | 'error';

const STATUS_LABEL: Record<DownloadStatus, string> = {
  queued: 'Na fila',
  downloading: 'Baixando',
  processing: 'Preparando',
  completed: 'Disponível offline',
  error: 'Falhou',
};

function isActiveStatus(status: DownloadStatus): boolean {
  return status === 'queued' || status === 'downloading' || status === 'processing';
}

function itemSizeLabel(item: DownloadItem): string {
  const total = typeof item.totalBytes === 'number' && item.totalBytes > 0 ? item.totalBytes : 0;
  if (item.status === 'completed') return total ? formatBytes(total) : formatBytes(item.receivedBytes);
  if (total) return `${formatBytes(item.receivedBytes)} de ${formatBytes(total)}`;
  return item.receivedBytes ? formatBytes(item.receivedBytes) : '';
}

export default function DownloadsPage() {
  const navigate = useNavigate();
  const { downloads, refreshDownloads, showToast } = useApp();
  const [filter, setFilter] = useState<FilterId>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [storage, setStorage] = useState<StorageUsage | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      await refreshDownloads();
      setStorage(await api().getStorageUsage());
    } catch (err) {
      setLoadError(errMsg(err, 'Não foi possível carregar os downloads.'));
    } finally {
      setLoading(false);
    }
  }, [refreshDownloads]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Atualiza o espaço em disco quando itens são concluídos ou removidos.
  const completedKey = downloads
    .filter((d) => d.status === 'completed')
    .map((d) => d.episodeId)
    .join(',');
  useEffect(() => {
    let alive = true;
    api()
      .getStorageUsage()
      .then((usage) => {
        if (alive) setStorage(usage);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [completedKey, downloads.length]);

  const counts = useMemo(() => {
    const active = downloads.filter((d) => isActiveStatus(d.status)).length;
    const completed = downloads.filter((d) => d.status === 'completed').length;
    const error = downloads.filter((d) => d.status === 'error').length;
    return { active, completed, error, total: downloads.length };
  }, [downloads]);

  const visible = useMemo(() => {
    if (filter === 'active') return downloads.filter((d) => isActiveStatus(d.status));
    if (filter === 'completed') return downloads.filter((d) => d.status === 'completed');
    if (filter === 'error') return downloads.filter((d) => d.status === 'error');
    return downloads;
  }, [downloads, filter]);

  const downloadedBytes = useMemo(
    () => downloads.reduce((sum, d) => sum + (Number.isFinite(d.receivedBytes) ? d.receivedBytes : 0), 0),
    [downloads],
  );

  const runAction = useCallback(
    async (item: DownloadItem, action: 'cancel' | 'retry' | 'remove') => {
      if (busyId) return;
      setBusyId(item.episodeId);
      try {
        if (action === 'cancel') await api().cancelDownload(item.episodeId);
        else if (action === 'retry') await api().retryDownload(item.episodeId);
        else await api().removeDownload(item.episodeId);
        await refreshDownloads();
        try {
          setStorage(await api().getStorageUsage());
        } catch {
          /* espaço em disco é opcional */
        }
        if (action === 'cancel') showToast('Download cancelado.', 'info');
        else if (action === 'retry') showToast('Download reenviado para a fila.', 'info');
        else showToast('Arquivo removido do armazenamento offline.', 'success');
      } catch (err) {
        showToast(errMsg(err, 'Não foi possível concluir a ação.'), 'error');
      } finally {
        setBusyId(null);
      }
    },
    [busyId, refreshDownloads, showToast],
  );

  const filters: { id: FilterId; label: string; count: number }[] = [
    { id: 'all', label: 'Todos', count: counts.total },
    { id: 'active', label: 'Em andamento', count: counts.active },
    { id: 'completed', label: 'Concluídos', count: counts.completed },
    { id: 'error', label: 'Com erro', count: counts.error },
  ];

  return (
    <div className="page downloads-page" data-testid="downloads-page">
      <header className="page-header">
        <div>
          <span className="page-eyebrow">
            <Download size={15} /> Offline
          </span>
          <h1>Downloads</h1>
          <p className="page-subtitle">
            Episódios baixados para assistir sem internet. Os arquivos ficam guardados na pasta de dados do aplicativo.
          </p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn btn-glass btn-sm" onClick={() => void loadAll()} disabled={loading} data-testid="downloads-refresh">
            <RefreshCw size={15} className={loading ? 'spin' : ''} /> Atualizar
          </button>
          <Link to="/configuracoes" className="btn btn-glass btn-sm" data-testid="downloads-storage-link">
            <HardDrive size={15} /> Gerenciar armazenamento
          </Link>
        </div>
      </header>

      <section className="downloads-summary" data-testid="downloads-summary">
        <div className="downloads-summary-card">
          <span className="downloads-summary-icon">
            <Download size={18} />
          </span>
          <div>
            <strong>{counts.completed}</strong>
            <span>{counts.completed === 1 ? 'episódio disponível offline' : 'episódios disponíveis offline'}</span>
          </div>
        </div>
        <div className="downloads-summary-card">
          <span className="downloads-summary-icon">
            <Spinner size={16} />
          </span>
          <div>
            <strong>{counts.active}</strong>
            <span>em andamento na fila</span>
          </div>
        </div>
        <div className="downloads-summary-card">
          <span className="downloads-summary-icon">
            <Film size={18} />
          </span>
          <div>
            <strong>{formatBytes(downloadedBytes)}</strong>
            <span>usados por downloads</span>
          </div>
        </div>
        <div className="downloads-summary-card">
          <span className="downloads-summary-icon">
            <HardDrive size={18} />
          </span>
          <div>
            <strong data-testid="downloads-free-space">
              {storage && typeof storage.diskFreeBytes === 'number' ? formatBytes(storage.diskFreeBytes) : '—'}
            </strong>
            <span>
              {storage && typeof storage.diskTotalBytes === 'number'
                ? `livres de ${formatBytes(storage.diskTotalBytes)}`
                : 'espaço livre no disco'}
            </span>
          </div>
        </div>
      </section>

      <div className="downloads-filters" role="tablist" aria-label="Filtrar downloads">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={`downloads-filter ${filter === f.id ? 'is-active' : ''}`}
            onClick={() => setFilter(f.id)}
            data-testid={`downloads-filter-${f.id}`}
          >
            {f.label} <span>{f.count}</span>
          </button>
        ))}
      </div>

      {loading && downloads.length === 0 && (
        <div className="downloads-loading" role="status">
          <Spinner size={18} label="Carregando downloads..." />
        </div>
      )}

      {!loading && loadError && downloads.length === 0 && (
        <ErrorState message={loadError} onRetry={() => void loadAll()} />
      )}

      {!loading && !loadError && downloads.length === 0 && (
        <EmptyState
          icon={<Download size={30} />}
          title="Nenhum download ainda"
          description="Abra a página de um anime e use o botão de download em qualquer episódio para assistir offline depois."
        />
      )}

      {downloads.length > 0 && visible.length === 0 && (
        <p className="downloads-empty-filter" data-testid="downloads-empty-filter">
          Nenhum download neste filtro.
        </p>
      )}

      {visible.length > 0 && (
        <div className="downloads-list" data-testid="downloads-list">
          {visible.map((item) => {
            const active = isActiveStatus(item.status);
            const missing = !active && item.status !== 'completed';
            const cover = item.thumbnail || item.animeCover || '';
            return (
              <article
                key={item.episodeId}
                className={`download-card is-${item.status}`}
                data-testid={`download-item-${item.episodeId}`}
                data-status={item.status}
              >
                <div className="download-thumb">
                  {cover ? <LazyImage src={cover} alt="" /> : <Film size={24} />}
                  <span className="badge badge-dark">{item.kind === 'hls' ? 'HLS' : 'MP4'}</span>
                </div>

                <div className="download-info">
                  <div className="download-title-row">
                    <strong title={item.animeTitle}>{item.animeTitle}</strong>
                    <span className={`download-status is-${item.status}`} data-testid={`download-status-${item.episodeId}`}>
                      {item.status === 'completed' && <CheckCircle2 size={13} />}
                      {item.status === 'error' && <AlertTriangle size={13} />}
                      {STATUS_LABEL[item.status]}
                    </span>
                  </div>
                  <p className="download-episode">
                    {item.seasonName ? `${item.seasonName} · ` : ''}Ep. {item.episodeNumber || '?'}
                    {item.episodeTitle ? ` — ${item.episodeTitle}` : ''}
                  </p>
                  <div className="download-meta">
                    <InfoPill tone="accent">{item.qualityLabel || item.qualityId}</InfoPill>
                    {itemSizeLabel(item) && <span>{itemSizeLabel(item)}</span>}
                    {active && <span>{Math.round(Math.min(100, Math.max(0, item.progress)))}%</span>}
                  </div>

                  {active && (
                    <div
                      className="download-progress"
                      role="progressbar"
                      aria-label={`Progresso do download de ${item.animeTitle}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(item.progress)}
                    >
                      <span style={{ width: `${Math.min(100, Math.max(0, item.progress))}%` }} />
                    </div>
                  )}

                  {item.status === 'error' && item.error && (
                    <p className="download-error" role="alert">
                      {item.error}
                    </p>
                  )}
                </div>

                <div className="download-actions">
                  {item.status === 'completed' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        navigate(`/assistir/${encodeURIComponent(item.episodeId)}?anime=${encodeURIComponent(item.animeId)}`)
                      }
                      data-testid={`download-watch-${item.episodeId}`}
                    >
                      <Play size={15} fill="currentColor" /> Assistir offline
                    </button>
                  )}
                  {active && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void runAction(item, 'cancel')}
                      disabled={busyId === item.episodeId}
                      data-testid={`download-cancel-${item.episodeId}`}
                    >
                      {busyId === item.episodeId ? <Spinner size={14} /> : <X size={15} />} Cancelar
                    </button>
                  )}
                  {item.status === 'error' && (
                    <button
                      type="button"
                      className="btn btn-glass btn-sm"
                      onClick={() => void runAction(item, 'retry')}
                      disabled={busyId === item.episodeId}
                      data-testid={`download-retry-${item.episodeId}`}
                    >
                      {busyId === item.episodeId ? <Spinner size={14} /> : <RotateCcw size={15} />} Tentar novamente
                    </button>
                  )}
                  {!active && (
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => void runAction(item, 'remove')}
                      disabled={busyId === item.episodeId || missing}
                      aria-label={`Remover download de ${item.animeTitle}`}
                      data-testid={`download-remove-${item.episodeId}`}
                    >
                      {busyId === item.episodeId ? <Spinner size={14} /> : <Trash2 size={15} />} Remover
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="downloads-footnote">
        <SettingsIcon size={14} /> Para baixar um episódio, abra a página do anime, clique no ícone de download do episódio e
        escolha a qualidade. Você também pode limpar os arquivos em Configurações › Armazenamento.
      </p>
    </div>
  );
}
