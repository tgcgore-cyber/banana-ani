// Funções compartilhadas pelo servidor de atualizações e pelo publicador.
// Sem dependências externas: roda com Node puro (>= 20).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 47820;
export const MAX_INSTALLER_BYTES = 512 * 1024 * 1024;
export const MAX_NOTES_LENGTH = 2000;
export const MANIFEST_FILE = 'latest.json';
export const RELEASES_DIR = 'releases';
export const PID_FILE = 'server.pid';
export const LOG_FILE = 'server.log';

const VERSION_RE = /^v?\d+(\.\d+){0,3}([-+][\w.-]+)?$/i;
const SHA256_RE = /^[a-f0-9]{64}$/i;

export function normalizeVersion(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!VERSION_RE.test(raw)) {
    throw new Error(`Versão inválida: "${String(value ?? '')}". Use o formato 1.2.3.`);
  }
  return raw.replace(/^v/i, '');
}

export function installerNameFor(version) {
  return `BananaAni-Setup-${normalizeVersion(version)}.exe`;
}

export function isSafeInstallerName(name) {
  return (
    typeof name === 'string' &&
    /^BananaAni-Setup-[0-9A-Za-z][0-9A-Za-z._-]*\.exe$/.test(name) &&
    !name.includes('..') &&
    path.basename(name) === name
  );
}

/** Hosts de loopback aceitos em HTTP (mesma regra do autoatualizador do app). */
export function isLoopbackHost(hostname) {
  const host = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/**
 * Valida a URL pública do servidor (usada para montar o `url` do manifesto).
 * Exige HTTPS fora de loopback e nunca aceita credenciais embutidas.
 */
export function normalizePublicBaseUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`URL pública inválida: "${raw}".`);
  }
  if (u.username || u.password) throw new Error('A URL pública não pode conter usuário ou senha.');
  if (u.protocol === 'https:') {
    // ok
  } else if (u.protocol === 'http:' && isLoopbackHost(u.hostname)) {
    // loopback em HTTP é aceito apenas para uso/teste local
  } else {
    throw new Error('A URL pública deve usar HTTPS (HTTP só é aceito em localhost/127.0.0.1/[::1]).');
  }
  if (u.search || u.hash) throw new Error('A URL pública não pode conter query string ou fragmento.');
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

