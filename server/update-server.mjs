#!/usr/bin/env node
// Servidor de atualizações do Banana Ani — Node puro, sem dependências externas.
//
// Endpoints:
//   GET /                 página de status (HTML)
//   GET /health           diagnóstico em JSON
//   GET /latest.json      manifesto público (version, url, sha256, size, notes)
//   GET /downloads/<arquivo>  instalador publicado (suporta HEAD e Range)
//
// Uso: node server/update-server.mjs [--host 127.0.0.1] [--port 47820]
//        [--data-dir server/data] [--public-base-url https://.../] [--log-file caminho|off]
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  LOG_FILE,
  MANIFEST_FILE,
  PID_FILE,
  RELEASES_DIR,
  buildPublicManifest,
  defaultDataDir,
  isLoopbackHost,
  isSafeInstallerName,
  joinPublicUrl,
  manifestPath,
  normalizePublicBaseUrl,
  readPublishedRelease,
  releasesPath,
} from './lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = __dirname;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

function formatBindHost(host) {
  const h = String(host ?? '').trim();
  if (h === '0.0.0.0') return '127.0.0.1';
  if (h === '::') return '[::1]';
  return h.includes(':') && !h.startsWith('[') ? `[${h}]` : h;
}

function humanBytes(n) {
  const value = Number(n);
  if (!Number.isFinite(value) || value < 0) return '';
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = value / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${units[i]}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parsePort(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    throw new Error(`Porta inválida: "${String(value ?? '')}". Use um inteiro entre 0 e 65535.`);
  }
  return n;
}

export function resolveServerOptions(overrides = {}) {
  const host = String(overrides.host ?? process.env.BANANAANI_UPDATE_SERVER_HOST ?? DEFAULT_HOST).trim() || DEFAULT_HOST;
  const port = parsePort(overrides.port ?? process.env.BANANAANI_UPDATE_SERVER_PORT ?? DEFAULT_PORT);
  const dataDir = path.resolve(overrides.dataDir ?? process.env.BANANAANI_UPDATE_DATA_DIR ?? defaultDataDir(SERVER_DIR));
  const publicBaseUrl = normalizePublicBaseUrl(overrides.publicBaseUrl ?? process.env.BANANAANI_PUBLIC_BASE_URL ?? '');
  if (!isLoopbackHost(host) && !publicBaseUrl) {
    throw new Error(
      `O servidor não pode escutar em "${host}" sem BANANAANI_PUBLIC_BASE_URL (https://...). Para uso local, mantenha 127.0.0.1.`,
    );
  }
  let logFile;
  if (overrides.logFile !== undefined) {
    logFile = overrides.logFile === false || overrides.logFile === '' ? '' : path.resolve(overrides.logFile);
  } else if (process.env.BANANAANI_UPDATE_LOG === 'off') {
    logFile = '';
  } else {
    logFile = path.resolve(process.env.BANANAANI_UPDATE_LOG || path.join(dataDir, LOG_FILE));
  }
  return { host, port, dataDir, publicBaseUrl, logFile };
}

function createLogger(logFile) {
  if (logFile) {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      const stat = fs.statSync(logFile);
      if (stat.size > 2 * 1024 * 1024) {
        const rotated = `${logFile}.1`;
        fs.rmSync(rotated, { force: true });
        fs.renameSync(logFile, rotated);
      }
    } catch {
      /* arquivo ainda não existe ou não pôde ser rotacionado */
    }
  }
  return (message) => {
    const line = `${new Date().toISOString()} ${message}`;
    if (logFile) {
      try {
        fs.appendFileSync(logFile, `${line}\n`, 'utf8');
      } catch {
        /* log é apenas diagnóstico; nunca interrompe o servidor */
      }
    }
    try {
      console.log(line);
    } catch {
      /* ignore */
    }
  };
}

function sendJson(res, status, payload, head, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end(head ? undefined : body);
}

function sendText(res, status, text, head, extraHeaders = {}) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end(head ? undefined : body);
}

