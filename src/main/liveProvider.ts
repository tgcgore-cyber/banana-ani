import os from 'node:os';
import type {
  AnimeCard,
  AnimeDetailResponse,
  AudioTrackInfo,
  CatalogParams,
  CatalogResponse,
  CatalogSyncStatus,
  Category,
  ContinueItem,
  Episode,
  EpisodesResponse,
  FeedRow,
  HistoryEntry,
  HomeFeed,
  MangaCard,
  MangaChapter,
  MangaDetail,
  MangaFeed,
  MangaFeedRow,
  MangaReaderChapter,
  MangaSearchParams,
  MangaSearchResponse,
  MangaUpdateItem,
  NewEpisodeItem,
  SearchParams,
  SearchResponse,
  Season,
  SpotlightItem,
  StreamInfo,
  StreamQuality,
  UpdatesFeed,
} from '../shared/types';
import { AppError } from '../shared/types';
import { pickOneContinuePerAnime } from '../shared/continueWatching';
import { findNewChapters, pickLatestChapter } from '../shared/chapters';
import type { CatalogKind, CatalogRow, CatalogSearchItemInput, Db } from './db';
import { foldText } from './db';
import { languageLabel } from './subtitles';
import { APP_VERSION as BANANAANI_APP_VERSION } from '../shared/defaults';
import {
  AUTH_V3_ACCEPT_LANGUAGE,
  AUTH_V3_DEVICE_MODEL,
  AUTH_V3_USER_AGENT,
  generateRefreshToken,
  mapAuthV3HttpError,
  parseAuthV3Refresh,
  parseAuthV3Session,
  parseAuthV3SessionAccount,
  type AuthV3Operation,
} from './authV3';

const DEFAULT_API_BASE = 'https://prod-api.tomatoanimes.com';
const DEFAULT_MANGADEX_API_BASE = 'https://api.mangadex.org';
const CDN_BASE = 'https://cdn.tomatoanimes.com';
const MANGA_READER_UA = `BananaAni/${BANANAANI_APP_VERSION} (Windows)`;

/** Permite apontar para uma API simulada local em testes automatizados. */
function apiBase(): string {
  const raw = (process.env.BANANAANI_API_BASE || '').trim();
  return (raw || DEFAULT_API_BASE).replace(/\/+$/, '');
}

/** API pública do MangaDex (capítulos de source=2); também configurável nos testes. */
function mangadexApiBase(): string {
  const raw = (process.env.BANANAANI_MANGADEX_API_BASE || '').trim();
  return (raw || DEFAULT_MANGADEX_API_BASE).replace(/\/+$/, '');
}
const APP_VERSION = '1.4.3';
const CATALOG_PAGE_SIZE = 24;
const FEED_TTL_MS = 2 * 60 * 1000;
const DETAIL_TTL_MS = 10 * 60 * 1000;
const EPISODES_TTL_MS = 5 * 60 * 1000;
/** Tamanho da página do endpoint oficial v3 de episódios (mesmo valor usado pelo app Android). */
const EPISODES_PAGE_SIZE = 25;
/** Paginação do endpoint oficial v3 de capítulos (limite e offset máximo usados pelo app Android). */
const MANGA_CHAPTERS_PAGE_SIZE = 100;
const MANGA_CHAPTERS_MAX_OFFSET = 1000;
const SYNC_TTL_MS = 30 * 60 * 1000;
const SEARCH_PAGE_LEN = 50;
const CATALOG_CACHE_PREFIX = 'v2:';
const MODEL = `Windows/${os.release().split('.')[0] || '10'}/BananaAni`.replace(/\s+/g, '-');
/** Identificador de dispositivo no formato do app oficial: "<versão>/<fabricante>/<modelo>" (campo "fingerprint"). */
const FINGERPRINT = MODEL;
/** Modelo de dispositivo enviado nas operações de auth v3 (o app oficial envia Build.MODEL). */
const AUTH_DEVICE_MODEL = AUTH_V3_DEVICE_MODEL;
/** Margem para renovar o access token antes de expirar. */
const AUTH_REFRESH_SKEW_MS = 60 * 1000;

/** Categorias públicas da API oficial (usadas como fallback se /v2/content/categories falhar). */
const DEFAULT_TAGS = [
  'Aventura',
  'Ação',
  'Comédia',
  'Dublado',
  'Drama',
  'Escolar',
  'Fantasia',
  'Romance',
  'Slice Of Life',
  'Sobrenatural',
  'Sci-Fi',
  'Shounen',
];

const GENRE_NAMES: Record<string, string> = {
  acao: 'Ação',
  aventura: 'Aventura',
  comedia: 'Comédia',
  dublado: 'Dublado',
  drama: 'Drama',
  escolar: 'Escolar',
  fantasia: 'Fantasia',
  romance: 'Romance',
  'slice of life': 'Slice Of Life',
  sobrenatural: 'Sobrenatural',
  'sci-fi': 'Sci-Fi',
  shounen: 'Shounen',
  ecchi: 'Ecchi',
  yaoi: 'Yaoi',
  'super poderes': 'Super Poderes',
  misterio: 'Mistério',
  terror: 'Terror',
  musica: 'Música',
  esporte: 'Esporte',
  mecha: 'Mecha',
  isekai: 'Isekai',
  seinen: 'Seinen',
  shoujo: 'Shoujo',
  josei: 'Josei',
};

function prettyGenre(raw: string): string {
  const clean = String(raw ?? '').trim();
  if (!clean) return '';
  const key = foldText(clean);
  if (GENRE_NAMES[key]) return GENRE_NAMES[key];
  // A API devolve tags em maiúsculas ("AÇÃO", "SLICE OF LIFE"); deixa em formato de exibição.
  if (clean === clean.toUpperCase()) {
    return clean
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Helpers tolerantes de parsing
// ---------------------------------------------------------------------------
type AnyObj = Record<string, any>;

function isObj(v: any): v is AnyObj {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function pick(obj: any, keys: string[]): any {
  if (!isObj(obj)) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

function str(v: any, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return fallback;
}

function num(v: any): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function bool(v: any): boolean {
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'yes' || v === 'sim';
}

function parseGenres(v: any): string[] {
  if (!v) return [];
  if (Array.isArray(v)) {
    return v
      .map((g) => (typeof g === 'string' ? prettyGenre(g) : prettyGenre(str(pick(g, ['name', 'title', 'genre_name', 'label'])))))
      .filter(Boolean);
  }
  if (typeof v === 'string') return v.split(/[,/|]/).map((x) => prettyGenre(x)).filter(Boolean);
  return [];
}

function fixUrl(raw: any, base = CDN_BASE): string {
  const u = str(raw).trim();
  if (!u || u === 'null' || u === 'undefined') return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('//')) return `https:${u}`;
  if (u.startsWith('/')) return `${base}${u}`;
  return u;
}

function normalizeProgress(v: any): number {
  const n = num(v) ?? 0;
  const p = n > 1 ? n / 100 : n;
  return Math.min(1, Math.max(0, p));
}

function yearFromDate(v: any): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v) && v > 1900) return v;
  const m = /(19|20)\d{2}/.exec(str(v));
  return m ? Number(m[0]) : undefined;
}

/** Remove o prefixo numérico que a API às vezes inclui no nome do episódio ("26. Título"). */
function stripLeadingNumber(raw: string): string {
  return raw.replace(/^\s*\d+\s*[\.\-–:)]\s*/, '').trim();
}

function leadingNumber(raw: string): string {
  const m = /^\s*(\d+)\s*[\.\-–:)]\s*/.exec(raw);
  return m ? m[1] : '';
}

function parseList(v: any): any[] {
  if (Array.isArray(v)) return v;
  if (!isObj(v)) return [];
  for (const k of ['data', 'items', 'result', 'results', 'list', 'rows']) {
    if (Array.isArray(v[k])) return v[k];
  }
  return [];
}

export interface LiveProfile {
  id: string;
  name: string;
  email?: string;
  avatar?: string;
  bio?: string;
}

export interface LiveLoginResult {
  /** Access token v3 (também usado como Bearer nas demais rotas). */
  token: string;
  /** Refresh token v3 gerado localmente e aceito pelo servidor. */
  refreshToken: string;
  sessionId: string;
  /** Instante (epoch ms) de expiração do access token. */
  expiresAt: number;
  profile: LiveProfile;
}

export interface LiveAuthMeta {
  refreshToken: string | null;
  sessionId: string | null;
  expiresAt: number | null;
  version: 'v3' | 'legacy' | null;
}

export interface LiveSessionValidation {
  valid: boolean;
  skipped?: boolean;
  reason?: string;
  profile?: LiveProfile;
}

interface RequestOptions {
  method?: string;
  body?: any;
  query?: Record<string, any>;
  auth?: boolean;
  timeoutMs?: number;
  absolute?: boolean;
}

interface RawHttpResult {
  status: number;
  ok: boolean;
  text: string;
  json: any;
  retryAfter?: string | null;
}

function statusIsTrue(v: any): boolean {
  return v === true || v === 1 || v === '1' || v === 'true';
}

type CachedAnime = {
  details: AnimeDetailResponse['details'];
  seasons: Season[];
  serverFavorited: boolean;
  serverLiked: boolean;
};

type FlatEpisodeGroup = { seasonId: string; episodes: Episode[] };

export class LiveProvider {
  token: string | null = null;

  private refreshToken: string | null = null;
  private sessionId: string | null = null;
  private authExpiresAt: number | null = null;
  private authVersion: 'v3' | 'legacy' | null = null;
  private refreshAuthPromise: Promise<string> | null = null;
  /** Chamado quando o access token é renovado (para persistir a sessão no AuthStore). */
  onAuthUpdated?: (auth: {
    token: string;
    refreshToken: string | null;
    sessionId: string | null;
    expiresAt: number | null;
  }) => void;

