import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AnimeCard,
  AnimeIntroRange,
  ContentPref,
  DownloadItem,
  DownloadStatus,
  HistoryEntry,
  MangaCard,
  MangaChapterMeta,
  MangaFavorite,
  MangaHistoryEntry,
  MangaProgress,
  MangaProgressInput,
  Mode,
  ProgressInput,
  Settings,
} from '../shared/types';
import { ACCENTS, DEFAULT_SETTINGS, DEFAULT_SHORTCUTS } from '../shared/defaults';
import { normalizeIntroRange } from '../shared/intro';
import { normalizeUpdateServerUrl } from '../shared/version';

type SqlValue = string | number | null | Uint8Array | bigint;

export interface CacheRow {
  payload: string;
  updatedAt: number;
}

export interface FavoriteRow {
  animeId: string;
  title: string;
  cover: string;
  banner?: string;
  genres?: string[];
  year?: number;
  rating?: number;
  addedAt: number;
}

/** Download offline como fica guardado no SQLite (inclui pasta local e metadados do stream). */
export interface StoredDownload extends DownloadItem {
  /** Pasta relativa dentro de dataDir()/downloads (ou caminho absoluto legado). */
  dir: string;
  /** JSON com o StreamInfo offline (demais qualidades, legendas, faixas de áudio). */
  meta: string;
}

function normalizeSettings(raw: Partial<Settings> | null | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...(raw ?? {}) } as Settings;
  if (!ACCENTS.some((a) => a.id === s.accent)) s.accent = DEFAULT_SETTINGS.accent;
  if (!['auto', 'fhd', 'mhd', 'shd'].includes(s.defaultQuality)) s.defaultQuality = 'auto';
  if (!['small', 'medium', 'large', 'xlarge'].includes(s.subtitleSize)) s.subtitleSize = 'medium';
  if (!['white', 'yellow', 'green', 'cyan'].includes(s.subtitleColor)) s.subtitleColor = 'white';
  if (!['dark', 'light', 'none'].includes(s.subtitleBackground)) s.subtitleBackground = 'dark';
  s.defaultVolume = Math.min(1, Math.max(0, Number.isFinite(s.defaultVolume) ? s.defaultVolume : 0.8));
  s.defaultRate = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].includes(s.defaultRate) ? s.defaultRate : 1;
  s.autoNextDelay = [3, 5, 8, 10].includes(s.autoNextDelay) ? s.autoNextDelay : 5;
  if (typeof s.skipIntroEnabled !== 'boolean') s.skipIntroEnabled = DEFAULT_SETTINGS.skipIntroEnabled;
  if (typeof s.autoSkipIntro !== 'boolean') s.autoSkipIntro = DEFAULT_SETTINGS.autoSkipIntro;
  if (typeof s.autoUpdate !== 'boolean') s.autoUpdate = DEFAULT_SETTINGS.autoUpdate;
  if (typeof s.minimizeToTray !== 'boolean') s.minimizeToTray = DEFAULT_SETTINGS.minimizeToTray;
  if (typeof s.desktopNotifications !== 'boolean') s.desktopNotifications = DEFAULT_SETTINGS.desktopNotifications;
  if (typeof s.rememberLastScreen !== 'boolean') s.rememberLastScreen = DEFAULT_SETTINGS.rememberLastScreen;
  if (typeof s.autoBackup !== 'boolean') s.autoBackup = DEFAULT_SETTINGS.autoBackup;
  if (!['daily', 'weekly'].includes(s.autoBackupFrequency)) s.autoBackupFrequency = DEFAULT_SETTINGS.autoBackupFrequency;
  if (!['auto', 'vlc', 'mpv'].includes(s.externalPlayer)) s.externalPlayer = DEFAULT_SETTINGS.externalPlayer;
  // Endereço do servidor de atualizações: só HTTPS (ou HTTP em loopback); inválido vira '' (usa build).
  s.updateServerUrl = normalizeUpdateServerUrl(s.updateServerUrl);
  // Campo legado (duração global de abertura): removido — cada anime tem seu próprio intervalo.
  delete (s as unknown as Record<string, unknown>).introDuration;
  s.subtitleOffset = Math.min(10, Math.max(-10, Number.isFinite(s.subtitleOffset) ? s.subtitleOffset : 0));
  s.shortcuts = { ...DEFAULT_SHORTCUTS, ...(raw?.shortcuts ?? {}) };
  // Corrige apenas valores inválidos (não texto); atalho vazio é uma escolha válida do usuário.
  for (const [action, combo] of Object.entries(s.shortcuts)) {
    if (typeof combo !== 'string') s.shortcuts[action] = DEFAULT_SHORTCUTS[action] ?? '';
  }
  return s;
}

export class Db {
  private db: DatabaseSync;