function statusPageHtml({ record, error, baseUrl }) {
  const title = record ? `Banana Ani ${escapeHtml(record.version)}` : 'Sem atualização publicada';
  let content;
  if (record) {
    const fileUrl = joinPublicUrl(baseUrl, `/downloads/${encodeURIComponent(record.file)}`);
    content = `
      <p class="lead"><span class="dot ok"></span> Servidor online — <strong>${escapeHtml(title)}</strong></p>
      <dl>
        <dt>Arquivo</dt><dd>${escapeHtml(record.file)}</dd>
        <dt>Tamanho</dt><dd>${escapeHtml(humanBytes(record.size))} (${escapeHtml(record.size)} bytes)</dd>
        <dt>SHA-256</dt><dd><code>${escapeHtml(record.sha256)}</code></dd>
        <dt>Publicado em</dt><dd>${escapeHtml(record.publishedAt)}</dd>
        ${record.notes ? `<dt>Notas</dt><dd class="notes">${escapeHtml(record.notes).replace(/\r?\n/g, '<br>')}</dd>` : ''}
      </dl>
      <p><a class="btn" href="${escapeHtml(fileUrl)}">Baixar instalador</a></p>
      <p class="links"><a href="/latest.json">latest.json</a> · <a href="/health">health</a></p>`;
  } else {
    content = `
      <p class="lead"><span class="dot warn"></span> Servidor online — nenhuma atualização publicada ainda.</p>
      ${error ? `<p class="err">${escapeHtml(error)}</p>` : ''}
      <p>Publique um instalador com:</p>
      <pre>node server/publish.mjs "release\\BananaAni-Setup-1.4.5.exe" --version 1.4.5 --notes "Novidades..."</pre>
      <p class="links"><a href="/health">health</a></p>`;
  }
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Banana Ani — Servidor de atualizações</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 32px 20px; background: #0c0d0f; color: #f1f2f4; font: 15px/1.55 "Segoe UI", system-ui, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 24px; background: #17191d; border: 1px solid #2b2f36; border-radius: 14px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  .sub { margin: 0 0 18px; color: #a8afba; font-size: 13px; }
  .lead { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 15px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
  .dot.ok { background: #2ed58a; }
  .dot.warn { background: #ffa726; }
  .err { color: #ffb3ad; }
  dl { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 8px 14px; margin: 18px 0; }
  dt { color: #a8afba; font-size: 13px; }
  dd { margin: 0; overflow-wrap: anywhere; }
  code, pre { font-family: Consolas, "Cascadia Mono", monospace; font-size: 12.5px; background: #0f1114; border: 1px solid #2b2f36; border-radius: 8px; }
  code { padding: 1px 6px; }
  pre { padding: 12px; overflow-x: auto; }
  .notes { white-space: normal; }
  .btn { display: inline-block; padding: 9px 16px; border-radius: 9px; background: #f5c518; color: #171204; text-decoration: none; font-weight: 600; }
  .links { margin: 16px 0 0; font-size: 13px; }
  a { color: #ffd43b; }
  @media (max-width: 560px) { dl { grid-template-columns: 1fr; gap: 2px; } dd { margin-bottom: 10px; } }
</style>
</head>
<body>
<main>
  <h1>Banana Ani — Servidor de atualizações</h1>
  <p class="sub">Manifesto e instalador para a autoatualização do aplicativo.</p>
  ${content}
</main>
</body>
</html>`;
}

function parseSingleRange(header, size) {
  if (typeof header !== 'string') return null;
  const raw = header.trim();
  if (!raw) return null;
  if (!raw.toLowerCase().startsWith('bytes=')) return null;
  const spec = raw.slice(6).trim();
  if (spec.includes(',')) return null; // múltiplos intervalos: responde o arquivo inteiro
  const m = /^(\d*)-(\d*)$/.exec(spec);
  if (!m) return null;
  const startText = m[1];
  const endText = m[2];
  if (!startText && !endText) return null;
  if (!startText) {
    const suffix = Number(endText);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { unsatisfiable: true };
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }
  const start = Number(startText);
  if (!Number.isSafeInteger(start) || start < 0 || start >= size) return { unsatisfiable: true };
  let end = endText ? Number(endText) : size - 1;
  if (!Number.isSafeInteger(end) || end < 0) return { unsatisfiable: true };
  if (end < start) return { unsatisfiable: true };
  end = Math.min(end, size - 1);
  return { start, end };
}

async function serveDownload(req, res, opts, name, head, log) {
  if (!isSafeInstallerName(name)) {
    sendJson(res, 404, { error: 'Arquivo não encontrado.' }, head);
    return;
  }
  const releasesDir = releasesPath(opts.dataDir);
  const filePath = path.join(releasesDir, name);
  if (path.dirname(filePath) !== releasesDir) {
    sendJson(res, 404, { error: 'Arquivo não encontrado.' }, head);
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      sendJson(res, 404, { error: 'Instalador ainda não publicado.' }, head);
      return;
    }
    log(`Erro ao ler instalador ${name}: ${err?.message || err}`);
    sendJson(res, 500, { error: 'Não foi possível ler o instalador.' }, head);
    return;
  }
  if (!stat.isFile()) {
    sendJson(res, 404, { error: 'Arquivo não encontrado.' }, head);
    return;
  }

  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const baseHeaders = {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${name}"`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=300',
    ETag: etag,
    'Last-Modified': stat.mtime.toUTCString(),
  };

  const ifNoneMatch = typeof req.headers['if-none-match'] === 'string' ? req.headers['if-none-match'].trim() : '';
  if (ifNoneMatch && ifNoneMatch === etag && !req.headers.range) {
    res.writeHead(304, baseHeaders);
    res.end();
    return;
  }

  const size = stat.size;
  const range = parseSingleRange(req.headers.range, size);
  if (range && range.unsatisfiable) {
    res.writeHead(416, {
      ...SECURITY_HEADERS,
      'Content-Range': `bytes */${size}`,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    const body = Buffer.from(JSON.stringify({ error: 'Intervalo de bytes inválido.' }));
    res.end(head ? undefined : body);
    return;
  }
  const start = range ? range.start : 0;
  const end = range ? range.end : size - 1;
  const length = size === 0 ? 0 : end - start + 1;
  const status = range ? 206 : 200;
  const headers = {
    ...baseHeaders,
    'Content-Length': length,
    ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  };
  res.writeHead(status, headers);
  if (head || length === 0) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath, { start, end, highWaterMark: 256 * 1024 });
  stream.on('error', (err) => {
    log(`Falha ao enviar ${name}: ${err?.message || err}`);
    try {
      res.destroy(err);
    } catch {
      /* ignore */
    }
  });
  res.on('close', () => {
    if (!res.writableEnded) {
      try {
        stream.destroy();
      } catch {
        /* ignore */
      }
    }
  });
  stream.pipe(res);
}

export function createUpdateServer(overrides = {}) {
  const opts = resolveServerOptions(overrides);
  const log = createLogger(opts.logFile);
  let actualPort = null;

  const state = {
    options: opts,
    log,
    get port() {
      return actualPort ?? opts.port;
    },
    get baseUrl() {
      if (opts.publicBaseUrl) return opts.publicBaseUrl;
      return `http://${formatBindHost(opts.host)}:${actualPort ?? opts.port}`;
    },
  };

  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const method = String(req.method || 'GET').toUpperCase();
    const head = method === 'HEAD';
    let pathname = '/';
    let ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 120) : '';
    res.on('finish', () => {
      const ms = Date.now() - startedAt;
      log(`[req] ${method} ${pathname} -> ${res.statusCode} (${ms} ms)${ua ? ` ua="${ua}"` : ''}`);
    });
    try {
      let parsed;
      try {
        parsed = new URL(req.url || '/', 'http://127.0.0.1');
      } catch {
        sendJson(res, 400, { error: 'Requisição inválida.' }, head);
        return;
      }
      pathname = parsed.pathname;
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: 'Método não permitido.' }, head, { Allow: 'GET, HEAD' });
        return;
      }

      if (pathname === '/health' || pathname === '/healthz') {
        let record = null;
        let manifestError = null;
        try {
          record = await readPublishedRelease(opts.dataDir);
        } catch (err) {
          manifestError = err?.message || String(err);
        }
        sendJson(
          res,
          200,
          {
            ok: true,
            service: 'banana-ani-update-server',
            published: !!record,
            ...(record
              ? { version: record.version, size: record.size, sha256: record.sha256, publishedAt: record.publishedAt }
              : {}),
            ...(manifestError ? { manifestError } : {}),
            baseUrl: state.baseUrl,
            now: new Date().toISOString(),
          },
          head,
        );
        return;
      }

      if (pathname === '/latest.json') {
        let record;
        try {
          record = await readPublishedRelease(opts.dataDir);
        } catch (err) {
          log(`[erro] ${pathname}: ${err?.message || err}`);
          sendJson(res, 500, { error: 'O manifesto publicado no servidor está inválido.' }, head);
          return;
        }
        if (!record) {
          sendJson(res, 503, { error: 'Nenhuma atualização foi publicada neste servidor ainda.' }, head);
          return;
        }
        sendJson(res, 200, buildPublicManifest(record, state.baseUrl), head);
        return;
      }

      if (pathname.startsWith('/downloads/')) {
        const rawName = pathname.slice('/downloads/'.length);
        let name;
        try {
          name = decodeURIComponent(rawName);
        } catch {
          sendJson(res, 400, { error: 'Nome de arquivo inválido.' }, head);
          return;
        }
        await serveDownload(req, res, opts, name, head, log);
        return;
      }

      if (pathname === '/' || pathname === '/index.html') {
        let record = null;
        let error = null;
        try {
          record = await readPublishedRelease(opts.dataDir);
        } catch (err) {
          error = err?.message || String(err);
        }
        const html = statusPageHtml({ record, error, baseUrl: state.baseUrl });
        const body = Buffer.from(html, 'utf8');
        res.writeHead(error ? 503 : 200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': body.length,
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        });
        res.end(head ? undefined : body);
        return;
      }

      sendJson(res, 404, { error: 'Não encontrado.', endpoints: ['/', '/health', '/latest.json', '/downloads/<arquivo>'] }, head);
    } catch (err) {
      log(`[erro] ${method} ${pathname}: ${err?.message || err}`);
      if (!res.headersSent) sendJson(res, 500, { error: 'Erro interno do servidor de atualizações.' }, head);
      else {
        try {
          res.destroy();
        } catch {
          /* ignore */
        }
      }
    }
  });
  server.on('clientError', (_err, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });
  server.bananaAni = state;
  server.on('listening', () => {
    const addr = server.address();
    if (addr && typeof addr === 'object') actualPort = addr.port;
    log(
      `Servidor de atualizações ouvindo em ${state.baseUrl} (bind ${opts.host}:${state.port}; dados em ${opts.dataDir}).`,
    );
  });
  return server;
}

/** Inicia o servidor e devolve URLs resolvidas (porta real quando port=0). */
export async function startUpdateServer(overrides = {}) {
  const server = createUpdateServer(overrides);
  const { host, port, dataDir, publicBaseUrl, logFile } = server.bananaAni.options;
  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
  const state = server.bananaAni;
  return {
    server,
    host,
    port: state.port,
    dataDir,
    publicBaseUrl,
    logFile,
    baseUrl: state.baseUrl,
    manifestUrl: joinPublicUrl(state.baseUrl, '/latest.json'),
    healthUrl: joinPublicUrl(state.baseUrl, '/health'),
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        // conexões keep-alive podem segurar o close em testes
        if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
      }),
  };
}

function parseCliArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      out._.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq > 0) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    if (key === 'help') {
      out.help = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`Faltou valor para --${key}.`);
    }
    out[key] = value;
    i += 1;
  }
  return out;
}

function printHelp() {
  console.log(`Servidor de atualizações do Banana Ani

Uso: node server/update-server.mjs [opções]

Opções:
  --host <endereço>           Interface de escuta (padrão: 127.0.0.1; use 0.0.0.0 só com --public-base-url)
  --port <porta>              Porta TCP (padrão: 47820; 0 escolhe uma porta livre)
  --data-dir <pasta>          Pasta com latest.json e releases/ (padrão: server/data)
  --public-base-url <url>     URL pública HTTPS usada no manifesto (ex.: https://updates.exemplo.com)
  --log-file <arquivo|off>    Arquivo de log (padrão: <data-dir>/server.log; "off" desativa)
  --help                      Mostra esta ajuda

Variáveis de ambiente equivalentes:
  BANANAANI_UPDATE_SERVER_HOST, BANANAANI_UPDATE_SERVER_PORT, BANANAANI_UPDATE_DATA_DIR,
  BANANAANI_PUBLIC_BASE_URL, BANANAANI_UPDATE_LOG

Endpoints: /  /health  /latest.json  /downloads/<arquivo>`);
}

