import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, RefreshCw, Search, SearchX, X } from 'lucide-react';
import type { MangaFeed, MangaSearchResponse } from '@shared/types';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { GridSkeleton, MangaCardView, MangaRow } from '../components/cards';
import { EmptyState, ErrorState, Spinner } from '../components/ui';

const SYNC_POLL_MS = 1600;

export default function MangaPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useApp();
  const q = (searchParams.get('q') ?? '').trim();
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);

  const [input, setInput] = useState(q);
  const [feed, setFeed] = useState<MangaFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchData, setSearchData] = useState<MangaSearchResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const feedSeq = useRef(0);
  const searchSeq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInput(q);
  }, [q]);

  const loadFeed = useCallback(
    async (opts: { silent?: boolean; refresh?: boolean } = {}) => {
      const seq = ++feedSeq.current;
      if (opts.refresh) setRefreshing(true);
      else if (!opts.silent) setLoading(true);
      if (!opts.silent) setError(null);
      try {
        const res = await api().getMangaFeed({ refresh: opts.refresh === true });
        if (seq !== feedSeq.current) return;
        setFeed(res);
        setError(null);
      } catch (err) {
        if (seq !== feedSeq.current) return;
        const msg = errMsg(err, 'Não foi possível carregar os mangás.');
        if (!opts.silent) {
          setError(msg);
          if (opts.refresh) showToast(msg, 'error');
        }
      } finally {
        if (seq === feedSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [showToast],
  );

  const loadSearch = useCallback(
    async (opts: { silent?: boolean; refresh?: boolean } = {}) => {
      const seq = ++searchSeq.current;
      if (!q) {
        setSearchData(null);
        setSearchError(null);
        setSearchLoading(false);
        return;
      }
      if (opts.refresh) setRefreshing(true);
      else if (!opts.silent) setSearchLoading(true);
      if (!opts.silent) setSearchError(null);
      try {
        const res = await api().searchManga({ query: q, page, refresh: opts.refresh === true });
        if (seq !== searchSeq.current) return;
        setSearchData(res);
        setSearchError(null);
      } catch (err) {
        if (seq !== searchSeq.current) return;
        const msg = errMsg(err, 'Não foi possível buscar os mangás.');
        if (!opts.silent) {
          setSearchError(msg);
          setSearchData(null);
          if (opts.refresh) showToast(msg, 'error');
        }
      } finally {
        if (seq === searchSeq.current) {
          setSearchLoading(false);
          setRefreshing(false);
        }
      }
    },
    [q, page, showToast],
  );

  useEffect(() => {
    void loadFeed({});
  }, [loadFeed]);

  useEffect(() => {
    void loadSearch({});
  }, [loadSearch]);

  const sync = q ? searchData?.sync : feed?.sync;
  const syncing = !!sync && (sync.running || !sync.synced);
  const syncFailed = !!sync && !sync.running && !!sync.error && !sync.synced;

  useEffect(() => {
    if (!syncing) return;
    const timer = window.setInterval(() => {
      if (q) void loadSearch({ silent: true });
      else void loadFeed({ silent: true });
    }, SYNC_POLL_MS);
    return () => window.clearInterval(timer);
  }, [syncing, q, loadFeed, loadSearch]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    const next = new URLSearchParams();
    if (clean) next.set('q', clean);
    setSearchParams(next);
  };

  const clearSearch = () => {
    setInput('');
    setSearchParams(new URLSearchParams());
    inputRef.current?.focus();
  };

  const goPage = (next: number) => {
    const params = new URLSearchParams({ q });
    if (next > 1) params.set('page', String(next));
    setSearchParams(params);
  };

  const refresh = () => {
    if (q) void loadSearch({ refresh: true });
    else void loadFeed({ refresh: true });
  };

  const resultCount = searchData ? (searchData.total ?? searchData.items.length) : 0;

  return (
    <div className="page manga-page" data-testid="manga-page">
      <header className="page-header manga-header">
        <div>
          <span className="page-eyebrow">
            <BookOpen size={15} /> Biblioteca
          </span>
          <h1>Mangás</h1>
          <p className="page-subtitle">
            Catálogo, busca e detalhes das obras de mangá da API oficial do Tomato. Escolha um capítulo e leia direto no
            Banana Ani.
          </p>
        </div>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={refresh}
            disabled={loading || refreshing}
            data-testid="manga-refresh"
            title="Atualizar o catálogo de mangás com a API oficial"
          >
            {refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />}
            {refreshing ? 'Atualizando...' : 'Atualizar'}
          </button>
        </div>
      </header>

      <form className="search-box manga-search-box" onSubmit={submitSearch} role="search">
        <Search size={18} className="search-box-icon" />
        <input
          ref={inputRef}
          type="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Buscar mangá por nome, gênero ou autor..."
          aria-label="Buscar mangás"
          autoComplete="off"
          spellCheck={false}
          data-testid="manga-search-input"
        />
        {input && (
          <button type="button" className="search-box-clear" onClick={clearSearch} aria-label="Limpar busca" data-testid="manga-search-clear">
            <X size={16} />
          </button>
        )}
        <button type="submit" className="btn btn-primary search-box-submit" data-testid="manga-search-submit">
          Buscar <ArrowRight size={16} />
        </button>
      </form>

      {syncing && sync && (
        <div className={`sync-banner ${sync.error ? 'is-warn' : ''}`} role="status" data-testid="manga-sync-banner">
          <Spinner size={16} />
          <div>
            <strong>{sync.synced ? 'Atualizando catálogo...' : 'Sincronizando catálogo...'}</strong>
            <span>
              {sync.error
                ? `${sync.error} Novas tentativas são automáticas.`
                : 'Buscando animes e mangás na API oficial do Tomato. Os mangás já disponíveis aparecem abaixo.'}
              {sync.animeCount + sync.mangaCount > 0
                ? ` ${sync.animeCount} ${sync.animeCount === 1 ? 'anime' : 'animes'} e ${sync.mangaCount} ${sync.mangaCount === 1 ? 'mangá' : 'mangás'} já indexados.`
                : ''}
            </span>
          </div>
        </div>
      )}

      {q ? (
        <section className="search-results" data-testid="manga-search-results">
          <div className="section-heading-row">
            <div>
              <h2>
                Mangás para <span className="search-query-highlight">“{q}”</span>
              </h2>
              <p>
                {searchLoading
                  ? 'Buscando no catálogo...'
                  : searchData
                    ? `${resultCount} ${resultCount === 1 ? 'mangá encontrado' : 'mangás encontrados'}${page > 1 ? ` • página ${page}` : ''}`
                    : ''}
              </p>
            </div>
            {searchLoading && <Spinner size={18} label="Buscando..." />}
          </div>

          {searchLoading && !searchData && <GridSkeleton cards={10} />}

          {searchError && !searchLoading && (
            <ErrorState message={searchError} onRetry={() => void loadSearch({})} />
          )}

          {!searchLoading && !searchError && searchData && searchData.items.length === 0 && (
            syncing ? (
              <div data-testid="manga-syncing">
                <EmptyState
                  icon={<Spinner size={28} />}
                  title="Sincronizando catálogo..."
                  description="Os mangás aparecerão aqui automaticamente assim que forem indexados."
                />
              </div>
            ) : (
              <EmptyState
                icon={<SearchX size={30} />}
                title="Nenhum mangá encontrado"
                description={`Não encontramos mangás para “${q}”. Confira a escrita ou tente outro termo, como o nome de um gênero.`}
                action={
                  <button type="button" className="btn btn-primary" onClick={clearSearch}>
                    Limpar busca
                  </button>
                }
              />
            )
          )}

          {searchData && searchData.items.length > 0 && (
            <>
              <div className="anime-grid manga-grid" data-testid="manga-grid">
                {searchData.items.map((manga) => (
                  <MangaCardView key={manga.id} manga={manga} highlight={q} />
                ))}
              </div>
              <nav className="pagination" aria-label="Paginação dos mangás">
                <button
                  type="button"
                  className="btn btn-glass"
                  disabled={page <= 1 || searchLoading}
                  onClick={() => goPage(page - 1)}
                  data-testid="manga-prev"
                >
                  <ChevronLeft size={17} /> Anterior
                </button>
                <span className="pagination-info">Página {page}</span>
                <button
                  type="button"
                  className="btn btn-glass"
                  disabled={!searchData.hasMore || searchLoading}
                  onClick={() => goPage(page + 1)}
                  data-testid="manga-next"
                >
                  Próxima <ChevronRight size={17} />
                </button>
              </nav>
            </>
          )}
        </section>
      ) : (
        <>
          {loading && !feed && <GridSkeleton cards={12} />}

          {error && !loading && <ErrorState message={error} onRetry={() => void loadFeed({})} />}

          {!loading && !error && feed && feed.rows.length === 0 && (
            syncFailed ? (
              <div data-testid="manga-sync-error">
                <EmptyState
                  icon={<RefreshCw size={30} />}
                  title="Não foi possível sincronizar o catálogo"
                  description={feed.sync?.error || 'Não conseguimos falar com a API do Tomato agora. Verifique sua conexão e tente novamente.'}
                  action={
                    <button type="button" className="btn btn-primary" onClick={() => void loadFeed({ refresh: true })}>
                      <RefreshCw size={17} /> Tentar novamente
                    </button>
                  }
                />
              </div>
            ) : syncing ? (
              <div data-testid="manga-syncing">
                <EmptyState
                  icon={<Spinner size={28} />}
                  title="Sincronizando catálogo..."
                  description="Estamos buscando os mangás na API oficial do Tomato. As obras aparecerão aqui automaticamente."
                />
              </div>
            ) : (
              <EmptyState
                icon={<BookOpen size={30} />}
                title="Nenhum mangá encontrado"
                description="O catálogo de mangás ainda não retornou títulos. Tente atualizar em instantes."
                action={
                  <button type="button" className="btn btn-primary" onClick={() => void loadFeed({ refresh: true })}>
                    <RefreshCw size={17} /> Atualizar mangás
                  </button>
                }
              />
            )
          )}

          {!error && feed && feed.rows.length > 0 && (
            <div className="manga-feed" data-testid="manga-feed">
              {feed.rows.map((row) => (
                <MangaRow key={row.id} title={row.title} items={row.items} testId={`manga-row-${row.id}`} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
