import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  History as HistoryIcon,
  Play,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { HistoryEntry } from '@shared/types';
import { useApp } from '../state/AppContext';
import { errMsg } from '../api';
import { formatDate, formatPercent, formatTime } from '../lib/format';
import { ConfirmDialog, EmptyState, ErrorState, LazyImage, Skeleton, Spinner } from '../components/ui';

type FilterId = 'all' | 'inprogress' | 'completed';

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'inprogress', label: 'Continuar assistindo' },
  { id: 'completed', label: 'Concluídos' },
];

function seasonTag(seasonName?: string): string {
  const m = /(\d+)/.exec(seasonName ?? '');
  return m ? `T${m[1]}` : '';
}

function remainingLabel(entry: HistoryEntry): string {
  const left = Math.max(0, entry.duration - entry.position);
  if (left <= 0) return 'Concluído';
  const minutes = Math.max(1, Math.round(left / 60));
  return `Restam ${minutes} min`;
}

function chapterRouteFor(mangaId: string, chapterId: string, page: number, completed: boolean): string {
  const base = `/manga/${encodeURIComponent(mangaId)}/capitulo/${encodeURIComponent(chapterId)}`;
  return !completed && page > 0 ? `${base}?p=${page}` : base;
}

export default function HistoryPage() {
  const {
    history,
    mangaHistory,
    refreshHistory,
    refreshMangaHistory,
    removeHistory,
    removeMangaHistory,
    clearHistory,
    showToast,
  } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: 'animes' | 'mangas' = searchParams.get('tab') === 'mangas' ? 'mangas' : 'animes';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterId>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([refreshHistory(), refreshMangaHistory()]);
    } catch (err) {
      setError(errMsg(err, 'Não foi possível carregar o histórico.'));
    } finally {
      setLoading(false);
    }
  }, [refreshHistory, refreshMangaHistory]);

  useEffect(() => {
    void load();
  }, [load]);

  const setTab = (next: 'animes' | 'mangas') => {
    setSearchParams(next === 'mangas' ? { tab: 'mangas' } : {});
    setQuery('');
  };

  const counts = useMemo(() => {
    let inprogress = 0;
    let completed = 0;
    for (const h of history) {
      if (h.percentage >= 0.95) completed += 1;
      else if (h.percentage > 0.004) inprogress += 1;
    }
    return { all: history.length, inprogress, completed };
  }, [history]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((h) => {
      if (filter === 'inprogress' && !(h.percentage > 0.004 && h.percentage < 0.95)) return false;
      if (filter === 'completed' && h.percentage < 0.95) return false;
      if (q && !h.animeTitle.toLowerCase().includes(q) && !h.episodeTitle.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [history, filter, query]);

  const filteredManga = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mangaHistory.filter((h) => {
      if (!q) return true;
      return h.mangaTitle.toLowerCase().includes(q) || h.chapterTitle.toLowerCase().includes(q);
    });
  }, [mangaHistory, query]);

  const handleRemoveManga = async (item: (typeof mangaHistory)[number]) => {
    const key = `${item.mangaId}-${item.chapterId}`;
    if (busyId) return;
    setBusyId(key);
    try {
      await removeMangaHistory(item.mangaId, item.chapterId);
      showToast(`“${item.mangaTitle}” foi removido do histórico de mangás.`, 'info');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível remover o mangá do histórico.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (episodeId: string) => {
    if (busyId) return;
    setBusyId(episodeId);
    try {
      const entry = history.find((h) => h.episodeId === episodeId);
      await removeHistory(episodeId);
      showToast(`“${entry?.animeTitle ?? 'Episódio'}” foi removido do histórico.`, 'info');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível remover o item do histórico.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAll = async () => {
    try {
      await clearHistory();
      setConfirmOpen(false);
      showToast('Histórico limpo. Seu progresso local foi removido.', 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível limpar o histórico.'), 'error');
    }
  };

  const resetFilters = () => {
    setFilter('all');
    setQuery('');
  };

  const showSkeleton = loading && history.length === 0 && mangaHistory.length === 0;
  const subtitle =
    tab === 'animes'
      ? history.length > 0
        ? `${counts.inprogress} em andamento • ${counts.completed} concluídos • tudo salvo neste computador`
        : 'Os episódios que você assistir aparecem aqui, com o progresso salvo automaticamente.'
      : mangaHistory.length > 0
        ? `${mangaHistory.length} ${mangaHistory.length === 1 ? 'capítulo registrado' : 'capítulos registrados'} • leitura salva neste computador`
        : 'Os capítulos que você ler aparecem aqui, com a página e o progresso salvos automaticamente.';

  return (
    <div className="page history-page" data-testid="history-page">
      <header className="page-header">
        <div>
          <span className="page-eyebrow">
            <HistoryIcon size={15} /> Sua atividade
          </span>
          <h1>Histórico e continuar assistindo</h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading} data-testid="history-refresh">
            <RefreshCw size={15} className={loading ? 'spin' : ''} /> Atualizar
          </button>
          <button
            type="button"
            className="btn btn-danger-ghost btn-sm"
            onClick={() => setConfirmOpen(true)}
            disabled={tab !== 'animes' || history.length === 0 || loading}
            data-testid="history-clear"
          >
            <Trash2 size={15} /> Limpar histórico
          </button>
        </div>
      </header>

      <div className="segmented history-tabs" role="tablist" aria-label="Tipo de histórico">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'animes'}
          className={`segmented-item ${tab === 'animes' ? 'is-active' : ''}`}
          onClick={() => setTab('animes')}
          data-testid="history-tab-animes"
        >
          Animes
          <span className="segmented-count">{history.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'mangas'}
          className={`segmented-item ${tab === 'mangas' ? 'is-active' : ''}`}
          onClick={() => setTab('mangas')}
          data-testid="history-tab-mangas"
        >
          Mangás
          <span className="segmented-count">{mangaHistory.length}</span>
        </button>
      </div>

      <div className="library-toolbar">
        {tab === 'animes' && (
          <div className="segmented" role="tablist" aria-label="Filtrar histórico">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                className={`segmented-item ${filter === f.id ? 'is-active' : ''}`}
                onClick={() => setFilter(f.id)}
                data-testid={`history-filter-${f.id}`}
              >
                {f.label}
                <span className="segmented-count">{counts[f.id]}</span>
              </button>
            ))}
          </div>
        )}
        <div className="library-search">
          <Search size={16} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tab === 'animes' ? 'Filtrar por anime ou episódio...' : 'Filtrar por mangá ou capítulo...'}
            aria-label={tab === 'animes' ? 'Filtrar histórico' : 'Filtrar histórico de mangás'}
            data-testid="history-search"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Limpar filtro de texto">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {tab === 'animes' && (
        <>
          {error && history.length === 0 && !loading && <ErrorState message={error} onRetry={() => void load()} />}

          {showSkeleton && (
            <div className="history-list" aria-hidden="true">
              {Array.from({ length: 4 }).map((_, i) => (
                <div className="history-card is-skeleton" key={i}>
                  <Skeleton width={240} height={135} radius={14} />
                  <div className="history-card-info">
                    <Skeleton width="45%" height={20} />
                    <Skeleton width="65%" height={15} style={{ marginTop: 12 }} />
                    <Skeleton width="100%" height={8} radius={6} style={{ marginTop: 20 }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {!showSkeleton && !error && history.length === 0 && (
            <EmptyState
              icon={<HistoryIcon size={30} />}
              title="Seu histórico está vazio"
              description="Assista a um episódio para vê-lo aqui. O progresso é salvo a cada poucos segundos e ao pausar."
              action={
                <Link to="/catalogo" className="btn btn-primary">
                  <Play size={17} fill="currentColor" /> Escolher um anime
                </Link>
              }
            />
          )}

          {!showSkeleton && history.length > 0 && filtered.length === 0 && (
            <EmptyState
              icon={<HistoryIcon size={30} />}
              title="Nenhum item neste filtro"
              description="Ajuste o filtro ou a busca para encontrar o episódio que procura."
              action={
                <button type="button" className="btn btn-primary" onClick={resetFilters}>
                  Mostrar todos
                </button>
              }
            />
          )}

          {filtered.length > 0 && (
            <div className="history-list" data-testid="history-list">
              {filtered.map((item) => {
                const tag = seasonTag(item.seasonName);
                const completed = item.percentage >= 0.95;
                const partial = item.percentage > 0.004 && !completed;
                const to = `/assistir/${item.episodeId}?anime=${encodeURIComponent(item.animeId)}`;
                return (
                  <article
                    key={item.episodeId}
                    className={`history-card ${completed ? 'is-completed' : ''} ${busyId === item.episodeId ? 'is-busy' : ''}`}
                    data-testid={`history-item-${item.episodeId}`}
                  >
                    <Link to={to} state={{ animeId: item.animeId, seasonId: item.seasonId, animeTitle: item.animeTitle }} className="history-thumb" aria-label={`Abrir ${item.animeTitle}`}>
                      <LazyImage src={item.thumbnail || item.animeCover} alt={`Episódio de ${item.animeTitle}`} />
                      <span className="history-thumb-shade" />
                      <span className="badge badge-dark">{tag ? `${tag} • ` : ''}EP {item.episodeNumber}</span>
                      <span className="play-bubble history-play">
                        <Play size={19} fill="currentColor" />
                      </span>
                    </Link>

                    <div className="history-card-info">
                      <div className="history-card-head">
                        <div>
                          <h3>
                            <Link to={to} state={{ animeId: item.animeId, seasonId: item.seasonId, animeTitle: item.animeTitle }}>
                              {item.animeTitle}
                            </Link>
                          </h3>
                          <p className="history-episode-line">
                            {tag ? `${tag} • ` : ''}Ep. {item.episodeNumber} — {item.episodeTitle}
                          </p>
                        </div>
                        <div className="history-status">
                          {completed ? (
                            <span className="badge badge-done">
                              <CheckCircle2 size={12} /> Concluído
                            </span>
                          ) : partial ? (
                            <span className="badge badge-accent">{formatPercent(item.percentage)}</span>
                          ) : (
                            <span className="badge badge-dark">Iniciado</span>
                          )}
                        </div>
                      </div>

                      <div className="history-progress" aria-label={`Progresso: ${formatPercent(item.percentage)}`}>
                        <div className="history-progress-track">
                          <span style={{ width: `${Math.min(100, Math.max(item.percentage > 0 ? 2 : 0, item.percentage * 100))}%` }} />
                        </div>
                        <div className="history-progress-meta">
                          <span>
                            <Clock3 size={13} /> {formatTime(item.position)} de {formatTime(item.duration)}
                            {partial ? ` • ${remainingLabel(item)}` : ''}
                          </span>
                          <span>{formatDate(item.updatedAt)}</span>
                        </div>
                      </div>

                      <div className="history-actions">
                        <Link
                          to={to}
                          state={{ animeId: item.animeId, seasonId: item.seasonId, animeTitle: item.animeTitle }}
                          className="btn btn-primary btn-sm"
                          data-testid={`history-continue-${item.episodeId}`}
                        >
                          <Play size={15} fill="currentColor" />
                          {completed ? 'Assistir novamente' : partial ? 'Continuar' : 'Assistir'}
                          <ArrowRight size={14} />
                        </Link>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleRemove(item.episodeId)}
                          disabled={busyId === item.episodeId}
                          data-testid={`history-remove-${item.episodeId}`}
                          aria-label={`Remover ${item.animeTitle} do histórico`}
                        >
                          {busyId === item.episodeId ? <Spinner size={15} /> : <Trash2 size={15} />} Remover
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === 'mangas' && (
        <>
          {!showSkeleton && mangaHistory.length === 0 && (
            <EmptyState
              icon={<BookOpen size={30} />}
              title="Nenhum mangá no histórico ainda"
              description="Abra um capítulo para lê-lo aqui. O progresso de página e os capítulos lidos ficam salvos neste computador."
              action={
                <Link to="/mangas" className="btn btn-primary">
                  <BookOpen size={17} /> Explorar mangás
                </Link>
              }
            />
          )}

          {!showSkeleton && mangaHistory.length > 0 && filteredManga.length === 0 && (
            <EmptyState
              icon={<BookOpen size={30} />}
              title="Nenhum capítulo neste filtro"
              description="Ajuste a busca para encontrar o mangá ou capítulo que procura."
              action={
                <button type="button" className="btn btn-primary" onClick={() => setQuery('')}>
                  Mostrar todos
                </button>
              }
            />
          )}

          {filteredManga.length > 0 && (
            <div className="history-list" data-testid="manga-history-list">
              {filteredManga.map((item) => {
                const key = `${item.mangaId}-${item.chapterId}`;
                const to = chapterRouteFor(item.mangaId, item.chapterId, item.page, item.completed);
                const pct = Math.min(1, Math.max(0, item.completed ? 1 : item.progress));
                return (
                  <article
                    key={key}
                    className={`history-card manga-history-card ${item.completed ? 'is-completed' : ''} ${busyId === key ? 'is-busy' : ''}`}
                    data-testid={`manga-history-item-${key}`}
                  >
                    <Link
                      to={to}
                      state={{ mangaTitle: item.mangaTitle }}
                      className="history-thumb manga-history-thumb"
                      aria-label={`Abrir ${item.mangaTitle}`}
                    >
                      <LazyImage src={item.mangaCover} alt={`Capa de ${item.mangaTitle}`} />
                      <span className="history-thumb-shade" />
                      <span className="badge badge-dark">
                        {item.chapterNumber ? `Cap. ${item.chapterNumber}` : 'Capítulo'}
                      </span>
                      <span className="play-bubble history-play">
                        <BookOpen size={18} />
                      </span>
                    </Link>

                    <div className="history-card-info">
                      <div className="history-card-head">
                        <div>
                          <h3>
                            <Link to={to} state={{ mangaTitle: item.mangaTitle }}>
                              {item.mangaTitle}
                            </Link>
                          </h3>
                          <p className="history-episode-line">{item.chapterTitle}</p>
                        </div>
                        <div className="history-status">
                          {item.completed ? (
                            <span className="badge badge-done">
                              <CheckCircle2 size={12} /> Lido
                            </span>
                          ) : (
                            <span className="badge badge-accent">{Math.round(pct * 100)}%</span>
                          )}
                        </div>
                      </div>

                      <div className="history-progress" aria-label={`Progresso: ${Math.round(pct * 100)}%`}>
                        <div className="history-progress-track">
                          <span style={{ width: `${Math.min(100, Math.max(pct > 0 ? 2 : 0, pct * 100))}%` }} />
                        </div>
                        <div className="history-progress-meta">
                          <span>
                            <BookOpen size={13} /> Página {Math.min(item.totalPages, item.page + 1)} de {item.totalPages}
                          </span>
                          <span>{formatDate(item.updatedAt)}</span>
                        </div>
                      </div>

                      <div className="history-actions">
                        <Link
                          to={to}
                          state={{ mangaTitle: item.mangaTitle }}
                          className="btn btn-primary btn-sm"
                          data-testid={`manga-history-continue-${key}`}
                        >
                          <BookOpen size={15} />
                          {item.completed ? 'Reler capítulo' : 'Continuar leitura'}
                          <ArrowRight size={14} />
                        </Link>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleRemoveManga(item)}
                          disabled={busyId === key}
                          data-testid={`manga-history-remove-${key}`}
                          aria-label={`Remover ${item.mangaTitle} do histórico`}
                        >
                          {busyId === key ? <Spinner size={15} /> : <Trash2 size={15} />} Remover
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Limpar todo o histórico?"
        description="Isso remove todos os episódios do histórico e zera o “Continuar assistindo” neste computador. Seus favoritos e configurações não serão afetados."
        confirmLabel="Limpar histórico"
        danger
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleClearAll}
      />
    </div>
  );
}
