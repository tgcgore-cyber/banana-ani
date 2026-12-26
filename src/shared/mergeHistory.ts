import type { HistoryEntry } from './types';

/** Mescla históricos por episódio mantendo a versão mais recente de cada item. */
export function mergeHistory(existing: HistoryEntry[], incoming: HistoryEntry[]): HistoryEntry[] {
  const map = new Map<string, HistoryEntry>();
  for (const item of existing) {
    if (!item || !item.episodeId) continue;
    const prev = map.get(item.episodeId);
    if (!prev || (Number(item.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) map.set(item.episodeId, { ...item });
  }
  for (const item of incoming) {
    if (!item || !item.episodeId) continue;
    const prev = map.get(item.episodeId);
    if (!prev || (Number(item.updatedAt) || 0) > (Number(prev.updatedAt) || 0)) map.set(item.episodeId, { ...item });
  }
  return [...map.values()].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}
