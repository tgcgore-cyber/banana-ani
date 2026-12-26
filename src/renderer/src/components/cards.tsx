import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, Heart, Info, Play, Star } from 'lucide-react';
import type { AnimeCard as AnimeCardType, ContinueItem, MangaCard as MangaCardType, NewEpisodeItem, SpotlightItem } from '@shared/types';
import { highlightParts } from '@shared/highlight';
import { formatPercent, formatRating, formatRemaining } from '../lib/format';
import { useApp } from '../state/AppContext';
import { LazyImage } from './ui';

function MarkedText({ text, query }: { text: string; query?: string }) {
  if (!query) return <>{text}</>;
  const parts = highlightParts(text, query);
  if (parts.length <= 1 && !parts[0]?.hit) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          <mark key={i} className="search-hit">
            {part.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{part.text}</React.Fragment>
        ),
      )}
    </>
  );
}

export function AnimeCard({
  anime,
  onRemove,
  removeTitle = 'Remover dos favoritos',
  highlight,
}: {
  anime: AnimeCardType;
  onRemove?: () => void;
  removeTitle?: string;
  highlight?: string;
}) {
  return (
    <Link to={`/anime/${anime.id}`} className="anime-card" data-anime-id={anime.id} aria-label={`${anime.title} — ver detalhes`}>
      <div className="anime-card-poster">
        <LazyImage src={anime.cover} alt={`Capa de ${anime.title}`} />
        <div className="anime-card-shade" />
        <div className="anime-card-badges">
          {anime.badge && <span className="badge badge-accent">{anime.badge}</span>}
          {anime.dubbed && <span className="badge badge-dub">DUB</span>}
        </div>
        {onRemove && (
          <button
            type="button"
            className="card-remove-btn"
            title={removeTitle}
            aria-label={`${removeTitle}: ${anime.title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onRemove();
            }}
          >
            <Heart size={16} fill="currentColor" />
          </button>
        )}
        {anime.rating !== undefined && (
          <span className="anime-card-rating">
            <Star size={12} fill="currentColor" /> {formatRating(anime.rating)}
          </span>
        )}
        <div className="anime-card-hover">
          <span className="play-bubble">
            <Play size={20} fill="currentColor" />
          </span>
          <span>Ver detalhes</span>
        </div>
      </div>
      <div className="anime-card-info">
        <h3 title={anime.title}>
          <MarkedText text={anime.title} query={highlight} />
        </h3>
        <p>
          {[anime.year, anime.genres?.slice(0, 2).join(' · '), anime.episodeCount ? `${anime.episodeCount} eps` : null].filter(Boolean).join(' • ') || 'Anime'}
        </p>
      </div>
    </Link>
  );
}

export function CardRow({
  title,
  subtitle,
  items,
  onRemoveItem,
  moreTo,
  testId,
  highlight,
}: {
  title: string;
  subtitle?: string;
  items: AnimeCardType[];
  onRemoveItem?: (animeId: string) => void;
  moreTo?: string;
  testId?: string;
  highlight?: string;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const { settings } = useApp();

  const updateArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 8);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    updateArrows();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateArrows);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items, updateArrows]);

  const scroll = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(360, el.clientWidth * 0.82), behavior: settings.reduceMotion ? 'auto' : 'smooth' });
  };

  if (!items.length) return null;
  return (
    <section className="row-section" data-testid={testId}>
      <div className="row-header">
        <div className="row-heading">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="row-actions">
          {moreTo && (
            <Link to={moreTo} className="text-link">
              Ver tudo <ChevronRight size={15} />
            </Link>
          )}
          <button type="button" className="icon-btn row-arrow" onClick={() => scroll(-1)} disabled={!canLeft} aria-label={`Rolar ${title} para a esquerda`}>
            <ChevronLeft size={20} />
          </button>
          <button type="button" className="icon-btn row-arrow" onClick={() => scroll(1)} disabled={!canRight} aria-label={`Rolar ${title} para a direita`}>
            <ChevronRight size={20} />
          </button>
        </div>
      </div>
      <div className="row-scroller" ref={scrollerRef} onScroll={updateArrows}>
        {items.map((item) => (
          <div className="row-item" key={item.id}>
            <AnimeCard
              anime={item}
              highlight={highlight}
              onRemove={onRemoveItem ? () => onRemoveItem(item.id) : undefined}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

function seasonTag(seasonName?: string): string {
  const m = /(\d+)/.exec(seasonName ?? '');
  return m ? `T${m[1]}` : '';
}

export function ContinueCard({ item, onRemove, testId }: { item: ContinueItem; onRemove?: (episodeId: string, animeId?: string) => void; testId?: string }) {
  const tag = seasonTag(item.seasonName);
  const progress = Math.min(1, Math.max(0, item.progress));
  return (
    <div className="landscape-card" data-testid={testId}>
      <Link
        to={`/assistir/${item.episodeId}?anime=${encodeURIComponent(item.animeId)}`}
        state={{ animeId: item.animeId, seasonId: item.seasonId, animeTitle: item.animeTitle }}
        className="landscape-link"
      >
        <div className="landscape-thumb">
          <LazyImage src={item.thumbnail || item.animeCover} alt={`Episódio ${item.episodeNumber} de ${item.animeTitle}`} />
          <div className="landscape-shade" />
          <span className="badge badge-dark">
            {tag ? `${tag} • ` : ''}EP {item.episodeNumber}
          </span>
          {item.completed ? (
            <span className="badge badge-done">
              <Check size={12} /> Concluído
            </span>
          ) : null}
          <span className="play-bubble landscape-play">
            <Play size={20} fill="currentColor" />
          </span>
          <div className="landscape-progress" aria-hidden="true">
            <span style={{ width: `${Math.max(progress * 100, progress > 0 ? 3 : 0)}%` }} />
          </div>
        </div>
        <div className="landscape-info">
          <h3 title={item.animeTitle}>{item.animeTitle}</h3>
          <p title={item.episodeTitle}>
            {tag ? `${tag} • ` : ''}Ep. {item.episodeNumber} — {item.episodeTitle}
          </p>
          <span className="landscape-meta">
            {item.completed
              ? 'Assistido'
              : `${formatPercent(progress)} assistido${item.remainingMinutes ? ` • ${formatRemaining(item.remainingMinutes)}` : ''}`}
          </span>
        </div>
      </Link>
      {onRemove && (
        <button
          type="button"
          className="landscape-remove"
          title="Remover anime de “Continuar assistindo”"
          aria-label={`Remover ${item.animeTitle} de “Continuar assistindo”`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove(item.episodeId, item.animeId);
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}

export function NewEpisodeCard({ item }: { item: NewEpisodeItem }) {
  return (
    <Link
      to={`/assistir/${item.episodeId}?anime=${encodeURIComponent(item.animeId)}`}
      state={{ animeId: item.animeId, seasonId: item.seasonId, animeTitle: item.animeTitle }}
      className="landscape-card landscape-link landscape-new"
    >
      <div className="landscape-thumb">
        <LazyImage src={item.thumbnail} alt={`Episódio ${item.episodeNumber} de ${item.animeTitle}`} />
        <div className="landscape-shade" />
        <span className="badge badge-accent">EP {item.episodeNumber || '?'}</span>
        {item.dubbed && <span className="badge badge-dub landscape-dub">DUB</span>}
        <span className="play-bubble landscape-play">
          <Play size={20} fill="currentColor" />
        </span>
      </div>
      <div className="landscape-info">
        <h3 title={item.animeTitle}>{item.animeTitle}</h3>
        <p title={item.episodeTitle}>{item.episodeTitle}</p>
        <span className="landscape-meta">Novo episódio</span>
      </div>
    </Link>
  );
}

export function HeroSpotlight({ items }: { items: SpotlightItem[] }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = items.length;

  useEffect(() => {
    setActive((a) => (count ? Math.min(a, count - 1) : 0));
  }, [count]);

  useEffect(() => {
    if (count <= 1 || paused) return;
    const t = window.setTimeout(() => setActive((a) => (a + 1) % count), 8500);
    return () => window.clearTimeout(t);
  }, [active, count, paused]);

  if (!items.length) return null;
  const item = items[active];

  return (
    <section className="hero" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} aria-roledescription="carrossel" aria-label="Destaques" data-testid="hero-spotlight">
      <div className="hero-bgs" aria-hidden="true">
        {items.map((it, i) => (
          <div key={it.animeId} className={`hero-bg ${i === active ? 'is-active' : ''}`}>
            <LazyImage src={it.banner || it.cover} alt="" />
          </div>
        ))}
        <div className="hero-shade" />
      </div>

      <div className="hero-content" key={active}>
        <div className="hero-eyebrow">
          <span className="hero-kicker">Destaque</span>
          {item.badge && item.badge.trim().toLowerCase() !== 'destaque' && <span className="badge badge-accent">{item.badge}</span>}
          {item.year && <span className="hero-year">{item.year}</span>}
        </div>
        <h1 className="hero-title">{item.title}</h1>
        <div className="hero-meta">
          {item.rating !== undefined && (
            <span className="hero-rating">
              <Star size={15} fill="currentColor" /> {formatRating(item.rating)}
            </span>
          )}
          {item.genres?.slice(0, 3).map((g) => (
            <span className="hero-genre" key={g}>
              {g}
            </span>
          ))}
        </div>
        {item.synopsis && <p className="hero-synopsis">{item.synopsis}</p>}
        <div className="hero-actions">
          {item.episodeId ? (
            <Link
              to={`/assistir/${item.episodeId}?anime=${encodeURIComponent(item.animeId)}`}
              state={{ animeId: item.animeId, animeTitle: item.title }}
              className="btn btn-primary btn-lg"
              data-testid="hero-play"
            >
              <Play size={19} fill="currentColor" /> Assistir agora
            </Link>
          ) : (
            <Link to={`/anime/${item.animeId}`} className="btn btn-primary btn-lg" data-testid="hero-play">
              <Play size={19} fill="currentColor" /> Ver detalhes
            </Link>
          )}
          {item.episodeId && (
            <Link to={`/anime/${item.animeId}`} className="btn btn-glass btn-lg">
              <Info size={18} /> Mais informações
            </Link>
          )}
        </div>
      </div>

      {count > 1 && (
        <>
          <button type="button" className="hero-arrow hero-arrow-prev" onClick={() => setActive((a) => (a - 1 + count) % count)} aria-label="Destaque anterior">
            <ArrowLeft size={22} />
          </button>
          <button type="button" className="hero-arrow hero-arrow-next" onClick={() => setActive((a) => (a + 1) % count)} aria-label="Próximo destaque">
            <ArrowRight size={22} />
          </button>
          <div className="hero-dots" role="tablist" aria-label="Escolher destaque">
            {items.map((it, i) => (
              <button
                key={it.animeId}
                type="button"
                role="tab"
                aria-selected={i === active}
                aria-label={`Destaque ${i + 1}: ${it.title}`}
                className={`hero-dot ${i === active ? 'is-active' : ''}`}
                onClick={() => setActive(i)}
              >
                {i === active && <span key={active} className={`hero-dot-fill ${paused ? 'is-paused' : ''}`} />}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function MangaCardView({
  manga,
  highlight,
  onRemove,
  removeTitle = 'Remover dos favoritos',
}: {
  manga: MangaCardType;
  highlight?: string;
  onRemove?: () => void;
  removeTitle?: string;
}) {
  const meta = [manga.author, manga.year, manga.genres?.slice(0, 2).join(' · ')].filter(Boolean).join(' • ');
  return (
    <Link
      to={`/manga/${manga.id}`}
      className="anime-card manga-card"
      data-manga-id={manga.id}
      aria-label={`${manga.title} — ver detalhes do mangá`}
    >
      <div className="anime-card-poster">
        <LazyImage src={manga.cover} alt={`Capa de ${manga.title}`} />
        <div className="anime-card-shade" />
        <div className="anime-card-badges">
          <span className="badge badge-manga">
            <BookOpen size={11} /> Mangá
          </span>
          {manga.sourceName && <span className="badge badge-dark">{manga.sourceName}</span>}
        </div>
        {onRemove && (
          <button
            type="button"
            className="card-remove-btn"
            title={removeTitle}
            aria-label={`${removeTitle}: ${manga.title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onRemove();
            }}
          >
            <Heart size={16} fill="currentColor" />
          </button>
        )}
        <div className="anime-card-hover">
          <span className="play-bubble manga-bubble">
            <BookOpen size={20} />
          </span>
          <span>Ver mangá</span>
        </div>
      </div>
      <div className="anime-card-info">
        <h3 title={manga.title}>
          <MarkedText text={manga.title} query={highlight} />
        </h3>
        <p>{meta || manga.sourceName || 'Mangá'}</p>
      </div>
    </Link>
  );
}

