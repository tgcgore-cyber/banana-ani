import { spawn as nodeSpawn } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import type { UpdateInstallState } from '../shared/types';
import {
  buildInstallerArgs,
  installerFileName,
  installerLogFileName,
  isNewerVersion,
  isSecureUpdateUrl,
  isSha256Hex,
  MAX_INSTALLER_BYTES,
  type UpdateManifest,
} from '../shared/version';

/** Tempo em que o app espera depois de baixar/verificar antes de chamar o instalador (dá tempo de a UI mostrar 100%). */
const DEFAULT_READY_DELAY_MS = 1400;
/**
 * Tempo entre o instalador confirmar que iniciou (evento "spawn") e o app
 * fechar: curto de propósito para o Banana Ani liberar os arquivos antes de o
 * Inno Setup começar a copiá-los (ele ainda repete a troca por até 4 s).
 */
const DEFAULT_QUIT_DELAY_MS = 150;
const DEFAULT_HEADER_TIMEOUT_MS = 20_000;
const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
const PROGRESS_INTERVAL_MS = 120;
/** Se uma instalação foi iniciada mas o app continua na versão antiga, não repete sozinho por este período. */
const ATTEMPT_COOLDOWN_MS = 2 * 60 * 60 * 1000;
const ATTEMPT_FILE = 'attempt.json';

export interface SpawnedInstaller {
  pid?: number;
  on(event: 'error', listener: (err: Error) => void): unknown;
  on(event: 'exit', listener: (code: number | null) => void): unknown;
  /** Emitido pelo Node quando o processo foi criado com sucesso (falhas emitem "error"). */
  on(event: 'spawn', listener: () => void): unknown;
  unref?: () => void;
}

export type SpawnInstaller = (
  file: string,
  args: string[],
  options: { cwd: string; detached: boolean; stdio: 'ignore'; windowsHide: boolean },
) => SpawnedInstaller;

export interface UpdateManagerOptions {
  currentVersion: string;
  tempDir: string;
  quitApp: () => void;
  fetchImpl?: typeof fetch;
  spawnInstaller?: SpawnInstaller;
  now?: () => number;
  onStateChange?: (state: UpdateInstallState) => void;
  maxInstallerBytes?: number;
  headerTimeoutMs?: number;
  idleTimeoutMs?: number;
  readyDelayMs?: number;
  quitDelayMs?: number;
}

const defaultSpawn: SpawnInstaller = (file, args, options) =>
  nodeSpawn(file, args, options) as unknown as SpawnedInstaller;

const defaultFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

function errorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return typeof err === 'string' && err ? err : 'erro desconhecido';
}

/**
 * Baixa, confere o SHA-256 e executa o instalador Inno Setup em modo silencioso,
 * fechando o app para que o instalador conclua e reabra a nova versão.
 * Não depende de APIs do Electron (recebe quit/spawn/fetch por injeção), o que
 * permite testar todo o fluxo com servidor HTTP local e sem instalar nada.
 */
export class UpdateManager {
  private readonly currentVersion: string;
  private readonly tempDir: string;
  private readonly quitApp: () => void;
  private readonly fetchImpl: typeof fetch;
  private readonly spawnInstaller: SpawnInstaller;
  private readonly now: () => number;
  private readonly onStateChange?: (state: UpdateInstallState) => void;
  private readonly maxInstallerBytes: number;
  private readonly headerTimeoutMs: number;
  private readonly idleTimeoutMs: number;
  private readonly readyDelayMs: number;
  private readonly quitDelayMs: number;

  private state: UpdateInstallState = { phase: 'idle', updatedAt: 0 };
  private activeVersion: string | null = null;
  private autoAttempted = new Set<string>();
  private abortController: AbortController | null = null;
  private abortReason: Error | null = null;
  private abortTimer: NodeJS.Timeout | null = null;
  private cancelSpawnWait: (() => void) | null = null;
  private timers = new Set<NodeJS.Timeout>();
  private waitResolvers = new Set<() => void>();
  private disposed = false;

  constructor(options: UpdateManagerOptions) {
    this.currentVersion = options.currentVersion;
    this.tempDir = options.tempDir;
    this.quitApp = options.quitApp;
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
    this.spawnInstaller = options.spawnInstaller ?? defaultSpawn;
    this.now = options.now ?? Date.now;
    this.onStateChange = options.onStateChange;
    this.maxInstallerBytes = options.maxInstallerBytes ?? MAX_INSTALLER_BYTES;
    this.headerTimeoutMs = options.headerTimeoutMs ?? DEFAULT_HEADER_TIMEOUT_MS;
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.readyDelayMs = options.readyDelayMs ?? DEFAULT_READY_DELAY_MS;
    this.quitDelayMs = options.quitDelayMs ?? DEFAULT_QUIT_DELAY_MS;
  }

