#!/usr/bin/env node
// Publica um instalador do Banana Ani no GitHub, sem servidor próprio:
// - anexa o instalador e um latest.json à release v<versão> de um repositório público;
// - atualiza latest.json e index.html no GitHub Pages (branch gh-pages);
// - confere o download do asset e aguarda o GitHub Pages servir o novo manifesto.
//
// Uso:
//   node server/publish-github.mjs "release\BananaAni-Setup-1.4.5.exe" --version 1.4.5 --notes "Novidades..."
//   node server/publish-github.mjs <instalador> [--version X] [--notes "texto"] [--notes-file arquivo]
//        [--repo owner/repo] [--branch gh-pages] [--json]
//
// Requer o GitHub CLI (gh) autenticado (gh auth login) com permissão de escrita no repositório.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  MAX_INSTALLER_BYTES,
  MAX_NOTES_LENGTH,
  installerNameFor,
  normalizeVersion,
} from './lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_REPO = 'tgcgore-cyber/banana-ani-updates';
const DEFAULT_BRANCH = 'gh-pages';
const GH = process.platform === 'win32' ? 'gh.exe' : 'gh';
const PAGES_WAIT_MS = 180_000;
const PAGES_POLL_MS = 4_000;

function printHelp() {
  console.log(`Publica um instalador do Banana Ani no GitHub (GitHub Releases + GitHub Pages).

Uso: node server/publish-github.mjs <caminho-do-instalador> [opções]

Opções:
  --version <versão>       Versão do instalador (padrão: version do package.json)
  --notes <texto>          Notas da versão exibidas no app (até ${MAX_NOTES_LENGTH} caracteres)
  --notes-file <arquivo>   Lê as notas de um arquivo de texto UTF-8
  --repo <owner/repo>      Repositório público de atualizações (padrão: ${DEFAULT_REPO},
                           ou variável BANANAANI_GITHUB_REPO)
  --branch <branch>        Branch do GitHub Pages (padrão: ${DEFAULT_BRANCH})
  --json                   Imprime o resultado em JSON
  --help                   Mostra esta ajuda

Como funciona:
  1. o instalador BananaAni-Setup-<versão>.exe e um latest.json são anexados à release v<versão>;
  2. latest.json e index.html são gravados no GitHub Pages (branch gh-pages);
  3. o manifesto público fica em https://<owner>.github.io/<repo>/latest.json e aponta
     para o instalador na release (URL HTTPS do GitHub Releases).

Pré-requisito: GitHub CLI instalado e autenticado (gh auth login).

Exemplo:
  node server/publish-github.mjs "release\\BananaAni-Setup-1.4.5.exe" --version 1.4.5 --notes "Correções e melhorias."`);
}

