/** Normaliza texto para comparação: minúsculas, sem acentos e sem espaços nas pontas. */
export function foldText(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export interface HighlightPart {
  text: string;
  hit: boolean;
}

interface FoldedChar {
  ch: string;
  /** Índice do caractere original que gerou este caractere dobrado. */
  at: number;
}

function foldWithMap(text: string): { folded: string; map: number[] } {
  let folded = '';
  const map: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const part = text[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (let k = 0; k < part.length; k += 1) {
      folded += part[k];
      map.push(i);
    }
  }
  return { folded, map };
}

/**
 * Divide o texto em trechos destacados e normais para os termos da busca.
 * A comparação ignora acentos e maiúsculas, mas devolve o texto original.
 */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const source = String(text ?? '');
  if (!source) return [];
  const tokens = foldText(query).split(/\s+/).filter(Boolean).slice(0, 6);
  if (!tokens.length) return [{ text: source, hit: false }];

  const { folded, map } = foldWithMap(source);
  const ranges: Array<[number, number]> = [];
  for (const token of tokens) {
    let from = 0;
    while (from <= folded.length - token.length) {
      const idx = folded.indexOf(token, from);
      if (idx < 0) break;
      const startOrig = map[idx];
      const endOrig = map[idx + token.length - 1] + 1;
      ranges.push([startOrig, endOrig]);
      from = idx + Math.max(1, token.length);
    }
  }
  if (!ranges.length) return [{ text: source, hit: false }];
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  const parts: HighlightPart[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push({ text: source.slice(cursor, start), hit: false });
    parts.push({ text: source.slice(start, end), hit: true });
    cursor = end;
  }
  if (cursor < source.length) parts.push({ text: source.slice(cursor), hit: false });
  return parts;
}
