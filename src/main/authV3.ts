import crypto from 'node:crypto';
import { AppError } from '../shared/types';

/**
 * Contrato v3 de autenticação do Tomato Animes (o mesmo usado pelo app oficial).
 *
 * Mantido sem dependências do Electron para ser testável em Node puro.
 */

export const AUTH_V3_DEVICE_MODEL = 'Windows';
export const AUTH_V3_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.91 Mobile Safari/537.36';
export const AUTH_V3_ACCEPT_LANGUAGE = 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7';

export type AuthV3Operation = 'login' | 'register' | 'google' | 'migrate' | 'refresh' | 'logout' | 'session';

export type AuthV3Account = Record<string, any> & { uuid?: string };

export interface AuthV3Session {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  expiresIn: number;
  /** Instante (epoch ms) em que o access token expira. */
  expiresAt: number;
  account: AuthV3Account;
}

export interface AuthV3Refresh {
  accessToken: string;
  expiresIn: number;
  expiresAt: number;
}

/**
 * Gera o refresh_token local no mesmo formato do app oficial:
 * 32 bytes aleatórios em base64url sem padding (43 caracteres canônicos).
 */
export function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** Confere o formato canônico exigido pelo servidor (último caractere com os 2 bits de padding zerados). */
export function isCanonicalRefreshToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value);
}

function isObj(v: any): v is Record<string, any> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function text(v: any): string {
  return typeof v === 'string' ? v.trim() : '';
}

function positiveNumber(v: any): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

function isStatusTrue(v: any): boolean {
  return v === true || v === 1 || v === '1' || v === 'true';
}

/** Valida e normaliza a resposta de login/register/google. */
export function parseAuthV3Session(
  payload: any,
  sentRefreshToken: string,
  now = Date.now(),
): AuthV3Session | null {
  if (!isObj(payload) || !isStatusTrue(payload.status)) return null;
  if (!isCanonicalRefreshToken(sentRefreshToken)) return null;
  const accessToken = text(payload.access_token);
  const expiresIn = positiveNumber(payload.expires_in);
  const sessionId = text(payload.session_id);
  const account = isObj(payload.account) ? (payload.account as AuthV3Account) : null;
  const uuid = account ? text(account.uuid) : '';
  if (!accessToken || expiresIn === null || !sessionId || !account || !uuid) return null;
  return {
    accessToken,
    refreshToken: sentRefreshToken,
    sessionId,
    expiresIn,
    expiresAt: now + Math.round(expiresIn * 1000),
    account,
  };
}

/** Valida a resposta de POST /v3/auth/refresh: access_token não vazio e expires_in > 0. */
export function parseAuthV3Refresh(payload: any, now = Date.now()): AuthV3Refresh | null {
  if (!isObj(payload) || !isStatusTrue(payload.status)) return null;
  const accessToken = text(payload.access_token);
  const expiresIn = positiveNumber(payload.expires_in);
  if (!accessToken || expiresIn === null) return null;
  return { accessToken, expiresIn, expiresAt: now + Math.round(expiresIn * 1000) };
}

/**
 * Valida a resposta de GET /v3/auth/session.
 * O app oficial aceita `{ account: {...} }` ou o próprio objeto da conta com `uuid`.
 */
export function parseAuthV3SessionAccount(payload: any): AuthV3Account | null {
  if (!isObj(payload)) return null;
  if (payload.status === false || payload.status === 'false') return null;
  if (isObj(payload.error)) return null;
  const account = isObj(payload.account) ? (payload.account as AuthV3Account) : (payload as AuthV3Account);
  return text(account.uuid) ? account : null;
}

function extractAuthV3Error(payload: any): { code: string; message: string; details?: any } | null {
  if (!isObj(payload)) return null;
  const err = isObj(payload.error) ? payload.error : null;
  if (!err) return null;
  const code = text(err.code).toLowerCase() || 'auth_unavailable';
  return { code, message: text(err.message), details: err.details };
}

