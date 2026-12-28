import { app, BrowserWindow, clipboard, dialog, session, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AnimeCard,
  AnimeDetailResponse,
  AnimeIntroRange,
  AppApi,
  AuthResult,
  BackupFileInfo,
  BackupResult,
  Bootstrap,
  CatalogParams,
  CatalogResponse,
  Category,
  ContentPref,
  DownloadItem,
  DownloadRequest,
  EpisodesResponse,
  ExternalPlayerId,
  ExternalPlayerInfo,
  GenreInterest,
  HistoryEntry,
  HomeFeed,
  LoginInput,
  Mode,
  MangaCard,
  MangaChapter,
  MangaChapterMeta,
  MangaDetail,
  MangaFavorite,
  MangaFeed,
  MangaHistoryEntry,
  MangaProgress,
  MangaProgressInput,
  MangaReaderChapter,
  MangaSearchParams,
  MangaSearchResponse,
  MangaUpdateItem,
  OpenExternalPlayerInput,
  Profile,
  ProgressInput,
  RegisterInput,
  SearchParams,
  SearchResponse,
  Settings,
  StorageCategoryId,
  StorageCategoryUsage,
  StorageUsage,
  StreamInfo,
  StreamQuality,
  UpdateCheckResult,
  UpdateInstallState,
  UpdatesFeed,
} from '../shared/types';
import { APP_VERSION, DEFAULT_SETTINGS } from '../shared/defaults';
import { AppError } from '../shared/types';
import { buildBackupPayload, validateBackupPayload, type BackupPayload } from '../shared/backup';
import { normalizeIntroRange } from '../shared/intro';
import { mergeHistory } from '../shared/mergeHistory';
import {
  autoUpdateUnavailableReason,
  isNewerVersion,
  normalizeUpdateServerUrl,
  parseUpdateManifest,
  resolveUpdateServer,
  updateServerUrlError,
  type UpdateManifest,
  type UpdateServerConfig,
} from '../shared/version';
import { AuthStore } from './authStore';
import { AUTH_V3_DEVICE_MODEL } from './authV3';
import { Db, foldText, type StoredDownload } from './db';
import {
  DownloadManager,
  downloadDirName,
  downloadsRoot,
  parseDownloadMeta,
  toDownloadItem,
  type DownloadMeta,
} from './downloads';
import { isInstalledCopy } from './installInfo';
import { LiveProvider, type LiveLoginResult } from './liveProvider';
import { clearMangaPageCache, prefetchMangaPages, type OfflineMediaLocation } from './mediaCache';
import { dataDir } from './paths';
import { makeLocalSubtitleTrack } from './subtitles';
import { UpdateManager } from './updater';

// Substituídos pelo electron.vite.config.ts com os valores presentes no build
// (string vazia / appId padrão quando não definidos).
declare const __BANANAANI_BUILD_UPDATE_URL__: string | undefined;
declare const __BANANAANI_BUILD_INSTALLER_APP_ID__: string | undefined;

/** Intervalo da manutenção do catálogo em segundo plano (o LiveProvider aplica o TTL de 30 min). */
const CATALOG_MAINTENANCE_INTERVAL_MS = 15 * 60 * 1000;
const DEFAULT_INSTALLER_APP_ID = 'com.bananaani.pc';
const AUTO_BACKUP_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const AUTO_BACKUP_KEEP = 5;
const AUTO_BACKUP_DAILY_MS = 24 * 60 * 60 * 1000;
const AUTO_BACKUP_WEEKLY_MS = 7 * 24 * 60 * 60 * 1000;

function pickQuality(
  qualities: StreamQuality[],
  requestedId: string | undefined,
  prefQuality: string | undefined,
  defaultQuality: string,
): StreamQuality | null {
  if (!Array.isArray(qualities) || !qualities.length) return null;
  const byId = (id?: string): StreamQuality | undefined => {
    const key = String(id ?? '').trim().toLowerCase();
    if (!key || key === 'auto') return undefined;
    return qualities.find((q) => q.id.toLowerCase() === key || q.label.toLowerCase() === key);
  };
  return (
    byId(requestedId) ??
    byId(prefQuality) ??
    byId(defaultQuality) ??
    [...qualities].sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0] ??
    qualities[0]
  );
}