  private catalogSyncPromise: Promise<void> | null = null;
  private catalogSyncRunAgain = false;
  private catalogSyncError: string | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  private failedAnimeIds = new Map<string, number>();
  private db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  dispose(): void {
    this.disposed = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  // -------------------------------------------------------------------------
  // Sessão / autenticação v3
  // -------------------------------------------------------------------------
  setAuthSession(
    token: string | null,
    meta?: { refreshToken?: string | null; sessionId?: string | null; expiresAt?: number | null; version?: 'v3' | 'legacy' | null },
  ): void {
    this.token = token || null;
    if (!this.token) {
      this.refreshToken = null;
      this.sessionId = null;
      this.authExpiresAt = null;
      this.authVersion = null;
      return;
    }
    this.refreshToken = meta?.refreshToken || null;
    this.sessionId = meta?.sessionId || null;
    this.authExpiresAt =
      typeof meta?.expiresAt === 'number' && Number.isFinite(meta.expiresAt) && meta.expiresAt > 0 ? meta.expiresAt : null;
    this.authVersion = meta?.version ?? (this.refreshToken || this.sessionId ? 'v3' : 'legacy');
  }

  authMeta(): LiveAuthMeta {
    return {
      refreshToken: this.refreshToken,
      sessionId: this.sessionId,
      expiresAt: this.authExpiresAt,
      version: this.authVersion,
    };
  }

  isV3Auth(): boolean {
    return this.authVersion === 'v3' || !!this.refreshToken;
  }

  /** Encerra a sessão local e avisa o servidor (best-effort) quando for uma sessão v3. */
  logout(): void {
    const refreshToken = this.refreshToken;
    const wasV3 = this.isV3Auth();
    this.token = null;
    this.refreshToken = null;
    this.sessionId = null;
    this.authExpiresAt = null;
    this.authVersion = null;
    this.refreshAuthPromise = null;
    if (wasV3 && refreshToken) {
      void this.authRequestV3('logout', { refresh_token: refreshToken }, { timeoutMs: 5000 }).catch(() => {
        /* logout remoto é apenas cortesia; a sessão local já foi limpa */
      });
    }
  }

  private emitAuthUpdated(): void {
    if (!this.token) return;
    try {
      this.onAuthUpdated?.({
        token: this.token,
        refreshToken: this.refreshToken,
        sessionId: this.sessionId,
        expiresAt: this.authExpiresAt,
      });
    } catch (err) {
      console.warn('[live] falha ao notificar sessão renovada:', err);
    }
  }

  // -------------------------------------------------------------------------
  // HTTP
  // -------------------------------------------------------------------------
  private toRawHttpResult(res: Response, text: string): RawHttpResult {
    let json: any = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    let retryAfter: string | null = null;
    try {
      retryAfter = res.headers?.get?.('retry-after') ?? null;
    } catch {
      retryAfter = null;
    }
    return { status: res.status, ok: res.ok, text, json, retryAfter };
  }

  private async sendHttp(path: string, opts: RequestOptions): Promise<RawHttpResult> {
    let url: URL;
    try {
      url = opts.absolute ? new URL(path) : new URL(path, apiBase());
    } catch {
      throw new AppError('Endereço de requisição inválido.', 'BAD_URL');
    }
    if (opts.query) {
      for (const [k, v] of Object.entries(opts.query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }
    const method = (opts.method ?? 'GET').toUpperCase();
    const token = this.token;
    const headers: Record<string, string> = {
      'x-app': APP_VERSION,
      Accept: 'application/json',
    };
    if (opts.auth) {
      if (!token) throw new AppError('Sua sessão expirou. Entre novamente para continuar.', 'AUTH');
      headers.Authorization = `Bearer ${token}`;
      headers['User-Agent'] = 'tomato-android';
      headers['request-time'] = String(Date.now());
    }
    let body: string | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      // O app oficial envia o token (sem "Bearer ") também no corpo das requisições autenticadas.
      const payload =
        opts.auth && method !== 'GET' && isObj(opts.body) && !('token' in opts.body)
          ? { ...opts.body, token }
          : opts.body;
      body = JSON.stringify(payload);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 12000);
    try {
      const res = await fetch(url, { method, headers, body, signal: controller.signal });
      let text = '';
      try {
        text = await res.text();
      } catch {
        text = '';
      }
      return this.toRawHttpResult(res, text);
    } catch (err: any) {
      const reason = err?.name === 'AbortError' ? 'O servidor demorou para responder.' : '';
      throw new AppError(
        `Sem conexão com o servidor do Tomato. ${reason} Verifique sua internet e tente novamente.`.replace(/\s+/g, ' '),
        'NETWORK',
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private interpretResponse<T>(res: RawHttpResult): T {
    if (!res.ok) {
      const msg = isObj(res.json) ? str(res.json.message) : '';
      if (res.status === 401 || res.status === 403 || (isObj(res.json) && res.json.status_code === 403)) {
        throw new AppError('Sua sessão expirou ou não foi autenticada. Entre novamente para continuar.', 'AUTH', res.status);
      }
      if (res.status === 404) throw new AppError(msg || 'Conteúdo não encontrado.', 'NOT_FOUND', res.status);
      if (res.status === 405) throw new AppError(msg || 'Método não permitido.', 'METHOD_NOT_ALLOWED', res.status);
      if (res.status >= 500) {
        throw new AppError('O servidor do Tomato está com problemas no momento. Tente novamente em instantes.', 'SERVER', res.status);
      }
      throw new AppError(msg || `Falha na requisição (${res.status}).`, 'HTTP', res.status);
    }
    if (!res.text) return {} as T;
    if (res.json === null) {
      // Respostas HTML (ex.: páginas de manutenção) não podem ser tratadas como JSON.
      if (/<html|<!doctype/i.test(res.text)) {
        throw new AppError('O servidor retornou uma resposta inesperada. Tente novamente em instantes.', 'BAD_RESPONSE');
      }
      return {} as T;
    }
    return res.json as T;
  }

  /**
   * Endpoints v3 são os oficiais (mesmo contrato do app Android). O fallback legado só é usado
   * em sessões antigas (só token, validadas por /tokenlogin/) quando a API v3 recusa o token
   * (401/403): nesse caso as rotas legadas aceitam o token antigo. Sessões v3 nunca caem no
   * legado, para não mascarar erros como 401/403 (sessão inválida) ou 404 (episódio inexistente).
   */
  private shouldFallbackToLegacy(err: unknown): boolean {
    if (!(err instanceof AppError)) return false;
    if (this.isV3Auth()) return false;
    return err.status === 401 || err.status === 403;
  }

  private shouldRefreshOn401(json: any): boolean {
    if (!isObj(json)) return true;
    const err = isObj(json.error) ? json.error : null;
    if (!err) return true;
    const code = str(err.code).trim().toLowerCase();
    if (!code) return true;
    return code === 'access_token_expired' || code === 'invalid_access_token';
  }

  private async request<T = any>(path: string, opts: RequestOptions = {}): Promise<T> {
    if (opts.auth) {
      if (!this.token) throw new AppError('Sua sessão expirou. Entre novamente para continuar.', 'AUTH');
      if (
        this.isV3Auth() &&
        this.refreshToken &&
        this.authExpiresAt !== null &&
        Date.now() >= this.authExpiresAt - AUTH_REFRESH_SKEW_MS
      ) {
        await this.refreshAccessToken();
      }
    }
    let res = await this.sendHttp(path, opts);
    if (opts.auth && this.isV3Auth() && this.refreshToken && res.status === 401 && this.shouldRefreshOn401(res.json)) {
      await this.refreshAccessToken();
      res = await this.sendHttp(path, opts);
    }
    return this.interpretResponse<T>(res);
  }

  private async authRequestV3(
    operation: AuthV3Operation,
    body?: AnyObj,
    opts: { method?: 'GET' | 'POST'; accessToken?: string | null; timeoutMs?: number } = {},
  ): Promise<RawHttpResult> {
    const method = opts.method ?? (operation === 'session' ? 'GET' : 'POST');
    let url: URL;
    try {
      url = new URL(`/v3/auth/${operation}`, apiBase());
    } catch {
      throw new AppError('Endereço de requisição inválido.', 'BAD_URL');
    }
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': AUTH_V3_USER_AGENT,
      'accept-language': AUTH_V3_ACCEPT_LANGUAGE,
    };
    if (opts.accessToken) headers.Authorization = `Bearer ${opts.accessToken}`;
    let payload: string | undefined;
    if (method !== 'GET' && body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      const finalBody: AnyObj =
        operation === 'logout' ? body : { ...body, device_model: AUTH_DEVICE_MODEL };
      payload = JSON.stringify(finalBody);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15000);
    try {
      const res = await fetch(url, { method, headers, body: payload, signal: controller.signal });
      let text = '';
      try {
        text = await res.text();
      } catch {
        text = '';
      }
      return this.toRawHttpResult(res, text);
    } catch (err: any) {
      const reason = err?.name === 'AbortError' ? 'O servidor demorou para responder.' : '';
      throw new AppError(
        `Sem conexão com o servidor do Tomato. ${reason} Verifique sua internet e tente novamente.`.replace(/\s+/g, ' '),
        'NETWORK',
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async cached<T>(key: string, ttlMs: number, force: boolean, loader: () => Promise<T>): Promise<T> {
    const ck = `${CATALOG_CACHE_PREFIX}${key}`;
    const hit = this.db.cacheGet('live', ck);
    if (!force && hit && Date.now() - hit.updatedAt < ttlMs) {
      try {
        return JSON.parse(hit.payload) as T;
      } catch {
        /* cache corrompido: recarrega */
      }
    }
    try {
      const data = await loader();
      this.db.cacheSet('live', ck, data);
      return data;
    } catch (err) {
      if (hit) {
        try {
          return JSON.parse(hit.payload) as T;
        } catch {
          /* ignore */
        }
      }
      throw err;
    }
  }

  // -------------------------------------------------------------------------
  // Autenticação (API v3 oficial: /v3/auth/<operation>)
  // -------------------------------------------------------------------------
  private profileFromAccount(account: AnyObj, fallbackEmail = '', fallbackName = ''): LiveProfile {
    const email = str(pick(account, ['user_email', 'email'])) || fallbackEmail;
    const name =
      str(pick(account, ['user_name', 'username', 'name'])) ||
      fallbackName ||
      (email ? email.split('@')[0] : '') ||
      'Usuário';
    const avatar = fixUrl(pick(account, ['user_profile_picture', 'user_avatar', 'avatar']));
    const bio = str(pick(account, ['bio', 'user_bio']));
    return {
      id: str(account.uuid) || email || 'live',
      name,
      email: email || undefined,
      avatar: avatar || undefined,
      bio: bio || undefined,
    };
  }

  private async authenticateV3(
    operation: 'login' | 'register',
    fields: AnyObj,
    fallbackEmail: string,
    fallbackName: string,
  ): Promise<LiveLoginResult> {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      // O app oficial gera localmente 32 bytes aleatórios (base64url canônico) e os envia como refresh_token.
      const refreshToken = generateRefreshToken();
      try {
        const res = await this.authRequestV3(operation, { ...fields, refresh_token: refreshToken });
        if (!res.ok || !isObj(res.json) || !statusIsTrue(res.json.status) || isObj(res.json.error)) {
          throw mapAuthV3HttpError(operation, res.status, res.json);
        }
        const parsed = parseAuthV3Session(res.json, refreshToken);
        if (!parsed) {
          throw new AppError(
            operation === 'register'
              ? 'O servidor retornou uma resposta inválida ao criar a conta. Tente novamente.'
              : 'O servidor retornou uma resposta inválida ao entrar. Tente novamente.',
            'BAD_RESPONSE',
          );
        }
        return {
          token: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          sessionId: parsed.sessionId,
          expiresAt: parsed.expiresAt,
          profile: this.profileFromAccount(parsed.account, fallbackEmail, fallbackName),
        };
      } catch (err) {
        lastErr = err;
        const code = err instanceof AppError ? err.code : '';
        // O refresh_token local é gerado por nós; se o servidor recusá-lo, tenta uma vez com outro.
        if (code === 'AUTH_RETRY' && attempt === 0) continue;
        if (err instanceof AppError) console.warn(`[live] ${operation} recusado:`, code || 'erro');
        else console.warn(`[live] ${operation} falhou:`, err instanceof Error ? err.message : err);
        throw err;
      }
    }
    throw lastErr instanceof Error
      ? lastErr
      : new AppError('Não foi possível concluir a autenticação. Tente novamente.', 'LOGIN');
  }

  async login(email: string, password: string, verification: string): Promise<LiveLoginResult> {
    return this.authenticateV3(
      'login',
      { email, password, verification, fingerprint: FINGERPRINT },
      email,
      '',
    );
  }

  async register(username: string, email: string, password: string, verification: string): Promise<LiveLoginResult> {
    return this.authenticateV3(
      'register',
      { username, email, password, verification, fingerprint: FINGERPRINT },
      email,
      username,
    );
  }

  /** Validação de sessões antigas (token legado via /tokenlogin/). */
  async tokenLogin(token: string): Promise<{ valid: boolean; profile?: LiveProfile }> {
    const res = await this.request<AnyObj>('/tokenlogin/', {
      method: 'POST',
      body: { token, fingerprint: FINGERPRINT },
    });
    const code = num(res.status_code);
    if (code === 4) {
      const src = isObj(res.user) ? res.user : res;
      return {
        valid: true,
        profile: {
          id: str(pick(src, ['uuid', 'user_id', 'id'])) || '',
          name: str(pick(src, ['user_name', 'username', 'name'])) || 'Usuário',
          email: str(pick(src, ['email', 'user_email'])) || undefined,
          avatar: fixUrl(pick(src, ['user_profile_picture', 'user_avatar', 'avatar'])) || undefined,
          bio: str(pick(src, ['bio', 'user_bio'])) || undefined,
        },
      };
    }
    return { valid: false };
  }

  private async fetchAuthV3Session(accessToken: string): Promise<AnyObj> {
    const res = await this.authRequestV3('session', undefined, { method: 'GET', accessToken });
    const json = res.json;
    const hasError = isObj(json) && (json.status === false || json.status === 'false' || isObj(json.error));
    if (!res.ok || hasError) throw mapAuthV3HttpError('session', res.status, json);
    const account = parseAuthV3SessionAccount(json);
    if (!account) throw new AppError('O servidor retornou uma sessão inválida.', 'SERVER');
    return account;
  }

  private refreshAccessToken(): Promise<string> {
    if (this.refreshAuthPromise) return this.refreshAuthPromise;
    const promise = this.performRefreshAccessToken().finally(() => {
      if (this.refreshAuthPromise === promise) this.refreshAuthPromise = null;
    });
    this.refreshAuthPromise = promise;
    return promise;
  }

  private async performRefreshAccessToken(): Promise<string> {
    const refreshToken = this.refreshToken;
    if (!refreshToken) {
      throw new AppError('Sua sessão expirou. Entre novamente para continuar.', 'AUTH');
    }
    const body: AnyObj = { refresh_token: refreshToken };
    if (this.token) body.access_token = this.token;
    const res = await this.authRequestV3('refresh', body);
    if (!res.ok || !isObj(res.json) || !statusIsTrue(res.json.status) || isObj(res.json.error)) {
      throw mapAuthV3HttpError('refresh', res.status, res.json);
    }
    const parsed = parseAuthV3Refresh(res.json);
    if (!parsed) {
      throw new AppError('O servidor retornou uma resposta inválida ao renovar a sessão.', 'SERVER');
    }
    // A sessão pode ter sido encerrada/trocada enquanto a renovação estava em andamento.
    if (this.refreshToken !== refreshToken) {
      throw new AppError('Sua sessão mudou. Entre novamente para continuar.', 'AUTH');
    }
    this.token = parsed.accessToken;
    this.authExpiresAt = parsed.expiresAt;
    this.authVersion = 'v3';
    this.emitAuthUpdated();
    return parsed.accessToken;
  }

  /**
   * Valida a sessão atual: v3 usa GET /v3/auth/session (com renovação via /v3/auth/refresh);
   * sessões antigas continuam usando /tokenlogin/. Falhas de rede/servidor não desconectam.
   */
  async validateSession(): Promise<LiveSessionValidation> {
    if (!this.token) return { valid: false, reason: 'Sessão não encontrada. Entre novamente.' };

    if (!this.isV3Auth()) {
      try {
        const r = await this.tokenLogin(this.token);
        if (!r.valid) return { valid: false, reason: 'Sua sessão expirou. Entre novamente para continuar.' };
        return { valid: true, profile: r.profile };
      } catch {
        // Falha de rede/servidor não deve desconectar o usuário.
        return { valid: true, skipped: true };
      }
    }

    let account: AnyObj | null = null;
    let needsRefresh = false;
    if (this.authExpiresAt !== null && Date.now() >= this.authExpiresAt - AUTH_REFRESH_SKEW_MS) {
      needsRefresh = true;
    } else {
      try {
        account = await this.fetchAuthV3Session(this.token);
      } catch (err) {
        const appErr = err instanceof AppError ? err : null;
        if (appErr?.code === 'ACCESS_TOKEN_INVALID') {
          needsRefresh = true;
        } else if (appErr?.code === 'AUTH') {
          return { valid: false, reason: appErr.message };
        } else {
          return { valid: true, skipped: true };
        }
      }
    }

    if (!account && needsRefresh) {
      if (!this.refreshToken) {
        return { valid: false, reason: 'Sua sessão expirou. Entre novamente para continuar.' };
      }
      try {
        await this.refreshAccessToken();
      } catch (err) {
        const appErr = err instanceof AppError ? err : null;
        if (appErr?.code === 'AUTH') return { valid: false, reason: appErr.message };
        return { valid: true, skipped: true };
      }
      try {
        account = await this.fetchAuthV3Session(this.token as string);
      } catch (err) {
        const appErr = err instanceof AppError ? err : null;
        if (appErr?.code === 'AUTH') return { valid: false, reason: appErr.message };
        // A renovação já deu certo; uma falha pontual ao buscar o perfil não desloga.
        return { valid: true, skipped: true };
      }
    }

    if (!account) return { valid: true, skipped: true };
    return { valid: true, profile: this.profileFromAccount(account) };
  }

  // -------------------------------------------------------------------------
  // Índice local do catálogo + sincronização em segundo plano
  // -------------------------------------------------------------------------
  private parseSearchItem(raw: any): CatalogSearchItemInput | null {
    if (!isObj(raw)) return null;
    const id = str(pick(raw, ['id', 'anime_id', 'manga_id', 'content_id']));
    const name = str(pick(raw, ['name', 'anime_name', 'title', 'manga_name']));
    if (!id || !name) return null;
    const rawType = str(raw.type).toLowerCase();
    const kind: CatalogKind = rawType === 'manga' ? 'manga' : 'anime';
    if (rawType && rawType !== 'manga' && rawType !== 'anime') return null;
    return {
      kind,
      id,
      name,
      episodes: kind === 'anime' ? (num(raw.episodes) ?? null) : null,
      date: str(pick(raw, ['date', 'year'])) || null,
      image: fixUrl(pick(raw, ['image', 'thumbnail', 'cover'])),
      genres: parseGenres(pick(raw, ['tags', 'genres', 'genre'])),
      priority: num(raw.priority) ?? 0,
    };
  }

  private animeRowToCard(row: CatalogRow): AnimeCard {
    return {
      id: row.id,
      title: row.name,
      cover: row.cover || row.image,
      banner: row.banner || undefined,
      synopsis: row.description || undefined,
      genres: row.genres.length ? row.genres : undefined,
      year: yearFromDate(row.date),
      rating: row.rating ?? undefined,
      episodeCount: row.episodes ?? undefined,
      dubbed: row.dubbed,
    };
  }

  private mangaRowToCard(row: CatalogRow): MangaCard {
    return {
      id: row.id,
      title: row.name,
      cover: row.cover || row.image,
      author: row.author || undefined,
      source: row.source ?? undefined,
      sourceName: mangaSourceName(row.source ?? undefined) || undefined,
      url: row.url || undefined,
      sourceUrl: row.sourceUrl || undefined,
      year: yearFromDate(row.date),
      genres: row.genres.length ? row.genres : undefined,
      banner: row.banner || undefined,
    };
  }

  getCatalogStatus(): CatalogSyncStatus {
    const counts = this.db.countCatalog();
    const last = num(this.db.getRawSetting('catalog_synced_at'));
    return {
      running: !!this.catalogSyncPromise,
      synced: !!last && last > 0,
      animeCount: counts.anime,
      mangaCount: counts.manga,
      updatedAt: last && last > 0 ? last : undefined,
      error: this.catalogSyncError ?? undefined,
    };
  }

  private maybeStartSync(force = false): void {
    if (this.disposed || !this.token) return;
    const last = num(this.db.getRawSetting('catalog_synced_at')) ?? 0;
    const counts = this.db.countCatalog();
    const stale = !last || Date.now() - last >= SYNC_TTL_MS;
    if (force || stale || (counts.anime === 0 && !this.catalogSyncPromise)) {
      void this.ensureCatalogSync({ force });
    }
  }

  ensureCatalogSync(opts: { force?: boolean } = {}): Promise<void> {
    if (this.disposed || !this.token) return Promise.resolve();
    if (this.catalogSyncPromise) {
      if (opts.force) this.catalogSyncRunAgain = true;
      return this.catalogSyncPromise;
    }
    // Após uma falha, respeita a espera do agendador de novas tentativas (30s) antes de recomeçar.
    if (!opts.force && this.retryTimer) return Promise.resolve();
    const last = num(this.db.getRawSetting('catalog_synced_at')) ?? 0;
    const counts = this.db.countCatalog();
    if (!opts.force && last > 0 && Date.now() - last < SYNC_TTL_MS && counts.anime > 0) return Promise.resolve();
    const promise: Promise<void> = this.runCatalogSync(opts.force === true)
      .catch((err) => {
        console.warn('[live] sincronização do catálogo falhou:', err?.message ?? err);
      })
      .finally(() => {
        if (this.catalogSyncPromise === promise) this.catalogSyncPromise = null;
        if (this.catalogSyncRunAgain && !this.disposed) {
          this.catalogSyncRunAgain = false;
          void this.ensureCatalogSync({ force: true });
        }
      });
    this.catalogSyncPromise = promise;
    return promise;
  }

  private scheduleCatalogRetry(): void {
    if (this.disposed || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.disposed && this.token) void this.ensureCatalogSync();
    }, 30000);
    if (typeof this.retryTimer.unref === 'function') this.retryTimer.unref();
  }

  private async runCatalogSync(force: boolean): Promise<void> {
    this.catalogSyncError = null;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (force) {
      this.db.resetCatalogSync();
      this.db.setRawSetting('catalog_synced_at', '');
    }
    let tags: string[] = [];
    try {
      const cats = await this.getCategories();
      tags = cats.map((c) => c.name.trim()).filter(Boolean);
    } catch (err: any) {
      console.warn('[live] não foi possível carregar as categorias para sincronizar:', err?.message ?? err);
    }
    if (!tags.length) tags = [...DEFAULT_TAGS];
    this.db.ensureCatalogTags(tags);
    const queue = this.db
      .getCatalogSync()
      .filter((t) => !t.done && tags.includes(t.tag))
      .map((t) => t.tag);
    let aborted = false;

    const worker = async (): Promise<void> => {
      while (!aborted && !this.disposed) {
        const tag = queue.shift();
        if (!tag) return;
        const row = this.db.getCatalogSync().find((t) => t.tag === tag);
        let page = row?.nextPage ?? 0;
        let done = !!row?.done;
        while (!done && !aborted && !this.disposed) {
          if (!this.token) {
            aborted = true;
            return;
          }
          try {
            const res = await this.request<any>('/v2/content/search', {
              method: 'POST',
              auth: true,
              timeoutMs: 20000,
              body: { search: '', content_type: 'all', page, tags: [tag] },
            });
            if (isObj(res) && res.status === false) {
              throw new AppError(str(res.message) || 'A API recusou a consulta do catálogo.', 'CATALOG_SYNC');
            }
            const arr: any[] = Array.isArray(res?.result) ? res.result : [];
            const items = arr.map((raw) => this.parseSearchItem(raw)).filter((x): x is CatalogSearchItemInput => !!x);
            this.db.upsertCatalogSearchItems(items);
            page += 1;
            done = arr.length < SEARCH_PAGE_LEN;
            this.db.setCatalogSyncTag(tag, page, done);
          } catch (err: any) {
            const code = err instanceof AppError ? err.code : err?.code;
            const msg = err instanceof Error ? err.message : 'Falha ao sincronizar o catálogo.';
            this.catalogSyncError = msg;
            console.warn(`[live] sync "${tag}" página ${page} falhou:`, msg);
            if (code === 'AUTH') {
              aborted = true;
              return;
            }
            break; // mantém a página atual para tentar novamente depois
          }
        }
      }
    };

    const workerCount = Math.min(3, Math.max(1, queue.length));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    if (this.disposed) return;
    const pending = this.db.getCatalogSync().filter((t) => tags.includes(t.tag) && !t.done);
    if (!pending.length && !aborted) {
      this.db.setRawSetting('catalog_synced_at', String(Date.now()));
      this.catalogSyncError = null;
    } else {
      this.scheduleCatalogRetry();
    }
  }

  /** Garante que os animes informados existam no índice local (busca detalhes só dos que faltam). */
  private async ensureAnimeIndexed(ids: string[]): Promise<void> {
    const unique = [...new Set(ids.map((x) => String(x ?? '')).filter(Boolean))];
    if (!unique.length) return;
    const known = this.db.getCatalogRows('anime', unique);
    const now = Date.now();
    const missing = unique.filter((id) => {
      if (known.has(id)) return false;
      const failedAt = this.failedAnimeIds.get(id);
      return !failedAt || now - failedAt > 3 * 60 * 1000;
    });
    if (!missing.length) return;
    const queue = missing.slice();
    const workerCount = Math.min(6, queue.length);
    const run = async (): Promise<void> => {
      while (queue.length && !this.disposed) {
        const id = queue.shift()!;
        try {
          await this.fetchAnimeDetail(id);
          this.failedAnimeIds.delete(id);
        } catch (err: any) {
          this.failedAnimeIds.set(id, Date.now());
          console.warn(`[live] não foi possível indexar o anime ${id}:`, err?.message ?? err);
        }
      }
    };
    await Promise.all(Array.from({ length: workerCount }, () => run()));
  }

  // -------------------------------------------------------------------------
  // Normalização de cartões (itens de favoritos / formatos genéricos)
  // -------------------------------------------------------------------------
  private normalizeCard(rawIn: any): AnimeCard | null {
    if (!isObj(rawIn)) return null;
    let raw: AnyObj = rawIn;
    if (isObj(rawIn.anime)) raw = { ...rawIn.anime, ...rawIn };
    else if (isObj(rawIn.content)) raw = { ...rawIn.content, ...rawIn };
    const id = str(pick(raw, ['anime_id', 'id', 'content_id', 'contentID', 'contentId', 'manga_id']));
    const title = str(pick(raw, ['anime_name', 'title', 'name', 'nome', 'manga_name']));
    if (!id || !title) return null;
    const cover = fixUrl(pick(raw, ['thumbnail', 'cover', 'anime_cover_url', 'cape', 'image', 'poster', 'thumbnail_url', 'cover_url', 'img']));
    const dateRaw = pick(raw, ['anime_date', 'date', 'release_date', 'date_added', 'created_at']);
    const genres = parseGenres(pick(raw, ['anime_genre', 'genres', 'genre', 'tags', 'categories']));
    const year = num(pick(raw, ['year', 'anime_year', 'release_year', 'ano'])) ?? yearFromDate(dateRaw);
    return {
      id,
      title,
      cover,
      banner: fixUrl(pick(raw, ['banner', 'banner_url', 'anime_banner_url'])) || undefined,
      synopsis: str(pick(raw, ['anime_description', 'description', 'synopsis', 'details', 'sinopse'])) || undefined,
      genres: genres.length ? genres : undefined,
      year,
      rating: num(pick(raw, ['rating', 'anime_rating', 'score', 'rate', 'nota'])),
      episodeCount: num(pick(raw, ['episodes', 'episode_count', 'episodes_count', 'total_episodes'])),
      dubbed: bool(pick(raw, ['dubbed', 'is_dubbed', 'dublado'])),
      badge: str(pick(raw, ['badge', 'tag', 'status'])) || undefined,
    };
  }

  // -------------------------------------------------------------------------
  // Home
  // -------------------------------------------------------------------------
  private localContinue(): ContinueItem[] {
    const inProgress = this.db
      .getHistory('live')
      .filter((h) => h.percentage > 0.004 && h.percentage < 0.95);
    return pickOneContinuePerAnime(inProgress, 10).map((h) => this.historyToContinue(h));
  }

  private historyToContinue(h: HistoryEntry): ContinueItem {
    return {
      animeId: h.animeId,
      episodeId: h.episodeId,
      seasonId: h.seasonId,
      animeTitle: h.animeTitle,
      animeCover: h.animeCover,
      episodeNumber: h.episodeNumber,
      episodeTitle: h.episodeTitle,
      seasonName: h.seasonName,
      thumbnail: h.thumbnail,
      progress: h.percentage,
      position: h.position,
      duration: h.duration,
      remainingMinutes: Math.max(1, Math.round(((h.duration - h.position) || 60) / 60)),
      updatedAt: h.updatedAt,
      completed: h.completed,
    };
  }

  private parseContinueItem(raw: any): ContinueItem | null {
    if (!isObj(raw)) return null;
    const episodeId = str(pick(raw, ['episode_id', 'ep_id', 'old_ep_id', 'episodeId']));
    const animeId = str(pick(raw, ['ep_anime_id', 'anime_id', 'animeId']));
    if (!episodeId || !animeId) return null;
    return {
      animeId,
      episodeId,
      seasonId: str(pick(raw, ['ep_season_id', 'season_id'])) || undefined,
      episodeNumber: str(pick(raw, ['ep_number', 'episode_number', 'number'])),
      episodeTitle: str(pick(raw, ['ep_name', 'episode_name', 'title'])) || 'Episódio',
      animeTitle: str(pick(raw, ['anime_name', 'anime_title', 'name'])),
      animeCover: fixUrl(pick(raw, ['anime_cover', 'anime_cover_url', 'cover'])),
      thumbnail: fixUrl(pick(raw, ['ep_thumbnail', 'thumbnail'])) || undefined,
      progress: normalizeProgress(pick(raw, ['watch_progress', 'percentage', 'watch_progress_percentage'])),
    };
  }

  async getHome(force = false): Promise<HomeFeed> {
    this.maybeStartSync(false);
    const feed = await this.cached<HomeFeed>('home', FEED_TTL_MS, force, () => this.loadHome());
    const local = this.localContinue();
    return {
      ...feed,
      continueWatching: local.length ? local : feed.continueWatching,
      recentHistory: feed.recentHistory ?? [],
    };
  }

  private async loadHome(): Promise<HomeFeed> {
    const res = await this.request<any>('/v2/animes/feed', { auth: true });
    const sections: any[] = Array.isArray(res?.data) ? res.data : Array.isArray(res?.sections) ? res.sections : [];
    const spotlight: SpotlightItem[] = [];
    const rawRows: { title: string; items: { animeId: string; thumb: string }[]; isBanner: boolean }[] = [];
    const newEpisodes: NewEpisodeItem[] = [];
    const serverContinue: ContinueItem[] = [];
    const recentHistory: ContinueItem[] = [];
    const popularIds: string[] = [];
    const recentIds: string[] = [];
    let alert: HomeFeed['alert'];
    let serverContinueRaw: AnyObj | null = null;

    for (const section of sections) {
      if (!isObj(section)) continue;
      const stype = num(section.type);
      const title = str(pick(section, ['title', 'section_title'])).trim();

      // Alerta administrativo (tipo 1), caso a API passe a enviar
      if (stype === 1) {
        const src = isObj(section.data) ? section.data : section;
        const aTitle = str(pick(src, ['title', 'hyper_title'])) || title;
        if (aTitle) {
          alert = {
            title: aTitle,
            text: str(pick(src, ['text', 'description', 'message'])) || undefined,
            url: str(pick(src, ['url', 'link'])) || undefined,
          };
        }
        continue;
      }

      // Spotlight / destaque (tipo 6) — objeto único com o episódio em destaque
      if (stype === 6) {
        const animeId = str(pick(section, ['anime_id', 'animeId', 'id']));
        const banner = fixUrl(pick(section, ['banner', 'banner_url', 'thumbnail']));
        const sTitle = str(pick(section, ['title', 'anime_name', 'name'])) || title;
        if (animeId && sTitle && banner) {
          spotlight.push({
            animeId,
            episodeId: str(pick(section, ['episode_id', 'episodeId', 'ep_id'])) || undefined,
            title: sTitle,
            synopsis: str(pick(section, ['text', 'description', 'anime_description'])) || undefined,
            banner,
            genres: parseGenres(pick(section, ['tags', 'genres', 'anime_genre'])),
            year: yearFromDate(pick(section, ['year', 'anime_date'])),
            badge: str(pick(section, ['hyper_title', 'badge'])) || undefined,
          });
        }
        continue;
      }

      // Continuar assistindo (tipo 2) — objeto único com o último episódio em andamento
      if (stype === 2) {
        if (num(pick(section, ['episode_id', 'ep_id'])) && num(pick(section, ['ep_anime_id', 'anime_id']))) {
          serverContinueRaw = section;
        }
        continue;
      }

      // Histórico do servidor (tipo 8) — lista de episódios recentes
      if (stype === 8) {
        const arr: any[] = Array.isArray(section.data) ? section.data : [];
        for (const it of arr) {
          const c = this.parseContinueItem(it);
          if (c) recentHistory.push(c);
        }
        continue;
      }

      // Novos episódios (tipo 7)
      if (stype === 7) {
        const arr: any[] = Array.isArray(section.data) ? section.data : [];
        for (const it of arr) {
          if (!isObj(it)) continue;
          const episodeId = str(pick(it, ['ep_id', 'episode_id', 'id']));
          const animeId = str(pick(it, ['ep_anime_id', 'anime_id']));
          if (!episodeId || !animeId) continue;
          const rawName = str(pick(it, ['ep_name', 'episode_name', 'title'])) || 'Episódio';
          newEpisodes.push({
            animeId,
            episodeId,
            animeTitle: str(pick(it, ['anime_name', 'anime_title', 'name'])) || 'Anime',
            episodeTitle: stripLeadingNumber(rawName) || rawName,
            episodeNumber: leadingNumber(rawName) || str(pick(it, ['ep_number', 'episode_number'])) || '',
            thumbnail: fixUrl(pick(it, ['thumbnail', 'ep_thumbnail'])) || undefined,
            dubbed: bool(pick(it, ['dubbed', 'is_dubbed'])),
          });
        }
        continue;
      }

      // Linhas de cartões (tipo 3 = capas em destaque/banner; tipo 5 = linhas temáticas)
      if (stype === 3 || stype === 5) {
        const arr: any[] = Array.isArray(section.data) ? section.data : [];
        const items = arr
          .map((it) => ({
            animeId: str(pick(it, ['anime_id', 'animeId', 'id'])),
            thumb: fixUrl(pick(it, ['thumbnail', 'banner', 'image'])),
          }))
          .filter((x) => !!x.animeId);
        if (items.length && title) rawRows.push({ title, items, isBanner: stype === 3 });
        if (stype === 3) popularIds.push(...items.map((i) => i.animeId));
        else if (/^em alta\b/i.test(title) || /mais curtidos/i.test(title) || /recomendados/i.test(title)) {
          popularIds.push(...items.map((i) => i.animeId));
        }
        if (stype === 5 && (/^rec[eé]m adicionados/i.test(title) || /^semanais/i.test(title))) {
          recentIds.push(...items.map((i) => i.animeId));
        }
      }
    }

    // Continuar assistindo vindo do servidor (quando houver)
    if (serverContinueRaw) {
      const epId = str(pick(serverContinueRaw, ['episode_id', 'ep_id']));
      const animeId = str(pick(serverContinueRaw, ['ep_anime_id', 'anime_id']));
      const totalMin = num(pick(serverContinueRaw, ['ep_lenght_minutes', 'ep_length_minutes'])) ?? 0;
      const progress = normalizeProgress(pick(serverContinueRaw, ['watch_progress', 'percentage']));
      if (epId && animeId) {
        serverContinue.push({
          animeId,
          episodeId: epId,
          seasonId: str(pick(serverContinueRaw, ['ep_season_id', 'season_id'])) || undefined,
          animeTitle: '',
          animeCover: '',
          episodeNumber: str(pick(serverContinueRaw, ['ep_number', 'episode_number'])),
          episodeTitle: stripLeadingNumber(str(pick(serverContinueRaw, ['ep_name', 'episode_name']))) || 'Episódio',
          thumbnail: fixUrl(pick(serverContinueRaw, ['ep_thumbnail', 'thumbnail'])) || undefined,
          progress,
          position: num(pick(serverContinueRaw, ['playback_offset'])) ?? 0,
          duration: totalMin > 0 ? totalMin * 60 : 0,
          remainingMinutes: totalMin > 0 ? Math.max(1, Math.round(totalMin * (1 - progress))) : undefined,
        });
      }
    }

    // Resolve os títulos dos itens das linhas (a API do feed só envia id + miniatura)
    const rowIds = rawRows.flatMap((r) => r.items.map((i) => i.animeId));
    const allIds = [...new Set([...rowIds, ...spotlight.map((s) => s.animeId), ...serverContinue.map((c) => c.animeId)])];
    await this.ensureAnimeIndexed(allIds);
    const indexed = this.db.getCatalogRows('anime', allIds);

    const rows: FeedRow[] = [];
    for (const rr of rawRows) {
      const cards: AnimeCard[] = [];
      const seen = new Set<string>();
      for (const it of rr.items) {
        if (!it.animeId || seen.has(it.animeId)) continue;
        const row = indexed.get(it.animeId);
        let card: AnimeCard | null = row ? this.animeRowToCard(row) : null;
        if (!card && it.thumb) card = { id: it.animeId, title: '', cover: it.thumb };
        if (!card) continue;
        if (!card.cover) card.cover = it.thumb;
        if (rr.isBanner && !card.banner && it.thumb) card.banner = it.thumb;
        if (!card.title) continue; // sem título resolvido: melhor não exibir um cartão quebrado
        seen.add(it.animeId);
        cards.push(card);
      }
      if (cards.length && !rows.some((r) => r.title === rr.title)) {
        rows.push({ id: `row-${rows.length + 1}`, title: rr.title, items: cards });
      }
    }

    // Enriquece o spotlight com dados do índice quando disponíveis
    for (const sp of spotlight) {
      const row = indexed.get(sp.animeId);
      if (!row) continue;
      if (!sp.cover) sp.cover = row.cover || row.image || undefined;
      if (!sp.synopsis && row.description) sp.synopsis = row.description;
      if ((!sp.genres || !sp.genres.length) && row.genres.length) sp.genres = row.genres;
      if (sp.year === undefined) sp.year = yearFromDate(row.date);
    }
    if (!spotlight.length && rows.length) {
      for (const c of rows[0].items.slice(0, 3)) {
        spotlight.push({
          animeId: c.id,
          title: c.title,
          synopsis: c.synopsis,
          banner: c.banner || c.cover,
          cover: c.cover,
          genres: c.genres,
          rating: c.rating,
          year: c.year,
          badge: c.badge,
        });
      }
    }
    if (!rows.length && spotlight.length) {
      const items = spotlight
        .map((s) => indexed.get(s.animeId))
        .filter((r): r is CatalogRow => !!r)
        .map((r) => this.animeRowToCard(r));
      if (items.length) rows.push({ id: 'row-destaques', title: 'Destaques', items });
    }

    for (const c of serverContinue) {
      const row = indexed.get(c.animeId);
      if (!row) continue;
      c.animeTitle = c.animeTitle || row.name;
      c.animeCover = c.animeCover || row.cover || row.image;
    }

    const dedupNew: NewEpisodeItem[] = [];
    const seenNew = new Set<string>();
    for (const n of newEpisodes) {
      if (seenNew.has(n.episodeId)) continue;
      seenNew.add(n.episodeId);
      dedupNew.push(n);
      recentIds.push(n.animeId);
    }

    try {
      this.db.setCatalogRanks('anime', popularIds, recentIds);
    } catch (err: any) {
      console.warn('[live] não foi possível atualizar a ordem do catálogo:', err?.message ?? err);
    }

    return {
      spotlight,
      continueWatching: serverContinue,
      rows: rows.slice(0, 16),
      newEpisodes: dedupNew.slice(0, 15),
      recentHistory: recentHistory.slice(0, 20),
      alert,
    };
  }

  // -------------------------------------------------------------------------
  // Categorias, catálogo e busca (índice local alimentado pela API oficial)
  // -------------------------------------------------------------------------
  private async loadCategories(): Promise<Category[]> {
    const res = await this.request<any>('/v2/content/categories');
    const rawCats = Array.isArray(res?.categories)
      ? res.categories
      : Array.isArray(res?.data?.categories)
        ? res.data.categories
        : parseList(res?.data ?? res);
    const out: Category[] = [];
    for (const c of rawCats) {
      if (!isObj(c)) continue;
      const name = str(pick(c, ['name', 'title', 'category_name']));
      if (!name) continue;
      const slug =
        str(c.slug) ||
        name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');
      out.push({ name, slug, cape: fixUrl(c.cape ?? c.cover ?? c.image), color: str(c.color) || '#444' });
    }
    return out;
  }

  async getCategories(): Promise<Category[]> {
    return this.cached('categories', 24 * 60 * 60 * 1000, false, () => this.loadCategories());
  }

  async getCatalog(params: CatalogParams): Promise<CatalogResponse> {
    const page = Math.max(1, params.page ?? 1);
    const sort = params.sort ?? 'catalog';
    this.maybeStartSync(!!params.refresh);
    const tag = (params.category ?? '').trim() || undefined;
    const { rows, total } = this.db.queryCatalog('anime', {
      tag,
      sort,
      limit: CATALOG_PAGE_SIZE,
      offset: (page - 1) * CATALOG_PAGE_SIZE,
    });
    const titles: Record<string, string> = {
      popular: 'Populares',
      recent: 'Recentes',
      year: 'Por ano',
      az: 'A–Z',
      rating: 'Melhor nota',
    };
    return {
      items: rows.map((r) => this.animeRowToCard(r)),
      page,
      hasMore: page * CATALOG_PAGE_SIZE < total,
      total,
      title: tag || titles[sort] || 'Catálogo',
      sync: this.getCatalogStatus(),
    };
  }

  async search(params: SearchParams): Promise<SearchResponse> {
    const page = Math.max(1, params.page ?? 1);
    const query = (params.query ?? '').trim();
    this.maybeStartSync(false);
    const tag = (params.tags ?? []).map((t) => String(t).trim()).find(Boolean);
    const { rows, total } = this.db.queryCatalog('anime', {
      query,
      tag,
      sort: params.sort ?? 'catalog',
      limit: CATALOG_PAGE_SIZE,
      offset: (page - 1) * CATALOG_PAGE_SIZE,
    });
    if (page === 1 && query.length >= 2) this.db.addSearch('live', query);
    return {
      items: rows.map((r) => this.animeRowToCard(r)),
      page,
      hasMore: page * CATALOG_PAGE_SIZE < total,
      total,
      sync: this.getCatalogStatus(),
    };
  }

  // -------------------------------------------------------------------------
  // Mangás (catálogo e capítulos pela API oficial + leitura no Banana Ani)
  // -------------------------------------------------------------------------

  private normalizeMangaCard(rawIn: any): MangaCard | null {
    if (!isObj(rawIn)) return null;
    let raw: AnyObj = rawIn;
    if (isObj(rawIn.manga)) raw = { ...rawIn.manga, ...rawIn };
    const id = str(pick(raw, ['id', 'manga_id', 'content_id', 'contentID', 'contentId']));
    const title = str(pick(raw, ['name', 'manga_name', 'title', 'nome']));
    if (!id || !title) return null;
    const source = num(pick(raw, ['source', 'source_id']));
    const genres = parseGenres(pick(raw, ['tags', 'genres', 'genre']));
    return {
      id,
      title,
      cover: fixUrl(pick(raw, ['thumbnail', 'cover', 'cover_url', 'manga_cover', 'manga_cover_url', 'image', 'cape'])),
      author: str(pick(raw, ['author', 'manga_author', 'artist', 'autor'])) || undefined,
      source: source ?? undefined,
      sourceName: mangaSourceName(source) || undefined,
      url: str(raw.url) || undefined,
      sourceUrl: str(pick(raw, ['source_url', 'sourceUrl'])) || undefined,
      year: yearFromDate(pick(raw, ['date', 'year'])),
      genres: genres.length ? genres : undefined,
    };
  }

  async getMangaFeed(opts: { refresh?: boolean } = {}): Promise<MangaFeed> {
    this.maybeStartSync(opts.refresh === true);
    const feed = await this.cached<{ rows: MangaFeedRow[]; spotlight: MangaCard[] }>(
      'manga:feed',
      FEED_TTL_MS,
      opts.refresh === true,
      async () => {
        const res = await this.request<any>('/v2/manga/feed', { auth: true });
        const sections: any[] = Array.isArray(res?.data) ? res.data : Array.isArray(res?.rows) ? res.rows : [];
        const rows: MangaFeedRow[] = [];
        for (const section of sections) {
          if (!isObj(section)) continue;
          const title = str(pick(section, ['title', 'name'])).trim() || `Mangás ${rows.length + 1}`;
          const arr: any[] = Array.isArray(section.data) ? section.data : Array.isArray(section.items) ? section.items : [];
          const items: MangaCard[] = [];
          const seen = new Set<string>();
          for (const raw of arr) {
            const c = this.normalizeMangaCard(raw);
            if (c && !seen.has(c.id)) {
              seen.add(c.id);
              items.push(c);
            }
          }
          if (items.length) rows.push({ id: `manga-row-${rows.length + 1}`, title, items: items.slice(0, 24) });
        }
        // Alimenta o índice local com o que veio no feed (títulos já pesquisáveis)
        const seed: CatalogSearchItemInput[] = [];
        const seenSeed = new Set<string>();
        for (const row of rows) {
          for (const m of row.items) {
            if (seenSeed.has(m.id)) continue;
            seenSeed.add(m.id);
            seed.push({
              kind: 'manga',
              id: m.id,
              name: m.title,
              image: m.cover,
              date: m.year ? String(m.year) : null,
              genres: m.genres ?? [],
            });
          }
        }
        try {
          this.db.upsertCatalogSearchItems(seed);
        } catch (err: any) {
          console.warn('[live] não foi possível indexar os mangás do feed:', err?.message ?? err);
        }
        return { rows, spotlight: rows[0]?.items.slice(0, 5) ?? [] };
      },
    );
    return { ...feed, sync: this.getCatalogStatus() };
  }

  async searchManga(params: MangaSearchParams): Promise<MangaSearchResponse> {
    const page = Math.max(1, params.page ?? 1);
    const query = (params.query ?? '').trim();
    this.maybeStartSync(params.refresh === true);
    const tag = (params.tags ?? []).map((t) => String(t).trim()).find(Boolean);
    const { rows, total } = this.db.queryCatalog('manga', {
      query,
      tag,
      sort: params.sort ?? 'catalog',
      limit: CATALOG_PAGE_SIZE,
      offset: (page - 1) * CATALOG_PAGE_SIZE,
    });
    if (page === 1 && query.length >= 2) this.db.addSearch('live', query);
    return {
      items: rows.map((r) => this.mangaRowToCard(r)),
      page,
      hasMore: page * CATALOG_PAGE_SIZE < total,
      total,
      sync: this.getCatalogStatus(),
    };
  }

  async getManga(id: string): Promise<MangaDetail> {
    // A lista de capítulos vem do endpoint autenticado usado pelo app oficial. Uma falha
    // nessa chamada não esconde os detalhes da obra: a página mostra um aviso com retry.
    const chaptersPromise = this.getMangaChapters(id)
      .then((chapters) => ({ chapters }))
      .catch((error: any) => ({ error }));
    const res = await this.request<any>('/manga/query/', {
      method: 'POST',
      auth: true,
      body: { id: Number.isFinite(Number(id)) ? Number(id) : id },
    });
    const details: AnyObj | null = isObj(res?.details)
      ? res.details
      : isObj(res?.data?.details)
        ? res.data.details
        : isObj(res?.data) && !Array.isArray(res.data)
          ? res.data
          : null;
    if (!details) throw new AppError(str(res?.message) || 'Não foi possível carregar os detalhes deste mangá.', 'NOT_FOUND');
    const sourceNum = num(pick(details, ['source', 'source_id']));
    const title = str(pick(details, ['name', 'title', 'manga_name'])) || `Mangá #${id}`;
    const cover = fixUrl(pick(details, ['cover', 'cover_url', 'manga_cover', 'thumbnail']));
    const genres = parseGenres(pick(details, ['genre', 'genres', 'tags']));
    const year = yearFromDate(pick(details, ['date', 'year']));
    const description = str(pick(details, ['description', 'synopsis', 'summary'])) || undefined;
    const author = str(pick(details, ['author', 'artist', 'manga_author'])) || undefined;
    const sourceUrl = str(pick(details, ['source_url', 'sourceUrl'])) || undefined;
    const url = str(details.url) || undefined;
    const resolvedId = str(details.id) || String(id);
    const chaptersResult = await chaptersPromise;
    let chapters: MangaChapter[] = [];
    let chaptersError: string | undefined;
    if ('chapters' in chaptersResult && chaptersResult.chapters) {
      chapters = chaptersResult.chapters;
    } else {
      const err: any = 'error' in chaptersResult ? chaptersResult.error : null;
      if (err?.code === 'AUTH') throw err;
      chaptersError = err?.message || 'Não foi possível carregar os capítulos deste mangá.';
    }
    try {
      this.db.upsertCatalogMangaDetail({
        id: resolvedId,
        name: title,
        cover: cover || null,
        image: cover || null,
        description: description ?? null,
        genres,
        year: year ?? null,
        author: author ?? null,
        source: sourceNum ?? null,
        sourceUrl: sourceUrl ?? null,
        url: url ?? null,
      });
    } catch (err: any) {
      console.warn('[live] não foi possível atualizar o mangá no índice:', err?.message ?? err);
    }
    return {
      id: resolvedId,
      title,
      cover,
      author,
      synopsis: description,
      genres,
      year,
      source: sourceNum ?? undefined,
      sourceName: mangaSourceName(sourceNum) || undefined,
      url,
      sourceUrl,
      chapters,
      chaptersError,
      favorited: this.db.isMangaFavorite(resolvedId),
      progress: this.db.getMangaProgress(resolvedId),
      readChapterIds: this.db.getMangaReadChapters(resolvedId),
    };
  }

  private normalizeMangaChapter(raw: any): MangaChapter | null {
    if (!isObj(raw)) return null;
    const id = str(pick(raw, ['id', 'chapter_id', 'chapterId']));
    if (!id) return null;
    const source = num(pick(raw, ['source', 'source_id'])) ?? 4;
    const number = str(pick(raw, ['number', 'chapter_number', 'chapter'])).trim() || undefined;
    const title =
      str(pick(raw, ['name', 'title', 'chapter_name'])).trim() ||
      (number ? `Capítulo ${number}` : `Capítulo ${id}`);
    const rawSourceUrl = str(pick(raw, ['source_url', 'sourceUrl'])).trim();
    // Mesma regra do app oficial: links do MangaDex viram o ID do capítulo e, quando
    // não há source_url, o ID numérico é usado para consultar as páginas no Tomato Animes.
    let url = rawSourceUrl;
    if (/mangadex\.org/i.test(rawSourceUrl)) {
      const m = /\/chapter\/([^/?#]+)/i.exec(rawSourceUrl);
      url = m ? m[1] : rawSourceUrl.split('chapter/').pop() || rawSourceUrl;
    } else if (!url) {
      url = id;
    }
    url = url.replace(/[?#].*$/, '').replace(/\/+$/, '') || id;
    return {
      id,
      title,
      number,
      date: str(pick(raw, ['date', 'release_date', 'updated_at', 'created_at'])) || undefined,
      scanlator: str(pick(raw, ['scanlator', 'group', 'team'])) || undefined,
      source,
      sourceName: mangaSourceName(source) || undefined,
      sourceUrl: rawSourceUrl || undefined,
      url,
    };
  }

  private sortMangaChapters(chapters: MangaChapter[]): MangaChapter[] {
    // O app oficial ordena por número do capítulo (crescente); capítulos sem número
    // preservam a ordem relativa devolvida pela API (sort estável).
    const parsed = chapters.map((c, i) => ({ c, i, n: num(c.number) }));
    parsed.sort((a, b) => {
      if (a.n !== undefined && b.n !== undefined && a.n !== b.n) return a.n - b.n;
      return a.i - b.i;
    });
    return parsed.map((x) => x.c);
  }

  private throwIfMangaChaptersDenied(res: any): void {
    if (!isObj(res) || res.status !== false) return;
    const errorObj = isObj(res.error) ? res.error : null;
    const statusCode =
      num(pick(res, ['status_code', 'statusCode'])) ??
      num(pick(errorObj ?? {}, ['status_code', 'statusCode', 'status']));
    if (statusCode === 401 || statusCode === 403) {
      throw new AppError('Sua sessão expirou ou não foi autenticada. Entre novamente para continuar.', 'AUTH', statusCode);
    }
    if (statusCode === 404) {
      throw new AppError(str(errorObj?.message) || str(res.message) || 'Mangá não encontrado.', 'NOT_FOUND', 404);
    }
    throw new AppError(
      str(errorObj?.message) || str(res.message) || 'Não foi possível carregar os capítulos deste mangá.',
      'CHAPTERS',
    );
  }

  private extractMangaChapterArray(res: any): any[] {
    if (!isObj(res)) return [];
    if (Array.isArray(res.chapters)) return res.chapters;
    if (Array.isArray(res.data)) return res.data;
    if (isObj(res.details) && Array.isArray(res.details.chapters)) return res.details.chapters;
    return [];
  }

  /** Compatibilidade com sessões antigas (só token): GET /manga/chapters/query/:id. */
  private async fetchMangaChaptersLegacyRaw(mangaId: string): Promise<any[]> {
    const res = await this.request<any>(`/manga/chapters/query/${encodeURIComponent(String(mangaId))}`, {
      auth: true,
      timeoutMs: 20000,
    });
    this.throwIfMangaChaptersDenied(res);
    return this.extractMangaChapterArray(res);
  }

  /**
   * Mesmo contrato do app oficial: GET /v3/mangas/:id/chapters?order=&limit=100&offset=.
   * Busca em ordem crescente até offset 1000; se ainda houver capítulos (has_more), completa
   * os mais recentes em ordem decrescente até offset 1000, sem duplicar IDs e respeitando total.
   */
  private async fetchMangaChaptersV3Raw(mangaId: string): Promise<any[]> {
    const out: any[] = [];
    const seen = new Set<string>();
    const addPage = (list: any[]) => {
      for (const item of list) {
        const id = isObj(item) ? str(pick(item, ['id', 'chapter_id', 'chapterId'])) : '';
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(item);
      }
    };
    const fetchPage = async (order: 'asc' | 'desc', offset: number) => {
      const res = await this.request<any>(`/v3/mangas/${encodeURIComponent(String(mangaId))}/chapters`, {
        auth: true,
        query: { order, limit: MANGA_CHAPTERS_PAGE_SIZE, offset },
        timeoutMs: 20000,
      });
      this.throwIfMangaChaptersDenied(res);
      const list = this.extractMangaChapterArray(res);
      const pagination = isObj(res?.pagination) ? res.pagination : null;
      const total = num(pagination?.total);
      const hasMore =
        pagination && pagination.has_more !== undefined && pagination.has_more !== null
          ? bool(pagination.has_more)
          : total !== undefined
            ? offset + list.length < total
            : list.length >= MANGA_CHAPTERS_PAGE_SIZE;
      return { list, total, hasMore };
    };

    let total: number | undefined;
    let ascHasMore = false;
    for (let offset = 0; offset <= MANGA_CHAPTERS_MAX_OFFSET; offset += MANGA_CHAPTERS_PAGE_SIZE) {
      const page = await fetchPage('asc', offset);
      if (total === undefined) total = page.total;
      addPage(page.list);
      if (!page.hasMore) {
        ascHasMore = false;
        break;
      }
      ascHasMore = true;
    }
    if (ascHasMore && (total === undefined || seen.size < total)) {
      for (let offset = 0; offset <= MANGA_CHAPTERS_MAX_OFFSET; offset += MANGA_CHAPTERS_PAGE_SIZE) {
        if (total !== undefined && seen.size >= total) break;
        const page = await fetchPage('desc', offset);
        if (total === undefined) total = page.total;
        addPage(page.list);
        if (!page.hasMore) break;
      }
    }
    return out;
  }

  /** Lista de capítulos de um mangá (API v3 oficial; fallback legado só para sessões antigas). */
  async getMangaChapters(mangaId: string, opts: { force?: boolean } = {}): Promise<MangaChapter[]> {
    const cacheKey = `manga_chapters:v2:${String(mangaId)}`;
    if (!opts.force) {
      const hit = this.db.cacheGet('live', cacheKey);
      if (hit && Date.now() - hit.updatedAt < 5 * 60 * 1000) {
        try {
          const parsed = JSON.parse(hit.payload);
          if (Array.isArray(parsed)) return parsed as MangaChapter[];
        } catch {
          /* cache corrompido: consulta novamente */
        }
      }
    }
    let raw: any[];
    try {
      raw = await this.fetchMangaChaptersV3Raw(mangaId);
    } catch (err) {
      if (!this.shouldFallbackToLegacy(err)) throw err;
      raw = await this.fetchMangaChaptersLegacyRaw(mangaId);
    }
    const out: MangaChapter[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const ch = this.normalizeMangaChapter(item);
      if (ch && !seen.has(ch.id)) {
        seen.add(ch.id);
        out.push(ch);
      }
    }
    const sorted = this.sortMangaChapters(out);
    try {
      this.db.cacheSet('live', cacheKey, sorted);
    } catch {
      /* cache é opcional */
    }
    return sorted;
  }

  private async fetchOfficialMangaPages(chapter: MangaChapter): Promise<string[]> {
    const target = chapter.url || chapter.id;
    const res = await this.request<any>(`/manga/pages/query/${encodeURIComponent(target)}`, {
      auth: true,
      timeoutMs: 20000,
    });
    if (isObj(res) && res.status === false) {
      if (num(res.status_code) === 403) {
        throw new AppError('Sua sessão expirou ou não foi autenticada. Entre novamente para continuar.', 'AUTH');
      }
      throw new AppError(str(res.message) || 'Não foi possível carregar as páginas deste capítulo.', 'MANGA_PAGES');
    }
    const raw: any[] = Array.isArray(res?.data) ? res.data : Array.isArray(res?.pages) ? res.pages : [];
    const pages: string[] = [];
    for (const item of raw) {
      const u = typeof item === 'string' ? item : str(pick(item, ['page_url', 'url', 'image', 'src']));
      const fixed = fixUrl(u, apiBase());
      if (fixed && /^https?:\/\//i.test(fixed)) pages.push(fixed);
    }
    return pages;
  }

  private async fetchMangaDexPages(chapter: MangaChapter): Promise<string[]> {
    const raw = `${chapter.url || ''} ${chapter.sourceUrl || ''}`;
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(raw);
    const fallbackId = /\/chapter\/([^/?#]+)/i.exec(chapter.sourceUrl || '')?.[1] || (chapter.url || '').trim();
    const chapterUuid = uuid ? uuid[0] : fallbackId;
    if (!chapterUuid) throw new AppError('Capítulo do MangaDex sem identificador válido.', 'MANGA_PAGES');
    const endpoint = `${mangadexApiBase()}/at-home/server/${encodeURIComponent(chapterUuid)}?forcePort443=false`;
    let res: Response;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        res = await fetch(endpoint, {
          headers: { Accept: 'application/json', 'User-Agent': MANGA_READER_UA },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (err: any) {
      const reason = err?.name === 'AbortError' ? 'O servidor demorou para responder.' : '';
      throw new AppError(
        `Sem conexão com o MangaDex. ${reason} Verifique sua internet e tente novamente.`.replace(/\s+/g, ' '),
        'NETWORK',
      );
    }
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (!res.ok) {
      if (res.status === 404) throw new AppError('Capítulo não encontrado no MangaDex.', 'NOT_FOUND');
      if (res.status === 429) {
        throw new AppError('O MangaDex limitou as requisições no momento. Aguarde alguns instantes e tente novamente.', 'RATE_LIMIT');
      }
      throw new AppError('Não foi possível carregar as páginas deste capítulo no MangaDex. Tente novamente em instantes.', 'MANGA_PAGES');
    }
    const baseUrl = str(json?.baseUrl).replace(/\/+$/, '');
    const hash = str(json?.chapter?.hash);
    const files: string[] = Array.isArray(json?.chapter?.data) && json.chapter.data.length
      ? json.chapter.data
      : Array.isArray(json?.chapter?.dataSaver)
        ? json.chapter.dataSaver
        : [];
    if (!baseUrl || !hash || !files.length) {
      throw new AppError('O MangaDex não retornou páginas para este capítulo.', 'MANGA_PAGES');
    }
    return files.map((f) => `${baseUrl}/data/${hash}/${encodeURIComponent(String(f))}`);
  }

  /** Páginas de um capítulo + navegação (anterior/próximo) na ordem de leitura. */
  async getMangaChapter(mangaId: string, chapterId: string): Promise<MangaReaderChapter> {
    const chapters = await this.getMangaChapters(mangaId);
    const idx = chapters.findIndex((c) => c.id === String(chapterId));
    if (idx < 0) throw new AppError('Capítulo não encontrado neste mangá.', 'NOT_FOUND');
    const chapter = chapters[idx];
    let pages: string[];
    if (chapter.source === 2) {
      pages = await this.fetchMangaDexPages(chapter);
    } else if (chapter.source === 4) {
      pages = await this.fetchOfficialMangaPages(chapter);
    } else {
      const label = chapter.sourceName || 'externa';
      throw new AppError(
        `Este capítulo vem da fonte externa ${label}, que não é compatível com o leitor integrado do Banana Ani.`,
        'MANGA_SOURCE_UNSUPPORTED',
      );
    }
    if (!pages.length) throw new AppError('Nenhuma página foi encontrada para este capítulo.', 'MANGA_PAGES');
    const mangaKey = String(mangaId);
    const row = this.db.getCatalogRow('manga', mangaKey);
    let mangaTitle = row?.name || '';
    let mangaCover = row?.cover || row?.image || '';
    if (!mangaTitle) {
      // Link direto para o leitor: busca o título real do mangá para o cabeçalho/janela.
      try {
        const detail = await this.getManga(mangaKey);
        mangaTitle = detail.title;
        mangaCover = mangaCover || detail.cover;
      } catch {
        /* mantém fallback abaixo */
      }
    }
    return {
      mangaId: mangaKey,
      mangaTitle: mangaTitle || `Mangá #${mangaKey}`,
      mangaCover: mangaCover || undefined,
      chapter,
      pages,
      chapters,
      prevChapterId: idx > 0 ? chapters[idx - 1].id : undefined,
      nextChapterId: idx < chapters.length - 1 ? chapters[idx + 1].id : undefined,
      favorited: this.db.isMangaFavorite(mangaKey),
      read: this.db.getMangaReadChapters(mangaKey).includes(String(chapterId)),
    };
  }

  // -------------------------------------------------------------------------
  // Atualizações de mangás acompanhados (capítulos novos)
  // -------------------------------------------------------------------------
  async getUpdates(refresh = false): Promise<UpdatesFeed> {
    const followed = new Map<string, { title: string; cover: string }>();
    for (const p of this.db.getMangaProgressList(100)) followed.set(p.mangaId, { title: p.mangaTitle, cover: p.mangaCover });
    for (const f of this.db.getMangaFavorites()) {
      if (!followed.has(f.id)) followed.set(f.id, { title: f.title, cover: f.cover });
    }
    for (const h of this.db.getMangaHistory(200)) {
      if (!followed.has(h.mangaId)) followed.set(h.mangaId, { title: h.mangaTitle, cover: h.mangaCover });
    }
    const items: MangaUpdateItem[] = [];
    for (const [mangaId, meta] of followed) {
      let chapters: MangaChapter[];
      try {
        chapters = await this.getMangaChapters(mangaId, { force: refresh });
      } catch {
        continue;
      }
      const latest = pickLatestChapter(chapters);
      if (!latest) continue;
      const seen = this.db.getUpdateSeen(mangaId);
      if (!seen) {
        // Primeira verificação de um mangá acompanhado vira a linha de base (sem alarme falso).
        this.db.setUpdateSeen(mangaId, latest.id, latest.title);
        continue;
      }
      const fresh = findNewChapters(chapters, seen.chapterId);
      if (!fresh.length) continue;
      const row = this.db.getCatalogRow('manga', mangaId);
      const title = row?.name || meta.title || `Mangá #${mangaId}`;
      const cover = row?.cover || row?.image || meta.cover || '';
      items.push({
        mangaId,
        mangaTitle: title,
        mangaCover: cover,
        latestChapterId: latest.id,
        latestChapterTitle: latest.title,
        latestChapterNumber: latest.number,
        newChapters: fresh.slice(0, 20),
        updatedAt: Date.now(),
      });
    }
    const unseen = items.reduce((sum, item) => sum + item.newChapters.length, 0);
    return { items, followedCount: followed.size, unseen, checkedAt: Date.now() };
  }

  /** Marca como vistas as atualizações de um mangá (ou de todos, sem argumento). */
  async markUpdatesSeen(mangaId?: string): Promise<UpdatesFeed> {
    const feed = await this.getUpdates(false);
    for (const item of feed.items) {
      if (mangaId && item.mangaId !== String(mangaId)) continue;
      this.db.setUpdateSeen(item.mangaId, item.latestChapterId, item.latestChapterTitle);
    }
    return this.getUpdates(false);
  }

  // -------------------------------------------------------------------------
  // Detalhes do anime
  // -------------------------------------------------------------------------
  private async fetchAnimeDetail(id: string): Promise<CachedAnime> {
    const res = await this.request<any>(`/v2/anime/${encodeURIComponent(id)}`, { auth: true });
    const embedded = isObj(res?.anime_details)
      ? res.anime_details
      : isObj(res?.data?.anime_details)
        ? res.data.anime_details
        : null;
    const d: AnyObj | null = embedded ?? (isObj(res) && ('anime_name' in res) ? res : null);
    if (!d) throw new AppError(str(res?.message) || 'Anime não encontrado.', 'NOT_FOUND');
    const rawSeasons: any[] = Array.isArray(res?.anime_seasons)
      ? res.anime_seasons
      : Array.isArray(res?.data?.anime_seasons)
        ? res.data.anime_seasons
        : Array.isArray(res?.seasons)
          ? res.seasons
          : [];
    const seasons: Season[] = rawSeasons
      .map((s, i) => {
        if (!isObj(s)) return null;
        const sid = str(pick(s, ['season_id', 'id', 'seasonId']));
        if (!sid) return null;
        return {
          id: sid,
          name: str(pick(s, ['season_name', 'name', 'title'])) || `Temporada ${i + 1}`,
          dubbed: bool(pick(s, ['season_dubbed', 'dubbed', 'is_dubbed'])),
        };
      })
      .filter((s): s is Season => !!s);
    const title = str(pick(d, ['anime_name', 'title', 'name'])) || `Anime #${id}`;
    const cover = fixUrl(pick(d, ['anime_cover_url', 'cover', 'thumbnail', 'image']));
    const cape = fixUrl(pick(d, ['anime_cape_url', 'cape']));
    const banner = fixUrl(pick(d, ['anime_banner_url', 'banner', 'banner_url']));
    const description = str(pick(d, ['anime_description', 'description', 'synopsis']));
    const genres = parseGenres(pick(d, ['anime_genre', 'genres', 'genre']));
    const dateStr = str(pick(d, ['anime_date', 'date', 'release_date']));
    const year = num(pick(d, ['anime_year', 'year', 'release_year'])) ?? yearFromDate(dateStr || pick(d, ['anime_date', 'date']));
    const rating = num(pick(d, ['anime_rating', 'rating', 'score', 'rate']));
    const parental = str(pick(d, ['anime_parental_rating', 'parental_rating'])) || undefined;
    const releaseDay = str(pick(d, ['release_day', 'anime_release_day', 'weekday'])) || undefined;
    const totalEpisodes = num(pick(d, ['anime_episodes', 'episodes', 'episode_count', 'total_episodes']));
    const dubAvailable = bool(pick(d, ['dub_available', 'dubbed', 'is_dubbed']));
    const dubbed = dubAvailable || seasons.some((s) => s.dubbed);
    const details: AnimeDetailResponse['details'] = {
      id: str(d.anime_id) || String(id),
      title,
      cover,
      banner: banner || undefined,
      synopsis: description || 'Sinopse não disponível.',
      genres,
      year,
      rating,
      parentalRating: parental,
      releaseDay,
      date: dateStr || undefined,
      episodeCount: totalEpisodes ?? undefined,
      dubbed,
      seasons,
      favorited: false,
      liked: false,
      commentsCount: num(pick(res, ['comments_count', 'commentsCount'])) ?? 0,
    };
    try {
      this.db.upsertCatalogAnimeDetail({
        id: String(id),
        name: title,
        cover: cover || null,
        image: cape || null,
        banner: banner || null,
        description: description || null,
        genres,
        year: year ?? (dateStr || null),
        rating: rating ?? null,
        parental: parental ?? null,
        dubbed,
        episodes: totalEpisodes ?? null,
      });
    } catch (err: any) {
      console.warn(`[live] não foi possível atualizar o índice com o anime ${id}:`, err?.message ?? err);
    }
    this.db.cacheSet('live', `anime_meta:v2:${id}`, { title, cover, banner: banner || undefined, seasons, year });
    return { details, seasons, serverFavorited: bool(res?.favorited), serverLiked: bool(res?.liked) };
  }

  async getAnime(id: string): Promise<AnimeDetailResponse> {
    const data = await this.cached<CachedAnime>(`anime:${id}`, DETAIL_TTL_MS, false, () => this.fetchAnimeDetail(id));
    // Favoritos: o servidor é a fonte de verdade quando diz que está favoritado;
    // o estado local (atualizado pelo botão) tem prioridade para evitar flicker.
    let localFav = this.db.getFavorite('live', id);
    if (!localFav && data.serverFavorited) {
      this.db.addFavorite('live', {
        id,
        title: data.details.title,
        cover: data.details.cover,
        banner: data.details.banner,
        genres: data.details.genres,
        year: data.details.year,
        rating: data.details.rating,
      });
      localFav = this.db.getFavorite('live', id);
    }
    if (data.serverLiked) this.db.setLiked('live', id, true);
    // Relacionados: animes do mesmo gênero presentes no índice local.
    const related: AnimeCard[] = [];
    const seenRelated = new Set<string>([String(id)]);
    for (const genre of data.details.genres ?? []) {
      if (related.length >= 4) break;
      if (!genre) continue;
      try {
        const { rows } = this.db.queryCatalog('anime', { tag: genre, sort: 'popular', limit: 8, offset: 0 });
        for (const row of rows) {
          if (related.length >= 4) break;
          if (seenRelated.has(row.id)) continue;
          seenRelated.add(row.id);
          related.push(this.animeRowToCard(row));
        }
      } catch {
        /* relacionados são complementares */
      }
    }
    return {
      details: {
        ...data.details,
        seasons: data.seasons,
        favorited: !!localFav,
        liked: data.serverLiked || this.db.isLiked('live', id),
      },
      seasons: data.seasons,
      related,
    };
  }

  // -------------------------------------------------------------------------
  // Episódios
  // -------------------------------------------------------------------------
  private extractEpisodeArray(res: any): any[] {
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.episodes)) return res.episodes;
    if (Array.isArray(res?.data?.data)) return res.data.data;
    if (Array.isArray(res?.data?.episodes)) return res.data.episodes;
    if (Array.isArray(res?.result)) return res.result;
    return [];
  }

  private normalizeEpisode(raw: any, animeId: string, seasonId: string | undefined, fallbackIndex: number, dubbed = false): Episode | null {
    if (!isObj(raw)) return null;
    const id = str(pick(raw, ['ep_id', 'episode_id', 'episodeID', 'id', 'epId']));
    if (!id) return null;
    const numberRaw = pick(raw, ['ep_number', 'episode_number', 'episodeNumber', 'number', 'ep_num']);
    const number = num(numberRaw) ?? fallbackIndex + 1;
    const label = str(numberRaw) || String(number);
    const titleRaw = str(pick(raw, ['ep_name', 'episode_name', 'episodeName', 'title', 'name']));
    const title = stripLeadingNumber(titleRaw) || titleRaw || `Episódio ${label}`;
    return {
      id,
      animeId: str(pick(raw, ['ep_anime_id', 'episodeAnimeID', 'episode_anime_id', 'anime_id'])) || animeId || '',
      seasonId: str(pick(raw, ['ep_season_id', 'season_id'])) || seasonId,
      number,
      numberLabel: label,
      title,
      thumbnail: fixUrl(pick(raw, ['ep_thumbnail', 'episode_thumbnail', 'episodeThumbnail', 'thumbnail', 'image'])) || undefined,
      durationMinutes: num(pick(raw, ['ep_lenght_minutes', 'ep_length_minutes', 'episodeLengthMinutes', 'duration_minutes', 'duration'])) ?? 0,
      dubbed: dubbed || bool(pick(raw, ['dubbed', 'ep_dubbed', 'is_dubbed'])),
    };
  }

  private flatKey(animeId: string): string {
    return `flat:v2:${animeId}`;
  }

  private readFlatGroups(animeId: string): FlatEpisodeGroup[] {
    const raw = this.db.cacheGet('live', this.flatKey(animeId));
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw.payload);
      return Array.isArray(parsed) ? (parsed as FlatEpisodeGroup[]) : [];
    } catch {
      return [];
    }
  }

  /** Guarda os episódios já carregados de cada temporada para resolver anterior/próximo no player. */
  private rememberEpisodes(animeId: string, seasonId: string, episodes: Episode[]): void {
    if (!animeId || !seasonId) return;
    try {
      const groups = this.readFlatGroups(animeId);
      const asc = [...episodes].sort((a, b) => a.number - b.number);
      const idx = groups.findIndex((g) => String(g.seasonId) === String(seasonId));
      if (idx >= 0) groups[idx] = { seasonId, episodes: asc };
      else groups.push({ seasonId, episodes: asc });
      this.db.cacheSet('live', this.flatKey(animeId), groups);
    } catch (err) {
      console.warn('[live] não foi possível memorizar episódios:', err);
    }
  }

  async getEpisodes(animeId: string, seasonId: string, order: 'asc' | 'desc' = 'asc'): Promise<EpisodesResponse> {
    let dubbed = false;
    try {
      const metaRaw = this.db.cacheGet('live', `anime_meta:v2:${animeId}`);
      const meta = metaRaw ? JSON.parse(metaRaw.payload) : null;
      dubbed = !!meta?.seasons?.find((s: Season) => String(s.id) === String(seasonId))?.dubbed;
    } catch {
      dubbed = false;
    }
    const data = await this.cached<{ episodes: Episode[]; total?: number }>(
      `episodes:${seasonId}:${order}`,
      EPISODES_TTL_MS,
      false,
      async () => {
        const all: Episode[] = [];
        const seen = new Set<string>();
        let total: number | undefined;
        const orderParam = order === 'desc' ? 'desc' : 'asc';
        for (let page = 0; page < 80; page++) {
          let res: any;
          try {
            // Mesmo contrato do app oficial: GET /v3/seasons/:id/episodes?order=&limit=&offset=
            res = await this.request<any>(`/v3/seasons/${encodeURIComponent(seasonId)}/episodes`, {
              auth: true,
              query: { order: orderParam, limit: EPISODES_PAGE_SIZE, offset: page * EPISODES_PAGE_SIZE },
            });
          } catch (err) {
            if (!this.shouldFallbackToLegacy(err)) throw err;
            res = await this.request<any>(`/season/${encodeURIComponent(seasonId)}/episodes`, {
              method: 'POST',
              auth: true,
              body: { page, order: order === 'desc' ? 'DESC' : 'ASC' },
            });
          }
          const pagination = isObj(res?.pagination) ? res.pagination : null;
          if (total === undefined) {
            total = num(pagination?.total) ?? num(pick(res, ['total', 'total_episodes']));
          }
          const arr = this.extractEpisodeArray(res);
          if (!arr.length) break;
          let added = 0;
          arr.forEach((raw, i) => {
            const ep = this.normalizeEpisode(raw, animeId, seasonId, all.length + i, dubbed);
            if (ep && !seen.has(ep.id)) {
              seen.add(ep.id);
              all.push(ep);
              added += 1;
            }
          });
          if (added === 0) break;
          if (pagination && pagination.has_more !== undefined && pagination.has_more !== null) {
            if (!bool(pagination.has_more)) break;
          } else if (total !== undefined && all.length >= total) {
            break;
          } else if (arr.length < EPISODES_PAGE_SIZE) {
            break;
          }
        }
        all.sort((a, b) => (order === 'desc' ? b.number - a.number : a.number - b.number));
        return { episodes: all, total: total ?? all.length };
      },
    );
    if (dubbed) data.episodes = data.episodes.map((e) => ({ ...e, dubbed: true }));
    this.rememberEpisodes(animeId, seasonId, data.episodes);
    if (data.episodes.some((e) => e.dubbed)) {
      // mantém o cache alinhado quando a temporada é dublada
      this.db.cacheSet('live', `${CATALOG_CACHE_PREFIX}episodes:${seasonId}:${order}`, data);
    }
    return { episodes: data.episodes, seasonId, total: data.total };
  }

  // -------------------------------------------------------------------------
  // Stream
  // -------------------------------------------------------------------------
  private extractQualities(root: AnyObj, res: any): StreamQuality[] {
    const streamsRaw: any = root.streams ?? res?.streams ?? root.sources ?? {};
    const qualities: StreamQuality[] = [];
    const addQuality = (id: string, label: string, height: number | undefined, raw: any, base = apiBase()) => {
      const url = isObj(raw) ? fixUrl(pick(raw, ['url', 'file', 'src', 'link']), base) : fixUrl(raw, base);
      if (url && !qualities.some((q) => q.url === url)) qualities.push({ id, label, height, url });
    };
    if (isObj(streamsRaw)) {
      addQuality('fhd', '1080p', 1080, streamsRaw.fhd ?? streamsRaw['1080'] ?? streamsRaw['1080p']);
      addQuality('mhd', '720p', 720, streamsRaw.mhd ?? streamsRaw['720'] ?? streamsRaw['720p']);
      addQuality('shd', '480p', 480, streamsRaw.shd ?? streamsRaw['480'] ?? streamsRaw['480p']);
    } else if (Array.isArray(streamsRaw)) {
      streamsRaw.forEach((s, i) => {
        if (!isObj(s)) return;
        const q = str(pick(s, ['quality', 'label', 'resolution', 'name'])) || `Fonte ${i + 1}`;
        const h = /1080/.test(q) ? 1080 : /720/.test(q) ? 720 : /480/.test(q) ? 480 : undefined;
        addQuality(`q${i + 1}`, /^\d+$/.test(q) ? `${q}p` : q, h, s);
      });
    } else if (typeof streamsRaw === 'string' && streamsRaw) {
      addQuality('src', 'Original', undefined, streamsRaw);
    }
    if (!qualities.length) {
      const single = pick(root, ['url', 'stream', 'stream_url', 'file', 'video_url']) ?? pick(res, ['url', 'stream']);
      if (single) addQuality('src', 'Original', undefined, single);
    }
    return qualities;
  }

  async getStream(animeId: string, episodeId: string): Promise<StreamInfo> {
    let res: any;
    try {
      // Mesmo contrato do app oficial: GET /v3/episodes/:id/stream
      res = await this.request<any>(`/v3/episodes/${encodeURIComponent(episodeId)}/stream`, { auth: true });
    } catch (err) {
      if (!this.shouldFallbackToLegacy(err)) throw err;
      res = await this.request<any>(`/v2/anime/episode/${encodeURIComponent(episodeId)}/stream`, { auth: true });
    }
    const root: AnyObj =
      isObj(res?.data) && !Array.isArray(res.data) && (res.data.streams || res.data.episodeNumber || res.data.episodeName)
        ? res.data
        : res;
    const qualities = this.extractQualities(root, res);

    const streamAnimeId = str(pick(root, ['episodeAnimeID', 'episode_anime_id', 'animeId', 'anime_id'])) || String(animeId || '');
    const rawEpisodeName = str(pick(root, ['episodeName', 'episode_name', 'ep_title', 'title']));

    // Metadados do anime (título, capa, temporadas) e lista de episódios já carregada
    let meta: { title?: string; cover?: string; seasons?: Season[] } | null = null;
    try {
      const metaRaw = this.db.cacheGet('live', `anime_meta:v2:${streamAnimeId}`);
      meta = metaRaw ? JSON.parse(metaRaw.payload) : null;
    } catch {
      meta = null;
    }
    if ((!meta || !meta.title) && streamAnimeId) {
      try {
        await this.getAnime(streamAnimeId);
        const metaRaw = this.db.cacheGet('live', `anime_meta:v2:${streamAnimeId}`);
        meta = metaRaw ? JSON.parse(metaRaw.payload) : null;
      } catch (err: any) {
        console.warn('[live] não foi possível obter metadados do anime para o player:', err?.message ?? err);
      }
    }
    const seasons: Season[] = Array.isArray(meta?.seasons) ? (meta!.seasons as Season[]) : [];
    let groups = this.readFlatGroups(streamAnimeId);
    let group = groups.find((g) => Array.isArray(g.episodes) && g.episodes.some((e) => String(e.id) === String(episodeId)));
    // O player pode ser aberto direto (Continuar assistindo, Novos episódios, link direto) sem a
    // página do anime ter carregado a temporada. Nesse caso busca as temporadas até achar o episódio.
    if (!group && streamAnimeId && seasons.length) {
      for (const s of seasons) {
        const sid = String(s.id || '');
        if (!sid) continue;
        try {
          await this.getEpisodes(streamAnimeId, sid);
        } catch (err: any) {
          console.warn('[live] não foi possível carregar episódios para o player:', s.name || sid, err?.message ?? err);
        }
        groups = this.readFlatGroups(streamAnimeId);
        group = groups.find((g) => Array.isArray(g.episodes) && g.episodes.some((e) => String(e.id) === String(episodeId)));
        if (group) break;
      }
    }
    const seasonId = group ? String(group.seasonId) : '';
    const seasonName = seasonId ? seasons.find((s) => String(s.id) === seasonId)?.name ?? '' : '';
    const asc = group ? [...group.episodes].sort((a, b) => a.number - b.number) : [];
    const idx = group ? asc.findIndex((e) => String(e.id) === String(episodeId)) : -1;
    const flatEp = idx >= 0 ? asc[idx] : undefined;
    const flatNext = idx >= 0 && idx + 1 < asc.length ? stripEpisode(asc[idx + 1]) : null;
    let flatPrev: Episode | null = idx > 0 ? stripEpisode(asc[idx - 1]) : null;
    // Primeiro episódio de uma temporada: o anterior é o último episódio da temporada anterior.
    if (!flatPrev && idx === 0 && streamAnimeId && seasons.length > 1) {
      const sIdx = seasons.findIndex((s) => String(s.id) === seasonId);
      if (sIdx > 0) {
        try {
          const prevRes = await this.getEpisodes(streamAnimeId, String(seasons[sIdx - 1].id));
          const prevAsc = [...prevRes.episodes].sort((a, b) => a.number - b.number);
          if (prevAsc.length) flatPrev = stripEpisode(prevAsc[prevAsc.length - 1]);
        } catch (err: any) {
          console.warn('[live] não foi possível carregar a temporada anterior:', err?.message ?? err);
        }
      }
    }

    const episodeNumber = str(pick(root, ['episodeNumber', 'episode_number', 'ep_number'])) || flatEp?.numberLabel || '';
    const episodeTitle =
      flatEp?.title ||
      (rawEpisodeName ? stripLeadingNumber(rawEpisodeName) || rawEpisodeName : '') ||
      (episodeNumber ? `Episódio ${episodeNumber}` : 'Episódio');
    const episodeThumbnail =
      flatEp?.thumbnail || fixUrl(pick(root, ['episodeThumbnail', 'episode_thumbnail', 'ep_thumbnail', 'thumbnail'])) || undefined;

    // Próximo episódio: nextEpisodeData da API (funciona entre temporadas) com fallback na lista local
    const hasNextRaw = root.episodeHasNext ?? res?.episodeHasNext;
    const hasNext = hasNextRaw === undefined ? true : bool(hasNextRaw);
    let nextEpisode: Episode | null = null;
    if (hasNext) {
      const rawNext = root.nextEpisodeData ?? res?.nextEpisodeData;
      if (isObj(rawNext)) {
        const nextId = str(pick(rawNext, ['episodeID', 'episode_id', 'ep_id', 'id']));
        const nextInFlat = nextId ? asc.find((e) => String(e.id) === String(nextId)) : undefined;
        if (nextId && String(nextId) !== String(episodeId)) {
          const nextNum = nextInFlat?.number ?? (flatEp ? flatEp.number + 1 : undefined);
          const nextDubbed = nextInFlat?.dubbed ?? flatEp?.dubbed ?? false;
          const ep = this.normalizeEpisode(rawNext, streamAnimeId, seasonId || undefined, nextNum ? nextNum - 1 : 0, nextDubbed);
          if (ep) {
            const nextName = stripLeadingNumber(str(pick(rawNext, ['episodeName', 'episode_name', 'name', 'title'])));
            nextEpisode = {
              ...ep,
              number: nextInFlat?.number ?? ep.number,
              numberLabel: nextInFlat?.numberLabel ?? String(nextInFlat?.number ?? ep.number),
              title: nextInFlat?.title || nextName || `Episódio ${nextInFlat?.numberLabel ?? ep.number}`,
              thumbnail: nextInFlat?.thumbnail || ep.thumbnail,
            };
          }
        }
      }
      if (!nextEpisode && flatNext) nextEpisode = flatNext;
    }

    // Faixas de áudio declaradas pela API (quando houver; o HLS também expõe as suas no player)
    const audioTracks: AudioTrackInfo[] = [];
    const audioRaw = parseList(root.audioTracks ?? root.audios ?? root.audio_tracks ?? []);
    audioRaw.forEach((a, i) => {
      if (!isObj(a)) return;
      const lang = str(pick(a, ['lang', 'language', 'code', 'locale'])) || '';
      audioTracks.push({
        id: str(pick(a, ['id', 'track_id'])) || `audio-${i}`,
        label: str(pick(a, ['label', 'name', 'title'])) || languageLabel(lang || 'pt-BR'),
        lang: lang || undefined,
      });
    });

    const baseInfo: StreamInfo = {
      episodeId: String(episodeId),
      animeId: streamAnimeId,
      animeTitle: str(meta?.title) || 'Anime',
      animeCover: str(meta?.cover) || undefined,
      episodeThumbnail,
      seasonId: seasonId || undefined,
      seasonName: seasonName || undefined,
      episodeNumber,
      episodeTitle,
      qualities,
      subtitles: [],
      audioTracks,
      nextEpisode,
      previousEpisode: flatPrev,
      prefs: this.db.getContentPref(streamAnimeId),
      intro: this.db.getAnimeIntro(streamAnimeId),
    };

    if (!qualities.length) {
      return {
        ...baseInfo,
        unavailable: true,
        message:
          'Este episódio está indisponível para reprodução no momento. Tente novamente mais tarde ou escolha outro episódio.',
      };
    }
    return baseInfo;
  }

  // -------------------------------------------------------------------------
  // Favoritos (sincronizados com a conta oficial)
  // -------------------------------------------------------------------------
  async toggleFavorite(animeId: string): Promise<{ favorited: boolean }> {
    const id = String(animeId);
    const existing = this.db.getFavorite('live', id);
    const action = existing ? 'remove' : 'add';
    const res = await this.request<any>('/favoritesaction', {
      method: 'POST',
      auth: true,
      body: { animeid: Number.isFinite(Number(id)) ? Number(id) : id, action },
    });
    const code = num(res?.status_code);
    if (isObj(res) && (res.status === false || (code !== undefined && code !== 4))) {
      throw new AppError(str(res.message) || 'Não foi possível atualizar seus favoritos. Tente novamente.', 'FAVORITE');
    }
    if (existing) {
      this.db.removeFavorite('live', id);
      return { favorited: false };
    }
    let card: Partial<AnimeCard> & { id: string; title: string; cover: string } = { id, title: `Anime #${id}`, cover: '' };
    try {
      const d = await this.getAnime(id);
      card = {
        id,
        title: d.details.title,
        cover: d.details.cover,
        banner: d.details.banner,
        genres: d.details.genres,
        year: d.details.year,
        rating: d.details.rating,
      };
    } catch {
      const row = this.db.getCatalogRow('anime', id);
      if (row) {
        const c = this.animeRowToCard(row);
        card = { id, title: c.title, cover: c.cover, banner: c.banner, genres: c.genres, year: c.year, rating: c.rating };
      }
    }
    this.db.addFavorite('live', card);
    return { favorited: true };
  }

  async getFavorites(): Promise<AnimeCard[]> {
    const localCards = (): AnimeCard[] =>
      this.db.getFavorites('live').map((f) => ({
        id: f.animeId,
        title: f.title,
        cover: f.cover,
        banner: f.banner,
        genres: f.genres,
        year: f.year,
        rating: f.rating,
      }));
    const all: AnimeCard[] = [];
    let serverOk = false;
    try {
      for (let page = 0; page < 20; page++) {
        const res = await this.request<any>('/v2/user/favorites', { auth: true, query: { page, filter: 'anime' } });
        if (isObj(res) && res.status === false) {
          throw new AppError(str(res.message) || 'Não foi possível carregar seus favoritos.', 'FAVORITE');
        }
        const rawItems: any[] = Array.isArray(res?.items)
          ? res.items
          : Array.isArray(res?.data?.items)
            ? res.data.items
            : Array.isArray(res?.favorites)
              ? res.favorites
              : [];
        serverOk = true;
        if (!rawItems.length) break;
        let added = 0;
        for (const raw of rawItems) {
          if (isObj(raw) && raw.type && String(raw.type).toLowerCase() !== 'anime') continue;
          const c = this.normalizeCard(raw);
          if (c && !all.some((x) => x.id === c.id)) {
            const row = this.db.getCatalogRow('anime', c.id);
            if (row) {
              const enriched = this.animeRowToCard(row);
              c.cover = c.cover || enriched.cover;
              c.banner = c.banner || enriched.banner;
              c.genres = enriched.genres;
              c.dubbed = enriched.dubbed;
              c.year = c.year ?? enriched.year;
            }
            all.push(c);
            added += 1;
          }
        }
        if (added === 0) break;
      }
    } catch (err: any) {
      if (localCards().length) return localCards();
      throw err;
    }
    if (!serverOk) {
      const local = localCards();
      if (local.length) return local;
      return [];
    }
    // Preserva favoritos locais que ainda não existem no servidor (por exemplo,
    // restaurados de um backup ou salvos enquanto offline).
    const localBefore = localCards();
    const merged: AnimeCard[] = [...all];
    for (const local of localBefore) {
      if (!merged.some((x) => x.id === local.id)) merged.push(local);
    }
    try {
      this.db.replaceFavorites('live', merged);
    } catch (err: any) {
      console.warn('[live] não foi possível atualizar os favoritos locais:', err?.message ?? err);
    }
    return merged;
  }

  // -------------------------------------------------------------------------
  // Histórico no servidor (POST /v2/anime/recents, como no app oficial)
  // -------------------------------------------------------------------------
  async syncRecents(history: HistoryEntry[]): Promise<void> {
    if (!this.token || !history.length) return;
    const recents: number[] = [];
    const seenAnime = new Set<string>();
    for (const h of history) {
      if (!h.animeId || seenAnime.has(h.animeId)) continue;
      const n = Number(h.animeId);
      if (!Number.isFinite(n)) continue;
      seenAnime.add(h.animeId);
      recents.push(n);
      if (recents.length >= 15) break;
    }
    if (!recents.length) return;
    const watching: { anime_id: number; episode_id: number; percentage: number; order_id: number }[] = [];
    const seenEpAnime = new Set<string>();
    for (const h of history) {
      if (seenEpAnime.has(h.animeId) || watching.length >= 10) continue;
      const animeId = Number(h.animeId);
      const episodeId = Number(h.episodeId);
      if (!Number.isFinite(animeId) || !Number.isFinite(episodeId)) continue;
      seenEpAnime.add(h.animeId);
      watching.push({
        anime_id: animeId,
        episode_id: episodeId,
        percentage: Math.max(0, Math.min(100, Math.round(h.percentage * 100))),
        order_id: 0,
      });
    }
    watching.reverse().forEach((w, i) => {
      w.order_id = i + 1;
    });
    try {
      const res = await this.request<any>('/v2/anime/recents', {
        method: 'POST',
        auth: true,
        timeoutMs: 8000,
        body: { recents, current_watching: watching },
      });
      if (isObj(res) && res.status === false) {
        console.warn('[live] recents recusado:', str(res.message));
      }
    } catch (err: any) {
      console.warn('[live] não foi possível sincronizar recents:', err?.message ?? err);
    }
  }
}

function mangaSourceName(source: number | undefined): string {
  const names: Record<number, string> = { 1: 'NineManga BR', 2: 'MangaDex', 3: 'MangaLivre', 4: 'Tomato Animes' };
  return source !== undefined ? (names[source] ?? '') : '';
}

function stripEpisode(e: Episode): Episode {
  return {
    id: e.id,
    animeId: e.animeId,
    seasonId: e.seasonId,
    number: e.number,
    numberLabel: e.numberLabel,
    title: e.title,
    thumbnail: e.thumbnail,
    durationMinutes: e.durationMinutes,
    dubbed: e.dubbed,
  };
}
