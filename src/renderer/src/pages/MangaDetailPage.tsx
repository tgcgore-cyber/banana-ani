import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Heart,
  ListTree,
  PenLine,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { MangaChapter, MangaDetail } from '@shared/types';
import { filterChapters, sortChapters } from '@shared/chapters';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { useVirtualList } from '../lib/virtual';
import { ErrorState, InfoPill, LazyImage, Skeleton, Spinner } from '../components/ui';

function chapterRoute(mangaId: string, chapterId: string, page = 0): string {
  const base = `/manga/${encodeURIComponent(mangaId)}/capitulo/${encodeURIComponent(chapterId)}`;
  return page > 0 ? `${base}?p=${page}` : base;
}

export default function MangaDetailPage() {
  const { mangaId = '' } = useParams();
  const { showToast, mode, toggleMangaFavorite, setMangaChapterRead } = useApp();
  const [data, setData] = useState<MangaDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [chapterQuery, setChapterQuery] = useState('');
  const [chapterOrder, setChapterOrder] = useState<'asc' | 'desc'>('asc');
  const [readIds, setReadIds] = useState<string[]>([]);
  const [favBusy, setFavBusy] = useState(false);
  const [readBusyId, setReadBusyId] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api().getManga(mangaId);
      if (seq !== seqRef.current) return;
      setData(res);
      setReadIds(res.readChapterIds ?? []);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(errMsg(err, 'Não foi possível carregar os detalhes deste mangá.'));
      setData(null);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [mangaId]);

  useEffect(() => {
    void load();
  }, [load, mode]);

  useEffect(() => {
    setChapterQuery('');
    setChapterOrder('asc');
  }, [mangaId]);

  const reloadChapters = useCallback(async () => {
    if (chaptersLoading) return;
    const seq = seqRef.current;
    setChaptersLoading(true);
    try {
      const chapters = await api().getMangaChapters(mangaId);
      if (seq !== seqRef.current) return;
      setData((prev) => (prev ? { ...prev, chapters, chaptersError: undefined } : prev));
    } catch (err) {
      if (seq !== seqRef.current) return;
      setData((prev) =>
        prev
          ? { ...prev, chaptersError: errMsg(err, 'Não foi possível carregar os capítulos deste mangá.') }
          : prev,
      );
    } finally {
      if (seq === seqRef.current) setChaptersLoading(false);
    }
  }, [chaptersLoading, mangaId]);

  const handleOpenSource = async (url: string) => {
    try {
      await api().openExternal(url);
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível abrir o link da fonte.'), 'error');
    }
  };

  const chapters = useMemo(() => data?.chapters ?? [], [data]);
  const visibleChapters = useMemo(
    () => sortChapters(filterChapters(chapters, chapterQuery), chapterOrder),
    [chapters, chapterQuery, chapterOrder],
  );
  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const readCount = chapters.reduce((acc, ch) => acc + (readSet.has(ch.id) ? 1 : 0), 0);

  // Virtualiza a lista quando o mangá tem muitos capítulos (mantém rolagem fluida).
  const chapterList = useVirtualList({
    itemCount: visibleChapters.length,
    estimateRowHeight: 64,
    gap: 6,
    threshold: 60,
  });
  const chapterScrollRef = chapterList.scrollRef;

  useEffect(() => {
    chapterScrollRef.current?.scrollTo({ top: 0 });
  }, [chapterQuery, chapterOrder, mangaId, chapterScrollRef]);

  const handleToggleFavorite = useCallback(async () => {
    if (!data || favBusy) return;
    setFavBusy(true);
    try {
      const on = await toggleMangaFavorite({
        id: data.id,
        title: data.title,
        cover: data.cover,
        author: data.author,
        source: data.source,
        sourceName: data.sourceName,
        genres: data.genres,
        year: data.year,
        url: data.url,
        sourceUrl: data.sourceUrl,
      });
      setData((prev) => (prev ? { ...prev, favorited: on } : prev));
      showToast(on ? 'Mangá adicionado aos favoritos.' : 'Mangá removido dos favoritos.', 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível atualizar os favoritos.'), 'error');
    } finally {
      setFavBusy(false);
    }
  }, [data, favBusy, showToast, toggleMangaFavorite]);

  const handleToggleRead = useCallback(
    async (ch: MangaChapter, event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!data || readBusyId) return;
      const wasRead = readSet.has(ch.id);
      setReadBusyId(ch.id);
      try {
        await setMangaChapterRead(data.id, ch.id, !wasRead, {
          mangaTitle: data.title,
          mangaCover: data.cover,
          chapterTitle: ch.title,
          chapterNumber: ch.number,
        });
        setReadIds((prev) => (wasRead ? prev.filter((id) => id !== ch.id) : [...new Set([...prev, ch.id])]));
        showToast(wasRead ? 'Capítulo marcado como não lido.' : 'Capítulo marcado como lido.', 'success');
      } catch (err) {
        showToast(errMsg(err, 'Não foi possível atualizar a leitura.'), 'error');
      } finally {
        setReadBusyId(null);
      }
    },
    [data, readBusyId, readSet, setMangaChapterRead, showToast],
  );

  if (loading && !data) {
    return (
      <div className="page anime-page manga-page" data-testid="manga-detail-page">
        <div className="anime-topline">
          <Link to="/mangas" className="btn btn-ghost btn-sm">
            <ArrowLeft size={16} /> Mangás
          </Link>
        </div>
        <div className="anime-hero anime-hero-skeleton" aria-hidden="true">
          <Skeleton width="100%" height="100%" radius={0} style={{ position: 'absolute', inset: 0 }} />
          <div className="anime-hero-inner">
            <Skeleton width={220} height={330} radius={18} />
            <div style={{ flex: 1, minWidth: 260 }}>
              <Skeleton width={120} height={14} />
              <Skeleton width="58%" height={44} style={{ marginTop: 18 }} />
              <Skeleton width="36%" height={16} style={{ marginTop: 16 }} />
              <Skeleton width="92%" height={16} style={{ marginTop: 26 }} />
              <Skeleton width="86%" height={16} style={{ marginTop: 10 }} />
              <Skeleton width="70%" height={16} style={{ marginTop: 10 }} />
            </div>
          </div>
        </div>
        <div className="manga-layout">
          <Skeleton height={260} radius={18} />
          <Skeleton height={210} radius={18} />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page anime-page manga-page" data-testid="manga-detail-page">
        <div className="anime-topline">
          <Link to="/mangas" className="btn btn-ghost btn-sm" data-testid="manga-back">
            <ArrowLeft size={16} /> Mangás
          </Link>
        </div>
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  if (!data) return null;

  const genres = data.genres ?? [];
  const externalUrl = data.sourceUrl && /^https?:\/\//i.test(data.sourceUrl) ? data.sourceUrl : '';
  const heroImage = data.cover || '';
  const firstChapter = chapters[0];
  const progress = data.progress ?? null;

  // CTA único e inteligente: continua de onde parou, vai para o próximo capítulo
  // ou começa do primeiro capítulo quando ainda não há progresso.
  let ctaTarget = '';
  let ctaLabel = '';
  let ctaIcon: React.ReactNode = <BookOpen size={15} />;
  if (progress) {
    const progChapter = chapters.find((c) => c.id === progress.chapterId);
    if (progress.completed && progress.nextChapterId) {
      const nextCh = chapters.find((c) => c.id === progress.nextChapterId);
      ctaTarget = chapterRoute(data.id, nextCh ? nextCh.id : progress.nextChapterId);
      ctaLabel = nextCh?.number ? `Ler capítulo ${nextCh.number}` : 'Ler próximo capítulo';
      if (!nextCh?.number) ctaIcon = <ChevronRight size={15} />;
    } else if (progChapter) {
      ctaTarget = chapterRoute(data.id, progress.chapterId, progress.completed ? 0 : progress.page);
      ctaLabel = progress.completed ? 'Reler capítulo' : 'Continuar leitura';
      if (progress.completed) ctaIcon = <RefreshCw size={15} />;
    }
  }
  if (!ctaTarget && firstChapter) {
    ctaTarget = chapterRoute(data.id, firstChapter.id);
    ctaLabel = `Ler capítulo ${firstChapter.number || '1'}`;
  }

  return (
    <div className="page anime-page manga-page" data-testid="manga-detail-page">
      <div className="anime-topline">
        <Link to="/mangas" className="btn btn-ghost btn-sm" data-testid="manga-back">
          <ArrowLeft size={16} /> Mangás
        </Link>
      </div>

      <section className="anime-hero manga-hero">
        <div className="anime-hero-bg" aria-hidden="true">
          <LazyImage src={heroImage} alt="" />
        </div>
        <div className="anime-hero-shade" aria-hidden="true" />
        <div className="anime-hero-inner">
          <div className="anime-poster manga-poster">
            <LazyImage src={data.cover} alt={`Capa de ${data.title}`} />
            <span className="badge badge-manga manga-poster-badge">
              <BookOpen size={11} /> Mangá
            </span>
          </div>

          <div className="anime-hero-info">
            <div className="anime-badges">
              <span className="badge badge-manga">
                <BookOpen size={11} /> Mangá
              </span>
              {data.year && <InfoPill>{data.year}</InfoPill>}
              {data.sourceName && <InfoPill tone="accent">{data.sourceName}</InfoPill>}
            </div>

            <h1 className="anime-title" data-testid="manga-title">
              {data.title}
            </h1>

            <div className="anime-meta">
              {data.author && (
                <span>
                  <PenLine size={15} /> {data.author}
                </span>
              )}
              {data.year && (
                <span>
                  <Calendar size={15} /> {data.year}
                </span>
              )}
              {data.sourceName && (
                <span>
                  <BookOpen size={15} /> {data.sourceName}
                </span>
              )}
            </div>

            {genres.length > 0 && (
              <div className="anime-genres" data-testid="manga-genres">
                {genres.map((g) => (
                  <Link key={g} to={`/mangas?q=${encodeURIComponent(g)}`} className="genre-chip">
                    {g}
                  </Link>
                ))}
              </div>
            )}

            <p className="anime-synopsis manga-synopsis" data-testid="manga-synopsis">
              {data.synopsis || 'Sinopse não disponível.'}
            </p>

            {progress && (
              <p className="manga-detail-progress" data-testid="manga-detail-progress">
                {progress.completed
                  ? progress.nextChapterId
                    ? `Leitura concluída em ${progress.chapterTitle}. Próximo capítulo disponível.`
                    : `Leitura concluída em ${progress.chapterTitle}.`
                  : `Parou em ${progress.chapterTitle} · página ${Math.min(progress.totalPages, progress.page + 1)} de ${progress.totalPages}.`}
              </p>
            )}

            <div className="anime-actions">
              <button
                type="button"
                className={`btn ${data.favorited ? 'btn-primary' : 'btn-glass'}`}
                onClick={() => void handleToggleFavorite()}
                disabled={favBusy}
                aria-pressed={!!data.favorited}
                data-testid="manga-favorite"
              >
                <Heart size={17} fill={data.favorited ? 'currentColor' : 'none'} />
                {data.favorited ? 'Nos favoritos' : 'Favoritar'}
              </button>
              {externalUrl && (
                <button
                  type="button"
                  className="btn btn-glass"
                  onClick={() => void handleOpenSource(externalUrl)}
                  data-testid="manga-source-link"
                >
                  <ExternalLink size={17} /> Abrir página da fonte
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="manga-layout">
        <section className="info-card manga-chapters-card" data-testid="manga-chapters-card">
          <div className="manga-chapters-head">
            <div>
              <h3>
                <ListTree size={18} /> Capítulos
                {chapters.length > 0 && (
                  <span className="manga-chapters-count" data-testid="manga-chapters-count">
                    {chapters.length}
                  </span>
                )}
              </h3>
              <p className="manga-chapters-sub">
                Escolha um capítulo para ler no Banana Ani.
                {readCount > 0 && (
                  <span data-testid="manga-read-count">
                    {' '}
                    · {readCount} de {chapters.length} {chapters.length === 1 ? 'lido' : 'lidos'}
                  </span>
                )}
              </p>
            </div>
            {ctaTarget && (
              <Link
                to={ctaTarget}
                state={{ mangaTitle: data.title }}
                className="btn btn-primary btn-sm manga-chapters-start"
                data-testid="manga-read-start"
              >
                {ctaIcon} {ctaLabel}
              </Link>
            )}
          </div>

          {data.chaptersError && (
            <div className="manga-chapters-error" role="alert" data-testid="manga-chapters-error">
              <p>{data.chaptersError}</p>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void reloadChapters()}
                disabled={chaptersLoading}
                data-testid="manga-chapters-retry"
              >
                {chaptersLoading ? <Spinner size={14} /> : <RefreshCw size={14} />}
                {chaptersLoading ? 'Carregando...' : 'Tentar novamente'}
              </button>
            </div>
          )}

          {chapters.length > 0 && (
            <div className="manga-chapters-tools">
              <label className="manga-chapter-search">
                <Search size={15} />
                <input
                  type="search"
                  value={chapterQuery}
                  onChange={(e) => setChapterQuery(e.target.value)}
                  placeholder="Buscar capítulo..."
                  aria-label="Buscar capítulo"
                  data-testid="manga-chapter-search"
                />
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-sm manga-chapter-sort-btn"
                onClick={() => setChapterOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
                title="Alternar ordem dos capítulos"
                data-testid="manga-chapter-sort"
                data-order={chapterOrder}
              >
                <ArrowUpDown size={15} /> {chapterOrder === 'asc' ? 'Crescente' : 'Decrescente'}
              </button>
            </div>
          )}

          {chapters.length > 0 ? (
            visibleChapters.length > 0 ? (
              <div
                ref={chapterList.scrollRef}
                className={`manga-chapters-list ${chapterList.virtualized ? 'is-virtual' : ''}`}
                data-testid="manga-chapters"
                data-virtualized={chapterList.virtualized ? 'true' : 'false'}
                style={
                  chapterList.virtualized
                    ? { paddingTop: chapterList.paddingTop, paddingBottom: chapterList.paddingBottom }
                    : undefined
                }
              >
                {visibleChapters.slice(chapterList.startIndex, chapterList.endIndex).map((ch, sliceIndex) => {
                  const index = chapterList.startIndex + sliceIndex;
                  const meta = [ch.sourceName, ch.date, ch.scanlator].filter(Boolean).join(' · ');
                  const isRead = readSet.has(ch.id);
                  return (
                    <div className="manga-chapter-row" key={ch.id}>
                      <Link
                        to={chapterRoute(data.id, ch.id)}
                        state={{ mangaTitle: data.title }}
                        className={`manga-chapter-item ${isRead ? 'is-read' : ''}`}
                        data-testid="manga-chapter-item"
                        data-chapter-id={ch.id}
                        data-read={isRead ? 'true' : 'false'}
                        aria-label={`Ler ${ch.title}`}
                      >
                        <span className="manga-chapter-index" aria-hidden="true">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="manga-chapter-info">
                          <strong>{ch.title}</strong>
                          <small>{meta || 'Capítulo disponível para leitura'}</small>
                        </span>
                        <span className="manga-chapter-read">
                          {isRead ? (
                            <>
                              <CheckCircle2 size={16} /> Lido
                            </>
                          ) : (
                            <>
                              Ler <ChevronRight size={16} />
                            </>
                          )}
                        </span>
                      </Link>
                      <button
                        type="button"
                        className={`manga-chapter-read-toggle ${isRead ? 'is-read' : ''}`}
                        onClick={(e) => void handleToggleRead(ch, e)}
                        disabled={readBusyId === ch.id}
                        aria-pressed={isRead}
                        aria-label={isRead ? `Marcar ${ch.title} como não lido` : `Marcar ${ch.title} como lido`}
                        title={isRead ? 'Marcar como não lido' : 'Marcar como lido'}
                        data-testid="manga-chapter-read-toggle"
                        data-chapter-id={ch.id}
                      >
                        <CheckCircle2 size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="manga-chapters-empty" data-testid="manga-chapters-filter-empty">
                Nenhum capítulo encontrado para “{chapterQuery}”.
              </p>
            )
          ) : !data.chaptersError ? (
            <p className="manga-chapters-empty" data-testid="manga-chapters-empty">
              Nenhum capítulo publicado para este mangá no momento.
            </p>
          ) : null}
        </section>

        <aside className="anime-aside">
          <div className="info-card">
            <h3>
              <BookOpen size={18} /> Informações
            </h3>
            <dl className="info-list">
              <div>
                <dt>Autor</dt>
                <dd>{data.author || 'Não informado'}</dd>
              </div>
              <div>
                <dt>Ano</dt>
                <dd>{data.year ?? 'Não informado'}</dd>
              </div>
              <div>
                <dt>Fonte</dt>
                <dd>{data.sourceName || 'Não informada'}</dd>
              </div>
              <div>
                <dt>Gêneros</dt>
                <dd>{genres.length > 0 ? genres.join(', ') : 'Não informado'}</dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