const MSG = {
  captcha: 'Não foi possível validar o hCaptcha. Tente novamente.',
  invalidCredentials: 'E-mail ou senha inválidos.',
  invalidLoginData: 'Dados inválidos. Confira o e-mail e a senha e tente novamente.',
  invalidRegisterData: 'Dados inválidos. Confira as informações digitadas.',
  registerExists: 'Este e-mail ou nome de usuário já está cadastrado.',
  registerDenied: 'Não foi possível criar a conta com estes dados. Verifique as informações e tente novamente.',
  forbidden: 'Acesso negado pelo servidor do Tomato.',
  rateLimited: 'Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.',
  locked:
    'Sua conta está temporariamente bloqueada. Tente novamente mais tarde ou redefina sua senha no site do Tomato Animes.',
  banned: 'Sua conta foi banida. Acesse o site do Tomato Animes para mais informações.',
  server: 'O servidor do Tomato está com problemas no momento. Tente novamente em instantes.',
  unavailable: 'O serviço de login do Tomato está indisponível no momento. Tente novamente em instantes.',
  sessionExpired: 'Sua sessão expirou. Entre novamente para continuar.',
  sessionRevoked: 'Sua sessão foi encerrada. Entre novamente para continuar.',
  accountDeleted: 'Sua conta foi excluída. Entre novamente para continuar.',
  signInRequired: 'Entre novamente para continuar.',
  loginFallback: 'Não foi possível entrar. Confira os dados e tente novamente.',
  registerFallback: 'Não foi possível criar a conta. Tente novamente.',
  googleFallback: 'Não foi possível entrar com o Google. Tente novamente.',
  authFallback: 'Não foi possível concluir a autenticação. Tente novamente.',
} as const;

export function authV3ErrorMessages() {
  return { ...MSG };
}

/**
 * Converte o envelope de erro v3 (`{ status: false, error: { code, message, details } }`)
 * ou apenas o status HTTP em uma mensagem amigável em pt-BR.
 *
 * Códigos de `AppError` relevantes para o chamador:
 * - `CAPTCHA`, `INVALID_CREDENTIALS`, `INVALID_DATA`, `EMAIL_EXISTS`, `RATE_LIMIT`,
 *   `ACCOUNT_LOCKED`, `BANNED`, `LOGIN`, `REGISTER`, `SERVER` (falhas de login/cadastro);
 * - `ACCESS_TOKEN_INVALID`: access token recusado, vale tentar refresh;
 * - `AUTH_RETRY`: refresh_token local recusado no login/cadastro (gerar outro e tentar de novo);
 * - `AUTH`: sessão/refresh definitivamente inválidos (precisa entrar novamente);
 * - `FORBIDDEN`: 403 sem código de sessão (não desloga na validação).
 */
