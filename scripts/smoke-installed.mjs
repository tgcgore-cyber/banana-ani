#!/usr/bin/env node
// Smoke test do aplicativo empacotado/instalado ("BananaAni.exe").
// Requer que "npm run test:e2e" tenha sido executado antes (de lá vem a sessão
// criptografada e a biblioteca local usadas no segundo cenário).
//
// Uso:
//   node scripts/smoke-installed.mjs
//   node scripts/smoke-installed.mjs "C:\caminho\BananaAni.exe"
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { _electron: electron } = require('playwright-core');
const { startMockApi } = await import(pathToFileURL(path.join(ROOT, 'tests', 'mockApi.mjs')).href);

const args = process.argv.slice(2);
const APP = path.resolve(args[0] || path.join(ROOT, 'release', 'win-unpacked-BananaAni-1.5.2', 'BananaAni.exe'));
const BASE = path.join(os.tmpdir(), 'opencode', 'installed-smoke');
const FRESH1 = path.join(BASE, 'userdata-fresh');
const FRESH2 = path.join(BASE, 'userdata-e2e');
const E2E_UD = path.join(os.tmpdir(), 'opencode', 'e2e', 'run', 'userdata');

if (!fs.existsSync(APP)) {
  console.error(`Executável não encontrado: ${APP}\nExecute "npm run package" ou informe o caminho do BananaAni.exe instalado.`);
  process.exit(1);
}
if (!fs.existsSync(path.join(E2E_UD, 'session.json'))) {
  console.error('Dados do E2E não encontrados. Execute "npm run test:e2e" antes deste smoke test.');
  process.exit(1);
}
fs.rmSync(BASE, { recursive: true, force: true });
fs.mkdirSync(BASE, { recursive: true });
fs.cpSync(E2E_UD, FRESH2, { recursive: true });

