/**
 * Regras da fileira "Continuar assistindo".
 *
 * Cada anime aparece uma única vez. Entre os episódios em andamento do mesmo
 * anime, o cartão representa o mais avançado (temporada/episódio mais recentes),
 * para que abrir um episódio antigo por engano não o coloque à frente do atual.
 * A ordem dos cartões segue a ordem de entrada (atividade mais recente primeiro).
 */
export interface ContinueCandidate {
  animeId: string;
  episodeId: string;
  seasonName?: string;
  episodeNumber?: string | number;
  updatedAt?: number;
}

function leadingNumber(value: string | number | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (!value) return null;
  const match = /-?\d+(?:[.,]\d+)?/.exec(value);
  if (!match) return null;
  const parsed = Number(match[0].replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function isNewerEpisode(candidate: ContinueCandidate, current: ContinueCandidate): boolean {
  const candidateSeason = leadingNumber(candidate.seasonName);
  const currentSeason = leadingNumber(current.seasonName);
  if (candidateSeason !== null && currentSeason !== null && candidateSeason !== currentSeason) {
    return candidateSeason > currentSeason;
  }
  const candidateEpisode = leadingNumber(candidate.episodeNumber);
  const currentEpisode = leadingNumber(current.episodeNumber);
  if (candidateEpisode !== null && currentEpisode !== null && candidateEpisode !== currentEpisode) {
    return candidateEpisode > currentEpisode;
  }
  if (candidateEpisode !== null && currentEpisode === null) return true;
  if (candidateEpisode === null && currentEpisode !== null) return false;
  return (candidate.updatedAt ?? 0) > (current.updatedAt ?? 0);
}

export function pickOneContinuePerAnime<T extends ContinueCandidate>(items: readonly T[], limit = 10): T[] {
  const order: string[] = [];
  const chosen = new Map<string, T>();
  for (const item of items) {
    if (!item) continue;
    const key = String(item.animeId || item.episodeId || '');
    if (!key) continue;
    const current = chosen.get(key);
    if (!current) {
      chosen.set(key, item);
      order.push(key);
    } else if (isNewerEpisode(item, current)) {
      chosen.set(key, item);
    }
  }
  return order.slice(0, Math.max(0, limit)).map((key) => chosen.get(key) as T);
}
