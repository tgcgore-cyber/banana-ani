import type { UpdateServerConfig, UpdateServerSource } from './version';

export type Mode = 'live' | 'none';

export interface Profile {
  id: string;
  name: string;
  email?: string;
  avatar?: string;
  bio?: string;
}

export interface Category {
  name: string;
  slug: string;
  cape: string;
  color: string;
  count?: number;
}

export interface AnimeCard {
  id: string;
  title: string;
  cover: string;
  banner?: string;
  synopsis?: string;
  genres?: string[];
  year?: number;
  rating?: number;
  episodeCount?: number;
  dubbed?: boolean;
  badge?: string;
}

export interface SpotlightItem {
  animeId: string;
  episodeId?: string;
  title: string;
  synopsis?: string;
  banner: string;
  cover?: string;
  genres?: string[];
  rating?: number;
  year?: number;
  badge?: string;
}

export interface ContinueItem {
  animeId: string;
  episodeId: string;
  seasonId?: string;
  animeTitle: string;
  animeCover: string;
  episodeNumber: string;
  episodeTitle: string;
  seasonName?: string;
  thumbnail?: string;
  progress: number;
  position?: number;
  duration?: number;
  remainingMinutes?: number;
  updatedAt?: number;
  completed?: boolean;
}

export interface NewEpisodeItem {
  animeId: string;
  episodeId: string;
  seasonId?: string;
  animeTitle: string;
  episodeTitle: string;
  episodeNumber: string;
  thumbnail?: string;
  dubbed?: boolean;
}

export interface FeedRow {
  id: string;
  title: string;
  subtitle?: string;
  items: AnimeCard[];
}

export interface HomeFeed {
  spotlight: SpotlightItem[];
  continueWatching: ContinueItem[];
  rows: FeedRow[];
  newEpisodes: NewEpisodeItem[];
  recentHistory: ContinueItem[];
  /** Mangás com leitura em andamento (fileira "Continuar lendo"). */
  continueReading?: MangaProgress[];
  /** Capítulos novos dos mangás acompanhados pelo usuário. */
  newChapters?: MangaUpdateItem[];
  /** Gêneros mais frequentes no histórico/favoritos do usuário. */
  yourGenres?: GenreInterest[];
  alert?: { title: string; text?: string; url?: string };
}

export interface GenreInterest {
  name: string;
  slug?: string;
  count: number;
}

export interface Season {
  id: string;
  name: string;
  dubbed: boolean;
}

export interface Episode {
  id: string;
  animeId: string;
  seasonId?: string;
  number: number;
  numberLabel: string;
  title: string;
  thumbnail?: string;
  durationMinutes: number;
  dubbed: boolean;
}

export interface AnimeDetails extends AnimeCard {
  synopsis: string;
  genres: string[];
  parentalRating?: string;
  releaseDay?: string;
  date?: string;
  seasons: Season[];
  favorited: boolean;
  liked: boolean;
  commentsCount: number;
}

export interface AnimeDetailResponse {
  details: AnimeDetails;
  seasons: Season[];
  /** Animes do mesmo gênero (relacionados). */
  related?: AnimeCard[];
}

export interface EpisodesResponse {
  episodes: Episode[];
  seasonId?: string;
  total?: number;
}

export interface HistoryEntry {
  animeId: string;
  animeTitle: string;
  animeCover: string;
  episodeId: string;
  seasonId?: string;
  seasonName?: string;
  episodeNumber: string;
  episodeTitle: string;
  thumbnail?: string;
  position: number;
  duration: number;
  percentage: number;
  updatedAt: number;
  completed: boolean;
}

export interface SubtitleTrack {
  id: string;
  label: string;
  lang: string;
  url?: string;
  content?: string;
  source: 'bundled' | 'sidecar' | 'api' | 'local';
}

export interface StreamQuality {
  id: string;
  label: string;
  url: string;
  height?: number;
}

export interface AudioTrackInfo {
  id: string;
  label: string;
  lang?: string;
}

