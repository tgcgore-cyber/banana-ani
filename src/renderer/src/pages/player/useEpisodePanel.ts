import { useCallback, useEffect, useRef, useState } from 'react';
import type { Episode, Season, StreamInfo } from '@shared/types';
import { api, errMsg } from '../../api';

export interface EpisodePanelState {
  seasons: Season[];
  seasonId: string;
  episodes: Episode[];
  loading: boolean;
  error: string | null;
  chooseSeason: (seasonId: string) => void;
  retry: () => void;
}

/**
 * Carrega temporadas e episódios do anime atual para o painel do player.
 * Usa cache em memória por anime/temporada e ignora respostas antigas.
 */
export function useEpisodePanel(active: boolean, info: StreamInfo | null): EpisodePanelState {
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [seasonId, setSeasonIdState] = useState('');
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const seasonsRef = useRef(new Map<string, Season[]>());
  const episodesRef = useRef(new Map<string, Episode[]>());
  const seasonIdRef = useRef('');
  const animeRef = useRef('');
  const infoRef = useRef(info);
  infoRef.current = info;

  const chooseSeason = useCallback((id: string) => {
    if (!id || id === seasonIdRef.current) return;
    seasonIdRef.current = id;
    setSeasonIdState(id);
  }, []);

  const retry = useCallback(() => {
    const current = infoRef.current;
    if (current) {
      seasonsRef.current.delete(current.animeId);
      episodesRef.current.delete(`${current.animeId}|${seasonIdRef.current}`);
    }
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!active || !info) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        let list = seasonsRef.current.get(info.animeId);
        if (!list) {
          const detail = await api().getAnime(info.animeId);
          list = detail.seasons.length ? detail.seasons : detail.details.seasons;
          seasonsRef.current.set(info.animeId, list);
        }
        if (cancelled) return;
        setSeasons(list);

        const sameAnime = animeRef.current === info.animeId;
        const existingValid = sameAnime && seasonIdRef.current && list.some((s) => s.id === seasonIdRef.current);
        const target = existingValid
          ? seasonIdRef.current
          : list.find((s) => s.id === info.seasonId)?.id ?? list[0]?.id ?? info.seasonId ?? '';
        animeRef.current = info.animeId;
        if (target !== seasonIdRef.current) {
          seasonIdRef.current = target;
          setSeasonIdState(target);
        }
        if (!target) {
          setEpisodes([]);
          setLoading(false);
          return;
        }

        const key = `${info.animeId}|${target}`;
        let eps = episodesRef.current.get(key);
        if (!eps) {
          const res = await api().getEpisodes({ animeId: info.animeId, seasonId: target, order: 'asc' });
          eps = res.episodes;
          episodesRef.current.set(key, eps);
        }
        if (cancelled) return;
        setEpisodes(eps);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setError(errMsg(err, 'Não foi possível carregar os episódios.'));
        setEpisodes([]);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [active, info, nonce, seasonId]);

  return { seasons, seasonId, episodes, loading, error, chooseSeason, retry };
}
