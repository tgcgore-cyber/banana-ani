import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bell, BookOpen, Info, RefreshCw, Tv } from 'lucide-react';
import type { Category, HomeFeed } from '@shared/types';
import { pickOneContinuePerAnime } from '@shared/continueWatching';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { CardRow, ContinueCard, HeroSpotlight, NewEpisodeCard, RowSkeleton } from '../components/cards';
import { EmptyState, ErrorState, LazyImage, Spinner } from '../components/ui';

function HomeSkeleton() {
  return (
    <div className="page home-page home-skeleton" aria-hidden="true">
      <div className="home-header">
        <div>
          <span className="skeleton" style={{ display: 'block', width: 132, height: 28, borderRadius: 6 }} />
          <span className="skeleton" style={{ display: 'block', width: 264, height: 13, borderRadius: 4, marginTop: 10 }} />
        </div>
      </div>
      <div className="skeleton home-hero-skeleton" />
      <RowSkeleton cards={6} />
    </div>
  );
}

export default function HomePage() {
  const { showToast, removeHistory, refreshHistory, refreshUpdates, mode, settings } = useApp();
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const data = await api().getHome({ refresh });
        if (!aliveRef.current) return;
        setFeed(data);
        void refreshUpdates();
      } catch (err) {
        if (!aliveRef.current) return;
        const msg = errMsg(err, 'Não foi possível carregar a página inicial.');
        if (refresh) showToast(msg, 'error');
        else setError(msg);
      } finally {
        if (aliveRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [showToast, refreshUpdates],
  );

  useEffect(() => {
    void load(false);
    (async () => {
      try {
        const cats = await api().getCategories();
        if (aliveRef.current) setCategories(cats);
      } catch {
        // Categorias são um complemento da home; a falha não bloqueia o restante.
      }
    })();
  }, [load, mode]);

  const handleRemoveContinue = useCallback(
    async (episodeId: string, animeId?: string) => {
      try {
        // O cartão representa o anime inteiro: remove do histórico todos os
        // episódios em andamento dele para que outro episódio antigo não
        // reapareça na fileira no próximo carregamento.
        const history = await api().getHistory();
        const target = history.find((h) => h.episodeId === episodeId);
        const targetAnimeId = animeId || target?.animeId;
        const inProgressIds = targetAnimeId
          ? history
              .filter(
                (h) =>
                  String(h.animeId) === String(targetAnimeId) &&
                  h.percentage > 0.004 &&
                  h.percentage < 0.95,
              )
              .map((h) => h.episodeId)
          : [];
        const removedIds = new Set<string>([episodeId, ...inProgressIds]);
        await Promise.all([...removedIds].map((id) => removeHistory(id)));
        await refreshHistory();
        if (!aliveRef.current) return;
        setFeed((prev) =>
          prev
            ? {
                ...prev,
                continueWatching: prev.continueWatching.filter(
                  (c) =>
                    c.episodeId !== episodeId &&
                    (!targetAnimeId || String(c.animeId) !== String(targetAnimeId)),
                ),
                recentHistory: prev.recentHistory.filter((c) => !removedIds.has(c.episodeId)),
              }
            : prev,
        );
        showToast('Anime removido de “Continuar assistindo”.', 'info');
      } catch (err) {
        showToast(errMsg(err, 'Não foi possível remover o anime.'), 'error');
      }
    },
    [refreshHistory, removeHistory, showToast],
  );

  if (loading && !feed) return <HomeSkeleton />;
  if (error && !feed) {
    return (
      <div className="page home-page" data-testid="home-page">
        <ErrorState message={error} onRetry={() => void load(false)} />
      </div>
    );
  }
  if (!feed) return null;

  const hasContent = feed.spotlight.length > 0 || feed.rows.length > 0 || feed.newEpisodes.length > 0;
  const continueItems = pickOneContinuePerAnime(
    feed.continueWatching.filter((c) => c.progress > 0.004 && c.progress < 0.95),
    10,
  );

  return (
    <div className="page home-page" data-testid="home-page">
      {feed.alert && (
        <div className="home-alert" role="status">
          <Info size={16} />
          <div>
            <strong>{feed.alert.title}</strong>
            {feed.alert.text && <span>{feed.alert.text}</span>}
          </div>
        </div>
      )}

      <header className="home-header">
        <div className="home-header-text">
          <h1>Início</h1>
          <p>Continue de onde parou e acompanhe o que chegou ao catálogo.</p>
        </div>
        <div className="home-header-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void load(true)}
            disabled={refreshing}
            data-testid="home-refresh"
            title="Atualizar catálogo e destaques"
          >
            {refreshing ? <Spinner size={14} /> : <RefreshCw size={14} />}
            {refreshing ? 'Atualizando...' : 'Atualizar'}
          </button>
        </div>
      </header>

      {settings.showContinueOnHome && continueItems.length > 0 && (
        <section className="row-section" data-testid="continue-row">
          <div className="row-header">
            <div className="row-heading">
              <h2>Continuar assistindo</h2>
            </div>
            <div className="row-actions">
              <Link to="/historico" className="text-link">
                Ver histórico <ArrowRight size={14} />
              </Link>
            </div>
          </div>
          <div className="landscape-row">
            {continueItems.map((item) => (
              <ContinueCard
                key={item.episodeId}
                item={item}
                onRemove={(episodeId, animeId) => void handleRemoveContinue(episodeId, animeId)}
                testId={`continue-card-${item.episodeId}`}
              />
            ))}
          </div>
        </section>
      )}

      {feed.continueReading && feed.continueReading.length > 0 && (
        <section className="row-section manga-continue-section" data-testid="manga-continue-row">
          <div className="row-header">
            <div className="row-heading">
              <h2>Continuar lendo</h2>
            </div>
            <div className="row-actions">
              <Link to="/historico?tab=mangas" className="text-link">
                Ver histórico <ArrowRight size={14} />
              </Link>
            </div>
          </div>
          <div className="manga-continue-row">
            {feed.continueReading.map((item) => {
              const advance = item.completed && !!item.nextChapterId;
              const targetChapter = advance ? (item.nextChapterId as string) : item.chapterId;
              const target = `/manga/${encodeURIComponent(item.mangaId)}/capitulo/${encodeURIComponent(targetChapter)}${
                !advance && item.page > 0 ? `?p=${item.page}` : ''
              }`;
              const pct = item.completed ? 100 : Math.round(Math.min(1, Math.max(0, item.pageProgress)) * 100);
              return (
                <Link
                  key={item.mangaId}
                  to={target}
                  state={{ mangaTitle: item.mangaTitle }}
                  className="manga-continue-card"
                  data-testid={`manga-continue-card-${item.mangaId}`}
                >
                  <div className="manga-continue-cover">
                    <LazyImage src={item.mangaCover} alt="" />
                  </div>
                  <div className="manga-continue-body">
                    <strong>{item.mangaTitle}</strong>
                    <span>
                      {advance ? `Próximo: ${item.nextChapterTitle || 'capítulo seguinte'}` : item.chapterTitle}
                    </span>
                    <small>
                      {item.completed
                        ? item.nextChapterId
                          ? 'Capítulo concluído'
                          : 'Leitura concluída'
                        : `Página ${Math.min(item.totalPages, item.page + 1)} de ${item.totalPages}`}
                    </small>
                    <div className="manga-continue-progress" aria-hidden="true">
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <BookOpen size={16} className="manga-continue-icon" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {feed.yourGenres && feed.yourGenres.length > 0 && (
        <section className="row-section your-genres-section" data-testid="your-genres-row">
          <div className="row-header">
            <div className="row-heading">
              <h2>Seus gêneros</h2>
            </div>
            <div className="row-actions">
              <Link to="/catalogo" className="text-link">
                Abrir catálogo <ArrowRight size={14} />
              </Link>
            </div>
          </div>
          <div className="your-genres-list">
            {feed.yourGenres.map((g) => (
              <Link
                key={g.name}
                to={`/catalogo?cat=${encodeURIComponent(g.slug || g.name)}`}
                className="genre-interest-chip"
                data-testid={`your-genre-${g.slug || g.name}`}
              >
                <span>{g.name}</span>
                <small>{g.count}</small>
              </Link>
            ))}
          </div>
        </section>
      )}

      {feed.newChapters && feed.newChapters.length > 0 && (
        <section className="row-section new-chapters-section" data-testid="new-chapters-row">
          <div className="row-header">
            <div className="row-heading">
              <h2>
                <Bell size={17} /> Novos capítulos
              </h2>
            </div>
            <div className="row-actions">
              <Link to="/atualizacoes" className="text-link">
                Ver atualizações <ArrowRight size={14} />
              </Link>
            </div>
          </div>
          <div className="new-chapters-row">
            {feed.newChapters.map((item) => {
              const ch = item.newChapters[0];
              if (!ch) return null;
              return (
                <Link
                  key={item.mangaId}
                  to={`/manga/${encodeURIComponent(item.mangaId)}/capitulo/${encodeURIComponent(ch.id)}`}
                  state={{ mangaTitle: item.mangaTitle }}
                  className="chapter-update-card"
                  data-testid={`new-chapter-card-${item.mangaId}`}
                >
                  <div className="chapter-update-cover">
                    <LazyImage src={item.mangaCover} alt="" />
                  </div>
                  <div className="chapter-update-body">
                    <strong>{item.mangaTitle}</strong>
                    <span>{ch.title}</span>
                    <small>
                      {item.newChapters.length} {item.newChapters.length === 1 ? 'capítulo novo' : 'capítulos novos'}
                    </small>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {feed.spotlight.length > 0 ? (
        <HeroSpotlight items={feed.spotlight} />
      ) : (
        <section className="hero hero-empty">
          <div className="hero-content">
            <span className="hero-kicker">Banana Ani</span>
            <h1 className="hero-title">Seu próximo anime começa aqui</h1>
            <p className="hero-synopsis">Explore o catálogo, monte sua lista de favoritos e continue de onde parou.</p>
            <div className="hero-actions">
              <Link to="/catalogo" className="btn btn-primary btn-lg">
                <Tv size={17} /> Explorar catálogo
              </Link>
            </div>
          </div>
        </section>
      )}

      {!hasContent && (
        <EmptyState
          icon={<Tv size={24} />}
          title="Nada por aqui ainda"
          description="Não encontramos destaques no catálogo agora. Tente atualizar ou explorar a página de catálogo."
          action={
            <Link to="/catalogo" className="btn btn-primary">
              Abrir catálogo
            </Link>
          }
        />
      )}

      {categories.length > 0 && (
        <section className="row-section categories-section" data-testid="home-categories">
          <div className="row-header">
            <div className="row-heading">
              <h2>Gêneros</h2>
            </div>
            <div className="row-actions">
              <Link to="/catalogo" className="text-link">
                Ver catálogo <ArrowRight size={14} />
              </Link>
            </div>
          </div>
          <div className="category-grid">
            {categories.map((cat) => (
              <Link
                key={cat.slug + cat.name}
                to={`/catalogo?cat=${encodeURIComponent(cat.slug)}`}
                className="category-tile"
                style={{ ['--cat-color' as any]: cat.color || '#444' }}
                data-testid={`home-category-${cat.slug}`}
              >
                <LazyImage src={cat.cape} alt="" className="category-tile-img" />
                <span className="category-tile-shade" />
                <span className="category-tile-name">{cat.name}</span>
                {typeof cat.count === 'number' && cat.count > 0 && <span className="category-tile-count">{cat.count}</span>}
              </Link>
            ))}
          </div>
        </section>
      )}

      {feed.newEpisodes.length > 0 && (
        <section className="row-section" data-testid="new-episodes-row">
          <div className="row-header">
            <div className="row-heading">
              <h2>Novos episódios</h2>
            </div>
            <div className="row-actions">
              <Link to="/catalogo?sort=recent" className="text-link">
                Ver recentes <ArrowRight size={14} />
              </Link>
            </div>
          </div>
          <div className="landscape-row">
            {feed.newEpisodes.map((item) => (
              <NewEpisodeCard key={`${item.episodeId}-${item.animeId}`} item={item} />
            ))}
          </div>
        </section>
      )}

      {feed.rows.map((row) => (
        <CardRow key={row.id} title={row.title} subtitle={row.subtitle} items={row.items} moreTo="/catalogo" testId={`home-row-${row.id}`} />
      ))}
    </div>
  );
}