export interface ContentPref {
  /** Qualidade escolhida para o conteúdo (id/label da qualidade ou "auto"). */
  quality?: string;
  /** Id da faixa de áudio escolhida. */
  audio?: string;
  /** Id da legenda escolhida; "off" indica legendas desligadas. */
  subtitleId?: string;
}

/** Intervalo da abertura (abertura/opening) de um anime, em segundos. */
export interface AnimeIntroRange {
  start: number;
  end: number;
}

export interface StreamInfo {
  episodeId: string;
  animeId: string;
  animeTitle: string;
  animeCover?: string;
  episodeThumbnail?: string;
  seasonId?: string;
  seasonName?: string;
  episodeNumber: string;
  episodeTitle: string;
  qualities: StreamQuality[];
  subtitles: SubtitleTrack[];
  audioTracks: AudioTrackInfo[];
  nextEpisode: Episode | null;
  previousEpisode: Episode | null;
  unavailable?: boolean;
  message?: string;
  /** Preferências salvas pelo usuário para este anime (qualidade/áudio/legenda). */
  prefs?: ContentPref;
  /** Intervalo da abertura configurado para este anime; ausente significa que não há abertura cadastrada. */
  intro?: AnimeIntroRange | null;
  /** Stream servido do armazenamento offline (download concluído). */
  offline?: boolean;
}

export interface SearchParams {
  query: string;
  page?: number;
  tags?: string[];
  sort?: CatalogSort;
}

export interface CatalogSyncStatus {
  /** Sincronização em andamento neste momento. */
  running: boolean;
  /** Já concluiu ao menos uma sincronização completa do catálogo. */
  synced: boolean;
  animeCount: number;
  mangaCount: number;
  updatedAt?: number;
  error?: string;
}

export interface SearchResponse {
  items: AnimeCard[];
  page: number;
  hasMore: boolean;
  total?: number;
  sync?: CatalogSyncStatus;
}

export type CatalogSort = 'catalog' | 'popular' | 'recent' | 'year' | 'az' | 'rating';

export interface CatalogParams {
  category?: string;
  sort?: CatalogSort;
  page?: number;
  /** Força uma nova sincronização do catálogo com a API oficial. */
  refresh?: boolean;
}

export interface CatalogResponse {
  items: AnimeCard[];
  page: number;
  hasMore: boolean;
  title?: string;
  total?: number;
  sync?: CatalogSyncStatus;
}

export interface MangaCard {
  id: string;
  title: string;
  cover: string;
  author?: string;
  source?: number;
  sourceName?: string;
  url?: string;
  sourceUrl?: string;
  badge?: string;
  year?: number;
  genres?: string[];
  banner?: string;
}

export interface MangaFeedRow {
  id: string;
  title: string;
  subtitle?: string;
  items: MangaCard[];
}

export interface MangaFeed {
  rows: MangaFeedRow[];
  spotlight: MangaCard[];
  sync?: CatalogSyncStatus;
}

export interface MangaSearchParams {
  query: string;
  page?: number;
  tags?: string[];
  /** Ordenação dos resultados (padrão: ranking de relevância). */
  sort?: CatalogSort;
  /** Força uma nova sincronização do catálogo antes de buscar. */
  refresh?: boolean;
}

export interface MangaSearchResponse {
  items: MangaCard[];
  page: number;
  hasMore: boolean;
  total?: number;
  sync?: CatalogSyncStatus;
}

export interface MangaChapter {
  id: string;
  title: string;
  number?: string;
  date?: string;
  scanlator?: string;
  /** 1 = NineManga BR, 2 = MangaDex, 3 = MangaLivre, 4 = Tomato Animes. */
  source?: number;
  sourceName?: string;
  /** URL original da fonte (quando informada pela API). */
  sourceUrl?: string;
  /** Identificador/URL usado para consultar as páginas na fonte. */
  url?: string;
}

