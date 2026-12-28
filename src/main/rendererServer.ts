import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

export interface RendererServer {
  /** URL completa (http://127.0.0.1:<porta>/index.html) para carregar na janela. */
  url: string;
  origin: string;
  close(): Promise<void>;
}

/**
 * Portas preferenciais da interface. Usar uma porta estável mantém a mesma origem
 * HTTP entre execuções, para que localStorage (última tela, preferências do leitor
 * e marcadores) e cookies sobrevivam ao fechar e reabrir o aplicativo.
 */
const PREFERRED_PORTS = [47821, 47822, 47823, 47824];

function listenOn(server: http.Server, port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException): void => {
      server.off('listening', onListening);
      if (err.code === 'EADDRINUSE' || err.code === 'EACCES') resolve(false);
      else reject(err);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve(true);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

/**
 * Serve os arquivos estáticos do renderer em 127.0.0.1 (porta estável quando livre).
 *
 * Carregar a interface via http://127.0.0.1 em vez de file:// é o que permite ao
 * hCaptcha (usado no login oficial do Tomato) reconhecer a origem e renderizar o
 * desafio, além de dar à interface uma origem HTTP padrão (localStorage, cookies).
 */
export async function startRendererServer(rootDir: string): Promise<RendererServer> {
  const root = path.resolve(rootDir);

  const server = http.createServer((req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' });
        res.end();
        return;
      }
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      let pathname: string;
      try {
        pathname = decodeURIComponent(reqUrl.pathname);
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      if (pathname === '/' || pathname === '') pathname = '/index.html';
      const full = path.resolve(root, `.${pathname}`);
      if (full !== root && !full.startsWith(root + path.sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      let stat: fs.Stats;
      try {
        stat = fs.statSync(full);
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      if (!stat.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      const isAsset = pathname.startsWith('/assets/');
      res.writeHead(200, {
        'content-type': MIME[ext] ?? 'application/octet-stream',
        'content-length': stat.size,
        'cache-control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(full);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch (err) {
      console.error('[rendererServer] erro ao servir arquivo:', err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  let listening = false;
  for (const candidate of [...PREFERRED_PORTS, 0]) {
    if (await listenOn(server, candidate)) {
      listening = true;
      break;
    }
  }
  if (!listening) throw new Error('Não foi possível iniciar o servidor local da interface.');

  const address = server.address();
  if (!address || typeof address !== 'object') {
    server.close();
    throw new Error('Não foi possível iniciar o servidor local da interface.');
  }
  const origin = `http://127.0.0.1:${address.port}`;

  return {
    url: `${origin}/index.html`,
    origin,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
        const timer = setTimeout(resolve, 800);
        timer.unref?.();
      }),
  };
}
