import type {
  AnimeCard,
  AnimeIntroRange,
  ContentPref,
  HistoryEntry,
  MangaFavorite,
  MangaHistoryEntry,
  MangaProgress,
  Settings,
} from './types';
import { mergeHistory } from './mergeHistory';
import { normalizeIntroRange } from './intro';

export const BACKUP_APP = 'Banana Ani';
export const BACKUP_KIND = 'bananaani-backup';
export const BACKUP_VERSION = 1;
/** Cabeçalho usado pelo TomaPC até a 1.3.0; aceito apenas na importação. */
const LEGACY_BACKUP_APP = 'TomaPC';
const LEGACY_BACKUP_KIND = 'tomapc-backup';

export interface BackupPayload {
  app: typeof BACKUP_APP;
  kind: typeof BACKUP_KIND;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  settings?: Partial<Settings>;
  history: HistoryEntry[];
  favorites: AnimeCard[];
  mangaFavorites: MangaFavorite[];
  mangaProgress: MangaProgress[];
  mangaHistory: MangaHistoryEntry[];
  mangaChaptersRead: { mangaId: string; chapterId: string }[];
  /** Intervalo da abertura por anime (`{ start, end }` em segundos). */
  animeIntro: Record<string, AnimeIntroRange>;
  contentPrefs: Record<string, ContentPref>;
}

export interface BackupSource {
  settings?: Partial<Settings>;
  history?: HistoryEntry[];
  favorites?: AnimeCard[];
  mangaFavorites?: MangaFavorite[];
  mangaProgress?: MangaProgress[];
  mangaHistory?: MangaHistoryEntry[];
  mangaChaptersRead?: { mangaId: string; chapterId: string }[];
  animeIntro?: Record<string, AnimeIntroRange | number>;
  contentPrefs?: Record<string, ContentPref>;
}

/** Campos de configuração aceitos no backup (nada de tokens/sessão). */
const SETTINGS_KEYS: (keyof Settings)[] = [
  'accent',
  'sidebarCollapsed',
  'reduceMotion',
  'defaultQuality',
  'autoPlayNext',
  'autoNextDelay',
  'resumePlayback',
  'skipIntroEnabled',
  'autoSkipIntro',
  'defaultVolume',
  'defaultRate',
  'subtitleSize',
  'subtitleColor',
  'subtitleBackground',
  'subtitleOffset',
  'shortcuts',
  'showContinueOnHome',
  'minimizeToTray',
  'desktopNotifications',
  'rememberLastScreen',
  'autoBackup',
  'autoBackupFrequency',
  'externalPlayer',
];

function pickSettings(raw: unknown): Partial<Settings> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of SETTINGS_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key)) {
      if (key === 'shortcuts') {
        if (source.shortcuts && typeof source.shortcuts === 'object' && !Array.isArray(source.shortcuts)) {
          const shortcuts: Record<string, string> = {};
          for (const [a, combo] of Object.entries(source.shortcuts as Record<string, unknown>)) {
            if (typeof combo === 'string') shortcuts[a] = combo;
          }
          out.shortcuts = shortcuts;
        }
      } else {
        out[key] = source[key];
      }
    }
  }
  return Object.keys(out).length ? (out as Partial<Settings>) : undefined;
}

/** Monta o JSON de backup apenas com dados locais do usuário (sem tokens/sessão). */
export function buildBackupPayload(parts: BackupSource, exportedAt = new Date().toISOString()): BackupPayload {
  return {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt,
    settings: pickSettings(parts.settings),
    history: Array.isArray(parts.history) ? parts.history.map((h) => ({ ...h })) : [],
    favorites: Array.isArray(parts.favorites) ? parts.favorites.map((f) => ({ ...f })) : [],
    mangaFavorites: Array.isArray(parts.mangaFavorites) ? parts.mangaFavorites.map((f) => ({ ...f })) : [],
    mangaProgress: Array.isArray(parts.mangaProgress) ? parts.mangaProgress.map((p) => ({ ...p })) : [],
    mangaHistory: Array.isArray(parts.mangaHistory) ? parts.mangaHistory.map((h) => ({ ...h })) : [],
    mangaChaptersRead: Array.isArray(parts.mangaChaptersRead)
      ? parts.mangaChaptersRead.filter((r) => r && r.mangaId && r.chapterId).map((r) => ({ mangaId: String(r.mangaId), chapterId: String(r.chapterId) }))
      : [],
    animeIntro: sanitizeIntroMap(parts.animeIntro),
    contentPrefs: sanitizeContentPrefs(parts.contentPrefs),
  };
}

function sanitizeIntroMap(raw: unknown): Record<string, AnimeIntroRange> {
  const out: Record<string, AnimeIntroRange> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id) continue;
    const range = normalizeIntroRange(value);
    if (range) out[String(id)] = range;
  }
  return out;
}

function sanitizeContentPrefs(raw: unknown): Record<string, ContentPref> {
  const out: Record<string, ContentPref> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    const p = value as Record<string, unknown>;
    const pref: ContentPref = {};
    if (typeof p.quality === 'string' && p.quality) pref.quality = p.quality;
    if (typeof p.audio === 'string' && p.audio) pref.audio = p.audio;
    if (typeof p.subtitleId === 'string' && p.subtitleId) pref.subtitleId = p.subtitleId;
    if (Object.keys(pref).length) out[String(id)] = pref;
  }
  return out;
}