export interface MangaDetail {
  id: string;
  title: string;
  cover: string;
  author?: string;
  synopsis?: string;
  genres?: string[];
  status?: string;
  year?: number;
  rating?: number;
  source?: number;
  sourceName?: string;
  url?: string;
  sourceUrl?: string;
  chapters: MangaChapter[];
  /** Mensagem quando a lista de capítulos não pôde ser carregada (detalhes seguem visíveis). */
  chaptersError?: string;
  favorited?: boolean;
  /** Progresso de leitura salvo (para "Continuar lendo" e CTA único). */
  progress?: MangaProgress | null;
  /** Ids dos capítulos marcados como lidos. */
  readChapterIds?: string[];
}

export interface MangaReaderChapter {
  mangaId: string;
  /** Título do mangá (usado no cabeçalho e no título da janela em links diretos). */
  mangaTitle: string;
  mangaCover?: string;
  chapter: MangaChapter;
  pages: string[];
  chapters: MangaChapter[];
  prevChapterId?: string;
  nextChapterId?: string;
  favorited?: boolean;
  /** Capítulo já marcado como lido. */
  read?: boolean;
}

export interface MangaFavorite extends MangaCard {
  addedAt: number;
}

export interface MangaProgressInput {
  mangaId: string;
  mangaTitle: string;
  mangaCover: string;
  chapterId: string;
  chapterTitle: string;
  chapterNumber?: string;
  /** Página atual (base 0). */
  page: number;
  totalPages: number;
  nextChapterId?: string;
  nextChapterTitle?: string;
  completed?: boolean;
}

export interface MangaProgress extends MangaProgressInput {
  /** Fração lida do capítulo atual (0–1). */
  pageProgress: number;
  completed: boolean;
  updatedAt: number;
}

export interface MangaHistoryEntry {
  mangaId: string;
  mangaTitle: string;
  mangaCover: string;
  chapterId: string;
  chapterTitle: string;
  chapterNumber?: string;
  page: number;
  totalPages: number;
  /** Fração lida do capítulo (0–1). */
  progress: number;
  updatedAt: number;
  completed: boolean;
}

export interface MangaChapterMeta {
  mangaTitle: string;
  mangaCover?: string;
  chapterTitle: string;
  chapterNumber?: string;
}

export interface MangaUpdateItem {
  mangaId: string;
  mangaTitle: string;
  mangaCover: string;
  latestChapterId: string;
  latestChapterTitle: string;
  latestChapterNumber?: string;
  newChapters: MangaChapter[];
  updatedAt?: number;
}

export interface UpdatesFeed {
  items: MangaUpdateItem[];
  followedCount: number;
  unseen: number;
  checkedAt: number;
}

export interface BackupCounts {
  history: number;
  favorites: number;
  mangaFavorites: number;
  mangaProgress: number;
  mangaHistory: number;
}

export interface BackupResult {
  canceled: boolean;
  path?: string;
  counts?: BackupCounts;
}

export type UpdateCheckStatus = 'available' | 'up-to-date' | 'not-configured' | 'error';

/** Fases do download/instalação automática da atualização (estado mantido no processo principal). */
export type UpdateInstallPhase = 'idle' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'error';

export interface UpdateInstallState {
  phase: UpdateInstallPhase;
  version?: string;
  receivedBytes?: number;
  totalBytes?: number | null;
  percent?: number | null;
  message?: string;
  error?: string;
  updatedAt: number;
}

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  currentVersion: string;
  latestVersion?: string;
  url?: string;
  /** SHA-256 (hex) do instalador publicado no manifesto; obrigatório para a atualização automática. */
  sha256?: string;
  /** Tamanho em bytes do instalador (opcional; quando presente é conferido após o download). */
  size?: number;
  notes?: string;
  message?: string;
  checkedAt: number;
  /** Endereço do manifesto consultado nesta checagem (quando há servidor configurado). */
  serverUrl?: string;
  /** Origem do endereço do manifesto (ambiente, Configurações, build ou nenhuma). */
  serverSource?: UpdateServerSource;
  /** true quando esta instalação consegue baixar, conferir o SHA-256, instalar e reiniciar sozinha. */
  canAutoUpdate?: boolean;
  /** Motivo legível quando canAutoUpdate é false (cópia não instalada, manifesto sem hash etc.). */
  autoUpdateReason?: string;
  /** Estado atual do download/instalação, quando em andamento ou com erro. */
  install?: UpdateInstallState;
}

