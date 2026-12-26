import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Clapperboard, FilterX, RefreshCw, SlidersHorizontal } from 'lucide-react';
import type { AnimeCard as AnimeCardType, CatalogResponse, CatalogSort, Category } from '@shared/types';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { AnimeCard, GridSkeleton } from '../components/cards';
import { EmptyState, ErrorState, Spinner } from '../components/ui';

const SORTS: { id: CatalogSort; label: string }[] = [
  { id: 'catalog', label: 'Catálogo' },
  { id: 'popular', label: 'Populares' },
  { id: 'recent', label: 'Recentes' },
  { id: 'year', label: 'Ano' },
  { id: 'az', label: 'A–Z' },
  { id: 'rating', label: 'Nota' },
];

const VALID_SORTS: CatalogSort[] = ['catalog', 'popular', 'recent', 'year', 'az', 'rating'];

const SYNC_POLL_MS = 1600;

export default function CatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast, mode } = useApp();
  const cat = searchParams.get('cat') ?? '';
  const sortRaw = searchParams.get('sort') ?? 'catalog';
  const sort: CatalogSort = VALID_SORTS.includes(sortRaw as CatalogSort)
    ? (sortRaw as CatalogSort)
    : 'catalog';
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);

  const [categories, setCategories] = useState<Category[]>([]);
  const [data, setData] = useState<CatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seqRef = useRef(0);
  const categoriesRef = useRef<Category[]>([]);

  useEffect(() => {
    categoriesRef.current = categories;
  }, [categories]);

  useEffect(() => {
    let alive = true;
    api()
      .getCategories()
      .then((cats) => {
        if (alive) setCategories(cats);
      })
      .catch(() => {
        /* filtros de categoria são opcionais se a rede falhar */
      });
    return () => {
      alive = false;
    };
  }, [mode]);

  const load = useCallback(
    async (opts: { refresh?: boolean; silent?: boolean } = {}) => {
      const seq = ++seqRef.current;
      if (opts.refresh) setRefreshing(true);
      else if (!opts.silent) setLoading(true);
      if (!opts.silent) setError(null);
      try {
        let cats = categoriesRef.current;
        if (!cats.length) {
          try {
            cats = await api().getCategories();
            categoriesRef.current = cats;
            setCategories(cats);
          } catch {
            cats = [];
          }
        }
        const selected = cat
          ? cats.find((c) => c.slug === cat || c.name.toLowerCase() === cat.toLowerCase())
          : undefined;
        // A API oficial espera o nome da categoria.
        const categoryName = selected?.name ?? (cat || undefined);
        const res = await api().getCatalog({
          category: categoryName,
          sort,
          page,
          refresh: opts.refresh === true,
        });
        if (seq !== seqRef.current) return;
        setData(res);
        setError(null);
      } catch (err) {
        if (seq !== seqRef.current) return;
        const msg = errMsg(err, 'Não foi possível carregar o catálogo.');
        if (!opts.silent) {
          setError(msg);
          if (opts.refresh) showToast(msg, 'error');
        }
      } finally {
        if (seq === seqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [cat, sort, page, showToast],
  );

  useEffect(() => {
    setData(null);
    void load({});
  }, [load]);

  // Enquanto o índice local do catálogo está sendo sincronizado com a API oficial,
  // consulta o índice em intervalos curtos para mostrar os títulos assim que chegarem.
  const sync = data?.sync;
  const syncing = !!sync && (sync.running || !sync.synced);
  useEffect(() => {
    if (!syncing) return;
    const timer = window.setInterval(() => {
      void load({ silent: true });
    }, SYNC_POLL_MS);
    return () => window.clearInterval(timer);
  }, [syncing, load]);

  const patchParams = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const selectCategory = (slug: string) => {
    patchParams({ cat: slug || null, page: null });
  };
  const selectSort = (next: CatalogSort) => {
    patchParams({ sort: next === 'catalog' ? null : next, page: null });
  };
  const goPage = (next: number) => {
    patchParams({ page: next <= 1 ? null : String(next) });
  };

  const selectedCategory = useMemo(() => {
    if (!cat) return undefined;
    return categories.find((c) => c.slug === cat || c.name.toLowerCase() === cat.toLowerCase());
  }, [categories, cat]);

  const activeCategoryName = selectedCategory?.name ?? cat;
  const SORT_TITLES: Record<CatalogSort, string> = {
    catalog: 'Catálogo',
    popular: 'Populares',
    recent: 'Recentes',
    year: 'Por ano',
    az: 'A–Z',
    rating: 'Melhor nota',
  };
  const title = cat
    ? activeCategoryName || 'Categoria'
    : SORT_TITLES[sort] || 'Catálogo';
  const hasActiveFilters = !!cat || sort !== 'catalog';
  const total = data?.total ?? data?.items.length ?? 0;
  const syncFailed = !!sync && !sync.running && !!sync.error && !sync.synced;

  const clearFilters = () => setSearchParams(new URLSearchParams());

  const subtitle =
    loading && !data
      ? 'Carregando títulos...'
      : data && data.items.length > 0
        ? `${total} ${total === 1 ? 'título' : 'títulos'} no catálogo${page > 1 ? ` • página ${page}` : ''}`
        : syncing
          ? 'Sincronizando o catálogo com a API oficial...'
          : cat
            ? 'Nenhum título encontrado com esse filtro.'
            : 'Navegue por todos os títulos disponíveis no catálogo.';

  return (
    <div className="page catalog-page" data-testid="catalog-page">
      <header className="page-header catalog-header">
        <div>
          <span className="page-eyebrow">
            <Clapperboard size={15} /> Explorar
          </span>
          <h1 data-testid="catalog-title">{title}</h1>
          <p className="page-subtitle" data-testid="catalog-subtitle">
            {subtitle}
          </p>
        </div>
        <div className="page-header-actions">
          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters} data-testid="catalog-clear-filters">
              <FilterX size={15} /> Limpar filtros
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void load({ refresh: true })}
            disabled={loading || refreshing}
            data-testid="catalog-refresh"
            title="Atualizar o catálogo com a API oficial"
          >
            {refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />}
            {refreshing ? 'Atualizando...' : 'Atualizar'}
          </button>
        </div>
      </header>

      {syncing && sync && (
        <div className={`sync-banner ${sync.error ? 'is-warn' : ''}`} role="status" data-testid="catalog-sync-banner">
          <Spinner size={16} />
          <div>
            <strong>{sync.synced ? 'Atualizando catálogo...' : 'Sincronizando catálogo...'}</strong>
            <span>
              {sync.error
                ? `${sync.error} Novas tentativas são automáticas.`
                : 'Buscando animes e mangás na API oficial do Tomato. Os títulos já disponíveis aparecem abaixo.'}
              {sync.animeCount + sync.mangaCount > 0
                ? ` ${sync.animeCount} ${sync.animeCount === 1 ? 'anime' : 'animes'} e ${sync.mangaCount} ${sync.mangaCount === 1 ? 'mangá' : 'mangás'} já indexados.`
                : ''}
            </span>
          </div>
        </div>
      )}

      <section className="catalog-controls" aria-label="Filtros do catálogo">
        <div className="catalog-control-row">
          <span className="control-label">
            <SlidersHorizontal size={15} /> Ordenar por
          </span>
          <div className="segmented" role="group" aria-label="Ordenação do catálogo">
            {SORTS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`segmented-item ${sort === s.id ? 'is-active' : ''}`}
                aria-pressed={sort === s.id}
                onClick={() => selectSort(s.id)}
                data-testid={`sort-${s.id}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="catalog-control-row">
          <span className="control-label">Gênero</span>
          <div className="chip-row" role="group" aria-label="Filtrar por gênero">
            <button
              type="button"
              className={`chip ${!cat ? 'is-active' : ''}`}
              aria-pressed={!cat}
              onClick={() => selectCategory('')}
              data-testid="catalog-cat-all"
            >
              Todos
            </button>
            {categories.map((c) => {
              const active = !!cat && (c.slug === cat || c.name.toLowerCase() === cat.toLowerCase());
              return (
                <button
                  key={c.slug + c.name}
                  type="button"
                  className={`chip ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => selectCategory(c.slug)}
                  data-testid={`catalog-cat-${c.slug}`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {loading && !data && <GridSkeleton cards={12} />}

      {error && !loading && (
        <ErrorState message={error} onRetry={() => void load({})} />
      )}

      {!loading && !error && data && data.items.length === 0 && (
        syncFailed ? (
          <div data-testid="catalog-sync-error">
            <EmptyState
              icon={<RefreshCw size={30} />}
              title="Não foi possível sincronizar o catálogo"
              description={data.sync?.error || 'Não conseguimos falar com a API do Tomato agora. Verifique sua conexão e tente novamente.'}
              action={
                <button type="button" className="btn btn-primary" onClick={() => void load({ refresh: true })}>
                  <RefreshCw size={17} /> Tentar novamente
                </button>
              }
            />
          </div>
        ) : syncing ? (
          <div data-testid="catalog-syncing">
            <EmptyState
              icon={<Spinner size={28} />}
              title="Sincronizando catálogo..."
              description="Estamos buscando animes e mangás na API oficial do Tomato. Os títulos aparecerão aqui automaticamente."
            />
          </div>
        ) : (
          <EmptyState
            icon={<Clapperboard size={30} />}
            title="Nenhum anime encontrado"
            description={
              page > 1
                ? 'Esta página não possui mais títulos. Volte para a página anterior ou limpe os filtros.'
                : 'Ainda não há títulos para essa combinação de filtros. Tente outro gênero ou ordenação.'
            }
            action={
              page > 1 ? (
                <button type="button" className="btn btn-primary" onClick={() => goPage(page - 1)}>
                  <ChevronLeft size={17} /> Página anterior
                </button>
              ) : hasActiveFilters ? (
                <button type="button" className="btn btn-primary" onClick={clearFilters}>
                  <FilterX size={17} /> Limpar filtros
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => void load({ refresh: true })}>
                  <RefreshCw size={17} /> Atualizar catálogo
                </button>
              )
            }
          />
        )
      )}

      {data && data.items.length > 0 && (
        <>
          <div className="anime-grid" data-testid="catalog-grid">
            {data.items.map((item: AnimeCardType) => (
              <AnimeCard key={item.id} anime={item} />
            ))}
          </div>

          <nav className="pagination" aria-label="Paginação do catálogo">
            <button
              type="button"
              className="btn btn-glass"
              disabled={page <= 1 || loading}
              onClick={() => goPage(page - 1)}
              data-testid="catalog-prev"
            >
              <ChevronLeft size={17} /> Anterior
            </button>
            <span className="pagination-info" data-testid="catalog-page-info">
              Página {page}
            </span>
            <button
              type="button"
              className="btn btn-glass"
              disabled={!data.hasMore || loading}
              onClick={() => goPage(page + 1)}
              data-testid="catalog-next"
            >
              Próxima <ChevronRight size={17} />
            </button>
          </nav>
        </>
      )}
    </div>
  );
}
