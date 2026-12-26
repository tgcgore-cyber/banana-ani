import { app, BrowserWindow, clipboard, dialog, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AnimeCard,
  AnimeDetailResponse,
  AppApi,
  AuthResult,
  BackupResult,
  Bootstrap,
  CatalogParams,
  CatalogResponse,
  Category,
  ContentPref,
  EpisodesResponse,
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
  Profile,
  ProgressInput,
  RegisterInput,
  SearchParams,
  SearchResponse,
  Settings,
  StreamInfo,
  UpdateCheckResult,
  UpdateInstallState,
  UpdatesFeed,
} from '../shared/types';
import { APP_VERSION, DEFAULT_SETTINGS } from '../shared/defaults';
import { AppError } from '../shared/types';
import { buildBackupPayload, validateBackupPayload } from '../shared/backup';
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
import { Db, foldText } from './db';
import { isInstalledCopy } from './installInfo';
import { LiveProvider } from './liveProvider';
import { clearMangaPageCache, prefetchMangaPages } from './mediaCache';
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
  private updater: UpdateManager;
  private updateCheckInFlight: Promise<UpdateCheckResult> | null = null;
  private pendingUpdate: UpdateManifest | null = null;
  private pendingUpdateEligible = false;

  constructor() {
    this.db = new Db(path.join(dataDir(), 'banana-ani.db'));
    this.auth = new AuthStore();
    this.live = new LiveProvider(this.db);
    // Download/instalação silenciosa: em produção fica em %TEMP%\BananaAni-Update;
    // com dados isolados (BANANAANI_USER_DATA, usado em QA) fica dentro da pasta de dados.
    const updateTempDir = process.env.BANANAANI_USER_DATA
      ? path.join(dataDir(), 'updates')
      : path.join(app.getPath('temp'), 'BananaAni-Update');
    this.updater = new UpdateManager({
      currentVersion: APP_VERSION,
      tempDir: updateTempDir,
      quitApp: () => {
        try {
          app.quit();
        } catch {
          /* ignore */
        }
      },
    });
    const session = this.auth.load();
    this.mode = session.mode;
    this.profile = session.profile;
    this.live.token = session.token;
    // Mantém o índice local do catálogo atualizado em segundo plano (sem bloquear a abertura).
    if (this.mode === 'live' && session.token) void this.live.ensureCatalogSync();
    // Em sessões longas, revalida o catálogo periodicamente (o TTL interno evita excesso de rede).
    this.maintenanceTimer = setInterval(() => {
      if (this.mode !== 'live' || !this.live.token) return;
      void this.live.ensureCatalogSync();
    }, CATALOG_MAINTENANCE_INTERVAL_MS);
    if (typeof this.maintenanceTimer.unref === 'function') this.maintenanceTimer.unref();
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

  async login(input: LoginInput): Promise<AuthResult> {
    try {
      const email = (input.email ?? '').trim();
      if (!email || !input.password) return { ok: false, error: 'Informe e-mail e senha.' };
      if (!input.captchaToken) return { ok: false, error: 'Conclua a verificação do hCaptcha para entrar.' };
      const r = await this.live.login(email, input.password, input.captchaToken);
      const profile: Profile = { ...r.profile };
      this.mode = 'live';
      this.profile = profile;
      this.live.token = r.token;
      this.auth.saveLive(r.token, profile);
      void this.live.ensureCatalogSync();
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
      const profile: Profile = { ...r.profile };
      this.mode = 'live';
      this.profile = profile;
      this.live.token = r.token;
      this.auth.saveLive(r.token, profile);
      void this.live.ensureCatalogSync();
      return { ok: true, profile, mode: 'live' };
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  }

  logout(): void {
    this.auth.clear();
    this.mode = 'none';
    this.profile = null;
    this.live.token = null;
    if (this.recentsTimer) {
      clearTimeout(this.recentsTimer);
      this.recentsTimer = null;
    }
  }

  async validateSession(): Promise<{ valid: boolean; skipped?: boolean; reason?: string }> {
    if (this.mode !== 'live') return { valid: true };
    const token = this.live.token;
    if (!token) return { valid: false, reason: 'Sessão não encontrada. Entre novamente.' };
    try {
      const r = await this.live.tokenLogin(token);
      if (!r.valid) {
        this.logout();
        return { valid: false, reason: 'Sua sessão expirou. Entre novamente para continuar.' };
      }
      if (r.profile && (r.profile.name || r.profile.email)) {
        this.profile = { ...(this.profile ?? { id: 'live', name: 'Usuário' }), ...r.profile };
        this.auth.saveLive(token, this.profile);
      }
      return { valid: true };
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
  async getAnimeIntros(): Promise<Record<string, number>> {
    return this.db.getAnimeIntros();
  }

  async setAnimeIntro(animeId: string, seconds: number | null): Promise<Record<string, number>> {
    this.requireSession();
    return this.db.setAnimeIntro(String(animeId), seconds === null || seconds === undefined ? null : Number(seconds));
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
    this.requireSession();
    return this.live.getStream(params.animeId, params.episodeId);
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
  async exportBackup(explicitPath?: string): Promise<BackupResult> {
    const favorites: AnimeCard[] = this.db.getFavorites('live').map((f) => ({
      id: f.animeId,
      title: f.title,
      cover: f.cover,
      banner: f.banner,
      genres: f.genres,
      year: f.year,
      rating: f.rating,
    }));
    const payload = buildBackupPayload({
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
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, JSON.stringify(payload, null, 2), 'utf8');
    } catch (err: any) {
      throw new AppError(`Não foi possível salvar o backup: ${err?.message ?? 'erro de escrita'}.`, 'BACKUP_WRITE');
    }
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