export type AccentId = 'banana' | 'amber' | 'rose' | 'violet' | 'emerald' | 'sky';

export interface Settings {
  accent: AccentId;
  sidebarCollapsed: boolean;
  reduceMotion: boolean;
  defaultQuality: 'auto' | 'fhd' | 'mhd' | 'shd';
  autoPlayNext: boolean;
  autoNextDelay: number;
  resumePlayback: boolean;
  /** Exibe o botão "Pular abertura" quando há abertura configurada para o anime. */
  skipIntroEnabled: boolean;
  /** Pula automaticamente a abertura ao chegar no início do intervalo configurado. */
  autoSkipIntro: boolean;
  defaultVolume: number;
  defaultRate: number;
  subtitleSize: 'small' | 'medium' | 'large' | 'xlarge';
  subtitleColor: 'white' | 'yellow' | 'green' | 'cyan';
  subtitleBackground: 'dark' | 'light' | 'none';
  subtitleOffset: number;
  shortcuts: Record<string, string>;
  showContinueOnHome: boolean;
  /** Em cópias instaladas pelo instalador, baixa/verifica/instala sozinho quando há versão nova. */
  autoUpdate: boolean;
  /** URL do manifesto (latest.json) configurada nas Configurações; vazio usa a URL do build. */
  updateServerUrl: string;
  /** Minimizar/fechar a janela mantém o app rodando na bandeja do sistema. */
  minimizeToTray: boolean;
  /** Notificações nativas do Windows (opt-in, silenciosas e só em segundo plano). */
  desktopNotifications: boolean;
  /** Ao reabrir, volta para a última tela visitada. */
  rememberLastScreen: boolean;
  /** Gera backups locais automáticos na pasta de dados. */
  autoBackup: boolean;
  autoBackupFrequency: 'daily' | 'weekly';
  /** Player externo usado pelo botão "Abrir em player externo". */
  externalPlayer: 'auto' | 'vlc' | 'mpv';
}

export interface ProgressInput {
  animeId: string;
  animeTitle: string;
  animeCover: string;
  episodeId: string;
  seasonId?: string;
  seasonName?: string;
  episodeNumber: string;
  episodeTitle: string;
  thumbnail?: string;
  position: number;
  duration: number;
}

export type DownloadStatus = 'queued' | 'downloading' | 'processing' | 'completed' | 'error';

