import type { AnimeIntroRange } from './types';

export const INTRO_MIN_SECONDS = 1;
export const INTRO_MAX_SECONDS = 600;
/** Duração máxima aceita para o formato legado (segundos a partir do início). */
const LEGACY_INTRO_MIN = 5;
const LEGACY_INTRO_MAX = 300;

function toFinite(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Normaliza um intervalo de abertura `{ start, end }`.
 * Também aceita o formato legado (número = duração em segundos a partir de 0),
 * usado por backups e dados antigos. Retorna `null` para valores inválidos.
 */
export function normalizeIntroRange(raw: unknown): AnimeIntroRange | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' || typeof raw === 'string') {
    const legacy = toFinite(raw);
    if (legacy === null) return null;
    const end = Math.min(LEGACY_INTRO_MAX, Math.max(LEGACY_INTRO_MIN, Math.round(legacy)));
    return { start: 0, end };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const startRaw = toFinite(obj.start);
  const endRaw = toFinite(obj.end);
  if (startRaw === null || endRaw === null) return null;
  const start = Math.min(INTRO_MAX_SECONDS - 1, Math.max(0, Math.floor(startRaw)));
  const end = Math.min(INTRO_MAX_SECONDS, Math.round(endRaw));
  if (!(end >= start + INTRO_MIN_SECONDS)) return null;
  return { start, end };
}

/** Igual a normalizeIntroRange, mas garante um intervalo válido (ou null). */
export function resolveIntroRange(raw: unknown): AnimeIntroRange | null {
  return normalizeIntroRange(raw);
}

/** Duração do intervalo da abertura em segundos. */
export function introLength(range: AnimeIntroRange | null | undefined): number {
  if (!range) return 0;
  return Math.max(0, Math.round(range.end - range.start));
}

/** Texto curto do intervalo, ex.: "1:30–2:45" ou "0:00–1:30". */
export function formatIntroRange(range: AnimeIntroRange | null | undefined): string {
  if (!range) return '';
  return `${formatIntroDuration(range.start)}–${formatIntroDuration(range.end)}`;
}

/**
 * Indica se o botão "Pular abertura" deve aparecer/atuar no tempo atual.
 * Só existe quando o anime tem um intervalo configurado (não há valor global).
 */
export function canSkipIntro(
  range: AnimeIntroRange | null | undefined,
  currentTime: number,
  duration?: number,
): boolean {
  if (!range) return false;
  const time = Number.isFinite(currentTime) ? currentTime : 0;
  const total = typeof duration === 'number' && Number.isFinite(duration) ? duration : 0;
  const end = total > 0 ? Math.min(range.end, total) : range.end;
  if (end - range.start < INTRO_MIN_SECONDS) return false;
  return time >= range.start - 0.5 && time < end - 0.5;
}

export function formatIntroDuration(seconds: number): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
