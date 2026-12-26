import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  Clock3,
  Film,
  Heart,
  Info,
  ListVideo,
  Play,
  Star,
  Tv,
} from 'lucide-react';
import type { AnimeDetailResponse, Episode } from '@shared/types';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { formatDate, formatDurationLabel, formatPercent, formatRating } from '../lib/format';
import { AnimeCard } from '../components/cards';
import { EmptyState, ErrorState, InfoPill, LazyImage, Skeleton, Spinner } from '../components/ui';

function EpisodeSkeleton() {
  return (
    <div className="episodes-grid" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, i) => (
        <div className="episode-card is-skeleton" key={i}>
          <Skeleton height="100%" radius={0} style={{ aspectRatio: '16 / 9', display: 'block' }} />
          <div className="episode-card-body">
            <Skeleton width="35%" height={12} />
            <Skeleton width="88%" height={16} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function AnimePage() {
  const { animeId = '' } = useParams();
  const navigate = useNavigate();
  const { history, toggleFavorite, setEpisodeWatched, showToast, mode } = useApp();

  const [data, setData] = useState<AnimeDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seasonId, setSeasonId] = useState('');
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [epLoading, setEpLoading] = useState(false);
  const [epError, setEpError] = useState<string | null>(null);
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [favBusy, setFavBusy] = useState(false);
  const [watchBusyId, setWatchBusyId] = useState<string | null>(null);
  const loadSeq = useRef(0);
  const epSeq = useRef(0);

  const loadAnime = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setError(null);
    setData(null);
    setEpisodes([]);
    try {
      const res = await api().getAnime(animeId);
      if (seq !== loadSeq.current) return;
      setData(res);
      const firstSeason = res.seasons[0]?.id ?? res.details.seasons[0]?.id ?? '';
      setSeasonId(firstSeason);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(errMsg(err, 'Não foi possível carregar os detalhes deste anime.'));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [animeId]);

  useEffect(() => {
    void loadAnime();
  }, [loadAnime, mode]);

  const loadEpisodes = useCallback(async () => {
    if (!data || !seasonId) {
      setEpisodes([]);
      return;
    }
    const seq = ++epSeq.current;
    setEpLoading(true);
    setEpError(null);
    try {
      const res = await api().getEpisodes({ animeId: data.details.id, seasonId, order });
      if (seq !== epSeq.current) return;
      setEpisodes(res.episodes);
    } catch (err) {
      if (seq !== epSeq.current) return;
      setEpError(errMsg(err, 'Não foi possível carregar os episódios desta temporada.'));
      setEpisodes([]);
    } finally {
      if (seq === epSeq.current) setEpLoading(false);
    }
  }, [data, seasonId, order]);

  useEffect(() => {
    void loadEpisodes();
  }, [loadEpisodes]);

  const details = data?.details;
  const seasons = data?.seasons ?? details?.seasons ?? [];

  const historyByEpisode = useMemo(() => {
    const map = new Map<string, (typeof history)[number]>();
    history.forEach((h) => map.set(h.episodeId, h));
    return map;
  }, [history]);

  const resumeEntry = useMemo(() => {
    return history.find((h) => h.animeId === animeId && h.percentage > 0.004 && h.percentage < 0.95);
  }, [history, animeId]);

  const firstEpisode = useMemo(() => {
    if (!episodes.length) return null;
    return [...episodes].sort((a, b) => a.number - b.number)[0];
  }, [episodes]);

  const playTarget = resumeEntry
    ? {
        episodeId: resumeEntry.episodeId,
        seasonId: resumeEntry.seasonId,
        label: `Continuar Ep. ${resumeEntry.episodeNumber || ''}`.trim(),
        position: resumeEntry.position,
        percentage: resumeEntry.percentage,
      }
    : firstEpisode
      ? {
          episodeId: firstEpisode.id,
          seasonId: firstEpisode.seasonId ?? seasonId,
          label: 'Assistir agora',
          position: 0,
          percentage: 0,
        }
      : null;

  const handleFavorite = async () => {
    if (!details || favBusy) return;
    setFavBusy(true);
    try {
      const favorited = await toggleFavorite(details.id);
      setData((prev) => (prev ? { ...prev, details: { ...prev.details, favorited } } : prev));
      showToast(favorited ? `“${details.title}” foi adicionado aos favoritos.` : `“${details.title}” foi removido dos favoritos.`, 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível atualizar os favoritos.'), 'error');
    } finally {
      setFavBusy(false);
    }
  };

  const handleToggleWatched = async (ep: Episode, completed: boolean) => {
    if (!details || watchBusyId) return;
    setWatchBusyId(ep.id);
    const season = seasons.find((s) => s.id === (ep.seasonId ?? seasonId));
    try {
      await setEpisodeWatched(
        {
          animeId: details.id,
          animeTitle: details.title,
          animeCover: details.cover,
          episodeId: ep.id,
          seasonId: ep.seasonId ?? seasonId,
          seasonName: season?.name,
          episodeNumber: ep.numberLabel || String(ep.number),
          episodeTitle: ep.title,
          thumbnail: ep.thumbnail || details.banner || details.cover || undefined,
          position: 1,
          duration: 1,
        },
        !completed,
      );
      showToast(
        completed ? 'Episódio marcado como não assistido.' : 'Episódio marcado como assistido.',
        'success',
      );
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível atualizar o episódio.'), 'error');
    } finally {
      setWatchBusyId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="page anime-page" data-testid="anime-page">
        <div className="anime-hero anime-hero-skeleton" aria-hidden="true">
          <Skeleton width="100%" height="100%" radius={0} style={{ position: 'absolute', inset: 0 }} />
          <div className="anime-hero-inner">
            <Skeleton width={220} height={330} radius={18} />
            <div style={{ flex: 1, minWidth: 260 }}>
              <Skeleton width={120} height={14} />
              <Skeleton width="62%" height={44} style={{ marginTop: 18 }} />
              <Skeleton width="40%" height={16} style={{ marginTop: 16 }} />
              <Skeleton width="92%" height={16} style={{ marginTop: 26 }} />
              <Skeleton width="86%" height={16} style={{ marginTop: 10 }} />
              <Skeleton width="70%" height={16} style={{ marginTop: 10 }} />
              <Skeleton width={220} height={46} radius={14} style={{ marginTop: 28 }} />
            </div>
          </div>
        </div>
        <div className="anime-layout">
          <div>
            <Skeleton width={180} height={26} style={{ marginBottom: 18 }} />
            <div className="episodes-grid">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} height={190} radius={16} />
              ))}
            </div>
          </div>
          <Skeleton height={340} radius={20} />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page anime-page" data-testid="anime-page">
        <div className="anime-error-top">
          <Link to="/catalogo" className="btn btn-ghost btn-sm">
            <ArrowLeft size={16} /> Voltar ao catálogo
          </Link>
        </div>
        <ErrorState message={error} onRetry={() => void loadAnime()} />
      </div>
    );
  }

  if (!details) return null;

  const bannerSrc = details.banner || details.cover;
  const watchedIds = new Set(
    history.filter((h) => h.animeId === details.id && h.percentage >= 0.95).map((h) => h.episodeId),
  );
  const watchedCount = watchedIds.size;
  const totalEpisodes = Math.max(details.episodeCount || 0, watchedCount, episodes.length);
  const infoItems: { label: string; value: React.ReactNode }[] = [
    { label: 'Ano', value: details.year ?? 'Não informado' },
    { label: 'Temporadas', value: seasons.length || details.seasons.length || '—' },
    { label: 'Episódios', value: details.episodeCount ? `${details.episodeCount} no total` : '—' },
    { label: 'Classificação', value: details.parentalRating ? `${details.parentalRating} anos` : 'Não informada' },
    { label: 'Exibição', value: details.releaseDay || 'Não informado' },
    { label: 'Lançamento', value: details.date || details.year || 'Não informado' },
  ];

  const goPlayer = (episodeId: string) => {
    navigate(`/assistir/${episodeId}?anime=${encodeURIComponent(details.id)}`, {
      state: { animeId: details.id, seasonId, animeTitle: details.title },
    });
  };

  return (
    <div className="page anime-page" data-testid="anime-page">
      <div className="anime-topline">
        <Link to="/catalogo" className="btn btn-ghost btn-sm" data-testid="anime-back">
          <ArrowLeft size={16} /> Catálogo
        </Link>
      </div>

      <section className="anime-hero">
        <div className="anime-hero-bg" aria-hidden="true">
          <LazyImage src={bannerSrc} alt="" />
        </div>
        <div className="anime-hero-shade" aria-hidden="true" />
        <div className="anime-hero-inner">
          <div className="anime-poster">
            <LazyImage src={details.cover} alt={`Capa de ${details.title}`} />
            {details.dubbed && <span className="badge badge-dub anime-poster-dub">DUB</span>}
          </div>

          <div className="anime-hero-info">
            <div className="anime-badges">
              {details.badge && <span className="badge badge-accent">{details.badge}</span>}
              {details.year && <InfoPill>{details.year}</InfoPill>}
              {details.parentalRating && <InfoPill tone="warn">{details.parentalRating} anos</InfoPill>}
              {details.dubbed && <InfoPill tone="success">Dublado</InfoPill>}
            </div>

            <h1 className="anime-title" data-testid="anime-title">
              {details.title}
            </h1>

            <div className="anime-meta">
              {details.rating !== undefined && (
                <span className="anime-rating">
                  <Star size={16} fill="currentColor" /> {formatRating(details.rating)}
                </span>
              )}
              {details.episodeCount ? (
                <span>
                  <Tv size={15} /> {details.episodeCount} episódios
                </span>
              ) : null}
              {details.releaseDay && (
                <span>
                  <Calendar size={15} /> {details.releaseDay}
                </span>
              )}
              {seasons.length > 0 && (
                <span>
                  <Film size={15} /> {seasons.length} {seasons.length === 1 ? 'temporada' : 'temporadas'}
                </span>
              )}
              {totalEpisodes > 0 && (
                <span
                  className="anime-progress-meta"
                  data-testid="anime-progress-meta"
                  title="Episódios marcados como assistidos"
                >
                  <CheckCircle2 size={15} /> {watchedCount} de {totalEpisodes} assistidos
                </span>
              )}
            </div>

            {details.genres.length > 0 && (
              <div className="anime-genres" data-testid="anime-genres">
                {details.genres.map((g) => (
                  <Link key={g} to={`/catalogo?cat=${encodeURIComponent(g)}`} className="genre-chip">
                    {g}
                  </Link>
                ))}
              </div>
            )}

            <p className="anime-synopsis" data-testid="anime-synopsis">
              {details.synopsis || 'Sinopse não disponível.'}
            </p>

            <div className="anime-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                disabled={!playTarget}
                onClick={() => playTarget && goPlayer(playTarget.episodeId)}
                data-testid="anime-play"
                title={playTarget ? playTarget.label : 'Nenhum episódio disponível'}
              >
                <Play size={19} fill="currentColor" />
                {playTarget
                  ? playTarget.position > 0
                    ? `${playTarget.label} • ${formatPercent(playTarget.percentage)}`
                    : playTarget.label
                  : epLoading
                    ? 'Carregando episódios...'
                    : 'Sem episódios disponíveis'}
              </button>
              <button
                type="button"
                className={`btn btn-fav btn-lg ${details.favorited ? 'is-active' : ''}`}
                onClick={() => void handleFavorite()}
                disabled={favBusy}
                aria-pressed={details.favorited}
                data-testid="anime-favorite"
              >
                {favBusy ? <Spinner size={18} /> : <Heart size={19} fill={details.favorited ? 'currentColor' : 'none'} />}
                {details.favorited ? 'Nos favoritos' : 'Favoritar'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="anime-layout">
        <section className="anime-episodes" aria-label="Episódios">
          <div className="episodes-header">
            <div className="episodes-heading">
              <h2>
                <ListVideo size={21} /> Episódios
              </h2>
              <p>
                {epLoading
                  ? 'Carregando episódios...'
                  : episodes.length
                    ? `${episodes.length} ${episodes.length === 1 ? 'episódio disponível' : 'episódios disponíveis'} nesta temporada`
                    : 'Selecione uma temporada para ver os episódios'}
              </p>
            </div>

            {seasons.length > 0 && (
              <div className="season-picker" data-testid="season-picker">
                <div className="season-picker-head">
                  <span className="season-picker-label">
                    <Film size={14} /> {seasons.length > 1 ? 'Escolha a temporada' : 'Temporada'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm episodes-order"
                    onClick={() => setOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
                    data-testid="episode-order"
                    title="Alternar ordem dos episódios"
                    aria-label={`Ordenar episódios em ordem ${order === 'asc' ? 'decrescente' : 'crescente'}`}
                  >
                    <ArrowUpDown size={15} /> Ordem: {order === 'asc' ? 'crescente' : 'decrescente'}
                  </button>
                </div>

                {seasons.length > 1 ? (
                  <div className="season-tabs" role="tablist" aria-label="Temporadas" data-testid="season-tabs">
                    {seasons.map((s, i) => (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={seasonId === s.id}
                        className={`season-tab ${seasonId === s.id ? 'is-active' : ''}`}
                        onClick={() => setSeasonId(s.id)}
                        data-testid={`season-tab-${i}`}
                        data-season-id={s.id}
                        title={s.name}
                      >
                        <span className="season-tab-index" aria-hidden="true">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span className="season-tab-name">{s.name}</span>
                        {s.dubbed && <span className="badge badge-dub">DUB</span>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="season-single" data-testid="season-single">
                    <span className="season-tab-index" aria-hidden="true">
                      01
                    </span>
                    <span className="season-single-name">{seasons[0].name}</span>
                    {seasons[0].dubbed && <span className="badge badge-dub">DUB</span>}
                  </div>
                )}
              </div>
            )}
          </div>

          {epLoading && <EpisodeSkeleton />}

          {!epLoading && epError && <ErrorState message={epError} onRetry={() => void loadEpisodes()} />}

          {!epLoading && !epError && episodes.length === 0 && (
            <EmptyState
              icon={<ListVideo size={30} />}
              title="Nenhum episódio disponível"
              description="Esta temporada ainda não tem episódios cadastrados. Tente outra temporada ou volte mais tarde."
            />
          )}

          {!epLoading && !epError && episodes.length > 0 && (
            <div className="episodes-grid" data-testid="episodes-list">
              {episodes.map((ep) => {
                const watched = historyByEpisode.get(ep.id);
                const completed = !!watched && watched.percentage >= 0.95;
                const partial = !!watched && watched.percentage > 0.004 && watched.percentage < 0.95;
                return (
                  <div className="episode-card-wrap" key={ep.id}>
                    <button
                      type="button"
                      className={`episode-card ${completed ? 'is-watched' : ''} ${partial ? 'is-partial' : ''}`}
                      onClick={() => goPlayer(ep.id)}
                      data-testid={`episode-item-${ep.id}`}
                      data-episode-id={ep.id}
                      aria-label={`Assistir episódio ${ep.numberLabel}: ${ep.title}`}
                    >
                    <div className="episode-thumb">
                      <LazyImage src={ep.thumbnail || details.banner || details.cover} alt="" />
                      <div className="episode-thumb-shade" />
                      <span className="badge badge-dark episode-num">EP {ep.numberLabel}</span>
                      <div className="episode-badges">
                        {ep.dubbed && <span className="badge badge-dub">DUB</span>}
                        {completed && (
                          <span className="badge badge-done">
                            <CheckCircle2 size={12} /> Assistido
                          </span>
                        )}
                      </div>
                      <span className="play-bubble episode-play">
                        <Play size={19} fill="currentColor" />
                      </span>
                      {ep.durationMinutes > 0 && (
                        <span className="episode-duration">
                          <Clock3 size={12} /> {formatDurationLabel(ep.durationMinutes)}
                        </span>
                      )}
                      {partial && (
                        <div className="episode-progress" aria-hidden="true">
                          <span style={{ width: `${Math.max(4, watched!.percentage * 100)}%` }} />
                        </div>
                      )}
                    </div>
                    <div className="episode-card-body">
                      <span className="episode-card-eyebrow">
                        Episódio {ep.numberLabel}
                        {partial ? ` • ${formatPercent(watched!.percentage)} assistido` : ''}
                      </span>
                      <h3 title={ep.title}>{ep.title}</h3>
                    </div>
                    </button>
                    <button
                      type="button"
                      className={`episode-watch-toggle ${completed ? 'is-on' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleWatched(ep, completed);
                      }}
                      disabled={watchBusyId === ep.id}
                      aria-pressed={completed}
                      aria-label={
                        completed
                          ? `Marcar episódio ${ep.numberLabel} como não assistido`
                          : `Marcar episódio ${ep.numberLabel} como assistido`
                      }
                      title={completed ? 'Marcar como não assistido' : 'Marcar como assistido'}
                      data-testid={`episode-watch-toggle-${ep.id}`}
                    >
                      <CheckCircle2 size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <aside className="anime-aside">
          <div className="info-card">
            <h3>
              <Info size={18} /> Sobre este anime
            </h3>
            <p className="anime-synopsis-full" data-testid="anime-synopsis-full">
              {details.synopsis || 'Sinopse não disponível.'}
            </p>
          </div>

          <div className="info-card">
            <h3>
              <Film size={18} /> Informações
            </h3>
            <dl className="info-list">
              {infoItems.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          {details.genres.length > 0 && (
            <div className="info-card">
              <h3>Gêneros</h3>
              <div className="genre-cloud">
                {details.genres.map((g) => (
                  <Link key={g} to={`/catalogo?cat=${encodeURIComponent(g)}`} className="genre-chip">
                    {g}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {data.related && data.related.length > 0 && (
        <section className="anime-related" data-testid="anime-related" aria-label="Animes relacionados">
          <div className="row-heading">
            <h2>Relacionados</h2>
            <span className="row-sub">Do mesmo gênero</span>
          </div>
          <div className="anime-related-grid">
            {data.related.map((item) => (
              <AnimeCard key={item.id} anime={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