  getState(): UpdateInstallState {
    return { ...this.state };
  }

  isRunning(): boolean {
    return this.activeVersion !== null;
  }

  /**
   * Dispara a atualização automaticamente (uma única tentativa por versão a cada
   * execução). Se uma tentativa anterior foi iniciada há pouco e o app continua
   * na versão antiga, não repete sozinho: devolve erro para o usuário decidir.
   */
  async maybeAutoInstall(manifest: UpdateManifest): Promise<UpdateInstallState> {
    const version = manifest.version;
    if (this.activeVersion) return this.getState();
    if (this.autoAttempted.has(version)) return this.getState();

    const previous = await this.readAttempt();
    if (previous && previous.version === version) {
      this.autoAttempted.add(version);
      const when = new Date(previous.at).toLocaleString('pt-BR');
      return this.fail(
        version,
        `A instalação de ${version} foi iniciada em ${when}, mas o Banana Ani continua na versão ${this.currentVersion}. Use “Tentar novamente” para baixar e instalar de novo.`,
      );
    }

    this.autoAttempted.add(version);
    return this.startDownload(manifest);
  }

  /** Inicia (ou reinicia) manualmente o download, a verificação e a instalação. */
  startManual(manifest: UpdateManifest): UpdateInstallState {
    if (this.activeVersion) return this.getState();
    return this.startDownload(manifest);
  }

