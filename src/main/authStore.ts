import fs from 'node:fs';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import type { Profile } from '../shared/types';
import { dataDir } from './paths';

export type AuthVersion = 'v3' | 'legacy';

interface StoredSecret {
  data: string;
  encrypted: boolean;
}

interface StoredSession {
  mode: 'live';
  /** 3 = sessão v3 (access token + refresh token + session_id); ausente em sessões antigas. */
  version?: number;
  token?: StoredSecret;
  refreshToken?: StoredSecret;
  sessionId?: string;
  expiresAt?: number;
  deviceModel?: string;
  profile?: Profile;
}

/** Metadados opcionais da sessão v3 (segredos são criptografados pelo safeStorage). */
export interface AuthMeta {
  refreshToken?: string | null;
  sessionId?: string | null;
  expiresAt?: number | null;
  deviceModel?: string | null;
}

export interface SessionState {
  mode: 'live' | 'none';
  token: string | null;
  profile: Profile | null;
  version: AuthVersion | null;
  refreshToken: string | null;
  sessionId: string | null;
  expiresAt: number | null;
  deviceModel: string | null;
}

function emptySession(): SessionState {
  return {
    mode: 'none',
    token: null,
    profile: null,
    version: null,
    refreshToken: null,
    sessionId: null,
    expiresAt: null,
    deviceModel: null,
  };
}

function cleanString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function cleanNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

export class AuthStore {
  private file: string;

  constructor() {
    this.file = path.join(dataDir(), 'session.json');
  }

  private static readSecret(secret: StoredSecret | undefined): { present: boolean; value: string | null } {
    if (!secret || typeof secret.data !== 'string' || !secret.data) return { present: false, value: null };
    try {
      if (secret.encrypted) {
        if (!safeStorage.isEncryptionAvailable()) return { present: true, value: null };
        const value = safeStorage.decryptString(Buffer.from(secret.data, 'base64'));
        return { present: true, value: value || null };
      }
      const value = Buffer.from(secret.data, 'base64').toString('utf8');
      return { present: true, value: value || null };
    } catch {
      return { present: true, value: null };
    }
  }

  load(): SessionState {
    // Gancho exclusivo para testes automatizados (nunca ativo no app empacotado).
    if (!app.isPackaged && process.env.BANANAANI_USER_DATA && process.env.BANANAANI_TEST_SESSION) {
      try {
        const seeded = JSON.parse(process.env.BANANAANI_TEST_SESSION) as Partial<SessionState> & {
          token?: string;
          profile?: Profile;
        };
        if (seeded.token) {
          const refreshToken = cleanString(seeded.refreshToken);
          const sessionId = cleanString(seeded.sessionId);
          const expiresAt = cleanNumber(seeded.expiresAt);
          const deviceModel = cleanString(seeded.deviceModel);
          const isV3 = seeded.version === 'v3' || !!refreshToken || !!sessionId;
          return {
            mode: 'live',
            token: seeded.token,
            profile: seeded.profile ?? { id: 'live', name: 'Usuário' },
            version: isV3 ? 'v3' : 'legacy',
            refreshToken,
            sessionId,
            expiresAt,
            deviceModel,
          };
        }
      } catch (err) {
        console.warn('[auth] BANANAANI_TEST_SESSION inválido:', err);
      }
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as StoredSession;
      if (!raw || raw.mode !== 'live') return emptySession();
      const token = AuthStore.readSecret(raw.token);
      if (!token.present || !token.value) return emptySession();
      const refresh = AuthStore.readSecret(raw.refreshToken);
      const isV3 = raw.version === 3 || !!raw.refreshToken || !!raw.sessionId;
      return {
        mode: 'live',
        token: token.value,
        profile: raw.profile ?? { id: 'live', name: 'Usuário' },
        version: isV3 ? 'v3' : 'legacy',
        refreshToken: isV3 ? refresh.value : null,
        sessionId: isV3 ? cleanString(raw.sessionId) : null,
        expiresAt: isV3 ? cleanNumber(raw.expiresAt) : null,
        deviceModel: isV3 ? cleanString(raw.deviceModel) : null,
      };
    } catch {
      return emptySession();
    }
  }

  saveLive(token: string, profile: Profile, meta?: AuthMeta | null): void {
    try {
      const encrypted = safeStorage.isEncryptionAvailable();
      const seal = (value: string): StoredSecret => {
        const data = encrypted
          ? safeStorage.encryptString(value).toString('base64')
          : Buffer.from(value, 'utf8').toString('base64');
        return { data, encrypted };
      };
      const payload: StoredSession = {
        mode: 'live',
        token: seal(token),
        profile,
      };
      const refreshToken = cleanString(meta?.refreshToken);
      if (refreshToken) {
        payload.version = 3;
        payload.refreshToken = seal(refreshToken);
        const sessionId = cleanString(meta?.sessionId);
        if (sessionId) payload.sessionId = sessionId;
        const expiresAt = cleanNumber(meta?.expiresAt);
        if (expiresAt) payload.expiresAt = expiresAt;
        const deviceModel = cleanString(meta?.deviceModel);
        if (deviceModel) payload.deviceModel = deviceModel;
      }
      fs.mkdirSync(dataDir(), { recursive: true });
      fs.writeFileSync(this.file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    } catch (err) {
      console.warn('[auth] não foi possível salvar a sessão:', err);
    }
  }

  clear(): void {
    try {
      fs.rmSync(this.file, { force: true });
    } catch {
      /* ignore */
    }
  }
}