export function mapAuthV3HttpError(
  operation: AuthV3Operation,
  status: number,
  payload: any,
  fallbackMessage?: string,
): AppError {
  const isLogin = operation === 'login';
  const isRegister = operation === 'register';
  const isGoogle = operation === 'google';
  const isSession = operation === 'session';
  const isRefresh = operation === 'refresh' || operation === 'migrate';
  const isAuthOp = isLogin || isRegister || isGoogle;

  const fallback =
    fallbackMessage ||
    (isLogin
      ? MSG.loginFallback
      : isRegister
        ? MSG.registerFallback
        : isGoogle
          ? MSG.googleFallback
          : isSession || isRefresh
            ? MSG.sessionExpired
            : MSG.authFallback);

  const info = extractAuthV3Error(payload);
  const code = info?.code ?? '';
  const detailsAccount =
    info && isObj(info.details) && isObj(info.details.account) ? info.details.account : null;
  if (detailsAccount && Number(detailsAccount.user_isbanned) === 1) {
    return new AppError(MSG.banned, 'BANNED');
  }

  switch (code) {
    case 'captcha_failed':
      if (isAuthOp || status === 422) return new AppError(MSG.captcha, 'CAPTCHA');
      break;
    case 'auth_rate_limited':
    case 'rate_limited':
      return new AppError(MSG.rateLimited, 'RATE_LIMIT');
    case 'account_locked':
      return new AppError(MSG.locked, 'ACCOUNT_LOCKED');
    case 'account_deleted':
      return new AppError(MSG.accountDeleted, 'AUTH');
    case 'session_revoked':
      return new AppError(MSG.sessionRevoked, 'AUTH');
    case 'sign_in_required':
      return new AppError(MSG.signInRequired, 'AUTH');
    case 'invalid_refresh_token':
      if (isLogin || isRegister) {
        return new AppError('Não foi possível iniciar a sessão com segurança. Tente novamente.', 'AUTH_RETRY');
      }
      return new AppError(MSG.sessionExpired, 'AUTH');
    case 'invalid_access_token':
    case 'access_token_expired':
      if (isSession) return new AppError(MSG.sessionExpired, 'ACCESS_TOKEN_INVALID');
      if (isLogin) return new AppError(MSG.invalidCredentials, 'INVALID_CREDENTIALS');
      return new AppError(MSG.sessionExpired, 'AUTH');
    case 'invalid_google_token':
      return new AppError(MSG.googleFallback, 'LOGIN');
    case 'validation_error':
      if (isRegister) return new AppError(MSG.invalidRegisterData, 'INVALID_DATA');
      if (isLogin) return new AppError(MSG.invalidLoginData, 'INVALID_DATA');
      if (isSession) return new AppError('O servidor recusou a validação da sessão.', 'HTTP');
      if (isRefresh) return new AppError(MSG.sessionExpired, 'AUTH');
      return new AppError(fallback, 'INVALID_DATA');
    case 'auth_unavailable':
      return new AppError(MSG.unavailable, 'SERVER');
  }

  if (status === 429) return new AppError(MSG.rateLimited, 'RATE_LIMIT');
  if (status === 423) return new AppError(MSG.locked, 'ACCOUNT_LOCKED');
  if (status >= 500) return new AppError(MSG.server, 'SERVER');

  if (status === 422) {
    if (isAuthOp) return new AppError(MSG.captcha, 'CAPTCHA');
    if (isRefresh) return new AppError(MSG.sessionExpired, 'AUTH');
    return new AppError('O servidor recusou a requisição de autenticação.', 'HTTP');
  }
  if (status === 400) {
    if (isRegister) return new AppError(MSG.invalidRegisterData, 'INVALID_DATA');
    if (isLogin) return new AppError(MSG.invalidLoginData, 'INVALID_DATA');
    if (isRefresh) return new AppError(MSG.sessionExpired, 'AUTH');
    return new AppError('O servidor recusou a requisição de autenticação.', 'HTTP');
  }
  if (status === 401) {
    if (isLogin) return new AppError(MSG.invalidCredentials, 'INVALID_CREDENTIALS');
    if (isRegister) return new AppError(MSG.registerFallback, 'REGISTER');
    if (isGoogle) return new AppError(MSG.googleFallback, 'LOGIN');
    if (isSession) return new AppError(MSG.sessionExpired, 'ACCESS_TOKEN_INVALID');
    return new AppError(MSG.sessionExpired, 'AUTH');
  }
  if (status === 403) {
    if (isRegister) return new AppError(MSG.registerDenied, 'REGISTER');
    if (isLogin || isGoogle) return new AppError(MSG.forbidden, 'FORBIDDEN');
    return new AppError(MSG.forbidden, 'FORBIDDEN');
  }
  if (status === 409) {
    if (isRegister) return new AppError(MSG.registerExists, 'EMAIL_EXISTS');
    if (isLogin) return new AppError(MSG.loginFallback, 'LOGIN');
    if (isRefresh) return new AppError(MSG.sessionExpired, 'AUTH');
    return new AppError('Não foi possível concluir a operação de autenticação.', 'CONFLICT');
  }

  if (status >= 200 && status < 300) {
    if (isLogin) return new AppError(MSG.loginFallback, 'LOGIN');
    if (isRegister) return new AppError(MSG.registerFallback, 'REGISTER');
    if (isGoogle) return new AppError(MSG.googleFallback, 'LOGIN');
    if (isSession) return new AppError('O servidor retornou uma sessão inválida.', 'HTTP');
    return new AppError(isRefresh ? MSG.sessionExpired : fallback, isRefresh ? 'AUTH' : 'LOGIN');
  }

  return new AppError(
    fallback,
    isLogin ? 'LOGIN' : isRegister ? 'REGISTER' : isAuthOp ? 'LOGIN' : 'AUTH',
  );
}
