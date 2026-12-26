import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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

/** Handler do protocolo banana-media:// usado pelo leitor para servir páginas com cache local. */
export async function handleMediaProtocol(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (url.hostname !== 'page') return new Response('', { status: 404 });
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
  } catch {
    return new Response('', { status: 404 });
  }
}