export function MangaRow({
  title,
  items,
  testId,
  highlight,
}: {
  title: string;
  items: MangaCardType[];
  testId?: string;
  highlight?: string;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const { settings } = useApp();

  const updateArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 8);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    updateArrows();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateArrows);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items, updateArrows]);

  const scroll = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(360, el.clientWidth * 0.82), behavior: settings.reduceMotion ? 'auto' : 'smooth' });
  };

  if (!items.length) return null;
  return (
    <section className="row-section" data-testid={testId}>
      <div className="row-header">
        <div className="row-heading">
          <h2>{title}</h2>
        </div>
        <div className="row-actions">
          <button type="button" className="icon-btn row-arrow" onClick={() => scroll(-1)} disabled={!canLeft} aria-label={`Rolar ${title} para a esquerda`}>
            <ChevronLeft size={20} />
          </button>
          <button type="button" className="icon-btn row-arrow" onClick={() => scroll(1)} disabled={!canRight} aria-label={`Rolar ${title} para a direita`}>
            <ChevronRight size={20} />
          </button>
        </div>
      </div>
      <div className="row-scroller" ref={scrollerRef} onScroll={updateArrows}>
        {items.map((manga) => (
          <div className="row-item" key={manga.id}>
            <MangaCardView manga={manga} highlight={highlight} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function RowSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <section className="row-section" aria-hidden="true">
      <div className="row-header">
        <div>
          <span className="skeleton" style={{ display: 'block', width: 180, height: 18, borderRadius: 4 }} />
          <span className="skeleton" style={{ display: 'block', width: 280, height: 11, borderRadius: 4, marginTop: 8 }} />
        </div>
      </div>
      <div className="row-scroller">
        {Array.from({ length: cards }).map((_, i) => (
          <div className="row-item" key={i}>
            <div className="anime-card is-skeleton">
              <span className="skeleton" style={{ display: 'block', width: '100%', aspectRatio: '2 / 3', borderRadius: 8 }} />
              <span className="skeleton" style={{ display: 'block', width: '82%', height: 13, borderRadius: 4, marginTop: 10 }} />
              <span className="skeleton" style={{ display: 'block', width: '55%', height: 10, borderRadius: 4, marginTop: 7 }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function GridSkeleton({ cards = 10 }: { cards?: number }) {
  return (
    <div className="anime-grid" aria-hidden="true">
      {Array.from({ length: cards }).map((_, i) => (
        <div className="anime-card is-skeleton" key={i}>
          <span className="skeleton" style={{ display: 'block', width: '100%', aspectRatio: '2 / 3', borderRadius: 8 }} />
          <span className="skeleton" style={{ display: 'block', width: '82%', height: 13, borderRadius: 4, marginTop: 10 }} />
          <span className="skeleton" style={{ display: 'block', width: '55%', height: 10, borderRadius: 4, marginTop: 7 }} />
        </div>
      ))}
    </div>
  );
}
