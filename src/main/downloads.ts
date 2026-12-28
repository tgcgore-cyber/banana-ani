import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { DownloadItem, DownloadStatus, StreamInfo, StreamQuality } from '../shared/types';
import { APP_VERSION } from '../shared/defaults';
import type { Db, StoredDownload } from './db';
import { dataDir } from './paths';

const DOWNLOAD_USER_AGENT = `BananaAni/${APP_VERSION} (Windows; downloads offline)`;
const PROGRESS_INTERVAL_MS = 350;
const HEADER_TIMEOUT_MS = 30000;
const KNOWN_EXTS = new Set(['.ts', '.m4s', '.mp4', '.aac', '.mp3', '.key', '.vtt', '.webm', '.m4a', '.m4v', '.cmfv', '.cmfa']);

export interface DownloadMeta {
  /** StreamInfo original (com todas as qualidades e metadados do episódio). */
  stream: StreamInfo;
  /** Qualidade escolhida para o download (contém a URL remota). */
  quality: StreamQuality;
}

export function downloadsRoot(): string {
  return path.join(dataDir(), 'downloads');
}

export function downloadDirName(episodeId: string): string {
  return crypto.createHash('sha256').update(String(episodeId)).digest('hex').slice(0, 24);
}

export function toDownloadItem(stored: StoredDownload): DownloadItem {
  return {
    episodeId: stored.episodeId,
    animeId: stored.animeId,
    animeTitle: stored.animeTitle,
    animeCover: stored.animeCover,
    episodeNumber: stored.episodeNumber,
    episodeTitle: stored.episodeTitle,
    seasonId: stored.seasonId,
    seasonName: stored.seasonName,
    thumbnail: stored.thumbnail,
    qualityId: stored.qualityId,
    qualityLabel: stored.qualityLabel,
    qualityHeight: stored.qualityHeight,
    kind: stored.kind,
    status: stored.status,
    progress: stored.progress,
    receivedBytes: stored.receivedBytes,
    totalBytes: stored.totalBytes,
    error: stored.error,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

export function parseDownloadMeta(raw: string): DownloadMeta {
  let parsed: any;
  try {
    parsed = JSON.parse(String(raw || '{}'));
  } catch {
    throw new Error('Metadados do download corrompidos.');
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.stream || !parsed.quality || typeof parsed.quality.url !== 'string') {
    throw new Error('Metadados do download incompletos.');
  }
  return parsed as DownloadMeta;
}

function resourceExt(url: string, fallback: string): string {
  try {
    const p = new URL(url).pathname;
    const m = /\.([a-zA-Z0-9]{1,6})$/.exec(p);
    if (m) {
      const ext = `.${m[1].toLowerCase()}`;
      if (KNOWN_EXTS.has(ext)) return ext;
    }
  } catch {
    /* usa fallback */
  }
  return fallback;
}

function errorText(err: unknown): string {
  if (err instanceof Error) {
    const msg = err.message || '';
    if (/abort/i.test(err.name) || /abort/i.test(msg)) return 'Download cancelado.';
    return msg || 'Falha no download.';
  }
  return 'Falha no download.';
}

interface OpenedRequest {
  res: Response;
  done: () => void;
}

/**
 * Fila sequencial de downloads offline de episódios.
 * Cada item fica em dataDir()/downloads/<hash> e o estado é persistido no SQLite.
 */
export class DownloadManager {
  private queue: string[] = [];
  private active: string | null = null;
  private controllers = new Map<string, AbortController>();
  private cancelled = new Set<string>();
  private disposed = false;

  constructor(
    private db: Db,
    private onChange: (items: DownloadItem[]) => void,
  ) {
    // Downloads que estavam em andamento quando o app fechou viram erro (podem ser repetidos).
    try {
      this.db.markInterruptedDownloads();
    } catch {
      /* ignore */
    }
  }

  items(): DownloadItem[] {
    return this.db.getDownloads().map(toDownloadItem);
  }

  dirFor(record: StoredDownload): string {
    const root = downloadsRoot();
    return path.isAbsolute(record.dir) ? record.dir : path.join(root, record.dir);
  }

  /** Coloca um download já salvo no banco (status queued) na fila. */
  enqueue(episodeId: string): void {
    const id = String(episodeId || '');
    if (!id || this.disposed) return;
    const record = this.db.getDownload(id);
    if (!record || record.status !== 'queued') return;
    if (this.active === id || this.queue.includes(id)) return;
    this.cancelled.delete(id);
    this.queue.push(id);
    this.emitNow();
    void this.pump();
  }

  /** Cancela/remove um download: aborta, apaga os arquivos e a linha do banco. */
  remove(episodeId: string): void {
    const id = String(episodeId || '');
    if (!id) return;
    const idx = this.queue.indexOf(id);
    if (idx >= 0) this.queue.splice(idx, 1);
    const controller = this.controllers.get(id);
    if (controller) {
      this.cancelled.add(id);
      controller.abort();
    }
    const record = this.db.getDownload(id);
    if (record) {
      try {
        fs.rmSync(this.dirFor(record), { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
    this.db.removeDownload(id);
    this.emitNow();
  }

  dispose(): void {
    this.disposed = true;
    this.queue = [];
    for (const controller of this.controllers.values()) {
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    }
    this.controllers.clear();
  }

  private emitNow(): void {
    try {
      this.onChange(this.items());
    } catch {
      /* ignore */
    }
  }

  private async pump(): Promise<void> {
    if (this.active || this.disposed) return;
    while (!this.active && !this.disposed && this.queue.length) {
      const id = this.queue.shift() as string;
      if (this.cancelled.has(id)) continue;
      const record = this.db.getDownload(id);
      if (!record || record.status !== 'queued') continue;
      this.active = id;
      const controller = new AbortController();
      this.controllers.set(id, controller);
      try {
        await this.runRecord(record, controller.signal);
      } finally {
        this.controllers.delete(id);
        this.cancelled.delete(id);
        if (this.active === id) this.active = null;
      }
    }
  }

  private async openRequest(url: string, parent: AbortSignal): Promise<OpenedRequest> {
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = (): void => controller.abort();
    if (parent.aborted) controller.abort();
    else parent.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, HEADER_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': DOWNLOAD_USER_AGENT, Accept: '*/*' },
        redirect: 'follow',
        signal: controller.signal,
      });
      return {
        res,
        done: () => {
          parent.removeEventListener('abort', onAbort);
        },
      };
    } catch (err) {
      parent.removeEventListener('abort', onAbort);
      if (timedOut) throw new Error('O servidor demorou para responder.');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  private async streamToFile(
    res: Response,
    file: string,
    signal: AbortSignal,
    onBytes: (n: number) => void,
  ): Promise<number> {
    if (!res.body) throw new Error('O servidor não enviou o conteúdo.');
    let bytes = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        if (signal.aborted) {
          callback(new Error('Download cancelado.'));
          return;
        }
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buf.length;
        onBytes(buf.length);
        callback(null, buf);
      },
    });
    await pipeline(
      Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream),
      counter,
      fs.createWriteStream(file),
      { signal },
    );
    return bytes;
  }

  private async downloadHls(
    playlistUrl: string,
    dir: string,
    signal: AbortSignal,
    hooks: { bytes: (n: number) => void; fraction: (value: number) => void },
  ): Promise<void> {
    const downloaded = new Map<string, string>();
    let resourceCounter = 0;

    const fetchPlaylist = async (url: string): Promise<{ text: string; url: string }> => {
      const req = await this.openRequest(url, signal);
      try {
        if (!req.res.ok) throw new Error(`O servidor respondeu ${req.res.status}.`);
        const text = await req.res.text();
        hooks.bytes(Buffer.byteLength(text));
        return { text, url: req.res.url || url };
      } finally {
        req.done();
      }
    };

    const downloadResource = async (absoluteUrl: string, fallbackExt: string): Promise<string> => {
      const cached = downloaded.get(absoluteUrl);
      if (cached) return cached;
      const req = await this.openRequest(absoluteUrl, signal);
      try {
        if (!req.res.ok) throw new Error(`O servidor respondeu ${req.res.status}.`);
        const ext = resourceExt(absoluteUrl, fallbackExt);
        resourceCounter += 1;
        const prefix = fallbackExt === '.key' ? 'key' : fallbackExt === '.mp4' ? 'map' : 'seg';
        const name = `${prefix}-${resourceCounter}${ext}`;
        const file = path.join(dir, name);
        await this.streamToFile(req.res, file, signal, (n) => hooks.bytes(n));
        downloaded.set(absoluteUrl, name);
        return name;
      } finally {
        req.done();
      }
    };

    let playlist = await fetchPlaylist(playlistUrl);
    let text = playlist.text;
    let baseUrl = playlist.url;

    if (/#EXT-X-STREAM-INF/i.test(text)) {
      const lines = text.split(/\r?\n/);
      let best: { url: string; bandwidth: number } | null = null;
      for (let i = 0; i < lines.length; i += 1) {
        if (!/^#EXT-X-STREAM-INF/i.test(lines[i].trim())) continue;
        const next = lines.slice(i + 1).find((l) => l.trim() && !l.trim().startsWith('#'));
        if (!next) continue;
        const bw = /BANDWIDTH=(\d+)/i.exec(lines[i]);
        const bandwidth = bw ? Number(bw[1]) || 0 : 0;
        const variantUrl = new URL(next.trim(), baseUrl).toString();
        if (!best || bandwidth > best.bandwidth) best = { url: variantUrl, bandwidth };
      }
      if (!best) throw new Error('Playlist HLS sem variantes válidas.');
      playlist = await fetchPlaylist(best.url);
      text = playlist.text;
      baseUrl = playlist.url;
    }

    const rawLines = text.split(/\r?\n/);
    const totalSegments = rawLines.filter((l) => l.trim() && !l.trim().startsWith('#')).length;
    let doneSegments = 0;
    const outLines: string[] = [];

    for (const raw of rawLines) {
      const line = raw.trim();
      if (!line) {
        outLines.push(raw);
        continue;
      }
      if (line.startsWith('#')) {
        if (/URI="/i.test(line)) {
          const re = /URI="([^"]+)"/gi;
          let rewritten = '';
          let lastIndex = 0;
          let match: RegExpExecArray | null;
          const isKey = /^#EXT-X-KEY/i.test(line);
          while ((match = re.exec(line))) {
            rewritten += line.slice(lastIndex, match.index);
            const absolute = new URL(match[1], baseUrl).toString();
            const localName = await downloadResource(absolute, isKey ? '.key' : '.mp4');
            rewritten += `URI="${localName}"`;
            lastIndex = match.index + match[0].length;
          }
          rewritten += line.slice(lastIndex);
          outLines.push(rewritten);
        } else {
          outLines.push(raw);
        }
        continue;
      }
      const absolute = new URL(line, baseUrl).toString();
      const localName = await downloadResource(absolute, '.ts');
      outLines.push(localName);
      doneSegments += 1;
      hooks.fraction(totalSegments > 0 ? Math.min(0.99, doneSegments / totalSegments) : 0.99);
    }

    const rewrittenText = outLines.join('\n');
    fs.writeFileSync(path.join(dir, 'index.m3u8'), rewrittenText, 'utf8');
    hooks.bytes(Buffer.byteLength(rewrittenText));
  }

  private async runRecord(record: StoredDownload, signal: AbortSignal): Promise<void> {
    const id = record.episodeId;
    const meta = (() => {
      try {
        return parseDownloadMeta(record.meta);
      } catch {
        return null;
      }
    })();
    const dir = this.dirFor(record);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
    } catch (err: any) {
      this.db.updateDownload(id, {
        status: 'error',
        error: `Não foi possível preparar a pasta de download: ${err?.message ?? 'erro de disco'}.`,
        updatedAt: Date.now(),
      });
      this.emitNow();
      return;
    }

    let progress = 0;
    let received = 0;
    let total: number | null = null;
    let lastFlush = 0;

    const flush = (force = false): void => {
      if (signal.aborted || this.cancelled.has(id) || this.disposed) return;
      const now = Date.now();
      if (!force && now - lastFlush < PROGRESS_INTERVAL_MS) return;
      lastFlush = now;
      this.db.updateDownload(id, {
        status: 'downloading',
        progress: Math.min(99.5, Math.max(0, progress)),
        receivedBytes: received,
        totalBytes: total,
        error: undefined,
        updatedAt: now,
      });
      this.emitNow();
    };

    this.db.updateDownload(id, {
      status: 'downloading',
      progress: 0,
      receivedBytes: 0,
      totalBytes: null,
      error: undefined,
      updatedAt: Date.now(),
    });
    this.emitNow();

    try {
      if (!meta) throw new Error('Metadados do download inválidos.');
      const quality = meta.quality;
      if (!quality?.url) throw new Error('Qualidade indisponível para download.');
      if (record.kind === 'mp4') {
        const req = await this.openRequest(quality.url, signal);
        try {
          if (!req.res.ok) throw new Error(`O servidor respondeu ${req.res.status}.`);
          const len = Number(req.res.headers.get('content-length'));
          total = Number.isFinite(len) && len > 0 ? len : null;
          const part = path.join(dir, 'video.mp4.part');
          const finalFile = path.join(dir, 'video.mp4');
          await this.streamToFile(req.res, part, signal, (n) => {
            received += n;
            progress = total && total > 0 ? (received / total) * 100 : 0;
            flush();
          });
          fs.renameSync(part, finalFile);
        } finally {
          req.done();
        }
      } else if (record.kind === 'hls') {
        await this.downloadHls(quality.url, dir, signal, {
          bytes: (n) => {
            received += n;
            flush();
          },
          fraction: (value) => {
            progress = value * 100;
            flush();
          },
        });
      } else {
        throw new Error('Formato de download não suportado.');
      }

      if (signal.aborted || this.cancelled.has(id) || this.disposed) return;
      this.db.updateDownload(id, {
        status: 'completed',
        progress: 100,
        receivedBytes: received,
        totalBytes: total ?? received,
        error: undefined,
        updatedAt: Date.now(),
      });
      this.emitNow();
    } catch (err) {
      if (signal.aborted || this.cancelled.has(id) || this.disposed) return;
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
      this.db.updateDownload(id, {
        status: 'error',
        error: errorText(err),
        updatedAt: Date.now(),
      });
      this.emitNow();
    }
  }
}

export type { DownloadStatus };