/**
 * Valida um arquivo de backup importado. Ignora campos desconhecidos (inclusive
 * eventuais tokens/sessão), exige o cabeçalho do Banana Ani (ou o cabeçalho
 * legado do TomaPC 1.3.0) e devolve dados normalizados.
 */
export function validateBackupPayload(raw: unknown): BackupPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Arquivo de backup inválido.');
  }
  const obj = raw as Record<string, unknown>;
  const currentHeader = obj.app === BACKUP_APP && obj.kind === BACKUP_KIND;
  const legacyHeader = obj.app === LEGACY_BACKUP_APP && obj.kind === LEGACY_BACKUP_KIND;
  if (!currentHeader && !legacyHeader) {
    throw new Error('Este arquivo não é um backup do Banana Ani.');
  }
  if (obj.version !== BACKUP_VERSION) {
    throw new Error('Versão de backup não suportada por esta versão do Banana Ani.');
  }
  const arr = <T>(value: unknown, check: (item: any) => boolean): T[] => {
    if (!Array.isArray(value)) return [];
    return value.filter((item) => item && typeof item === 'object' && check(item)) as T[];
  };
  const history = arr<HistoryEntry>(obj.history, (h) => typeof h.episodeId === 'string' && typeof h.animeId === 'string').map((h) => ({
    ...h,
    animeTitle: String(h.animeTitle ?? ''),
    animeCover: String(h.animeCover ?? ''),
    episodeNumber: String(h.episodeNumber ?? ''),
    episodeTitle: String(h.episodeTitle ?? ''),
    position: Number.isFinite(Number(h.position)) ? Number(h.position) : 0,
    duration: Number.isFinite(Number(h.duration)) ? Number(h.duration) : 0,
    percentage: Math.min(1, Math.max(0, Number.isFinite(Number(h.percentage)) ? Number(h.percentage) : 0)),
    updatedAt: Number.isFinite(Number(h.updatedAt)) ? Number(h.updatedAt) : Date.now(),
    completed: !!h.completed,
  }));
  const favorites = arr<AnimeCard>(obj.favorites, (f) => typeof f.id === 'string' && typeof f.title === 'string').map((f) => ({
    ...f,
    id: String(f.id),
    title: String(f.title),
    cover: String(f.cover ?? ''),
  }));
  const mangaFavorites = arr<MangaFavorite>(obj.mangaFavorites, (f) => typeof f.id === 'string' && typeof f.title === 'string').map((f) => ({
    ...f,
    id: String(f.id),
    title: String(f.title),
    cover: String(f.cover ?? ''),
    addedAt: Number.isFinite(Number(f.addedAt)) ? Number(f.addedAt) : Date.now(),
  }));
  const mangaProgress = arr<MangaProgress>(obj.mangaProgress, (p) => typeof p.mangaId === 'string' && typeof p.chapterId === 'string').map((p) => ({
    ...p,
    mangaId: String(p.mangaId),
    mangaTitle: String(p.mangaTitle ?? ''),
    mangaCover: String(p.mangaCover ?? ''),
    chapterId: String(p.chapterId),
    chapterTitle: String(p.chapterTitle ?? ''),
    page: Math.max(0, Math.floor(Number(p.page) || 0)),
    totalPages: Math.max(1, Math.floor(Number(p.totalPages) || 1)),
    pageProgress: Math.min(1, Math.max(0, Number(p.pageProgress) || 0)),
    completed: !!p.completed,
    updatedAt: Number.isFinite(Number(p.updatedAt)) ? Number(p.updatedAt) : Date.now(),
  }));
  const mangaHistory = arr<MangaHistoryEntry>(obj.mangaHistory, (h) => typeof h.mangaId === 'string' && typeof h.chapterId === 'string').map((h) => ({
    ...h,
    mangaId: String(h.mangaId),
    mangaTitle: String(h.mangaTitle ?? ''),
    mangaCover: String(h.mangaCover ?? ''),
    chapterId: String(h.chapterId),
    chapterTitle: String(h.chapterTitle ?? ''),
    page: Math.max(0, Math.floor(Number(h.page) || 0)),
    totalPages: Math.max(1, Math.floor(Number(h.totalPages) || 1)),
    progress: Math.min(1, Math.max(0, Number(h.progress) || 0)),
    completed: !!h.completed,
    updatedAt: Number.isFinite(Number(h.updatedAt)) ? Number(h.updatedAt) : Date.now(),
  }));
  const mangaChaptersRead = arr<{ mangaId: string; chapterId: string }>(
    obj.mangaChaptersRead,
    (r) => typeof r.mangaId === 'string' && typeof r.chapterId === 'string',
  ).map((r) => ({ mangaId: String(r.mangaId), chapterId: String(r.chapterId) }));

  return {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : '',
    settings: pickSettings(obj.settings),
    history: mergeHistory([], history),
    favorites,
    mangaFavorites,
    mangaProgress,
    mangaHistory,
    mangaChaptersRead,
    animeIntro: sanitizeIntroMap(obj.animeIntro),
    contentPrefs: sanitizeContentPrefs(obj.contentPrefs),
  };
}