export function joinPublicUrl(baseUrl, pathname) {
  const base = String(baseUrl ?? '').replace(/\/+$/, '');
  const suffix = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${base}${suffix}`;
}

export function defaultDataDir(serverDir) {
  return path.join(serverDir, 'data');
}

export function manifestPath(dataDir) {
  return path.join(dataDir, MANIFEST_FILE);
}

export function releasesPath(dataDir) {
  return path.join(dataDir, RELEASES_DIR);
}

/**
 * Valida o registro interno salvo em data/latest.json (nunca confia no arquivo).
 */
export function validateReleaseRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Registro de publicação inválido.');
  }
  const version = normalizeVersion(raw.version);
  const expectedFile = installerNameFor(version);
  if (raw.file !== expectedFile) {
    throw new Error(`Arquivo do registro inválido: esperado "${expectedFile}".`);
  }
  const sha256 = typeof raw.sha256 === 'string' ? raw.sha256.trim().toLowerCase() : '';
  if (!SHA256_RE.test(sha256)) throw new Error('Hash SHA-256 inválido no registro de publicação.');
  const size = raw.size;
  if (!Number.isInteger(size) || size <= 0 || size > MAX_INSTALLER_BYTES) {
    throw new Error('Tamanho inválido no registro de publicação.');
  }
  if (raw.notes !== undefined && typeof raw.notes !== 'string') {
    throw new Error('Notas inválidas no registro de publicação.');
  }
  const notes = typeof raw.notes === 'string' ? raw.notes.slice(0, MAX_NOTES_LENGTH) : '';
  const publishedAt = typeof raw.publishedAt === 'string' && raw.publishedAt.trim() ? raw.publishedAt.trim() : new Date(0).toISOString();
  return { version, file: expectedFile, sha256, size, notes, publishedAt };
}

/**
 * Lê a publicação atual. Devolve null quando ainda nada foi publicado;
 * lança erro quando o arquivo existe mas está corrompido.
 */
export async function readPublishedRelease(dataDir) {
  let text;
  try {
    text = await fsp.readFile(manifestPath(dataDir), 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('O arquivo latest.json publicado não contém JSON válido.');
  }
  return validateReleaseRecord(raw);
}

/**
 * Manifesto público consumido pelo app: inclui a URL absoluta do instalador
 * montada a partir da base pública configurada (ou do loopback em uso).
 */
export function buildPublicManifest(record, baseUrl) {
  if (!record) return null;
  const manifest = {
    version: record.version,
    url: joinPublicUrl(baseUrl, `/downloads/${encodeURIComponent(record.file)}`),
    sha256: record.sha256,
    size: record.size,
  };
  if (record.notes) manifest.notes = record.notes;
  manifest.publishedAt = record.publishedAt;
  return manifest;
}

async function writeFileAtomic(target, content) {
  const dir = path.dirname(target);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(target)}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`);
  try {
    await fsp.writeFile(tmp, content, 'utf8');
    await fsp.rename(tmp, target);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

function compareSemver(a, b) {
  const pa = a.split(/[-+]/)[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(/[-+]/)[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

/**
 * Publica um instalador no diretório de dados do servidor:
 * 1. copia o instalador para releases/ (temporário + rename atômico), calculando SHA-256 e tamanho;
 * 2. grava data/latest.json atomicamente apontando para a versão publicada.
 * Nunca altera o instalador de origem nem os artefatos legados do projeto.
 */
export async function publishRelease({ installerPath, version, notes = '', dataDir, log = () => {} }) {
  if (!installerPath) throw new Error('Informe o caminho do instalador.');
  if (!dataDir) throw new Error('Informe o diretório de dados do servidor.');
  const normalizedVersion = normalizeVersion(version);
  const source = path.resolve(installerPath);
  let srcStat;
  try {
    srcStat = await fsp.stat(source);
  } catch (err) {
    if (err && err.code === 'ENOENT') throw new Error(`Instalador não encontrado: ${source}`);
    throw err;
  }
  if (!srcStat.isFile()) throw new Error(`O caminho não é um arquivo: ${source}`);
  if (srcStat.size <= 0) throw new Error('O instalador está vazio.');
  if (srcStat.size > MAX_INSTALLER_BYTES) {
    throw new Error(`O instalador excede o limite de ${MAX_INSTALLER_BYTES} bytes.`);
  }
  const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, MAX_NOTES_LENGTH) : '';
  const fileName = installerNameFor(normalizedVersion);
  const releasesDir = releasesPath(dataDir);
  const finalPath = path.join(releasesDir, fileName);
  await fsp.mkdir(releasesDir, { recursive: true });

  const tmpPath = path.join(releasesDir, `.${fileName}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`);
  const hash = createHash('sha256');
  let received = 0;
  try {
    await new Promise((resolve, reject) => {
      const input = fs.createReadStream(source);
      const output = fs.createWriteStream(tmpPath, { flags: 'wx' });
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        input.destroy();
        output.destroy();
        reject(err);
      };
      input.on('error', fail);
      output.on('error', fail);
      input.on('data', (chunk) => {
        received += chunk.length;
        if (received > MAX_INSTALLER_BYTES) {
          fail(new Error(`O instalador excede o limite de ${MAX_INSTALLER_BYTES} bytes.`));
          return;
        }
        hash.update(chunk);
        if (!output.write(chunk)) {
          input.pause();
          output.once('drain', () => {
            if (!settled) input.resume();
          });
        }
      });
      input.on('end', () => output.end());
      output.on('finish', () => {
        if (settled) return;
        settled = true;
        resolve();
      });
    });
    if (received !== srcStat.size) {
      throw new Error(`O instalador mudou durante a publicação (${received} bytes lidos, ${srcStat.size} esperados).`);
    }
    await fsp.rename(tmpPath, finalPath);
  } catch (err) {
    await fsp.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }

  const sha256 = hash.digest('hex');
  const previous = await readPublishedRelease(dataDir).catch(() => null);
  const record = {
    version: normalizedVersion,
    file: fileName,
    sha256,
    size: received,
    notes: cleanNotes,
    publishedAt: new Date().toISOString(),
  };
  await writeFileAtomic(manifestPath(dataDir), `${JSON.stringify(record, null, 2)}\n`);
  if (previous && compareSemver(record.version, previous.version) < 0) {
    log(`Aviso: versão publicada ${record.version} é anterior à anterior (${previous.version}).`);
  }
  log(`Publicado Banana Ani ${record.version}: ${fileName} (${record.size} bytes, SHA-256 ${sha256}).`);
  return record;
}