function safeDirSize(dir: string): { bytes: number; items: number } {
  let bytes = 0;
  let items = 0;
  const stack: string[] = [dir];
  while (stack.length) {
    const current = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          bytes += fs.statSync(full).size;
          items += 1;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return { bytes, items };
}

function fileSize(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function removePathSync(target: string): void {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

function formatBackupStamp(date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function buildUpdateManifestUrl(): string {
  try {
    // A URL embutida vale só para a cópia empacotada/instalada: em desenvolvimento
    // e nos testes o endereço vem do ambiente ou das Configurações.
    if (!app.isPackaged) return '';
    return typeof __BANANAANI_BUILD_UPDATE_URL__ === 'string' ? __BANANAANI_BUILD_UPDATE_URL__ : '';
  } catch {
    return '';
  }
}

/** AppId usado pelo instalador (vira o marcador bananaani-install.json na pasta instalada). */
function buildInstallerAppId(): string {
  try {
    const id = typeof __BANANAANI_BUILD_INSTALLER_APP_ID__ === 'string' ? __BANANAANI_BUILD_INSTALLER_APP_ID__.trim() : '';
    return id || DEFAULT_INSTALLER_APP_ID;
  } catch {
    return DEFAULT_INSTALLER_APP_ID;
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    // Remove prefixos do Electron ao propagar erros por IPC
    return err.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim() || 'Ocorreu um erro inesperado.';
  }
  return typeof err === 'string' ? err : 'Ocorreu um erro inesperado.';
}

export class AppService {
  readonly db: Db;
  private auth: AuthStore;
  readonly live: LiveProvider;
  mode: Mode = 'none';
  profile: Profile | null = null;
  private recentsTimer: NodeJS.Timeout | null = null;
  private maintenanceTimer: NodeJS.Timeout | null = null;
  private autoBackupTimer: NodeJS.Timeout | null = null;
  private updateTempDir: string;
  private updater: UpdateManager;
  private updateCheckInFlight: Promise<UpdateCheckResult> | null = null;
  private pendingUpdate: UpdateManifest | null = null;
  private pendingUpdateEligible = false;
  readonly downloads: DownloadManager;
  private downloadsListeners = new Set<(items: DownloadItem[]) => void>();

  constructor() {
    this.db = new Db(path.join(dataDir(), 'banana-ani.db'));
    this.auth = new AuthStore();
    this.live = new LiveProvider(this.db);
    // Download/instalação silenciosa: em produção fica em %TEMP%\BananaAni-Update;
    // com dados isolados (BANANAANI_USER_DATA, usado em QA) fica dentro da pasta de dados.
    this.updateTempDir = process.env.BANANAANI_USER_DATA
      ? path.join(dataDir(), 'updates')
      : path.join(app.getPath('temp'), 'BananaAni-Update');
    this.updater = new UpdateManager({
      currentVersion: APP_VERSION,
      tempDir: this.updateTempDir,
      quitApp: () => {
        try {
          app.quit();
        } catch {
          /* ignore */
        }
      },
    });
    this.downloads = new DownloadManager(this.db, (items) => {
      for (const listener of this.downloadsListeners) {
        try {
          listener(items);
        } catch {
          /* ignore */
        }
      }
    });
    const session = this.auth.load();
    this.mode = session.mode;
    this.profile = session.profile;
    this.live.setAuthSession(session.token, {
      refreshToken: session.refreshToken,
      sessionId: session.sessionId,
      expiresAt: session.expiresAt,
      version: session.version,
    });
    this.live.onAuthUpdated = (auth) => {
      if (this.mode !== 'live') return;
      const profile = this.profile ?? { id: 'live', name: 'Usuário' };
      this.auth.saveLive(auth.token, profile, {
        refreshToken: auth.refreshToken,
        sessionId: auth.sessionId,
        expiresAt: auth.expiresAt,
        deviceModel: AUTH_V3_DEVICE_MODEL,
      });
    };
    // Mantém o índice local do catálogo atualizado em segundo plano (sem bloquear a abertura).
    if (this.mode === 'live' && session.token) void this.live.ensureCatalogSync();
    // Em sessões longas, revalida o catálogo periodicamente (o TTL interno evita excesso de rede).
    this.maintenanceTimer = setInterval(() => {
      if (this.mode !== 'live' || !this.live.token) return;
      void this.live.ensureCatalogSync();
    }, CATALOG_MAINTENANCE_INTERVAL_MS);
    if (typeof this.maintenanceTimer.unref === 'function') this.maintenanceTimer.unref();
    // Backup automático local rotativo (diário/semanal).
    this.maybeRunAutoBackup();
    this.autoBackupTimer = setInterval(() => this.maybeRunAutoBackup(), AUTO_BACKUP_CHECK_INTERVAL_MS);
    if (typeof this.autoBackupTimer.unref === 'function') this.autoBackupTimer.unref();
  }

  /** Assina as mudanças na lista de downloads (usado para transmitir aos renderers). */
  onDownloadsChanged(listener: (items: DownloadItem[]) => void): () => void {
    this.downloadsListeners.add(listener);
    return () => {
      this.downloadsListeners.delete(listener);
    };
  }

  // ------------------------------------------------------------------ Auth
  /** Endereço efetivo do manifesto: ambiente > Configurações > URL do build. */
  private currentUpdateServer(settings: Settings = this.db.getSettings()): UpdateServerConfig {
    return resolveUpdateServer({
      runtimeUrl: process.env.BANANAANI_UPDATE_URL,
      settingUrl: settings.updateServerUrl,
      buildUrl: buildUpdateManifestUrl(),
    });
  }

  bootstrap(): Bootstrap {
    const settings = this.db.getSettings();
    return {
      version: APP_VERSION,
      mode: this.mode,
      profile: this.profile,
      settings,
      autostart: this.currentAutostart(),
      platform: process.platform,
      userDataPath: dataDir(),
      updateServer: this.currentUpdateServer(settings),
    };
  }

  private applyLiveAuth(r: LiveLoginResult): Profile {
    const profile: Profile = { ...r.profile };
    this.mode = 'live';
    this.profile = profile;
    this.live.setAuthSession(r.token, {
      refreshToken: r.refreshToken,
      sessionId: r.sessionId,
      expiresAt: r.expiresAt,
      version: 'v3',
    });
    this.auth.saveLive(r.token, profile, {
      refreshToken: r.refreshToken,
      sessionId: r.sessionId,
      expiresAt: r.expiresAt,
      deviceModel: AUTH_V3_DEVICE_MODEL,
    });
    void this.live.ensureCatalogSync();
    return profile;
  }

  async login(input: LoginInput): Promise<AuthResult> {
    try {
      const email = (input.email ?? '').trim();
      if (!email || !input.password) return { ok: false, error: 'Informe e-mail e senha.' };
      if (!input.captchaToken) return { ok: false, error: 'Conclua a verificação do hCaptcha para entrar.' };
      const r = await this.live.login(email, input.password, input.captchaToken);
      const profile = this.applyLiveAuth(r);
      return { ok: true, profile, mode: 'live' };
    } catch (err) {
      return { ok: false, error: errorMessage(err), code: (err as AppError)?.code ? 0 : undefined };
    }
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    try {
      const username = (input.username ?? '').trim();
      const email = (input.email ?? '').trim();
      if (!username || !email || !input.password) return { ok: false, error: 'Preencha todos os campos.' };
      if (!input.captchaToken) return { ok: false, error: 'Conclua a verificação do hCaptcha para criar a conta.' };
      const r = await this.live.register(username, email, input.password, input.captchaToken);
      const profile = this.applyLiveAuth(r);
      return { ok: true, profile, mode: 'live' };
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  }

  logout(): void {
    this.auth.clear();
    this.mode = 'none';
    this.profile = null;
    this.live.logout();
    if (this.recentsTimer) {
      clearTimeout(this.recentsTimer);
      this.recentsTimer = null;
    }
  }

  async validateSession(): Promise<{ valid: boolean; skipped?: boolean; reason?: string }> {
    if (this.mode !== 'live') return { valid: true };
    if (!this.live.token) return { valid: false, reason: 'Sessão não encontrada. Entre novamente.' };
    try {
      const r = await this.live.validateSession();
      if (!r.valid) {
        this.logout();
        return { valid: false, reason: r.reason ?? 'Sua sessão expirou. Entre novamente para continuar.' };
      }
      if (r.profile && (r.profile.name || r.profile.email || r.profile.id)) {
        this.profile = { ...(this.profile ?? { id: r.profile.id || 'live', name: 'Usuário' }), ...r.profile };
        if (this.live.token) {
          const meta = this.live.authMeta();
          this.auth.saveLive(this.live.token, this.profile, {
            refreshToken: meta.refreshToken,
            sessionId: meta.sessionId,
            expiresAt: meta.expiresAt,
            deviceModel: meta.version === 'v3' ? AUTH_V3_DEVICE_MODEL : null,
          });
        }
      }
      return r.skipped ? { valid: true, skipped: true } : { valid: true };
    } catch {
      // Falha de rede/servidor não deve desconectar o usuário.
      return { valid: true, skipped: true };
    }
  }

  // ------------------------------------------------------------------ Helpers
  private requireSession(): 'live' {
    if (this.mode !== 'live') throw new AppError('Faça login para continuar.', 'NO_SESSION');
    return 'live';
  }

  // ------------------------------------------------------------------ Conteúdo
  async getHome(opts?: { refresh?: boolean }): Promise<HomeFeed> {
    this.requireSession();
    const feed = await this.live.getHome(!!opts?.refresh);
    const continueReading = this.db.getMangaProgressList(10);
    const yourGenres = await this.computeGenreInterests();
    let newChapters: MangaUpdateItem[] = [];
    try {
      const updates = await this.live.getUpdates(!!opts?.refresh);
      newChapters = updates.items.slice(0, 6);
    } catch {
      /* atualizações são complementares e não devem impedir a home */
    }
    return { ...feed, continueReading, newChapters, yourGenres };
  }

  /** "Seus gêneros": conta os gêneros mais presentes no histórico e favoritos do usuário. */
  private async computeGenreInterests(): Promise<GenreInterest[]> {
    const counts = new Map<string, { name: string; count: number }>();
    const addGenres = (genres: string[] | undefined, weight = 1): void => {
      for (const raw of genres ?? []) {
        const name = String(raw ?? '').trim();
        if (!name) continue;
        const key = foldText(name);
        const cur = counts.get(key) ?? { name, count: 0 };
        cur.count += weight;
        counts.set(key, cur);
      }
    };
    try {
      const history = this.db.getHistory('live', 200);
      const animeRows = this.db.getCatalogRows('anime', [...history.map((h) => h.animeId), ...this.db.getFavorites('live').map((f) => f.animeId)]);
      for (const row of animeRows.values()) addGenres(row.genres);
      for (const fav of this.db.getFavorites('live')) addGenres(fav.genres);
      for (const fav of this.db.getMangaFavorites()) addGenres(fav.genres);
      const mangaIds = [...new Set([...this.db.getMangaProgressList(50).map((p) => p.mangaId), ...this.db.getMangaHistory(100).map((h) => h.mangaId)])];
      for (const row of this.db.getCatalogRows('manga', mangaIds).values()) addGenres(row.genres);
    } catch {
      return [];
    }
    if (!counts.size) return [];
    let categories: Category[] = [];
    try {
      categories = await this.live.getCategories();
    } catch {
      categories = [];
    }
    const sorted = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR')).slice(0, 8);
    return sorted.map(({ name, count }) => {
      const key = foldText(name);
      const cat = categories.find((c) => foldText(c.name) === key || foldText(c.slug) === key);
      const slug = cat?.slug || key.replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      return { name, slug, count };
    });
  }

  async getCategories(): Promise<Category[]> {
    this.requireSession();
    return this.live.getCategories();
  }

  async getCatalog(params: CatalogParams): Promise<CatalogResponse> {
    this.requireSession();
    return this.live.getCatalog(params);
  }

  async search(params: SearchParams): Promise<SearchResponse> {
    this.requireSession();
    return this.live.search(params);
  }

  async getMangaFeed(opts?: { refresh?: boolean }): Promise<MangaFeed> {
    this.requireSession();
    return this.live.getMangaFeed(opts);
  }

  async searchManga(params: MangaSearchParams): Promise<MangaSearchResponse> {
    this.requireSession();
    return this.live.searchManga(params);
  }

  async getManga(id: string): Promise<MangaDetail> {
    this.requireSession();
    return this.live.getManga(id);
  }

  async getMangaChapters(mangaId: string): Promise<MangaChapter[]> {
    this.requireSession();
    return this.live.getMangaChapters(mangaId);
  }

  async getMangaChapter(mangaId: string, chapterId: string): Promise<MangaReaderChapter> {
    this.requireSession();
    return this.live.getMangaChapter(mangaId, chapterId);
  }

  // ------------------------------------------------------------------ Biblioteca de mangás
  async getMangaFavorites(): Promise<MangaFavorite[]> {
    return this.db.getMangaFavorites();
  }

  async toggleMangaFavorite(card: MangaCard): Promise<boolean> {
    this.requireSession();
    if (!card || !card.id || !card.title) throw new AppError('Mangá inválido para favoritar.', 'BAD_REQUEST');
    return this.db.toggleMangaFavorite(card);
  }

  async getMangaProgress(mangaId: string): Promise<MangaProgress | null> {
    return this.db.getMangaProgress(String(mangaId));
  }

  async getMangaProgressList(): Promise<MangaProgress[]> {
    return this.db.getMangaProgressList(20);
  }

  async saveMangaProgress(input: MangaProgressInput): Promise<MangaProgress> {
    this.requireSession();
    if (!input || !input.mangaId || !input.chapterId) throw new AppError('Progresso de leitura inválido.', 'BAD_REQUEST');
    return this.db.saveMangaProgress(input);
  }

  async getMangaHistory(): Promise<MangaHistoryEntry[]> {
    return this.db.getMangaHistory(200);
  }

  async removeMangaHistory(mangaId: string, chapterId: string): Promise<void> {
    this.db.removeMangaHistory(String(mangaId), String(chapterId));
  }

  async getMangaReadChapters(mangaId: string): Promise<string[]> {
    return this.db.getMangaReadChapters(String(mangaId));
  }

  async setMangaChapterRead(mangaId: string, chapterId: string, read: boolean, meta?: MangaChapterMeta): Promise<void> {
    if (!mangaId || !chapterId) return;
    if (read && meta) {
      this.db.recordMangaChapterRead(String(mangaId), String(chapterId), meta);
      return;
    }
    this.db.setMangaChapterRead(String(mangaId), String(chapterId), !!read);
    if (!read) this.db.removeMangaHistory(String(mangaId), String(chapterId));
  }

  async prefetchMangaPages(urls: string[]): Promise<number> {
    return prefetchMangaPages(Array.isArray(urls) ? urls.map(String) : []);
  }

  async getUpdates(opts?: { refresh?: boolean }): Promise<UpdatesFeed> {
    this.requireSession();
    return this.live.getUpdates(!!opts?.refresh);
  }

  async markUpdatesSeen(mangaId?: string): Promise<UpdatesFeed> {
    this.requireSession();
    return this.live.markUpdatesSeen(mangaId);
  }

  // ------------------------------------------------------------------ Preferências do player
  async getAnimeIntros(): Promise<Record<string, AnimeIntroRange>> {
    return this.db.getAnimeIntros();
  }

  async setAnimeIntro(animeId: string, range: AnimeIntroRange | null): Promise<Record<string, AnimeIntroRange>> {
    this.requireSession();
    const id = String(animeId ?? '').trim();
    if (!id) throw new AppError('Anime inválido.', 'BAD_REQUEST');
    if (range !== null && range !== undefined && !normalizeIntroRange(range)) {
      throw new AppError('Intervalo da abertura inválido.', 'BAD_REQUEST');
    }
    return this.db.setAnimeIntro(id, range ?? null);
  }

  async saveContentPref(animeId: string, pref: ContentPref): Promise<void> {
    this.requireSession();
    if (!animeId) return;
    this.db.saveContentPref(String(animeId), pref ?? {});
  }

  async setEpisodeWatched(input: ProgressInput, watched: boolean): Promise<void> {
    this.requireSession();
    if (!input || !input.episodeId || !input.animeId) throw new AppError('Episódio inválido.', 'BAD_REQUEST');
    const entry = this.db.setEpisodeWatched('live', input, !!watched);
    if (entry) this.scheduleRecentsSync();
  }

  async setEpisodesWatched(inputs: ProgressInput[], watched: boolean): Promise<void> {
    this.requireSession();
    if (!Array.isArray(inputs)) throw new AppError('Episódios inválidos.', 'BAD_REQUEST');
    const valid = inputs.filter((i) => i && i.episodeId && i.animeId);
    if (!valid.length) throw new AppError('Episódios inválidos.', 'BAD_REQUEST');
    this.db.setEpisodesWatched('live', valid, !!watched);
    this.scheduleRecentsSync();
  }

  async getSearchHistory(): Promise<string[]> {
    return this.db.getSearchHistory('live');
  }

  async clearSearchHistory(): Promise<void> {
    this.db.clearSearchHistory('live');
  }

  async getAnime(id: string): Promise<AnimeDetailResponse> {
    this.requireSession();
    return this.live.getAnime(id);
  }

  async getEpisodes(params: { animeId: string; seasonId: string; order?: 'asc' | 'desc' }): Promise<EpisodesResponse> {
    this.requireSession();
    const order = params.order ?? 'asc';
    return this.live.getEpisodes(params.animeId, params.seasonId, order);
  }

  async getStream(params: { animeId: string; episodeId: string }): Promise<StreamInfo> {
    const offline = this.offlineStreamFor(params?.episodeId);
    if (offline) return offline;
    this.requireSession();
    return this.live.getStream(params.animeId, params.episodeId);
  }

  // ------------------------------------------------------------------ Downloads offline
  /** Stream local (sem rede) quando o episódio já foi baixado. */
  private offlineStreamFor(episodeId: string): StreamInfo | null {
    const id = String(episodeId ?? '');
    if (!id) return null;
    const record = this.db.getDownload(id);
    if (!record || record.status !== 'completed') return null;
    let meta: DownloadMeta;
    try {
      meta = parseDownloadMeta(record.meta);
    } catch {
      return null;
    }
    const encoded = encodeURIComponent(record.episodeId);
    const url =
      record.kind === 'hls'
        ? `banana-media://offline-hls/${encoded}/index.m3u8`
        : `banana-media://offline/${encoded}`;
    return {
      ...meta.stream,
      episodeId: record.episodeId,
      animeId: record.animeId || meta.stream.animeId,
      animeTitle: meta.stream.animeTitle || record.animeTitle,
      animeCover: meta.stream.animeCover ?? record.animeCover,
      episodeNumber: meta.stream.episodeNumber || record.episodeNumber,
      episodeTitle: meta.stream.episodeTitle || record.episodeTitle,
      seasonId: record.seasonId ?? meta.stream.seasonId,
      seasonName: record.seasonName ?? meta.stream.seasonName,
      qualities: [
        {
          id: record.qualityId || meta.quality.id,
          label: record.qualityLabel || meta.quality.label,
          height: record.qualityHeight ?? meta.quality.height,
          url,
        },
      ],
      subtitles: [],
      offline: true,
      unavailable: false,
      message: undefined,
      intro: this.db.getAnimeIntro(record.animeId),
      prefs: this.db.getContentPref(record.animeId),
    };
  }

  /** Pasta local de um vídeo offline concluído (usado pelo protocolo banana-media://). */
  getOfflineMedia(episodeId: string): OfflineMediaLocation | null {
    const record = this.db.getDownload(String(episodeId ?? ''));
    if (!record || record.status !== 'completed') return null;
    return { dir: this.downloads.dirFor(record), kind: record.kind };
  }

  async getDownloads(): Promise<DownloadItem[]> {
    return this.downloads.items();
  }

  async startDownload(input: DownloadRequest): Promise<DownloadItem> {
    this.requireSession();
    const animeId = String(input?.animeId ?? '').trim();
    const episodeId = String(input?.episodeId ?? '').trim();
    if (!animeId || !episodeId) throw new AppError('Episódio inválido para download.', 'BAD_REQUEST');
    const existing = this.db.getDownload(episodeId);
    if (existing) {
      if (existing.status !== 'error') return toDownloadItem(existing);
      // Um erro anterior é descartado antes de tentar novamente.
      this.downloads.remove(episodeId);
    }
    const stream = await this.live.getStream(animeId, episodeId);
    if (stream.unavailable || !stream.qualities?.length) {
      throw new AppError(stream.message || 'Episódio indisponível para download.', 'UNAVAILABLE');
    }
    const settings = this.db.getSettings();
    const pref = stream.prefs?.quality ?? this.db.getContentPref(stream.animeId || animeId)?.quality;
    const quality = pickQuality(stream.qualities, input.qualityId, pref, settings.defaultQuality);
    if (!quality) throw new AppError('Nenhuma qualidade disponível para download.', 'UNAVAILABLE');
    const kind: 'mp4' | 'hls' = /\.m3u8(\?|$)/i.test(quality.url) ? 'hls' : 'mp4';
    const meta: DownloadMeta = { stream: { ...stream, qualities: stream.qualities.map((q) => ({ ...q })) }, quality };
    const now = Date.now();
    const record: StoredDownload = {
      episodeId,
      animeId,
      animeTitle: stream.animeTitle || 'Anime',
      animeCover: stream.animeCover,
      episodeNumber: stream.episodeNumber || '',
      episodeTitle: stream.episodeTitle || '',
      seasonId: stream.seasonId,
      seasonName: stream.seasonName,
      thumbnail: stream.episodeThumbnail,
      qualityId: quality.id,
      qualityLabel: quality.label || quality.id,
      qualityHeight: quality.height,
      kind,
      status: 'queued',
      progress: 0,
      receivedBytes: 0,
      totalBytes: null,
      createdAt: now,
      updatedAt: now,
      dir: downloadDirName(episodeId),
      meta: JSON.stringify(meta),
    };
    this.db.saveDownload(record);
    this.downloads.enqueue(episodeId);
    return toDownloadItem(record);
  }

  async cancelDownload(episodeId: string): Promise<void> {
    this.downloads.remove(String(episodeId ?? ''));
  }

  async retryDownload(episodeId: string): Promise<void> {
    const id = String(episodeId ?? '');
    const record = this.db.getDownload(id);
    if (!record) throw new AppError('Download não encontrado.', 'NOT_FOUND');
    if (record.status === 'completed' || record.status === 'queued' || record.status === 'downloading' || record.status === 'processing') {
      return;
    }
    this.db.updateDownload(id, {
      status: 'queued',
      progress: 0,
      receivedBytes: 0,
      totalBytes: null,
      error: undefined,
      updatedAt: Date.now(),
    });
    this.downloads.enqueue(id);
  }

  async removeDownload(episodeId: string): Promise<void> {
    this.downloads.remove(String(episodeId ?? ''));
  }

  async toggleFavorite(animeId: string): Promise<{ favorited: boolean }> {
    this.requireSession();
    return this.live.toggleFavorite(animeId);
  }

  async getFavorites(): Promise<AnimeCard[]> {
    this.requireSession();
    return this.live.getFavorites();
  }

  // ------------------------------------------------------------------ Histórico
  async getHistory(): Promise<HistoryEntry[]> {
    return this.db.getHistory('live');
  }

  async removeHistory(episodeId: string): Promise<void> {
    this.db.removeHistory('live', String(episodeId));
  }

  async clearHistory(): Promise<void> {
    this.db.clearHistory('live');
  }

  async saveProgress(input: ProgressInput): Promise<HistoryEntry> {
    this.requireSession();
    const entry = this.db.upsertHistory('live', input);
    this.scheduleRecentsSync();
    return entry;
  }

  /** Envia o histórico recente para a conta oficial (POST /v2/anime/recents), como o app Android. */
  private scheduleRecentsSync(): void {
    if (this.mode !== 'live' || !this.live.token) return;
    if (this.recentsTimer) clearTimeout(this.recentsTimer);
    this.recentsTimer = setTimeout(() => {
      this.recentsTimer = null;
      if (this.mode !== 'live' || !this.live.token) return;
      void this.live.syncRecents(this.db.getHistory('live', 30));
    }, 6000);
    if (typeof this.recentsTimer.unref === 'function') this.recentsTimer.unref();
  }

  // ------------------------------------------------------------------ Legendas locais
  async probeLocalSubtitle(): Promise<ReturnType<typeof makeLocalSubtitleTrack> | null> {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const result = await dialog.showOpenDialog(win, {
      title: 'Escolher arquivo de legenda',
      buttonLabel: 'Carregar legenda',
      properties: ['openFile'],
      filters: [{ name: 'Legendas (.vtt, .srt)', extensions: ['vtt', 'srt'] }],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const file = result.filePaths[0];
    if (!fs.existsSync(file)) throw new AppError('Arquivo de legenda não encontrado.', 'NOT_FOUND');
    return makeLocalSubtitleTrack(file);
  }

  // ------------------------------------------------------------------ Backup / restauração e atualizações
  private backupsDir(): string {
    return path.join(dataDir(), 'backups');
  }

  private buildLocalBackupPayload(): BackupPayload {
    const favorites: AnimeCard[] = this.db.getFavorites('live').map((f) => ({
      id: f.animeId,
      title: f.title,
      cover: f.cover,
      banner: f.banner,
      genres: f.genres,
      year: f.year,
      rating: f.rating,
    }));
    return buildBackupPayload({
      settings: this.db.getSettings(),
      history: this.db.getHistory('live', 100000),
      favorites,
      mangaFavorites: this.db.getMangaFavorites(),
      mangaProgress: this.db.getMangaProgressList(100000),
      mangaHistory: this.db.getMangaHistory(100000),
      mangaChaptersRead: this.db.getAllMangaReadChapters(),
      animeIntro: this.db.getAnimeIntros(),
      contentPrefs: this.db.getAllContentPrefs(),
    });
  }

  private backupResultFor(payload: BackupPayload, target: string): BackupResult {
    return {
      canceled: false,
      path: target,
      counts: {
        history: payload.history.length,
        favorites: payload.favorites.length,
        mangaFavorites: payload.mangaFavorites.length,
        mangaProgress: payload.mangaProgress.length,
        mangaHistory: payload.mangaHistory.length,
      },
    };
  }

  private writeBackupFile(target: string, payload: BackupPayload): void {
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, target);
    } catch (err: any) {
      throw new AppError(`Não foi possível salvar o backup: ${err?.message ?? 'erro de escrita'}.`, 'BACKUP_WRITE');
    }
  }

  private backupFileInfo(filePath: string): BackupFileInfo {
    const stat = fs.statSync(filePath);
    const name = path.basename(filePath);
    return {
      path: filePath,
      name,
      size: stat.size,
      modifiedAt: stat.mtimeMs,
      auto: name.startsWith('bananaani-auto-'),
    };
  }

  private listAutoBackups(): { path: string; mtimeMs: number }[] {
    const dir = this.backupsDir();
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return [];
    }
    const out: { path: string; mtimeMs: number }[] = [];
    for (const name of names) {
      if (!/^bananaani-auto-.*\.json$/i.test(name)) continue;
      const full = path.join(dir, name);
      try {
        const stat = fs.statSync(full);
        if (stat.isFile()) out.push({ path: full, mtimeMs: stat.mtimeMs });
      } catch {
        /* ignore */
      }
    }
    out.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return out;
  }

  /** Gera um backup local automático se o período (diário/semanal) venceu e mantém os 5 mais novos. */
  private maybeRunAutoBackup(): void {
    try {
      const settings = this.db.getSettings();
      if (!settings.autoBackup) return;
      const period = settings.autoBackupFrequency === 'weekly' ? AUTO_BACKUP_WEEKLY_MS : AUTO_BACKUP_DAILY_MS;
      const existing = this.listAutoBackups();
      if (existing.length && Date.now() - existing[0].mtimeMs < period) {
        // Ainda dentro do período: só garante a retenção.
        for (const old of existing.slice(AUTO_BACKUP_KEEP)) removePathSync(old.path);
        return;
      }
      const payload = this.buildLocalBackupPayload();
      const target = path.join(this.backupsDir(), `bananaani-auto-${formatBackupStamp()}.json`);
      this.writeBackupFile(target, payload);
      const after = this.listAutoBackups();
      for (const old of after.slice(AUTO_BACKUP_KEEP)) removePathSync(old.path);
    } catch (err) {
      console.warn('[service] não foi possível gerar o backup automático:', err);
    }
  }

  async listBackups(): Promise<BackupFileInfo[]> {
    const dir = this.backupsDir();
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return [];
    }
    const files: BackupFileInfo[] = [];
    for (const name of names) {
      if (!name.toLowerCase().endsWith('.json')) continue;
      try {
        files.push(this.backupFileInfo(path.join(dir, name)));
      } catch {
        /* ignore */
      }
    }
    files.sort((a, b) => b.modifiedAt - a.modifiedAt);
    return files;
  }

  async createBackupNow(): Promise<BackupFileInfo> {
    const payload = this.buildLocalBackupPayload();
    const dir = this.backupsDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = formatBackupStamp();
    let target = path.join(dir, `bananaani-backup-${stamp}.json`);
    let suffix = 2;
    while (fs.existsSync(target)) {
      target = path.join(dir, `bananaani-backup-${stamp}-${suffix}.json`);
      suffix += 1;
    }
    this.writeBackupFile(target, payload);
    return this.backupFileInfo(target);
  }

  async exportBackup(explicitPath?: string): Promise<BackupResult> {
    const payload = this.buildLocalBackupPayload();
    let target = typeof explicitPath === 'string' ? explicitPath.trim() : '';
    if (!target) {
      const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      const result = await dialog.showSaveDialog(win, {
        title: 'Exportar backup do Banana Ani',
        buttonLabel: 'Exportar',
        defaultPath: path.join(app.getPath('documents'), `bananaani-backup-${new Date().toISOString().slice(0, 10)}.json`),
        filters: [{ name: 'Backup do Banana Ani (*.json)', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      target = result.filePath;
    }
    this.writeBackupFile(target, payload);
    return this.backupResultFor(payload, target);
  }

  async importBackup(explicitPath?: string): Promise<BackupResult> {
    let source = typeof explicitPath === 'string' ? explicitPath.trim() : '';
    if (!source) {
      const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      const result = await dialog.showOpenDialog(win, {
        title: 'Importar backup do Banana Ani',
        buttonLabel: 'Importar',
        properties: ['openFile'],
        filters: [
          { name: 'Backup do Banana Ani (*.json)', extensions: ['json'] },
          { name: 'Todos os arquivos', extensions: ['*'] },
        ],
      });
      if (result.canceled || !result.filePaths.length) return { canceled: true };
      source = result.filePaths[0];
    }
    let raw: unknown;
    try {
      const stat = fs.statSync(source);
      if (stat.size > 20 * 1024 * 1024) throw new Error('Arquivo de backup muito grande (limite de 20 MB).');
      raw = JSON.parse(fs.readFileSync(source, 'utf8'));
    } catch (err: any) {
      const msg = err?.code === 'ENOENT' ? 'Arquivo de backup não encontrado.' : `Arquivo de backup inválido: ${err?.message ?? 'não foi possível ler o JSON.'}`;
      throw new AppError(msg, 'BACKUP_INVALID');
    }
    let backup;
    try {
      backup = validateBackupPayload(raw);
    } catch (err) {
      throw new AppError(errorMessage(err), 'BACKUP_INVALID');
    }
    const now = Date.now();
    // Histórico de animes: mescla mantendo a versão mais recente por episódio.
    const merged = mergeHistory(this.db.getHistory('live', 100000), backup.history);
    for (const h of merged) this.db.upsertHistory('live', h, h.updatedAt || now, !!h.completed);
    // Favoritos de anime: mantém os existentes e adiciona os que faltam.
    const existingFavIds = new Set(this.db.getFavorites('live').map((f) => f.animeId));
    backup.favorites.forEach((fav, i) => {
      if (existingFavIds.has(fav.id)) return;
      this.db.addFavorite('live', fav, now - i);
      existingFavIds.add(fav.id);
    });
    // Mangás: favoritos, progresso, histórico e capítulos lidos.
    const existingMangaFavs = new Set(this.db.getMangaFavorites().map((f) => f.id));
    backup.mangaFavorites.forEach((fav, i) => {
      if (existingMangaFavs.has(fav.id)) return;
      this.db.addMangaFavorite(fav, fav.addedAt || now - i);
    });
    for (const p of backup.mangaProgress) {
      const current = this.db.getMangaProgress(p.mangaId);
      if (!current || (p.updatedAt || 0) >= current.updatedAt) this.db.saveMangaProgress(p, p.updatedAt || now);
    }
    for (const h of backup.mangaHistory) this.db.importMangaHistoryEntry(h);
    for (const r of backup.mangaChaptersRead) this.db.setMangaChapterRead(r.mangaId, r.chapterId, true);
    for (const [animeId, seconds] of Object.entries(backup.animeIntro)) this.db.setAnimeIntro(animeId, seconds);
    for (const [animeId, pref] of Object.entries(backup.contentPrefs)) this.db.saveContentPref(animeId, pref);
    if (backup.settings) this.db.updateSettings(backup.settings);
    return {
      canceled: false,
      path: source,
      counts: {
        history: backup.history.length,
        favorites: backup.favorites.length,
        mangaFavorites: backup.mangaFavorites.length,
        mangaProgress: backup.mangaProgress.length,
        mangaHistory: backup.mangaHistory.length,
      },
    };
  }

  // ------------------------------------------------------------------ Armazenamento local e players externos
  private chromiumCacheDirs(): string[] {
    const base = dataDir();
    return [
      'Cache',
      'Code Cache',
      'GPUCache',
      'DawnCache',
      'DawnGraphiteCache',
      'DawnWebGPUCache',
      'ShaderCache',
      'GrShaderCache',
    ].map((name) => path.join(base, name));
  }

  private storageSnapshot(): StorageUsage {
    const dbFile = path.join(dataDir(), 'banana-ani.db');
    const catalogBytes = fileSize(dbFile) + fileSize(`${dbFile}-wal`) + fileSize(`${dbFile}-shm`);

    let coversBytes = 0;
    let coversItems = 0;
    for (const dir of this.chromiumCacheDirs()) {
      const size = safeDirSize(dir);
      coversBytes += size.bytes;
      coversItems += size.items;
    }

    const mangaPages = safeDirSize(path.join(dataDir(), 'manga-pages'));
    const downloads = safeDirSize(downloadsRoot());
    const updates = safeDirSize(this.updateTempDir);
    const totalData = safeDirSize(dataDir()).bytes;
    const updatesInsideData = path.resolve(this.updateTempDir).startsWith(path.resolve(dataDir()) + path.sep)
      ? updates.bytes
      : 0;
    const otherBytes = Math.max(0, totalData - catalogBytes - coversBytes - mangaPages.bytes - downloads.bytes - updatesInsideData);

    const categories: StorageCategoryUsage[] = [
      { id: 'catalog', bytes: catalogBytes, items: 1 },
      { id: 'covers', bytes: coversBytes, items: coversItems },
      { id: 'mangaPages', bytes: mangaPages.bytes, items: mangaPages.items },
      { id: 'downloads', bytes: downloads.bytes, items: downloads.items },
      { id: 'updates', bytes: updates.bytes, items: updates.items },
      { id: 'other', bytes: otherBytes },
    ];
    const totalBytes = categories.reduce((sum, c) => sum + c.bytes, 0);
    let diskFreeBytes: number | undefined;
    let diskTotalBytes: number | undefined;
    try {
      const st = fs.statfsSync(dataDir());
      diskFreeBytes = Number(st.bavail) * Number(st.bsize);
      diskTotalBytes = Number(st.blocks) * Number(st.bsize);
    } catch {
      /* indisponível em alguns sistemas de arquivos */
    }
    return {
      categories,
      totalBytes,
      diskFreeBytes,
      diskTotalBytes,
      dataPath: dataDir(),
    };
  }

  async getStorageUsage(): Promise<StorageUsage> {
    return this.storageSnapshot();
  }

  async clearStorage(category: StorageCategoryId): Promise<StorageUsage> {
    const target = String(category ?? '') as StorageCategoryId;
    if (target === 'catalog') {
      this.db.clearCatalog();
      this.db.cacheClear();
      try {
        this.db.vacuum();
      } catch {
        /* ignore */
      }
    } else if (target === 'covers') {
      for (const dir of this.chromiumCacheDirs()) removePathSync(dir);
      try {
        await session.defaultSession.clearCache();
      } catch (err) {
        console.warn('[service] falha ao limpar cache do Chromium:', err);
      }
    } else if (target === 'mangaPages') {
      clearMangaPageCache();
    } else if (target === 'downloads') {
      for (const record of this.db.getDownloads()) this.downloads.remove(record.episodeId);
      removePathSync(downloadsRoot());
    } else if (target === 'updates') {
      const phase = this.updater.getState().phase;
      if (phase === 'downloading' || phase === 'verifying' || phase === 'ready' || phase === 'installing') {
        throw new AppError('Aguarde a instalação da atualização terminar antes de limpar estes arquivos.', 'UPDATE_RUNNING');
      }
      removePathSync(this.updateTempDir);
    } else if (target === 'other') {
      throw new AppError('Os dados em “Outros” incluem backups e configurações e não são apagados por aqui.', 'NOT_ALLOWED');
    } else {
      throw new AppError('Categoria de armazenamento inválida.', 'BAD_REQUEST');
    }
    return this.storageSnapshot();
  }

  private externalPlayerCandidates(id: ExternalPlayerId): string[] {
    const env = process.env;
    const list: string[] = [];
    const exe = process.platform === 'win32' ? `${id}.exe` : id;
    if (process.platform === 'win32') {
      if (id === 'vlc') {
        if (env.ProgramFiles) {
          list.push(path.join(env.ProgramFiles, 'VideoLAN', 'VLC', 'vlc.exe'));
          list.push(path.join(env.ProgramFiles, 'VLC', 'vlc.exe'));
        }
        if (env['ProgramFiles(x86)']) list.push(path.join(env['ProgramFiles(x86)'], 'VideoLAN', 'VLC', 'vlc.exe'));
        if (env.LOCALAPPDATA) {
          list.push(path.join(env.LOCALAPPDATA, 'Programs', 'VideoLAN', 'VLC', 'vlc.exe'));
          list.push(path.join(env.LOCALAPPDATA, 'VideoLAN', 'VLC', 'vlc.exe'));
        }
      } else {
        if (env.ProgramFiles) {
          list.push(path.join(env.ProgramFiles, 'mpv', 'mpv.exe'));
          list.push(path.join(env.ProgramFiles, 'mpv-player', 'mpv.exe'));
        }
        if (env['ProgramFiles(x86)']) list.push(path.join(env['ProgramFiles(x86)'], 'mpv', 'mpv.exe'));
        if (env.LOCALAPPDATA) {
          list.push(path.join(env.LOCALAPPDATA, 'Programs', 'mpv', 'mpv.exe'));
          list.push(path.join(env.LOCALAPPDATA, 'mpv', 'mpv.exe'));
          list.push(path.join(env.LOCALAPPDATA, 'mpv-player', 'mpv.exe'));
        }
        if (env.USERPROFILE) {
          list.push(path.join(env.USERPROFILE, 'scoop', 'shims', 'mpv.exe'));
          list.push(path.join(env.USERPROFILE, 'scoop', 'apps', 'mpv', 'current', 'mpv.exe'));
        }
        if (env.ProgramData) list.push(path.join(env.ProgramData, 'chocolatey', 'bin', 'mpv.exe'));
      }
    } else if (process.platform === 'darwin') {
      if (id === 'vlc') list.push('/Applications/VLC.app/Contents/MacOS/VLC');
      else list.push('/opt/homebrew/bin/mpv', '/usr/local/bin/mpv');
    } else {
      if (id === 'vlc') list.push('/usr/bin/vlc', '/snap/bin/vlc');
      else list.push('/usr/bin/mpv', '/usr/local/bin/mpv');
    }
    const pathEnv = env.PATH || env.Path || '';
    for (const dir of pathEnv.split(path.delimiter)) {
      if (dir) list.push(path.join(dir, exe));
    }
    return list;
  }

  private locateExternalPlayer(id: ExternalPlayerId): string | null {
    for (const candidate of this.externalPlayerCandidates(id)) {
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        /* tenta o próximo */
      }
    }
    return null;
  }

  async getExternalPlayers(): Promise<ExternalPlayerInfo[]> {
    const vlcPath = this.locateExternalPlayer('vlc');
    const mpvPath = this.locateExternalPlayer('mpv');
    return [
      { id: 'vlc', name: 'VLC media player', path: vlcPath ?? '', available: !!vlcPath },
      { id: 'mpv', name: 'MPV', path: mpvPath ?? '', available: !!mpvPath },
    ];
  }

  async openExternalPlayer(input: OpenExternalPlayerInput): Promise<void> {
    const animeId = String(input?.animeId ?? '').trim();
    const episodeId = String(input?.episodeId ?? '').trim();
    if (!animeId || !episodeId) throw new AppError('Episódio inválido.', 'BAD_REQUEST');
    const settings = this.db.getSettings();
    const requested = input?.player && input.player !== 'auto' ? input.player : settings.externalPlayer;
    const players = await this.getExternalPlayers();
    let target: ExternalPlayerInfo | undefined;
    if (requested && requested !== 'auto') {
      target = players.find((p) => p.id === requested && p.available);
      if (!target) {
        const label = requested === 'vlc' ? 'VLC' : 'MPV';
        throw new AppError(
          `${label} não foi encontrado neste computador. Instale o player ou escolha “Detectar automaticamente” nas Configurações.`,
          'NO_EXTERNAL_PLAYER',
        );
      }
    } else {
      target = players.find((p) => p.available);
      if (!target) {
        throw new AppError(
          'Nenhum player externo encontrado. Instale o VLC ou o MPV para abrir episódios fora do Banana Ani.',
          'NO_EXTERNAL_PLAYER',
        );
      }
    }

    const offline = this.db.getDownload(episodeId);
    let media = '';
    if (offline && offline.status === 'completed') {
      media = path.join(this.downloads.dirFor(offline), offline.kind === 'hls' ? 'index.m3u8' : 'video.mp4');
      if (!fs.existsSync(media)) {
        throw new AppError('O arquivo baixado não foi encontrado no disco. Baixe o episódio novamente.', 'NOT_FOUND');
      }
    } else {
      this.requireSession();
      const stream = await this.live.getStream(animeId, episodeId);
      if (stream.unavailable || !stream.qualities?.length) {
        throw new AppError(stream.message || 'Episódio indisponível para reprodução.', 'UNAVAILABLE');
      }
      const pref = stream.prefs?.quality ?? this.db.getContentPref(stream.animeId || animeId)?.quality;
      const quality = pickQuality(stream.qualities, undefined, pref, settings.defaultQuality);
      if (!quality) throw new AppError('Nenhuma qualidade disponível para reprodução.', 'UNAVAILABLE');
      media = quality.url;
    }

    try {
      const child = spawn(target.path, [media], { detached: true, stdio: 'ignore' });
      child.on('error', (err) => console.warn('[service] falha ao abrir player externo:', err));
      child.unref();
    } catch (err: any) {
      throw new AppError(`Não foi possível abrir o ${target.name}: ${err?.message ?? 'erro desconhecido'}.`, 'EXTERNAL_PLAYER');
    }
  }

  checkForUpdates(): Promise<UpdateCheckResult> {
    if (this.updateCheckInFlight) return this.updateCheckInFlight;
    const request = this.runUpdateCheck().finally(() => {
      this.updateCheckInFlight = null;
    });
    this.updateCheckInFlight = request;
    return request;
  }

  /** Estado atual do download/instalação da atualização (para a UI acompanhar por polling). */
  getUpdateInstallState(): UpdateInstallState {
    return this.updater.getState();
  }

  /** Inicia (ou reinicia) manualmente o download, a verificação e a instalação da atualização encontrada. */
  startUpdateInstall(): UpdateInstallState {
    const manifest = this.pendingUpdate;
    if (!manifest || !this.pendingUpdateEligible) {
      throw new AppError('Nenhuma atualização pronta para instalar. Use “Verificar atualizações” novamente.', 'NO_UPDATE');
    }
    if (!isNewerVersion(manifest.version, APP_VERSION)) {
      throw new AppError('Você já está na versão mais recente.', 'NO_UPDATE');
    }
    return this.updater.startManual(manifest);
  }

  private runningInstallSnapshot(): UpdateInstallState | undefined {
    const state = this.updater.getState();
    return state.phase === 'downloading' || state.phase === 'verifying' || state.phase === 'ready' || state.phase === 'installing'
      ? state
      : undefined;
  }

  private async runUpdateCheck(): Promise<UpdateCheckResult> {
    const currentVersion = APP_VERSION;
    const checkedAt = Date.now();
    const settings = this.db.getSettings();
    const server = resolveUpdateServer({
      runtimeUrl: process.env.BANANAANI_UPDATE_URL,
      settingUrl: settings.updateServerUrl,
      buildUrl: buildUpdateManifestUrl(),
    });
    const manifestUrl = server.url;
    const serverInfo = manifestUrl
      ? { serverUrl: manifestUrl, serverSource: server.source }
      : { serverSource: server.source };
    if (!manifestUrl) {
      this.pendingUpdate = null;
      this.pendingUpdateEligible = false;
      return {
        status: 'not-configured',
        currentVersion,
        checkedAt,
        ...serverInfo,
        install: this.runningInstallSnapshot(),
        message:
          'Nenhum servidor de atualizações está configurado nesta instalação. Configure o endereço do servidor em Configurações ou baixe novas versões pelos canais oficiais do projeto.',
      };
    }
    try {
      if (!/^https?:\/\//i.test(manifestUrl)) throw new Error('Endereço do manifesto de atualização inválido.');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      let res: Response;
      try {
        res = await fetch(manifestUrl, {
          headers: { Accept: 'application/json', 'User-Agent': `BananaAni/${currentVersion}` },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) throw new Error(`O servidor de atualizações respondeu ${res.status}.`);
      let raw: unknown;
      try {
        raw = await res.json();
      } catch {
        throw new Error('O servidor de atualizações devolveu uma resposta inválida.');
      }
      const manifest = parseUpdateManifest(raw);
      if (isNewerVersion(manifest.version, currentVersion)) {
        const installedCopy = isInstalledCopy(
          path.dirname(app.getPath('exe')),
          buildInstallerAppId(),
          app.isPackaged,
          process.platform,
        );
        const reason = autoUpdateUnavailableReason({
          packaged: app.isPackaged,
          platform: process.platform,
          installedCopy,
          manifest,
        });
        const canAutoUpdate = reason === null;
        this.pendingUpdate = manifest;
        this.pendingUpdateEligible = canAutoUpdate;
        let install = this.runningInstallSnapshot();
        if (canAutoUpdate) {
          const autoEnabled = process.env.BANANAANI_DISABLE_AUTO_UPDATE !== '1' && settings.autoUpdate !== false;
          if (autoEnabled) await this.updater.maybeAutoInstall(manifest);
          const current = this.updater.getState();
          if (current.version === manifest.version && current.phase !== 'idle') install = current;
        }
        return {
          status: 'available',
          currentVersion,
          latestVersion: manifest.version,
          url: manifest.url,
          ...(manifest.sha256 ? { sha256: manifest.sha256 } : {}),
          ...(manifest.size !== undefined ? { size: manifest.size } : {}),
          notes: manifest.notes,
          checkedAt,
          ...serverInfo,
          canAutoUpdate,
          ...(reason ? { autoUpdateReason: reason } : {}),
          ...(install ? { install } : {}),
          message: `Nova versão ${manifest.version} disponível.`,
        };
      }
      this.pendingUpdate = null;
      this.pendingUpdateEligible = false;
      return {
        status: 'up-to-date',
        currentVersion,
        latestVersion: manifest.version,
        checkedAt,
        ...serverInfo,
        install: this.runningInstallSnapshot(),
        message: `Você está na versão mais recente (${currentVersion}).`,
      };
    } catch (err: any) {
      const msg = err?.name === 'AbortError' ? 'O servidor de atualizações demorou para responder.' : (err?.message || 'Não foi possível verificar atualizações.');
      return { status: 'error', currentVersion, checkedAt, ...serverInfo, install: this.runningInstallSnapshot(), message: msg };
    }
  }

  // ------------------------------------------------------------------ Configurações
  async getSettings(): Promise<Settings> {
    return this.db.getSettings();
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const safePatch: Partial<Settings> = { ...(patch ?? {}) };
    const changingServer = Object.prototype.hasOwnProperty.call(safePatch, 'updateServerUrl');
    if (changingServer) {
      const error = updateServerUrlError(safePatch.updateServerUrl);
      if (error) throw new AppError(error, 'BAD_UPDATE_URL');
      safePatch.updateServerUrl = normalizeUpdateServerUrl(safePatch.updateServerUrl);
    }
    const saved = this.db.updateSettings(safePatch);
    if (changingServer) {
      // O último manifesto validado pertencia ao servidor anterior; a próxima checagem recarrega.
      this.pendingUpdate = null;
      this.pendingUpdateEligible = false;
    }
    if ('autoBackup' in safePatch || 'autoBackupFrequency' in safePatch) {
      this.maybeRunAutoBackup();
    }
    return saved;
  }

  async resetSettings(): Promise<Settings> {
    const s = this.db.resetSettings();
    return { ...s, shortcuts: { ...DEFAULT_SETTINGS.shortcuts } };
  }

  private currentAutostart(): boolean {
    try {
      const opts = this.loginItemOptions(true);
      return !!app.getLoginItemSettings({ path: opts.path, args: opts.args }).openAtLogin;
    } catch {
      return false;
    }
  }

  private loginItemOptions(openAtLogin: boolean): { openAtLogin: boolean; path: string; args: string[] } {
    const args = app.isPackaged ? [] : [app.getAppPath()];
    return { openAtLogin, path: process.execPath, args };
  }

  async setAutostart(enabled: boolean): Promise<boolean> {
    const opts = this.loginItemOptions(!!enabled);
    app.setLoginItemSettings(opts);
    return this.currentAutostart();
  }

  async clearCache(): Promise<void> {
    this.db.cacheClear();
    clearMangaPageCache();
    try {
      await session.defaultSession.clearCache();
    } catch (err) {
      console.warn('[service] falha ao limpar cache do Chromium:', err);
    }
  }

  async openExternal(url: string): Promise<void> {
    const u = String(url ?? '');
    if (!/^https?:\/\//i.test(u)) throw new AppError('Endereço externo inválido.', 'BAD_URL');
    await shell.openExternal(u);
  }

  async openDataFolder(): Promise<void> {
    await shell.openPath(dataDir());
  }

  async copyText(text: string): Promise<void> {
    clipboard.writeText(String(text ?? ''));
  }

  dispose(): void {
    if (this.recentsTimer) {
      clearTimeout(this.recentsTimer);
      this.recentsTimer = null;
    }
    if (this.maintenanceTimer) {
      clearInterval(this.maintenanceTimer);
      this.maintenanceTimer = null;
    }
    if (this.autoBackupTimer) {
      clearInterval(this.autoBackupTimer);
      this.autoBackupTimer = null;
    }
    try {
      this.downloads.dispose();
    } catch {
      /* ignore */
    }
    try {
      this.updater.dispose();
    } catch {
      /* ignore */
    }
    try {
      this.live.dispose();
    } catch {
      /* ignore */
    }
    this.db.close();
  }
}

export type ServiceApi = AppApi;