  constructor(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cache (mode TEXT NOT NULL, key TEXT NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (mode, key));
      CREATE TABLE IF NOT EXISTS history (
        mode TEXT NOT NULL, episode_id TEXT NOT NULL, anime_id TEXT NOT NULL, anime_title TEXT NOT NULL, anime_cover TEXT NOT NULL,
        season_id TEXT, season_name TEXT, episode_number TEXT NOT NULL, episode_title TEXT NOT NULL, thumbnail TEXT,
        position REAL NOT NULL, duration REAL NOT NULL, percentage REAL NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (mode, episode_id)
      );
      CREATE TABLE IF NOT EXISTS favorites (
        mode TEXT NOT NULL, anime_id TEXT NOT NULL, title TEXT NOT NULL, cover TEXT NOT NULL, banner TEXT, genres TEXT,
        year INTEGER, rating REAL, added_at INTEGER NOT NULL, PRIMARY KEY (mode, anime_id)
      );
      CREATE TABLE IF NOT EXISTS likes (mode TEXT NOT NULL, anime_id TEXT NOT NULL, liked INTEGER NOT NULL, PRIMARY KEY (mode, anime_id));
      CREATE TABLE IF NOT EXISTS search_history (mode TEXT NOT NULL, query TEXT NOT NULL, searched_at INTEGER NOT NULL, PRIMARY KEY (mode, query));
      CREATE TABLE IF NOT EXISTS catalog_index (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL DEFAULT '',
        genre_key TEXT NOT NULL DEFAULT '||',
        episodes INTEGER,
        date TEXT,
        image TEXT NOT NULL DEFAULT '',
        cover TEXT,
        banner TEXT,
        author TEXT,
        description TEXT,
        genres TEXT NOT NULL DEFAULT '[]',
        rating REAL,
        parental TEXT,
        dubbed INTEGER NOT NULL DEFAULT 0,
        source INTEGER,
        source_url TEXT,
        url TEXT,
        priority INTEGER NOT NULL DEFAULT 0,
        pop_rank INTEGER,
        recent_rank INTEGER,
        detail_cached INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (kind, id)
      );
      CREATE TABLE IF NOT EXISTS catalog_sync (
        tag TEXT PRIMARY KEY,
        next_page INTEGER NOT NULL DEFAULT 0,
        done INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS manga_favorites (
        manga_id TEXT PRIMARY KEY, title TEXT NOT NULL, cover TEXT NOT NULL, author TEXT, source INTEGER,
        source_name TEXT, genres TEXT, year INTEGER, url TEXT, source_url TEXT, added_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS manga_progress (
        manga_id TEXT PRIMARY KEY, manga_title TEXT NOT NULL, manga_cover TEXT NOT NULL, chapter_id TEXT NOT NULL,
        chapter_title TEXT NOT NULL, chapter_number TEXT, page INTEGER NOT NULL, total_pages INTEGER NOT NULL,
        next_chapter_id TEXT, next_chapter_title TEXT, completed INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS manga_history (
        manga_id TEXT NOT NULL, chapter_id TEXT NOT NULL, manga_title TEXT NOT NULL, manga_cover TEXT NOT NULL,
        chapter_title TEXT NOT NULL, chapter_number TEXT, page INTEGER NOT NULL, total_pages INTEGER NOT NULL,
        progress REAL NOT NULL, completed INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
        PRIMARY KEY (manga_id, chapter_id)
      );
      CREATE TABLE IF NOT EXISTS manga_chapters_read (
        manga_id TEXT NOT NULL, chapter_id TEXT NOT NULL, read_at INTEGER NOT NULL, PRIMARY KEY (manga_id, chapter_id)
      );
      CREATE TABLE IF NOT EXISTS anime_intro (
        anime_id TEXT PRIMARY KEY, start_seconds REAL NOT NULL, end_seconds REAL NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS content_prefs (
        anime_id TEXT PRIMARY KEY, quality TEXT, audio TEXT, subtitle_id TEXT, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS manga_updates_seen (
        manga_id TEXT PRIMARY KEY, seen_chapter_id TEXT NOT NULL, seen_chapter_title TEXT, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS downloads (
        episode_id TEXT PRIMARY KEY, anime_id TEXT NOT NULL, anime_title TEXT NOT NULL, anime_cover TEXT,
        episode_number TEXT NOT NULL, episode_title TEXT NOT NULL, season_id TEXT, season_name TEXT, thumbnail TEXT,
        quality_id TEXT NOT NULL, quality_label TEXT NOT NULL, quality_height INTEGER, kind TEXT NOT NULL,
        dir TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0,
        received_bytes INTEGER NOT NULL DEFAULT 0, total_bytes INTEGER, error TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
    `);
    // Migração: a coluna "completed" do histórico permite marcar/desmarcar episódios manualmente.
    const historyCols = this.all<{ name: string }>('PRAGMA table_info(history)');
    if (!historyCols.some((c) => c.name === 'completed')) {
      this.db.exec('ALTER TABLE history ADD COLUMN completed INTEGER NOT NULL DEFAULT 0');
      this.db.exec('UPDATE history SET completed = 1 WHERE percentage >= 0.95');
    }
    // Migração: abertura por anime passou de duração global (coluna "seconds") para intervalo { start, end }.
    const introCols = this.all<{ name: string }>('PRAGMA table_info(anime_intro)');
    if (!introCols.some((c) => c.name === 'start_seconds')) {
      let legacy: { anime_id: string; seconds: number; updated_at: number }[] = [];
      if (introCols.some((c) => c.name === 'seconds')) {
        try {
          legacy = this.all<{ anime_id: string; seconds: number; updated_at: number }>(
            'SELECT anime_id, seconds, updated_at FROM anime_intro',
          );
        } catch {
          legacy = [];
        }
      }
      this.db.exec('BEGIN');
      try {
        this.db.exec('DROP TABLE IF EXISTS anime_intro');
        this.db.exec(`CREATE TABLE anime_intro (
          anime_id TEXT PRIMARY KEY, start_seconds REAL NOT NULL, end_seconds REAL NOT NULL, updated_at INTEGER NOT NULL
        )`);
        const insert = this.db.prepare(
          'INSERT INTO anime_intro (anime_id, start_seconds, end_seconds, updated_at) VALUES (?, ?, ?, ?)',
        );
        for (const row of legacy) {
          const range = normalizeIntroRange(row.seconds);
          if (!range) continue;
          insert.run(String(row.anime_id), range.start, range.end, Number(row.updated_at) || Date.now());
        }
        this.db.exec('COMMIT');
      } catch (err) {
        try {
          this.db.exec('ROLLBACK');
        } catch {
          /* ignore */
        }
        throw err;
      }
    }
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
  }

  private all<T>(sql: string, ...params: SqlValue[]): T[] {
    return this.db.prepare(sql).all(...params) as unknown as T[];
  }

  private get<T>(sql: string, ...params: SqlValue[]): T | undefined {
    return this.db.prepare(sql).get(...params) as unknown as T | undefined;
  }

  private run(sql: string, ...params: SqlValue[]): { changes: number | bigint } {
    const res = this.db.prepare(sql).run(...params);
    return { changes: res.changes };
  }

  // ---------------- Settings ----------------
  getSettings(): Settings {
    const row = this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', 'settings');
    if (!row) return normalizeSettings(null);
    try {
      return normalizeSettings(JSON.parse(row.value));
    } catch {
      return normalizeSettings(null);
    }
  }

  saveSettings(settings: Settings): Settings {
    const normalized = normalizeSettings(settings);
    this.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      'settings',
      JSON.stringify(normalized),
    );
    return normalized;
  }

  updateSettings(patch: Partial<Settings>): Settings {
    const current = this.getSettings();
    return this.saveSettings({ ...current, ...patch, shortcuts: { ...current.shortcuts, ...(patch.shortcuts ?? {}) } });
  }

  resetSettings(): Settings {
    return this.saveSettings(normalizeSettings(null));
  }

  getRawSetting(key: string): string | null {
    const row = this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
    return row ? row.value : null;
  }

  setRawSetting(key: string, value: string): void {
    this.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      value,
    );
  }

  // ---------------- Cache ----------------
  cacheGet(mode: Mode, key: string): CacheRow | null {
    const row = this.get<{ payload: string; updated_at: number }>(
      'SELECT payload, updated_at FROM cache WHERE mode = ? AND key = ?',
      mode,
      key,
    );
    return row ? { payload: row.payload, updatedAt: row.updated_at } : null;
  }

  cacheSet(mode: Mode, key: string, payload: unknown): void {
    this.run(
      `INSERT INTO cache (mode, key, payload, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(mode, key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
      mode,
      key,
      JSON.stringify(payload),
      Date.now(),
    );
  }

  cacheDelete(mode: Mode, prefix: string): void {
    this.run('DELETE FROM cache WHERE mode = ? AND key LIKE ?', mode, `${prefix}%`);
  }

  cacheClear(mode?: Mode): void {
    if (mode) this.run('DELETE FROM cache WHERE mode = ?', mode);
    else this.run('DELETE FROM cache');
  }

  // ---------------- History ----------------
  upsertHistory(mode: Mode, input: ProgressInput, updatedAt = Date.now(), completed?: boolean): HistoryEntry {
    const duration = Math.max(0, Number(input.duration) || 0);
    const position = Math.min(duration > 0 ? duration : Number(input.position) || 0, Math.max(0, Number(input.position) || 0));
    const percentage = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;
    const done = completed ?? percentage >= 0.95;
    this.run(
      `INSERT INTO history (mode, episode_id, anime_id, anime_title, anime_cover, season_id, season_name, episode_number, episode_title, thumbnail, position, duration, percentage, updated_at, completed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(mode, episode_id) DO UPDATE SET
         anime_id = excluded.anime_id, anime_title = excluded.anime_title, anime_cover = excluded.anime_cover,
         season_id = excluded.season_id, season_name = excluded.season_name, episode_number = excluded.episode_number,
         episode_title = excluded.episode_title, thumbnail = excluded.thumbnail, position = excluded.position,
         duration = excluded.duration, percentage = excluded.percentage, updated_at = excluded.updated_at,
         completed = excluded.completed`,
      mode,
      String(input.episodeId),
      String(input.animeId),
      String(input.animeTitle ?? ''),
      String(input.animeCover ?? ''),
      input.seasonId ?? null,
      input.seasonName ?? null,
      String(input.episodeNumber ?? ''),
      String(input.episodeTitle ?? ''),
      input.thumbnail ?? null,
      position,
      duration,
      percentage,
      updatedAt,
      done ? 1 : 0,
    );
    return {
      animeId: String(input.animeId),
      animeTitle: String(input.animeTitle ?? ''),
      animeCover: String(input.animeCover ?? ''),
      episodeId: String(input.episodeId),
      seasonId: input.seasonId,
      seasonName: input.seasonName,
      episodeNumber: String(input.episodeNumber ?? ''),
      episodeTitle: String(input.episodeTitle ?? ''),
      thumbnail: input.thumbnail,
      position,
      duration,
      percentage,
      updatedAt,
      completed: done,
    };
  }

  getHistory(mode: Mode, limit = 200): HistoryEntry[] {
    const rows = this.all<Record<string, any>>(
      'SELECT * FROM history WHERE mode = ? ORDER BY updated_at DESC LIMIT ?',
      mode,
      limit,
    );
    return rows.map((r) => ({
      animeId: r.anime_id,
      animeTitle: r.anime_title,
      animeCover: r.anime_cover,
      episodeId: r.episode_id,
      seasonId: r.season_id ?? undefined,
      seasonName: r.season_name ?? undefined,
      episodeNumber: r.episode_number,
      episodeTitle: r.episode_title,
      thumbnail: r.thumbnail ?? undefined,
      position: r.position,
      duration: r.duration,
      percentage: r.percentage,
      updatedAt: r.updated_at,
      completed: r.completed === undefined || r.completed === null ? r.percentage >= 0.95 : !!r.completed,
    }));
  }

  /** Marca um episódio como assistido (100%) ou desmarcado (remove do histórico). */
  setEpisodeWatched(mode: Mode, input: ProgressInput, watched: boolean, updatedAt = Date.now()): HistoryEntry | null {
    if (!watched) {
      this.removeHistory(mode, String(input.episodeId));
      return null;
    }
    return this.upsertHistory(mode, { ...input, position: 1, duration: 1 }, updatedAt, true);
  }

  /** Marca/desmarca vários episódios em uma única transação (ex.: temporada inteira). */
  setEpisodesWatched(mode: Mode, inputs: ProgressInput[], watched: boolean, updatedAt = Date.now()): void {
    if (!Array.isArray(inputs) || !inputs.length) return;
    this.tx(() => {
      for (const input of inputs) {
        if (!input || !input.episodeId || !input.animeId) continue;
        this.setEpisodeWatched(mode, input, watched, updatedAt);
      }
    });
  }

  getHistoryEntry(mode: Mode, episodeId: string): HistoryEntry | null {
    return this.getHistory(mode).find((h) => h.episodeId === episodeId) ?? null;
  }

  removeHistory(mode: Mode, episodeId: string): void {
    this.run('DELETE FROM history WHERE mode = ? AND episode_id = ?', mode, episodeId);
  }

  clearHistory(mode: Mode): void {
    this.run('DELETE FROM history WHERE mode = ?', mode);
  }

  // ---------------- Favorites ----------------
  getFavorites(mode: Mode): FavoriteRow[] {
    const rows = this.all<Record<string, any>>('SELECT * FROM favorites WHERE mode = ? ORDER BY added_at DESC', mode);
    return rows.map((r) => ({
      animeId: r.anime_id,
      title: r.title,
      cover: r.cover,
      banner: r.banner ?? undefined,
      genres: safeParseArray(r.genres),
      year: r.year ?? undefined,
      rating: r.rating ?? undefined,
      addedAt: r.added_at,
    }));
  }

  getFavorite(mode: Mode, animeId: string): FavoriteRow | null {
    return this.getFavorites(mode).find((f) => f.animeId === animeId) ?? null;
  }

  addFavorite(mode: Mode, card: Partial<AnimeCard> & { id: string; title: string; cover: string }, addedAt = Date.now()): void {
    this.run(
      `INSERT INTO favorites (mode, anime_id, title, cover, banner, genres, year, rating, added_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(mode, anime_id) DO UPDATE SET title = excluded.title, cover = excluded.cover, banner = excluded.banner,
         genres = excluded.genres, year = excluded.year, rating = excluded.rating`,
      mode,
      String(card.id),
      String(card.title),
      String(card.cover ?? ''),
      card.banner ?? null,
      card.genres ? JSON.stringify(card.genres) : null,
      card.year ?? null,
      card.rating ?? null,
      addedAt,
    );
  }

  removeFavorite(mode: Mode, animeId: string): void {
    this.run('DELETE FROM favorites WHERE mode = ? AND anime_id = ?', mode, animeId);
  }

  replaceFavorites(mode: Mode, cards: (Partial<AnimeCard> & { id: string; title: string; cover: string })[]): void {
    this.run('DELETE FROM favorites WHERE mode = ?', mode);
    const now = Date.now();
    cards.forEach((card, i) => this.addFavorite(mode, card, now - i));
  }

  // ---------------- Mangá: favoritos ----------------
  getMangaFavorites(): MangaFavorite[] {
    const rows = this.all<Record<string, any>>('SELECT * FROM manga_favorites ORDER BY added_at DESC');
    return rows.map((r) => ({
      id: String(r.manga_id),
      title: String(r.title),
      cover: String(r.cover ?? ''),
      author: r.author ?? undefined,
      source: r.source ?? undefined,
      sourceName: r.source_name ?? undefined,
      genres: safeParseArray(r.genres),
      year: r.year ?? undefined,
      url: r.url ?? undefined,
      sourceUrl: r.source_url ?? undefined,
      addedAt: Number(r.added_at) || 0,
    }));
  }

  isMangaFavorite(mangaId: string): boolean {
    return !!this.get<{ one: number }>('SELECT 1 AS one FROM manga_favorites WHERE manga_id = ?', String(mangaId));
  }

  addMangaFavorite(card: Partial<MangaCard> & { id: string; title: string; cover?: string }, addedAt = Date.now()): void {
    this.run(
      `INSERT INTO manga_favorites (manga_id, title, cover, author, source, source_name, genres, year, url, source_url, added_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(manga_id) DO UPDATE SET title = excluded.title, cover = excluded.cover, author = excluded.author,
         source = excluded.source, source_name = excluded.source_name, genres = excluded.genres, year = excluded.year,
         url = excluded.url, source_url = excluded.source_url`,
      String(card.id),
      String(card.title),
      String(card.cover ?? ''),
      card.author ?? null,
      card.source ?? null,
      card.sourceName ?? null,
      card.genres ? JSON.stringify(card.genres) : null,
      card.year ?? null,
      card.url ?? null,
      card.sourceUrl ?? null,
      addedAt,
    );
  }

  toggleMangaFavorite(card: Partial<MangaCard> & { id: string; title: string; cover?: string }, addedAt = Date.now()): boolean {
    if (this.isMangaFavorite(card.id)) {
      this.run('DELETE FROM manga_favorites WHERE manga_id = ?', String(card.id));
      return false;
    }
    this.addMangaFavorite(card, addedAt);
    return true;
  }

  removeMangaFavorite(mangaId: string): void {
    this.run('DELETE FROM manga_favorites WHERE manga_id = ?', String(mangaId));
  }

  // ---------------- Mangá: progresso / histórico / lidos ----------------
  private rowToMangaProgress(r: Record<string, any>): MangaProgress {
    const totalPages = Math.max(1, Number(r.total_pages) || 1);
    const page = Math.min(totalPages - 1, Math.max(0, Number(r.page) || 0));
    return {
      mangaId: String(r.manga_id),
      mangaTitle: String(r.manga_title ?? ''),
      mangaCover: String(r.manga_cover ?? ''),
      chapterId: String(r.chapter_id),
      chapterTitle: String(r.chapter_title ?? ''),
      chapterNumber: r.chapter_number ?? undefined,
      page,
      totalPages,
      nextChapterId: r.next_chapter_id ?? undefined,
      nextChapterTitle: r.next_chapter_title ?? undefined,
      pageProgress: Math.min(1, Math.max(0, (page + 1) / totalPages)),
      completed: !!r.completed,
      updatedAt: Number(r.updated_at) || 0,
    };
  }

  private rowToMangaHistory(r: Record<string, any>): MangaHistoryEntry {
    const totalPages = Math.max(1, Number(r.total_pages) || 1);
    return {
      mangaId: String(r.manga_id),
      mangaTitle: String(r.manga_title ?? ''),
      mangaCover: String(r.manga_cover ?? ''),
      chapterId: String(r.chapter_id),
      chapterTitle: String(r.chapter_title ?? ''),
      chapterNumber: r.chapter_number ?? undefined,
      page: Math.min(totalPages - 1, Math.max(0, Number(r.page) || 0)),
      totalPages,
      progress: Math.min(1, Math.max(0, Number(r.progress) || 0)),
      updatedAt: Number(r.updated_at) || 0,
      completed: !!r.completed,
    };
  }

  saveMangaProgress(input: MangaProgressInput, updatedAt = Date.now()): MangaProgress {
    const totalPages = Math.max(1, Math.floor(Number(input.totalPages) || 1));
    const page = Math.min(totalPages - 1, Math.max(0, Math.floor(Number(input.page) || 0)));
    const completed = !!input.completed || page >= totalPages - 1;
    const progress = Math.min(1, Math.max(0, (page + 1) / totalPages));
    const mangaId = String(input.mangaId);
    const chapterId = String(input.chapterId);
    const mangaTitle = String(input.mangaTitle ?? '');
    const mangaCover = String(input.mangaCover ?? '');
    const chapterTitle = String(input.chapterTitle ?? '');
    const chapterNumber = input.chapterNumber ?? null;
    this.run(
      `INSERT INTO manga_progress (manga_id, manga_title, manga_cover, chapter_id, chapter_title, chapter_number, page, total_pages, next_chapter_id, next_chapter_title, completed, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(manga_id) DO UPDATE SET manga_title = excluded.manga_title, manga_cover = excluded.manga_cover,
         chapter_id = excluded.chapter_id, chapter_title = excluded.chapter_title, chapter_number = excluded.chapter_number,
         page = excluded.page, total_pages = excluded.total_pages, next_chapter_id = excluded.next_chapter_id,
         next_chapter_title = excluded.next_chapter_title, completed = excluded.completed, updated_at = excluded.updated_at`,
      mangaId,
      mangaTitle,
      mangaCover,
      chapterId,
      chapterTitle,
      chapterNumber,
      page,
      totalPages,
      input.nextChapterId ?? null,
      input.nextChapterTitle ?? null,
      completed ? 1 : 0,
      updatedAt,
    );
    this.run(
      `INSERT INTO manga_history (manga_id, chapter_id, manga_title, manga_cover, chapter_title, chapter_number, page, total_pages, progress, completed, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(manga_id, chapter_id) DO UPDATE SET manga_title = excluded.manga_title, manga_cover = excluded.manga_cover,
         chapter_title = excluded.chapter_title, chapter_number = excluded.chapter_number, page = excluded.page,
         total_pages = excluded.total_pages, progress = excluded.progress, completed = excluded.completed, updated_at = excluded.updated_at`,
      mangaId,
      chapterId,
      mangaTitle,
      mangaCover,
      chapterTitle,
      chapterNumber,
      page,
      totalPages,
      progress,
      completed ? 1 : 0,
      updatedAt,
    );
    if (completed) this.setMangaChapterRead(mangaId, chapterId, true, updatedAt);
    return this.getMangaProgress(mangaId) as MangaProgress;
  }

  getMangaProgress(mangaId: string): MangaProgress | null {
    const row = this.get<Record<string, any>>('SELECT * FROM manga_progress WHERE manga_id = ?', String(mangaId));
    return row ? this.rowToMangaProgress(row) : null;
  }

  getMangaProgressList(limit = 20): MangaProgress[] {
    return this.all<Record<string, any>>('SELECT * FROM manga_progress ORDER BY updated_at DESC LIMIT ?', limit).map((r) => this.rowToMangaProgress(r));
  }

  getMangaHistory(limit = 200): MangaHistoryEntry[] {
    return this.all<Record<string, any>>('SELECT * FROM manga_history ORDER BY updated_at DESC LIMIT ?', limit).map((r) => this.rowToMangaHistory(r));
  }

  removeMangaHistory(mangaId: string, chapterId: string): void {
    this.run('DELETE FROM manga_history WHERE manga_id = ? AND chapter_id = ?', String(mangaId), String(chapterId));
  }

  /** Importa uma entrada de histórico de mangá mantendo a mais recente em conflitos. */
  importMangaHistoryEntry(h: MangaHistoryEntry): void {
    this.run(
      `INSERT INTO manga_history (manga_id, chapter_id, manga_title, manga_cover, chapter_title, chapter_number, page, total_pages, progress, completed, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(manga_id, chapter_id) DO UPDATE SET manga_title = excluded.manga_title, manga_cover = excluded.manga_cover,
         chapter_title = excluded.chapter_title, chapter_number = excluded.chapter_number, page = excluded.page,
         total_pages = excluded.total_pages, progress = excluded.progress, completed = excluded.completed, updated_at = excluded.updated_at
       WHERE excluded.updated_at > manga_history.updated_at`,
      String(h.mangaId),
      String(h.chapterId),
      String(h.mangaTitle ?? ''),
      String(h.mangaCover ?? ''),
      String(h.chapterTitle ?? ''),
      h.chapterNumber ?? null,
      Math.max(0, Math.floor(Number(h.page) || 0)),
      Math.max(1, Math.floor(Number(h.totalPages) || 1)),
      Math.min(1, Math.max(0, Number(h.progress) || 0)),
      h.completed ? 1 : 0,
      Number(h.updatedAt) || Date.now(),
    );
  }

  clearMangaHistory(): void {
    this.run('DELETE FROM manga_history');
  }

  getMangaReadChapters(mangaId: string): string[] {
    const rows = this.all<{ chapter_id: string }>('SELECT chapter_id FROM manga_chapters_read WHERE manga_id = ? ORDER BY read_at DESC', String(mangaId));
    return rows.map((r) => String(r.chapter_id));
  }

  getAllMangaReadChapters(): { mangaId: string; chapterId: string }[] {
    return this.all<{ manga_id: string; chapter_id: string }>('SELECT manga_id, chapter_id FROM manga_chapters_read').map((r) => ({
      mangaId: String(r.manga_id),
      chapterId: String(r.chapter_id),
    }));
  }

  setMangaChapterRead(mangaId: string, chapterId: string, read: boolean, updatedAt = Date.now()): void {
    if (!read) {
      this.run('DELETE FROM manga_chapters_read WHERE manga_id = ? AND chapter_id = ?', String(mangaId), String(chapterId));
      return;
    }
    this.run(
      `INSERT INTO manga_chapters_read (manga_id, chapter_id, read_at) VALUES (?, ?, ?)
       ON CONFLICT(manga_id, chapter_id) DO UPDATE SET read_at = excluded.read_at`,
      String(mangaId),
      String(chapterId),
      updatedAt,
    );
  }

  /** Marca um capítulo como lido manualmente e registra no histórico de mangás. */
  recordMangaChapterRead(mangaId: string, chapterId: string, meta: MangaChapterMeta, updatedAt = Date.now()): void {
    const id = String(mangaId);
    const cid = String(chapterId);
    this.setMangaChapterRead(id, cid, true, updatedAt);
    this.run(
      `INSERT INTO manga_history (manga_id, chapter_id, manga_title, manga_cover, chapter_title, chapter_number, page, total_pages, progress, completed, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1, 1, ?)
       ON CONFLICT(manga_id, chapter_id) DO UPDATE SET manga_title = excluded.manga_title, manga_cover = excluded.manga_cover,
         chapter_title = excluded.chapter_title, chapter_number = excluded.chapter_number, page = 1, total_pages = 1,
         progress = 1, completed = 1, updated_at = excluded.updated_at`,
      id,
      cid,
      String(meta.mangaTitle ?? ''),
      String(meta.mangaCover ?? ''),
      String(meta.chapterTitle ?? ''),
      meta.chapterNumber ?? null,
      updatedAt,
    );
  }

  // ---------------- Player: abertura por anime / preferências por conteúdo ----------------
  getAnimeIntros(): Record<string, AnimeIntroRange> {
    const out: Record<string, AnimeIntroRange> = {};
    for (const row of this.all<{ anime_id: string; start_seconds: number; end_seconds: number }>(
      'SELECT anime_id, start_seconds, end_seconds FROM anime_intro',
    )) {
      const range = normalizeIntroRange({ start: row.start_seconds, end: row.end_seconds });
      if (range) out[String(row.anime_id)] = range;
    }
    return out;
  }

  getAnimeIntro(animeId: string): AnimeIntroRange | null {
    const row = this.get<{ start_seconds: number; end_seconds: number }>(
      'SELECT start_seconds, end_seconds FROM anime_intro WHERE anime_id = ?',
      String(animeId),
    );
    if (!row) return null;
    return normalizeIntroRange({ start: row.start_seconds, end: row.end_seconds });
  }

  setAnimeIntro(
    animeId: string,
    range: AnimeIntroRange | number | null,
    updatedAt = Date.now(),
  ): Record<string, AnimeIntroRange> {
    const normalized = normalizeIntroRange(range);
    if (!normalized) {
      this.run('DELETE FROM anime_intro WHERE anime_id = ?', String(animeId));
    } else {
      this.run(
        `INSERT INTO anime_intro (anime_id, start_seconds, end_seconds, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(anime_id) DO UPDATE SET start_seconds = excluded.start_seconds,
           end_seconds = excluded.end_seconds, updated_at = excluded.updated_at`,
        String(animeId),
        normalized.start,
        normalized.end,
        updatedAt,
      );
    }
    return this.getAnimeIntros();
  }

  // ---------------- Downloads offline de episódios ----------------
  getDownloads(): StoredDownload[] {
    return this.all<Record<string, any>>('SELECT * FROM downloads ORDER BY created_at ASC, episode_id ASC').map(rowToStoredDownload);
  }

  getDownload(episodeId: string): StoredDownload | null {
    const row = this.get<Record<string, any>>('SELECT * FROM downloads WHERE episode_id = ?', String(episodeId));
    return row ? rowToStoredDownload(row) : null;
  }

  saveDownload(download: StoredDownload): void {
    this.run(
      `INSERT INTO downloads (
         episode_id, anime_id, anime_title, anime_cover, episode_number, episode_title, season_id, season_name,
         thumbnail, quality_id, quality_label, quality_height, kind, dir, meta, status, progress,
         received_bytes, total_bytes, error, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(episode_id) DO UPDATE SET
         anime_id = excluded.anime_id, anime_title = excluded.anime_title, anime_cover = excluded.anime_cover,
         episode_number = excluded.episode_number, episode_title = excluded.episode_title,
         season_id = excluded.season_id, season_name = excluded.season_name, thumbnail = excluded.thumbnail,
         quality_id = excluded.quality_id, quality_label = excluded.quality_label,
         quality_height = excluded.quality_height, kind = excluded.kind, dir = excluded.dir, meta = excluded.meta,
         status = excluded.status, progress = excluded.progress, received_bytes = excluded.received_bytes,
         total_bytes = excluded.total_bytes, error = excluded.error, updated_at = excluded.updated_at`,
      String(download.episodeId),
      String(download.animeId),
      String(download.animeTitle ?? ''),
      download.animeCover ?? null,
      String(download.episodeNumber ?? ''),
      String(download.episodeTitle ?? ''),
      download.seasonId ?? null,
      download.seasonName ?? null,
      download.thumbnail ?? null,
      String(download.qualityId ?? ''),
      String(download.qualityLabel ?? ''),
      download.qualityHeight ?? null,
      download.kind === 'hls' ? 'hls' : 'mp4',
      String(download.dir ?? ''),
      String(download.meta ?? '{}'),
      String(download.status),
      Number.isFinite(download.progress) ? Math.min(100, Math.max(0, download.progress)) : 0,
      Math.max(0, Math.round(Number(download.receivedBytes) || 0)),
      download.totalBytes === null || download.totalBytes === undefined ? null : Math.max(0, Math.round(Number(download.totalBytes) || 0)),
      download.error ?? null,
      Number(download.createdAt) || Date.now(),
      Number(download.updatedAt) || Date.now(),
    );
  }

  updateDownload(
    episodeId: string,
    patch: Partial<Pick<StoredDownload, 'status' | 'progress' | 'receivedBytes' | 'totalBytes' | 'error' | 'updatedAt'>>,
  ): StoredDownload | null {
    const current = this.getDownload(episodeId);
    if (!current) return null;
    const updated: StoredDownload = { ...current, ...patch };
    if (!('error' in patch)) updated.error = current.error;
    this.saveDownload(updated);
    return this.getDownload(episodeId);
  }

  removeDownload(episodeId: string): void {
    this.run('DELETE FROM downloads WHERE episode_id = ?', String(episodeId));
  }

  /** Marca downloads interrompidos por fechamento do app como erro (permite tentar de novo). */
  markInterruptedDownloads(now = Date.now()): number {
    const res = this.run(
      `UPDATE downloads SET status = 'error', error = ?, updated_at = ?
       WHERE status IN ('queued', 'downloading', 'processing')`,
      'Download interrompido. Tente novamente.',
      now,
    );
    return Number(res.changes) || 0;
  }

  getContentPref(animeId: string): ContentPref | undefined {
    const row = this.get<Record<string, any>>('SELECT quality, audio, subtitle_id FROM content_prefs WHERE anime_id = ?', String(animeId));
    if (!row) return undefined;
    const pref: ContentPref = {};
    if (row.quality) pref.quality = String(row.quality);
    if (row.audio) pref.audio = String(row.audio);
    if (row.subtitle_id) pref.subtitleId = String(row.subtitle_id);
    return Object.keys(pref).length ? pref : undefined;
  }

  getAllContentPrefs(): Record<string, ContentPref> {
    const out: Record<string, ContentPref> = {};
    for (const row of this.all<Record<string, any>>('SELECT anime_id, quality, audio, subtitle_id FROM content_prefs')) {
      const pref: ContentPref = {};
      if (row.quality) pref.quality = String(row.quality);
      if (row.audio) pref.audio = String(row.audio);
      if (row.subtitle_id) pref.subtitleId = String(row.subtitle_id);
      if (Object.keys(pref).length) out[String(row.anime_id)] = pref;
    }
    return out;
  }

  saveContentPref(animeId: string, pref: ContentPref, updatedAt = Date.now()): void {
    const quality = typeof pref.quality === 'string' && pref.quality.trim() ? pref.quality.trim() : null;
    const audio = typeof pref.audio === 'string' && pref.audio.trim() ? pref.audio.trim() : null;
    const subtitleId = typeof pref.subtitleId === 'string' && pref.subtitleId.trim() ? pref.subtitleId.trim() : null;
    if (!quality && !audio && !subtitleId) {
      this.run('DELETE FROM content_prefs WHERE anime_id = ?', String(animeId));
      return;
    }
    this.run(
      `INSERT INTO content_prefs (anime_id, quality, audio, subtitle_id, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(anime_id) DO UPDATE SET quality = excluded.quality, audio = excluded.audio,
         subtitle_id = excluded.subtitle_id, updated_at = excluded.updated_at`,
      String(animeId),
      quality,
      audio,
      subtitleId,
      updatedAt,
    );
  }

  // ---------------- Atualizações de mangás (capítulos novos) ----------------
  getUpdateSeen(mangaId: string): { chapterId: string; chapterTitle?: string } | null {
    const row = this.get<{ seen_chapter_id: string; seen_chapter_title: string | null }>(
      'SELECT seen_chapter_id, seen_chapter_title FROM manga_updates_seen WHERE manga_id = ?',
      String(mangaId),
    );
    if (!row) return null;
    return { chapterId: String(row.seen_chapter_id), chapterTitle: row.seen_chapter_title ?? undefined };
  }

  getUpdatesSeen(): Record<string, { chapterId: string; chapterTitle?: string }> {
    const out: Record<string, { chapterId: string; chapterTitle?: string }> = {};
    for (const row of this.all<Record<string, any>>('SELECT manga_id, seen_chapter_id, seen_chapter_title FROM manga_updates_seen')) {
      out[String(row.manga_id)] = { chapterId: String(row.seen_chapter_id), chapterTitle: row.seen_chapter_title ?? undefined };
    }
    return out;
  }

  setUpdateSeen(mangaId: string, chapterId: string, chapterTitle?: string, updatedAt = Date.now()): void {
    this.run(
      `INSERT INTO manga_updates_seen (manga_id, seen_chapter_id, seen_chapter_title, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(manga_id) DO UPDATE SET seen_chapter_id = excluded.seen_chapter_id,
         seen_chapter_title = excluded.seen_chapter_title, updated_at = excluded.updated_at`,
      String(mangaId),
      String(chapterId),
      chapterTitle ?? null,
      updatedAt,
    );
  }

  // ---------------- Likes ----------------
  isLiked(mode: Mode, animeId: string): boolean {
    const row = this.get<{ liked: number }>('SELECT liked FROM likes WHERE mode = ? AND anime_id = ?', mode, animeId);
    return !!row?.liked;
  }

  setLiked(mode: Mode, animeId: string, liked: boolean): void {
    this.run(
      `INSERT INTO likes (mode, anime_id, liked) VALUES (?, ?, ?)
       ON CONFLICT(mode, anime_id) DO UPDATE SET liked = excluded.liked`,
      mode,
      animeId,
      liked ? 1 : 0,
    );
  }

  // ---------------- Search history ----------------
  addSearch(mode: Mode, query: string): void {
    const q = query.trim();
    if (q.length < 2) return;
    this.run(
      `INSERT INTO search_history (mode, query, searched_at) VALUES (?, ?, ?)
       ON CONFLICT(mode, query) DO UPDATE SET searched_at = excluded.searched_at`,
      mode,
      q,
      Date.now(),
    );
  }

  getSearchHistory(mode: Mode, limit = 8): string[] {
    const rows = this.all<{ query: string }>(
      'SELECT query FROM search_history WHERE mode = ? ORDER BY searched_at DESC LIMIT ?',
      mode,
      limit,
    );
    return rows.map((r) => r.query);
  }

  clearSearchHistory(mode: Mode): void {
    this.run('DELETE FROM search_history WHERE mode = ?', mode);
  }

  // ---------------- Catálogo local (índice de busca) ----------------
  countCatalog(): { anime: number; manga: number } {
    const rows = this.all<{ kind: string; c: number }>('SELECT kind, COUNT(*) AS c FROM catalog_index GROUP BY kind');
    const out = { anime: 0, manga: 0 };
    for (const r of rows) {
      if (r.kind === 'anime') out.anime = r.c;
      else if (r.kind === 'manga') out.manga = r.c;
    }
    return out;
  }

  getCatalogRow(kind: CatalogKind, id: string): CatalogRow | null {
    const row = this.get<Record<string, any>>('SELECT * FROM catalog_index WHERE kind = ? AND id = ?', kind, String(id));
    return row ? rowToCatalogRow(row) : null;
  }

  getCatalogRows(kind: CatalogKind, ids: string[]): Map<string, CatalogRow> {
    const out = new Map<string, CatalogRow>();
    const unique = [...new Set(ids.map(String).filter(Boolean))];
    for (let i = 0; i < unique.length; i += 400) {
      const chunk = unique.slice(i, i + 400);
      const marks = chunk.map(() => '?').join(',');
      const rows = this.all<Record<string, any>>(`SELECT * FROM catalog_index WHERE kind = ? AND id IN (${marks})`, kind, ...chunk);
      for (const r of rows) {
        const row = rowToCatalogRow(r);
        out.set(row.id, row);
      }
    }
    return out;
  }

  upsertCatalogSearchItems(items: CatalogSearchItemInput[]): void {
    if (!items.length) return;
    const stmt = this.db.prepare(`
      INSERT INTO catalog_index (kind, id, name, name_key, genre_key, episodes, date, image, genres, priority, updated_at, detail_cached)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      ON CONFLICT(kind, id) DO UPDATE SET
        name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE catalog_index.name END,
        name_key = CASE WHEN excluded.name <> '' THEN excluded.name_key ELSE catalog_index.name_key END,
        genre_key = CASE WHEN catalog_index.detail_cached = 0 AND excluded.genre_key <> '||' THEN excluded.genre_key ELSE catalog_index.genre_key END,
        genres = CASE WHEN catalog_index.detail_cached = 0 AND excluded.genres <> '[]' THEN excluded.genres ELSE catalog_index.genres END,
        episodes = CASE WHEN catalog_index.detail_cached = 1 THEN COALESCE(catalog_index.episodes, excluded.episodes) ELSE COALESCE(excluded.episodes, catalog_index.episodes) END,
        date = COALESCE(excluded.date, catalog_index.date),
        image = CASE WHEN excluded.image <> '' THEN excluded.image ELSE catalog_index.image END,
        priority = COALESCE(excluded.priority, catalog_index.priority),
        updated_at = excluded.updated_at
    `);
    const now = Date.now();
    this.tx(() => {
      for (const it of items) {
        const genres = (it.genres ?? []).map((g) => String(g).trim()).filter(Boolean);
        stmt.run(
          it.kind,
          String(it.id),
          it.name,
          foldText(it.name),
          genreKey(genres),
          it.episodes ?? null,
          it.date ?? null,
          it.image ?? '',
          JSON.stringify(genres),
          it.priority ?? 0,
          now,
        );
      }
    });
  }

  upsertCatalogAnimeDetail(d: CatalogAnimeDetailInput): void {
    const genres = (d.genres ?? []).map((g) => String(g).trim()).filter(Boolean);
    const date = d.year !== undefined && d.year !== null && String(d.year).trim() !== '' ? String(d.year).trim() : null;
    this.run(
      `INSERT INTO catalog_index (kind, id, name, name_key, genre_key, episodes, date, image, cover, banner, description, genres, rating, parental, dubbed, detail_cached, updated_at)
       VALUES ('anime', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(kind, id) DO UPDATE SET
         name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE catalog_index.name END,
         name_key = CASE WHEN excluded.name <> '' THEN excluded.name_key ELSE catalog_index.name_key END,
         genre_key = CASE WHEN excluded.genre_key <> '||' THEN excluded.genre_key ELSE catalog_index.genre_key END,
         genres = CASE WHEN excluded.genres <> '[]' THEN excluded.genres ELSE catalog_index.genres END,
         episodes = COALESCE(excluded.episodes, catalog_index.episodes),
         date = COALESCE(excluded.date, catalog_index.date),
         image = CASE WHEN excluded.image <> '' THEN excluded.image ELSE catalog_index.image END,
         cover = CASE WHEN excluded.cover <> '' THEN excluded.cover ELSE catalog_index.cover END,
         banner = CASE WHEN excluded.banner <> '' THEN excluded.banner ELSE catalog_index.banner END,
         description = CASE WHEN excluded.description <> '' THEN excluded.description ELSE catalog_index.description END,
         rating = COALESCE(excluded.rating, catalog_index.rating),
         parental = COALESCE(excluded.parental, catalog_index.parental),
         dubbed = excluded.dubbed,
         detail_cached = 1,
         updated_at = excluded.updated_at`,
      String(d.id),
      d.name ?? '',
      foldText(d.name ?? ''),
      genreKey(genres),
      d.episodes ?? null,
      date,
      d.image ?? '',
      d.cover ?? '',
      d.banner ?? '',
      d.description ?? '',
      JSON.stringify(genres),
      d.rating ?? null,
      d.parental ?? null,
      d.dubbed ? 1 : 0,
      Date.now(),
    );
  }

  upsertCatalogMangaDetail(d: CatalogMangaDetailInput): void {
    const genres = (d.genres ?? []).map((g) => String(g).trim()).filter(Boolean);
    const date = d.year !== undefined && d.year !== null && String(d.year).trim() !== '' ? String(d.year).trim() : null;
    const cover = d.cover ?? '';
    this.run(
      `INSERT INTO catalog_index (kind, id, name, name_key, genre_key, date, image, cover, author, description, genres, source, source_url, url, detail_cached, updated_at)
       VALUES ('manga', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(kind, id) DO UPDATE SET
         name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE catalog_index.name END,
         name_key = CASE WHEN excluded.name <> '' THEN excluded.name_key ELSE catalog_index.name_key END,
         genre_key = CASE WHEN excluded.genre_key <> '||' THEN excluded.genre_key ELSE catalog_index.genre_key END,
         genres = CASE WHEN excluded.genres <> '[]' THEN excluded.genres ELSE catalog_index.genres END,
         date = COALESCE(excluded.date, catalog_index.date),
         image = CASE WHEN excluded.image <> '' THEN excluded.image ELSE catalog_index.image END,
         cover = CASE WHEN excluded.cover <> '' THEN excluded.cover ELSE catalog_index.cover END,
         author = CASE WHEN excluded.author <> '' THEN excluded.author ELSE catalog_index.author END,
         description = CASE WHEN excluded.description <> '' THEN excluded.description ELSE catalog_index.description END,
         source = COALESCE(excluded.source, catalog_index.source),
         source_url = CASE WHEN excluded.source_url <> '' THEN excluded.source_url ELSE catalog_index.source_url END,
         url = CASE WHEN excluded.url <> '' THEN excluded.url ELSE catalog_index.url END,
         detail_cached = 1,
         updated_at = excluded.updated_at`,
      String(d.id),
      d.name ?? '',
      foldText(d.name ?? ''),
      genreKey(genres),
      date,
      d.image ?? cover,
      cover,
      d.author ?? '',
      d.description ?? '',
      JSON.stringify(genres),
      d.source ?? null,
      d.sourceUrl ?? '',
      d.url ?? '',
      Date.now(),
    );
  }

  setCatalogRanks(kind: CatalogKind, popularIds: string[], recentIds: string[]): void {
    this.tx(() => {
      this.run('UPDATE catalog_index SET pop_rank = NULL, recent_rank = NULL WHERE kind = ?', kind);
      const popStmt = this.db.prepare('UPDATE catalog_index SET pop_rank = ? WHERE kind = ? AND id = ?');
      const seen = new Set<string>();
      let rank = 0;
      for (const id of popularIds) {
        const key = String(id);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        rank += 1;
        popStmt.run(rank, kind, key);
      }
      const recentStmt = this.db.prepare('UPDATE catalog_index SET recent_rank = ? WHERE kind = ? AND id = ?');
      const seenRecent = new Set<string>();
      rank = 0;
      for (const id of recentIds) {
        const key = String(id);
        if (!key || seenRecent.has(key)) continue;
        seenRecent.add(key);
        rank += 1;
        recentStmt.run(rank, kind, key);
      }
    });
  }

  queryCatalog(
    kind: CatalogKind,
    opts: {
      query?: string;
      tag?: string;
      sort?: 'catalog' | 'popular' | 'recent' | 'year' | 'az' | 'rating';
      limit: number;
      offset: number;
    },
  ): { rows: CatalogRow[]; total: number } {
    const where: string[] = ['kind = ?'];
    const params: SqlValue[] = [kind];
    const tag = (opts.tag ?? '').trim();
    if (tag) {
      where.push("genre_key LIKE ? ESCAPE '\\'");
      params.push(`%|${escapeLike(foldText(tag))}|%`);
    }
    const foldedQuery = foldText(opts.query ?? '');
    const tokens = foldedQuery.split(/\s+/).filter(Boolean).slice(0, 6);
    for (const tok of tokens) {
      const like = `%${escapeLike(tok)}%`;
      where.push("(name_key LIKE ? ESCAPE '\\' OR genre_key LIKE ? ESCAPE '\\')");
      params.push(like, like);
    }
    const whereSql = where.join(' AND ');
    const total = this.get<{ c: number }>(`SELECT COUNT(*) AS c FROM catalog_index WHERE ${whereSql}`, ...params)?.c ?? 0;
    const orderParams: SqlValue[] = [];
    let orderBy = 'rowid ASC';
    const sort = opts.sort ?? 'catalog';
    if (sort === 'popular') {
      orderBy = '(pop_rank IS NULL) ASC, pop_rank ASC, name COLLATE NOCASE ASC, rowid ASC';
    } else if (sort === 'recent') {
      orderBy = "(recent_rank IS NULL) ASC, recent_rank ASC, (date IS NULL OR date = '') ASC, CAST(date AS INTEGER) DESC, name COLLATE NOCASE ASC, rowid ASC";
    } else if (sort === 'year') {
      orderBy = "(date IS NULL OR date = '') ASC, CAST(date AS INTEGER) DESC, name COLLATE NOCASE ASC, rowid ASC";
    } else if (sort === 'az') {
      orderBy = 'name_key ASC, name COLLATE NOCASE ASC, rowid ASC';
    } else if (sort === 'rating') {
      orderBy = '(rating IS NULL) ASC, rating DESC, (pop_rank IS NULL) ASC, pop_rank ASC, name COLLATE NOCASE ASC, rowid ASC';
    } else if (tokens.length && foldedQuery) {
      // Ranking de relevância para buscas: nome exato > prefixo > contém no nome > gênero > demais.
      const exact = foldedQuery;
      const prefix = `${escapeLike(foldedQuery)}%`;
      const contains = `%${escapeLike(foldedQuery)}%`;
      const genre = `%|${escapeLike(foldedQuery)}|%`;
      orderBy = `CASE WHEN name_key = ? THEN 0 WHEN name_key LIKE ? ESCAPE '\\' THEN 1 WHEN name_key LIKE ? ESCAPE '\\' THEN 2 WHEN genre_key LIKE ? ESCAPE '\\' THEN 4 ELSE 5 END ASC, (pop_rank IS NULL) ASC, pop_rank ASC, name COLLATE NOCASE ASC, rowid ASC`;
      orderParams.push(exact, prefix, contains, genre);
    }
    const rows = this.all<Record<string, any>>(
      `SELECT * FROM catalog_index WHERE ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      ...params,
      ...orderParams,
      Math.max(1, opts.limit),
      Math.max(0, opts.offset),
    );
    return { rows: rows.map(rowToCatalogRow), total };
  }

  ensureCatalogTags(tags: string[]): void {
    const now = Date.now();
    const stmt = this.db.prepare('INSERT OR IGNORE INTO catalog_sync (tag, next_page, done, updated_at) VALUES (?, 0, 0, ?)');
    this.tx(() => {
      for (const tag of tags) {
        if (tag.trim()) stmt.run(tag, now);
      }
    });
  }

  getCatalogSync(): CatalogSyncRow[] {
    return this.all<Record<string, any>>('SELECT tag, next_page, done FROM catalog_sync ORDER BY tag COLLATE NOCASE ASC').map((r) => ({
      tag: String(r.tag),
      nextPage: Number(r.next_page) || 0,
      done: !!r.done,
    }));
  }

  setCatalogSyncTag(tag: string, nextPage: number, done: boolean): void {
    this.run(
      `INSERT INTO catalog_sync (tag, next_page, done, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(tag) DO UPDATE SET next_page = excluded.next_page, done = excluded.done, updated_at = excluded.updated_at`,
      tag,
      Math.max(0, Math.floor(nextPage)),
      done ? 1 : 0,
      Date.now(),
    );
  }

  resetCatalogSync(): void {
    this.run('UPDATE catalog_sync SET next_page = 0, done = 0, updated_at = ?', Date.now());
  }

  /** Remove o índice local do catálogo e o progresso de sincronização (limpeza seletiva). */
  clearCatalog(): void {
    this.run('DELETE FROM catalog_index');
    this.run('DELETE FROM catalog_sync');
  }

  vacuum(): void {
    this.db.exec('VACUUM');
  }

  private tx(fn: () => void): void {
    this.db.exec('BEGIN');
    try {
      fn();
      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw err;
    }
  }

  // ---------------- Reset ----------------
  clearUserData(mode: Mode, which: 'history' | 'favorites' | 'search' | 'all'): void {
    if (which === 'history' || which === 'all') this.clearHistory(mode);
    if (which === 'favorites' || which === 'all') this.run('DELETE FROM favorites WHERE mode = ?', mode);
    if (which === 'search' || which === 'all') this.clearSearchHistory(mode);
    if (which === 'all') {
      this.run('DELETE FROM likes WHERE mode = ?', mode);
      this.cacheClear(mode);
      this.run('DELETE FROM manga_favorites');
      this.run('DELETE FROM manga_progress');
      this.run('DELETE FROM manga_history');
      this.run('DELETE FROM manga_chapters_read');
      this.run('DELETE FROM anime_intro');
      this.run('DELETE FROM content_prefs');
      this.run('DELETE FROM manga_updates_seen');
    }
  }
}

function rowToStoredDownload(r: Record<string, any>): StoredDownload {
  const statuses: DownloadStatus[] = ['queued', 'downloading', 'processing', 'completed', 'error'];
  const status = statuses.includes(r.status) ? (r.status as DownloadStatus) : 'error';
  return {
    episodeId: String(r.episode_id),
    animeId: String(r.anime_id),
    animeTitle: String(r.anime_title ?? ''),
    animeCover: r.anime_cover ?? undefined,
    episodeNumber: String(r.episode_number ?? ''),
    episodeTitle: String(r.episode_title ?? ''),
    seasonId: r.season_id ?? undefined,
    seasonName: r.season_name ?? undefined,
    thumbnail: r.thumbnail ?? undefined,
    qualityId: String(r.quality_id ?? ''),
    qualityLabel: String(r.quality_label ?? ''),
    qualityHeight: r.quality_height === null || r.quality_height === undefined ? undefined : Number(r.quality_height),
    kind: r.kind === 'hls' ? 'hls' : 'mp4',
    status,
    progress: Math.min(100, Math.max(0, Number(r.progress) || 0)),
    receivedBytes: Math.max(0, Number(r.received_bytes) || 0),
    totalBytes: r.total_bytes === null || r.total_bytes === undefined ? null : Number(r.total_bytes),
    error: r.error ?? undefined,
    createdAt: Number(r.created_at) || 0,
    updatedAt: Number(r.updated_at) || 0,
    dir: String(r.dir ?? ''),
    meta: String(r.meta ?? '{}'),
  };
}

function safeParseArray(value: string | null | undefined): string[] | undefined {
  if (!value) return undefined;
  try {
    const arr = JSON.parse(value);
    return Array.isArray(arr) ? arr.map(String) : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Índice local do catálogo (animes e mangás) usado para busca por nome e filtros
// ---------------------------------------------------------------------------
export type CatalogKind = 'anime' | 'manga';

export interface CatalogRow {
  kind: CatalogKind;
  id: string;
  name: string;
  episodes: number | null;
  date: string | null;
  image: string;
  cover: string | null;
  banner: string | null;
  author: string | null;
  description: string | null;
  genres: string[];
  rating: number | null;
  parental: string | null;
  dubbed: boolean;
  source: number | null;
  sourceUrl: string | null;
  url: string | null;
  detailCached: boolean;
}

export interface CatalogSearchItemInput {
  kind: CatalogKind;
  id: string;
  name: string;
  episodes?: number | null;
  date?: string | null;
  image?: string | null;
  genres?: string[];
  priority?: number | null;
}

export interface CatalogAnimeDetailInput {
  id: string;
  name: string;
  cover?: string | null;
  image?: string | null;
  banner?: string | null;
  description?: string | null;
  genres?: string[];
  year?: number | string | null;
  rating?: number | null;
  parental?: string | null;
  dubbed?: boolean;
  episodes?: number | null;
}

export interface CatalogMangaDetailInput {
  id: string;
  name: string;
  cover?: string | null;
  image?: string | null;
  description?: string | null;
  genres?: string[];
  year?: number | string | null;
  author?: string | null;
  source?: number | null;
  sourceUrl?: string | null;
  url?: string | null;
}

export interface CatalogSyncRow {
  tag: string;
  nextPage: number;
  done: boolean;
}

/** Normaliza texto para comparação: minúsculas, sem acentos e sem espaços nas pontas. */
export function foldText(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function genreKey(genres: string[]): string {
  const parts = genres.map((g) => foldText(g)).filter(Boolean);
  return parts.length ? `|${parts.join('|')}|` : '||';
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function rowToCatalogRow(r: Record<string, any>): CatalogRow {
  let genres: string[] = [];
  try {
    const parsed = JSON.parse(String(r.genres ?? '[]'));
    if (Array.isArray(parsed)) genres = parsed.map(String);
  } catch {
    genres = [];
  }
  return {
    kind: r.kind === 'manga' ? 'manga' : 'anime',
    id: String(r.id),
    name: String(r.name ?? ''),
    episodes: r.episodes === null || r.episodes === undefined ? null : Number(r.episodes),
    date: r.date === null || r.date === undefined ? null : String(r.date),
    image: String(r.image ?? ''),
    cover: r.cover ? String(r.cover) : null,
    banner: r.banner ? String(r.banner) : null,
    author: r.author ? String(r.author) : null,
    description: r.description ? String(r.description) : null,
    genres,
    rating: r.rating === null || r.rating === undefined ? null : Number(r.rating),
    parental: r.parental ? String(r.parental) : null,
    dubbed: !!r.dubbed,
    source: r.source === null || r.source === undefined ? null : Number(r.source),
    sourceUrl: r.source_url ? String(r.source_url) : null,
    url: r.url ? String(r.url) : null,
    detailCached: !!r.detail_cached,
  };
}
