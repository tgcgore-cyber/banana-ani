import { contextBridge, ipcRenderer } from 'electron';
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
  HistoryEntry,
  HomeFeed,
  LoginInput,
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
  ProgressInput,
  RegisterInput,
  SearchParams,
  SearchResponse,
  Settings,
  StreamInfo,
  SubtitleTrack,
  UpdateCheckResult,
  UpdateInstallState,
  UpdatesFeed,
} from '../shared/types';

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (res && res.ok) return res.data as T;
  const err = new Error(res?.error?.message || 'Ocorreu um erro inesperado.') as Error & { code?: string };
  if (res?.error?.code) err.code = res.error.code;
  throw err;
}

const api: AppApi = {
  bootstrap: () => invoke<Bootstrap>('app:bootstrap'),
  login: (input: LoginInput) => invoke<AuthResult>('auth:login', input),
  register: (input: RegisterInput) => invoke<AuthResult>('auth:register', input),
  logout: () => invoke<void>('auth:logout'),
  validateSession: () => invoke<{ valid: boolean; skipped?: boolean; reason?: string }>('auth:validate'),

  getHome: (opts) => invoke<HomeFeed>('content:home', opts),
  getCategories: () => invoke<Category[]>('content:categories'),
  getCatalog: (params: CatalogParams) => invoke<CatalogResponse>('content:catalog', params),
  search: (params: SearchParams) => invoke<SearchResponse>('content:search', params),
  getMangaFeed: (opts) => invoke<MangaFeed>('content:mangaFeed', opts),
  searchManga: (params: MangaSearchParams) => invoke<MangaSearchResponse>('content:searchManga', params),
  getManga: (id: string) => invoke<MangaDetail>('content:manga', id),
  getMangaChapters: (mangaId: string) => invoke<MangaChapter[]>('content:mangaChapters', mangaId),
  getMangaChapter: (mangaId: string, chapterId: string) =>
    invoke<MangaReaderChapter>('content:mangaChapter', mangaId, chapterId),
  getMangaFavorites: () => invoke<MangaFavorite[]>('user:mangaFavorites'),
  toggleMangaFavorite: (card: MangaCard) => invoke<boolean>('user:toggleMangaFavorite', card),
  getMangaProgress: (mangaId: string) => invoke<MangaProgress | null>('user:mangaProgress', mangaId),
  getMangaProgressList: () => invoke<MangaProgress[]>('user:mangaProgressList'),
  saveMangaProgress: (input: MangaProgressInput) => invoke<MangaProgress>('user:saveMangaProgress', input),
  getMangaHistory: () => invoke<MangaHistoryEntry[]>('user:mangaHistory'),
  removeMangaHistory: (mangaId: string, chapterId: string) => invoke<void>('user:removeMangaHistory', mangaId, chapterId),
  getMangaReadChapters: (mangaId: string) => invoke<string[]>('user:mangaReadChapters', mangaId),
  setMangaChapterRead: (mangaId: string, chapterId: string, read: boolean, meta?: MangaChapterMeta) =>
    invoke<void>('user:setMangaChapterRead', mangaId, chapterId, read, meta),
  prefetchMangaPages: (urls: string[]) => invoke<number>('manga:prefetchPages', urls),
  getUpdates: (opts?: { refresh?: boolean }) => invoke<UpdatesFeed>('content:updates', opts),
  markUpdatesSeen: (mangaId?: string) => invoke<UpdatesFeed>('content:markUpdatesSeen', mangaId),

  getAnimeIntros: () => invoke<Record<string, number>>('user:animeIntros'),
  setAnimeIntro: (animeId: string, seconds: number | null) => invoke<Record<string, number>>('user:setAnimeIntro', animeId, seconds),
  saveContentPref: (animeId: string, pref: ContentPref) => invoke<void>('user:saveContentPref', animeId, pref),
  setEpisodeWatched: (input: ProgressInput, watched: boolean) => invoke<void>('user:setEpisodeWatched', input, watched),
  exportBackup: (filePath?: string) => invoke<BackupResult>('user:exportBackup', filePath),
  importBackup: (filePath?: string) => invoke<BackupResult>('user:importBackup', filePath),
  checkForUpdates: () => invoke<UpdateCheckResult>('system:checkUpdates'),
  getUpdateInstallState: () => invoke<UpdateInstallState>('system:getUpdateInstallState'),
  installUpdate: () => invoke<UpdateInstallState>('system:installUpdate'),

  getSearchHistory: () => invoke<string[]>('content:searchHistory'),
  clearSearchHistory: () => invoke<void>('content:clearSearchHistory'),
  getAnime: (id: string) => invoke<AnimeDetailResponse>('content:anime', id),
  getEpisodes: (params: { animeId: string; seasonId: string; order?: 'asc' | 'desc' }) =>
    invoke<EpisodesResponse>('content:episodes', params),
  getStream: (params: { animeId: string; episodeId: string }) => invoke<StreamInfo>('content:stream', params),

  toggleFavorite: (animeId: string) => invoke<{ favorited: boolean }>('user:toggleFavorite', animeId),
  getFavorites: () => invoke<AnimeCard[]>('user:favorites'),
  getHistory: () => invoke<HistoryEntry[]>('user:history'),
  removeHistory: (episodeId: string) => invoke<void>('user:removeHistory', episodeId),
  clearHistory: () => invoke<void>('user:clearHistory'),
  saveProgress: (input: ProgressInput) => invoke<HistoryEntry>('user:saveProgress', input),

  probeLocalSubtitle: () => invoke<SubtitleTrack | null>('subtitle:pickLocal'),

  getSettings: () => invoke<Settings>('settings:get'),
  updateSettings: (patch: Partial<Settings>) => invoke<Settings>('settings:update', patch),
  resetSettings: () => invoke<Settings>('settings:reset'),

  setAutostart: (enabled: boolean) => invoke<boolean>('system:setAutostart', enabled),
  clearCache: () => invoke<void>('system:clearCache'),
  openExternal: (url: string) => invoke<void>('system:openExternal', url),
  openDataFolder: () => invoke<void>('system:openDataFolder'),
  copyText: (text: string) => invoke<void>('system:copyText', text),
};

contextBridge.exposeInMainWorld('bananaAni', api);