async function runCli() {
  let args;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Erro: ${err.message}`);
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    printHelp();
    return;
  }
  const known = new Set(['_', 'host', 'port', 'data-dir', 'public-base-url', 'log-file', 'help']);
  for (const key of Object.keys(args)) {
    if (!known.has(key)) {
      console.error(`Opção desconhecida: --${key}. Use --help.`);
      process.exitCode = 2;
      return;
    }
  }
  if (args._.length) {
    console.error(`Argumento inesperado: ${args._[0]}. Use --help.`);
    process.exitCode = 2;
    return;
  }
  let running;
  try {
    running = await startUpdateServer({
      host: args.host,
      port: args.port,
      dataDir: args['data-dir'],
      publicBaseUrl: args['public-base-url'],
      logFile: args['log-file'],
    });
  } catch (err) {
    console.error(`Não foi possível iniciar o servidor de atualizações: ${err?.message || err}`);
    process.exitCode = 1;
    return;
  }
  const pidFile = path.join(running.dataDir, PID_FILE);
  try {
    await fsp.mkdir(running.dataDir, { recursive: true });
    await fsp.writeFile(pidFile, `${process.pid}\n`, 'utf8');
  } catch (err) {
    running.server.bananaAni.log(`Aviso: não foi possível gravar ${pidFile}: ${err?.message || err}`);
  }

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    running.server.bananaAni.log(`Encerrando servidor (${signal})...`);
    const force = setTimeout(() => process.exit(0), 2500);
    if (typeof force.unref === 'function') force.unref();
    await running.close().catch(() => undefined);
    try {
      const current = (await fsp.readFile(pidFile, 'utf8')).trim();
      if (current === String(process.pid)) await fsp.rm(pidFile, { force: true });
    } catch {
      /* ignore */
    }
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGBREAK', () => void shutdown('SIGBREAK'));
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (invokedDirectly) {
  void runCli();
}

export { MANIFEST_FILE, RELEASES_DIR };