export interface DownloadItem {
  episodeId: string;
  animeId: string;
  animeTitle: string;
  animeCover?: string;
  episodeNumber: string;
  episodeTitle: string;
  seasonId?: string;
  seasonName?: string;
  thumbnail?: string;
  qualityId: string;
  qualityLabel: string;
  qualityHeight?: number;
  kind: 'mp4' | 'hls';
  status: DownloadStatus;
  /** Progresso de 0 a 100. */
  progress: number;
  receivedBytes: number;
  totalBytes?: number | null;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface DownloadRequest {
  animeId: string;
  episodeId: string;
  /** Id da qualidade retornada em getStream; vazio/ausente usa a qualidade padrão. */
  qualityId?: string;
}

export type StorageCategoryId = 'catalog' | 'covers' | 'mangaPages' | 'downloads' | 'updates' | 'other';

export interface StorageCategoryUsage {
  id: StorageCategoryId;
  bytes: number;
  items?: number;
}

export interface StorageUsage {
  categories: StorageCategoryUsage[];
  totalBytes: number;
  diskFreeBytes?: number;
  diskTotalBytes?: number;
  dataPath: string;
}

export interface BackupFileInfo {
  path: string;
  name: string;
  size: number;
  modifiedAt: number;
  auto: boolean;
}

export type ExternalPlayerId = 'vlc' | 'mpv';

export interface ExternalPlayerInfo {
  id: ExternalPlayerId;
  name: string;
  path: string;
  available: boolean;
}

export interface OpenExternalPlayerInput {
  animeId: string;
  episodeId: string;
  player?: ExternalPlayerId | 'auto';
}

export interface MiniPlayerRequest {
  animeId: string;
  episodeId: string;
  position?: number;
  title?: string;
}

export type MediaCommand = 'play-pause' | 'next' | 'previous' | 'stop';

export interface MediaState {
  episodeId?: string;
  title: string;
  subtitle?: string;
  artwork?: string;
  playing: boolean;
  position?: number;
  duration?: number;
  canNext?: boolean;
  canPrev?: boolean;
}

export interface DesktopNotificationInput {
  title: string;
  body?: string;
  route?: string;
  /** Evita notificar duas vezes o mesmo evento (persistido no processo principal). */
  dedupeKey?: string;
}

export interface NavCommand {
  action: 'back' | 'forward';
}

export interface Bootstrap {
  version: string;
  mode: Mode;
  profile: Profile | null;
  settings: Settings;
  autostart: boolean;
  platform: string;
  userDataPath: string;
  /** Endereço efetivo e origem do servidor de atualizações desta instalação. */
  updateServer: UpdateServerConfig;
}

export interface LoginInput {
  email: string;
  password: string;
  captchaToken: string;
}

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
  captchaToken: string;
}

export interface AuthResult {
  ok: boolean;
  profile?: Profile;
  mode?: Mode;
  error?: string;
  code?: number;
}

