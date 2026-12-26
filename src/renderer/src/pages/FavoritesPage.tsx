import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Compass, Heart, RefreshCw } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { errMsg } from '../api';
import { AnimeCard, GridSkeleton, MangaCardView } from '../components/cards';
import { EmptyState, ErrorState } from '../components/ui';

type FavTab = 'animes' | 'mangas';

export default function FavoritesPage() {
  const {
    favorites,
    mangaFavorites,
    libraryLoading,
    libraryError,
    refreshFavorites,
    refreshMangaFavorites,
    toggleFavorite,
    toggleMangaFavorite,
    showToast,
  } = useApp();
  const [tab, setTab] = useState<FavTab>('animes');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    await Promise.all([refreshFavorites(), refreshMangaFavorites()]);
  }, [refreshFavorites, refreshMangaFavorites]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRemove = async (animeId: string) => {
    if (busyId) return;
    setBusyId(animeId);
    setRemoving(animeId);
    try {
      const anime = favorites.find((f) => f.id === animeId);
      await toggleFavorite(animeId);
      showToast(`“${anime?.title ?? 'Anime'}” foi removido dos favoritos.`, 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível remover dos favoritos.'), 'error');
    } finally {
      setBusyId(null);
      setRemoving(null);
    }
  };

  const handleRemoveManga = async (mangaId: string) => {
    if (busyId) return;
    const manga = mangaFavorites.find((m) => m.id === mangaId);
    if (!manga) return;
    setBusyId(mangaId);
    setRemoving(mangaId);
    try {
      await toggleMangaFavorite(manga);
      showToast(`“${manga.title}” foi removido dos favoritos.`, 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível remover dos favoritos.'), 'error');
    } finally {
      setBusyId(null);
      setRemoving(null);
    }
  };

  const list = tab === 'animes' ? favorites : mangaFavorites;
  const showInitialSkeleton = libraryLoading && list.length === 0 && !libraryError;
  const totalAnimes = favorites.length;
  const totalMangas = mangaFavorites.length;

  return (
    <div className="page favorites-page" data-testid="favorites-page">
      <header className="page-header">
        <div>
          <span className="page-eyebrow">
            <Heart size={15} /> Sua biblioteca
          </span>
          <h1>Meus favoritos</h1>
          <p className="page-subtitle">
            {tab === 'animes'
              ? favorites.length > 0
                ? `${favorites.length} ${favorites.length === 1 ? 'anime salvo' : 'animes salvos'} para assistir quando quiser.`
                : 'Salve os animes que você quer acompanhar de perto.'
              : mangaFavorites.length > 0
                ? `${mangaFavorites.length} ${mangaFavorites.length === 1 ? 'mangá salvo' : 'mangás salvos'} para ler quando quiser.`
                : 'Salve os mangás que você quer acompanhar de perto.'}
          </p>
        </div>
        <div className="page-header-actions">
          <Link to={tab === 'animes' ? '/catalogo' : '/mangas'} className="btn btn-primary btn-sm">
            {tab === 'animes' ? <Compass size={16} /> : <BookOpen size={16} />}{' '}
            {tab === 'animes' ? 'Explorar catálogo' : 'Explorar mangás'}
          </Link>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={libraryLoading} data-testid="favorites-refresh">
            <RefreshCw size={15} className={libraryLoading ? 'spin' : ''} /> Atualizar
          </button>
        </div>
      </header>

      <div className="segmented favorites-tabs" role="tablist" aria-label="Tipo de favoritos">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'animes'}
          className={`segmented-item ${tab === 'animes' ? 'is-active' : ''}`}
          onClick={() => setTab('animes')}
          data-testid="favorites-tab-animes"
        >
          Animes
          <span className="segmented-count">{totalAnimes}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'mangas'}
          className={`segmented-item ${tab === 'mangas' ? 'is-active' : ''}`}
          onClick={() => setTab('mangas')}
          data-testid="favorites-tab-mangas"
        >
          Mangás
          <span className="segmented-count">{totalMangas}</span>
        </button>
      </div>

      {showInitialSkeleton && <GridSkeleton cards={6} />}

      {tab === 'animes' && (
        <>
          {!showInitialSkeleton && libraryError && favorites.length === 0 && (
            <ErrorState message={libraryError} onRetry={() => void load()} />
          )}

          {!showInitialSkeleton && !libraryError && favorites.length === 0 && (
            <EmptyState
              icon={<Heart size={30} />}
              title="Sua lista de favoritos está vazia"
              description="Abra qualquer anime e toque em “Favoritar” para encontrá-lo rapidamente aqui."
              action={
                <Link to="/catalogo" className="btn btn-primary" data-testid="favorites-empty-explore">
                  <Compass size={17} /> Descobrir animes
                </Link>
              }
            />
          )}

          {favorites.length > 0 && (
            <div className="anime-grid" data-testid="favorites-grid" aria-busy={removing !== null}>
              {favorites.map((anime) => (
                <div key={anime.id} className={`favorite-item ${removing === anime.id ? 'is-removing' : ''}`}>
                  <AnimeCard
                    anime={anime}
                    onRemove={() => void handleRemove(anime.id)}
                    removeTitle="Remover dos favoritos"
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'mangas' && (
        <>
          {!showInitialSkeleton && mangaFavorites.length === 0 && (
            <EmptyState
              icon={<BookOpen size={30} />}
              title="Sua lista de mangás favoritos está vazia"
              description="Abra qualquer mangá e toque em “Favoritar” para encontrá-lo rapidamente aqui."
              action={
                <Link to="/mangas" className="btn btn-primary" data-testid="manga-favorites-empty-explore">
                  <BookOpen size={17} /> Descobrir mangás
                </Link>
              }
            />
          )}

          {mangaFavorites.length > 0 && (
            <div className="anime-grid" data-testid="manga-favorites-grid" aria-busy={removing !== null}>
              {mangaFavorites.map((manga) => (
                <div key={manga.id} className={`favorite-item ${removing === manga.id ? 'is-removing' : ''}`}>
                  <MangaCardView
                    manga={manga}
                    onRemove={() => void handleRemoveManga(manga.id)}
                    removeTitle="Remover dos favoritos"
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
