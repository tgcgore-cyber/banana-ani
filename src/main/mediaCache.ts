import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { dataDir } from './paths';
import { APP_VERSION } from '../shared/defaults';

const PAGE_USER_AGENT = `BananaAni/${APP_VERSION} (Windows; leitor de mangas)`;
const MAX_PAGE_BYTES = 30 * 1024 * 1024;

export function mangaPageCacheDir(): string {
  return path.join(dataDir(), 'manga-pages');
}

function cacheKey(url: string): string {
  return crypto.createHash('sha256').update(String(url)).digest('hex');
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function sniffImageType(buffer: Buffer): string {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return 'application/octet-stream';
}

function normalizeContentType(header: string | null, buffer: Buffer): string {
  const ct = (header ?? '').split(';')[0].trim().toLowerCase();
  if (ct.startsWith('image/')) return ct;
  return sniffImageType(buffer);
}

export interface CachedPage {
  file: string;
  contentType: string;
}

/** Devolve o arquivo em cache para a URL, se existir. */
export function getCachedPage(url: string): CachedPage | null {
  const u = String(url ?? '').trim();
  if (!isHttpUrl(u)) return null;
  const dir = mangaPageCacheDir();
  const base = path.join(dir, cacheKey(u));
  try {
    if (!fs.existsSync(base)) return null;
    const ctFile = `${base}.ct`;
    const contentType = fs.existsSync(ctFile) ? fs.readFileSync(ctFile, 'utf8').trim() : '';
    return { file: base, contentType: contentType || 'image/jpeg' };
  } catch {
    return null;
  }
}

/** Baixa a página e guarda no cache local; devolve o conteúdo e o tipo MIME. */
export async function fetchPageToCache(url: string, timeoutMs = 20000): Promise<{ buffer: Buffer; contentType: string }> {
  const u = String(url ?? '').trim();
  if (!isHttpUrl(u)) throw new Error('URL de página inválida.');
  const cached = getCachedPage(u);
  if (cached) {
    try {
      return { buffer: fs.readFileSync(cached.file), contentType: cached.contentType };
    } catch {
      /* recarrega abaixo */
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    // Sem Referer: muitas fontes (MangaDex etc.) bloqueiam hotlink por cabeçalho de origem.
    res = await fetch(u, {
      headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8', 'User-Agent': PAGE_USER_AGENT },
      redirect: 'follow',
      signal: controller.signal,
    });
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'tempo esgotado' : 'falha de rede';
    throw new Error(`Não foi possível baixar a página (${reason}).`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`A fonte da página respondeu ${res.status}.`);
  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (!buffer.length) throw new Error('A página veio vazia.');
  if (buffer.length > MAX_PAGE_BYTES) throw new Error('A página é grande demais para o cache local.');
  const contentType = normalizeContentType(res.headers.get('content-type'), buffer);
  try {
    const dir = mangaPageCacheDir();
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, cacheKey(u));
    fs.writeFileSync(`${base}.tmp`, buffer);
    fs.renameSync(`${base}.tmp`, base);
    fs.writeFileSync(`${base}.ct`, contentType, 'utf8');
  } catch {
    /* cache em disco é opcional; a imagem ainda é exibida */
  }
  return { buffer, contentType };
}

/** Pré-carrega páginas (ex.: próximas do capítulo) para o cache local. */
export async function prefetchMangaPages(urls: string[], limit = 6): Promise<number> {
  const unique: string[] = [];
  for (const raw of Array.isArray(urls) ? urls : []) {
    const u = String(raw ?? '').trim();
    if (isHttpUrl(u) && !unique.includes(u)) unique.push(u);
  }
  let available = 0;
  let downloaded = 0;
  const maxDownload = Math.max(1, Math.min(12, Number(limit) || 6));
  for (const url of unique) {
    if (available >= maxDownload + 4) break;
    if (getCachedPage(url)) {
      available += 1;
      continue;
    }
    if (downloaded >= maxDownload) continue;
    downloaded += 1;
    try {
      await fetchPageToCache(url, 15000);
      available += 1;
    } catch {
      /* tenta as próximas */
    }
  }
  return available;
}

export function clearMangaPageCache(): void {
  try {
    fs.rmSync(mangaPageCacheDir(), { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

export interface OfflineMediaLocation {
  /** Pasta absoluta com os arquivos baixados. */
  dir: string;
  kind: 'mp4' | 'hls';
}

export type OfflineMediaResolver = (episodeId: string) => OfflineMediaLocation | null;

function offlineMime(file: string): string {
  const ext = path.extname(file).toLowerCase();
  switch (ext) {
    case '.m3u8':
      return 'application/vnd.apple.mpegurl';
    case '.ts':
      return 'video/mp2t';
    case '.mp4':
    case '.m4s':
    case '.m4v':
    case '.cmfv':
      return 'video/mp4';
    case '.aac':
      return 'audio/aac';
    case '.m4a':
    case '.cmfa':
      return 'audio/mp4';
    case '.mp3':
      return 'audio/mpeg';
    case '.vtt':
      return 'text/vtt; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

/** Serve um arquivo local com suporte a Range (vídeo/segmentos HLS offline). */
function serveLocalFile(request: Request, file: string, contentType: string): Response {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    return new Response('', { status: 404, headers: { 'access-control-allow-origin': '*' } });
  }
  if (!stat.isFile()) return new Response('', { status: 404, headers: { 'access-control-allow-origin': '*' } });
  const total = stat.size;
  const headers = new Headers({
    'content-type': contentType,
    'accept-ranges': 'bytes',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  const rangeHeader = request.headers.get('range');
  let start = 0;
  let end = total > 0 ? total - 1 : 0;
  let status = 200;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (match) {
      if (match[1] === '' && match[2] !== '') {
        const suffix = Number(match[2]);
        start = Math.max(0, total - suffix);
      } else {
        start = match[1] === '' ? 0 : Number(match[1]);
        if (match[2] !== '') end = Math.min(total - 1, Number(match[2]));
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) {
        return new Response('', {
          status: 416,
          headers: {
            'content-range': `bytes */${total}`,
            'accept-ranges': 'bytes',
            'access-control-allow-origin': '*',
          },
        });
      }
      status = 206;
      headers.set('content-range', `bytes ${start}-${end}/${total}`);
    }
  }
  const length = total === 0 ? 0 : end - start + 1;
  headers.set('content-length', String(length));
  if (request.method === 'HEAD' || total === 0) return new Response(null, { status, headers });
  const stream = fs.createReadStream(file, { start, end });
  return new Response(Readable.toWeb(stream) as any, { status, headers });
}

/**
 * Handler do protocolo banana-media://.
 * - banana-media://page/?u=...  → páginas de mangá com cache local
 * - banana-media://offline/<episodeId> → vídeo MP4 baixado
 * - banana-media://offline-hls/<episodeId>/<arquivo> → playlist/segmentos HLS baixados
 */
export async function handleMediaProtocol(request: Request, resolveOffline?: OfflineMediaResolver): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, HEAD, OPTIONS',
          'access-control-allow-headers': '*',
        },
      });
    }
    if (url.hostname === 'page') {
      const target = url.searchParams.get('u') ?? '';
      if (!isHttpUrl(target)) return new Response('', { status: 400 });
      const page = await fetchPageToCache(target);
      return new Response(new Uint8Array(page.buffer), {
        status: 200,
        headers: {
          'content-type': page.contentType,
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        },
      });
    }
    if (!resolveOffline) return new Response('', { status: 404 });
    if (url.hostname === 'offline') {
      const episodeId = decodeURIComponent(url.pathname.replace(/^\/+/, '').split('/')[0] ?? '');
      if (!episodeId) return new Response('', { status: 400 });
      const location = resolveOffline(episodeId);
      if (!location || location.kind !== 'mp4') return new Response('', { status: 404 });
      return serveLocalFile(request, path.join(location.dir, 'video.mp4'), 'video/mp4');
    }
    if (url.hostname === 'offline-hls') {
      const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
      const episodeId = parts[0] ?? '';
      const relative = parts.slice(1).join('/');
      if (!episodeId || !relative) return new Response('', { status: 400 });
      const location = resolveOffline(episodeId);
      if (!location || location.kind !== 'hls') return new Response('', { status: 404 });
      if (relative.includes('\\') || relative.includes('/') || relative.startsWith('.')) {
        return new Response('', { status: 400 });
      }
      const root = path.resolve(location.dir);
      const file = path.resolve(root, relative);
      if (path.dirname(file) !== root) return new Response('', { status: 403 });
      return serveLocalFile(request, file, offlineMime(file));
    }
    return new Response('', { status: 404 });
  } catch {
    return new Response('', { status: 404 });
  }
}