export interface AppApi {
  bootstrap(): Promise<Bootstrap>;
  login(input: LoginInput): Promise<AuthResult>;
  register(input: RegisterInput): Promise<AuthResult>;
  logout(): Promise<void>;
  validateSession(): Promise<{ valid: boolean; skipped?: boolean; reason?: string }>;
  getHome(opts?: { refresh?: boolean }): Promise<HomeFeed>;
  getCategories(): Promise<Category[]>;
  getCatalog(params: CatalogParams): Promise<CatalogResponse>;
  search(params: SearchParams): Promise<SearchResponse>;
  getMangaFeed(opts?: { refresh?: boolean }): Promise<MangaFeed>;
  searchManga(params: MangaSearchParams): Promise<MangaSearchResponse>;
  getManga(id: string): Promise<MangaDetail>;
  getMangaChapters(mangaId: string): Promise<MangaChapter[]>;
  getMangaChapter(mangaId: string, chapterId: string): Promise<MangaReaderChapter>;
  /** Biblioteca de mangás: favoritos, progresso, histórico e capítulos lidos. */
  getMangaFavorites(): Promise<MangaFavorite[]>;
  toggleMangaFavorite(card: MangaCard): Promise<boolean>;
  getMangaProgress(mangaId: string): Promise<MangaProgress | null>;
  getMangaProgressList(): Promise<MangaProgress[]>;
  saveMangaProgress(input: MangaProgressInput): Promise<MangaProgress>;
  getMangaHistory(): Promise<MangaHistoryEntry[]>;
  removeMangaHistory(mangaId: string, chapterId: string): Promise<void>;
  getMangaReadChapters(mangaId: string): Promise<string[]>;
  setMangaChapterRead(mangaId: string, chapterId: string, read: boolean, meta?: MangaChapterMeta): Promise<void>;
  /** Baixa e guarda páginas no cache local (retorna quantas ficaram disponíveis). */
  prefetchMangaPages(urls: string[]): Promise<number>;
  getUpdates(opts?: { refresh?: boolean }): Promise<UpdatesFeed>;
  markUpdatesSeen(mangaId?: string): Promise<UpdatesFeed>;
  /** Preferências do player por conteúdo (intervalo da abertura por anime). */
  getAnimeIntros(): Promise<Record<string, AnimeIntroRange>>;
  setAnimeIntro(animeId: string, range: AnimeIntroRange | null): Promise<Record<string, AnimeIntroRange>>;
  saveContentPref(animeId: string, pref: ContentPref): Promise<void>;
  /** Marca/desmarca um episódio como assistido manualmente (desmarcar remove do histórico). */
  setEpisodeWatched(input: ProgressInput, watched: boolean): Promise<void>;
  /** Marca/desmarca vários episódios de uma vez (ex.: temporada inteira). */
  setEpisodesWatched(inputs: ProgressInput[], watched: boolean): Promise<void>;
  exportBackup(path?: string): Promise<BackupResult>;
  importBackup(path?: string): Promise<BackupResult>;
  /** Backups locais (automáticos e manuais) disponíveis para restauração. */
  listBackups(): Promise<BackupFileInfo[]>;
  createBackupNow(): Promise<BackupFileInfo>;
  /** Downloads offline de episódios. */
  getDownloads(): Promise<DownloadItem[]>;
  startDownload(input: DownloadRequest): Promise<DownloadItem>;
  cancelDownload(episodeId: string): Promise<void>;
  retryDownload(episodeId: string): Promise<void>;
  removeDownload(episodeId: string): Promise<void>;
  onDownloadsChanged(cb: (items: DownloadItem[]) => void): () => void;
  /** Uso de armazenamento local por categoria e limpeza seletiva. */
  getStorageUsage(): Promise<StorageUsage>;
  clearStorage(category: StorageCategoryId): Promise<StorageUsage>;
  /** Players externos instalados (VLC/MPV). */
  getExternalPlayers(): Promise<ExternalPlayerInfo[]>;
  openExternalPlayer(input: OpenExternalPlayerInput): Promise<void>;
  /** Janela compacta sempre no topo e foco na janela principal. */
  openMiniPlayer(input: MiniPlayerRequest): Promise<void>;
  closeMiniPlayer(): Promise<void>;
  showMainWindow(): Promise<void>;
  showNotification(input: DesktopNotificationInput): Promise<void>;
  /** Estado de reprodução enviado à barra de tarefas/teclas multimídia. */
  setMediaState(state: MediaState | null): Promise<void>;
  onNavigate(cb: (command: NavCommand) => void): () => void;
  onOpenRoute(cb: (route: string) => void): () => void;
  onMediaCommand(cb: (command: MediaCommand) => void): () => void;
  checkForUpdates(): Promise<UpdateCheckResult>;
  /** Estado atual do download/instalação da atualização (mantido no processo principal). */
  getUpdateInstallState(): Promise<UpdateInstallState>;
  /** Inicia (ou reinicia) o download, a verificação e a instalação da atualização já encontrada. */
  installUpdate(): Promise<UpdateInstallState>;
  getSearchHistory(): Promise<string[]>;
  clearSearchHistory(): Promise<void>;
  getAnime(id: string): Promise<AnimeDetailResponse>;
  getEpisodes(params: { animeId: string; seasonId: string; order?: 'asc' | 'desc' }): Promise<EpisodesResponse>;
  toggleFavorite(animeId: string): Promise<{ favorited: boolean }>;
  getFavorites(): Promise<AnimeCard[]>;
  getHistory(): Promise<HistoryEntry[]>;
  removeHistory(episodeId: string): Promise<void>;
  clearHistory(): Promise<void>;
  saveProgress(input: ProgressInput): Promise<HistoryEntry>;
  getStream(params: { animeId: string; episodeId: string }): Promise<StreamInfo>;
  probeLocalSubtitle(): Promise<SubtitleTrack | null>;
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  resetSettings(): Promise<Settings>;
  setAutostart(enabled: boolean): Promise<boolean>;
  clearCache(): Promise<void>;
  openExternal(url: string): Promise<void>;
  openDataFolder(): Promise<void>;
  copyText(text: string): Promise<void>;
}

export class AppError extends Error {
  code?: string;
  /** Código HTTP quando o erro veio de uma resposta do servidor. */
  status?: number;
  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
  }
}
