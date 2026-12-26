import fs from 'node:fs';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import type { Profile } from '../shared/types';
import { dataDir } from './paths';

interface StoredSession {
  mode: 'live';
  token?: { data: string; encrypted: boolean };
  profile?: Profile;
}

export interface SessionState {
  mode: 'live' | 'none';
  token: string | null;
  profile: Profile | null;
}

export class AuthStore {
  private file: string;

  constructor() {
    this.file = path.join(dataDir(), 'session.json');
  }

  load(): SessionState {
    // Gancho exclusivo para testes automatizados (nunca ativo no app empacotado).
    if (!app.isPackaged && process.env.BANANAANI_USER_DATA && process.env.BANANAANI_TEST_SESSION) {
      try {
        const seeded = JSON.parse(process.env.BANANAANI_TEST_SESSION) as { token?: string; profile?: Profile };
        if (seeded.token) {
          return {
            mode: 'live',
            token: seeded.token,
            profile: seeded.profile ?? { id: 'live', name: 'Usuário' },
          };
        }
      } catch (err) {
        console.warn('[auth] BANANAANI_TEST_SESSION inválido:', err);
      }
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as StoredSession;
      if (!raw || raw.mode !== 'live' || !raw.token?.data) return { mode: 'none', token: null, profile: null };
      let token: string;
      if (raw.token.encrypted) {
        if (!safeStorage.isEncryptionAvailable()) return { mode: 'none', token: null, profile: null };
        token = safeStorage.decryptString(Buffer.from(raw.token.data, 'base64'));
      } else {
        token = Buffer.from(raw.token.data, 'base64').toString('utf8');
      }
      if (!token) return { mode: 'none', token: null, profile: null };
      return { mode: 'live', token, profile: raw.profile ?? { id: 'live', name: 'Usuário' } };
    } catch {
      return { mode: 'none', token: null, profile: null };
    }
  }

  saveLive(token: string, profile: Profile): void {
    const encrypted = safeStorage.isEncryptionAvailable();
    const data = encrypted
      ? safeStorage.encryptString(token).toString('base64')
      : Buffer.from(token, 'utf8').toString('base64');
    const payload: StoredSession = {
      mode: 'live',
      token: { data, encrypted },
      profile,
    };
    try {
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
