#!/usr/bin/env node
// Publica um instalador do Banana Ani no servidor de atualizações local.
//
// Uso:
//   node server/publish.mjs "release\BananaAni-Setup-1.5.1.exe" --version 1.5.1 --notes "Novidades..."
//   node server/publish.mjs <instalador> [--version X] [--notes "texto"] [--notes-file arquivo]
//        [--data-dir server/data] [--json]
//
// O instalador é copiado para <data-dir>/releases/BananaAni-Setup-<versão>.exe e o
// manifesto <data-dir>/latest.json é gravado atomicamente com version, sha256 e size.
// O servidor em execução passa a servir a nova versão imediatamente (sem reiniciar).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAX_NOTES_LENGTH,
  defaultDataDir,
  manifestPath,
  publishRelease,
} from './lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = __dirname;
const ROOT_DIR = path.resolve(SERVER_DIR, '..');

function printHelp() {
  console.log(`Publica um instalador no servidor de atualizações do Banana Ani.

Uso: node server/publish.mjs <caminho-do-instalador> [opções]

Opções:
  --version <versão>       Versão do instalador (padrão: version do package.json)
  --notes <texto>          Notas da versão exibidas no app (até ${MAX_NOTES_LENGTH} caracteres)
  --notes-file <arquivo>   Lê as notas de um arquivo de texto UTF-8
  --data-dir <pasta>       Pasta de dados do servidor (padrão: server/data)
  --json                   Imprime o resultado em JSON
  --help                   Mostra esta ajuda

Exemplo:
  node server/publish.mjs "release\\BananaAni-Setup-1.5.1.exe" --version 1.5.1 --notes "Correções e melhorias."`);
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
  const known = new Set(['_', 'version', 'notes', 'notes-file', 'data-dir', 'json', 'help']);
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
  let version = args.version;
  if (!version) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
      version = pkg.version;
    } catch {
      console.error('Não foi possível ler a versão de package.json; informe --version.');
      process.exitCode = 2;
      return;
    }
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
  const dataDir = path.resolve(args['data-dir'] || process.env.BANANAANI_UPDATE_DATA_DIR || defaultDataDir(SERVER_DIR));
  try {
    const record = await publishRelease({
      installerPath: path.resolve(installerPath),
      version,
      notes,
      dataDir,
      log: (msg) => console.error(msg),
    });
    if (args.json) {
      console.log(JSON.stringify({ ...record, dataDir, manifest: manifestPath(dataDir) }, null, 2));
      return;
    }
    console.log('Publicado no servidor de atualizações:');
    console.log(`  Versão:    ${record.version}`);
    console.log(`  Arquivo:   ${path.join(dataDir, 'releases', record.file)}`);
    console.log(`  Tamanho:   ${record.size} bytes (${humanBytes(record.size)})`);
    console.log(`  SHA-256:   ${record.sha256}`);
    console.log(`  Manifesto: ${manifestPath(dataDir)}`);
    console.log(`  Publicado: ${record.publishedAt}`);
  } catch (err) {
    console.error(`Falha ao publicar: ${err?.message || err}`);
    process.exitCode = 1;
  }
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (invokedDirectly) {
  void main();
}
