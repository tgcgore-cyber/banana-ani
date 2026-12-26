import type { MangaChapter } from './types';
import { foldText } from './highlight';

/** Extrai o número do capítulo a partir do campo `number` ou do título. */
export function chapterNumberValue(chapter: { number?: string; title?: string; id?: string }): number | null {
  const raw = String(chapter.number ?? '').trim() || String(chapter.title ?? '');
  const match = /(\d+(?:[.,]\d+)?)/.exec(raw);
  if (!match) return null;
  const parsed = Number(match[1].replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Filtra capítulos por título, número ou scanlator (ignora acentos/maiúsculas). */
export function filterChapters(chapters: MangaChapter[], query: string): MangaChapter[] {
  const tokens = foldText(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return chapters.slice();
  return chapters.filter((c) => {
    const haystack = foldText(`${c.title ?? ''} ${c.number ?? ''} ${c.scanlator ?? ''}`);
    return tokens.every((t) => haystack.includes(t));
  });
}

/** Ordena capítulos por número; capítulos sem número mantêm a posição relativa ao final. */
export function sortChapters(chapters: MangaChapter[], order: 'asc' | 'desc'): MangaChapter[] {
  const indexed = chapters.map((chapter, index) => ({ chapter, index, num: chapterNumberValue(chapter) }));
  indexed.sort((a, b) => {
    if (a.num === null && b.num === null) return a.index - b.index;
    if (a.num === null) return 1;
    if (b.num === null) return -1;
    if (a.num !== b.num) return order === 'asc' ? a.num - b.num : b.num - a.num;
    return a.index - b.index;
  });
  return indexed.map((i) => i.chapter);
}

/** Escolhe o capítulo mais recente: maior número; empate ou ausência de número usa o primeiro da lista. */
export function pickLatestChapter(chapters: MangaChapter[]): MangaChapter | null {
  if (!chapters.length) return null;
  let best = chapters[0];
  let bestNum = chapterNumberValue(best);
  for (let i = 1; i < chapters.length; i += 1) {
    const n = chapterNumberValue(chapters[i]);
    if (n === null) continue;
    if (bestNum === null || n > bestNum) {
      best = chapters[i];
      bestNum = n;
    }
  }
  return best;
}

/**
 * Lista os capítulos publicados depois de `seenChapterId`.
 * Sem estado anterior (null) não há novidades — a primeira leitura vira a linha de base.
 */
export function findNewChapters(chapters: MangaChapter[], seenChapterId: string | null | undefined): MangaChapter[] {
  if (!seenChapterId) return [];
  const latest = pickLatestChapter(chapters);
  if (!latest || latest.id === seenChapterId) return [];
  const seenIndex = chapters.findIndex((c) => c.id === seenChapterId);
  const seen = seenIndex >= 0 ? chapters[seenIndex] : null;
  if (!seen) return [latest];
  const seenNum = chapterNumberValue(seen);
  if (seenNum !== null) {
    const newer = chapters
      .filter((c) => {
        const n = chapterNumberValue(c);
        return n !== null && n > seenNum;
      })
      .sort((a, b) => (chapterNumberValue(b) ?? 0) - (chapterNumberValue(a) ?? 0));
    return newer.length ? newer : [latest];
  }
  // Sem número: assume que a fonte devolve do mais recente para o mais antigo.
  if (seenIndex === 0) return [];
  return chapters.slice(0, seenIndex);
}