function parseArgs(argv) {
  const out = { _: [], json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      out._.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq > 0) {
      const key = arg.slice(2, eq);
      if (key === 'json' || key === 'help') {
        out[key] = true;
        continue;
      }
      out[key] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    if (key === 'json' || key === 'help') {
      out[key] = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Faltou valor para --${key}.`);
    out[key] = value;
    i += 1;
  }
  return out;
}

function humanBytes(n) {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runGh(args, { input, allowFailure = false } = {}) {
  const res = spawnSync(GH, args, {
    encoding: 'utf8',
    input,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) {
    throw new Error(`Não foi possível executar o GitHub CLI (gh): ${res.error.message}`);
  }
  if (res.status !== 0 && !allowFailure) {
    const detail = `${res.stderr || ''} ${res.stdout || ''}`.trim();
    throw new Error(`gh ${args.slice(0, 3).join(' ')} falhou: ${detail || `código ${res.status}`}`);
  }
  return res;
}

function ghApi(pathname, { method = 'GET', body, raw = false } = {}) {
  const args = ['api'];
  if (method !== 'GET') args.push('--method', method);
  args.push(pathname);
  let res;
  if (body !== undefined) {
    args.push('--input', '-');
    res = runGh(args, { input: JSON.stringify(body) });
  } else {
    res = runGh(args);
  }
  const text = (res.stdout || '').trim();
  if (raw) return text;
  return text ? JSON.parse(text) : null;
}

function ghApiResult(pathname, opts = {}) {
  try {
    return { ok: true, data: ghApi(pathname, opts) };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

function isNotFoundError(message) {
  return /HTTP 404|Not Found/i.test(String(message || ''));
}

async function hashFile(file) {
  const stat = await fsp.stat(file);
  if (!stat.isFile()) throw new Error(`O caminho não é um arquivo: ${file}`);
  if (stat.size <= 0) throw new Error('O instalador está vazio.');
  if (stat.size > MAX_INSTALLER_BYTES) throw new Error('O instalador excede o limite de 512 MiB.');
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return { sha256: hash.digest('hex'), size: stat.size };
}

function ensurePages(repo, branch) {
  let pages = ghApiResult(`repos/${repo}/pages`);
  if (!pages.ok) {
    if (!isNotFoundError(pages.error)) throw new Error(pages.error);
    const branchCheck = ghApiResult(`repos/${repo}/branches/${encodeURIComponent(branch)}`);
    if (!branchCheck.ok) {
      throw new Error(
        `O GitHub Pages ainda não está ativo em ${repo} e a branch "${branch}" não existe. ` +
          `Crie a branch "${branch}" com um README.md e rode de novo.`,
      );
    }
    pages = ghApiResult(`repos/${repo}/pages`, { method: 'POST', body: { source: { branch, path: '/' } } });
    if (!pages.ok) throw new Error(`Não foi possível ativar o GitHub Pages: ${pages.error}`);
  }
  const htmlUrl = String(pages.data?.html_url || '').trim();
  if (!htmlUrl) throw new Error('O GitHub Pages não informou a URL pública (html_url).');
  const baseUrl = htmlUrl.endsWith('/') ? htmlUrl : `${htmlUrl}/`;
  return { info: pages.data, baseUrl };
}

async function putPagesFile(repo, branch, filename, content, message) {
  const endpoint = `repos/${repo}/contents/${encodeURIComponent(filename)}`;
  const existing = ghApiResult(`${endpoint}?ref=${encodeURIComponent(branch)}`);
  if (!existing.ok && !isNotFoundError(existing.error)) throw new Error(existing.error);
  const body = {
    message,
    content: Buffer.from(content, 'utf8').toString('base64'),
    branch,
  };
  if (existing.ok && existing.data?.sha) body.sha = existing.data.sha;
  ghApi(endpoint, { method: 'PUT', body });
}

function ensureRelease(repo, tag, version, files, notesFile, log) {
  const existing = ghApiResult(`repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
  if (existing.ok) {
    log(`Release ${tag} já existe; atualizando os arquivos anexados…`);
    runGh(['release', 'upload', tag, ...files, '--repo', repo, '--clobber']);
    runGh([
      'release',
      'edit',
      tag,
      '--repo',
      repo,
      '--title',
      `Banana Ani ${version}`,
      '--notes-file',
      notesFile,
      '--latest',
    ]);
    return ghApi(`repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
  }
  if (!isNotFoundError(existing.error)) throw new Error(existing.error);
  log(`Criando a release ${tag} e enviando ${files.length} arquivo(s)…`);
  runGh([
    'release',
    'create',
    tag,
    ...files,
    '--repo',
    repo,
    '--title',
    `Banana Ani ${version}`,
    '--notes-file',
    notesFile,
    '--latest',
  ]);
  return ghApi(`repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
}

function buildLandingHtml({ repo, version, notes, sha256, size, publishedAt, assetUrl, checksumUrl, tag, tagUrl, manifestUrl }) {
  const lines = String(notes || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const notesHtml = lines.length
    ? `<section class="card"><h2>Novidades da versão ${escapeHtml(version)}</h2>${lines
        .map((l) => `<p>${escapeHtml(l)}</p>`)
        .join('')}</section>`
    : '';
  const date = new Date(publishedAt);
  const dateText = Number.isNaN(date.getTime()) ? publishedAt : date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Banana Ani ${escapeHtml(version)} — Atualizações</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0c0d0f; color: #f2f3f5; font: 15px/1.6 "Segoe UI", system-ui, -apple-system, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 40px 20px 56px; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; letter-spacing: .2px; font-size: 20px; }
  .dot { width: 12px; height: 12px; border-radius: 50%; background: #ffd43b; box-shadow: 0 0 0 3px rgba(255, 212, 59, 0.16); }
  h1 { font-size: 30px; line-height: 1.2; margin: 22px 0 6px; letter-spacing: -0.5px; }
  h2 { font-size: 16px; margin: 0 0 10px; }
  p { margin: 0 0 10px; color: #c9ccd2; }
  ol { margin: 0 0 10px 20px; color: #c9ccd2; }
  li { margin-bottom: 4px; }
  .sub { color: #9a9fa8; margin-bottom: 26px; }
  .card { background: #141518; border: 1px solid #24272d; border-radius: 10px; padding: 20px; margin: 16px 0; }
  .btn { display: inline-block; background: #f5c518; color: #171204; text-decoration: none; font-weight: 600; padding: 11px 18px; border-radius: 7px; margin: 4px 0 8px; }
  .btn:hover { background: #ffd43b; }
  .meta { display: grid; grid-template-columns: 120px 1fr; gap: 6px 14px; margin: 14px 0 0; }
  .meta dt { color: #8a8f98; }
  .meta dd { margin: 0; word-break: break-all; }
  code { font: 13px/1.5 ui-monospace, "Cascadia Mono", Consolas, monospace; color: #f2f3f5; }
  a { color: #ffd43b; }
  footer { margin-top: 28px; color: #8a8f98; font-size: 13px; }
</style>
</head>
<body>
<main>
  <div class="brand"><span class="dot"></span> Banana Ani</div>
  <h1>Atualizações do Banana Ani</h1>
  <p class="sub">Animes e mangás no PC. Versão mais recente publicada: <strong>${escapeHtml(version)}</strong>.</p>

  <section class="card">
    <h2>Baixar o instalador</h2>
    <a class="btn" href="${escapeHtml(assetUrl)}">Baixar BananaAni-Setup-${escapeHtml(version)}.exe</a>
    <dl class="meta">
      <dt>Versão</dt><dd>${escapeHtml(version)}</dd>
      <dt>Tamanho</dt><dd>${escapeHtml(size)} bytes (${escapeHtml(humanBytes(size))})</dd>
      <dt>SHA-256</dt><dd><code>${escapeHtml(sha256)}</code></dd>
      <dt>Checksums</dt><dd><a href="${escapeHtml(checksumUrl)}">SHA256SUMS.txt</a></dd>
      <dt>Publicado em</dt><dd>${escapeHtml(dateText)}</dd>
      <dt>Release</dt><dd><a href="${escapeHtml(tagUrl)}">${escapeHtml(tag)}</a></dd>
      <dt>Manifesto</dt><dd><a href="${escapeHtml(manifestUrl)}">latest.json</a></dd>
    </dl>
  </section>

  ${notesHtml}

  <section class="card">
    <h2>O Windows avisou que o app não é reconhecido?</h2>
    <p>O instalador ${escapeHtml(version)} <strong>não tem assinatura digital (Authenticode)</strong>: a candidatura do Banana Ani à SignPath Foundation foi analisada e não aprovada, e o projeto não tem certificado de assinatura de código. Por isso o Windows SmartScreen pode exibir “O Windows protegeu o computador” na primeira execução; o aviso não significa que o arquivo está infectado.</p>
    <p><strong>Antes de executar, confira o SHA-256.</strong> No Windows, abra o PowerShell na pasta do arquivo baixado e rode:</p>
    <p><code>Get-FileHash .\\BananaAni-Setup-${escapeHtml(version)}.exe -Algorithm SHA256</code></p>
    <p>O resultado deve ser exatamente <code>${escapeHtml(sha256)}</code>. O mesmo hash está no arquivo <a href="${escapeHtml(checksumUrl)}">SHA256SUMS.txt</a> publicado na release.</p>
    <p>Se o hash coincidir e você quiser instalar:</p>
    <ol>
      <li>No aviso do SmartScreen, clique em <strong>Mais informações</strong>.</li>
      <li>Confira o nome do arquivo e clique em <strong>Executar assim mesmo</strong>.</li>
    </ol>
    <p>O código-fonte é público em <a href="https://github.com/tgcgore-cyber/banana-ani">github.com/tgcgore-cyber/banana-ani</a> e o build é feito pelo GitHub Actions. Se o hash não coincidir ou você não quiser instalar um aplicativo sem assinatura, não execute o arquivo. Se uma assinatura for obtida no futuro, o status será atualizado nesta página.</p>
  </section>

  <section class="card">
    <h2>Como o Banana Ani se atualiza</h2>
    <p>O aplicativo instalado consulta o manifesto <code>latest.json</code> por HTTPS, baixa o instalador desta página, confere tamanho e SHA-256, instala em silêncio e reabre na versão nova. Seus dados locais são preservados.</p>
  </section>

  <footer>Repositório de atualizações: <a href="https://github.com/${escapeHtml(repo)}">github.com/${escapeHtml(repo)}</a></footer>
</main>
</body>
</html>
`;
}

function buildPagesReadme(repo, manifestUrl, pagesUrl) {
  return `# Atualizações do Banana Ani

Repositório público de distribuição das atualizações do Banana Ani.

- **Manifesto público (GitHub Pages):** ${manifestUrl}
- **Página de status:** ${pagesUrl}
- **Instaladores:** [GitHub Releases](https://github.com/${repo}/releases)

Os arquivos \`latest.json\` e \`index.html\` desta branch são gerados automaticamente por \`server/publish-github.mjs\`; não edite à mão. O instalador fica no GitHub Releases (o git/GitHub Pages tem limite de 100 MiB por arquivo). O instalador não é assinado digitalmente: a candidatura do Banana Ani à SignPath Foundation foi analisada e não aprovada, e o projeto não tem certificado de assinatura de código. O Windows SmartScreen pode avisar na primeira execução — confira sempre o SHA-256 publicado em \`latest.json\` (e no arquivo \`SHA256SUMS.txt\` da release) antes de executar, e veja na página pública o passo a passo caso decida instalar.
`;
}

async function waitForPagesManifest(manifestUrl, expected, log) {
  const started = Date.now();
  let last = '';
  for (;;) {
    try {
      const res = await fetch(`${manifestUrl}?_=${Date.now()}`, {
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache', 'User-Agent': 'BananaAni-publisher' },
      });
      last = `HTTP ${res.status}`;
      if (res.ok) {
        const data = await res.json();
        last = `version=${data?.version} sha256=${String(data?.sha256 || '').slice(0, 8)} publishedAt=${data?.publishedAt}`;
        if (
          data &&
          data.version === expected.version &&
          data.url === expected.url &&
          data.sha256 === expected.sha256 &&
          data.size === expected.size &&
          data.publishedAt === expected.publishedAt &&
          (data.notes ?? '') === (expected.notes ?? '')
        ) {
          return { elapsedMs: Date.now() - started, manifest: data };
        }
      }
    } catch (err) {
      last = err?.message || String(err);
    }
    if (Date.now() - started > PAGES_WAIT_MS) {
      throw new Error(
        `O GitHub Pages ainda não serviu o manifesto novo após ${Math.round(PAGES_WAIT_MS / 1000)} s ` +
          `(${last}). A release já foi publicada; verifique os builds do GitHub Pages e tente de novo se necessário.`,
      );
    }
    if (log) log(`Aguardando o GitHub Pages publicar… (${last})`);
    await sleep(PAGES_POLL_MS);
  }
}

async function verifyAssetUrl(assetUrl, expectedSize, log) {
  try {
    let res = await fetch(assetUrl, {
      method: 'HEAD',
      redirect: 'follow',
      headers: { 'User-Agent': 'BananaAni-publisher' },
    });
    let mode = 'HEAD';
    if (!res.ok) {
      res = await fetch(assetUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: { Range: 'bytes=0-0', 'User-Agent': 'BananaAni-publisher' },
      });
      mode = 'RANGE';
    }
    const lengthHeader = res.headers.get('content-length');
    const length = lengthHeader === null ? null : Number(lengthHeader);
    const finalUrl = res.url || assetUrl;
    const secure = /^https:\/\//i.test(finalUrl);
    const sizeOk = mode === 'RANGE' ? length === 1 : length === expectedSize;
    const info = { mode, status: res.status, finalUrl, contentLength: length, sizeOk, secure };
    if (!res.ok || !secure || (length !== null && !sizeOk)) {
      throw new Error(
        `a URL do asset respondeu HTTP ${res.status}${mode === 'RANGE' ? ' (Range 0-0)' : ''}, ` +
          `final=${finalUrl}, content-length=${lengthHeader ?? 'ausente'}`,
      );
    }
    if (log) log(`Asset conferido: HTTP ${res.status} (${mode}), ${length ?? 'tamanho não informado'} bytes, HTTPS final.`);
    return info;
  } catch (err) {
    throw new Error(`O instalador foi enviado, mas a verificação da URL pública falhou: ${err?.message || err}`);
  }
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Erro: ${err.message}`);
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    printHelp();
    return;
  }
  const known = new Set(['_', 'version', 'notes', 'notes-file', 'repo', 'branch', 'json', 'help']);
  for (const key of Object.keys(args)) {
    if (!known.has(key)) {
      console.error(`Opção desconhecida: --${key}. Use --help.`);
      process.exitCode = 2;
      return;
    }
  }
  const installerPath = args._[0];
  if (!installerPath || args._.length > 1) {
    console.error('Informe exatamente um instalador. Use --help para ver exemplos.');
    process.exitCode = 2;
    return;
  }
  if (args.notes !== undefined && args['notes-file'] !== undefined) {
    console.error('Use apenas --notes ou --notes-file, não os dois.');
    process.exitCode = 2;
    return;
  }
  let version;
  try {
    version = normalizeVersion(args.version || JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')).version);
  } catch (err) {
    console.error(err?.message || String(err));
    process.exitCode = 2;
    return;
  }
  let notes = '';
  if (args['notes-file'] !== undefined) {
    try {
      notes = fs.readFileSync(path.resolve(args['notes-file']), 'utf8');
    } catch (err) {
      console.error(`Não foi possível ler --notes-file: ${err?.message || err}`);
      process.exitCode = 2;
      return;
    }
  } else if (args.notes !== undefined) {
    notes = args.notes;
  }
  notes = notes.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim().slice(0, MAX_NOTES_LENGTH);
  const repo = String(args.repo || process.env.BANANAANI_GITHUB_REPO || DEFAULT_REPO).trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    console.error(`Repositório inválido: "${repo}". Use o formato owner/repo.`);
    process.exitCode = 2;
    return;
  }
  const branch = String(args.branch || DEFAULT_BRANCH).trim();
  const source = path.resolve(installerPath);
  const expectedName = installerNameFor(version);
  const actualName = path.basename(source);
  if (actualName.toLowerCase() !== expectedName.toLowerCase()) {
    console.error(`O instalador deve se chamar ${expectedName} para a versão ${version} (recebido: ${actualName}).`);
    process.exitCode = 2;
    return;
  }
  const log = args.json ? () => undefined : (msg) => console.error(msg);
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bananaani-gh-publish-'));
  try {
    let stat;
    try {
      stat = await fsp.stat(source);
    } catch (err) {
      if (err && err.code === 'ENOENT') throw new Error(`Instalador não encontrado: ${source}`);
      throw err;
    }
    if (!stat.isFile()) throw new Error(`O caminho não é um arquivo: ${source}`);
    log(`Calculando SHA-256 de ${actualName} (${humanBytes(stat.size)})…`);
    const { sha256, size } = await hashFile(source);

    // Confirma o login do gh antes de gastar tempo com upload.
    const auth = ghApiResult('user');
    if (!auth.ok) {
      throw new Error(`GitHub CLI (gh) não está autenticado. Rode "gh auth login" e tente de novo. (${auth.error})`);
    }

    const tag = `v${version}`;
    const repoInfo = ghApi(`repos/${repo}`);
    const fullName = repoInfo.full_name || repo;
    const pages = ensurePages(fullName, branch);
    const manifestUrl = `${pages.baseUrl}latest.json`;
    const tagUrl = `https://github.com/${fullName}/releases/tag/${encodeURIComponent(tag)}`;
    const assetUrl = `https://github.com/${fullName}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(expectedName)}`;
    const checksumUrl = `https://github.com/${fullName}/releases/download/${encodeURIComponent(tag)}/SHA256SUMS.txt`;
    const publishedAt = new Date().toISOString();
    const manifest = {
      version,
      url: assetUrl,
      sha256,
      size,
      ...(notes ? { notes } : {}),
      publishedAt,
    };
    const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;

    const html = buildLandingHtml({
      repo: fullName,
      version,
      notes,
      sha256,
      size,
      publishedAt,
      assetUrl,
      checksumUrl,
      tag,
      tagUrl,
      manifestUrl,
    });
    const releaseNotes =
      `${notes || `Instalador do Banana Ani ${version}.`}\n\n` +
      `- Instalador: \`${expectedName}\` (${size} bytes)\n` +
      `- SHA-256: \`${sha256}\`\n` +
      `- Checksums: ${checksumUrl}\n` +
      `- Manifesto (GitHub Pages): ${manifestUrl}\n` +
      `- Manifesto na release: https://github.com/${fullName}/releases/download/${encodeURIComponent(tag)}/latest.json\n`;

    const manifestFile = path.join(tmpDir, 'latest.json');
    const checksumFile = path.join(tmpDir, 'SHA256SUMS.txt');
    const notesFile = path.join(tmpDir, 'release-notes.md');
    await fsp.writeFile(manifestFile, manifestJson, 'utf8');
    await fsp.writeFile(checksumFile, `${sha256}  ${expectedName}\n`, 'utf8');
    await fsp.writeFile(notesFile, releaseNotes, 'utf8');

    const release = ensureRelease(fullName, tag, version, [source, manifestFile, checksumFile], notesFile, log);
    const releaseUrl = release?.html_url || `https://github.com/${fullName}/releases/tag/${encodeURIComponent(tag)}`;
    const assetCheck = await verifyAssetUrl(assetUrl, size, log);

    log('Atualizando o GitHub Pages (latest.json e index.html)…');
    const pagesCommitMsg = `Publica Banana Ani ${version} (${sha256.slice(0, 12)})`;
    await putPagesFile(fullName, branch, 'latest.json', manifestJson, pagesCommitMsg);
    await putPagesFile(fullName, branch, 'index.html', html, pagesCommitMsg);
    await putPagesFile(
      fullName,
      branch,
      'README.md',
      buildPagesReadme(fullName, manifestUrl, pages.baseUrl),
      pagesCommitMsg,
    );

    const online = await waitForPagesManifest(manifestUrl, manifest, log);
    const result = {
      version,
      tag,
      tagUrl,
      releaseUrl,
      assetUrl,
      checksumUrl,
      assetName: expectedName,
      sha256,
      size,
      notes,
      publishedAt,
      manifestUrl,
      pagesUrl: pages.baseUrl,
      manifest: online.manifest,
      pagesPropagationMs: online.elapsedMs,
      assetCheck,
      repo: fullName,
      branch,
    };
    if (args.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    console.log('Publicado no GitHub:');
    console.log(`  Versão:      ${version}`);
    console.log(`  Seu app usa: ${manifestUrl}`);
    console.log(`  Manifesto:   ${manifestUrl}`);
    console.log(`  Página:      ${pages.baseUrl}`);
    console.log(`  Instalador:  ${assetUrl}`);
    console.log(`  Checksums:   ${checksumUrl}`);
    console.log(`  Release:     ${releaseUrl}`);
    console.log(`  Tamanho:     ${size} bytes (${humanBytes(size)})`);
    console.log(`  SHA-256:     ${sha256}`);
    console.log(`  Publicado:   ${publishedAt}`);
    console.log(`  Pages:       manifesto novo visível em ${(online.elapsedMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`);
  } catch (err) {
    console.error(`Falha ao publicar no GitHub: ${err?.message || err}`);
    process.exitCode = 1;
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (invokedDirectly) {
  void main();
}

export { buildLandingHtml, buildPagesReadme };
