export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(value: string): number {
  const parts = value.trim().replace(',', '.').split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] ?? 0;
}

function cleanCueText(lines: string[]): string {
  return lines
    .join('\n')
    .replace(/<\/?[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\{\\[^}]+\}/g, '')
    .trim();
}

/** Parser WebVTT tolerante: ignora cabeçalhos/notas e aceita poucas variações de formatação. */
export function parseVtt(input: string): SubtitleCue[] {
  if (!input) return [];
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const timeLine = lines[timeIdx];
    const m = /^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\s*-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/.exec(timeLine);
    if (!m) continue;
    const start = (Number(m[1] ?? 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number((m[4] ?? '0').padEnd(3, '0')) / 1000;
    const end = (Number(m[5] ?? 0) * 3600) + Number(m[6]) * 60 + Number(m[7]) + Number((m[8] ?? '0').padEnd(3, '0')) / 1000;
    const body = cleanCueText(lines.slice(timeIdx + 1));
    if (!body) continue;
    cues.push({ start, end, text: body });
  }
  // Fallback para SRT que eventualmente chegue sem conversão
  if (!cues.length && text.includes('-->')) {
    const converted = text.replace(/(\d{2}:\d{2}:\d{2}),(\d{1,3})/g, '$1.$2');
    return parseVtt(`WEBVTT\n\n${converted}`);
  }
  return cues;
}

export function cuesAt(cues: SubtitleCue[], time: number): SubtitleCue[] {
  if (!cues.length) return [];
  // Busca binária pelo primeiro cue cujo fim é >= time (cues ordenados por início)
  let lo = 0;
  let hi = cues.length - 1;
  let first = cues.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].end >= time) {
      first = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  const out: SubtitleCue[] = [];
  for (let i = first; i < cues.length; i++) {
    const c = cues[i];
    if (c.start > time) break;
    if (time >= c.start - 0.001 && time <= c.end + 0.001) out.push(c);
  }
  return out;
}
