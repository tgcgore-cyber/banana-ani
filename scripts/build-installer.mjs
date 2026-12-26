#!/usr/bin/env node
// Compila o instalador do Banana Ani com Inno Setup 6.
// Uso: npm run installer  (ou npm run dist para empacotar + instalar)
// Opcionalmente, BANANAANI_UNPACKED_DIR e BANANAANI_OUTPUT_DIR permitem compilar a
// partir de outra pasta (útil quando release/win-unpacked está em uso).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const DEFAULT_UNPACKED_DIR = path.join(ROOT, 'release', 'win-unpacked');
const DEFAULT_OUTPUT_DIR = path.join(ROOT, 'release');
const UNPACKED_DIR = path.resolve(process.env.BANANAANI_UNPACKED_DIR || DEFAULT_UNPACKED_DIR);
const OUTPUT_DIR = path.resolve(process.env.BANANAANI_OUTPUT_DIR || DEFAULT_OUTPUT_DIR);
const UNPACKED_EXE = path.join(UNPACKED_DIR, 'BananaAni.exe');
const ISS = path.join(ROOT, 'build', 'installer.iss');
const SETUP_EXE = path.join(OUTPUT_DIR, `BananaAni-Setup-${VERSION}.exe`);

function findIscc() {
  const candidates = [
    process.env.INNO_SETUP_ISCC,
    'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
    'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
    'C:\\Program Files (x86)\\Inno Setup 5\\ISCC.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const iscc = findIscc();
if (!iscc) {
  console.error('Inno Setup 6 (ISCC.exe) não encontrado. Instale o Inno Setup 6 ou defina INNO_SETUP_ISCC.');
  process.exit(1);
}
if (!fs.existsSync(UNPACKED_EXE)) {
  console.error(
    `Pacote não encontrado em ${UNPACKED_DIR} (${path.basename(UNPACKED_EXE)} ausente). Execute "npm run package" antes de "npm run installer".`,
  );
  process.exit(1);
}
if (!fs.existsSync(ISS)) {
  console.error('Arquivo de script do instalador não encontrado: build/installer.iss');
  process.exit(1);
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

// Quando as pastas padrão são usadas, compila o installer.iss original. Para
// pastas alternativas, gera um script temporário com os caminhos substituídos.
let scriptToCompile = ISS;
let tempIss = '';
if (UNPACKED_DIR !== DEFAULT_UNPACKED_DIR || OUTPUT_DIR !== DEFAULT_OUTPUT_DIR) {
  tempIss = path.join(ROOT, 'build', `installer.build-${process.pid}.iss`);
  let content = fs.readFileSync(ISS, 'utf8');
  content = content.replace(/^OutputDir=.*$/m, `OutputDir=${OUTPUT_DIR}`);
  content = content.replace(
    /^Source: "\.\.\\release\\win-unpacked\\\*";/m,
    `Source: "${UNPACKED_DIR}\\*";`,
  );
  fs.writeFileSync(tempIss, content, 'utf8');
  scriptToCompile = tempIss;
}

console.log(`Compilando instalador com ${iscc} ...`);
let res;
try {
  res = spawnSync(iscc, ['/Qp', scriptToCompile], { stdio: 'inherit', cwd: ROOT });
} finally {
  if (tempIss) {
    try {
      fs.rmSync(tempIss, { force: true });
    } catch {
      /* ignore */
    }
  }
}
if (res.error) {
  console.error('Falha ao executar o Inno Setup:', res.error.message);
  process.exit(1);
}
if (res.status !== 0) {
  console.error(`Inno Setup retornou código ${res.status}.`);
  process.exit(res.status || 1);
}
if (!fs.existsSync(SETUP_EXE)) {
  console.error(`Instalador não foi gerado em ${SETUP_EXE}`);
  process.exit(1);
}
const mb = (fs.statSync(SETUP_EXE).size / (1024 * 1024)).toFixed(1);
console.log(`Instalador gerado: ${SETUP_EXE} (${mb} MB)`);
