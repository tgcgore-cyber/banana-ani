import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Clapperboard, Clock3, Search, SearchX, Trash2, X } from 'lucide-react';
import type { AnimeCard as AnimeCardType, CatalogSort, CatalogSyncStatus, MangaCard } from '@shared/types';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { AnimeCard, GridSkeleton, MangaCardView } from '../components/cards';
import { EmptyState, ErrorState, Spinner } from '../components/ui';

type SearchScope = 'anime' | 'manga';
type ResultItem = { kind: 'anime'; anime: AnimeCardType } | { kind: 'manga'; manga: MangaCard };

interface SearchResultData {
  items: ResultItem[];
  total?: number;
  hasMore: boolean;
  sync?: CatalogSyncStatus;
}

const SYNC_POLL_MS = 1600;

const SEARCH_SORTS: { id: CatalogSort; label: string }[] = [
  { id: 'catalog', label: 'Relevância' },
  { id: 'popular', label: 'Populares' },
  { id: 'recent', label: 'Recentes' },
  { id: 'year', label: 'Ano' },
  { id: 'az', label: 'A–Z' },
  { id: 'rating', label: 'Nota' },
];
const VALID_SORTS: CatalogSort[] = ['catalog', 'popular', 'recent', 'year', 'az', 'rating'];

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { searchHistory, refreshSearchHistory, clearSearchHistory, showToast } = useApp();
  const q = (searchParams.get('q') ?? '').trim();
  const scope: SearchScope = searchParams.get('tipo') === 'manga' ? 'manga' : 'anime';
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const sortRaw = searchParams.get('sort') ?? 'catalog';
  const sort: CatalogSort = VALID_SORTS.includes(sortRaw as CatalogSort) ? (sortRaw as CatalogSort) : 'catalog';
  const tag = (searchParams.get('tag') ?? '').trim();

  const [input, setInput] = useState(q);
  const [data, setData] = useState<SearchResultData | null>(null);
  const [suggestions, setSuggestions] = useState<AnimeCardType[]>([]);
  const [genreOptions, setGenreOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    setInput(q);
  }, [q]);

  useEffect(() => {
    inputRef.current?.focus();
    if (scope === 'anime') void refreshSearchHistory();
  }, [refreshSearchHistory, scope]);

  useEffect(() => {
    let alive = true;
    api()
      .getCategories()
      .then((cats) => {
        if (alive) setGenreOptions(cats.map((c) => c.name));
      })
      .catch(() => {
        /* filtros de gênero são opcionais */
      });
    return () => {
      alive = false;
    };
  }, []);

  const load = useCallback(
    async (silent = false) => {
      const seq = ++seqRef.current;
      if (!q) {
        setData(null);
        setError(null);
        setLoading(false);
        return;
      }
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        let res: SearchResultData;
        const tags = tag ? [tag] : undefined;
        const sortParam = sort === 'catalog' ? undefined : sort;
        if (scope === 'manga') {
          const r = await api().searchManga({ query: q, page, tags, sort: sortParam });
          res = {
            items: r.items.map((m) => ({ kind: 'manga', manga: m })),
            total: r.total,
            hasMore: r.hasMore,
            sync: r.sync,
          };
        } else {
          const r = await api().search({ query: q, page, tags, sort: sortParam });
          res = {
            items: r.items.map((a) => ({ kind: 'anime', anime: a })),
            total: r.total,
            hasMore: r.hasMore,
            sync: r.sync,
          };
        }
        if (seq !== seqRef.current) return;
        setData(res);
        setError(null);
        if (scope === 'anime') void refreshSearchHistory();
      } catch (err) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setError(errMsg(err, 'Não foi possível realizar a busca.'));
          setData(null);
        }
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    },
    [q, page, scope, sort, tag, refreshSearchHistory],
  );

  const lastKeyRef = useRef('');
  useEffect(() => {
    const key = `${scope}|${q}|${page}|${sort}|${tag}`;
    if (lastKeyRef.current !== key) {
      lastKeyRef.current = key;
      setData(null);
      setError(null);
    }
    void load(false);
  }, [load, scope, q, page, sort, tag]);

  // Enquanto o catálogo é sincronizado, repete a busca para mostrar resultados novos.
  const sync = data?.sync;
  const syncActive = !!q && !!sync && (sync.running || !sync.synced);
  useEffect(() => {
    if (!syncActive) return;
    const timer = window.setInterval(() => {
      void load(true);
    }, SYNC_POLL_MS);
    return () => window.clearInterval(timer);
  }, [syncActive, load]);

  useEffect(() => {
    let alive = true;
    if (suggestions.length || scope !== 'anime') return;
    api()
      .getCatalog({ sort: 'popular', page: 1 })
      .then((res) => {
        if (alive) setSuggestions(res.items.slice(0, 6));
      })
      .catch(() => {
        /* sugestões são opcionais */
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  const scopeParams = (base?: URLSearchParams): URLSearchParams => {
    const params = base ? new URLSearchParams(base) : new URLSearchParams();
    if (scope === 'manga') params.set('tipo', 'manga');
    else params.delete('tipo');
    return params;
  };

  const goSearch = (query: string) => {
    const clean = query.trim();
    const params = scopeParams();
    if (clean) params.set('q', clean);
    setSearchParams(params);
  };

  const changeScope = (next: SearchScope) => {
    if (next === scope) return;
    const params = new URLSearchParams(searchParams);
    if (next === 'manga') params.set('tipo', 'manga');
    else params.delete('tipo');
    params.delete('page');
    setSearchParams(params);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    goSearch(input);
  };

  const runHistoryQuery = (query: string) => {
    setInput(query);
    goSearch(query);
  };

  const clearInput = () => {
    setInput('');
    setSearchParams(scopeParams());
    inputRef.current?.focus();
  };

  const goPage = (next: number) => {
    const params = new URLSearchParams(searchParams);
    params.set('q', q);
    if (next > 1) params.set('page', String(next));
    else params.delete('page');
    setSearchParams(params);
  };

  const setSortFilter = (next: CatalogSort) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'catalog') params.delete('sort');
    else params.set('sort', next);
    params.delete('page');
    setSearchParams(params);
  };

  const setTagFilter = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next) params.set('tag', next);
    else params.delete('tag');
    params.delete('page');
    setSearchParams(params);
  };

  const handleClearHistory = async () => {
    try {
      await clearSearchHistory();
      showToast('Histórico de buscas limpo.', 'info');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível limpar o histórico de buscas.'), 'error');
    }
  };

  const isManga = scope === 'manga';
  const heading = q
    ? isManga
      ? 'Resultados nos mangás'
      : 'Resultados da busca'
    : isManga
      ? 'Encontrar mangás'
      : 'O que você quer assistir?';
  const totalFound = data ? (data.total ?? data.items.length) : 0;
  const resultCountLabel = isManga
    ? `${totalFound} ${totalFound === 1 ? 'mangá encontrado' : 'mangás encontrados'}`
    : `${totalFound} ${totalFound === 1 ? 'título encontrado' : 'títulos encontrados'}`;

  return (
    <div className="page search-page" data-testid="search-page">
      <header className="search-hero">
        <span className="page-eyebrow">
          <Search size={15} /> Busca
        </span>
        <h1>{heading}</h1>
        <p className="page-subtitle">
          {isManga
            ? 'Busque mangás pelo nome, gênero ou autor no catálogo oficial do Tomato.'
            : 'Busque animes pelo nome ou gênero no catálogo oficial do Tomato.'}
        </p>

        <div className="search-scope-tabs segmented" role="tablist" aria-label="Tipo de conteúdo">
          <button
            type="button"
            role="tab"
            aria-selected={!isManga}
            className={`segmented-item ${!isManga ? 'is-active' : ''}`}
            onClick={() => changeScope('anime')}
            data-testid="search-tab-anime"
          >
            <Clapperboard size={15} /> Animes
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isManga}
            className={`segmented-item ${isManga ? 'is-active' : ''}`}
            onClick={() => changeScope('manga')}
            data-testid="search-tab-manga"
          >
            <BookOpen size={15} /> Mangás
          </button>
        </div>

        <form className="search-box" onSubmit={handleSubmit} role="search">
          <Search size={20} className="search-box-icon" />
          <input
            ref={inputRef}
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={isManga ? 'Ex.: Boruto, One Piece, ação, romance...' : 'Ex.: Naruto, One Piece, comédia, romance...'}
            aria-label={isManga ? 'Buscar mangás' : 'Buscar animes'}
            autoComplete="off"
            spellCheck={false}
            data-testid="search-input"
          />
          {input && (
            <button type="button" className="search-box-clear" onClick={clearInput} aria-label="Limpar busca" data-testid="search-clear">
              <X size={16} />
            </button>
          )}
          <button type="submit" className="btn btn-primary search-box-submit" data-testid="search-submit">
            Buscar <ArrowRight size={16} />
          </button>
        </form>

        {!isManga && searchHistory.length > 0 && !q && (
          <div className="search-history" data-testid="search-history">
            <span className="search-history-label">
              <Clock3 size={14} /> Buscas recentes
            </span>
            <div className="chip-row">
              {searchHistory.map((term) => (
                <button
                  key={term}
                  type="button"
                  className="chip"
                  onClick={() => runHistoryQuery(term)}
                  data-testid={`search-history-item-${term}`}
                >
                  {term}
                </button>
              ))}
              <button type="button" className="chip chip-ghost" onClick={() => void handleClearHistory()} data-testid="search-history-clear">
                <Trash2 size={13} /> Limpar
              </button>
            </div>
          </div>
        )}
      </header>

      {!q && !isManga && (
        <section className="search-suggestions" data-testid="search-suggestions">
          {searchHistory.length === 0 && (
            <div className="search-tip">
              <SearchX size={18} />
              <span>Digite pelo menos 2 letras para buscar. Seus termos recentes aparecerão aqui.</span>
            </div>
          )}
          {suggestions.length > 0 && (
            <>
              <div className="section-heading-row">
                <div>
                  <h2>Populares agora</h2>
                  <p>Toque em um título para abrir os detalhes</p>
                </div>
              </div>
              <div className="anime-grid">
                {suggestions.map((item) => (
                  <AnimeCard key={item.id} anime={item} />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {!q && isManga && (
        <section className="search-suggestions" data-testid="search-suggestions">
          <div className="search-tip">
            <BookOpen size={18} />
            <span>Digite o nome, o gênero ou o autor de um mangá para buscar no catálogo oficial.</span>
          </div>
        </section>
      )}

      {q && (
        <section className="search-results" data-testid="search-results">
          <div className="section-heading-row">
            <div>
              <h2>
                Resultados para <span className="search-query-highlight">“{q}”</span>
                {isManga ? ' em Mangás' : ''}
              </h2>
              <p>
                {loading
                  ? 'Buscando no catálogo...'
                  : data
                    ? `${resultCountLabel}${page > 1 ? ` • página ${page}` : ''}`
                    : ''}
              </p>
            </div>
            {loading && <Spinner size={18} label="Buscando..." />}
          </div>

          <div className="search-filters" data-testid="search-filters" role="group" aria-label="Filtros de busca">
            <label className="search-filter-field">
              <span>Gênero</span>
              <select
                className="select"
                value={tag}
                onChange={(e) => setTagFilter(e.target.value)}
                data-testid="search-genre-filter"
                aria-label="Filtrar resultados por gênero"
              >
                <option value="">Todos os gêneros</option>
                {tag && !genreOptions.includes(tag) && <option value={tag}>{tag}</option>}
                {genreOptions.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
            <label className="search-filter-field">
              <span>Ordenar por</span>
              <select
                className="select"
                value={sort}
                onChange={(e) => setSortFilter(e.target.value as CatalogSort)}
                data-testid="search-sort"
                aria-label="Ordenar resultados"
              >
                {SEARCH_SORTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            {(tag || sort !== 'catalog') && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  const params = scopeParams();
                  if (q) params.set('q', q);
                  setSearchParams(params);
                }}
                data-testid="search-clear-filters"
              >
                Limpar filtros
              </button>
            )}
          </div>

          {syncActive && sync && (
            <div className={`sync-banner ${sync.error ? 'is-warn' : ''}`} role="status" data-testid="search-sync-banner">
              <Spinner size={16} />
              <div>
                <strong>{sync.synced ? 'Atualizando catálogo...' : 'Sincronizando catálogo...'}</strong>
                <span>
                  {sync.error
                    ? `${sync.error} Novas tentativas são automáticas.`
                    : 'Ainda estamos indexando os títulos da API oficial do Tomato. Os resultados serão atualizados automaticamente.'}
                  {sync.animeCount + sync.mangaCount > 0
                    ? ` ${sync.animeCount} ${sync.animeCount === 1 ? 'anime' : 'animes'} e ${sync.mangaCount} ${sync.mangaCount === 1 ? 'mangá' : 'mangás'} já indexados.`
                    : ''}
                </span>
              </div>
            </div>
          )}

          {loading && !data && <GridSkeleton cards={8} />}

          {error && !loading && <ErrorState message={error} onRetry={() => void load(false)} />}

          {!loading && !error && data && data.items.length === 0 && (
            syncActive ? (
              <div data-testid="search-syncing">
                <EmptyState
                  icon={<Spinner size={28} />}
                  title="Sincronizando catálogo..."
                  description="Os resultados aparecerão aqui automaticamente assim que os títulos forem indexados."
                />
              </div>
            ) : (
              <EmptyState
                icon={<SearchX size={30} />}
                title="Nenhum resultado encontrado"
                description={
                  isManga
                    ? `Não encontramos mangás para “${q}”. Confira a escrita ou tente outro termo, como o nome de um gênero.`
                    : `Não encontramos animes para “${q}”. Confira a escrita ou tente outro termo, como o nome de um gênero.`
                }
                action={
                  <button type="button" className="btn btn-primary" onClick={clearInput}>
                    Limpar busca
                  </button>
                }
              />
            )
          )}

          {data && data.items.length > 0 && (
            <>
              <div className={`anime-grid${isManga ? ' manga-grid' : ''}`} data-testid="search-grid">
                {data.items.map((item) =>
                  item.kind === 'manga' ? (
                    <MangaCardView key={`manga-${item.manga.id}`} manga={item.manga} highlight={q} />
                  ) : (
                    <AnimeCard key={`anime-${item.anime.id}`} anime={item.anime} highlight={q} />
                  ),
                )}
              </div>
              <nav className="pagination" aria-label="Paginação da busca">
                <button
                  type="button"
                  className="btn btn-glass"
                  disabled={page <= 1 || loading}
                  onClick={() => goPage(page - 1)}
                  data-testid="search-prev"
                >
                  <ChevronLeft size={17} /> Anterior
                </button>
                <span className="pagination-info">Página {page}</span>
                <button
                  type="button"
                  className="btn btn-glass"
                  disabled={!data.hasMore || loading}
                  onClick={() => goPage(page + 1)}
                  data-testid="search-next"
                >
                  Próxima <ChevronRight size={17} />
                </button>
              </nav>
            </>
          )}
        </section>
      )}
    </div>
  );
}
