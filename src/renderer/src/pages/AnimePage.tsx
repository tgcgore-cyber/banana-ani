import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Calendar,
  Check,
  CheckCircle2,
  Clock3,
  Download,
  EyeOff,
  Film,
  Heart,
  Info,
  ListVideo,
  Play,
  Search,
  SkipForward,
  Star,
  Tv,
} from 'lucide-react';
import type { AnimeDetailResponse, DownloadItem, Episode, ProgressInput, Season, StreamQuality } from '@shared/types';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { formatDurationLabel, formatPercent, formatRating } from '../lib/format';
import { useVirtualGrid } from '../lib/virtual';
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

/** Normaliza texto para busca (sem acentos, minúsculas). */
function foldText(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function episodeMatchesQuery(ep: Episode, rawQuery: string): boolean {
  const q = foldText(rawQuery);
  if (!q) return true;
  if (/^\d+$/.test(q)) {
    return ep.number === Number(q) || String(ep.numberLabel).trim() === q;
  }
  const haystack = foldText(
    `${ep.numberLabel ?? ''} ${ep.number ?? ''} ep ${ep.number ?? ''} episodio ${ep.number ?? ''} ${ep.title ?? ''}`,
  );
  return haystack.includes(q);
}

function defaultDownloadQualityId(qualities: StreamQuality[], preferred: string): string {
  const direct = qualities.find((q) => q.id === preferred);
  if (direct) return direct.id;
  if (preferred === 'fhd' || preferred === 'mhd' || preferred === 'shd') {
    const wanted = preferred === 'fhd' ? 1080 : preferred === 'mhd' ? 720 : 480;
    const closest = [...qualities].sort(
      (a, b) => Math.abs((a.height ?? 0) - wanted) - Math.abs((b.height ?? 0) - wanted),
    )[0];
    if (closest) return closest.id;
  }
  return qualities[0]?.id ?? '';
}

export default function AnimePage() {
  const { animeId = '' } = useParams();
  const navigate = useNavigate();
  const {
    history,
    toggleFavorite,
    setEpisodeWatched,
    setEpisodesWatched,
    downloads,
    refreshDownloads,
    settings,
    showToast,
    mode,
  } = useApp();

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
  const [seasonBusy, setSeasonBusy] = useState(false);
  const [episodeQuery, setEpisodeQuery] = useState('');
  const [unwatchedOnly, setUnwatchedOnly] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  // Modal de download por episódio.
  const [downloadTarget, setDownloadTarget] = useState<Episode | null>(null);
  const [downloadQualities, setDownloadQualities] = useState<StreamQuality[]>([]);
  const [downloadQualityId, setDownloadQualityId] = useState('');
  const [downloadModalLoading, setDownloadModalLoading] = useState(false);
  const [downloadModalError, setDownloadModalError] = useState<string | null>(null);
  const [downloadStarting, setDownloadStarting] = useState(false);

  const loadSeq = useRef(0);
  const epSeq = useRef(0);
  const downloadSeq = useRef(0);
  const highlightTimer = useRef<number | null>(null);
  const pendingScrollIdRef = useRef<string | null>(null);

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

  // Limpa filtros/busca ao trocar de temporada ou anime.
  useEffect(() => {
    setEpisodeQuery('');
    setUnwatchedOnly(false);
    setHighlightId(null);
  }, [seasonId, animeId]);

  useEffect(() => {
    return () => {
      if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    };
  }, []);

  const details = data?.details;
  const seasons = data?.seasons ?? details?.seasons ?? [];

  const historyByEpisode = useMemo(() => {
    const map = new Map<string, (typeof history)[number]>();
    history.forEach((h) => map.set(h.episodeId, h));
    return map;
  }, [history]);

  const downloadByEpisode = useMemo(() => {
    const map = new Map<string, DownloadItem>();
    downloads.forEach((d) => map.set(d.episodeId, d));
    return map;
  }, [downloads]);

  const visibleEpisodes = useMemo(() => {
    return episodes.filter((ep) => {
      const watched = historyByEpisode.get(ep.id);
      const completed = !!watched && watched.percentage >= 0.95;
      if (unwatchedOnly && completed) return false;
      return episodeMatchesQuery(ep, episodeQuery);
    });
  }, [episodes, episodeQuery, unwatchedOnly, historyByEpisode]);

  // Próximo não assistido: primeiro episódio não concluído na ordem atual da temporada.
  const nextUnwatched = useMemo(() => {
    return episodes.find((ep) => {
      const watched = historyByEpisode.get(ep.id);
      return !(watched && watched.percentage >= 0.95);
    }) ?? null;
  }, [episodes, historyByEpisode]);

  const grid = useVirtualGrid({
    itemCount: visibleEpisodes.length,
    minColumnWidth: 212,
    gap: 12,
    estimateRowHeight: (w) => Math.round((w * 9) / 16) + 55,
    threshold: 40,
  });

  const flashHighlight = useCallback((id: string) => {
    setHighlightId(id);
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => {
      highlightTimer.current = null;
      setHighlightId((prev) => (prev === id ? null : prev));
    }, 2600);
  }, []);

  const handleGoNextUnwatched = () => {
    if (!nextUnwatched) {
      showToast('Todos os episódios desta temporada já foram assistidos.', 'info');
      return;
    }
    const idx = visibleEpisodes.findIndex((ep) => ep.id === nextUnwatched.id);
    if (idx < 0) {
      // O episódio está oculto pelos filtros: limpa e rola depois de renderizar.
      pendingScrollIdRef.current = nextUnwatched.id;
      setEpisodeQuery('');
      setUnwatchedOnly(false);
      return;
    }
    grid.scrollToIndex(idx, { block: 'center' });
    flashHighlight(nextUnwatched.id);
  };

  // Rola até o episódio pendente depois que os filtros são limpos.
  useEffect(() => {
    const id = pendingScrollIdRef.current;
    if (!id) return;
    const idx = visibleEpisodes.findIndex((ep) => ep.id === id);
    if (idx < 0) return;
    pendingScrollIdRef.current = null;
    const timer = window.setTimeout(() => {
      grid.scrollToIndex(idx, { block: 'center' });
      flashHighlight(id);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [visibleEpisodes, grid.scrollToIndex, flashHighlight]);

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

  const makeProgressInput = (ep: Episode, seasonList: Season[], activeSeasonId: string): ProgressInput | null => {
    if (!details) return null;
    const season = seasonList.find((s) => s.id === (ep.seasonId ?? activeSeasonId));
    return {
      animeId: details.id,
      animeTitle: details.title,
      animeCover: details.cover,
      episodeId: ep.id,
      seasonId: ep.seasonId ?? activeSeasonId,
      seasonName: season?.name,
      episodeNumber: ep.numberLabel || String(ep.number),
      episodeTitle: ep.title,
      thumbnail: ep.thumbnail || details.banner || details.cover || undefined,
      position: 1,
      duration: 1,
    };
  };

  const handleToggleWatched = async (ep: Episode, completed: boolean) => {
    if (!details || watchBusyId) return;
    const input = makeProgressInput(ep, seasons, seasonId);
    if (!input) return;
    setWatchBusyId(ep.id);
    try {
      await setEpisodeWatched(input, !completed);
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

  const completedInSeason = useMemo(
    () =>
      episodes.filter((ep) => {
        const h = historyByEpisode.get(ep.id);
        return !!h && h.percentage >= 0.95;
      }).length,
    [episodes, historyByEpisode],
  );
  const allSeasonWatched = episodes.length > 0 && completedInSeason === episodes.length;

  const handleSeasonWatched = async () => {
    if (!details || !episodes.length || seasonBusy) return;
    const markWatched = !allSeasonWatched;
    const inputs = episodes
      .map((ep) => makeProgressInput(ep, seasons, seasonId))
      .filter((input): input is ProgressInput => !!input);
    if (!inputs.length) return;
    setSeasonBusy(true);
    try {
      await setEpisodesWatched(inputs, markWatched);
      showToast(
        markWatched
          ? `Temporada inteira marcada como assistida (${inputs.length} ${inputs.length === 1 ? 'episódio' : 'episódios'}).`
          : 'Temporada inteira desmarcada.',
        'success',
      );
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível atualizar a temporada.'), 'error');
    } finally {
      setSeasonBusy(false);
    }
  };

  const closeDownloadModal = useCallback(() => {
    if (downloadStarting) return;
    downloadSeq.current += 1;
    setDownloadTarget(null);
    setDownloadQualities([]);
    setDownloadQualityId('');
    setDownloadModalError(null);
    setDownloadModalLoading(false);
  }, [downloadStarting]);

  const openDownloadModal = useCallback(
    async (ep: Episode) => {
      if (!details) return;
      const existing = downloadByEpisode.get(ep.id);
      if (existing && existing.status !== 'error') {
        navigate('/downloads');
        return;
      }
      const seq = ++downloadSeq.current;
      setDownloadTarget(ep);
      setDownloadQualities([]);
      setDownloadQualityId('');
      setDownloadModalError(null);
      setDownloadModalLoading(true);
      try {
        const stream = await api().getStream({ animeId: details.id, episodeId: ep.id });
        if (seq !== downloadSeq.current) return;
        if (stream.unavailable || !stream.qualities.length) {
          setDownloadModalError(stream.message || 'Este episódio não está disponível para download.');
          return;
        }
        setDownloadQualities(stream.qualities);
        const preferred = stream.prefs?.quality ?? settings.defaultQuality;
        setDownloadQualityId(defaultDownloadQualityId(stream.qualities, preferred));
      } catch (err) {
        if (seq !== downloadSeq.current) return;
        setDownloadModalError(errMsg(err, 'Não foi possível consultar as qualidades deste episódio.'));
      } finally {
        if (seq === downloadSeq.current) setDownloadModalLoading(false);
      }
    },
    [details, downloadByEpisode, navigate, settings.defaultQuality],
  );

  useEffect(() => {
    if (!downloadTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDownloadModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [downloadTarget, closeDownloadModal]);

  const confirmDownload = async () => {
    if (!details || !downloadTarget || !downloadQualityId || downloadStarting) return;
    setDownloadStarting(true);
    setDownloadModalError(null);
    try {
      await api().startDownload({
        animeId: details.id,
        episodeId: downloadTarget.id,
        qualityId: downloadQualityId,
      });
      await refreshDownloads();
      showToast(
        `Download do episódio ${downloadTarget.numberLabel || downloadTarget.number} adicionado à fila.`,
        'success',
      );
      setDownloadStarting(false);
      closeDownloadModal();
    } catch (err) {
      setDownloadModalError(errMsg(err, 'Não foi possível iniciar o download.'));
      setDownloadStarting(false);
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

  const filtered = episodeQuery.trim().length > 0 || unwatchedOnly;
  const renderedEpisodes = visibleEpisodes.slice(grid.startIndex, grid.endIndex);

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
                    ? filtered
                      ? `${visibleEpisodes.length} de ${episodes.length} ${episodes.length === 1 ? 'episódio' : 'episódios'} nesta temporada`
                      : `${episodes.length} ${episodes.length === 1 ? 'episódio disponível' : 'episódios disponíveis'} nesta temporada`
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

            {!epLoading && !epError && episodes.length > 0 && (
              <div className="episodes-toolbar" data-testid="episodes-toolbar">
                <label className="episodes-search">
                  <Search size={15} />
                  <input
                    type="search"
                    value={episodeQuery}
                    onChange={(e) => setEpisodeQuery(e.target.value)}
                    placeholder="Buscar episódio por número ou título..."
                    aria-label="Buscar episódio por número ou título"
                    data-testid="episode-search"
                  />
                </label>
                <div className="episodes-toolbar-actions">
                  <button
                    type="button"
                    className={`btn btn-glass btn-sm episodes-filter-toggle ${unwatchedOnly ? 'is-active' : ''}`}
                    aria-pressed={unwatchedOnly}
                    onClick={() => setUnwatchedOnly((v) => !v)}
                    title="Mostrar apenas episódios não assistidos"
                    data-testid="episode-filter-unwatched"
                  >
                    <EyeOff size={15} /> Não assistidos
                  </button>
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    onClick={handleGoNextUnwatched}
                    disabled={!nextUnwatched}
                    title={
                      nextUnwatched
                        ? `Ir para o próximo episódio não assistido (Ep. ${nextUnwatched.numberLabel || nextUnwatched.number})`
                        : 'Todos os episódios já foram assistidos'
                    }
                    data-testid="episode-next-unwatched"
                  >
                    <SkipForward size={15} /> Próximo não assistido
                  </button>
                  <button
                    type="button"
                    className={`btn btn-glass btn-sm season-watched-btn ${allSeasonWatched ? 'is-done' : ''}`}
                    onClick={() => void handleSeasonWatched()}
                    disabled={seasonBusy}
                    title={
                      allSeasonWatched
                        ? 'Desmarcar todos os episódios desta temporada'
                        : 'Marcar temporada inteira como assistida'
                    }
                    aria-label={
                      allSeasonWatched
                        ? 'Desmarcar temporada inteira'
                        : 'Marcar temporada inteira como assistida'
                    }
                    data-testid="season-mark-watched"
                  >
                    {seasonBusy ? <Spinner size={14} /> : <CheckCircle2 size={15} />}
                    {allSeasonWatched ? 'Desmarcar temporada' : 'Marcar temporada inteira'}
                  </button>
                </div>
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

          {!epLoading && !epError && episodes.length > 0 && visibleEpisodes.length === 0 && (
            <div className="episodes-filter-empty" role="status" data-testid="episodes-filter-empty">
              <p>Nenhum episódio encontrado com os filtros atuais.</p>
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => {
                  setEpisodeQuery('');
                  setUnwatchedOnly(false);
                }}
                data-testid="episodes-filter-clear"
              >
                Limpar filtros
              </button>
            </div>
          )}

          {!epLoading && !epError && visibleEpisodes.length > 0 && (
            <div
              ref={grid.containerRef}
              className={`episodes-grid ${grid.virtualized ? 'is-virtual' : ''}`}
              data-testid="episodes-list"
              data-virtualized={grid.virtualized ? 'true' : 'false'}
              style={
                grid.virtualized
                  ? { paddingTop: grid.paddingTop, paddingBottom: grid.paddingBottom }
                  : undefined
              }
            >
              {renderedEpisodes.map((ep) => {
                const watched = historyByEpisode.get(ep.id);
                const completed = !!watched && watched.percentage >= 0.95;
                const partial = !!watched && watched.percentage > 0.004 && watched.percentage < 0.95;
                const dl = downloadByEpisode.get(ep.id);
                const dlCompleted = dl?.status === 'completed';
                const dlActive =
                  !!dl && (dl.status === 'queued' || dl.status === 'downloading' || dl.status === 'processing');
                const dlError = dl?.status === 'error';
                const downloadTitle = dlCompleted
                  ? 'Disponível offline — gerenciar downloads'
                  : dlActive
                    ? `Baixando ${Math.round(dl!.progress)}% — abrir downloads`
                    : dlError
                      ? 'Download falhou — tentar novamente'
                      : 'Baixar episódio para assistir offline';
                return (
                  <div
                    className={`episode-card-wrap ${highlightId === ep.id ? 'is-highlight' : ''}`}
                    key={ep.id}
                    data-episode-wrap={ep.id}
                  >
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
                          {dlCompleted && (
                            <span className="badge badge-offline" data-testid={`episode-offline-${ep.id}`}>
                              <Download size={11} /> Offline
                            </span>
                          )}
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
                    <button
                      type="button"
                      className={`episode-download-toggle ${dlCompleted ? 'is-done' : dlActive ? 'is-active' : dlError ? 'is-error' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void openDownloadModal(ep);
                      }}
                      style={dlActive ? ({ ['--dl-progress' as any]: `${Math.min(100, Math.max(0, dl!.progress))}%` }) : undefined}
                      aria-label={downloadTitle}
                      title={downloadTitle}
                      data-testid={`episode-download-${ep.id}`}
                      data-status={dl?.status ?? 'none'}
                    >
                      {dlError ? <AlertTriangle size={15} /> : dlActive ? <Download size={15} /> : <Download size={15} />}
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

      {downloadTarget &&
        createPortal(
          <div
            className="modal-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeDownloadModal();
            }}
          >
            <div className="modal-card download-modal" role="dialog" aria-modal="true" aria-label="Baixar episódio" data-testid="download-modal">
              <h3>Baixar episódio</h3>
              <p>
                {details.title} · Ep. {downloadTarget.numberLabel || downloadTarget.number}
                {downloadTarget.title ? ` — ${downloadTarget.title}` : ''}
              </p>

              {downloadModalLoading && (
                <div className="panel-loading" role="status">
                  <Spinner size={18} label="Consultando qualidades..." />
                </div>
              )}

              {!downloadModalLoading && downloadQualities.length > 0 && (
                <>
                  <div className="download-quality-list" role="radiogroup" aria-label="Qualidade do download">
                    {downloadQualities.map((q) => {
                      const active = downloadQualityId === q.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`download-quality-option ${active ? 'is-active' : ''}`}
                          onClick={() => setDownloadQualityId(q.id)}
                          data-testid={`download-quality-${q.id}`}
                        >
                          <span>{q.label}</span>
                          {q.height && !/\d+\s*p/i.test(q.label) ? <small>{q.height}p</small> : null}
                          {active && <Check size={16} />}
                        </button>
                      );
                    })}
                  </div>
                  <p className="panel-hint">
                    O download roda em segundo plano. Quando terminar, o episódio aparece em Downloads e pode ser
                    assistido sem internet.
                  </p>
                </>
              )}

              {downloadModalError && (
                <p className="download-modal-error" role="alert" data-testid="download-modal-error">
                  {downloadModalError}
                </p>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={closeDownloadModal}
                  disabled={downloadStarting}
                  data-testid="download-modal-cancel"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void confirmDownload()}
                  disabled={
                    downloadStarting ||
                    downloadModalLoading ||
                    !downloadQualityId ||
                    downloadQualities.length === 0
                  }
                  data-testid="download-modal-confirm"
                >
                  {downloadStarting ? <Spinner size={15} /> : <Download size={15} />}
                  {downloadStarting ? 'Iniciando...' : 'Baixar'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