// O E2E termina com dados de conta e cache de capítulos do mock dele (inclusive
// capítulos extras adicionados durante os testes). O smoke usa um mock limpo:
// limpa o cache copiado e calcula as expectativas a partir do SQLite real.
const expected = (() => {
  const db = new DatabaseSync(path.join(FRESH2, 'banana-ani.db'));
  try {
    db.exec('DELETE FROM cache');
    const history = db.prepare('SELECT anime_id FROM history').all();
    const favorites = db.prepare('SELECT anime_id, title FROM favorites').all();
    return {
      historyCount: history.length,
      continueCount: new Set(history.map((h) => String(h.anime_id))).size,
      favCount: favorites.length,
      hasFav101: favorites.some((f) => String(f.anime_id) === '101' && f.title === 'Aventura Estelar'),
    };
  } finally {
    db.close();
  }
})();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' :: ' + (typeof info === 'string' ? info : JSON.stringify(info)) : ''}`);
};
async function until(fn, timeout = 15000, interval = 150) {
  const t0 = Date.now();
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    if (Date.now() - t0 > timeout) return null;
    await sleep(interval);
  }
}
async function launch(userData, apiUrl) {
  const env = { ...process.env, BANANAANI_USER_DATA: userData, BANANAANI_API_BASE: apiUrl, BANANAANI_MANGADEX_API_BASE: apiUrl };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  const app = await electron.launch({ executablePath: APP, args: [], env });
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  return { app, win };
}
async function close(app) {
  if (!app) return;
  await app.close().catch(() => undefined);
  await sleep(600);
}

const mock = await startMockApi();
// A API simulada representa o estado da conta: o anime 101 é favorito no servidor.
mock.state.favorites.add('101');
let app1 = null, app2 = null;
try {
  // 1. Primeira execução limpa (sem sessão)
  const b1 = await launch(FRESH1, mock.url);
  app1 = b1.app;
  const boot1 = await until(async () => {
    const b = await b1.win.evaluate(() => window.bananaAni.bootstrap());
    return b && b.profile == null ? b : null;
  }, 15000);
  check('Pacote: inicia sem sessão e bootstrap retorna perfil nulo', !!boot1, boot1 && { mode: boot1.mode, version: boot1.version });
  const loginVisible = await until(async () => {
    const txt = await b1.win.evaluate(() => document.body.innerText || '');
    return /Entrar|login|E-mail|Senha/i.test(txt) ? txt.slice(0, 160) : null;
  }, 12000);
  check('Pacote: tela de login é exibida na primeira execução', !!loginVisible, loginVisible);
  await b1.win.screenshot({ path: path.join(BASE, 'packaged-login.png') }).catch(() => undefined);
  check('Pacote: SQLite criado na primeira execução', fs.existsSync(path.join(FRESH1, 'banana-ani.db')));
  check('Pacote: sessão inexistente antes de autenticar', !fs.existsSync(path.join(FRESH1, 'session.json')));
  await close(app1); app1 = null;

  // 2. Sessão persistida (safeStorage) + dados do E2E
  const b2 = await launch(FRESH2, mock.url);
  app2 = b2.app;
  const boot2 = await until(async () => {
    const b = await b2.win.evaluate(() => window.bananaAni.bootstrap());
    return b && b.profile && b.profile.name === 'Testador' ? b : null;
  }, 20000);
  check('Pacote: sessão criptografada restaura login (tokenlogin via API)', !!boot2, boot2 && { mode: boot2.mode, name: boot2.profile && boot2.profile.name });
  // O E2E termina em Configurações e o app restaura a última tela por padrão;
  // depois da restauração, o smoke começa pela Home de forma explícita.
  await until(() => b2.win.locator('a.nav-item[href="#/"]').count().then((n) => n > 0), 15000);
  await sleep(500);
  await b2.win.locator('a.nav-item[href="#/"]').first().click().catch(() => undefined);
  check('Pacote: home renderiza após login', !!(await until(() => b2.win.locator('[data-testid="home-page"]').count().then((n) => n === 1), 20000)));
  check('Pacote: destaque carregado do catálogo sincronizado', !!(await until(async () => (await b2.win.locator('.hero-title').textContent().catch(() => '')) === 'Aventura Estelar', 15000)));
  let continueShown = 0;
  const continueOk = await until(async () => {
    continueShown = await b2.win.locator('[data-testid="continue-row"] .landscape-card').count();
    return continueShown === expected.continueCount;
  }, 15000);
  check('Pacote: continuar assistindo persistido com um cartão por anime', !!continueOk, { shown: continueShown, esperado: expected.continueCount });
  let badgeFav = '';
  const badgeOk = await until(async () => {
    badgeFav = String((await b2.win.locator('[href="#/favoritos"] .nav-badge').textContent().catch(() => '')) || '').trim();
    return badgeFav === String(expected.favCount);
  }, 10000);
  check('Pacote: badge de favoritos restaurado', !!badgeOk, { badge: badgeFav, esperado: expected.favCount });
  const data = await b2.win.evaluate(async () => ({
    history: await window.bananaAni.getHistory(),
    favorites: await window.bananaAni.getFavorites(),
    settings: await window.bananaAni.getSettings(),
    catalog: await window.bananaAni.getCatalog({ sort: 'catalog', page: 1 }),
  }));
  check('Pacote: SQLite entrega histórico e favoritos persistidos', expected.hasFav101 && data.history.length === expected.historyCount && data.favorites.length === expected.favCount && data.favorites.some((f) => f.title === 'Aventura Estelar'), { hist: data.history.length, fav: data.favorites.map((f) => f.title) });
  check('Pacote: preferências restauradas (atalho padrão Espaço e volume 0,8)', data.settings.shortcuts.playPause === 'Space' && Math.abs(data.settings.defaultVolume - 0.8) < 0.001, { playPause: data.settings.shortcuts.playPause, volume: data.settings.defaultVolume });
  check('Pacote: catálogo local indexado (30 itens, 24 na página)', data.catalog.total === 30 && data.catalog.items.length === 24, { total: data.catalog.total, len: data.catalog.items.length });
  await b2.win.screenshot({ path: path.join(BASE, 'packaged-home.png') }).catch(() => undefined);
  await b2.win.locator('[data-testid="continue-card-1021"] a.landscape-link').click();
  const play = await until(async () => {
    const s = await b2.win.evaluate(() => {
      const v = document.querySelector('video');
      if (!v) return null;
      return { paused: v.paused, t: v.currentTime, w: v.videoWidth, h: v.videoHeight, ready: v.readyState, err: v.error ? v.error.code : 0, hash: location.hash };
    });
    return s && s.ready >= 2 && !s.paused && !s.err && s.w === 640 && s.h === 360 && s.t > 2.4 && /1021/.test(s.hash) ? s : null;
  }, 25000, 150);
  check('Pacote: player MP4 retoma 1021 na posição salva (640x360)', !!play, play);
  await b2.win.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
  await b2.win.keyboard.press('Space');
  const paused = await until(async () => {
    const s = await b2.win.evaluate(() => { const v = document.querySelector('video'); return v ? { paused: v.paused, t: v.currentTime } : null; });
    return s && s.paused ? s : null;
  }, 4000);
  check('Pacote: Espaço pausa o vídeo (atalho padrão)', !!paused, paused);
  const histNow = await until(async () => {
    const h = (await b2.win.evaluate(() => window.bananaAni.getHistory())).find((x) => String(x.episodeId) === '1021');
    return h && h.position > 2.4 ? h : null;
  }, 5000);
  check('Pacote: pausa grava progresso no SQLite', !!histNow, histNow && { pos: histNow.position, pct: histNow.percentage });
  await b2.win.screenshot({ path: path.join(BASE, 'packaged-player.png') }).catch(() => undefined);

  // Leitura de mangás no executável empacotado: detalhe, capítulos e páginas (Tomato e MangaDex)
  await b2.win.evaluate(() => { location.hash = '#/mangas'; });
  const mangaFeed = await until(() => b2.win.locator('[data-testid="manga-feed"] a.manga-card').count().then((n) => n === 4), 15000);
  check('Pacote: catálogo de mangás carrega 4 cards', !!mangaFeed);
  await b2.win.evaluate(() => { location.hash = '#/manga/501'; });
  const chapters501 = await until(() => b2.win.locator('[data-testid="manga-chapter-item"]').count().then((n) => n === 2), 15000);
  check('Pacote: detalhe do mangá 501 lista 2 capítulos (Tomato Animes)', !!chapters501);
  check('Pacote: aviso de leitor indisponível não aparece', (await b2.win.locator('[data-testid="manga-reader-notice"]').count()) === 0);
  await b2.win.locator('[data-testid="manga-chapter-item"][data-chapter-id="50101"]').click();
  const mangaState = () => b2.win.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('[data-testid="manga-reader-image"]'));
    return {
      title: document.querySelector('[data-testid="manga-reader-chapter-title"]')?.textContent || '',
      frames: document.querySelectorAll('[data-testid="manga-page-frame"]').length,
      total: imgs.length,
      loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
      broken: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
      hash: location.hash,
    };
  });
  const read501 = await until(async () => {
    const s = await mangaState();
    return s.frames === 3 && s.total === 3 && s.loaded >= 2 && s.broken === 0 && s.title.includes('O vento começa') ? s : null;
  }, 20000, 150);
  check('Pacote: leitor abre capítulo do Tomato e carrega as 3 páginas', !!read501, read501);
  await b2.win.screenshot({ path: path.join(BASE, 'packaged-manga-reader.png') }).catch(() => undefined);
  await b2.win.evaluate(() => { location.hash = '#/manga/502'; });
  const chapters502 = await until(() => b2.win.locator('[data-testid="manga-chapter-item"]').count().then((n) => n === 2), 15000);
  check('Pacote: detalhe do mangá 502 lista 2 capítulos (MangaDex)', !!chapters502);
  await b2.win.locator('[data-testid="manga-chapter-item"][data-chapter-id="50201"]').click();
  const read502 = await until(async () => {
    const s = await mangaState();
    return s.frames === 3 && s.total === 3 && s.loaded >= 2 && s.broken === 0 && s.title.includes('Primeira aula') ? s : null;
  }, 20000, 150);
  check('Pacote: leitor abre capítulo do MangaDex e carrega as 3 páginas', !!read502, read502);
  await close(app2); app2 = null;
} catch (err) {
  check('Execução do smoke test sem exceções', false, String((err && err.stack) || err).slice(0, 900));
} finally {
  await close(app1);
  await close(app2);
  await mock.close();
}
const ok = results.every((r) => r.ok);
fs.writeFileSync(path.join(BASE, 'packaged-smoke-result.json'), JSON.stringify({ exe: APP, ok, results }, null, 2));
console.log(`RESULTADO SMOKE PACOTE: ${ok ? 'PASS' : 'FAIL'} (${results.filter((r) => r.ok).length}/${results.length})`);
console.log(`Artefatos: ${BASE}`);
process.exit(ok ? 0 : 1);