  dispose(): void {
    this.disposed = true;
    try {
      this.cancelSpawnWait?.();
    } catch {
      /* ignore */
    }
    this.cancelSpawnWait = null;
    if (this.abortTimer) {
      clearTimeout(this.abortTimer);
      this.abortTimer = null;
    }
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const resolve of this.waitResolvers) resolve();
    this.waitResolvers.clear();
    try {
      this.abortController?.abort(new Error('Aplicativo encerrado.'));
    } catch {
      /* ignore */
    }
    this.abortController = null;
  }

  // ------------------------------------------------------------------ interno

  private setState(state: Omit<UpdateInstallState, 'updatedAt'>): UpdateInstallState {
    this.state = { ...state, updatedAt: this.now() };
    try {
      this.onStateChange?.(this.getState());
    } catch {
      /* observador não deve interromper a atualização */
    }
    return this.state;
  }

  private fail(version: string | undefined, error: string): UpdateInstallState {
    if (this.activeVersion && (!version || this.activeVersion === version)) this.activeVersion = null;
    return this.setState({ phase: 'error', version, error, message: error });
  }

  private attemptPath(): string {
    return path.join(this.tempDir, ATTEMPT_FILE);
  }

  private async readAttempt(): Promise<{ version: string; at: number } | null> {
    try {
      const raw = JSON.parse(await fsp.readFile(this.attemptPath(), 'utf8'));
      if (raw && typeof raw.version === 'string' && Number.isFinite(raw.at)) {
        const age = this.now() - Number(raw.at);
        if (age >= 0 && age < ATTEMPT_COOLDOWN_MS) return { version: raw.version, at: Number(raw.at) };
      }
    } catch {
      /* sem tentativa anterior */
    }
    return null;
  }

  private writeAttempt(version: string): void {
    try {
      fs.mkdirSync(this.tempDir, { recursive: true });
      fs.writeFileSync(this.attemptPath(), JSON.stringify({ version, at: this.now() }), 'utf8');
    } catch {
      /* o marcador é apenas uma proteção contra repetição; não impede a atualização */
    }
  }

  private removeAttempt(): void {
    try {
      fs.rmSync(this.attemptPath(), { force: true });
    } catch {
      /* ignore */
    }
  }

  private startDownload(manifest: UpdateManifest): UpdateInstallState {
    const version = String(manifest.version ?? '').trim();
    const url = String(manifest.url ?? '').trim();
    const sha256 = String(manifest.sha256 ?? '').trim().toLowerCase();
    if (!version || !isNewerVersion(version, this.currentVersion)) {
      return this.fail(version || undefined, 'A versão do manifesto não é mais nova que a versão instalada.');
    }
    if (!url || !sha256 || !isSha256Hex(sha256) || !isSecureUpdateUrl(url)) {
      return this.fail(version, 'O manifesto de atualização não tem um instalador válido (URL HTTPS e hash SHA-256).');
    }
    if (manifest.size !== undefined && (!Number.isInteger(manifest.size) || manifest.size <= 0 || manifest.size > this.maxInstallerBytes)) {
      return this.fail(version, 'O tamanho informado no manifesto é inválido.');
    }
    this.activeVersion = version;
    this.setState({
      phase: 'downloading',
      version,
      receivedBytes: 0,
      totalBytes: manifest.size ?? null,
      percent: manifest.size ? 0 : null,
      message: `Baixando a atualização ${version}...`,
    });
    void this.runDownload(version, url, sha256, manifest.size).catch((err) => {
      if (this.disposed) return;
      if (this.activeVersion === version) {
        this.fail(version, this.describeError(err));
      }
    });
    return this.getState();
  }

  private describeError(err: unknown): string {
    if (this.abortReason) {
      const message = this.abortReason.message;
      this.abortReason = null;
      return message;
    }
    return errorText(err);
  }

  private armAbort(ms: number, message: string): void {
    if (this.abortTimer) clearTimeout(this.abortTimer);
    this.abortReason = null;
    this.abortTimer = setTimeout(() => {
      this.abortTimer = null;
      const reason = new Error(message);
      this.abortReason = reason;
      this.abortController?.abort(reason);
    }, ms);
  }

  private clearAbortTimer(): void {
    if (this.abortTimer) {
      clearTimeout(this.abortTimer);
      this.abortTimer = null;
    }
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (ms <= 0 || this.disposed) {
        resolve();
        return;
      }
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        this.timers.delete(timer);
        this.waitResolvers.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, ms);
      this.timers.add(timer);
      this.waitResolvers.add(finish);
    });
  }

  private async runDownload(version: string, url: string, sha256: string, expectedSize?: number): Promise<void> {
    await fsp.rm(this.tempDir, { recursive: true, force: true });
    await fsp.mkdir(this.tempDir, { recursive: true });
    if (this.disposed) return;

    const finalPath = path.join(this.tempDir, installerFileName(version));
    const partPath = `${finalPath}.part`;
    const logPath = path.join(this.tempDir, installerLogFileName(version));
    const controller = new AbortController();
    this.abortController = controller;
    this.abortReason = null;
    const hasher = createHash('sha256');
    let wrotePart = false;

    try {
      this.armAbort(this.headerTimeoutMs, 'O servidor de atualização demorou para responder.');
      const res = await this.fetchImpl(url, {
        method: 'GET',
        redirect: 'follow',
        headers: { Accept: 'application/octet-stream', 'User-Agent': `BananaAni/${this.currentVersion}` },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`O servidor de download respondeu ${res.status}.`);
      // Redirecionamentos também precisam continuar em HTTPS (ou loopback de teste).
      const finalUrl = res.url || url;
      if (!isSecureUpdateUrl(finalUrl)) throw new Error('O download foi redirecionado para um endereço inseguro.');
      if (!res.body) throw new Error('O servidor de download não enviou o instalador.');

      const encoding = (res.headers.get('content-encoding') || '').trim().toLowerCase();
      const lengthHeader = Number(res.headers.get('content-length'));
      const declaredLength = Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : null;
      if (declaredLength !== null && declaredLength > this.maxInstallerBytes) {
        throw new Error('O instalador oferecido é maior que o limite permitido.');
      }
      if (declaredLength !== null && (!encoding || encoding === 'identity') && expectedSize && declaredLength !== expectedSize) {
        throw new Error(`O servidor oferece um arquivo de ${declaredLength} bytes, diferente do tamanho informado no manifesto (${expectedSize}).`);
      }
      const totalBytes = expectedSize ?? declaredLength;

      const out = fs.createWriteStream(partPath, { flags: 'w' });
      wrotePart = true;
      const outDone = finished(out);
      outDone.catch(() => undefined);
      let received = 0;
      let lastProgressAt = 0;
      try {
        this.armAbort(this.idleTimeoutMs, 'O download da atualização parou de responder.');
        for await (const raw of res.body as unknown as AsyncIterable<Uint8Array>) {
          if (this.disposed) return;
          const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
          received += chunk.length;
          if (received > this.maxInstallerBytes) {
            throw new Error('O instalador baixado excede o tamanho máximo permitido.');
          }
          hasher.update(chunk);
          if (!out.write(chunk)) await new Promise<void>((resolve) => out.once('drain', () => resolve()));
          const at = this.now();
          if (at - lastProgressAt >= PROGRESS_INTERVAL_MS) {
            lastProgressAt = at;
            this.setState({
              phase: 'downloading',
              version,
              receivedBytes: received,
              totalBytes: totalBytes ?? null,
              percent: totalBytes ? Math.min(99, Math.floor((received / totalBytes) * 100)) : null,
              message: `Baixando a atualização ${version}...`,
            });
          }
        }
        out.end();
        await outDone;
      } catch (err) {
        out.destroy();
        await outDone.catch(() => undefined);
        throw err;
      }
      this.clearAbortTimer();
      if (this.disposed) return;

      this.setState({
        phase: 'verifying',
        version,
        receivedBytes: received,
        totalBytes: totalBytes ?? received,
        percent: totalBytes ? 100 : null,
        message: `Verificando a integridade da atualização ${version}...`,
      });

      if (expectedSize !== undefined && received !== expectedSize) {
        throw new Error(`O instalador baixado tem ${received} bytes, mas o manifesto informa ${expectedSize}.`);
      }
      const digest = hasher.digest();
      const expected = Buffer.from(sha256, 'hex');
      if (digest.length !== expected.length || !timingSafeEqual(digest, expected)) {
        throw new Error('O instalador baixado não corresponde ao hash SHA-256 do manifesto. O download foi descartado.');
      }
      await fsp.rename(partPath, finalPath);
      wrotePart = false;

      this.setState({
        phase: 'ready',
        version,
        receivedBytes: received,
        totalBytes: received,
        percent: 100,
        message: `Atualização ${version} baixada e verificada. Reiniciando para instalar...`,
      });
      await this.wait(this.readyDelayMs);
      if (this.disposed) return;

      this.setState({
        phase: 'installing',
        version,
        receivedBytes: received,
        totalBytes: received,
        percent: 100,
        message: `Instalando o Banana Ani ${version} e reiniciando...`,
      });
      this.writeAttempt(version);
      const args = buildInstallerArgs({ logPath });
      let spawnError: Error | null = null;
      let child: SpawnedInstaller;
      try {
        child = this.spawnInstaller(finalPath, args, { cwd: this.tempDir, detached: true, stdio: 'ignore', windowsHide: false });
      } catch (err) {
        this.removeAttempt();
        throw new Error(`Não foi possível iniciar o instalador: ${errorText(err)}`);
      }
      // Só fecha o app depois que o Node confirma que o instalador realmente
      // iniciou ("spawn"). Falhas assíncronas ("error" ou saída não-zero antes
      // do evento "spawn") mantêm o app aberto e mostram o erro na interface.
      const outcome = await new Promise<'spawned' | 'error' | 'disposed'>((resolve) => {
        let settled = false;
        const finish = (value: 'spawned' | 'error' | 'disposed'): void => {
          if (settled) return;
          settled = true;
          if (this.cancelSpawnWait === cancel) this.cancelSpawnWait = null;
          resolve(value);
        };
        const cancel = (): void => finish('disposed');
        this.cancelSpawnWait = cancel;
        if (this.disposed) {
          finish('disposed');
          return;
        }
        try {
          child.on('spawn', () => finish('spawned'));
          child.on('error', (err) => {
            spawnError = err instanceof Error ? err : new Error(String(err));
            finish('error');
          });
          child.on('exit', (code) => {
            if (typeof code === 'number' && code !== 0 && code !== 3010) {
              spawnError = new Error(`O instalador terminou com código ${code}.`);
              finish('error');
            }
          });
        } catch (err) {
          spawnError = err instanceof Error ? err : new Error(String(err));
          finish('error');
        }
      });
      this.cancelSpawnWait = null;
      if (this.disposed || outcome === 'disposed') return;
      if (outcome === 'error' || spawnError) {
        this.removeAttempt();
        throw new Error(`Não foi possível iniciar o instalador: ${errorText(spawnError)}`);
      }
      await this.wait(this.quitDelayMs);
      if (this.disposed) return;
      if (spawnError) {
        this.removeAttempt();
        throw new Error(`Não foi possível iniciar o instalador: ${errorText(spawnError)}`);
      }
      try {
        child.unref?.();
      } catch {
        /* ignore */
      }
      this.activeVersion = null;
      this.quitApp();
    } finally {
      this.clearAbortTimer();
      if (this.abortController === controller) this.abortController = null;
      if (wrotePart) {
        await fsp.rm(partPath, { force: true }).catch(() => undefined);
      }
    }
  }
}
