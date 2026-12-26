// Teste ponta a ponta do Banana Ani.
// Sobe uma API oficial simulada local (tests/mockApi.mjs), abre o aplicativo Electron
// com dados de usuário isolados e percorre todo o roteiro funcional (seções A a W):
// início, catálogo, busca, mangás, detalhes, player MP4/HLS, legendas locais,
// favoritos, histórico, perfil, configurações, persistência, fechar/reabrir e SQLite,
// além de recursos avançados (leitor de mangá, player, backup, descoberta,
// atualizações e checagem de nova versão).
//
// Uso: npm run test:e2e   (gera %TEMP%/opencode/e2e/e2e_result.json, e2e_logs.json e shots/)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { startMockApi } from './mockApi.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { _electron: electron } = require('playwright-core');
const ELECTRON_PATH = require('electron');

const OUT = path.join(os.tmpdir(), 'opencode', 'e2e');
const RUN = path.join(OUT, 'run');
const USER_DATA = path.join(RUN, 'userdata');
const SHOTS = path.join(OUT, 'shots');
const SRT = path.join(ROOT, 'tests', 'fixtures', 'subtitles', 'legenda_teste.srt');

fs.rmSync(RUN, { recursive: true, force: true });
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(USER_DATA, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

const TOKEN = 'mock-token-banana-ani';
const EM = '\u2014';
const BUL = '\u2022';
const MINUS = '\u2212';
const LQ = '\u201C';
const RQ = '\u201D';
const DEFAULT_SHORTCUTS = {
  playPause: 'Space',
  seekForward: 'ArrowRight',
  seekBackward: 'ArrowLeft',
  volumeUp: 'ArrowUp',
  volumeDown: 'ArrowDown',
  mute: 'KeyM',
  fullscreen: 'KeyF',
  subtitles: 'KeyC',
  nextEpisode: 'KeyN',
  previousEpisode: 'KeyP',
};
const NOISE_RE = /disk_cache|cache_util|gpu_disk_cache|GPU process|ERROR:ui\/gfx/;
// Mensagens conhecidas e inofensivas do Electron/Chromium (ver docs/TESTING.md).
const ALLOWED_LOGS = [
  /Electron Security Warning \(Insecure Content-Security-Policy\)/,
  /\(electron\) 'safeStorage\.[A-Za-z]+' is deprecated/,
  /safeStorage\.[A-Za-z]+.*is deprecated/i,
  /Request Autofill|Autofill\./,
  /DevTools listening on/,
  /net::ERR_ABORTED/,
  /Failed to load resource: the server responded with a status of 500 \(Internal Server Error\) \(.*\/media\/hls\/[^/]+\/index\.m3u8\)$/,
  /Debugger ending on ws:\/\//,
  /For help, see: https:\/\/nodejs\.org\/learn\/getting-started\/debugging/,
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Resultados e logs
// ---------------------------------------------------------------------------
const checks = [];
function check(section, name, cond, info = '') {
  const pass = !!cond;
  const textInfo = info === '' || info === undefined ? '' : typeof info === 'string' ? info : JSON.stringify(info);
  checks.push({ section, name, pass, info: (textInfo || '').slice(0, 600) });
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${section} :: ${name}${textInfo ? (pass ? ` :: ${textInfo.slice(0, 240)}` : ` :: ${textInfo.slice(0, 600)}`) : ''}`);
  return pass;
}
function fail(section, name, info = '') {
  check(section, name, false, info);
  const err = new Error(`${section} :: ${name}`);
  err.recorded = true;
  throw err;
}

const logs = [];
let tokenLeak = false;
function recordLog(kind, rawText) {
  const raw = String(rawText ?? '');
  if (raw.includes(TOKEN)) tokenLeak = true;
  const redacted = raw.split(TOKEN).join('[REDACTED]');
  if (kind === 'main-stdout' || kind === 'main-stderr') {
    for (const line of redacted.split(/\r?\n/)) {
      const t = line.trim();
      if (t) logs.push({ kind, text: t.slice(0, 4000) });
    }
  } else {
    const t = redacted.trim();
    if (t) logs.push({ kind, text: t.slice(0, 4000) });
  }
}

// ---------------------------------------------------------------------------
// Processo principal: janela, stubs de diálogo/shell
// ---------------------------------------------------------------------------
function attachApp(app) {
  try {
    app.on('window', (page) => attachPage(page));
  } catch {
    /* ignore */
  }
  try {
    const proc = app.process();
    if (proc.stdout) proc.stdout.on('data', (d) => recordLog('main-stdout', d.toString('utf8')));
    if (proc.stderr) proc.stderr.on('data', (d) => recordLog('main-stderr', d.toString('utf8')));
  } catch {
    /* ignore */
  }
}
const attachedPages = new WeakSet();
function attachPage(page) {
  if (attachedPages.has(page)) return;
  attachedPages.add(page);
  page.on('console', (msg) => {
    const type = msg.type();
    if (type === 'error' || type === 'warning') {
      let loc = '';
      try {
        const l = msg.location();
        if (l && l.url) loc = ` (${l.url})`;
      } catch {
        /* ignore */
      }
      recordLog(`renderer-${type}`, msg.text() + loc);
    }
  });
  page.on('pageerror', (err) => recordLog('pageerror', (err && err.stack) || String(err)));
  page.on('crash', () => recordLog('page-crash', 'O processo de renderização encerrou inesperadamente.'));
}

async function installStubs(app) {
  await app.evaluate(({ dialog, shell }) => {
    if (!globalThis.__e2eOrig) {
      globalThis.__e2eOrig = {
        showOpenDialog: dialog.showOpenDialog.bind(dialog),
        showSaveDialog: dialog.showSaveDialog.bind(dialog),
        openExternal: shell.openExternal.bind(shell),
        openPath: shell.openPath.bind(shell),
      };
    }
    globalThis.__e2e = { dialogPath: '', saveDialogPath: '', openedExternal: [], openedPaths: [] };
    dialog.showOpenDialog = async () =>
      globalThis.__e2e.dialogPath
        ? { canceled: false, filePaths: [globalThis.__e2e.dialogPath] }
        : { canceled: true, filePaths: [] };
    dialog.showSaveDialog = async () =>
      globalThis.__e2e.saveDialogPath
        ? { canceled: false, filePath: globalThis.__e2e.saveDialogPath }
        : { canceled: true, filePath: undefined };
    shell.openExternal = async (u) => {
      globalThis.__e2e.openedExternal.push(String(u));
    };
    shell.openPath = async (p) => {
      globalThis.__e2e.openedPaths.push(String(p));
      return '';
    };
  });
}
async function restoreStubs(app) {
  if (!app) return;
  await app
    .evaluate(({ dialog, shell }) => {
      const o = globalThis.__e2eOrig;
      if (o) {
        dialog.showOpenDialog = o.showOpenDialog;
        dialog.showSaveDialog = o.showSaveDialog;
        shell.openExternal = o.openExternal;
        shell.openPath = o.openPath;
        delete globalThis.__e2eOrig;
      }
      delete globalThis.__e2e;
    })
    .catch(() => undefined);
}
async function closeAppSafe(app) {
  if (!app) return;
  await restoreStubs(app);
  await app.close().catch(() => undefined);
  await sleep(600);
}
async function setDialogFile(app, file) {
  await app.evaluate((_e, p) => {
    if (!globalThis.__e2e) globalThis.__e2e = { dialogPath: '', saveDialogPath: '', openedExternal: [], openedPaths: [] };
    globalThis.__e2e.dialogPath = p;
  }, file);
}
async function setSaveDialogFile(app, file) {
  await app.evaluate((_e, p) => {
    if (!globalThis.__e2e) globalThis.__e2e = { dialogPath: '', saveDialogPath: '', openedExternal: [], openedPaths: [] };
    globalThis.__e2e.saveDialogPath = p;
  }, file);
}
async function getE2E(app) {
  return app.evaluate(() => ({
    dialogPath: globalThis.__e2e?.dialogPath || '',
    saveDialogPath: globalThis.__e2e?.saveDialogPath || '',
    openedExternal: [...(globalThis.__e2e?.openedExternal || [])],
    openedPaths: [...(globalThis.__e2e?.openedPaths || [])],
  }));
}
async function getClipboard(app) {
  return app.evaluate(({ clipboard }) => clipboard.readText());
}

let mock = null;
let childEnv = null;
async function launchApp() {
  const app = await electron.launch({ executablePath: ELECTRON_PATH, args: ['.'], cwd: ROOT, env: childEnv });
  attachApp(app);
  const win = await app.firstWindow();
  attachPage(win);
  await installStubs(app);
  await win.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  return { app, win };
}

// ---------------------------------------------------------------------------
// Helpers de página
// ---------------------------------------------------------------------------
async function until(fn, { timeout = 15000, interval = 150 } = {}) {
  const t0 = Date.now();
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      /* continua tentando */
    }
    if (Date.now() - t0 >= timeout) return null;
    await sleep(interval);
  }
}
function matchText(value, expected) {
  if (value == null) return false;
  if (typeof expected === 'string') return value === expected;
  if (expected instanceof RegExp) return expected.test(value);
  if (typeof expected === 'function') return !!expected(value);
  return false;
}
async function shot(win, name) {
  try {
    await win.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    return true;
  } catch {
    return false;
  }
}
function hashOf(url) {
  const s = String(url || '').indexOf('#');
  if (s < 0) return '';
  try {
    return decodeURIComponent(String(url).slice(s));
  } catch {
    return String(url).slice(s);
  }
}
async function text(win, sel, i = 0) {
  try {
    return await win.evaluate(({ sel, i }) => {
      const el = document.querySelectorAll(sel)[i];
      if (!el) return null;
      return String(el.textContent || '').replace(/\s+/g, ' ').trim();
    }, { sel, i });
  } catch {
    return null;
  }
}
async function count(win, sel) {
  try {
    return await win.evaluate((sel) => document.querySelectorAll(sel).length, sel);
  } catch {
    return -1;
  }
}
async function attr(win, sel, name, i = 0) {
  try {
    return await win.evaluate(({ sel, name, i }) => {
      const el = document.querySelectorAll(sel)[i];
      return el ? el.getAttribute(name) : null;
    }, { sel, name, i });
  } catch {
    return null;
  }
}
async function attrs(win, sel, name) {
  try {
    return await win.evaluate(({ sel, name }) => Array.from(document.querySelectorAll(sel)).map((el) => el.getAttribute(name)), { sel, name });
  } catch {
    return [];
  }
}
async function texts(win, sel) {
  try {
    return await win.evaluate((sel) => Array.from(document.querySelectorAll(sel)).map((el) => String(el.textContent || '').replace(/\s+/g, ' ').trim()), sel);
  } catch {
    return [];
  }
}
async function elValue(win, sel, i = 0) {
  try {
    return await win.evaluate(({ sel, i }) => {
      const el = document.querySelectorAll(sel)[i];
      return el ? el.value : null;
    }, { sel, i });
  } catch {
    return null;
  }
}
async function isDisabled(win, sel, i = 0) {
  try {
    return await win.evaluate(({ sel, i }) => {
      const el = document.querySelectorAll(sel)[i];
      return el ? !!el.disabled : null;
    }, { sel, i });
  } catch {
    return null;
  }
}
async function waitText(win, sel, expected, { timeout = 10000, interval = 120, i = 0 } = {}) {
  let last = null;
  const got = await until(async () => {
    last = await text(win, sel, i);
    return matchText(last, expected) ? last : null;
  }, { timeout, interval });
  return got || null;
}
async function waitAttr(win, sel, name, expected, { timeout = 6000, interval = 100, i = 0 } = {}) {
  return !!(await until(async () => matchText(await attr(win, sel, name, i), expected), { timeout, interval }));
}
async function waitCount(win, sel, expected, { timeout = 10000, interval = 120 } = {}) {
  const pred = typeof expected === 'function' ? expected : (n) => n === expected;
  return !!(await until(async () => pred(await count(win, sel)), { timeout, interval }));
}
async function waitHash(win, expected, timeout = 8000) {
  return !!(await until(async () => matchText(hashOf(win.url()), expected), { timeout, interval: 80 }));
}
async function waitFn(fn, timeout = 6000, interval = 120) {
  return !!(await until(fn, { timeout, interval }));
}
async function click(win, sel, { i = 0, timeout = 8000 } = {}) {
  const loc = win.locator(sel).nth(i);
  try {
    await loc.waitFor({ state: 'visible', timeout });
    await loc.scrollIntoViewIfNeeded({ timeout: 2500 }).catch(() => undefined);
    await loc.click({ timeout: 5000 });
    await sleep(70);
    return true;
  } catch (err) {
    console.log(`  [WARN] clique falhou em ${sel} [${i}]: ${String(err && err.message ? err.message : err).split('\n').slice(0, 8).join(' | ')}`);
    return false;
  }
}
async function hover(win, sel, { i = 0, timeout = 6000 } = {}) {
  try {
    const loc = win.locator(sel).nth(i);
    await loc.waitFor({ state: 'visible', timeout });
    await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => undefined);
    await loc.hover({ timeout: 4000 });
    await sleep(120);
    return true;
  } catch {
    return false;
  }
}
async function fill(win, sel, value, { i = 0, timeout = 6000 } = {}) {
  try {
    const loc = win.locator(sel).nth(i);
    await loc.waitFor({ state: 'visible', timeout });
    await loc.fill(String(value), { timeout: 4000 });
    await sleep(60);
    return true;
  } catch (err) {
    console.log(`  [WARN] fill falhou em ${sel}: ${String(err && err.message ? err.message : err).split('\n')[0]}`);
    return false;
  }
}
async function selectOpt(win, sel, value, { i = 0, timeout = 5000 } = {}) {
  try {
    const loc = win.locator(sel).nth(i);
    await loc.waitFor({ state: 'visible', timeout });
    await loc.selectOption(String(value), { timeout: 4000 });
    await sleep(90);
    return true;
  } catch (err) {
    console.log(`  [WARN] selectOption falhou em ${sel}: ${String(err && err.message ? err.message : err).split('\n')[0]}`);
    return false;
  }
}
async function press(win, key) {
  await win.keyboard.press(key);
  await sleep(60);
}
async function blur(win) {
  try {
    await win.evaluate(() => {
      const el = document.activeElement;
      if (el && typeof el.blur === 'function') el.blur();
    });
  } catch {
    /* ignore */
  }
}
async function setRange(win, sel, value, { i = 0 } = {}) {
  try {
    await win.evaluate(({ sel, value, i }) => {
      const el = document.querySelectorAll(sel)[i];
      if (!el) throw new Error('range não encontrado: ' + sel);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(value));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, { sel, value: String(value), i });
    await sleep(90);
    return true;
  } catch (err) {
    console.log(`  [WARN] setRange falhou em ${sel}: ${String(err && err.message ? err.message : err).split('\n')[0]}`);
    return false;
  }
}
async function navSidebar(win, href) {
  const ok = await click(win, `a.nav-item[href="${href}"]`);
  if (!ok) return false;
  const active = await until(async () => {
    const cur = await attr(win, 'a.nav-item.is-active', 'href');
    return cur === href;
  }, { timeout: 7000, interval: 100 });
  await sleep(160);
  return !!active;
}
async function waitToast(win, expected, timeout = 3600) {
  const hit = await until(async () => {
    const list = await win.evaluate(() =>
      Array.from(document.querySelectorAll('.toast-msg')).map((e) => String(e.textContent || '').replace(/\s+/g, ' ').trim()),
    );
    return list.find((t) => (typeof expected === 'string' ? t.includes(expected) : expected.test(t))) || null;
  }, { timeout, interval: 90 });
  return hit || null;
}
async function getSettings(win) {
  return win.evaluate(() => window.bananaAni.getSettings()).catch(() => null);
}
async function getHistoryList(win) {
  return (await win.evaluate(() => window.bananaAni.getHistory()).catch(() => null)) || [];
}
async function getFavoritesList(win) {
  return (await win.evaluate(() => window.bananaAni.getFavorites()).catch(() => null)) || [];
}
async function getSearchHistory(win) {
  return (await win.evaluate(() => window.bananaAni.getSearchHistory()).catch(() => null)) || [];
}
async function getCatalog(win, params = { sort: 'catalog', page: 1 }) {
  return win.evaluate((p) => window.bananaAni.getCatalog(p), params).catch(() => null);
}
async function waitSettings(win, pred, timeout = 5000) {
  return (await until(async () => {
    const s = await getSettings(win);
    return s && pred(s) ? s : null;
  }, { timeout, interval: 100 })) || null;
}
async function waitHistory(win, episodeId, pred, timeout = 7000) {
  let last = null;
  const hit = await until(async () => {
    const list = await getHistoryList(win);
    last = list.find((h) => String(h.episodeId) === String(episodeId)) || null;
    return last && pred(last) ? last : null;
  }, { timeout, interval: 120 });
  return hit || null;
}
function canonSettings(s) {
  if (!s) return null;
  const round = (n, d) => Math.round(Number(n) * 10 ** d) / 10 ** d;
  const out = { ...s, defaultVolume: round(s.defaultVolume, 3), subtitleOffset: round(s.subtitleOffset, 1) };
  out.shortcuts = Object.fromEntries(Object.keys(s.shortcuts || {}).sort().map((k) => [k, s.shortcuts[k]]));
  return out;
}
function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}
function sameSettings(a, b) {
  return !!a && !!b && stableStringify(canonSettings(a)) === stableStringify(canonSettings(b));
}

// ---------------------------------------------------------------------------
// Player: estado do vídeo, overlays, HUD e espera de reprodução
// ---------------------------------------------------------------------------
async function videoState(win) {
  try {
    return await win.evaluate(() => {
      const v = document.querySelector('video');
      if (!v) return null;
      const err = v.error ? { code: v.error.code, msg: v.error.message || '' } : null;
      return {
        t: Number.isFinite(v.currentTime) ? v.currentTime : 0,
        dur: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0,
        paused: v.paused,
        ended: v.ended,
        ready: v.readyState,
        net: v.networkState,
        w: v.videoWidth,
        h: v.videoHeight,
        vol: Math.round(v.volume * 1000) / 1000,
        muted: v.muted,
        rate: v.playbackRate,
        err,
        src: v.currentSrc || v.src || '',
      };
    });
  } catch {
    return null;
  }
}
async function videoInfo(win) {
  const s = await videoState(win);
  if (!s) return null;
  const { w, h, ...rest } = s;
  return { ...rest, t: Number(s.t.toFixed(2)), dur: Number(s.dur.toFixed(2)), dims: `${s.w}x${s.h}` };
}
async function waitVideo(win, pred, timeout = 5000, interval = 80) {
  let last = null;
  const hit = await until(async () => {
    last = await videoState(win);
    return last && pred(last) ? last : null;
  }, { timeout, interval });
  return hit || null;
}
async function waitPlaying(win, opts = {}) {
  const {
    w,
    h,
    minTime = 0,
    titleRe,
    urlRe,
    srcRe,
    resumeFrom,
    durMin = 14.5,
    durMax = 18.5,
    timeout = 30000,
  } = opts;
  const t0 = Date.now();
  let firstT = null;
  let st = null;
  let title = '';
  let hash = '';
  while (Date.now() - t0 < timeout) {
    const overlay = await win
      .evaluate(() => {
        const el = document.querySelector(
          '[data-testid="player-info-error"], [data-testid="player-playback-error"], [data-testid="player-unavailable"]',
        );
        return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
      })
      .catch(() => '');
    if (overlay) {
      return { ok: false, reason: 'overlay', overlay, ms: Date.now() - t0, st, title, hash };
    }
    st = await videoState(win);
    title = await win.title().catch(() => '');
    hash = hashOf(win.url());
    if (
      st && st.ready >= 2 && !st.paused && !st.err && st.w === w && st.h === h &&
      (!srcRe || srcRe.test(st.src)) && (!urlRe || urlRe.test(hash)) && (!titleRe || titleRe.test(title))
    ) {
      if (firstT === null) firstT = st.t;
      if (resumeFrom !== undefined && firstT < resumeFrom - 0.85) {
        return { ok: false, reason: 'resume', firstT, resumeFrom, st, title, hash, ms: Date.now() - t0 };
      }
      const durOk = st.dur >= durMin && st.dur <= durMax;
      const timeOk = st.t > minTime;
      const resumeOk = resumeFrom === undefined || st.t >= resumeFrom - 0.85;
      if (durOk && timeOk && resumeOk) {
        return { ok: true, ms: Date.now() - t0, st, firstT, title, hash };
      }
    }
    await sleep(90);
  }
  return { ok: false, reason: 'timeout', ms: Date.now() - t0, st, title, hash };
}
async function requirePlaying(win, section, name, opts) {
  const r = await waitPlaying(win, opts);
  if (!r.ok) {
    fail(
      section,
      name,
      `${r.reason}${r.overlay ? ` overlay="${r.overlay.slice(0, 220)}"` : ''} title="${r.title}" hash="${r.hash}" st=${JSON.stringify(r.st)}${r.firstT !== undefined ? ` firstT=${r.firstT}` : ''}${r.resumeFrom !== undefined ? ` resumeFrom=${r.resumeFrom}` : ''}`,
    );
  }
  check(section, name, true, `${r.ms}ms t=${r.st.t.toFixed(2)} dur=${r.st.dur.toFixed(2)}`);
  return r;
}
async function showControls(win) {
  const points = [
    [700, 420],
    [420, 300],
    [980, 360],
    [640, 480],
    [300, 420],
    [1100, 300],
  ];
  for (let i = 0; i < points.length; i++) {
    try {
      await win.mouse.move(points[i][0], points[i][1]);
    } catch {
      /* ignore */
    }
    await sleep(75);
    const visible = await win
      .evaluate(() => {
        const c = document.querySelector('[data-testid="player-controls"]');
        const s = document.querySelector('[data-testid="player-shell"]');
        if (!c || !s) return false;
        const r = c.getBoundingClientRect();
        return !s.classList.contains('controls-hidden') && r.width > 10 && r.height > 10;
      })
      .catch(() => false);
    if (visible) {
      // Mantém o ponteiro sobre a barra de controles (área de respiro acima do
      // seletor de progresso): enquanto estiver sobre ela, o player não oculta
      // os controles, então o clique seguinte não disputa com o auto-hide.
      const box = await win
        .evaluate(() => {
          const c = document.querySelector('[data-testid="player-controls"]');
          if (!c) return null;
          const r = c.getBoundingClientRect();
          return { x: r.left + 24, y: r.top + 12 };
        })
        .catch(() => null);
      if (box) {
        await win.mouse.move(box.x, box.y).catch(() => undefined);
        await sleep(60);
      }
      return true;
    }
  }
  return false;
}
async function hudAfter(win, action, expected, timeout = 1400) {
  const cur = await text(win, '[data-testid="player-hud"]');
  if (cur && matchText(cur, expected)) {
    await until(async () => !(await text(win, '[data-testid="player-hud"]')), { timeout: 1500, interval: 40 });
  }
  // Observa o HUD dentro da página: o clique e a leitura do DOM não disputam o
  // mesmo canal do Playwright e o HUD (≈1,1 s) não se perde em picos de carga.
  await win
    .evaluate(() => {
      const prev = globalThis.__hudWatch;
      if (prev?.timer) clearInterval(prev.timer);
      const seen = [];
      let last = '';
      const sample = () => {
        const el = document.querySelector('[data-testid="player-hud"]');
        const t = el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
        if (t && t !== last) seen.push(t);
        last = t;
      };
      sample();
      globalThis.__hudWatch = { seen, timer: setInterval(sample, 15) };
    })
    .catch(() => undefined);
  const readSeen = async () => {
    try {
      return (await win.evaluate(() => {
        const w = globalThis.__hudWatch;
        if (!w) return [];
        const el = document.querySelector('[data-testid="player-hud"]');
        const t = el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
        if (t && w.seen[w.seen.length - 1] !== t) w.seen.push(t);
        return [...w.seen];
      })) || [];
    } catch {
      return [];
    }
  };
  const t0 = Date.now();
  const p = Promise.resolve().then(action);
  let found = null;
  while (Date.now() - t0 < timeout) {
    const seen = await readSeen();
    const hit = seen.find((t) => matchText(t, expected));
    if (hit) {
      found = hit;
      break;
    }
    await sleep(35);
  }
  await p.catch(() => undefined);
  let seen = await readSeen();
  if (!found) found = seen.find((t) => matchText(t, expected)) || null;
  try {
    await win.evaluate(() => {
      const w = globalThis.__hudWatch;
      if (w?.timer) clearInterval(w.timer);
      delete globalThis.__hudWatch;
    });
  } catch {
    /* ignore */
  }
  return { ok: !!found, text: found || '', seen };
}
async function pauseByButton(win) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await showControls(win);
    const clicked = await click(win, '[data-testid="play-pause"]');
    if (!clicked) {
      await sleep(120);
      continue;
    }
    return !!(await waitVideo(win, (s) => s.paused === true, 3500, 80));
  }
  return false;
}
async function pauseBySpace(win) {
  await blur(win);
  await press(win, 'Space');
  return !!(await waitVideo(win, (s) => s.paused === true, 1500, 80));
}
async function pauseKeyOrButton(win) {
  if (await pauseBySpace(win)) return true;
  return pauseByButton(win);
}
async function fsState(win) {
  try {
    return await win.evaluate(() => ({
      fs: !!document.fullscreenElement,
      cls: document.querySelector('[data-testid="player-shell"]')?.className || '',
      btn: document.querySelector('[data-testid="fullscreen-btn"]')?.getAttribute('aria-label') || '',
    }));
  } catch {
    return { fs: false, cls: '', btn: '' };
  }
}

// ---------------------------------------------------------------------------
// Imagens preguiçosas (LazyImage) — rola a página e os carrosséis até carregar tudo
// ---------------------------------------------------------------------------
async function waitImages(win, rootSel, timeout = 18000) {
  const t0 = Date.now();
  let latest = null;
  while (Date.now() - t0 < timeout) {
    const info = await win
      .evaluate((rootSel) => {
        const root = document.querySelector(rootSel);
        if (!root) return null;
        const all = Array.from(root.querySelectorAll('.lazy-img'));
        const loaded = all.filter((e) => e.classList.contains('is-loaded')).length;
        const error = all.filter((e) => e.classList.contains('is-error')).length;
        const pending = all.length - loaded - error;
        const content = document.getElementById('app-content');
        if (content) content.scrollTop += Math.round(content.clientHeight * 0.7);
        const sels = '.row-scroller, .landscape-row, .category-grid';
        root.querySelectorAll(sels).forEach((s) => {
          if (s.scrollWidth > s.clientWidth + 8) s.scrollLeft += Math.round(s.clientWidth * 0.7);
        });
        return { total: all.length, loaded, error, pending };
      }, rootSel)
      .catch(() => null);
    if (info) {
      latest = info;
      if (info.error > 0) return { ok: false, ...info };
      if (info.total > 0 && info.pending === 0 && info.loaded === info.total) {
        await win
          .evaluate((rootSel) => {
            const content = document.getElementById('app-content');
            if (content) content.scrollTop = 0;
            const root = document.querySelector(rootSel);
            root?.querySelectorAll('.row-scroller, .landscape-row, .category-grid').forEach((s) => {
              s.scrollLeft = 0;
            });
          }, rootSel)
          .catch(() => undefined);
        return { ok: true, ...info };
      }
    }
    // Ao chegar ao fim, volta ao topo para dar outra passada.
    await win
      .evaluate(() => {
        const content = document.getElementById('app-content');
        if (content && content.scrollTop >= content.scrollHeight - content.clientHeight - 6) content.scrollTop = 0;
        document.querySelectorAll('.row-scroller, .landscape-row, .category-grid').forEach((s) => {
          if (s.scrollWidth > s.clientWidth + 8 && s.scrollLeft >= s.scrollWidth - s.clientWidth - 6) s.scrollLeft = 0;
        });
      })
      .catch(() => undefined);
    await sleep(240);
  }
  return { ok: false, timeout: true, ...(latest || {}) };
}
async function checkImages(win, section, label, rootSel) {
  const r = await waitImages(win, rootSel);
  check(section, `${label}: todas as capas/imagens carregaram`, r.ok && r.total > 0 && r.error === 0, r);
  return r;
}

async function waitMangaReaderImages(win, section, label, expected) {
  const info = await until(async () => {
    const r = await win.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('[data-testid="manga-reader-image"]'));
      const frames = document.querySelectorAll('[data-testid="manga-page-frame"]').length;
      const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0).length;
      const broken = imgs.filter((i) => i.complete && i.naturalWidth === 0).length;
      return { frames, total: imgs.length, loaded, broken };
    });
    return r.frames >= expected && r.total >= expected && r.loaded >= Math.min(2, expected) && r.broken === 0 ? r : null;
  }, { timeout: 15000, interval: 150 });
  check(section, label, !!info, info || 'timeout aguardando páginas do mangá');
  return info;
}

// ---------------------------------------------------------------------------
// Fluxo principal
// ---------------------------------------------------------------------------
const startedAt = Date.now();
const SHOTS_WANTED = {};

async function main() {
  mock = await startMockApi();
  childEnv = { ...process.env };
  delete childEnv.ELECTRON_RENDERER_URL;
  delete childEnv.VITE_DEV_SERVER_URL;
  delete childEnv.ELECTRON_RUN_AS_NODE;
  childEnv.BANANAANI_API_BASE = mock.url;
  childEnv.BANANAANI_MANGADEX_API_BASE = mock.url;
  childEnv.BANANAANI_USER_DATA = USER_DATA;
  childEnv.BANANAANI_UPDATE_URL = `${mock.url}/update/manifest.json`;
  childEnv.BANANAANI_TEST_SESSION = JSON.stringify({
    token: TOKEN,
    profile: {
      id: mock.state.user.uuid,
      name: mock.state.user.user_name,
      email: mock.state.user.user_email,
      bio: mock.state.user.bio,
    },
  });

  let app1 = null;
  let win1 = null;
  let app2 = null;
  let win2 = null;
  let app3 = null;
  let win3 = null;
  let snapshot1 = null;
  try {
    // =====================================================================
    // A. Inicialização e página inicial
    // =====================================================================
    const boot1 = await launchApp();
    app1 = boot1.app;
    win1 = boot1.win;
    await waitUntilNeed('A', 'Janela principal e página inicial visíveis', () => count(win1, '[data-testid="home-page"]').then((n) => n === 1), 20000, 150);
    const init = await win1.evaluate(() => window.bananaAni.bootstrap());
    check('A', 'Bootstrap em modo live', init && init.mode === 'live', init && init.mode);
    check('A', 'Perfil autenticado carregado (Testador)', init && init.profile && init.profile.name === 'Testador', init && init.profile);
    check('A', 'Pasta de dados isolada do teste respeitada', init && normPath(init.userDataPath) === normPath(USER_DATA), init && init.userDataPath);
    const hero = await waitTextNeed('A', 'Destaque principal do catálogo real (mock oficial)', win1, '.hero-title', 'Aventura Estelar', { timeout: 15000 });
    const heroHref = await attr(win1, '[data-testid="hero-play"]', 'href');
    check('A', 'Botão do destaque aponta para o primeiro episódio', heroHref === '#/assistir/1011?anime=101', heroHref);
    await waitCountNeed('A', 'Três categorias em destaque na home', win1, '.category-tile', 3, { timeout: 10000 });
    await waitCountNeed('A', 'Dois títulos recém-adicionados na home', win1, '.landscape-new', 2, { timeout: 10000 });
    const homeHeadings = await texts(win1, '[data-testid^="home-row-"] .row-heading h2');
    check('A', 'Fileiras da home na ordem esperada', JSON.stringify(homeHeadings) === JSON.stringify(['Em alta', 'Recém adicionados', 'Recomendados', 'Ação']), homeHeadings);
    const catA = await waitUntilNeed('A', 'Sincronização do catálogo conclui com 30 animes e 3 mangás', async () => {
      const r = await getCatalog(win1, { sort: 'catalog', page: 1 });
      return r && r.sync && r.sync.synced && !r.sync.running && r.sync.animeCount === 30 && r.sync.mangaCount === 3 && r.total === 30 && r.items.length === 24 ? r : null;
    }, 25000, 250, (r) => `sync=${JSON.stringify(r && r.sync)} total=${r && r.total} itens=${r && r.items && r.items.length}`);
    check('A', 'Página 1 do catálogo tem 24 itens', catA.items.length === 24, catA.items.length);
    await checkImages(win1, 'A', 'Home', '[data-testid="home-page"]');
    await shot(win1, '01-home');
    await waitTextNeed('A', 'Marca Banana Ani exibida na barra lateral', win1, '.sidebar .brand-text', 'Banana Ani', { timeout: 5000 });
    const navHrefs = await attrs(win1, 'a.nav-item', 'href');
    check('A', 'Navegação lateral completa', JSON.stringify(navHrefs) === JSON.stringify(['#/', '#/catalogo', '#/buscar', '#/mangas', '#/favoritos', '#/historico', '#/perfil', '#/configuracoes']), navHrefs);
    check('A', 'Item ativo inicial é Início', (await attr(win1, 'a.nav-item.is-active', 'href')) === '#/');

    // =====================================================================
    // B. Catálogo, paginação, filtros, ordenação e categorias
    // =====================================================================
    await goto(win1, 'B', '#/catalogo');
    await waitTextNeed('B', 'Título da página Catálogo', win1, '[data-testid="catalog-title"]', 'Catálogo');
    await waitTextNeed('B', 'Subtítulo com total de 30 títulos', win1, '[data-testid="catalog-subtitle"]', '30 títulos no catálogo');
    await waitCountNeed('B', 'Grade do catálogo com 24 cards na página 1', win1, '[data-testid="catalog-grid"] .anime-card', 24);
    check('B', 'Botão de próxima página habilitado', (await isDisabled(win1, '[data-testid="catalog-next"]')) === false);
    await click(win1, '[data-testid="catalog-next"]');
    await waitTextNeed('B', 'Página 2 do catálogo indicada no subtítulo', win1, '[data-testid="catalog-subtitle"]', '30 títulos no catálogo • página 2');
    await waitCountNeed('B', 'Página 2 tem os 6 títulos restantes', win1, '[data-testid="catalog-grid"] .anime-card', 6);
    await waitTextNeed('B', 'Indicador de página mostra Página 2', win1, '[data-testid="catalog-page-info"]', 'Página 2');
    await click(win1, '[data-testid="catalog-prev"]');
    await waitCountNeed('B', 'Voltar para página 1 restaura 24 cards', win1, '[data-testid="catalog-grid"] .anime-card', 24);
    await click(win1, '[data-testid="catalog-cat-acao"]');
    await waitTextNeed('B', 'Filtro de categoria Ação aplicado', win1, '[data-testid="catalog-title"]', 'Ação');
    await waitTextNeed('B', 'Categoria Ação tem 28 títulos', win1, '[data-testid="catalog-subtitle"]', '28 títulos no catálogo');
    await waitCountNeed('B', 'Categoria Ação mostra 24 cards', win1, '[data-testid="catalog-grid"] .anime-card', 24);
    await click(win1, '[data-testid="catalog-clear-filters"]');
    await waitTextNeed('B', 'Limpar filtros volta ao título Catálogo', win1, '[data-testid="catalog-title"]', 'Catálogo');
    await waitTextNeed('B', 'Limpar filtros restaura 30 títulos', win1, '[data-testid="catalog-subtitle"]', '30 títulos no catálogo');
    await waitCountNeed('B', 'Limpar filtros restaura 24 cards', win1, '[data-testid="catalog-grid"] .anime-card', 24);
    await click(win1, '[data-testid="sort-popular"]');
    await waitTextNeed('B', 'Ordenação Populares mostra título correspondente', win1, '[data-testid="catalog-title"]', 'Populares');
    const popIds = await waitUntilNeed('B', 'Populares ordena 101 e 102 no topo', async () => {
      const ids = await attrs(win1, '[data-testid="catalog-grid"] .anime-card', 'data-anime-id');
      return ids.slice(0, 2).join(',') === '101,102' ? ids : null;
    }, 6000, 120);
    check('B', 'Ranking de populares respeita mock (101, 102)', popIds[0] === '101' && popIds[1] === '102', popIds.slice(0, 4));
    await click(win1, '[data-testid="sort-recent"]');
    await waitTextNeed('B', 'Ordenação Recentes mostra título correspondente', win1, '[data-testid="catalog-title"]', 'Recentes');
    await waitUntilNeed('B', 'Recentes ordena 104, 103, 101, 102 no topo', async () => {
      const ids = await attrs(win1, '[data-testid="catalog-grid"] .anime-card', 'data-anime-id');
      return ids.slice(0, 4).join(',') === '104,103,101,102' ? ids : null;
    }, 6000, 120);
    await click(win1, '[data-testid="catalog-clear-filters"]');
    await waitTextNeed('B', 'Catálogo restaurado após ordenação', win1, '[data-testid="catalog-title"]', 'Catálogo');
    await waitCountNeed('B', 'Catálogo restaurado com 24 cards', win1, '[data-testid="catalog-grid"] .anime-card', 24);
    await checkImages(win1, 'B', 'Catálogo', '[data-testid="catalog-page"]');
    await shot(win1, '02-catalogo');
    await goto(win1, 'B', '#/');
    await waitUntilNeed('B', 'Home pronta para atalho de categoria', () => count(win1, '[data-testid="home-category-aventura"]').then((n) => n === 1), 10000, 150);
    await click(win1, '[data-testid="home-category-aventura"]');
    await waitUntilNeed('B', 'Atalho de categoria navega para catálogo filtrado', async () => hashOf(win1.url()) === '#/catalogo?cat=aventura', 6000, 100);
    await waitTextNeed('B', 'Categoria Aventura aplicada pelo atalho', win1, '[data-testid="catalog-title"]', 'Aventura');
    await waitTextNeed('B', 'Categoria Aventura tem 2 títulos', win1, '[data-testid="catalog-subtitle"]', '2 títulos no catálogo');
    await waitUntilNeed('B', 'Categoria Aventura lista exatamente 101 e 103', async () => {
      const ids = await attrs(win1, '[data-testid="catalog-grid"] .anime-card', 'data-anime-id');
      return ids.length === 2 && [...ids].sort().join(',') === '101,103';
    }, 8000, 150);
    await checkImages(win1, 'B', 'Catálogo filtrado', '[data-testid="catalog-page"]');
    // =====================================================================
    // C. Busca (animes e mangás), sugestões e histórico de buscas
    // =====================================================================
    await goto(win1, 'C', '#/buscar');
    await waitTextNeed('C', 'Cabeçalho da busca de animes', win1, '[data-testid="search-page"] .search-hero h1', 'O que você quer assistir?');
    await waitUntilNeed('C', 'Sugestões populares exibem 6 animes com 101 primeiro', async () => {
      const ids = await attrs(win1, '[data-testid="search-suggestions"] .anime-card', 'data-anime-id');
      return ids.length === 6 && ids[0] === '101' ? ids : null;
    }, 10000, 150);
    await fill(win1, '[data-testid="topbar-search-input"]', 'estelar');
    await win1.keyboard.press('Enter');
    await waitUntilNeed('C', 'Busca pela barra superior navega para ?q=estelar', async () => hashOf(win1.url()) === '#/buscar?q=estelar', 6000, 100);
    await waitCountNeed('C', 'Busca "estelar" encontra 1 anime', win1, '[data-testid="search-grid"] a.anime-card[data-anime-id="101"]', 1, { timeout: 8000 });
    await waitTextNeed('C', 'Contador mostra 1 título encontrado', win1, '[data-testid="search-results"] .section-heading-row p', '1 título encontrado');
    await fill(win1, '[data-testid="search-input"]', 'comédia');
    await click(win1, '[data-testid="search-submit"]');
    await waitUntilNeed('C', 'Busca por "comédia" reflete na URL', async () => hashOf(win1.url()) === '#/buscar?q=comédia', 6000, 100);
    await waitUntilNeed('C', 'Busca "comédia" encontra 103 e 104', async () => {
      const ids = await attrs(win1, '[data-testid="search-grid"] a.anime-card', 'data-anime-id');
      return ids.length === 2 && sameSet(ids, ['103', '104']) ? ids : null;
    }, 8000, 150);
    await waitTextNeed('C', 'Contador mostra 2 títulos encontrados', win1, '[data-testid="search-results"] .section-heading-row p', '2 títulos encontrados');
    await click(win1, '[data-testid="search-clear"]');
    await waitUntilNeed('C', 'Limpar campo volta para /buscar', async () => hashOf(win1.url()) === '#/buscar', 5000, 100);
    await waitCountNeed('C', 'Histórico de buscas lista "estelar" e "comédia"', win1, '[data-testid^="search-history-item-"]', 2, { timeout: 5000 });
    check('C', 'Histórico contém os dois termos buscados', (await count(win1, '[data-testid="search-history-item-estelar"]')) === 1 && (await count(win1, '[data-testid="search-history-item-comédia"]')) === 1);
    await click(win1, '[data-testid="search-history-item-estelar"]');
    await waitUntilNeed('C', 'Clicar no histórico refaz a busca "estelar"', async () => hashOf(win1.url()) === '#/buscar?q=estelar', 6000, 100);
    await waitCountNeed('C', 'Busca refeita pelo histórico mostra 101', win1, '[data-testid="search-grid"] a.anime-card[data-anime-id="101"]', 1, { timeout: 8000 });
    await goto(win1, 'C', '#/buscar');
    await waitUntilNeed('C', 'Campo de histórico disponível novamente', () => count(win1, '[data-testid="search-history-item-estelar"]').then((n) => n === 1), 5000, 120);
    await click(win1, '[data-testid="search-history-clear"]');
    await waitCountNeed('C', 'Limpar histórico remove os chips', win1, '[data-testid="search-history"]', 0, { timeout: 5000 });
    check('C', 'Histórico de buscas persistido fica vazio', (await getSearchHistory(win1)).length === 0, await getSearchHistory(win1));
    await fill(win1, '[data-testid="search-input"]', 'xyzabc');
    await click(win1, '[data-testid="search-submit"]');
    await waitTextNeed('C', 'Busca sem resultados mostra estado vazio', win1, '[data-testid="search-results"] .empty-state h3', 'Nenhum resultado encontrado', { timeout: 8000 });
    await waitTextNeed('C', 'Ação do estado vazio é "Limpar busca"', win1, '[data-testid="search-results"] .empty-action button', 'Limpar busca');
    await click(win1, '[data-testid="search-results"] .empty-action button');
    await waitUntilNeed('C', 'Limpar busca sem resultados volta para /buscar', async () => hashOf(win1.url()) === '#/buscar', 5000, 100);
    await waitCountNeed('C', 'Sugestões reaparecem após limpar', win1, '[data-testid="search-suggestions"] .anime-card', 6, { timeout: 8000 });
    await click(win1, '[data-testid="search-tab-manga"]');
    await waitTextNeed('C', 'Aba de mangás muda o título da busca', win1, '[data-testid="search-page"] .search-hero h1', 'Encontrar mangás');
    await waitUntilNeed('C', 'Aba de mangás reflete tipo=manga na URL', async () => hashOf(win1.url()) === '#/buscar?tipo=manga', 5000, 100);
    await fill(win1, '[data-testid="search-input"]', 'vento');
    await click(win1, '[data-testid="search-submit"]');
    await waitUntilNeed('C', 'Busca de mangá por "vento" atualiza URL', async () => hashOf(win1.url()) === '#/buscar?tipo=manga&q=vento', 6000, 100);
    await waitCountNeed('C', 'Busca "vento" encontra o mangá 501', win1, '[data-testid="search-grid"].manga-grid a.manga-card[data-manga-id="501"]', 1, { timeout: 8000 });
    await waitTextNeed('C', 'Contador mostra 1 mangá encontrado', win1, '[data-testid="search-results"] .section-heading-row p', '1 mangá encontrado');
    await fill(win1, '[data-testid="search-input"]', 'comédia');
    await click(win1, '[data-testid="search-submit"]');
    await waitCountNeed('C', 'Busca "comédia" encontra o mangá 502', win1, '[data-testid="search-grid"].manga-grid a.manga-card[data-manga-id="502"]', 1, { timeout: 8000 });
    await waitTextNeed('C', 'Contador de mangá mostra 1 mangá encontrado', win1, '[data-testid="search-results"] .section-heading-row p', '1 mangá encontrado');
    await fill(win1, '[data-testid="search-input"]', 'inexistente');
    await click(win1, '[data-testid="search-submit"]');
    await waitTextNeed('C', 'Busca de mangá sem resultados mostra estado vazio', win1, '[data-testid="search-results"] .empty-state h3', 'Nenhum resultado encontrado', { timeout: 8000 });
    const mangaEmptyDesc = await text(win1, '[data-testid="search-results"] .empty-state p');
    check('C', 'Descrição do vazio de mangás orienta corretamente', !!mangaEmptyDesc && mangaEmptyDesc.includes('Não encontramos mangás'), mangaEmptyDesc);
    // =====================================================================
    // D. Mangás: feed, busca, detalhes, fonte externa, erro/retry e refresh
    // =====================================================================
    await goto(win1, 'D', '#/mangas');
    await waitCountNeed('D', 'Feed de mangás exibe 4 cards nas fileiras', win1, '[data-testid="manga-feed"] a.manga-card', 4, { timeout: 10000 });
    await waitTextNeed('D', 'Primeira fileira de mangás é "Os mais lidos"', win1, '[data-testid="manga-row-manga-row-1"] h2', 'Os mais lidos');
    const row1 = await attrs(win1, '[data-testid="manga-row-manga-row-1"] a.manga-card', 'data-manga-id');
    check('D', 'Fileira "Os mais lidos" ordena 501 e 503', row1.join(',') === '501,503', row1);
    await waitTextNeed('D', 'Segunda fileira de mangás é "Recomendados"', win1, '[data-testid="manga-row-manga-row-2"] h2', 'Recomendados');
    const row2 = await attrs(win1, '[data-testid="manga-row-manga-row-2"] a.manga-card', 'data-manga-id');
    check('D', 'Fileira "Recomendados" ordena 502 e 501', row2.join(',') === '502,501', row2);
    await checkImages(win1, 'D', 'Mangás', '[data-testid="manga-page"]');
    await shot(win1, '04-mangas');
    await fill(win1, '[data-testid="manga-search-input"]', 'vento');
    await click(win1, '[data-testid="manga-search-submit"]');
    await waitUntilNeed('D', 'Busca de mangá na página navega para ?q=vento', async () => hashOf(win1.url()) === '#/mangas?q=vento', 6000, 100);
    await waitCountNeed('D', 'Resultado de busca de mangá tem 1 card', win1, '[data-testid="manga-search-results"] [data-testid="manga-grid"] a.manga-card', 1, { timeout: 8000 });
    check('D', 'Busca "vento" retorna o mangá 501', (await count(win1, '[data-testid="manga-grid"] a.manga-card[data-manga-id="501"]')) === 1);
    await waitTextNeed('D', 'Contador de mangás mostra 1 mangá encontrado', win1, '[data-testid="manga-search-results"] .section-heading-row p', '1 mangá encontrado');
    await fill(win1, '[data-testid="manga-search-input"]', 'ação');
    await click(win1, '[data-testid="manga-search-submit"]');
    await waitUntilNeed('D', 'Busca de mangá por "ação" retorna 501 e 503', async () => {
      const ids = await attrs(win1, '[data-testid="manga-grid"] a.manga-card', 'data-manga-id');
      return ids.length === 2 && sameSet(ids, ['501', '503']) ? ids : null;
    }, 8000, 150);
    await waitTextNeed('D', 'Contador mostra 2 mangás encontrados', win1, '[data-testid="manga-search-results"] .section-heading-row p', '2 mangás encontrados');
    await fill(win1, '[data-testid="manga-search-input"]', 'inexistente');
    await click(win1, '[data-testid="manga-search-submit"]');
    await waitTextNeed('D', 'Busca de mangá sem resultados exibe vazio', win1, '[data-testid="manga-page"] .empty-state h3', 'Nenhum mangá encontrado', { timeout: 8000 });
    await waitTextNeed('D', 'Estado vazio de mangá oferece Limpar busca', win1, '[data-testid="manga-page"] .empty-action button', 'Limpar busca');
    await click(win1, '[data-testid="manga-search-clear"]');
    await waitUntilNeed('D', 'Limpar busca de mangá volta para /mangas', async () => hashOf(win1.url()) === '#/mangas', 5000, 100);
    await waitCountNeed('D', 'Feed de mangás volta com 4 cards', win1, '[data-testid="manga-feed"] a.manga-card', 4, { timeout: 8000 });
    // --- Mangá 502 (capítulos MangaDex): lista de capítulos + leitor real ---
    await click(win1, '[data-testid="manga-row-manga-row-2"] a.manga-card[data-manga-id="502"]');
    await waitUntilNeed('D', 'Card de mangá 502 abre #/manga/502', async () => hashOf(win1.url()) === '#/manga/502', 6000, 100);
    await waitTextNeed('D', 'Detalhe do mangá 502 mostra título', win1, '[data-testid="manga-title"]', 'Escola Mágica', { timeout: 8000 });
    const meta502 = await text(win1, '[data-testid="manga-detail-page"] .anime-meta');
    check('D', 'Metadados do mangá 502 (autor, ano, fonte)', !!meta502 && meta502.includes('Mina Aoki') && meta502.includes('2020') && meta502.includes('MangaDex'), meta502);
    const genres502 = await texts(win1, '[data-testid="manga-genres"] .genre-chip');
    check('D', 'Gêneros do mangá 502', genres502.includes('Comédia') && genres502.includes('Aventura'), genres502);
    const syn502 = await text(win1, '[data-testid="manga-synopsis"]');
    check('D', 'Sinopse do mangá 502 exibida', !!syn502 && syn502.includes('Estudantes aprendem magia'), syn502);
    await waitCountNeed('D', 'Detalhe do mangá 502 lista 2 capítulos', win1, '[data-testid="manga-chapter-item"]', 2, { timeout: 8000 });
    const chapters502 = await texts(win1, '[data-testid="manga-chapter-item"] strong');
    check('D', 'Capítulos do mangá 502 vêm em ordem de leitura', chapters502.length === 2 && chapters502[0].includes('Primeira aula') && chapters502[1].includes('Feitiço perdido'), chapters502);
    const chapterMeta502 = await text(win1, '[data-testid="manga-chapter-item"] small');
    check('D', 'Capítulo do MangaDex exibe a fonte', !!chapterMeta502 && chapterMeta502.includes('MangaDex'), chapterMeta502);
    const detailText502 = await text(win1, '[data-testid="manga-chapters-card"]');
    check('D', 'Aviso de leitor indisponível foi removido do detalhe', (await count(win1, '[data-testid="manga-reader-notice"]')) === 0 && !!detailText502 && !detailText502.includes('não está disponível'), detailText502);
    await waitTextNeed('D', 'Botão "Ler capítulo 1" no detalhe do mangá', win1, '[data-testid="manga-read-start"]', 'Ler capítulo 1');
    check('D', 'Mangá sem fonte externa não mostra link de fonte', (await count(win1, '[data-testid="manga-source-link"]')) === 0);

    // Leitura pelo MangaDex: falha 5xx + retry, páginas, próximo/anterior e volta ao detalhe
    mock.failOnce('/at-home/server/', 1);
    await click(win1, '[data-testid="manga-chapter-item"][data-chapter-id="50201"]');
    await waitUntilNeed('D', 'Capítulo 50201 abre a rota do leitor', async () => hashOf(win1.url()) === '#/manga/502/capitulo/50201', 6000, 100);
    await waitTextNeed('D', 'Falha no MangaDex exibe estado de erro do leitor', win1, '[data-testid="manga-reader-error"] h2', 'Não foi possível abrir o capítulo', { timeout: 8000 });
    const readErrMdx = await text(win1, '[data-testid="manga-reader-error"] p');
    check('D', 'Mensagem amigável de falha no MangaDex', !!readErrMdx && readErrMdx.includes('MangaDex'), readErrMdx);
    await click(win1, '[data-testid="manga-reader-retry"]');
    await waitTextNeed('D', 'Leitor do MangaDex mostra o título do capítulo', win1, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 1 — Primeira aula', { timeout: 10000 });
    await waitMangaReaderImages(win1, 'D', 'Leitor do MangaDex carrega as 3 páginas', 3);
    await waitCountNeed('D', 'Leitor lista os 2 capítulos no seletor', win1, '[data-testid="manga-reader-select"] option', 2, { timeout: 6000 });
    const readerMetaMdx = await text(win1, '[data-testid="manga-reader-meta"]');
    check('D', 'Leitor informa 3 páginas e fonte MangaDex', !!readerMetaMdx && readerMetaMdx.includes('3 páginas') && readerMetaMdx.includes('MangaDex'), readerMetaMdx);
    check('D', 'Primeiro capítulo desabilita Anterior e habilita Próximo', (await isDisabled(win1, '[data-testid="manga-reader-prev"]')) === true && (await isDisabled(win1, '[data-testid="manga-reader-next"]')) === false);
    await shot(win1, '08-manga-reader');
    await click(win1, '[data-testid="manga-reader-next"]');
    await waitUntilNeed('D', 'Próximo capítulo do MangaDex abre 50202', async () => hashOf(win1.url()) === '#/manga/502/capitulo/50202', 6000, 100);
    await waitTextNeed('D', 'Leitor atualiza para o capítulo 2 do MangaDex', win1, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 2 — Feitiço perdido', { timeout: 10000 });
    await waitMangaReaderImages(win1, 'D', 'Páginas do capítulo 2 do MangaDex carregam', 3);
    check('D', 'Último capítulo desabilita Próximo e habilita Anterior', (await isDisabled(win1, '[data-testid="manga-reader-next"]')) === true && (await isDisabled(win1, '[data-testid="manga-reader-prev"]')) === false);
    await click(win1, '[data-testid="manga-reader-prev"]');
    await waitUntilNeed('D', 'Botão Anterior volta para o capítulo 50201', async () => hashOf(win1.url()) === '#/manga/502/capitulo/50201', 6000, 100);
    await waitTextNeed('D', 'Leitor volta ao capítulo 1 do MangaDex', win1, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 1 — Primeira aula', { timeout: 10000 });
    const readerWindowTitle = await win1.title();
    check('D', 'Título da janela identifica o capítulo lido', readerWindowTitle.includes('Capítulo 1') && readerWindowTitle.includes('Escola Mágica') && readerWindowTitle.includes('Banana Ani'), readerWindowTitle);
    await click(win1, '[data-testid="manga-reader-back"]');
    await waitUntilNeed('D', 'Voltar do leitor retorna ao detalhe do mangá 502', async () => hashOf(win1.url()) === '#/manga/502', 6000, 100);
    await waitTextNeed('D', 'Detalhe do mangá 502 recarrega após a leitura', win1, '[data-testid="manga-title"]', 'Escola Mágica', { timeout: 8000 });
    await click(win1, '[data-testid="manga-back"]');
    await waitUntilNeed('D', 'Voltar do detalhe do mangá 502 retorna para /mangas', async () => hashOf(win1.url()) === '#/mangas', 5000, 100);
    await waitCountNeed('D', 'Feed de mangás recarrega ao voltar do 502', win1, '[data-testid="manga-feed"] a.manga-card', 4, { timeout: 8000 });

    // --- Mangá 501 (fonte Tomato Animes): erro/retry nos capítulos e nas páginas + teclado ---
    mock.failOnce('/manga/chapters/query/501', 1);
    await click(win1, '[data-testid="manga-row-manga-row-1"] a.manga-card[data-manga-id="501"]');
    await waitUntilNeed('D', 'Card de mangá 501 abre #/manga/501', async () => hashOf(win1.url()) === '#/manga/501', 6000, 100);
    await waitTextNeed('D', 'Detalhe do mangá 501 mostra título', win1, '[data-testid="manga-title"]', 'Crônica do Vento', { timeout: 8000 });
    await waitCountNeed('D', 'Falha ao listar capítulos exibe aviso com retry', win1, '[data-testid="manga-chapters-error"]', 1, { timeout: 8000 });
    const chaptersErr501 = await text(win1, '[data-testid="manga-chapters-error"] p');
    check('D', 'Erro de capítulos informa problema do servidor', !!chaptersErr501 && chaptersErr501.includes('problemas no momento'), chaptersErr501);
    await click(win1, '[data-testid="manga-chapters-retry"]');
    await waitCountNeed('D', 'Retry carrega os 2 capítulos do mangá 501', win1, '[data-testid="manga-chapter-item"]', 2, { timeout: 8000 });
    await waitCountNeed('D', 'Estado de erro dos capítulos some após retry', win1, '[data-testid="manga-chapters-error"]', 0, { timeout: 5000 });
    const chapterMeta501 = await text(win1, '[data-testid="manga-chapter-item"] small');
    check('D', 'Capítulo do Tomato exibe a fonte', !!chapterMeta501 && chapterMeta501.includes('Tomato Animes'), chapterMeta501);
    check('D', 'Detalhe do mangá 501 não exibe mais aviso de leitor indisponível', (await count(win1, '[data-testid="manga-reader-notice"]')) === 0);

    mock.failOnce('/manga/pages/query/50101', 1);
    await click(win1, '[data-testid="manga-chapter-item"][data-chapter-id="50101"]');
    await waitUntilNeed('D', 'Capítulo 50101 abre a rota do leitor', async () => hashOf(win1.url()) === '#/manga/501/capitulo/50101', 6000, 100);
    await waitTextNeed('D', 'Falha nas páginas do Tomato exibe erro com retry', win1, '[data-testid="manga-reader-error"] h2', 'Não foi possível abrir o capítulo', { timeout: 8000 });
    const readErrTomato = await text(win1, '[data-testid="manga-reader-error"] p');
    check('D', 'Erro de páginas do Tomato informa problema do servidor', !!readErrTomato && readErrTomato.includes('problemas no momento'), readErrTomato);
    await click(win1, '[data-testid="manga-reader-retry"]');
    await waitTextNeed('D', 'Leitor do Tomato mostra o capítulo 1', win1, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 1 — O vento começa', { timeout: 10000 });
    await waitMangaReaderImages(win1, 'D', 'Leitor do Tomato carrega as 3 páginas', 3);
    const readerMetaTomato = await text(win1, '[data-testid="manga-reader-meta"]');
    check('D', 'Leitor do Tomato informa 3 páginas e fonte Tomato Animes', !!readerMetaTomato && readerMetaTomato.includes('3 páginas') && readerMetaTomato.includes('Tomato Animes'), readerMetaTomato);
    check('D', 'Capítulos e páginas do Tomato consultados com autenticação', ['/manga/chapters/query/501', '/manga/pages/query/50101'].every((p) => mock.state.requests.some((r) => r.path === p)));
    await win1.evaluate(() => { const el = document.activeElement; if (el && el.blur) el.blur(); });
    await press(win1, 'ArrowRight');
    await waitUntilNeed('D', 'Seta direita avança para o capítulo 50102', async () => hashOf(win1.url()) === '#/manga/501/capitulo/50102', 6000, 100);
    await waitTextNeed('D', 'Leitor mostra o capítulo 2 do mangá 501', win1, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 2 — Além das colinas', { timeout: 10000 });
    await waitMangaReaderImages(win1, 'D', 'Páginas do capítulo 50102 carregam', 3);
    await shot(win1, '09-manga-reader-tomato');
    await click(win1, '[data-testid="manga-reader-back"]');
    await waitUntilNeed('D', 'Voltar do leitor do Tomato retorna ao detalhe 501', async () => hashOf(win1.url()) === '#/manga/501', 6000, 100);
    await waitCountNeed('D', 'Detalhe 501 recarrega com os 2 capítulos após a leitura', win1, '[data-testid="manga-chapter-item"]', 2, { timeout: 8000 });
    await click(win1, '[data-testid="manga-back"]');
    await waitUntilNeed('D', 'Voltar do detalhe 501 retorna para /mangas', async () => hashOf(win1.url()) === '#/mangas', 5000, 100);
    await waitCountNeed('D', 'Feed de mangás recarrega ao voltar do 501', win1, '[data-testid="manga-feed"] a.manga-card', 4, { timeout: 8000 });

    // --- Mangá 503: fonte externa e capítulo de fonte não compatível ---
    await click(win1, '[data-testid="manga-row-manga-row-1"] a.manga-card[data-manga-id="503"]');
    await waitUntilNeed('D', 'Card de mangá 503 abre #/manga/503', async () => hashOf(win1.url()) === '#/manga/503', 6000, 100);
    await waitTextNeed('D', 'Detalhe do mangá 503 mostra título', win1, '[data-testid="manga-title"]', 'Lâmina Silenciosa', { timeout: 8000 });
    await waitCountNeed('D', 'Mangá 503 com fonte externa mostra botão de abrir fonte', win1, '[data-testid="manga-source-link"]', 1, { timeout: 6000 });
    await waitCountNeed('D', 'Mangá 503 lista 1 capítulo', win1, '[data-testid="manga-chapter-item"]', 1, { timeout: 8000 });
    await click(win1, '[data-testid="manga-source-link"]');
    await waitUntilNeed('D', 'Fonte externa do mangá 503 é aberta via shell', async () => {
      const e = await getE2E(app1);
      return e.openedExternal.some((u) => String(u).includes('https://exemplo.test/lamina-silenciosa'));
    }, 5000, 120);
    await click(win1, '[data-testid="manga-chapter-item"][data-chapter-id="50301"]');
    await waitUntilNeed('D', 'Capítulo 50301 abre a rota do leitor', async () => hashOf(win1.url()) === '#/manga/503/capitulo/50301', 6000, 100);
    await waitTextNeed('D', 'Leitor explica que a fonte externa não é compatível', win1, '[data-testid="manga-reader-error"] p', /NineManga BR/, { timeout: 8000 });
    const unsupported503 = await text(win1, '[data-testid="manga-reader-error"] p');
    check('D', 'Mensagem de fonte externa orienta o usuário', !!unsupported503 && unsupported503.includes('não é compatível'), unsupported503);
    await click(win1, '[data-testid="manga-reader-back"]');
    await waitUntilNeed('D', 'Voltar do leitor 503 retorna ao detalhe', async () => hashOf(win1.url()) === '#/manga/503', 6000, 100);
    await waitTextNeed('D', 'Detalhe do mangá 503 recarrega após voltar do leitor', win1, '[data-testid="manga-title"]', 'Lâmina Silenciosa', { timeout: 8000 });
    await click(win1, '[data-testid="manga-back"]');
    await waitUntilNeed('D', 'Voltar do mangá 503 retorna para /mangas', async () => hashOf(win1.url()) === '#/mangas', 5000, 100);
    await waitCountNeed('D', 'Feed de mangás disponível antes do refresh', win1, '[data-testid="manga-feed"] a.manga-card', 4, { timeout: 8000 });
    const searchReqsBefore = mock.state.requests.filter((r) => r.path === '/v2/content/search').length;
    await win1.evaluate(() => window.bananaAni.clearCache());
    mock.failOnce('/v2/manga/feed', 1);
    await click(win1, '[data-testid="manga-refresh"]');
    await waitCountNeed('D', 'Falha no feed de mangás exibe estado de erro', win1, '[data-testid="manga-page"] .error-state', 1, { timeout: 8000 });
    await waitTextNeed('D', 'Título do erro de mangás', win1, '[data-testid="manga-page"] .error-state h3', 'Não foi possível carregar');
    const errManga = await text(win1, '[data-testid="manga-page"] .error-state p');
    check('D', 'Mensagem amigável de erro do servidor', !!errManga && errManga.includes('problemas no momento'), errManga);
    await waitTextNeed('D', 'Botão Tentar novamente no erro de mangás', win1, '[data-testid="manga-page"] .error-state button.btn-primary', 'Tentar novamente');
    check('D', 'Feed some durante o erro', (await count(win1, '[data-testid="manga-feed"] a.manga-card')) === 0);
    await click(win1, '[data-testid="manga-page"] .error-state button.btn-primary');
    await waitCountNeed('D', 'Tentar novamente restaura o feed com 4 cards', win1, '[data-testid="manga-feed"] a.manga-card', 4, { timeout: 10000 });
    await waitCountNeed('D', 'Estado de erro some após retry', win1, '[data-testid="manga-page"] .error-state', 0, { timeout: 5000 });
    await waitUntilNeed('D', 'Refresh do feed força nova sincronização do catálogo', async () => {
      const r = await getCatalog(win1, { sort: 'catalog', page: 1 });
      return r && r.sync && r.sync.synced && !r.sync.running && r.sync.animeCount === 30 && r.sync.mangaCount === 3 && r.total === 30 && r.items.length === 24 ? r : null;
    }, 25000, 250);
    const searchReqsAfter = mock.state.requests.filter((r) => r.path === '/v2/content/search').length;
    check('D', 'Refresh do catálogo reconsultou a API oficial', searchReqsAfter > searchReqsBefore, `antes=${searchReqsBefore} depois=${searchReqsAfter}`);
    // =====================================================================
    // E. Detalhes do anime 102: erro/retry de episódios e favoritar
    // =====================================================================
    mock.failOnce('/season/2101/episodes', 1);
    await win1.evaluate(() => { location.hash = '#/anime/102'; });
    await waitCountNeed('E', 'Falha ao carregar episódios exibe estado de erro', win1, '.anime-episodes .error-state', 1, { timeout: 10000 });
    await waitTextNeed('E', 'Título do erro de episódios', win1, '.anime-episodes .error-state h3', 'Não foi possível carregar');
    const errEp = await text(win1, '.anime-episodes .error-state p');
    check('E', 'Erro de episódios informa problema no servidor', !!errEp && errEp.includes('problemas no momento'), errEp);
    await waitTextNeed('E', 'Botão Tentar novamente nos episódios', win1, '.anime-episodes .error-state button', 'Tentar novamente');
    await click(win1, '.anime-episodes .error-state button');
    await waitCountNeed('E', 'Retry carrega os 2 episódios do anime 102', win1, '[data-testid="episodes-list"] .episode-card', 2, { timeout: 8000 });
    const ep102 = await attrs(win1, '[data-testid="episodes-list"] .episode-card', 'data-episode-id');
    check('E', 'Episódios do anime 102 são 2011 e 2012', ep102.join(',') === '2011,2012', ep102);
    await click(win1, '[data-testid="anime-favorite"]');
    await waitTextNeed('E', 'Favoritar anime 102 muda o botão para Nos favoritos', win1, '[data-testid="anime-favorite"]', /Nos favoritos/);
    check('E', 'Botão de favorito pressionado no anime 102', (await attr(win1, '[data-testid="anime-favorite"]', 'aria-pressed')) === 'true');
    await waitUntilNeed('E', 'Badge de favoritos na navegação mostra 1', async () => (await text(win1, '[href="#/favoritos"] .nav-badge')) === '1', 8000, 150);
    await waitUntilNeed('E', 'Favorito 102 persistido no backend', async () => [...mock.state.favorites].join(',') === '102', 6000, 150);
    const favE = await waitUntilNeed('E', 'Lista de favoritos retorna o anime 102', async () => {
      const list = await getFavoritesList(win1);
      return list.length === 1 && idsOf(list)[0] === '102' ? list : null;
    }, 5000, 150);
    check('E', 'Título do favorito é Batalha HLS', favE[0].title === 'Batalha HLS', favE[0].title);
    await waitUntilNeed('E', 'Pôster do anime 102 carregou', () => count(win1, '.anime-poster .lazy-img.is-loaded').then((n) => n > 0), 10000, 200);

    // =====================================================================
    // F. Detalhes do anime 101: temporadas, ordem, episódios e favorito
    // =====================================================================
    await goto(win1, 'F', '#/');
    await waitUntilNeed('F', 'Home pronta para abrir o anime 101', () => count(win1, '[data-testid="home-row-row-1"] a.anime-card[data-anime-id="101"]').then((n) => n === 1), 12000, 150);
    await click(win1, '[data-testid="home-row-row-1"] a.anime-card[data-anime-id="101"]');
    await waitUntilNeed('F', 'Card do destaque abre #/anime/101', async () => hashOf(win1.url()) === '#/anime/101', 6000, 100);
    await waitTextNeed('F', 'Título do anime 101', win1, '[data-testid="anime-title"]', 'Aventura Estelar', { timeout: 10000 });
    const genres101 = await texts(win1, '[data-testid="anime-genres"] .genre-chip');
    check('F', 'Gêneros do anime 101', genres101.includes('Ação') && genres101.includes('Aventura'), genres101);
    const synShort = await text(win1, '[data-testid="anime-synopsis"]');
    const synFull = await text(win1, '[data-testid="anime-synopsis-full"]');
    check('F', 'Sinopse resumida do anime 101', !!synShort && synShort.includes('Sinopse de teste do catálogo local'), synShort);
    check('F', 'Sinopse completa do anime 101', !!synFull && synFull.includes('Sinopse de teste do catálogo local'), synFull);
    await waitCountNeed('F', 'Duas temporadas no anime 101', win1, '.season-tab', 2, { timeout: 8000 });
    await waitTextNeed('F', 'Primeira temporada listada', win1, '[data-testid="season-tab-0"]', /T1\. A Partida/);
    const tab1 = await text(win1, '[data-testid="season-tab-1"]');
    check('F', 'Segunda temporada indica dublagem', !!tab1 && tab1.includes('T2. O Retorno') && tab1.includes('DUB'), tab1);
    check('F', 'Seletor de temporadas agrupa abas e ordem na mesma barra', (await count(win1, '[data-testid="season-picker"] .season-picker-head [data-testid="episode-order"]')) === 1 && (await count(win1, '[data-testid="season-tabs"]')) === 1);
    const tabHeights = await win1.evaluate(() =>
      Array.from(document.querySelectorAll('.season-tab')).map((el) => Math.round(el.getBoundingClientRect().height)),
    );
    check('F', 'Abas de temporada alinhadas com a mesma altura', tabHeights.length === 2 && tabHeights.every((h) => h === tabHeights[0] && h >= 36), tabHeights);
    check('F', 'Temporada 1 inicia selecionada (aria-selected)', (await attr(win1, '[data-testid="season-tab-0"]', 'aria-selected')) === 'true' && (await attr(win1, '[data-testid="season-tab-1"]', 'aria-selected')) === 'false');
    await waitUntilNeed('F', 'Temporada 1 lista episódios 1011 e 1012 em ordem crescente', async () => {
      const ids = await attrs(win1, '[data-testid="episodes-list"] .episode-card', 'data-episode-id');
      return ids.join(',') === '1011,1012' ? ids : null;
    }, 8000, 150);
    const titles101 = await texts(win1, '[data-testid="episodes-list"] .episode-card h3');
    check('F', 'Títulos dos episódios da temporada 1', JSON.stringify(titles101) === JSON.stringify(['O Início', 'O Portal']), titles101);
    await click(win1, '[data-testid="episode-order"]');
    await waitUntilNeed('F', 'Alternar ordem deixa episódios em ordem decrescente', async () => (await attrs(win1, '[data-testid="episodes-list"] .episode-card', 'data-episode-id')).join(',') === '1012,1011', 5000, 100);
    await click(win1, '[data-testid="episode-order"]');
    await waitUntilNeed('F', 'Alternar ordem restaura ordem crescente', async () => (await attrs(win1, '[data-testid="episodes-list"] .episode-card', 'data-episode-id')).join(',') === '1011,1012', 5000, 100);
    await click(win1, '[data-testid="season-tab-1"]');
    await waitUntilNeed('F', 'Temporada 2 fica ativa e a 1 inativa ao escolher', async () => (await attr(win1, '[data-testid="season-tab-1"]', 'aria-selected')) === 'true' && (await attr(win1, '[data-testid="season-tab-0"]', 'aria-selected')) === 'false', 4000, 100);
    await waitCountNeed('F', 'Temporada 2 tem 1 episódio', win1, '[data-testid="episodes-list"] .episode-card', 1, { timeout: 8000 });
    await waitTextNeed('F', 'Temporada 2 mostra episódio 1021', win1, '[data-testid="episode-item-1021"] h3', 'A Nova Jornada');
    await click(win1, '[data-testid="season-tab-0"]');
    await waitCountNeed('F', 'Voltar para temporada 1 restaura 2 episódios', win1, '[data-testid="episodes-list"] .episode-card', 2, { timeout: 8000 });
    await click(win1, '[data-testid="anime-favorite"]');
    await waitTextNeed('F', 'Favoritar anime 101 muda o botão para Nos favoritos', win1, '[data-testid="anime-favorite"]', /Nos favoritos/);
    await waitUntilNeed('F', 'Badge de favoritos na navegação mostra 2', async () => (await text(win1, '[href="#/favoritos"] .nav-badge')) === '2', 8000, 150);
    await waitUntilNeed('F', 'Favoritos no backend são 101 e 102', async () => [...mock.state.favorites].sort().join(',') === '101,102', 6000, 150);
    await waitUntilNeed('F', 'Lista de favoritos retorna 101 e 102', async () => {
      const ids = idsOf(await getFavoritesList(win1));
      return ids.length === 2 && sameSet(ids, ['101', '102']);
    }, 5000, 150);
    await waitUntilNeed('F', 'Pôster do anime 101 carregou', () => count(win1, '.anime-poster .lazy-img.is-loaded').then((n) => n > 0), 10000, 200);
    await checkImages(win1, 'F', 'Detalhes do anime', '[data-testid="anime-page"]');
    await shot(win1, '05-anime');
    await waitTextNeed('F', 'Botão principal de reprodução', win1, '[data-testid="anime-play"]', /Assistir agora/);
    // =====================================================================
    // G. Player MP4 (episódio 1011): controles, HUD, volume, tela cheia,
    //    painel de ajustes, velocidade e troca de episódio pelo painel
    // =====================================================================
    await click(win1, '[data-testid="anime-play"]');
    const g0 = await requirePlaying(win1, 'G', 'MP4 1011 reproduz em 640x360', {
      w: 640, h: 360, minTime: 0.3, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/1011\?anime=101/, srcRe: /\/media\/ep1\.mp4/,
    });
    check('G', 'Volume inicial 80% e sem mudo', Math.abs(g0.st.vol - 0.8) <= 0.02 && g0.st.muted === false, { vol: g0.st.vol, muted: g0.st.muted });
    check('G', 'Velocidade inicial 1x', Math.abs(g0.st.rate - 1) < 0.001, g0.st.rate);
    await waitTextNeed('G', 'Título do anime no player', win1, '[data-testid="player-anime-title"]', 'Aventura Estelar');
    await waitTextNeed('G', 'Título completo do episódio no player', win1, '[data-testid="player-episode-title"]', `T1. A Partida ${BUL} Ep. 1 ${EM} O Início`);
    const gTitle = await win1.title();
    check('G', 'Título da janela identifica episódio e app', gTitle === `Ep. 1 ${BUL} Aventura Estelar ${EM} Banana Ani`, gTitle);
    const tA = await videoState(win1);
    await sleep(650);
    const tB = await videoState(win1);
    check('G', 'Tempo de reprodução avança continuamente', !!tA && !!tB && tB.t - tA.t >= 0.2, `${tA && tA.t.toFixed(2)} -> ${tB && tB.t.toFixed(2)}`);
    await waitVideo(win1, (s) => s.t >= 0.7, 4000);
    need('G', 'Pausa pelo botão play/pause', await pauseByButton(win1));
    check('G', 'Botão reflete estado pausado (aria-label Reproduzir)', (await attr(win1, '[data-testid="play-pause"]', 'aria-label')) === 'Reproduzir');
    const hG1 = await waitHistoryNeed(win1, 'G', 'Histórico de 1011 salvo ao pausar com metadados corretos', '1011', (h) =>
      h.animeTitle === 'Aventura Estelar' && h.episodeTitle === 'O Início' && h.seasonName === 'T1. A Partida' && String(h.episodeNumber) === '1' &&
      h.duration >= 14.5 && h.duration <= 18.5 && h.position > 0.3 && h.completed === false && /\/img\/thumb\/1011\.svg/.test(h.thumbnail || ''));
    await seekAndWait(win1, 'G', 'Barra de progresso busca 2,6s', 2.6);
    await showControls(win1);
    await click(win1, '[data-testid="play-pause"]');
    await waitVideo(win1, (s) => !s.paused, 3500);
    check('G', 'Play pelo botão retoma a reprodução', true);
    await blur(win1);
    await press(win1, 'Space');
    need('G', 'Espaço pausa a reprodução', await waitVideo(win1, (s) => s.paused, 2500));
    await waitHistoryNeed(win1, 'G', 'Pausa via Espaço salva progresso ≥ 2,45s', '1011', (h) => h.position >= 2.45);
    await playBySpace(win1, 'G', 'Espaço volta a reproduzir');
    await sleep(160);
    need('G', 'Pausa pelo botão antes dos testes de skip', await pauseByButton(win1));
    const skipTests = [
      ['skip-forward', '+10s', 'Botão +10s exibe HUD +10s'],
      ['skip-back', `${MINUS}10s`, 'Botão −10s exibe HUD −10s'],
    ];
    for (const [tid, hud, label] of skipTests) {
      const before = (await videoState(win1)).t;
      await showControls(win1);
      const r = await hudAfter(win1, () => click(win1, `[data-testid="${tid}"]`), hud, 2500);
      const after = await waitVideo(win1, (s) => Math.abs(s.t - (before + (tid === 'skip-forward' ? 10 : -10))) <= 1.2, 3000);
      need('G', label, !!r.ok && !!after, { hud, seen: r.seen, before, after: after && after.t.toFixed(2) });
    }
    {
      const before = (await videoState(win1)).t;
      const r = await hudAfter(win1, async () => { await blur(win1); await press(win1, 'ArrowRight'); }, '+10s', 2500);
      const after = await waitVideo(win1, (s) => Math.abs(s.t - (before + 10)) <= 1.2, 3000);
      need('G', 'Seta direita avança 10s com HUD', !!r.ok && !!after, { seen: r.seen, before, after: after && after.t.toFixed(2) });
    }
    {
      const before = (await videoState(win1)).t;
      const r = await hudAfter(win1, async () => { await blur(win1); await press(win1, 'ArrowLeft'); }, `${MINUS}10s`, 2500);
      const after = await waitVideo(win1, (s) => Math.abs(s.t - (before - 10)) <= 1.2, 3000);
      need('G', 'Seta esquerda volta 10s com HUD', !!r.ok && !!after, { seen: r.seen, before, after: after && after.t.toFixed(2) });
    }
    await seekAndWait(win1, 'G', 'Seek para 4,0s', 4.0);
    await seekAndWait(win1, 'G', 'Seek para 2,5s', 2.5);
    // Volume
    await setRange(win1, '[data-testid="volume-slider"]', 0.35);
    const v35 = await waitVideo(win1, (s) => Math.abs(s.vol - 0.35) <= 0.02, 2500);
    check('G', 'Slider de volume aplica 35% no vídeo', !!v35 && Math.abs(v35.vol - 0.35) <= 0.02, v35 && v35.vol);
    await waitSettings(win1, (s) => Math.abs(s.defaultVolume - 0.35) <= 0.005);
    check('G', 'Volume preferido salvo em 35%', true);
    {
      const r = await hudAfter(win1, async () => { await blur(win1); await press(win1, 'ArrowDown'); }, 'Volume 30%', 2500);
      const v = await waitVideo(win1, (s) => Math.abs(s.vol - 0.3) <= 0.02, 2500);
      const s = await waitSettings(win1, (x) => Math.abs(x.defaultVolume - 0.3) <= 0.005);
      need('G', 'Seta para baixo reduz volume para 30% com HUD', !!r.ok && !!v && !!s, { seen: r.seen, vol: v && v.vol });
    }
    {
      const r = await hudAfter(win1, async () => { await blur(win1); await press(win1, 'ArrowUp'); }, 'Volume 35%', 2500);
      const v = await waitVideo(win1, (s) => Math.abs(s.vol - 0.35) <= 0.02, 2500);
      const s = await waitSettings(win1, (x) => Math.abs(x.defaultVolume - 0.35) <= 0.005);
      need('G', 'Seta para cima aumenta volume para 35% com HUD', !!r.ok && !!v && !!s, { seen: r.seen, vol: v && v.vol });
    }
    await setRange(win1, '[data-testid="volume-slider"]', 0.8);
    await waitSettings(win1, (x) => Math.abs(x.defaultVolume - 0.8) <= 0.005);
    await showControls(win1);
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="mute-btn"]'), 'Som silenciado', 2500);
      const st = await videoState(win1);
      check('G', 'Botão Silenciar ativa mudo com HUD', !!r.ok && st && st.muted === true, { seen: r.seen, muted: st && st.muted });
      check('G', 'Botão de mudo muda aria-label para Ativar som', (await attr(win1, '[data-testid="mute-btn"]', 'aria-label')) === 'Ativar som');
      await showControls(win1);
      const r2 = await hudAfter(win1, () => click(win1, '[data-testid="mute-btn"]'), 'Volume 80%', 2500);
      const st2 = await videoState(win1);
      check('G', 'Segundo clique reativa o som com HUD Volume 80%', !!r2.ok && st2 && st2.muted === false, { seen: r2.seen, muted: st2 && st2.muted });
      check('G', 'Botão de mudo volta a Silenciar', (await attr(win1, '[data-testid="mute-btn"]', 'aria-label')) === 'Silenciar');
    }
    {
      const r = await hudAfter(win1, async () => { await blur(win1); await press(win1, 'm'); }, 'Som silenciado', 2500);
      const st = await waitVideo(win1, (s) => s.muted === true, 2000);
      need('G', 'Tecla M silencia com HUD', !!r.ok && !!st, { seen: r.seen });
      const r2 = await hudAfter(win1, async () => { await blur(win1); await press(win1, 'm'); }, 'Volume 80%', 2500);
      const st2 = await waitVideo(win1, (s) => s.muted === false, 2000);
      need('G', 'Tecla M reativa o som com HUD', !!r2.ok && !!st2, { seen: r2.seen });
    }
    // Tela cheia
    await showControls(win1);
    await click(win1, '[data-testid="fullscreen-btn"]');
    const fsOn = await until(async () => {
      const f = await fsState(win1);
      return f.fs && /is-fullscreen/.test(f.cls) ? f : null;
    }, { timeout: 5000, interval: 120 });
    need('G', 'Tela cheia ativada pelo botão', !!fsOn, await fsState(win1));
    await sleep(350);
    await shot(win1, '03-player-fullscreen');
    await blur(win1);
    await press(win1, 'f');
    const fsOff = await until(async () => {
      const f = await fsState(win1);
      return !f.fs ? f : null;
    }, { timeout: 5000, interval: 120 });
    need('G', 'Tecla F sai da tela cheia', !!fsOff, await fsState(win1));
    await sleep(250);
    // Painel de ajustes: qualidade, velocidade e painel de episódios
    await showControls(win1);
    await click(win1, '[data-testid="settings-btn"]');
    await waitCountNeed('G', 'Painel do player abre na aba de ajustes', win1, '[data-testid="player-panel"][data-panel="settings"]', 1, { timeout: 5000 });
    await waitCountNeed('G', 'MP4 direto tem 1 qualidade disponível', win1, '[data-testid="panel-content-settings"] [data-testid^="quality-"]', 1, { timeout: 5000 });
    check('G', 'Qualidade MP4 ativa é mhd (720p)', (await attr(win1, '[data-testid="quality-mhd"]', 'aria-pressed')) === 'true' && ((await text(win1, '[data-testid="quality-mhd"]')) || '').includes('720p'), await text(win1, '[data-testid="quality-mhd"]'));
    const rateIds = await attrs(win1, '[data-testid="panel-content-settings"] [data-testid^="rate-"]', 'data-testid');
    check('G', 'Sete opções de velocidade disponíveis', rateIds.length === 7 && ['rate-0_5', 'rate-0_75', 'rate-1', 'rate-1_25', 'rate-1_5', 'rate-1_75', 'rate-2'].every((id) => rateIds.includes(id)), rateIds);
    check('G', 'Velocidade 1x marcada como ativa', (await attr(win1, '[data-testid="rate-1"]', 'aria-pressed')) === 'true');
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="rate-1_5"]'), 'Velocidade: 1.5x', 2500);
      const v = await waitVideo(win1, (s) => Math.abs(s.rate - 1.5) < 0.001, 2500);
      const s = await waitSettings(win1, (x) => Math.abs(x.defaultRate - 1.5) < 0.001);
      need('G', 'Velocidade 1.5x aplicada com HUD e salva', !!r.ok && !!v && !!s, { seen: r.seen, rate: v && v.rate });
    }
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="rate-1"]'), 'Velocidade: 1x', 2500);
      const v = await waitVideo(win1, (s) => Math.abs(s.rate - 1) < 0.001, 2500);
      const s = await waitSettings(win1, (x) => Math.abs(x.defaultRate - 1) < 0.001);
      need('G', 'Velocidade 1x restaurada com HUD e salva', !!r.ok && !!v && !!s, { seen: r.seen, rate: v && v.rate });
    }
    await click(win1, '[data-testid="panel-tab-episodes"]');
    await waitCountNeed('G', 'Aba de episódios do painel aberta', win1, '[data-testid="player-panel"][data-panel="episodes"]', 1, { timeout: 5000 });
    await waitCountNeed('G', 'Seletor de temporadas tem 2 opções', win1, '[data-testid="player-season-select"] option', 2, { timeout: 8000 });
    const seasonOpts = await win1.evaluate(() => Array.from(document.querySelectorAll('[data-testid="player-season-select"] option')).map((o) => ({ v: o.value, t: (o.textContent || '').replace(/\s+/g, ' ').trim() })));
    check('G', 'Opções de temporada corretas (T1 e T2 dublada)', seasonOpts.length === 2 && seasonOpts[0].v === '1101' && seasonOpts[0].t === 'T1. A Partida' && seasonOpts[1].v === '1102' && seasonOpts[1].t.includes('T2. O Retorno') && seasonOpts[1].t.includes('Dublado'), seasonOpts);
    check('G', 'Temporada atual selecionada é 1101', (await elValue(win1, '[data-testid="player-season-select"]')) === '1101');
    await waitCountNeed('G', 'Painel lista 2 episódios da temporada 1', win1, '.player-episode-list .player-episode-item', 2, { timeout: 8000 });
    const panelEpIds = await attrs(win1, '.player-episode-list .player-episode-item', 'data-episode-id');
    check('G', 'Episódios do painel são 1011 e 1012', panelEpIds.join(',') === '1011,1012', panelEpIds);
    check('G', 'Episódio atual marcado como is-current', (await count(win1, '[data-testid="player-episode-1011"].is-current')) === 1);
    await selectOpt(win1, '[data-testid="player-season-select"]', '1102');
    await waitCountNeed('G', 'Trocar para temporada 2 lista 1 episódio', win1, '.player-episode-list .player-episode-item', 1, { timeout: 8000 });
    const p1021 = await text(win1, '[data-testid="player-episode-1021"]');
    check('G', 'Episódio 1021 aparece no painel da temporada 2', !!p1021 && p1021.includes('A Nova Jornada'), p1021);
    await selectOpt(win1, '[data-testid="player-season-select"]', '1101');
    await waitCountNeed('G', 'Voltar para temporada 1 lista 2 episódios novamente', win1, '.player-episode-list .player-episode-item', 2, { timeout: 8000 });
    // =====================================================================
    // G2. Navegação próximo/anterior e retomada de posição
    // =====================================================================
    await click(win1, '[data-testid="player-episode-1012"]');
    await requirePlaying(win1, 'G2', 'Painel troca para o episódio 1012 (MP4)', {
      w: 640, h: 360, minTime: 0.7, titleRe: /^Ep\. 2 • /, urlRe: /#\/assistir\/1012\?anime=101/, srcRe: /\/media\/ep1\.mp4/,
    });
    if (await count(win1, '[data-testid="player-panel"]')) await click(win1, '[data-testid="panel-close"]');
    check('G2', 'Painel fechado antes dos controles', (await count(win1, '[data-testid="player-panel"]')) === 0);
    let saved1011 = await waitHistoryNeed(win1, 'G2', 'Progresso de 1011 salvo antes de sair', '1011', (h) => h.position > 2);
    await pauseByButton(win1);
    await showControls(win1);
    await click(win1, '[data-testid="prev-episode"]');
    await requirePlaying(win1, 'G2', 'Episódio anterior volta para 1011 retomando a posição salva', {
      w: 640, h: 360, minTime: 2.2, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/1011\?anime=101/, srcRe: /\/media\/ep1\.mp4/, resumeFrom: saved1011.position,
    });
    await waitTextNeed('G2', 'Título do episódio 1 após voltar', win1, '[data-testid="player-episode-title"]', `T1. A Partida ${BUL} Ep. 1 ${EM} O Início`);
    await waitVideo(win1, (s) => s.t >= saved1011.position + 0.75, 5000);
    await pauseByButton(win1);
    let h1011b = await waitHistoryNeed(win1, 'G2', 'Retomada de 1011 avança o progresso salvo', '1011', (h) => h.position > 2.2 && h.updatedAt > saved1011.updatedAt);
    saved1011 = h1011b;
    await showControls(win1);
    await click(win1, '[data-testid="next-episode"]');
    await requirePlaying(win1, 'G2', 'Próximo episódio abre 1012 (MP4)', {
      w: 640, h: 360, minTime: 0.6, titleRe: /^Ep\. 2 • /, urlRe: /#\/assistir\/1012\?anime=101/, srcRe: /\/media\/ep1\.mp4/,
    });
    await waitTextNeed('G2', 'Título do episódio 2', win1, '[data-testid="player-episode-title"]', `T1. A Partida ${BUL} Ep. 2 ${EM} O Portal`);
    await pauseByButton(win1);
    await showControls(win1);
    await waitCountNeed('G2', 'Botão rápido Próximo episódio aparece no episódio 1012', win1, '[data-testid="next-episode-quick"]', 1, { timeout: 5000 });
    const quickNextText = await text(win1, '[data-testid="next-episode-quick"]');
    check('G2', 'Botão rápido Próximo episódio indica o episódio seguinte', !!quickNextText && quickNextText.includes('Próximo episódio') && quickNextText.includes('Ep. 3') && quickNextText.includes('A Nova Jornada'), quickNextText);
    check('G2', 'Botão rápido Próximo episódio fica na barra inferior, dentro das ações rápidas', (await count(win1, '[data-testid="player-controls"] [data-testid="player-quick-actions"] [data-testid="next-episode-quick"]')) === 1 && (await count(win1, '[data-testid="player-shell"] > [data-testid="player-quick-actions"]')) === 0);
    await click(win1, '[data-testid="next-episode-quick"]');
    await requirePlaying(win1, 'G2', 'Próximo episódio rápido de 1012 abre o episódio 1021 da temporada 2', {
      w: 640, h: 360, minTime: 0.4, titleRe: /^Ep\. 3 • /, urlRe: /#\/assistir\/1021\?anime=101/, srcRe: /\/media\/ep1\.mp4/,
    });
    await waitTextNeed('G2', 'Título do episódio 3', win1, '[data-testid="player-episode-title"]', `T2. O Retorno ${BUL} Ep. 3 ${EM} A Nova Jornada`);
    await showControls(win1);
    check('G2', 'Último episódio desabilita botão de próximo', (await isDisabled(win1, '[data-testid="next-episode"]')) === true);
    check('G2', 'Último episódio não mostra botão rápido de próximo', (await count(win1, '[data-testid="next-episode-quick"]')) === 0);
    await waitVideo(win1, (s) => s.t >= 3.0, 8000);
    await pauseByButton(win1);
    let saved1021 = await waitHistoryNeed(win1, 'G2', 'Episódio 1021 salva progresso parcial (≥ 2,4s, < 95%)', '1021', (h) => h.position >= 2.4 && h.percentage < 0.95 && h.completed === false);
    await showControls(win1);
    await click(win1, '[data-testid="prev-episode"]');
    await requirePlaying(win1, 'G2', 'Anterior de 1021 volta para 1012', {
      w: 640, h: 360, minTime: 0.6, titleRe: /^Ep\. 2 • /, urlRe: /#\/assistir\/1012\?anime=101/, srcRe: /\/media\/ep1\.mp4/,
    });
    await waitTextNeed('G2', 'Título do episódio 2 ao voltar', win1, '[data-testid="player-episode-title"]', `T1. A Partida ${BUL} Ep. 2 ${EM} O Portal`);
    await pauseByButton(win1);
    await showControls(win1);
    await click(win1, '[data-testid="prev-episode"]');
    await requirePlaying(win1, 'G2', 'Anterior de 1012 volta para 1011 retomando a posição', {
      w: 640, h: 360, minTime: 2.2, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/1011\?anime=101/, srcRe: /\/media\/ep1\.mp4/, resumeFrom: saved1011.position,
    });
    await waitTextNeed('G2', 'Título do episódio 1 ao voltar', win1, '[data-testid="player-episode-title"]', `T1. A Partida ${BUL} Ep. 1 ${EM} O Início`);
    await waitVideo(win1, (s) => s.t >= saved1011.position + 0.75, 5000);
    await pauseByButton(win1);
    let h1011c = await waitHistoryNeed(win1, 'G2', 'Segunda retomada de 1011 avança novamente o progresso', '1011', (h) => h.position > 2.2 && h.updatedAt > saved1011.updatedAt);
    saved1011 = h1011c;
    // =====================================================================
    // G3. Fim do episódio: contagem regressiva, cancelar e reassistir
    // =====================================================================
    {
      const st = await videoState(win1);
      const dur = st.dur;
      await seekAndWait(win1, 'G3', 'Seek para perto do final do episódio 1011', Number((dur - 1.2).toFixed(2)));
      await playBySpace(win1, 'G3', 'Reprodução retomada para chegar ao final');
      const auto = await until(async () =>
        win1.evaluate(() => {
          const el = document.querySelector('[data-testid="ended-overlay"]');
          if (!el || el.getAttribute('data-mode') !== 'auto') return null;
          const count = Number((document.querySelector('[data-testid="autonext-count"]')?.textContent || '').trim());
          const next = (document.querySelector('[data-testid="ended-next-title"]')?.textContent || '').replace(/\s+/g, ' ').trim();
          return { mode: 'auto', count, next };
        }).catch(() => null),
      { timeout: 9000, interval: 50 });
      need('G3', 'Fim do episódio mostra overlay automático com contagem regressiva', !!auto && Number.isInteger(auto.count) && auto.count >= 1 && auto.count <= 5, auto);
      check('G3', 'Overlay automático indica o próximo episódio correto', auto.next === `T1. A Partida ${BUL} Ep. 2 ${EM} O Portal`, auto.next);
      await shot(win1, '06-ended-auto');
      await click(win1, '[data-testid="autonext-cancel"]');
      await waitUntilNeed('G3', 'Cancelar contagem muda overlay para modo episódio concluído', async () => (await attr(win1, '[data-testid="ended-overlay"]', 'data-mode')) === 'ended', 4000, 100);
      await waitCountNeed('G3', 'Overlay final oferece próximo episódio', win1, '[data-testid="next-episode-btn"]', 1);
      await waitCountNeed('G3', 'Overlay final oferece reassistir', win1, '[data-testid="replay-btn"]', 1);
      await waitCountNeed('G3', 'Overlay final oferece voltar ao anime', win1, '[data-testid="back-to-anime-btn"]', 1);
      await shot(win1, '07-ended-cancelled');
      await click(win1, '[data-testid="replay-btn"]');
      const replayed = await until(async () => {
        const overlay = await count(win1, '[data-testid="ended-overlay"]');
        const v = await videoState(win1);
        return overlay === 0 && v && !v.paused && v.t >= 0.25 && v.t <= 6 ? v : null;
      }, { timeout: 7000, interval: 100 });
      need('G3', 'Reassistir reinicia o episódio e volta a reproduzir', !!replayed, await videoInfo(win1));
      await waitVideo(win1, (s) => s.t >= 1.3, 5000);
      need('G3', 'Pausa após reassistir', await pauseKeyOrButton(win1));
      await waitHistoryNeed(win1, 'G3', 'Reassistir marca episódio como não concluído e salva nova posição', '1011', (h) =>
        h.completed === false && h.position >= 0.4 && h.position <= 6 && h.percentage < 0.95);
    }
    // =====================================================================
    // G4. Legendas locais (SRT → VTT), sincronia e persistência
    // =====================================================================
    await showControls(win1);
    await click(win1, '[data-testid="subtitles-btn"]');
    await waitCountNeed('G4', 'Painel abre na aba de legendas', win1, '[data-testid="player-panel"][data-panel="subtitles"]', 1, { timeout: 5000 });
    await waitTextNeed('G4', 'Sem faixas embutidas, painel informa ausência de legendas', win1, '[data-testid="panel-content-subtitles"] .panel-empty', 'Nenhuma legenda disponível para este episódio.');
    check('G4', 'Opção Desligadas está ativa inicialmente', (await attr(win1, '[data-testid="subtitle-off"]', 'aria-pressed')) === 'true');
    check('G4', 'Sem legenda ativa, overlay não é exibido', (await count(win1, '[data-testid="subtitle-overlay"]')) === 0);
    await setDialogFile(app1, SRT);
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="subtitle-local-pick"]'), 'Legenda local carregada', 4000);
      need('G4', 'Carregar legenda do computador exibe HUD de confirmação', !!r.ok, { seen: r.seen });
    }
    const localOption = '[data-testid="panel-content-subtitles"] .subtitle-option[data-source="local"][aria-pressed="true"]';
    await waitCountNeed('G4', 'Legenda local fica ativa no painel', win1, localOption, 1, { timeout: 6000 });
    const localText = await text(win1, localOption);
    check('G4', 'Opção local mostra rótulo e idioma PT-BR', !!localText && localText.includes('Português (Brasil) (arquivo local)') && localText.includes('PT-BR • Arquivo local'), localText);
    await waitToastNeed('G4', 'Toast confirma legenda local carregada', win1, 'Legenda local carregada: Português (Brasil) (arquivo local)', 4000);
    await waitUntilNeed('G4', 'Overlay de legenda exibe o texto da primeira cue', async () => ((await text(win1, '[data-testid="subtitle-overlay"]')) || '').includes('Legenda de teste do Banana Ani'), 5000, 120);
    const offsetSel = '[data-testid="subtitle-offset-value"]';
    check('G4', 'Sincronia inicial 0,0s', (await attr(win1, offsetSel, 'data-offset')) === '0' && (await text(win1, offsetSel)) === '0,0s', { off: await attr(win1, offsetSel, 'data-offset'), txt: await text(win1, offsetSel) });
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="subtitle-offset-plus"]'), 'Sincronia das legendas: +0,5s', 2500);
      await waitAttr(win1, offsetSel, 'data-offset', '0.5', { timeout: 4000 });
      await waitTextNeed('G4', 'Ajuste +0,5s refletido no valor', win1, offsetSel, '+0,5s');
      const s = await waitSettings(win1, (x) => Math.abs(x.subtitleOffset - 0.5) < 0.001);
      need('G4', 'Ajuste de +0,5s aplicado com HUD e persistido', !!r.ok && !!s, { seen: r.seen });
    }
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="subtitle-offset-minus"]'), 'Sincronia das legendas: 0,0s', 2500);
      await waitAttr(win1, offsetSel, 'data-offset', '0', { timeout: 4000 });
      await waitTextNeed('G4', 'Voltar ao meio passo zera valor', win1, offsetSel, '0,0s');
      const s = await waitSettings(win1, (x) => Math.abs(x.subtitleOffset) < 0.001);
      need('G4', 'Ajuste para 0,0s aplicado com HUD e persistido', !!r.ok && !!s, { seen: r.seen });
    }
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="subtitle-offset-minus"]'), `Sincronia das legendas: ${MINUS}0,5s`, 2500);
      await waitAttr(win1, offsetSel, 'data-offset', '-0.5', { timeout: 4000 });
      await waitTextNeed('G4', 'Ajuste −0,5s refletido no valor', win1, offsetSel, `${MINUS}0,5s`);
      const s = await waitSettings(win1, (x) => Math.abs(x.subtitleOffset + 0.5) < 0.001);
      need('G4', 'Ajuste de −0,5s aplicado com HUD e persistido', !!r.ok && !!s, { seen: r.seen });
    }
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="subtitle-offset-reset"]'), 'Sincronia das legendas: 0,0s', 2500);
      await waitAttr(win1, offsetSel, 'data-offset', '0', { timeout: 4000 });
      await waitTextNeed('G4', 'Restaurar sincronia exibe 0,0s', win1, offsetSel, '0,0s');
      const s = await waitSettings(win1, (x) => Math.abs(x.subtitleOffset) < 0.001);
      need('G4', 'Restaurar sincronia zera preferência', !!r.ok && !!s, { seen: r.seen });
      check('G4', 'Botão de restaurar fica desabilitado em 0,0s', (await isDisabled(win1, '[data-testid="subtitle-offset-reset"]')) === true);
    }
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="subtitle-off"]'), 'Legendas desativadas', 2500);
      await waitCountNeed('G4', 'Desligar legendas remove o overlay', win1, '[data-testid="subtitle-overlay"]', 0, { timeout: 4000 });
      need('G4', 'Desligar legendas exibe HUD', !!r.ok, { seen: r.seen });
    }
    {
      const r = await hudAfter(win1, () => click(win1, '.subtitle-option[data-source="local"]'), 'Legendas: Português (Brasil) (arquivo local)', 2500);
      await waitUntilNeed('G4', 'Selecionar legenda local reexibe overlay com a cue', async () => ((await text(win1, '[data-testid="subtitle-overlay"]')) || '').includes('Legenda de teste do Banana Ani'), 5000, 120);
      need('G4', 'Reativar legenda local exibe HUD com o rótulo', !!r.ok, { seen: r.seen });
    }
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="subtitle-off"]'), 'Legendas desativadas', 2500);
      await waitCountNeed('G4', 'Desligar novamente remove overlay', win1, '[data-testid="subtitle-overlay"]', 0, { timeout: 4000 });
      need('G4', 'HUD de legendas desativadas confirmado', !!r.ok, { seen: r.seen });
    }
    await click(win1, '[data-testid="panel-close"]');
    await waitCountNeed('G4', 'Fechar painel remove o painel do player', win1, '[data-testid="player-panel"]', 0, { timeout: 4000 });
    await seekAndWait(win1, 'G4', 'Seek para 9,0s', 9.0);
    await playBySpace(win1, 'G4', 'Reprodução retomada em 9s');
    await waitVideo(win1, (s) => s.t >= 9.9, 5000);
    await blur(win1);
    await press(win1, 'Space');
    await waitVideo(win1, (s) => s.paused === true, 2500);
    await waitHistoryNeed(win1, 'G4', 'Pausa em ~10s salva progresso e metadados de 1011', '1011', (h) =>
      h.position >= 9.3 && h.position <= 11.5 && h.duration >= 14.5 && h.duration <= 18.5 && h.completed === false &&
      /\/img\/thumb\/1011\.svg/.test(h.thumbnail || '') && h.animeTitle === 'Aventura Estelar' && h.episodeTitle === 'O Início' &&
      h.seasonName === 'T1. A Partida' && String(h.episodeNumber) === '1');
    // =====================================================================
    // G5. Concluir 1012, próximo manual para 1021 e retorno ao anime
    // =====================================================================
    await showControls(win1);
    await click(win1, '[data-testid="next-episode"]');
    await requirePlaying(win1, 'G5', 'Avança de 1011 para 1012 pelo controle', {
      w: 640, h: 360, minTime: 0.3, titleRe: /^Ep\. 2 • /, urlRe: /#\/assistir\/1012\?anime=101/, srcRe: /\/media\/ep1\.mp4/,
    });
    {
      const st = await videoState(win1);
      await seekAndWait(win1, 'G5', 'Seek para perto do final de 1012', Number((st.dur - 1.2).toFixed(2)));
      const endInfo = await until(async () =>
        win1.evaluate(() => {
          const el = document.querySelector('[data-testid="ended-overlay"]');
          if (!el || el.getAttribute('data-mode') !== 'auto') return null;
          return {
            mode: 'auto',
            count: Number((document.querySelector('[data-testid="autonext-count"]')?.textContent || '').trim()),
            next: (document.querySelector('[data-testid="ended-next-title"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
          };
        }).catch(() => null),
      { timeout: 9000, interval: 60 });
      need('G5', '1012 termina e mostra overlay automático', !!endInfo && endInfo.mode === 'auto', endInfo);
      check('G5', 'Próximo de 1012 é o episódio 3 da temporada 2', endInfo.next === `T1. A Partida ${BUL} Ep. 3 ${EM} A Nova Jornada`, endInfo.next);
      await click(win1, '[data-testid="autonext-cancel"]');
      await waitUntilNeed('G5', 'Cancelar automático habilita escolha manual', async () => (await attr(win1, '[data-testid="ended-overlay"]', 'data-mode')) === 'ended', 4000, 100);
      await click(win1, '[data-testid="next-episode-btn"]');
    }
    await requirePlaying(win1, 'G5', 'Próximo manual abre 1021 retomando a posição salva', {
      w: 640, h: 360, minTime: 0.2, titleRe: /^Ep\. 3 • /, urlRe: /#\/assistir\/1021\?anime=101/, srcRe: /\/media\/ep1\.mp4/, resumeFrom: saved1021.position,
    });
    await waitTextNeed('G5', 'Título completo do episódio 1021', win1, '[data-testid="player-episode-title"]', `T2. O Retorno ${BUL} Ep. 3 ${EM} A Nova Jornada`);
    await waitVideo(win1, (s) => s.t >= 2.7, 5000);
    need('G5', 'Pausa no episódio 1021', await pauseKeyOrButton(win1));
    await waitHistoryNeed(win1, 'G5', 'Episódio 1012 marcado como concluído (≥95%)', '1012', (h) => h.completed === true && h.percentage >= 0.95);
    await waitHistoryNeed(win1, 'G5', 'Episódio 1021 permanece em andamento', '1021', (h) => h.position >= 2.4 && h.completed === false);
    await showControls(win1);
    await click(win1, '[data-testid="player-back"]');
    await waitTextNeed('G5', 'Voltar do player abre os detalhes do anime', win1, '[data-testid="anime-title"]', 'Aventura Estelar', { timeout: 8000 });
    await waitCountNeed('G5', 'Detalhes recarregam os 2 episódios da temporada 1', win1, '[data-testid="episodes-list"] .episode-card', 2, { timeout: 8000 });
    await waitUntilNeed('G5', 'Episódio 1011 aparece como parcial', async () => ((await attr(win1, '[data-testid="episode-item-1011"]', 'class')) || '').includes('is-partial'), 6000, 120);
    await waitUntilNeed('G5', 'Episódio 1012 aparece como assistido', async () => ((await attr(win1, '[data-testid="episode-item-1012"]', 'class')) || '').includes('is-watched'), 6000, 120);
    await waitTextNeed('G5', 'Botão principal oferece continuar no episódio 3', win1, '[data-testid="anime-play"]', /Continuar Ep\. 3/);
    // =====================================================================
    // H. Player HLS (anime 102): qualidades 1080p/720p, troca mantendo posição,
    //    próximo/anterior e retomada
    // =====================================================================
    await win1.evaluate(() => { location.hash = '#/assistir/2011?anime=102'; });
    await requirePlaying(win1, 'H', 'HLS 2011 reproduz em 960x540 (fhd)', {
      w: 960, h: 540, minTime: 0.4, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/2011\?anime=102/, srcRe: /^blob:/,
    });
    await waitTextNeed('H', 'Título do anime HLS no player', win1, '[data-testid="player-anime-title"]', 'Batalha HLS');
    await waitTextNeed('H', 'Título do episódio HLS no player', win1, '[data-testid="player-episode-title"]', `T1. Batalha HLS ${BUL} Ep. 1 ${EM} Primeiro Golpe`);
    const hTitle = await win1.title();
    check('H', 'Título da janela no HLS', hTitle === `Ep. 1 ${BUL} Batalha HLS ${EM} Banana Ani`, hTitle);
    await waitVideo(win1, (s) => s.t >= 3.0, 8000);
    await showControls(win1);
    await click(win1, '[data-testid="settings-btn"]');
    await waitCountNeed('H', 'Painel de ajustes aberto no HLS', win1, '[data-testid="panel-content-settings"]', 1, { timeout: 5000 });
    await waitCountNeed('H', 'HLS oferece 2 qualidades (fhd e mhd)', win1, '[data-testid="panel-content-settings"] [data-testid^="quality-"]', 2, { timeout: 5000 });
    check('H', 'Qualidade fhd ativa e rotulada 1080p', (await attr(win1, '[data-testid="quality-fhd"]', 'aria-pressed')) === 'true' && ((await text(win1, '[data-testid="quality-fhd"]')) || '').includes('1080p'), await text(win1, '[data-testid="quality-fhd"]'));
    check('H', 'Qualidade mhd disponível e rotulada 720p', ((await text(win1, '[data-testid="quality-mhd"]')) || '').includes('720p'), await text(win1, '[data-testid="quality-mhd"]'));
    const tBefore = (await videoState(win1)).t;
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="quality-mhd"]'), 'Qualidade: 720p', 2500);
      need('H', 'Troca para 720p exibe HUD', !!r.ok, { seen: r.seen });
      await requirePlaying(win1, 'H', 'Troca para 720p recarrega HLS em 640x360 mantendo posição', {
        w: 640, h: 360, minTime: 0.05, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/2011\?anime=102/, srcRe: /^blob:/, resumeFrom: tBefore, timeout: 20000,
      });
      const st = await videoState(win1);
      check('H', 'Posição após troca para 720p não regrediu além da tolerância', st.t >= tBefore - 0.9, { tBefore, tAfter: st.t });
      const s = await waitSettings(win1, (x) => x.defaultQuality === 'mhd');
      need('H', 'Qualidade 720p salva como preferência', !!s);
    }
    const pos2 = (await videoState(win1)).t;
    {
      const r = await hudAfter(win1, () => click(win1, '[data-testid="quality-fhd"]'), 'Qualidade: 1080p', 2500);
      need('H', 'Troca de volta para 1080p exibe HUD', !!r.ok, { seen: r.seen });
      await requirePlaying(win1, 'H', 'Troca para 1080p recarrega HLS em 960x540 mantendo posição', {
        w: 960, h: 540, minTime: 0.05, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/2011\?anime=102/, srcRe: /^blob:/, resumeFrom: pos2, timeout: 20000,
      });
      const st = await videoState(win1);
      check('H', 'Posição após troca para 1080p não regrediu além da tolerância', st.t >= pos2 - 0.9, { pos2, tAfter: st.t });
      const s = await waitSettings(win1, (x) => x.defaultQuality === 'fhd');
      need('H', 'Qualidade 1080p salva como preferência', !!s);
    }
    await click(win1, '[data-testid="panel-close"]');
    await waitCountNeed('H', 'Painel fechado após ajustes de qualidade', win1, '[data-testid="player-panel"]', 0, { timeout: 4000 });
    need('H', 'Pausa no HLS 2011', await pauseKeyOrButton(win1));
    await waitHistoryNeed(win1, 'H', 'HLS 2011 salva progresso parcial', '2011', (h) => h.percentage > 0.004 && h.percentage < 0.95 && h.position > 2);
    await seekAndWait(win1, 'H', 'Seek do HLS 2011 para 8,0s', 8.0);
    await showControls(win1);
    await click(win1, '[data-testid="next-episode"]');
    await requirePlaying(win1, 'H', 'Próximo do HLS abre 2012 em 960x540', {
      w: 960, h: 540, minTime: 0.8, titleRe: /^Ep\. 2 • /, urlRe: /#\/assistir\/2012\?anime=102/, srcRe: /^blob:/,
    });
    await waitTextNeed('H', 'Título do episódio 2012', win1, '[data-testid="player-episode-title"]', `T1. Batalha HLS ${BUL} Ep. 2 ${EM} Segundo Golpe`);
    const saved2011 = await waitHistoryNeed(win1, 'H', 'Progresso de 2011 salvo em ~8s ao avançar', '2011', (h) => Math.abs(h.position - 8) < 1);
    await pauseByButton(win1);
    await waitHistoryNeed(win1, 'H', 'Episódio 2012 salva progresso parcial', '2012', (h) => h.position >= 0.4 && h.position < 8 && h.completed === false);
    await showControls(win1);
    await click(win1, '[data-testid="prev-episode"]');
    await requirePlaying(win1, 'H', 'Anterior do HLS volta para 2011 retomando ~8s', {
      w: 960, h: 540, minTime: 0.8, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/2011\?anime=102/, srcRe: /^blob:/, resumeFrom: saved2011.position,
    });
    await waitTextNeed('H', 'Título do episódio 2011 ao voltar', win1, '[data-testid="player-episode-title"]', `T1. Batalha HLS ${BUL} Ep. 1 ${EM} Primeiro Golpe`);
    await pauseByButton(win1);
    await waitHistoryNeed(win1, 'H', 'Retomada do HLS 2011 mantém posição ≥ 7,5s', '2011', (h) => h.position >= 7.5);
    await showControls(win1);
    await click(win1, '[data-testid="player-back"]');
    await waitTextNeed('H', 'Voltar do player HLS abre os detalhes de Batalha HLS', win1, '[data-testid="anime-title"]', 'Batalha HLS', { timeout: 8000 });
    // =====================================================================
    // I. Episódio indisponível, erro de stream com retry e episódio inexistente
    // =====================================================================
    await win1.evaluate(() => { location.hash = '#/assistir/3012?anime=103'; });
    await waitCountNeed('I', 'Episódio indisponível mostra overlay de indisponibilidade', win1, '[data-testid="player-unavailable"]', 1, { timeout: 12000 });
    await waitTextNeed('I', 'Título do overlay de indisponível', win1, '[data-testid="player-unavailable"] h2', 'Episódio indisponível');
    const unavailText = await text(win1, '[data-testid="player-unavailable"]');
    check('I', 'Overlay explica que o episódio está indisponível no momento', !!unavailText && unavailText.includes('indisponível para reprodução no momento'), unavailText);
    check('I', 'Overlay de indisponível oferece tentar novamente e voltar', (await count(win1, '[data-testid="player-retry"]')) === 1 && (await count(win1, '[data-testid="player-status-back"]')) === 1);
    check('I', 'Controles de reprodução não aparecem em episódio indisponível', (await count(win1, '.player-controls')) === 0);
    await click(win1, '[data-testid="player-status-back"]');
    await waitTextNeed('I', 'Voltar do episódio indisponível abre os detalhes do anime', win1, '[data-testid="anime-title"]', 'Comédia na Escola', { timeout: 8000 });
    mock.failOnce('/v2/anime/episode/4011/stream', 1);
    await win1.evaluate(() => { location.hash = '#/assistir/4011?anime=104'; });
    await waitCountNeed('I', 'Falha ao obter stream exibe overlay de erro', win1, '[data-testid="player-info-error"]', 1, { timeout: 15000 });
    const infoErr = await text(win1, '[data-testid="player-info-error"]');
    check('I', 'Overlay de erro de stream contém mensagem amigável', !!infoErr && infoErr.includes('Não foi possível carregar o episódio') && infoErr.includes('problemas no momento'), infoErr);
    await waitCountNeed('I', 'Overlay de erro oferece botão Tentar novamente', win1, '[data-testid="player-info-error"] [data-testid="player-retry"]', 1);
    await click(win1, '[data-testid="player-info-error"] [data-testid="player-retry"]');
    await requirePlaying(win1, 'I', 'Tentar novamente carrega e reproduz 4011 (MP4)', {
      w: 640, h: 360, minTime: 0.5, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/4011\?anime=104/, srcRe: /\/media\/ep1\.mp4/,
    });
    await waitTextNeed('I', 'Título do anime 104 no player', win1, '[data-testid="player-anime-title"]', 'Drama Perdido');
    await waitTextNeed('I', 'Título do episódio 4011 no player', win1, '[data-testid="player-episode-title"]', `T1. Drama ${BUL} Ep. 1 ${EM} O Começo`);
    await waitVideo(win1, (s) => s.t >= 1.3, 5000);
    need('I', 'Pausa no episódio 4011', await pauseKeyOrButton(win1));
    await waitHistoryNeed(win1, 'I', 'Episódio 4011 salva progresso parcial', '4011', (h) => h.completed === false && h.position >= 0.8 && h.position < 8);
    await win1.evaluate(() => { location.hash = '#/assistir/3999?anime=103'; });
    await waitCountNeed('I', 'Episódio inexistente exibe overlay de erro', win1, '[data-testid="player-info-error"]', 1, { timeout: 12000 });
    const notFound = await text(win1, '[data-testid="player-info-error"]');
    check('I', 'Episódio inexistente exibe mensagem específica', !!notFound && notFound.includes('Episódio não encontrado.'), notFound);
    await click(win1, '[data-testid="player-status-back"]');
    await waitTextNeed('I', 'Voltar do episódio inexistente abre os detalhes do anime', win1, '[data-testid="anime-title"]', 'Comédia na Escola', { timeout: 8000 });
    const histIdsAfterI = await waitUntilNeed('I', 'Histórico tem 6 episódios na ordem do mais recente', async () => {
      const ids = (await getHistoryList(win1)).map((h) => String(h.episodeId));
      return ids.join(',') === '4011,2011,2012,1021,1012,1011' ? ids : null;
    }, 6000, 150, (last) => `obtido=${JSON.stringify(last)}`);
    check('I', 'Histórico não inclui episódios indisponíveis ou inexistentes', histIdsAfterI.length === 6 && !histIdsAfterI.includes('3012') && !histIdsAfterI.includes('3999'), histIdsAfterI);
    // =====================================================================
    // J. Favoritos: lista, remoção com hover e atualização
    // =====================================================================
    await goto(win1, 'J', '#/favoritos');
    await waitCountNeed('J', 'Favoritos lista 2 animes', win1, '[data-testid="favorites-grid"] .favorite-item .anime-card', 2, { timeout: 8000 });
    const favIdsUI = await attrs(win1, '[data-testid="favorites-grid"] .favorite-item .anime-card', 'data-anime-id');
    check('J', 'Ordem inicial dos favoritos é 102, 101', favIdsUI.join(',') === '102,101', favIdsUI);
    await checkImages(win1, 'J', 'Favoritos', '[data-testid="favorites-page"]');
    await hover(win1, '.favorite-item .anime-card[data-anime-id="102"]');
    await click(win1, '.anime-card[data-anime-id="102"] .card-remove-btn');
    const toastRemoved = waitToast(win1, `“Batalha HLS” foi removido dos favoritos.`, 4000);
    await waitCountNeed('J', 'Remover favorito deixa 1 card na lista', win1, '[data-testid="favorites-grid"] .favorite-item .anime-card', 1, { timeout: 6000 });
    await waitUntilNeed('J', 'Somente o anime 101 permanece na grade', async () => {
      const ids = await attrs(win1, '[data-testid="favorites-grid"] .anime-card', 'data-anime-id');
      return ids.length === 1 && ids[0] === '101';
    }, 5000, 120);
    await waitUntilNeed('J', 'Backend mantém apenas o favorito 101', async () => [...mock.state.favorites].join(',') === '101', 6000, 150);
    await waitUntilNeed('J', 'Badge de favoritos na navegação cai para 1', async () => (await text(win1, '[href="#/favoritos"] .nav-badge')) === '1', 6000, 150);
    const removedToastText = await toastRemoved;
    check('J', 'Toast confirma remoção de Batalha HLS dos favoritos', !!removedToastText, removedToastText);
    await click(win1, '[data-testid="favorites-refresh"]');
    await waitCountNeed('J', 'Atualizar favoritos mantém 1 card', win1, '[data-testid="favorites-grid"] .favorite-item .anime-card', 1, { timeout: 6000 });
    const favAfterJ = await waitUntilNeed('J', 'Lista de favoritos retorna apenas Aventura Estelar', async () => {
      const list = await getFavoritesList(win1);
      return list.length === 1 && idsOf(list)[0] === '101' && list[0].title === 'Aventura Estelar' ? list : null;
    }, 6000, 150);
    check('J', 'Favorito restante é Aventura Estelar', favAfterJ[0].title === 'Aventura Estelar', favAfterJ[0].title);

    // =====================================================================
    // K. Home: continuar assistindo e sincronização de recentes com a API
    // =====================================================================
    await goto(win1, 'K', '#/');
    await waitCountNeed('K', 'Home pronta com fileira de continuar', win1, '[data-testid="home-page"]', 1, { timeout: 10000 });
    await checkImages(win1, 'K', 'Home com continuar assistindo', '[data-testid="home-page"]');
    await waitCountNeed('K', 'Continuar assistindo exibe 3 animes em andamento (um cartão por anime)', win1, '[data-testid="continue-row"] .landscape-card', 3, { timeout: 10000 });
    const contIds = await attrs(win1, '[data-testid="continue-row"] .landscape-card', 'data-testid');
    check('K', 'Continuar assistindo ordenado por anime mais recente e com um único cartão por anime', contIds.join(',') === 'continue-card-4011,continue-card-2012,continue-card-1021', contIds);
    check('K', 'Continuar assistindo mantém o episódio mais avançado (2012) mesmo com 2011 mais recente no histórico', contIds.includes('continue-card-2012') && !contIds.includes('continue-card-2011') && !contIds.includes('continue-card-1011'), contIds);
    const saved1021K = (await getHistoryList(win1)).find((h) => String(h.episodeId) === '1021');
    need('K', 'Histórico contém 1021 antes de continuar', !!saved1021K, saved1021K);
    await click(win1, '[data-testid="continue-card-1021"] a.landscape-link');
    await requirePlaying(win1, 'K', 'Continuar assistindo retoma 1021 da posição salva', {
      w: 640, h: 360, minTime: 0.2, titleRe: /^Ep\. 3 • /, urlRe: /#\/assistir\/1021\?anime=101/, srcRe: /\/media\/ep1\.mp4/, resumeFrom: saved1021K.position,
    });
    await waitVideo(win1, (s) => s.t >= saved1021K.position + 0.6, 5000);
    need('K', 'Pausa no episódio 1021 após avançar', await pauseKeyOrButton(win1));
    const kEntry = await waitHistoryNeed(win1, 'K', 'Novo progresso de 1021 é salvo com updatedAt maior', '1021', (h) => h.position > saved1021K.position + 0.3 && h.updatedAt > saved1021K.updatedAt);
    check('K', 'Posição de 1021 avançou além da salva', kEntry.position > saved1021K.position, { antes: saved1021K.position, depois: kEntry.position });
    const beforePosts = mock.state.recentsPosts.length;
    const recentsPost = await waitUntilNeed('K', 'Sincronização de recentes envia POST /v2/anime/recents', async () => {
      const posts = mock.state.recentsPosts;
      return posts.length > beforePosts ? posts[posts.length - 1] : null;
    }, 14000, 250, 'nenhum POST de recentes dentro de 14s');
    check('K', 'Lista de recentes enviada é [101, 104, 102]', JSON.stringify(recentsPost.recents) === '[101,104,102]', recentsPost.recents);
    const cw = Array.isArray(recentsPost.current_watching) ? recentsPost.current_watching : [];
    check('K', 'current_watching contém 3 animes em andamento', cw.length === 3, cw);
    const cwKeysOk = cw.every((x) => Object.keys(x).sort().join(',') === 'anime_id,episode_id,order_id,percentage');
    check('K', 'Cada item de current_watching tem apenas as chaves esperadas', cwKeysOk, cw.map((x) => Object.keys(x).sort().join(',')));
    const cwIntsOk = cw.every((x) => Number.isInteger(x.percentage) && x.percentage >= 0 && x.percentage <= 100 && Number.isInteger(x.order_id) && x.order_id >= 1 && x.order_id <= 3 && Number.isInteger(x.anime_id) && Number.isInteger(x.episode_id));
    check('K', 'percentage e order_id são inteiros válidos', cwIntsOk, cw);
    const orders = cw.map((x) => x.order_id).sort((a, b) => a - b);
    check('K', 'order_id cobre 1..3 sem duplicatas', orders.join(',') === '1,2,3', orders);
    const cwSorted = [...cw].sort((a, b) => a.order_id - b.order_id).map((x) => [x.anime_id, x.episode_id, x.order_id]);
    check('K', 'Ordem atual de current_watching é [[102,2011,1],[104,4011,2],[101,1021,3]]', JSON.stringify(cwSorted) === '[[102,2011,1],[104,4011,2],[101,1021,3]]', cwSorted);
    const postJson = JSON.stringify({ recents: recentsPost.recents, current_watching: recentsPost.current_watching });
    check('K', 'Corpo de recentes não contém token nem Bearer', !postJson.includes(TOKEN) && !/Bearer/i.test(postJson), postJson.slice(0, 200));
    check('K', 'Token de autenticação vai apenas no campo token do corpo', recentsPost.token === TOKEN, typeof recentsPost.token);
    await showControls(win1);
    await click(win1, '[data-testid="player-back"]');
    await waitTextNeed('K', 'Voltar do player após continuar abre o anime', win1, '[data-testid="anime-title"]', 'Aventura Estelar', { timeout: 8000 });
    // =====================================================================
    // L. Histórico: filtros, busca, remoção, atualização e confirmação de limpar
    // =====================================================================
    await goto(win1, 'L', '#/historico');
    await waitCountNeed('L', 'Histórico lista 6 episódios', win1, '[data-testid^="history-item-"]', 6, { timeout: 8000 });
    check('L', 'Item mais recente do histórico é 1021', (await attr(win1, '[data-testid^="history-item-"]', 'data-testid')) === 'history-item-1021', await attr(win1, '[data-testid^="history-item-"]', 'data-testid'));
    await checkImages(win1, 'L', 'Histórico', '[data-testid="history-page"]');
    await click(win1, '[data-testid="history-filter-completed"]');
    await waitCountNeed('L', 'Filtro Concluídos mostra 1 item', win1, '[data-testid^="history-item-"]', 1, { timeout: 5000 });
    check('L', 'Item concluído é o episódio 1012', (await count(win1, '[data-testid="history-item-1012"]')) === 1);
    check('L', 'Card concluído tem classe is-completed', ((await attr(win1, '[data-testid="history-item-1012"]', 'class')) || '').includes('is-completed'));
    await waitTextNeed('L', 'Selo de concluído exibido no card', win1, '[data-testid="history-item-1012"] .history-status .badge-done', 'Concluído', { timeout: 4000 });
    await click(win1, '[data-testid="history-filter-inprogress"]');
    await waitCountNeed('L', 'Filtro Em andamento mostra 5 itens', win1, '[data-testid^="history-item-"]', 5, { timeout: 5000 });
    check('L', 'Nenhum item concluído no filtro Em andamento', (await count(win1, '[data-testid^="history-item-"].is-completed')) === 0);
    await click(win1, '[data-testid="history-filter-all"]');
    await waitCountNeed('L', 'Filtro Todos restaura 6 itens', win1, '[data-testid^="history-item-"]', 6, { timeout: 5000 });
    await fill(win1, '[data-testid="history-search"]', 'drama');
    await waitCountNeed('L', 'Busca "drama" filtra para 1 item', win1, '[data-testid^="history-item-"]', 1, { timeout: 5000 });
    check('L', 'Busca "drama" encontra o episódio 4011', (await count(win1, '[data-testid="history-item-4011"]')) === 1);
    await fill(win1, '[data-testid="history-search"]', '');
    await waitCountNeed('L', 'Limpar busca do histórico volta a 6 itens', win1, '[data-testid^="history-item-"]', 6, { timeout: 5000 });
    await click(win1, '[data-testid="history-remove-4011"]');
    await waitCountNeed('L', 'Remover item 4011 deixa 5 no histórico', win1, '[data-testid^="history-item-"]', 5, { timeout: 5000 });
    await waitUntilNeed('L', 'Remoção de 4011 persiste no backend', async () => !(await getHistoryList(win1)).some((h) => String(h.episodeId) === '4011'), 5000, 150);
    check('L', 'Card 4011 some da lista', (await count(win1, '[data-testid="history-item-4011"]')) === 0);
    await click(win1, '[data-testid="history-refresh"]');
    await waitUntilNeed('L', 'Atualizar histórico conclui mantendo 5 itens', async () => (await isDisabled(win1, '[data-testid="history-refresh"]')) === false && (await count(win1, '[data-testid^="history-item-"]')) === 5, 6000, 150);
    await click(win1, '[data-testid="history-clear"]');
    await waitCountNeed('L', 'Limpar histórico abre diálogo de confirmação', win1, '.modal-card[role="dialog"]', 1, { timeout: 4000 });
    await waitTextNeed('L', 'Título do diálogo de limpar histórico', win1, '.modal-card[role="dialog"] h3', 'Limpar todo o histórico?');
    await click(win1, '.modal-card .modal-actions .btn-ghost');
    await waitCountNeed('L', 'Cancelar fecha o diálogo de limpeza', win1, '.modal-card[role="dialog"]', 0, { timeout: 4000 });
    await waitCountNeed('L', 'Cancelar preserva os 5 itens do histórico', win1, '[data-testid^="history-item-"]', 5, { timeout: 4000 });
    await click(win1, '[data-testid="history-clear"]');
    await waitCountNeed('L', 'Diálogo reabre para teste da tecla Escape', win1, '.modal-card[role="dialog"]', 1, { timeout: 4000 });
    await win1.keyboard.press('Escape');
    await waitCountNeed('L', 'Escape fecha o diálogo de limpeza', win1, '.modal-card[role="dialog"]', 0, { timeout: 4000 });
    await waitCountNeed('L', 'Escape também preserva os 5 itens', win1, '[data-testid^="history-item-"]', 5, { timeout: 4000 });
    // =====================================================================
    // M. Perfil: estatísticas, diagnóstico, pasta de dados e site
    // =====================================================================
    await goto(win1, 'M', '#/perfil');
    await waitTextNeed('M', 'Nome do perfil autenticado', win1, '[data-testid="profile-name"]', 'Testador', { timeout: 8000 });
    await waitTextNeed('M', 'Estatística de episódios no histórico', win1, '[data-testid="stat-episódios-no-histórico"]', '5');
    await waitTextNeed('M', 'Estatística de episódios em andamento', win1, '[data-testid="stat-em-andamento"]', '4');
    await waitTextNeed('M', 'Estatística de episódios concluídos', win1, '[data-testid="stat-concluídos"]', '1');
    await waitTextNeed('M', 'Estatística de favoritos', win1, '[data-testid="stat-favoritos"]', '1');
    await click(win1, '[data-testid="profile-copy-diag"]');
    const diag = await until(async () => {
      const c = await getClipboard(app1);
      return c && c.includes('Banana Ani 1.4.5') ? c : null;
    }, { timeout: 5000, interval: 120 });
    need('M', 'Diagnóstico copiado para a área de transferência', !!diag, String(diag).slice(0, 200));
    check('M', 'Diagnóstico informa modo live', diag.includes('Modo: Conta oficial (live)'), diag.slice(0, 300));
    check('M', 'Diagnóstico informa histórico (5 episódios, 4 em andamento, 1 concluídos)', diag.includes('Histórico: 5 episódios (4 em andamento, 1 concluídos)'), diag);
    check('M', 'Diagnóstico informa favoritos (1)', diag.includes('Favoritos: 1'), diag);
    check('M', 'Diagnóstico informa o servidor de atualizações em uso', diag.includes('Servidor de atualizações:') && diag.includes('/update/manifest.json') && diag.includes('BANANAANI_UPDATE_URL'), diag);
    check('M', 'Diagnóstico não expõe token nem cabeçalho Bearer', !diag.includes(TOKEN) && !/Bearer\s/i.test(diag), 'sem token');
    await waitToastNeed('M', 'Toast confirma cópia do diagnóstico', win1, 'Informações de diagnóstico copiadas (sem senha ou token).', 4000);
    const beforeOpenFolder = (await getE2E(app1)).openedPaths.length;
    await click(win1, '[data-testid="profile-open-folder"]');
    await waitUntilNeed('M', 'Abrir pasta de dados chama shell.openPath na pasta do usuário', async () => {
      const e = await getE2E(app1);
      return e.openedPaths.length > beforeOpenFolder && normPath(e.openedPaths[e.openedPaths.length - 1]) === normPath(USER_DATA);
    }, 5000, 120, async () => JSON.stringify((await getE2E(app1)).openedPaths));
    const beforeSite = (await getE2E(app1)).openedExternal.length;
    await click(win1, '[data-testid="profile-site"]');
    await waitUntilNeed('M', 'Abrir site do Tomato usa URL oficial', async () => {
      const e = await getE2E(app1);
      return e.openedExternal.length > beforeSite && e.openedExternal.slice(beforeSite).some((u) => String(u) === 'https://tomatoanimes.com');
    }, 5000, 120, async () => JSON.stringify((await getE2E(app1)).openedExternal));

    // =====================================================================
    // N. Configurações: aparência, reprodução, legendas, atalhos, sistema e reset
    // =====================================================================
    await goto(win1, 'N', '#/configuracoes');
    await waitCountNeed('N', 'Página de configurações aberta', win1, '[data-testid="settings-page"]', 1, { timeout: 8000 });
    const cardTitles = await texts(win1, '[data-testid="settings-page"] .panel-card-head h3');
    check('N', 'Seções de configurações na ordem esperada', JSON.stringify(cardTitles) === JSON.stringify(['Aparência', 'Reprodução', 'Legendas', 'Atalhos de teclado do player', 'Sistema', 'Sobre as configurações']), cardTitles);
    await waitCountNeed('N', 'Lista de atalhos tem 10 ações', win1, '[data-testid^="shortcut-row-"]', 10, { timeout: 5000 });
    await waitCountNeed('N', 'Seletor de cor tem 6 opções', win1, '[data-testid^="accent-"]', 6, { timeout: 5000 });
    // Aparência
    await click(win1, '[data-testid="accent-emerald"]');
    await waitUntilNeed('N', 'Cor esmeralda aplicada e persistida', async () => {
      const s = await getSettings(win1);
      return s && s.accent === 'emerald' && (await rootVar(win1, '--accent')).toLowerCase() === '#2ed58a';
    }, 6000, 120, async () => `accent=${await rootVar(win1, '--accent')}`);
    need('N', 'Botão de cor esmeralda fica pressionado', (await attr(win1, '[data-testid="accent-emerald"]', 'aria-pressed')) === 'true');
    await click(win1, '[data-testid="accent-banana"]');
    await waitUntilNeed('N', 'Cor banana restaurada e persistida', async () => {
      const s = await getSettings(win1);
      return s && s.accent === 'banana' && (await rootVar(win1, '--accent')).toLowerCase() === '#ffd43b';
    }, 6000, 120, async () => `accent=${await rootVar(win1, '--accent')}`);
    await click(win1, '[data-testid="setting-reduce-motion-row"] [role="switch"]');
    await waitUntilNeed('N', 'Reduzir animações ativa e aplica dataset', async () => {
      const s = await getSettings(win1);
      const ds = await win1.evaluate(() => document.documentElement.dataset.reduceMotion);
      return s && s.reduceMotion === true && ds === 'true';
    }, 5000, 120);
    check('N', 'Switch de reduzir animações marcado como ligado', (await attr(win1, '[data-testid="setting-reduce-motion-row"] [role="switch"]', 'aria-checked')) === 'true');
    await click(win1, '[data-testid="setting-reduce-motion-row"] [role="switch"]');
    await waitUntilNeed('N', 'Reduzir animações desativado e dataset removido', async () => {
      const s = await getSettings(win1);
      const ds = await win1.evaluate(() => document.documentElement.dataset.reduceMotion);
      return s && s.reduceMotion === false && ds !== 'true';
    }, 5000, 120);
    await click(win1, '[data-testid="setting-sidebar-row"] [role="switch"]');
    await waitUntilNeed('N', 'Menu lateral recolhido é ativado', async () => {
      const s = await getSettings(win1);
      return s && s.sidebarCollapsed === true && ((await attr(win1, '.app-shell', 'class')) || '').includes('sidebar-collapsed') && ((await attr(win1, '.sidebar', 'class')) || '').includes('is-collapsed');
    }, 5000, 120);
    await click(win1, '[data-testid="setting-sidebar-row"] [role="switch"]');
    await waitUntilNeed('N', 'Menu lateral é restaurado', async () => {
      const s = await getSettings(win1);
      return s && s.sidebarCollapsed === false && !((await attr(win1, '.app-shell', 'class')) || '').includes('sidebar-collapsed') && !((await attr(win1, '.sidebar', 'class')) || '').includes('is-collapsed');
    }, 5000, 120);
    // Reprodução
    await selectOpt(win1, '[data-testid="setting-quality"]', 'mhd');
    await waitSettings(win1, (s) => s.defaultQuality === 'mhd');
    need('N', 'Qualidade preferida salva como 720p (mhd)', (await getSettings(win1)).defaultQuality === 'mhd');
    await selectOpt(win1, '[data-testid="setting-quality"]', 'auto');
    await waitSettings(win1, (s) => s.defaultQuality === 'auto');
    need('N', 'Qualidade preferida restaurada para automática', (await getSettings(win1)).defaultQuality === 'auto');
    await setRange(win1, '[data-testid="setting-volume"]', 0.55);
    await waitSettings(win1, (s) => Math.abs(s.defaultVolume - 0.55) <= 0.001);
    await waitTextNeed('N', 'Volume padrão exibe 55%', win1, '[data-testid="setting-volume-row"] .range-value', '55%', { timeout: 4000 });
    await setRange(win1, '[data-testid="setting-volume"]', 0.8);
    await waitSettings(win1, (s) => Math.abs(s.defaultVolume - 0.8) <= 0.001);
    await waitTextNeed('N', 'Volume padrão restaurado em 80%', win1, '[data-testid="setting-volume-row"] .range-value', '80%', { timeout: 4000 });
    await selectOpt(win1, '[data-testid="setting-autonext-delay"]', '3');
    await waitSettings(win1, (s) => s.autoNextDelay === 3);
    need('N', 'Espera do próximo episódio salva em 3s', (await getSettings(win1)).autoNextDelay === 3);
    // Pular abertura
    const skipSwitch = '[data-testid="setting-skip-intro-row"] [role="switch"]';
    check('N', 'Switch Pular abertura inicia ligado', (await attr(win1, skipSwitch, 'aria-checked')) === 'true');
    await click(win1, skipSwitch);
    await waitUntilNeed('N', 'Desativar Pular abertura persiste preferência', async () => {
      const s = await getSettings(win1);
      return s && s.skipIntroEnabled === false && (await attr(win1, skipSwitch, 'aria-checked')) === 'false';
    }, 5000, 120);
    await click(win1, skipSwitch);
    await waitUntilNeed('N', 'Reativar Pular abertura persiste preferência', async () => {
      const s = await getSettings(win1);
      return s && s.skipIntroEnabled === true && (await attr(win1, skipSwitch, 'aria-checked')) === 'true';
    }, 5000, 120);
    await setRange(win1, '[data-testid="setting-intro-duration"]', 5);
    await waitSettings(win1, (s) => s.introDuration === 5);
    await waitTextNeed('N', 'Duração da abertura exibe 0:05', win1, '[data-testid="setting-intro-duration-value"]', '0:05', { timeout: 4000 });
    check('N', 'Duração da abertura salva em 5 segundos', (await getSettings(win1)).introDuration === 5, (await getSettings(win1)).introDuration);
    // Legendas
    await selectOpt(win1, '[data-testid="setting-subtitle-size"]', 'large');
    await waitUntilNeed('N', 'Tamanho grande de legenda aplica 24px na pré-visualização', async () => (await styleOf(win1, '.subtitle-preview-line', 'fontSize')) === '24px', 5000, 120, async () => `fontSize=${await styleOf(win1, '.subtitle-preview-line', 'fontSize')}`);
    await selectOpt(win1, '[data-testid="setting-subtitle-size"]', 'medium');
    await waitUntilNeed('N', 'Tamanho médio de legenda aplica 19px na pré-visualização', async () => (await styleOf(win1, '.subtitle-preview-line', 'fontSize')) === '19px', 5000, 120, async () => `fontSize=${await styleOf(win1, '.subtitle-preview-line', 'fontSize')}`);
    await click(win1, '[data-testid="setting-subtitle-color-yellow"]');
    await waitUntilNeed('N', 'Cor amarela de legenda aplicada', async () => {
      const s = await getSettings(win1);
      return s && s.subtitleColor === 'yellow' && (await attr(win1, '[data-testid="setting-subtitle-color-yellow"]', 'aria-pressed')) === 'true' && (await styleOf(win1, '.subtitle-preview-line', 'color')) === 'rgb(255, 224, 102)';
    }, 5000, 120, async () => `color=${await styleOf(win1, '.subtitle-preview-line', 'color')}`);
    await click(win1, '[data-testid="setting-subtitle-color-white"]');
    await waitUntilNeed('N', 'Cor branca de legenda restaurada', async () => {
      const s = await getSettings(win1);
      return s && s.subtitleColor === 'white' && (await attr(win1, '[data-testid="setting-subtitle-color-white"]', 'aria-pressed')) === 'true' && (await styleOf(win1, '.subtitle-preview-line', 'color')) === 'rgb(255, 255, 255)';
    }, 5000, 120, async () => `color=${await styleOf(win1, '.subtitle-preview-line', 'color')}`);
    await selectOpt(win1, '[data-testid="setting-subtitle-background"]', 'light');
    await waitUntilNeed('N', 'Fundo claro de legenda aplicado', async () => {
      const s = await getSettings(win1);
      return s && s.subtitleBackground === 'light' && (await count(win1, '.subtitle-preview-line.subtitle-bg-light')) === 1;
    }, 5000, 120);
    await selectOpt(win1, '[data-testid="setting-subtitle-background"]', 'dark');
    await waitUntilNeed('N', 'Fundo escuro de legenda restaurado', async () => {
      const s = await getSettings(win1);
      return s && s.subtitleBackground === 'dark' && (await count(win1, '.subtitle-preview-line.subtitle-bg-dark')) === 1;
    }, 5000, 120);
    // Atalhos de teclado
    await click(win1, '[data-testid="shortcut-btn-playPause"]');
    await waitTextNeed('N', 'Gravação de atalho mostra instrução', win1, '[data-testid="shortcut-value-playPause"]', 'Pressione as teclas...');
    await press(win1, 'k');
    await waitUntilNeed('N', 'Atalho de reproduzir/pausar passa a ser K', async () =>
      (await attr(win1, '[data-testid="shortcut-value-playPause"]', 'data-combo')) === 'KeyK' && (await text(win1, '[data-testid="shortcut-value-playPause"]')) === 'K', 5000, 100);
    await waitToastNeed('N', 'Toast confirma atalho definido como K', win1, `Atalho de ${LQ}Reproduzir / pausar${RQ} definido como K.`, 5000);
    const sK = await waitSettings(win1, (s) => s.shortcuts && s.shortcuts.playPause === 'KeyK');
    need('N', 'Atalho playPause salvo como KeyK', !!sK);
    await click(win1, '[data-testid="shortcut-btn-mute"]');
    await waitTextNeed('N', 'Gravação aberta para a ação Silenciar', win1, '[data-testid="shortcut-value-mute"]', 'Pressione as teclas...');
    await press(win1, 'k');
    await waitToastNeed('N', 'Conflito de atalho é recusado com mensagem clara', win1, `A combinação K já está em uso por ${LQ}Reproduzir / pausar${RQ}. Escolha outra.`, 5000);
    check('N', 'Após conflito, gravação continua e atalho antigo de mudo é preservado', (await text(win1, '[data-testid="shortcut-value-mute"]')) === 'Pressione as teclas...' && (await attr(win1, '[data-testid="shortcut-value-mute"]', 'data-combo')) === 'KeyM', await attr(win1, '[data-testid="shortcut-value-mute"]', 'data-combo'));
    await press(win1, 'Escape');
    await waitTextNeed('N', 'Escape cancela gravação e restaura exibição de M', win1, '[data-testid="shortcut-value-mute"]', 'M');
    await waitCountNeed('N', 'Botão Alterar de Silenciar volta após cancelar', win1, '[data-testid="shortcut-btn-mute"]', 1, { timeout: 4000 });
    const sMute = await getSettings(win1);
    check('N', 'Atalho de mudo permanece KeyM', sMute && sMute.shortcuts.mute === 'KeyM', sMute && sMute.shortcuts.mute);
    await click(win1, '[data-testid="shortcut-btn-volumeUp"]');
    await waitTextNeed('N', 'Gravação aberta para Aumentar volume', win1, '[data-testid="shortcut-value-volumeUp"]', 'Pressione as teclas...');
    await press(win1, 'Backspace');
    await waitUntilNeed('N', 'Backspace remove o atalho de Aumentar volume', async () =>
      (await attr(win1, '[data-testid="shortcut-value-volumeUp"]', 'data-combo')) === '' && (await text(win1, '[data-testid="shortcut-value-volumeUp"]')) === 'Sem atalho', 5000, 100);
    await waitToastNeed('N', 'Toast confirma atalho removido', win1, `Atalho de ${LQ}Aumentar volume${RQ} removido.`, 5000);
    const sRemoved = await waitSettings(win1, (s) => s.shortcuts && s.shortcuts.volumeUp === '');
    need('N', 'Atalho volumeUp salvo como vazio', !!sRemoved);
    await click(win1, '[data-testid="shortcut-btn-volumeUp"]');
    await waitTextNeed('N', 'Gravação reaberta para Aumentar volume', win1, '[data-testid="shortcut-value-volumeUp"]', 'Pressione as teclas...');
    await press(win1, 'ArrowUp');
    await waitUntilNeed('N', 'Seta para cima redefine atalho de Aumentar volume', async () =>
      (await attr(win1, '[data-testid="shortcut-value-volumeUp"]', 'data-combo')) === 'ArrowUp' && (await text(win1, '[data-testid="shortcut-value-volumeUp"]')) === '↑', 5000, 100);
    await waitToastNeed('N', 'Toast confirma atalho definido como ↑', win1, `Atalho de ${LQ}Aumentar volume${RQ} definido como ↑.`, 5000);
    const sUp = await waitSettings(win1, (s) => s.shortcuts && s.shortcuts.volumeUp === 'ArrowUp');
    need('N', 'Atalho volumeUp salvo como ArrowUp', !!sUp);
    // Restaurar padrões: cancelar mantém alterações
    await click(win1, '[data-testid="reset-settings"]');
    await waitCountNeed('N', 'Diálogo de restaurar padrões abre', win1, '.modal-card[role="dialog"]', 1, { timeout: 4000 });
    await waitTextNeed('N', 'Título do diálogo de restaurar padrões', win1, '.modal-card[role="dialog"] h3', 'Restaurar configurações padrão?');
    await click(win1, '.modal-card .modal-actions .btn-ghost');
    await waitCountNeed('N', 'Cancelar fecha diálogo de restaurar padrões', win1, '.modal-card[role="dialog"]', 0, { timeout: 4000 });
    const sAfterCancel = await getSettings(win1);
    check('N', 'Cancelar restauração mantém alterações (delay 3 e playPause K)', sAfterCancel && sAfterCancel.autoNextDelay === 3 && sAfterCancel.shortcuts.playPause === 'KeyK', { delay: sAfterCancel && sAfterCancel.autoNextDelay, playPause: sAfterCancel && sAfterCancel.shortcuts.playPause });
    // Sistema: cache, pasta de dados, autostart e continuar assistindo
    await click(win1, '[data-testid="clear-cache"]');
    await waitToastNeed('N', 'Limpar cache exibe toast de confirmação', win1, 'Cache de imagens e catálogo limpo.', 5000);
    await waitUntilNeed('N', 'Catálogo continua indexado após limpar cache', async () => {
      const r = await getCatalog(win1, { sort: 'catalog', page: 1 });
      return r && r.sync && r.sync.synced && !r.sync.running && r.total === 30 && r.items.length === 24 && r.sync.animeCount === 30 && r.sync.mangaCount === 3;
    }, 10000, 200, (r) => JSON.stringify(r && { total: r.total, len: r.items && r.items.length, sync: r.sync }));
    await click(win1, '[data-testid="open-data-folder"]');
    await waitUntilNeed('N', 'Abrir pasta de dados nas configurações chama shell.openPath', async () => {
      const e = await getE2E(app1);
      return e.openedPaths.some((p) => normPath(p) === normPath(USER_DATA));
    }, 5000, 120, async () => JSON.stringify((await getE2E(app1)).openedPaths));
    await waitCountNeed('N', 'Opção Iniciar com o Windows está presente', win1, '[data-testid="setting-autostart-row"] [role="switch"]', 1);
    await waitUntilNeed('N', 'Switch de continuar assistindo na home inicia ligado', async () => (await attr(win1, '[data-testid="setting-show-continue-row"] [role="switch"]', 'aria-checked')) === 'true', 4000, 100);
    await click(win1, '[data-testid="setting-show-continue-row"] [role="switch"]');
    await waitSettings(win1, (s) => s.showContinueOnHome === false);
    await goto(win1, 'N', '#/');
    await waitUntilNeed('N', 'Home sem a fileira Continuar assistindo quando desativada', async () =>
      (await count(win1, '[data-testid="home-page"]')) === 1 && (await count(win1, '[data-testid="home-row-row-1"]')) === 1 && (await count(win1, '[data-testid="continue-row"]')) === 0, 12000, 200);
    await goto(win1, 'N', '#/configuracoes');
    await waitUntilNeed('N', 'Switch de continuar assistindo aparece desligado', async () => (await attr(win1, '[data-testid="setting-show-continue-row"] [role="switch"]', 'aria-checked')) === 'false', 6000, 120);
    await click(win1, '[data-testid="setting-show-continue-row"] [role="switch"]');
    await waitSettings(win1, (s) => s.showContinueOnHome === true);
    await goto(win1, 'N', '#/');
    await waitUntilNeed('N', 'Home volta a exibir 2 animes em continuar assistindo (um por anime)', async () => {
      const ids = await attrs(win1, '[data-testid="continue-row"] .landscape-card', 'data-testid');
      return ids.length === 2 && ids.join(',') === 'continue-card-1021,continue-card-2012' ? ids : null;
    }, 12000, 200);
    await goto(win1, 'N', '#/configuracoes');
    await waitCountNeed('N', 'Configurações reabertas para snapshot final', win1, '[data-testid="settings-page"]', 1, { timeout: 6000 });
    snapshot1 = await getSettings(win1);
    need('N', 'Configurações finais puderam ser lidas', !!snapshot1);
    const expScalars = {
      accent: 'banana', sidebarCollapsed: false, reduceMotion: false, defaultQuality: 'auto', autoPlayNext: true,
      autoNextDelay: 3, resumePlayback: true, skipIntroEnabled: true, introDuration: 5,
      subtitleSize: 'medium', subtitleColor: 'white', subtitleBackground: 'dark',
      subtitleOffset: 0, showContinueOnHome: true,
    };
    const scalarDiff = Object.entries(expScalars).filter(([k, v]) => snapshot1[k] !== v);
    check('N', 'Snapshot final contém todas as preferências escalares esperadas', scalarDiff.length === 0, scalarDiff.map(([k]) => `${k}=${JSON.stringify(snapshot1[k])}`));
    check('N', 'Snapshot final tem volume 0,8 e velocidade 1x', Math.abs(snapshot1.defaultVolume - 0.8) <= 0.001 && Math.abs(snapshot1.defaultRate - 1) < 0.001, { vol: snapshot1.defaultVolume, rate: snapshot1.defaultRate });
    check('N', 'Snapshot final tem os 10 atalhos esperados (playPause personalizado como K)', JSON.stringify(Object.keys(snapshot1.shortcuts).sort().map((k) => [k, snapshot1.shortcuts[k]])) === JSON.stringify(Object.keys(DEFAULT_SHORTCUTS).sort().map((k) => [k, k === 'playPause' ? 'KeyK' : DEFAULT_SHORTCUTS[k]])), snapshot1.shortcuts);
    // =====================================================================
    // O. Fechar e reabrir: persistência de sessão, preferências, biblioteca,
    //    histórico, continuar assistindo e atalhos personalizados
    // =====================================================================
    await closeAppSafe(app1);
    app1 = null;
    await sleep(700);
    const boot2 = await launchApp();
    app2 = boot2.app;
    win2 = boot2.win;
    await waitCountNeed('O', 'Aplicativo reabre na página inicial', win2, '[data-testid="home-page"]', 1, { timeout: 25000 });
    await waitTextNeed('O', 'Destaque da home é restaurado ao reabrir', win2, '.hero-title', 'Aventura Estelar', { timeout: 15000 });
    await waitCountNeed('O', 'Home reaberta mostra 2 animes em continuar assistindo (um cartão por anime)', win2, '[data-testid="continue-row"] .landscape-card', 2, { timeout: 12000 });
    const contIds2 = await attrs(win2, '[data-testid="continue-row"] .landscape-card', 'data-testid');
    check('O', 'Continuar assistindo persistido com um cartão por anime e ordem correta', contIds2.join(',') === 'continue-card-1021,continue-card-2012', contIds2);
    await waitUntilNeed('O', 'Badge de favoritos é restaurado com 1 item', async () => (await text(win2, '[href="#/favoritos"] .nav-badge')) === '1', 10000, 150);
    const settings2 = await getSettings(win2);
    need('O', 'Preferências persistidas são idênticas às do fechamento', sameSettings(settings2, snapshot1), `atual=${JSON.stringify(canonSettings(settings2))} esperado=${JSON.stringify(canonSettings(snapshot1))}`);
    const favO = await waitUntilNeed('O', 'Favoritos reabertos contêm apenas Aventura Estelar', async () => {
      const list = await getFavoritesList(win2);
      return list.length === 1 && idsOf(list)[0] === '101' && list[0].title === 'Aventura Estelar' ? list : null;
    }, 8000, 150);
    check('O', 'Título do favorito persistido é Aventura Estelar', favO[0].title === 'Aventura Estelar', favO[0].title);
    const histO = await waitUntilNeed('O', 'Histórico reaberto tem 5 episódios sem 4011', async () => {
      const list = await getHistoryList(win2);
      if (list.length !== 5) return null;
      const ids = list.map((h) => String(h.episodeId));
      return sameSet(ids, ['1011', '1012', '1021', '2011', '2012']) && !ids.includes('4011') ? list : null;
    }, 8000, 150);
    const h1012 = histO.find((h) => String(h.episodeId) === '1012');
    const h1021 = histO.find((h) => String(h.episodeId) === '1021');
    check('O', 'Episódio 1012 persiste concluído (≥ 97% e completed)', !!h1012 && h1012.completed === true && h1012.percentage >= 0.97, h1012 && { pct: h1012.percentage, completed: h1012.completed });
    check('O', 'Episódio 1021 persiste com progresso > 2s', !!h1021 && h1021.position > 2, h1021 && h1021.position);
    check('O', 'Todos os 5 episódios persistem duração do vídeo (14,5–18,5s)', histO.every((h) => h.duration >= 14.5 && h.duration <= 18.5), histO.map((h) => h.duration));
    await goto(win2, 'O', '#/favoritos');
    await waitCountNeed('O', 'Página de favoritos reaberta mostra 1 card', win2, '[data-testid="favorites-grid"] .anime-card[data-anime-id="101"]', 1, { timeout: 8000 });
    const favCardText = await text(win2, '[data-testid="favorites-grid"] .anime-card[data-anime-id="101"]');
    check('O', 'Card favorito persistido mostra Aventura Estelar', !!favCardText && favCardText.includes('Aventura Estelar'), favCardText);
    await goto(win2, 'O', '#/historico');
    await waitCountNeed('O', 'Histórico reaberto lista 5 itens', win2, '[data-testid^="history-item-"]', 5, { timeout: 8000 });
    check('O', 'Histórico reaberto marca 1012 como concluído', ((await attr(win2, '[data-testid="history-item-1012"]', 'class')) || '').includes('is-completed'));
    await waitTextNeed('O', 'Selo Concluído no histórico reaberto', win2, '[data-testid="history-item-1012"] .history-status .badge-done', 'Concluído', { timeout: 5000 });
    check('O', 'Episódio removido 4011 continua ausente após reabrir', (await count(win2, '[data-testid="history-item-4011"]')) === 0);
    await goto(win2, 'O', '#/');
    await waitCountNeed('O', 'Home reaberta mantém 2 animes em continuar assistindo', win2, '[data-testid="continue-row"] .landscape-card', 2, { timeout: 10000 });
    check('O', 'Link de continuar assistindo para 1021 existe', (await count(win2, '[data-testid="continue-card-1021"] a.landscape-link')) === 1);
    const saved1021b = histO.find((h) => String(h.episodeId) === '1021');
    await click(win2, '[data-testid="continue-card-1021"] a.landscape-link');
    await requirePlaying(win2, 'O', 'Continuar assistindo após reabrir retoma 1021 na posição persistida', {
      w: 640, h: 360, minTime: 0.2, titleRe: /^Ep\. 3 • /, urlRe: /#\/assistir\/1021\?anime=101/, srcRe: /\/media\/ep1\.mp4/, resumeFrom: saved1021b.position,
    });
    await showControls(win2);
    await waitCountNeed('O', 'Botão Pular abertura aparece no começo do episódio 1021', win2, '[data-testid="skip-intro-btn"]', 1, { timeout: 5000 });
    check('O', 'Pular abertura fica na barra inferior, dentro das ações rápidas e sem próximo no último episódio', (await count(win2, '[data-testid="player-controls"] [data-testid="player-quick-actions"] [data-testid="skip-intro-btn"]')) === 1 && (await count(win2, '[data-testid="next-episode-quick"]')) === 0 && (await count(win2, '[data-testid="player-shell"] > [data-testid="player-quick-actions"]')) === 0);
    const skipText = await text(win2, '[data-testid="skip-intro-btn"]');
    check('O', 'Botão Pular abertura mostra rótulo e duração configurada', !!skipText && skipText.includes('Pular abertura') && skipText.includes('+0:05'), skipText);
    const beforeSkip = await videoState(win2);
    const skipHud = await hudAfter(win2, () => click(win2, '[data-testid="skip-intro-btn"]'), 'Abertura pulada (+0:05)', 2500);
    const afterSkip = await waitVideo(win2, (s) => s.t >= beforeSkip.t + 4.2 && s.t <= beforeSkip.t + 6.5, 3000);
    need('O', 'Pular abertura avança 5s com HUD sem encerrar o episódio', !!skipHud.ok && !!afterSkip && afterSkip.ended === false && afterSkip.t < afterSkip.dur - 1, { hud: skipHud.text, before: beforeSkip.t, after: afterSkip && afterSkip.t, dur: afterSkip && afterSkip.dur });
    check('O', 'Episódio continua em reprodução após pular abertura', !!afterSkip && afterSkip.paused === false, afterSkip && { paused: afterSkip.paused, t: afterSkip.t });
    await blur(win2);
    await press(win2, 'k');
    const pausedK1 = await waitVideo(win2, (s) => s.paused === true, 3000);
    need('O', 'Atalho personalizado K pausa o vídeo após reabrir', !!pausedK1, await videoInfo(win2));
    check('O', 'Botão reflete pausa por K (aria-label Reproduzir)', (await attr(win2, '[data-testid="play-pause"]', 'aria-label')) === 'Reproduzir');
    await blur(win2);
    await press(win2, 'k');
    const resumedK = await waitVideo(win2, (s) => s.paused === false, 3000);
    need('O', 'Atalho personalizado K retoma o vídeo', !!resumedK, await videoInfo(win2));
    const tPausedK = (await videoState(win2)).t;
    await waitVideo(win2, (s) => s.t >= tPausedK + 0.45, 5000);
    await blur(win2);
    await press(win2, 'k');
    await waitVideo(win2, (s) => s.paused === true, 3000);
    check('O', 'K pausa novamente após avançar', true);
    await blur(win2);
    await press(win2, 'Space');
    await sleep(420);
    const afterSpace = await videoState(win2);
    check('O', 'Espaço não pausa/retoma quando o atalho foi trocado para K', !!afterSpace && afterSpace.paused === true, afterSpace && { paused: afterSpace.paused, t: afterSpace.t });
    await showControls(win2);
    await click(win2, '[data-testid="player-back"]');
    await waitTextNeed('O', 'Voltar do player reaberto abre os detalhes do anime', win2, '[data-testid="anime-title"]', 'Aventura Estelar', { timeout: 8000 });
    await goto(win2, 'O', '#/configuracoes');
    await waitCountNeed('O', 'Configurações reabertas carregam', win2, '[data-testid="settings-page"]', 1, { timeout: 8000 });
    await waitUntilNeed('O', 'Atalho playPause aparece como K na interface reaberta', async () => (await attr(win2, '[data-testid="shortcut-value-playPause"]', 'data-combo')) === 'KeyK', 5000, 120);
    check('O', 'Valor exibido do atalho playPause é K', (await text(win2, '[data-testid="shortcut-value-playPause"]')) === 'K', await text(win2, '[data-testid="shortcut-value-playPause"]'));
    check('O', 'Espera do próximo episódio persistiu em 3', (await elValue(win2, '[data-testid="setting-autonext-delay"]')) === '3', await elValue(win2, '[data-testid="setting-autonext-delay"]'));
    check('O', 'Cor de destaque banana persiste selecionada', (await attr(win2, '[data-testid="accent-banana"]', 'aria-pressed')) === 'true');
    check('O', 'Tamanho de legenda persiste médio', (await elValue(win2, '[data-testid="setting-subtitle-size"]')) === 'medium', await elValue(win2, '[data-testid="setting-subtitle-size"]'));
    check('O', 'Qualidade preferida persiste automática', (await elValue(win2, '[data-testid="setting-quality"]')) === 'auto', await elValue(win2, '[data-testid="setting-quality"]'));
    check('O', 'Switch Pular abertura persiste ligado', (await attr(win2, '[data-testid="setting-skip-intro-row"] [role="switch"]', 'aria-checked')) === 'true');
    check('O', 'Duração da abertura persiste em 5s', (await elValue(win2, '[data-testid="setting-intro-duration"]')) === '5' && (await text(win2, '[data-testid="setting-intro-duration-value"]')) === '0:05', { value: await elValue(win2, '[data-testid="setting-intro-duration"]'), label: await text(win2, '[data-testid="setting-intro-duration-value"]') });
    check('O', 'Mostrar continuar assistindo persiste ligado', (await attr(win2, '[data-testid="setting-show-continue-row"] [role="switch"]', 'aria-checked')) === 'true');
    check('O', 'Atalho de volume para cima persiste como ↑', (await attr(win2, '[data-testid="shortcut-value-volumeUp"]', 'data-combo')) === 'ArrowUp' && (await text(win2, '[data-testid="shortcut-value-volumeUp"]')) === '↑', await text(win2, '[data-testid="shortcut-value-volumeUp"]'));
    check('O', 'Atalho de mudo persiste como M', (await attr(win2, '[data-testid="shortcut-value-mute"]', 'data-combo')) === 'KeyM' && (await text(win2, '[data-testid="shortcut-value-mute"]')) === 'M', await text(win2, '[data-testid="shortcut-value-mute"]'));
    await click(win2, '[data-testid="shortcuts-restore"]');
    await waitToastNeed('O', 'Restaurar atalhos exibe toast de confirmação', win2, 'Atalhos restaurados para o padrão.', 5000);
    await waitUntilNeed('O', 'Atalho playPause volta para Espaço na interface', async () =>
      (await attr(win2, '[data-testid="shortcut-value-playPause"]', 'data-combo')) === 'Space' && (await text(win2, '[data-testid="shortcut-value-playPause"]')) === 'Espaço', 5000, 120);
    const restoredSettings = await waitUntilNeed('O', 'Atalhos restaurados coincidem com os padrões', async () => {
      const s = await getSettings(win2);
      const cur = s && s.shortcuts ? Object.keys(s.shortcuts).sort().map((k) => [k, s.shortcuts[k]]) : null;
      const exp = Object.keys(DEFAULT_SHORTCUTS).sort().map((k) => [k, DEFAULT_SHORTCUTS[k]]);
      return cur && JSON.stringify(cur) === JSON.stringify(exp) ? s : null;
    }, 5000, 120);
    check('O', 'Demais atalhos também voltaram ao padrão', JSON.stringify(Object.keys(restoredSettings.shortcuts).sort().map((k) => [k, restoredSettings.shortcuts[k]])) === JSON.stringify(Object.keys(DEFAULT_SHORTCUTS).sort().map((k) => [k, DEFAULT_SHORTCUTS[k]])), restoredSettings.shortcuts);
    await closeAppSafe(app2);
    app2 = null;
    win2 = null;
    await sleep(600);

    // =====================================================================
    // P. Verificação direta do SQLite, sessão criptografada e posts de recentes
    // =====================================================================
    const dbPath = path.join(USER_DATA, 'banana-ani.db');
    check('P', 'Banco SQLite existe na pasta de dados', fs.existsSync(dbPath), dbPath);
    let db = null;
    try {
      db = new DatabaseSync(dbPath);
      db.exec('PRAGMA busy_timeout = 2000');
      const histRows = db.prepare('SELECT episode_id, anime_id, position, duration, percentage, updated_at FROM history WHERE mode = ?').all('live');
      const histMap = new Map(histRows.map((r) => [String(r.episode_id), r]));
      check('P', 'SQLite history tem exatamente 5 episódios', histRows.length === 5 && sameSet([...histMap.keys()], ['1011', '1012', '1021', '2011', '2012']), [...histMap.keys()]);
      const r1012 = histMap.get('1012');
      const r1021 = histMap.get('1021');
      const r1011 = histMap.get('1011');
      const r2011 = histMap.get('2011');
      const r2012 = histMap.get('2012');
      check('P', 'SQLite: 1012 concluído com percentual ≥ 0,97', !!r1012 && Number(r1012.percentage) >= 0.97, r1012 && { pct: r1012.percentage, pos: r1012.position });
      check('P', 'SQLite: 1021 com posição > 2,4s', !!r1021 && Number(r1021.position) > 2.4, r1021 && r1021.position);
      check('P', 'SQLite: 1011 com posição entre 8,5s e 13s', !!r1011 && Number(r1011.position) >= 8.5 && Number(r1011.position) <= 13, r1011 && r1011.position);
      check('P', 'SQLite: 2011 com posição ≥ 7,5s', !!r2011 && Number(r2011.position) >= 7.5, r2011 && r2011.position);
      check('P', 'SQLite: 2012 com posição entre 0,4s e 6s', !!r2012 && Number(r2012.position) >= 0.4 && Number(r2012.position) <= 6, r2012 && r2012.position);
      check('P', 'SQLite: durações dos 5 episódios entre 14,5s e 18,5s', histRows.every((r) => Number(r.duration) >= 14.5 && Number(r.duration) <= 18.5), histRows.map((r) => Number(r.duration)));
      const favRows = db.prepare('SELECT anime_id, title FROM favorites WHERE mode = ?').all('live');
      check('P', 'SQLite favorites contém apenas o anime 101', favRows.length === 1 && String(favRows[0].anime_id) === '101', favRows);
      const settingsRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('settings');
      let dbSettings = null;
      try { dbSettings = settingsRow ? JSON.parse(settingsRow.value) : null; } catch { dbSettings = null; }
      check('P', 'SQLite settings guarda JSON válido', !!dbSettings, String(settingsRow && settingsRow.value).slice(0, 200));
      need('P', 'SQLite settings contém preferências', !!dbSettings);
      check('P', 'SQLite settings: aparência e reprodução', dbSettings.accent === 'banana' && Math.abs(Number(dbSettings.defaultVolume) - 0.8) <= 0.001 && dbSettings.autoNextDelay === 3 && dbSettings.showContinueOnHome === true, { accent: dbSettings.accent, vol: dbSettings.defaultVolume, delay: dbSettings.autoNextDelay, cont: dbSettings.showContinueOnHome });
      check('P', 'SQLite settings: legendas', dbSettings.subtitleSize === 'medium' && dbSettings.subtitleColor === 'white' && dbSettings.subtitleBackground === 'dark' && dbSettings.defaultQuality === 'auto', { size: dbSettings.subtitleSize, color: dbSettings.subtitleColor, bg: dbSettings.subtitleBackground, q: dbSettings.defaultQuality });
      check('P', 'SQLite settings: pular abertura e duração', dbSettings.skipIntroEnabled === true && dbSettings.introDuration === 5, { skipIntroEnabled: dbSettings.skipIntroEnabled, introDuration: dbSettings.introDuration });
      check('P', 'SQLite settings: atalhos restaurados', dbSettings.shortcuts && dbSettings.shortcuts.playPause === 'Space' && dbSettings.shortcuts.volumeUp === 'ArrowUp' && dbSettings.shortcuts.mute === 'KeyM', dbSettings.shortcuts);
      const catCounts = db.prepare('SELECT kind, COUNT(*) AS n FROM catalog_index GROUP BY kind').all();
      const catMap = Object.fromEntries(catCounts.map((r) => [String(r.kind), Number(r.n)]));
      check('P', 'SQLite catalog_index tem 30 animes e 3 mangás', catMap.anime === 30 && catMap.manga === 3, catMap);
      const syncRows = db.prepare('SELECT tag, done FROM catalog_sync').all();
      check('P', 'SQLite catalog_sync tem 3 tags concluídas', syncRows.length === 3 && syncRows.every((r) => Number(r.done) === 1), syncRows);
    } catch (err) {
      check('P', 'Leitura direta do SQLite sem erros', false, String((err && err.stack) || err).slice(0, 500));
    } finally {
      try { if (db) db.close(); } catch { /* ignore */ }
    }
    const sessPath = path.join(USER_DATA, 'session.json');
    check('P', 'Arquivo de sessão existe na pasta de dados', fs.existsSync(sessPath), sessPath);
    if (fs.existsSync(sessPath)) {
      const rawSess = fs.readFileSync(sessPath, 'utf8');
      let sessJson = null;
      try { sessJson = JSON.parse(rawSess); } catch { sessJson = null; }
      check('P', 'session.json não contém o token em texto claro', !rawSess.includes(TOKEN), `tamanho=${rawSess.length}`);
      check('P', 'session.json tem modo live e token criptografado pelo safeStorage', !!sessJson && sessJson.mode === 'live' && !!sessJson.token && sessJson.token.encrypted === true && typeof sessJson.token.data === 'string' && sessJson.token.data.length > 0 && !sessJson.token.data.includes(TOKEN), sessJson && { mode: sessJson.mode, encrypted: sessJson.token && sessJson.token.encrypted, len: sessJson.token && String(sessJson.token.data).length });
    }
    const posts = mock.state.recentsPosts;
    check('P', 'API recebeu ao menos um POST de recentes', posts.length >= 1, posts.length);
    const postsOk = posts.every((p) => p && Array.isArray(p.recents) && Array.isArray(p.current_watching) && p.recents.length > 0 && p.current_watching.length > 0);
    check('P', 'Todos os posts de recentes têm recents e current_watching', postsOk, posts.map((p) => ({ r: p && p.recents, cw: p && p.current_watching && p.current_watching.length })));
    const postsClean = posts.every((p) => {
      const payload = JSON.stringify({ recents: p.recents, current_watching: p.current_watching });
      return !payload.includes(TOKEN) && !/Bearer/i.test(payload) && p.token === TOKEN;
    });
    check('P', 'Nenhum post de recentes vaza token/Bearer fora do campo token', postsClean, `posts=${posts.length}`);

    // =====================================================================
    // Q. Mangá: continuar lendo, leitor (modos, zoom, auto-avanço), lidos,
    //    favoritos, histórico unificado e preferências persistentes
    // =====================================================================
    const boot3 = await launchApp();
    app3 = boot3.app;
    win3 = boot3.win;
    await waitCountNeed('Q', 'Home carrega com a sessão restaurada', win3, '[data-testid="home-page"]', 1, { timeout: 25000 });
    await waitTextNeed('Q', 'Destaque da home é Aventura Estelar', win3, '.hero-title', 'Aventura Estelar', { timeout: 15000 });
    const navHrefsQ = await attrs(win3, 'a.nav-item', 'href');
    check('Q', 'Sidebar mantém exatamente os 8 itens principais', JSON.stringify(navHrefsQ) === JSON.stringify(['#/', '#/catalogo', '#/buscar', '#/mangas', '#/favoritos', '#/historico', '#/perfil', '#/configuracoes']), navHrefsQ);
    check('Q', 'Atualizações é item separado com data-testid e href próprios', (await count(win3, 'a.nav-updates-item[data-testid="nav-updates"][href="#/atualizacoes"]')) === 1 && (await count(win3, 'a.nav-item[href="#/atualizacoes"]')) === 0);
    check('Q', 'Badge de atualizações não usa nav-badge nem nav-item', (await count(win3, 'a.nav-item .updates-badge')) === 0 && (await count(win3, '.updates-badge')) === 0, await count(win3, '.updates-badge'));
    await waitCountNeed('Q', 'Home mantém 3 blocos de categoria', win3, '.category-tile', 3, { timeout: 8000 });
    await waitCountNeed('Q', 'Home mantém 2 cartões de novos episódios', win3, '.landscape-new', 2, { timeout: 8000 });
    await waitCountNeed('Q', 'Home mantém 2 cartões em continuar assistindo', win3, '[data-testid="continue-row"] .landscape-card', 2, { timeout: 8000 });
    const contIdsQ = await attrs(win3, '[data-testid="continue-row"] .landscape-card', 'data-testid');
    check('Q', 'Continuar assistindo mantém os cartões 1021 e 2012', contIdsQ.join(',') === 'continue-card-1021,continue-card-2012', contIdsQ);
    const rowHeadsQ = await texts(win3, '[data-testid^="home-row-"] .row-heading h2');
    check('Q', 'Fileiras fixas da home mantêm títulos e ordem', JSON.stringify(rowHeadsQ) === JSON.stringify(['Em alta', 'Recém adicionados', 'Recomendados', 'Ação']), rowHeadsQ);
    await waitCountNeed('Q', 'Home mostra 2 mangás em Continuar lendo', win3, '[data-testid="manga-continue-row"] .manga-continue-card', 2, { timeout: 8000 });
    const mangaContIdsQ = (await attrs(win3, '[data-testid="manga-continue-row"] .manga-continue-card', 'data-testid')).sort();
    check('Q', 'Continuar lendo lista os mangás 501 e 502', sameSet(mangaContIdsQ, ['manga-continue-card-501', 'manga-continue-card-502']), mangaContIdsQ);
    const mc501 = await text(win3, '[data-testid="manga-continue-card-501"]');
    check('Q', 'Cartão de continuar lendo 501 mostra título, capítulo e página', !!mc501 && mc501.includes('Crônica do Vento') && mc501.includes('Capítulo 2 — Além das colinas') && mc501.includes('Página 1 de 3'), mc501);
    check('Q', 'Link de continuar lendo 501 aponta para o capítulo 50102', (await attr(win3, '[data-testid="manga-continue-card-501"]', 'href')) === '#/manga/501/capitulo/50102', await attr(win3, '[data-testid="manga-continue-card-501"]', 'href'));
    const mc502 = await text(win3, '[data-testid="manga-continue-card-502"]');
    check('Q', 'Cartão de continuar lendo 502 mostra título, capítulo e página', !!mc502 && mc502.includes('Escola Mágica') && mc502.includes('Capítulo 1 — Primeira aula') && mc502.includes('Página 1 de 3'), mc502);
    await waitCountNeed('Q', 'Seus gêneros aparece com pelo menos um chip', win3, '[data-testid="your-genres-row"] .genre-interest-chip', (n) => n >= 1, { timeout: 8000 });
    check('Q', 'Chip de gênero Ação aponta para o catálogo filtrado', (await attr(win3, '[data-testid="your-genre-acao"]', 'href')) === '#/catalogo?cat=acao', await attr(win3, '[data-testid="your-genre-acao"]', 'href'));
    await waitCountNeed('Q', 'Novos capítulos ainda não aparece sem capítulos novos', win3, '[data-testid="new-chapters-row"]', 0, { timeout: 4000 });

    // Leitor de mangá: abre pelo cartão Continuar lendo
    await click(win3, '[data-testid="manga-continue-card-501"]');
    check('Q', 'Continuar lendo abre o capítulo 50102', await waitHash(win3, '#/manga/501/capitulo/50102', 8000), hashOf(win3.url()));
    await waitTextNeed('Q', 'Título do capítulo 50102 no leitor', win3, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 2 — Além das colinas', { timeout: 10000 });
    await waitMangaReaderImages(win3, 'Q', 'Leitor carrega as 3 páginas do capítulo 50102', 3);
    check('Q', 'Leitor inicia no modo rolagem', await waitAttr(win3, '[data-testid="manga-reader-pages"]', 'data-mode', 'scroll'));
    await waitTextNeed('Q', 'Indicador de página inicial no modo rolagem', win3, '[data-testid="manga-reader-page-indicator"]', 'Página 1 de 3');
    await click(win3, '[data-testid="manga-reader-mode-single"]');
    check('Q', 'Modo página única exibe apenas 1 página', await waitCount(win3, '[data-testid="manga-page-frame"]', 1, { timeout: 4000 }), await count(win3, '[data-testid="manga-page-frame"]'));
    check('Q', 'Modo página única é registrado em data-mode', await waitAttr(win3, '[data-testid="manga-reader-pages"]', 'data-mode', 'single'));
    await waitTextNeed('Q', 'Modo página única mantém indicador na página 1', win3, '[data-testid="manga-reader-page-indicator"]', 'Página 1 de 3');
    await click(win3, '[data-testid="manga-reader-page-next"]');
    await waitTextNeed('Q', 'Avançar página no modo única vai para a página 2', win3, '[data-testid="manga-reader-page-indicator"]', 'Página 2 de 3');
    await click(win3, '[data-testid="manga-reader-zoom-in"]');
    await waitTextNeed('Q', 'Zoom aumenta de 100% para 110%', win3, '[data-testid="manga-reader-zoom-value"]', '110%');
    await click(win3, '[data-testid="manga-reader-mode-double"]');
    check('Q', 'Modo página dupla exibe 2 páginas', await waitCount(win3, '[data-testid="manga-page-frame"]', 2, { timeout: 4000 }), await count(win3, '[data-testid="manga-page-frame"]'));
    check('Q', 'Modo página dupla é registrado em data-mode', await waitAttr(win3, '[data-testid="manga-reader-pages"]', 'data-mode', 'double'));
    await waitTextNeed('Q', 'Indicador no modo dupla mostra páginas 2–3 de 3', win3, '[data-testid="manga-reader-page-indicator"]', 'Páginas 2–3 de 3');
    check('Q', 'Chegar ao fim no modo dupla marca o capítulo como lido', await waitAttr(win3, '[data-testid="manga-reader-toggle-read"]', 'aria-pressed', 'true', { timeout: 6000 }));
    await clearToasts(win3);
    await click(win3, '[data-testid="manga-reader-toggle-read"]');
    await waitToastNeed('Q', 'Desmarcar leitura no leitor exibe toast', win3, 'Capítulo marcado como não lido.', 5000);
    check('Q', 'Botão de leitura reflete capítulo não lido', await waitAttr(win3, '[data-testid="manga-reader-toggle-read"]', 'aria-pressed', 'false', { timeout: 5000 }));
    await waitUntilNeed('Q', 'Capítulo 50102 sai dos capítulos lidos', async () => {
      const list = await getMangaReadList(win3, '501');
      return list.length === 0 || !list.includes('50102') ? list : null;
    }, 6000, 150);
    await waitUntilNeed('Q', 'Capítulo 50102 sai do histórico de mangás ao desmarcar', async () => {
      const list = await getMangaHistoryList(win3);
      return list.length > 0 && !list.some((h) => h.mangaId === '501' && h.chapterId === '50102') ? list : null;
    }, 6000, 150);
    await clearToasts(win3);
    await click(win3, '[data-testid="manga-reader-toggle-read"]');
    await waitToastNeed('Q', 'Marcar leitura no leitor exibe toast', win3, 'Capítulo marcado como lido.', 5000);
    const p501Q = await waitUntilNeed('Q', 'Progresso de 501 registra capítulo 50102 concluído na página 3', async () => {
      const p = await getMangaProgressOf(win3, '501');
      return p && p.chapterId === '50102' && p.page === 2 && p.completed === true ? p : null;
    }, 6000, 150, (last) => JSON.stringify(last));
    check('Q', 'Progresso concluído de 501 tem 3 páginas', p501Q.totalPages === 3, p501Q);
    await waitTextNeed('Q', 'Indicador após marcar lido mostra páginas 3–3 de 3', win3, '[data-testid="manga-reader-page-indicator"]', 'Páginas 3–3 de 3');
    check('Q', 'Modo dupla na última página exibe 1 frame', await waitCount(win3, '[data-testid="manga-page-frame"]', 1, { timeout: 4000 }), await count(win3, '[data-testid="manga-page-frame"]'));
    await click(win3, '[data-testid="manga-reader-mode-scroll"]');
    check('Q', 'Voltar ao modo rolagem exibe as 3 páginas', await waitCount(win3, '[data-testid="manga-page-frame"]', 3, { timeout: 4000 }), await count(win3, '[data-testid="manga-page-frame"]'));
    await click(win3, '[data-testid="manga-reader-zoom-out"]');
    await waitTextNeed('Q', 'Zoom diminui de 110% para 100%', win3, '[data-testid="manga-reader-zoom-value"]', '100%');
    await click(win3, '[data-testid="manga-reader-back"]');
    check('Q', 'Voltar do leitor abre os detalhes do mangá 501', await waitHash(win3, '#/manga/501', 8000), hashOf(win3.url()));
    await waitTextNeed('Q', 'Detalhes do mangá 501 mostram o título', win3, '[data-testid="manga-title"]', 'Crônica do Vento', { timeout: 10000 });

    // Detalhes do mangá 501: lidos, progresso, CTA e busca/ordenação de capítulos
    await waitCountNeed('Q', 'Detalhes do mangá 501 listam 2 capítulos', win3, '[data-testid="manga-chapter-item"]', 2, { timeout: 10000 });
    check('Q', 'Capítulo 50102 aparece como lido na lista', ((await attr(win3, '[data-testid="manga-chapter-item"][data-chapter-id="50102"]', 'class')) || '').includes('is-read') && (await attr(win3, '[data-testid="manga-chapter-item"][data-chapter-id="50102"]', 'data-read')) === 'true', await attr(win3, '[data-testid="manga-chapter-item"][data-chapter-id="50102"]', 'data-read'));
    await waitTextNeed('Q', 'Contador de lidos mostra 1 de 2', win3, '[data-testid="manga-read-count"]', /1 de 2 lidos/);
    await waitTextNeed('Q', 'Resumo de progresso concluído aparece no detalhe', win3, '[data-testid="manga-detail-progress"]', 'Leitura concluída em Capítulo 2 — Além das colinas.');
    await waitTextNeed('Q', 'CTA do mangá concluído vira Reler capítulo', win3, '[data-testid="manga-read-start"]', /Reler capítulo/);
    await clearToasts(win3);
    await click(win3, '[data-testid="manga-chapter-read-toggle"][data-chapter-id="50101"]');
    await waitToastNeed('Q', 'Marcar capítulo 50101 como lido pela lista exibe toast', win3, 'Capítulo marcado como lido.', 5000);
    await waitTextNeed('Q', 'Contador de lidos sobe para 2 de 2', win3, '[data-testid="manga-read-count"]', /2 de 2 lidos/);
    await waitUntilNeed('Q', 'Capítulos lidos de 501 contêm 50101 e 50102', async () => {
      const list = await getMangaReadList(win3, '501');
      return sameSet(list, ['50101', '50102']) ? list : null;
    }, 6000, 150);
    await clearToasts(win3);
    await click(win3, '[data-testid="manga-chapter-read-toggle"][data-chapter-id="50101"]');
    await waitToastNeed('Q', 'Desmarcar capítulo 50101 pela lista exibe toast', win3, 'Capítulo marcado como não lido.', 5000);
    await waitTextNeed('Q', 'Contador de lidos volta para 1 de 2', win3, '[data-testid="manga-read-count"]', /1 de 2 lidos/);
    await waitUntilNeed('Q', 'Somente 50102 permanece como capítulo lido de 501', async () => {
      const list = await getMangaReadList(win3, '501');
      return list.length === 1 && list[0] === '50102' ? list : null;
    }, 6000, 150);
    await waitUntilNeed('Q', 'Capítulo 50101 não fica no histórico de mangás', async () => {
      const list = await getMangaHistoryList(win3);
      return list.length > 0 && !list.some((h) => h.mangaId === '501' && h.chapterId === '50101') ? list : null;
    }, 6000, 150);
    await fill(win3, '[data-testid="manga-chapter-search"]', 'Além');
    await waitCountNeed('Q', 'Busca de capítulos por Além mostra só o capítulo 2', win3, '[data-testid="manga-chapter-item"]', 1, { timeout: 4000 });
    await waitCountNeed('Q', 'Busca de capítulos por Além mantém o capítulo 50102', win3, '[data-testid="manga-chapter-item"][data-chapter-id="50102"]', 1);
    await fill(win3, '[data-testid="manga-chapter-search"]', 'zzz');
    await waitCountNeed('Q', 'Busca de capítulos sem resultado zera a lista', win3, '[data-testid="manga-chapter-item"]', 0, { timeout: 4000 });
    await waitCountNeed('Q', 'Busca de capítulos sem resultado mostra estado vazio', win3, '[data-testid="manga-chapters-filter-empty"]', 1);
    await waitTextNeed('Q', 'Estado vazio da busca de capítulos explica o filtro', win3, '[data-testid="manga-chapters-filter-empty"]', /Nenhum capítulo encontrado/);
    await fill(win3, '[data-testid="manga-chapter-search"]', '');
    await waitCountNeed('Q', 'Limpar busca de capítulos volta a mostrar 2 capítulos', win3, '[data-testid="manga-chapter-item"]', 2, { timeout: 4000 });
    check('Q', 'Ordenação de capítulos inicia crescente', (await attr(win3, '[data-testid="manga-chapter-sort"]', 'data-order')) === 'asc' && JSON.stringify(await attrs(win3, '[data-testid="manga-chapter-item"]', 'data-chapter-id')) === JSON.stringify(['50101', '50102']), await attrs(win3, '[data-testid="manga-chapter-item"]', 'data-chapter-id'));
    await click(win3, '[data-testid="manga-chapter-sort"]');
    check('Q', 'Ordenar capítulos alterna para decrescente', await waitAttr(win3, '[data-testid="manga-chapter-sort"]', 'data-order', 'desc'));
    await waitUntilNeed('Q', 'Capítulos em ordem decrescente: 50102, 50101', async () => {
      const ids = await attrs(win3, '[data-testid="manga-chapter-item"]', 'data-chapter-id');
      return ids.join(',') === '50102,50101' ? ids : null;
    }, 4000, 100);
    await click(win3, '[data-testid="manga-chapter-sort"]');
    check('Q', 'Ordenar capítulos volta para crescente', await waitAttr(win3, '[data-testid="manga-chapter-sort"]', 'data-order', 'asc'));
    await waitUntilNeed('Q', 'Capítulos voltam à ordem crescente: 50101, 50102', async () => {
      const ids = await attrs(win3, '[data-testid="manga-chapter-item"]', 'data-chapter-id');
      return ids.join(',') === '50101,50102' ? ids : null;
    }, 4000, 100);
    await clearToasts(win3);
    await click(win3, '[data-testid="manga-favorite"]');
    await waitToastNeed('Q', 'Favoritar mangá 501 exibe toast', win3, 'Mangá adicionado aos favoritos.', 5000);
    check('Q', 'Botão de favorito do mangá 501 fica pressionado', await waitAttr(win3, '[data-testid="manga-favorite"]', 'aria-pressed', 'true'));
    await waitUntilNeed('Q', 'Mangá 501 entra na lista de favoritos de mangás', async () => {
      const list = await getMangaFavList(win3);
      return list.length === 1 && String(list[0].id) === '501' ? list : null;
    }, 6000, 150);

    await win3.evaluate(() => { location.hash = '#/manga/502'; });
    await waitTextNeed('Q', 'Navegar para o mangá 502 mostra Escola Mágica', win3, '[data-testid="manga-title"]', 'Escola Mágica', { timeout: 10000 });
    await waitCountNeed('Q', 'Detalhes do mangá 502 listam 2 capítulos', win3, '[data-testid="manga-chapter-item"]', 2, { timeout: 10000 });
    check('Q', 'Mangá 502 ainda não está favoritado', await waitAttr(win3, '[data-testid="manga-favorite"]', 'aria-pressed', 'false'));
    await clearToasts(win3);
    await click(win3, '[data-testid="manga-favorite"]');
    await waitToastNeed('Q', 'Favoritar mangá 502 exibe toast', win3, 'Mangá adicionado aos favoritos.', 5000);
    check('Q', 'Botão de favorito do mangá 502 fica pressionado', await waitAttr(win3, '[data-testid="manga-favorite"]', 'aria-pressed', 'true'));
    await waitUntilNeed('Q', 'Favoritos de mangás contêm 501 e 502', async () => {
      const list = await getMangaFavList(win3);
      const ids = idsOf(list);
      return list.length === 2 && sameSet(ids, ['501', '502']) ? list : null;
    }, 6000, 150);
    await waitUntilNeed('Q', 'Badge de favoritos de anime continua com 1 item', async () => (await text(win3, 'a.nav-item[href="#/favoritos"] .nav-badge')) === '1', 6000, 150);
    const favAnimeQ = await getFavoritesList(win3);
    check('Q', 'Favoritos de anime contêm somente 101', favAnimeQ.length === 1 && String(favAnimeQ[0].id) === '101', idsOf(favAnimeQ));

    await goto(win3, 'Q', '#/favoritos');
    check('Q', 'Aba de favoritos de animes inicia selecionada', await waitAttr(win3, '[data-testid="favorites-tab-animes"]', 'aria-selected', 'true'));
    await waitCountNeed('Q', 'Favoritos de animes listam 1 card', win3, '[data-testid="favorites-grid"] .favorite-item .anime-card', 1, { timeout: 8000 });
    await click(win3, '[data-testid="favorites-tab-mangas"]');
    await waitCountNeed('Q', 'Aba de mangás favoritos lista 2 cards', win3, '[data-testid="manga-favorites-grid"] a.manga-card', 2, { timeout: 6000 });
    const mangaFavIdsQ = (await attrs(win3, '[data-testid="manga-favorites-grid"] a.manga-card', 'data-manga-id')).sort();
    check('Q', 'Grade de mangás favoritos contém 501 e 502', sameSet(mangaFavIdsQ, ['501', '502']), mangaFavIdsQ);
    check('Q', 'Grade de animes some ao abrir aba de mangás', (await count(win3, '[data-testid="favorites-grid"]')) === 0);

    await goto(win3, 'Q', '#/historico');
    check('Q', 'Histórico inicia na aba de animes', await waitAttr(win3, '[data-testid="history-tab-animes"]', 'aria-selected', 'true'));
    await waitCountNeed('Q', 'Aba de animes do histórico lista 5 episódios', win3, '[data-testid^="history-item-"]', 5, { timeout: 8000 });
    await click(win3, '[data-testid="history-tab-mangas"]');
    check('Q', 'Aba de mangás do histórico atualiza a URL', await waitHash(win3, '#/historico?tab=mangas', 5000), hashOf(win3.url()));
    await waitCountNeed('Q', 'Histórico de mangás lista 3 capítulos', win3, '[data-testid^="manga-history-item-"]', 3, { timeout: 8000 });
    const mh501Q = await text(win3, '[data-testid="manga-history-item-501-50102"]');
    check('Q', 'Item 501-50102 do histórico mostra mangá e selo Lido', !!mh501Q && mh501Q.includes('Crônica do Vento') && mh501Q.includes('Lido'), mh501Q);
    const mh501BtnQ = await text(win3, '[data-testid="manga-history-continue-501-50102"]');
    check('Q', 'Ação do histórico para capítulo lido é Reler capítulo', !!mh501BtnQ && mh501BtnQ.includes('Reler capítulo'), mh501BtnQ);
    await clearToasts(win3);
    await click(win3, '[data-testid="manga-history-remove-502-50202"]');
    await waitToastNeed('Q', 'Remover capítulo do histórico de mangás exibe toast', win3, `${LQ}Escola Mágica${RQ} foi removido do histórico de mangás.`, 5000);
    await waitCountNeed('Q', 'Histórico de mangás passa a listar 2 capítulos', win3, '[data-testid^="manga-history-item-"]', 2, { timeout: 6000 });
    await waitUntilNeed('Q', 'Histórico de mangás mantém 501-50102 e 502-50201', async () => {
      const list = await getMangaHistoryList(win3);
      const keys = mangaHistoryKeys(list);
      return list.length === 2 && sameSet(keys, ['501-50102', '502-50201']) ? list : null;
    }, 6000, 150);
    await waitCountNeed('Q', 'Item 502-50201 continua no histórico após remover 502-50202', win3, '[data-testid="manga-history-item-502-50201"]', 1);

    // Leitor do mangá 502: auto-avanço e persistência de preferências
    await win3.evaluate(() => { location.hash = '#/manga/502/capitulo/50201'; });
    await waitTextNeed('Q', 'Abrir 50201 pelo link direto mostra o capítulo correto', win3, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 1 — Primeira aula', { timeout: 10000 });
    await waitMangaReaderImages(win3, 'Q', 'Capítulo 50201 carrega as 3 páginas', 3);
    check('Q', 'Leitor reabre com a preferência de modo rolagem', await waitAttr(win3, '[data-testid="manga-reader-pages"]', 'data-mode', 'scroll'));
    await click(win3, '[data-testid="manga-reader-mode-single"]');
    check('Q', 'Modo página única aplicado no capítulo 50201', await waitCount(win3, '[data-testid="manga-page-frame"]', 1, { timeout: 4000 }));
    await click(win3, '[data-testid="manga-reader-auto-advance"]');
    check('Q', 'Auto-avançar fica ativo ao ser ligado', await waitAttr(win3, '[data-testid="manga-reader-auto-advance"]', 'aria-pressed', 'true'));
    await waitTextNeed('Q', 'Capítulo 50201 inicia na página 1 de 3', win3, '[data-testid="manga-reader-page-indicator"]', 'Página 1 de 3');
    await click(win3, '[data-testid="manga-reader-page-next"]');
    await waitTextNeed('Q', 'Capítulo 50201 avança para a página 2 de 3', win3, '[data-testid="manga-reader-page-indicator"]', 'Página 2 de 3');
    await click(win3, '[data-testid="manga-reader-page-next"]');
    await waitTextNeed('Q', 'Capítulo 50201 chega à página 3 de 3', win3, '[data-testid="manga-reader-page-indicator"]', 'Página 3 de 3');
    check('Q', 'Auto-avançar leva ao capítulo 50202 após o fim', await waitHash(win3, '#/manga/502/capitulo/50202', 9000), hashOf(win3.url()));
    await waitTextNeed('Q', 'Capítulo 50202 abre com o título correto', win3, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 2 — Feitiço perdido', { timeout: 10000 });
    await waitMangaReaderImages(win3, 'Q', 'Capítulo 50202 carrega no modo página única', 1);
    await click(win3, '[data-testid="manga-reader-auto-advance"]');
    check('Q', 'Auto-avançar é desligado no capítulo 50202', await waitAttr(win3, '[data-testid="manga-reader-auto-advance"]', 'aria-pressed', 'false'));
    await click(win3, '[data-testid="manga-reader-mode-scroll"]');
    await waitCountNeed('Q', 'Capítulo 50202 no modo rolagem exibe 3 páginas', win3, '[data-testid="manga-page-frame"]', 3, { timeout: 5000 });
    await waitMangaReaderImages(win3, 'Q', 'Capítulo 50202 carrega as 3 páginas no modo rolagem', 3);
    for (let i = 0; i < 8; i++) {
      if ((await text(win3, '[data-testid="manga-reader-zoom-value"]')) === '100%') break;
      await click(win3, '[data-testid="manga-reader-zoom-out"]');
      await sleep(120);
    }
    await waitTextNeed('Q', 'Zoom fica em 100% antes de salvar preferências', win3, '[data-testid="manga-reader-zoom-value"]', '100%');
    await waitUntilNeed('Q', 'Preferências do leitor são persistidas no localStorage', async () => {
      const raw = await win3.evaluate(() => localStorage.getItem('bananaani:mangaReaderPrefs:v1'));
      try {
        const p = JSON.parse(raw || 'null');
        return p && p.mode === 'scroll' && p.zoom === 100 && p.autoAdvance === false ? p : null;
      } catch {
        return null;
      }
    }, 5000, 120);
    const p502Q = await waitUntilNeed('Q', 'Progresso de 502 fica no capítulo 50202 página 1 (parcial)', async () => {
      const p = await getMangaProgressOf(win3, '502');
      return p && p.chapterId === '50202' && p.page === 0 && p.completed === false ? p : null;
    }, 7000, 150, (last) => JSON.stringify(last));
    check('Q', 'Progresso parcial de 502 tem 3 páginas', p502Q.totalPages === 3, p502Q);
    await waitUntilNeed('Q', 'Capítulo 50201 fica lido e 50202 ainda não', async () => {
      const list = await getMangaReadList(win3, '502');
      return list.includes('50201') && !list.includes('50202') ? list : null;
    }, 7000, 150);

    const progListQ = await waitUntilNeed('Q', 'Lista de progresso tem os 2 mangás lidos', async () => {
      const list = await getMangaProgressList(win3);
      return list.length === 2 ? list : null;
    }, 5000, 150, (last) => JSON.stringify(last));
    const p501FinalQ = progListQ.find((p) => p.mangaId === '501');
    const p502FinalQ = progListQ.find((p) => p.mangaId === '502');
    check('Q', 'Progresso final de 501 está concluído no capítulo 50102', !!p501FinalQ && p501FinalQ.chapterId === '50102' && p501FinalQ.page === 2 && p501FinalQ.completed === true, p501FinalQ);
    check('Q', 'Progresso final de 502 está parcial no capítulo 50202', !!p502FinalQ && p502FinalQ.chapterId === '50202' && p502FinalQ.page === 0 && p502FinalQ.completed === false, p502FinalQ);
    const read501Q = await getMangaReadList(win3, '501');
    check('Q', 'Capítulos lidos finais de 501: apenas 50102', read501Q.length === 1 && read501Q[0] === '50102', read501Q);
    const mhFinalQ = await getMangaHistoryList(win3);
    check('Q', 'Histórico final de mangás tem 3 capítulos esperados', mhFinalQ.length === 3 && sameSet(mangaHistoryKeys(mhFinalQ), ['501-50102', '502-50201', '502-50202']), mangaHistoryKeys(mhFinalQ));
    const mfFinalQ = await getMangaFavList(win3);
    check('Q', 'Favoritos finais de mangás são 501 e 502', mfFinalQ.length === 2 && sameSet(idsOf(mfFinalQ), ['501', '502']), idsOf(mfFinalQ));

    // =====================================================================
    // R. Player: assistido/não assistido, abertura por anime, preferências por
    //    conteúdo, retry automático de HLS e legenda local por arrastar e soltar
    // =====================================================================
    await win3.evaluate(() => { location.hash = '#/anime/101'; });
    await waitTextNeed('R', 'Detalhes do anime 101 mostram Aventura Estelar', win3, '[data-testid="anime-title"]', 'Aventura Estelar', { timeout: 10000 });
    await waitCountNeed('R', 'Anime 101 lista 2 episódios na primeira temporada', win3, '[data-testid^="episode-item-"]', 2, { timeout: 10000 });
    await waitTextNeed('R', 'Cabeçalho do anime mostra 1 de 3 assistidos', win3, '[data-testid="anime-progress-meta"]', /1 de 3 assistidos/);
    check('R', 'Episódio 1012 aparece como assistido', ((await attr(win3, '[data-testid="episode-item-1012"]', 'class')) || '').includes('is-watched') && (await attr(win3, '[data-testid="episode-watch-toggle-1012"]', 'aria-pressed')) === 'true', { cls: await attr(win3, '[data-testid="episode-item-1012"]', 'class'), pressed: await attr(win3, '[data-testid="episode-watch-toggle-1012"]', 'aria-pressed') });
    check('R', 'Relacionados do anime 101 incluem o anime 102', (await count(win3, '[data-testid="anime-related"] .anime-card[data-anime-id="102"]')) === 1, await count(win3, '[data-testid="anime-related"] .anime-card'));
    await clearToasts(win3);
    await click(win3, '[data-testid="episode-watch-toggle-1012"]');
    await waitToastNeed('R', 'Desmarcar episódio 1012 como assistido exibe toast', win3, 'Episódio marcado como não assistido.', 5000);
    await waitTextNeed('R', 'Progresso do anime cai para 0 de 3 assistidos', win3, '[data-testid="anime-progress-meta"]', /0 de 3 assistidos/);
    check('R', 'Botão de 1012 reflete não assistido', await waitAttr(win3, '[data-testid="episode-watch-toggle-1012"]', 'aria-pressed', 'false'));
    await waitUntilNeed('R', 'Episódio 1012 sai do histórico ao desmarcar', async () => {
      const list = await getHistoryList(win3);
      return list.length === 4 && !list.some((h) => String(h.episodeId) === '1012') ? list : null;
    }, 6000, 150, (last) => `lista=${JSON.stringify((last || []).map((h) => h.episodeId))}`);
    await clearToasts(win3);
    await click(win3, '[data-testid="episode-watch-toggle-1012"]');
    await waitToastNeed('R', 'Marcar episódio 1012 como assistido exibe toast', win3, 'Episódio marcado como assistido.', 5000);
    await waitTextNeed('R', 'Progresso do anime volta para 1 de 3 assistidos', win3, '[data-testid="anime-progress-meta"]', /1 de 3 assistidos/);
    check('R', 'Botão de 1012 reflete assistido', await waitAttr(win3, '[data-testid="episode-watch-toggle-1012"]', 'aria-pressed', 'true'));
    const h1012R = await waitUntilNeed('R', 'Histórico registra 1012 concluído com posição e duração 1', async () => {
      const list = await getHistoryList(win3);
      const h = list.find((x) => String(x.episodeId) === '1012');
      return h && h.completed === true && Number(h.position) === 1 && Number(h.duration) === 1 && Number(h.percentage) === 1 ? h : null;
    }, 6000, 150, (last) => JSON.stringify(last));

    await click(win3, '[data-testid="episode-item-1012"]');
    await requirePlaying(win3, 'R', 'Episódio 1012 abre no player MP4', {
      w: 640, h: 360, minTime: 0.2, titleRe: /^Ep\. 2 • /, urlRe: /#\/assistir\/1012\?anime=101/, srcRe: /\/media\/ep1\.mp4/,
    });
    need('R', 'Pausa no episódio 1012', await pauseByButton(win3));
    await clearToasts(win3);
    await showControls(win3);
    await click(win3, '[data-testid="settings-btn"]');
    await waitCountNeed('R', 'Painel de ajustes abre no player', win3, '[data-testid="panel-content-settings"]', 1, { timeout: 5000 });
    await waitTextNeed('R', 'Resumo inicial de abertura usa o padrão global de 5s', win3, '[data-testid="intro-override-summary"]', 'Usando o padrão global: 0:05 (5s).');
    await fill(win3, '[data-testid="intro-override-input"]', '12');
    await click(win3, '[data-testid="intro-override-save"]');
    await waitTextNeed('R', 'Resumo de abertura muda para 12s personalizados', win3, '[data-testid="intro-override-summary"]', 'Personalizado para este anime: 0:12 (12s).');
    await waitToastNeed('R', 'Salvar abertura do anime exibe toast', win3, 'Abertura de 0:12 salva para este anime.', 5000);
    const introsR1 = await waitUntilNeed('R', 'Abertura personalizada do anime 101 é persistida', async () => {
      const m = await getAnimeIntros(win3);
      return Number(m['101']) === 12 ? m : null;
    }, 5000, 120);
    check('R', 'Mapa de aberturas tem somente o anime 101 com 12s', Object.keys(introsR1).length === 1 && Number(introsR1['101']) === 12, introsR1);
    await click(win3, '[data-testid="panel-close"]');
    await waitCountNeed('R', 'Painel fecha após salvar abertura', win3, '[data-testid="panel-close"]', 0, { timeout: 4000 });
    await showControls(win3);
    const skipLabelR = await text(win3, '[data-testid="skip-intro-btn"]');
    check('R', 'Botão Pular abertura exibe +0:12 após personalização', !!skipLabelR && skipLabelR.includes('Pular abertura') && skipLabelR.includes('+0:12'), skipLabelR);
    const rBeforeSkip = await videoState(win3);
    const rSkipHud = await hudAfter(win3, () => click(win3, '[data-testid="skip-intro-btn"]'), 'Abertura pulada (+0:12)', 2500);
    check('R', 'Pular abertura personalizada exibe HUD +0:12', !!rSkipHud.ok, rSkipHud);
    const rAfterSkip = await waitVideo(win3, (s) => s.t >= rBeforeSkip.t + 11.5 && s.t <= rBeforeSkip.t + 12.8 && s.ended === false && s.t < s.dur - 0.2, 3000);
    need('R', 'Pular abertura avança 12s sem encerrar o episódio', !!rAfterSkip, { before: rBeforeSkip && rBeforeSkip.t, after: rAfterSkip && { t: rAfterSkip.t, dur: rAfterSkip.dur, ended: rAfterSkip.ended } });
    await showControls(win3);
    await click(win3, '[data-testid="settings-btn"]');
    await waitCountNeed('R', 'Painel reabre para restaurar abertura padrão', win3, '[data-testid="panel-content-settings"]', 1, { timeout: 5000 });
    await clearToasts(win3);
    await click(win3, '[data-testid="intro-override-clear"]');
    await waitTextNeed('R', 'Restaurar abertura volta ao padrão global de 5s', win3, '[data-testid="intro-override-summary"]', 'Usando o padrão global: 0:05 (5s).');
    await waitToastNeed('R', 'Restaurar abertura exibe toast', win3, 'Abertura deste anime voltou ao padrão global.', 5000);
    await waitUntilNeed('R', 'Mapa de aberturas fica vazio após restaurar', async () => {
      const m = await getAnimeIntros(win3);
      return Object.keys(m).length === 0 ? m : null;
    }, 5000, 120);
    await click(win3, '[data-testid="panel-close"]');
    await waitCountNeed('R', 'Painel fecha após restaurar abertura', win3, '[data-testid="panel-close"]', 0, { timeout: 4000 });
    await showControls(win3);
    await click(win3, '[data-testid="player-back"]');
    check('R', 'Voltar do player 1012 abre os detalhes do anime 101', await waitHash(win3, '#/anime/101', 8000), hashOf(win3.url()));

    // Preferência por conteúdo: anime 102 usa fhd mesmo com padrão global alterado
    await goto(win3, 'R', '#/configuracoes');
    await selectOpt(win3, '[data-testid="setting-quality"]', 'mhd');
    await waitSettings(win3, (s) => s.defaultQuality === 'mhd');
    check('R', 'Qualidade padrão global muda para 720p nas configurações', (await elValue(win3, '[data-testid="setting-quality"]')) === 'mhd', await elValue(win3, '[data-testid="setting-quality"]'));
    await win3.evaluate(() => { location.hash = '#/assistir/2011?anime=102'; });
    await requirePlaying(win3, 'R', 'Anime 102 abre em 1080p pela preferência do conteúdo', {
      w: 960, h: 540, minTime: 0.2, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/2011\?anime=102/, srcRe: /^blob:/,
    });
    await showControls(win3);
    await click(win3, '[data-testid="settings-btn"]');
    await waitCountNeed('R', 'Painel de ajustes abre no HLS 2011', win3, '[data-testid="panel-content-settings"]', 1, { timeout: 5000 });
    check('R', 'Qualidade fhd aparece ativa no painel antes da troca', (await attr(win3, '[data-testid="quality-fhd"]', 'aria-pressed')) === 'true');
    const rTBefore = (await videoState(win3)).t;
    const qHudR = await hudAfter(win3, () => click(win3, '[data-testid="quality-mhd"]'), 'Qualidade: 720p', 3000);
    check('R', 'Trocar qualidade para 720p exibe HUD', !!qHudR.ok, qHudR.seen);
    await requirePlaying(win3, 'R', 'Troca para 720p recarrega o HLS mantendo a posição', {
      w: 640, h: 360, minTime: 0.05, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/2011\?anime=102/, srcRe: /^blob:/, resumeFrom: rTBefore, timeout: 20000,
    });
    check('R', 'Qualidade mhd fica ativa no painel após a troca', await waitAttr(win3, '[data-testid="quality-mhd"]', 'aria-pressed', 'true'));
    const streamPrefsR = await win3.evaluate(() => window.bananaAni.getStream({ animeId: '102', episodeId: '2011' }));
    check('R', 'Preferência do conteúdo 102 salva qualidade mhd', streamPrefsR && streamPrefsR.prefs && streamPrefsR.prefs.quality === 'mhd', streamPrefsR && streamPrefsR.prefs);
    check('R', 'Qualidade padrão global continua mhd', (await getSettings(win3)).defaultQuality === 'mhd');
    await click(win3, '[data-testid="panel-close"]');
    await waitCountNeed('R', 'Painel fecha após troca de qualidade', win3, '[data-testid="panel-close"]', 0, { timeout: 4000 });
    need('R', 'Pausa no HLS 2011 antes de voltar', await pauseByButton(win3));
    await showControls(win3);
    await click(win3, '[data-testid="player-back"]');
    check('R', 'Voltar do HLS 2011 abre os detalhes do anime 102', await waitHash(win3, '#/anime/102', 8000), hashOf(win3.url()));

    await goto(win3, 'R', '#/configuracoes');
    await selectOpt(win3, '[data-testid="setting-quality"]', 'auto');
    await waitUntilNeed('R', 'Qualidade padrão global volta para automática', async () => {
      const s = await getSettings(win3);
      return s && s.defaultQuality === 'auto' ? s : null;
    }, 5000, 120);

    // Retry automático de HLS: duas falhas no manifesto e reconexão na terceira
    mock.failOnce('/media/hls/mhd/index.m3u8', 2);
    const hlsPath = '/media/hls/mhd/index.m3u8';
    const rHlsBase = mock.state.mediaRequests.filter((p) => p === hlsPath).length;
    await win3.evaluate(() => { location.hash = '#/assistir/2011?anime=102'; });
    const retryHudR = await hudAfter(win3, () => {}, 'Reconectando... tentativa 1/3', 12000);
    check('R', 'Falha de rede no HLS exibe HUD de reconexão', !!retryHudR.ok, retryHudR.seen);
    await requirePlaying(win3, 'R', 'HLS reconecta automaticamente e volta a reproduzir em 720p', {
      w: 640, h: 360, minTime: 2, titleRe: /^Ep\. 1 • /, urlRe: /#\/assistir\/2011\?anime=102/, srcRe: /^blob:/, timeout: 30000,
    });
    check('R', 'Nenhum overlay de erro de reprodução após reconexão', (await count(win3, '[data-testid="player-playback-error"]')) === 0);
    const rHlsAfter = mock.state.mediaRequests.filter((p) => p === hlsPath).length;
    check('R', 'Manifesto HLS foi requisitado ao menos 3 vezes (2 falhas + sucesso)', rHlsAfter >= rHlsBase + 3, { base: rHlsBase, after: rHlsAfter });
    need('R', 'Pausa no HLS 2011 após reconexão', await pauseByButton(win3));

    // Arrastar e soltar legenda .srt
    const srtText = fs.readFileSync(SRT, 'utf8');
    await win3.evaluate((srt) => {
      const dt = new DataTransfer();
      dt.items.add(new File([srt], 'drop_teste.srt', { type: 'text/plain' }));
      window.__e2eDt = dt;
      const shell = document.querySelector('[data-testid="player-shell"]');
      shell.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
      shell.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, srtText);
    await waitCountNeed('R', 'Arrastar arquivo sobre o player mostra overlay de legenda', win3, '[data-testid="player-drop-overlay"]', 1, { timeout: 5000 });
    await waitTextNeed('R', 'Overlay orienta a soltar a legenda', win3, '[data-testid="player-drop-overlay"]', /Solte a legenda para carregar/);
    await clearToasts(win3);
    await win3.evaluate(() => {
      const shell = document.querySelector('[data-testid="player-shell"]');
      shell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__e2eDt }));
    });
    await waitToastNeed('R', 'Soltar legenda .srt exibe toast de carregamento', win3, 'Legenda local carregada: drop_teste', 5000);
    await waitCountNeed('R', 'Overlay de arrastar some após soltar o arquivo', win3, '[data-testid="player-drop-overlay"]', 0, { timeout: 4000 });
    await waitTextNeed('R', 'Legenda local aparece no overlay de legendas do player', win3, '[data-testid="subtitle-overlay"]', /Legenda de teste do Banana Ani/, { timeout: 5000 });
    await showControls(win3);
    await click(win3, '[data-testid="subtitles-btn"]');
    await waitCountNeed('R', 'Painel de legendas abre após soltar o arquivo', win3, '[data-testid="panel-content-subtitles"]', 1, { timeout: 5000 });
    check('R', 'Faixa local drop_teste aparece selecionada no painel', (await count(win3, '.subtitle-option[data-source="local"][aria-pressed="true"]')) === 1 && ((await text(win3, '.subtitle-option[data-source="local"][aria-pressed="true"]')) || '').includes('drop_teste (arquivo local)'), await text(win3, '.subtitle-option[data-source="local"][aria-pressed="true"]'));
    await click(win3, '[data-testid="panel-close"]');
    await waitCountNeed('R', 'Painel de legendas fecha', win3, '[data-testid="panel-close"]', 0, { timeout: 4000 });

    // Arquivo inválido: toast de erro e legenda local continua ativa
    await clearToasts(win3);
    await win3.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['x'], 'video.mp4', { type: 'video/mp4' }));
      window.__e2eDtInv = dt;
      const shell = document.querySelector('[data-testid="player-shell"]');
      shell.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
      shell.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    await win3.evaluate(() => {
      const shell = document.querySelector('[data-testid="player-shell"]');
      shell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__e2eDtInv }));
    });
    await waitToastNeed('R', 'Soltar arquivo não-suportado exibe toast de orientação', win3, 'Solte um arquivo de legenda .srt ou .vtt para carregar.', 6000);
    await waitCountNeed('R', 'Overlay de arrastar some após arquivo inválido', win3, '[data-testid="player-drop-overlay"]', 0, { timeout: 4000 });
    const prefsAfterInvalidR = await win3.evaluate(() => window.bananaAni.getStream({ animeId: '102', episodeId: '2011' }));
    check('R', 'Legenda local continua ativa após arquivo inválido', !!prefsAfterInvalidR && !!prefsAfterInvalidR.prefs && /^local-drop-/.test(String(prefsAfterInvalidR.prefs.subtitleId || '')) && (await count(win3, '[data-testid="subtitle-overlay"]')) === 1, prefsAfterInvalidR && prefsAfterInvalidR.prefs);
    await showControls(win3);
    await click(win3, '[data-testid="next-episode"]');
    await requirePlaying(win3, 'R', 'Próximo episódio 2012 abre em 720p', {
      w: 640, h: 360, minTime: 0.2, titleRe: /^Ep\. 2 • /, urlRe: /#\/assistir\/2012\?anime=102/, srcRe: /^blob:/,
    });
    need('R', 'Pausa no HLS 2012', await pauseByButton(win3));
    await waitTextNeed('R', 'Legenda local permanece ativa no episódio seguinte', win3, '[data-testid="subtitle-overlay"]', /Legenda de teste do Banana Ani/, { timeout: 5000 });

    // =====================================================================
    // S. Backup e restauração: exportação sem segredos, importação com mescla,
    //    arquivo inválido e restauração de configurações pela interface
    // =====================================================================
    await showControls(win3);
    await click(win3, '[data-testid="player-back"]');
    check('S', 'Voltar do player 2012 abre os detalhes do anime 102', await waitHash(win3, '#/anime/102', 8000), hashOf(win3.url()));
    await goto(win3, 'S', '#/configuracoes');
    await waitCountNeed('S', 'Configurações abrem para exportar backup', win3, '[data-testid="settings-page"]', 1, { timeout: 8000 });
    const backupPath = path.join(RUN, 'backup.json');
    const importPath = path.join(RUN, 'backup-import.json');
    const invalidBackupPath = path.join(RUN, 'backup-invalido.json');
    await setSaveDialogFile(app3, backupPath);
    await clearToasts(win3);
    await click(win3, '[data-testid="backup-export-btn"]');
    await waitToastNeed('S', 'Exportar backup exibe toast com o caminho salvo', win3, 'Backup salvo em ' + backupPath, 8000);
    const exportedS = await waitUntilNeed('S', 'Arquivo de backup é criado com JSON válido', async () => {
      try {
        if (!fs.existsSync(backupPath)) return null;
        const raw = fs.readFileSync(backupPath, 'utf8');
        return { raw, p: JSON.parse(raw) };
      } catch {
        return null;
      }
    }, 6000, 150);
    const backup = exportedS.p;
    check('S', 'Backup tem cabeçalho Banana Ani, tipo e versão 1', backup.app === 'Banana Ani' && backup.kind === 'bananaani-backup' && backup.version === 1 && typeof backup.exportedAt === 'string' && backup.exportedAt.length > 0, { app: backup.app, kind: backup.kind, version: backup.version, exportedAt: backup.exportedAt });
    check('S', 'Backup exporta histórico (5), favoritos de anime (1) e de mangá (2)', Array.isArray(backup.history) && backup.history.length === 5 && Array.isArray(backup.favorites) && backup.favorites.length === 1 && Array.isArray(backup.mangaFavorites) && backup.mangaFavorites.length === 2, { history: backup.history && backup.history.length, favorites: backup.favorites && backup.favorites.length, mangaFavorites: backup.mangaFavorites && backup.mangaFavorites.length });
    check('S', 'Backup exporta progresso (2), histórico de mangás (3) e capítulos lidos (2)', Array.isArray(backup.mangaProgress) && backup.mangaProgress.length === 2 && Array.isArray(backup.mangaHistory) && backup.mangaHistory.length === 3 && Array.isArray(backup.mangaChaptersRead) && backup.mangaChaptersRead.length === 2, { progress: backup.mangaProgress && backup.mangaProgress.length, history: backup.mangaHistory && backup.mangaHistory.length, read: backup.mangaChaptersRead && backup.mangaChaptersRead.length });
    const readKeysS = (backup.mangaChaptersRead || []).map((r) => `${r.mangaId}-${r.chapterId}`).sort();
    check('S', 'Capítulos lidos no backup são 501-50102 e 502-50201', sameSet(readKeysS, ['501-50102', '502-50201']), readKeysS);
    check('S', 'Backup não inclui aberturas personalizadas (mapa vazio)', backup.animeIntro && typeof backup.animeIntro === 'object' && Object.keys(backup.animeIntro).length === 0, backup.animeIntro);
    const pref102S = backup.contentPrefs && backup.contentPrefs['102'];
    check('S', 'Backup guarda preferência de qualidade e legenda local do conteúdo 102', !!pref102S && pref102S.quality === 'mhd' && /^local-drop-/.test(String(pref102S.subtitleId || '')), pref102S);
    check('S', 'Backup guarda configurações com acento banana', !!backup.settings && backup.settings.accent === 'banana', backup.settings && backup.settings.accent);
    check('S', 'Backup não contém token, sessão nem Bearer', !exportedS.raw.includes(TOKEN) && !exportedS.raw.includes('"token"') && !exportedS.raw.includes('"session"') && !/Bearer/.test(exportedS.raw), `token=${exportedS.raw.includes(TOKEN)}`);

    // Muta o backup para exercitar a mescla na importação
    backup.favorites.push({ id: '103', title: 'Comédia na Escola', cover: '', genres: ['Comédia', 'Aventura'], year: 2022, rating: 7.9 });
    backup.history.push({ episodeId: '3011', animeId: '103', animeTitle: 'Comédia na Escola', animeCover: '', seasonId: '3101', seasonName: 'T1. Escola', episodeNumber: '1', episodeTitle: 'Primeiro Dia', thumbnail: '', position: 5, duration: 16, percentage: 0.3125, updatedAt: Date.now(), completed: false });
    backup.mangaFavorites.push({ id: '503', title: 'Lâmina Silenciosa', cover: '', addedAt: Date.now() });
    const mp502S = (backup.mangaProgress || []).find((p) => p.mangaId === '502');
    need('S', 'Backup contém progresso do mangá 502 para mutar', !!mp502S, JSON.stringify(backup.mangaProgress));
    delete mp502S.nextChapterId;
    delete mp502S.nextChapterTitle;
    Object.assign(mp502S, { chapterId: '50202', page: 2, totalPages: 3, pageProgress: 1, completed: true, updatedAt: Date.now() + 5000 });
    backup.settings = { ...(backup.settings || {}), accent: 'emerald', reduceMotion: true };
    fs.writeFileSync(importPath, JSON.stringify(backup, null, 2), 'utf8');
    await setDialogFile(app3, importPath);
    await clearToasts(win3);
    await click(win3, '[data-testid="backup-import-btn"]');
    await waitToastNeed('S', 'Importar backup exibe toast de sucesso completo', win3, 'Backup importado. Histórico, favoritos, progresso de leitura e configurações foram atualizados.', 8000);
    const sImported = await waitSettings(win3, (s) => s.accent === 'emerald' && s.reduceMotion === true, 6000);
    need('S', 'Importação aplica acento esmeralda e reduzir animações', !!sImported, JSON.stringify(await getSettings(win3)));
    await waitUntilNeed('S', 'dataset reduceMotion fica true após importação', async () => (await win3.evaluate(() => document.documentElement.dataset.reduceMotion)) === 'true', 4000, 100);
    await waitUntilNeed('S', 'Variável CSS --accent fica esmeralda após importação', async () => (await rootVar(win3, '--accent')).toLowerCase() === '#2ed58a', 5000, 120);
    await waitUntilNeed('S', 'Favoritos de anime mesclados contêm 101 e 103', async () => {
      const list = await getFavoritesList(win3);
      return list.length === 2 && sameSet(idsOf(list), ['101', '103']) ? list : null;
    }, 6000, 150, (last) => JSON.stringify(idsOf(last || [])));
    await waitUntilNeed('S', 'Badge de favoritos de anime sobe para 2', async () => (await text(win3, 'a.nav-item[href="#/favoritos"] .nav-badge')) === '2', 6000, 150);
    await waitUntilNeed('S', 'Favoritos de mangás mesclados contêm 501, 502 e 503', async () => {
      const list = await getMangaFavList(win3);
      return list.length === 3 && sameSet(idsOf(list), ['501', '502', '503']) ? list : null;
    }, 6000, 150, (last) => JSON.stringify(idsOf(last || [])));
    await waitUntilNeed('S', 'Progresso importado do mangá 502 fica concluído no capítulo 50202 página 3', async () => {
      const p = await getMangaProgressOf(win3, '502');
      return p && p.chapterId === '50202' && p.page === 2 && p.completed === true ? p : null;
    }, 6000, 150, (last) => JSON.stringify(last));
    await waitUntilNeed('S', 'Histórico de animes mesclado contém 3011 e os 5 episódios anteriores', async () => {
      const list = await getHistoryList(win3);
      const epIds = list.map((h) => String(h.episodeId));
      return list.length === 6 && sameSet(epIds, ['1011', '1012', '1021', '2011', '2012', '3011']) ? list : null;
    }, 6000, 150, (last) => JSON.stringify((last || []).map((h) => String(h.episodeId))));
    const h3011S = (await getHistoryList(win3)).find((h) => String(h.episodeId) === '3011');
    check('S', 'Episódio 3011 importado mantém posição 5, duração 16 e não concluído', !!h3011S && Number(h3011S.position) === 5 && Number(h3011S.duration) === 16 && h3011S.completed === false, h3011S);
    await waitUntilNeed('S', 'Capítulos lidos do mangá 502 incluem 50201 e 50202', async () => {
      const list = await getMangaReadList(win3, '502');
      return list.includes('50201') && list.includes('50202') ? list : null;
    }, 6000, 150);
    const mhImportS = await getMangaHistoryList(win3);
    check('S', 'Histórico de mangás após importação mantém os 3 capítulos esperados', mhImportS.length === 3 && sameSet(mangaHistoryKeys(mhImportS), ['501-50102', '502-50201', '502-50202']), mangaHistoryKeys(mhImportS));
    await goto(win3, 'S', '#/favoritos');
    await waitCountNeed('S', 'Favoritos mostram 2 animes após importação', win3, '[data-testid="favorites-grid"] .favorite-item .anime-card', 2, { timeout: 8000 });
    const favIdsS = (await attrs(win3, '[data-testid="favorites-grid"] .favorite-item .anime-card', 'data-anime-id')).sort();
    check('S', 'Grade de favoritos de anime contém 101 e 103', sameSet(favIdsS, ['101', '103']), favIdsS);
    await click(win3, '[data-testid="favorites-tab-mangas"]');
    await waitCountNeed('S', 'Favoritos de mangás mostram 3 cards após importação', win3, '[data-testid="manga-favorites-grid"] a.manga-card', 3, { timeout: 6000 });
    const mangaFavIdsS = (await attrs(win3, '[data-testid="manga-favorites-grid"] a.manga-card', 'data-manga-id')).sort();
    check('S', 'Grade de mangás favoritos contém 501, 502 e 503', sameSet(mangaFavIdsS, ['501', '502', '503']), mangaFavIdsS);

    // Backup inválido não altera os dados
    fs.writeFileSync(invalidBackupPath, '{"foo":"bar"}', 'utf8');
    await setDialogFile(app3, invalidBackupPath);
    await goto(win3, 'S', '#/configuracoes');
    await waitCountNeed('S', 'Configurações reabrem para importar backup inválido', win3, '[data-testid="settings-page"]', 1, { timeout: 8000 });
    await clearToasts(win3);
    await click(win3, '[data-testid="backup-import-btn"]');
    await waitToastNeed('S', 'Importar arquivo inválido exibe toast de erro', win3, 'não é um backup do Banana Ani', 6000);
    const favAfterInvalidS = await getFavoritesList(win3);
    const mangaFavAfterInvalidS = await getMangaFavList(win3);
    const setAfterInvalidS = await getSettings(win3);
    check('S', 'Backup inválido preserva favoritos, mangás e configurações', favAfterInvalidS.length === 2 && sameSet(idsOf(favAfterInvalidS), ['101', '103']) && mangaFavAfterInvalidS.length === 3 && setAfterInvalidS.accent === 'emerald' && setAfterInvalidS.reduceMotion === true, { favs: idsOf(favAfterInvalidS), mangas: idsOf(mangaFavAfterInvalidS), accent: setAfterInvalidS.accent, reduce: setAfterInvalidS.reduceMotion });

    // Restauração das configurações pela interface
    await clearToasts(win3);
    await click(win3, '[data-testid="accent-banana"]');
    const sRestore1 = await waitSettings(win3, (s) => s.accent === 'banana' && s.reduceMotion === true, 6000);
    need('S', 'Acento volta para banana mantendo redução de animações ligada', !!sRestore1, JSON.stringify(await getSettings(win3)));
    await clearToasts(win3);
    await click(win3, '[data-testid="setting-reduce-motion-row"] [role="switch"]');
    const sRestore2 = await waitSettings(win3, (s) => s.accent === 'banana' && s.reduceMotion === false, 6000);
    need('S', 'Reduzir animações é desligado novamente', !!sRestore2, JSON.stringify(await getSettings(win3)));
    await waitUntilNeed('S', 'dataset reduceMotion volta para false', async () => (await win3.evaluate(() => document.documentElement.dataset.reduceMotion)) === 'false', 4000, 100);
    await waitUntilNeed('S', 'Variável CSS --accent volta para banana', async () => (await rootVar(win3, '--accent')).toLowerCase() === '#ffd43b', 5000, 120);

    // =====================================================================
    // T. Atualizações: novos capítulos, badge separado, home e marcação de vistos
    // =====================================================================
    await clearToasts(win3);
    mock.addChapter('502', { id: '50203', name: 'Capítulo 3 — Exame final', number: 3, source: 4, source_url: '' });
    await click(win3, '[data-testid="nav-updates"]');
    check('T', 'Item Atualizações abre a rota dedicada', await waitHash(win3, '#/atualizacoes', 6000), hashOf(win3.url()));
    await waitCountNeed('T', 'Página de atualizações carrega', win3, '[data-testid="updates-page"]', 1, { timeout: 8000 });
    await waitUntilNeed('T', 'Botão Verificar atualizações fica habilitado', async () => (await isDisabled(win3, '[data-testid="updates-refresh"]')) === false, 8000, 120);
    await clearToasts(win3);
    await click(win3, '[data-testid="updates-refresh"]');
    await waitToastNeed('T', 'Verificar atualizações encontra 1 capítulo novo', win3, '1 capítulo novo encontrado.', 8000);
    await waitCountNeed('T', 'Resumo de atualizações mostra 1 capítulo não visto', win3, '[data-testid="updates-unseen-count"][data-unseen="1"]', 1, { timeout: 5000 });
    await waitCountNeed('T', 'Lista de atualizações mostra o mangá 502', win3, '[data-testid="update-item-502"]', 1, { timeout: 5000 });
    await waitCountNeed('T', 'Atualização lista o capítulo 50203', win3, '[data-testid="update-chapter-502-50203"]', 1, { timeout: 5000 });
    await waitUntilNeed('T', 'Badge do item Atualizações mostra 1', async () => (await text(win3, '[data-testid="nav-updates"] .updates-badge')) === '1', 5000, 120);
    check('T', 'Badge de atualizações não contamina itens nav-item', (await count(win3, 'a.nav-item .updates-badge')) === 0);
    const feedT1 = await getUpdatesFeed(win3);
    check('T', 'Feed de atualizações tem unseen 1 e item 502', !!feedT1 && feedT1.unseen === 1 && feedT1.items.length === 1 && feedT1.items[0].mangaId === '502', feedT1 && { unseen: feedT1.unseen, items: feedT1.items.map((i) => i.mangaId) });

    // Home mostra "Novos capítulos" sem marcar como visto
    await goto(win3, 'T', '#/');
    await waitCountNeed('T', 'Home exibe o cartão de novo capítulo do mangá 502', win3, '[data-testid="new-chapter-card-502"]', 1, { timeout: 12000 });
    await waitTextNeed('T', 'Cartão de novos capítulos mostra o capítulo 50203', win3, '[data-testid="new-chapter-card-502"]', /Capítulo 3 — Exame final/);
    const feedT2 = await getUpdatesFeed(win3);
    check('T', 'Abrir a home não marca atualizações como vistas', !!feedT2 && feedT2.unseen === 1 && feedT2.items.length === 1, feedT2 && { unseen: feedT2.unseen, items: feedT2.items.length });
    await click(win3, '[data-testid="new-chapter-card-502"]');
    check('T', 'Cartão de novo capítulo abre o capítulo 50203', await waitHash(win3, '#/manga/502/capitulo/50203', 8000), hashOf(win3.url()));
    await waitTextNeed('T', 'Leitor abre o capítulo 50203', win3, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 3 — Exame final', { timeout: 10000 });
    await waitMangaReaderImages(win3, 'T', 'Capítulo 50203 carrega as 3 páginas', 3);
    const feedT3 = await getUpdatesFeed(win3);
    check('T', 'Ler o capítulo novo ainda não marca a atualização como vista', !!feedT3 && feedT3.unseen === 1, feedT3 && { unseen: feedT3.unseen });
    await click(win3, '[data-testid="manga-reader-back"]');
    check('T', 'Voltar do capítulo 50203 abre os detalhes do mangá 502', await waitHash(win3, '#/manga/502', 8000), hashOf(win3.url()));
    await waitTextNeed('T', 'Detalhes do mangá 502 mostram Escola Mágica', win3, '[data-testid="manga-title"]', 'Escola Mágica', { timeout: 10000 });
    await click(win3, '[data-testid="nav-updates"]');
    await waitCountNeed('T', 'Página de atualizações reabre com 1 não visto', win3, '[data-testid="updates-unseen-count"][data-unseen="1"]', 1, { timeout: 8000 });
    await waitCountNeed('T', 'Mangá 502 continua listado nas atualizações', win3, '[data-testid="update-item-502"]', 1);
    await waitCountNeed('T', 'Capítulo 50203 continua listado nas atualizações', win3, '[data-testid="update-chapter-502-50203"]', 1);
    await waitUntilNeed('T', 'Badge de atualizações permanece em 1 na página', async () => (await text(win3, '.updates-badge')) === '1', 5000, 120);
    await click(win3, '[data-testid="update-chapter-502-50203"]');
    check('T', 'Clicar no capítulo novo abre o leitor em 50203', await waitHash(win3, '#/manga/502/capitulo/50203', 8000), hashOf(win3.url()));
    await waitTextNeed('T', 'Capítulo 50203 reabre pelo item de atualização', win3, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 3 — Exame final', { timeout: 10000 });
    await waitMangaReaderImages(win3, 'T', 'Capítulo 50203 reabre com as 3 páginas', 3);
    await waitUntilNeed('T', 'Abrir o capítulo pelo item marca as atualizações como vistas', async () => {
      const f = await getUpdatesFeed(win3);
      return f && f.unseen === 0 && f.items.length === 0 ? f : null;
    }, 8000, 150, (last) => JSON.stringify(last && { unseen: last.unseen, items: last.items && last.items.length }));
    await click(win3, '[data-testid="manga-reader-back"]');
    await waitHash(win3, '#/manga/502', 8000);
    await waitTextNeed('T', 'Detalhes do mangá 502 reabrem após marcar visto', win3, '[data-testid="manga-title"]', 'Escola Mágica', { timeout: 10000 });
    await click(win3, '[data-testid="nav-updates"]');
    await waitCountNeed('T', 'Atualizações mostram 0 não vistos após abrir o capítulo', win3, '[data-testid="updates-unseen-count"][data-unseen="0"]', 1, { timeout: 8000 });
    await waitCountNeed('T', 'Item do mangá 502 some das atualizações', win3, '[data-testid="update-item-502"]', 0);
    await waitCountNeed('T', 'Badge de atualizações some com 0 não vistos', win3, '.updates-badge', 0);
    const feedT4 = await getUpdatesFeed(win3);
    check('T', 'Feed fica zerado após abrir o capítulo novo', !!feedT4 && feedT4.unseen === 0, feedT4 && { unseen: feedT4.unseen });

    // Novo capítulo 50204: marcar apenas o mangá 502 como visto
    mock.addChapter('502', { id: '50204', name: 'Capítulo 4 — Prova final', number: 4, source: 4, source_url: '' });
    await clearToasts(win3);
    await click(win3, '[data-testid="updates-refresh"]');
    await waitToastNeed('T', 'Nova verificação encontra o capítulo 50204', win3, '1 capítulo novo encontrado.', 8000);
    await waitCountNeed('T', 'Resumo mostra 1 não visto para 50204', win3, '[data-testid="updates-unseen-count"][data-unseen="1"]', 1, { timeout: 5000 });
    await waitCountNeed('T', 'Mangá 502 aparece com o capítulo 50204', win3, '[data-testid="update-item-502"]', 1, { timeout: 5000 });
    await waitCountNeed('T', 'Capítulo 50204 é listado', win3, '[data-testid="update-chapter-502-50204"]', 1, { timeout: 5000 });
    await waitUntilNeed('T', 'Badge de atualizações mostra 1 para 50204', async () => (await text(win3, '.nav-updates-item .updates-badge')) === '1', 5000, 120);
    check('T', 'Badge de 50204 segue fora dos nav-items', (await count(win3, 'a.nav-item .updates-badge')) === 0);
    await click(win3, '[data-testid="update-mark-seen-502"]');
    await waitCountNeed('T', 'Marcar 502 como visto zera o resumo', win3, '[data-testid="updates-unseen-count"][data-unseen="0"]', 1, { timeout: 6000 });
    await waitCountNeed('T', 'Item do mangá 502 some após marcar visto', win3, '[data-testid="update-item-502"]', 0, { timeout: 6000 });
    await waitCountNeed('T', 'Badge some após marcar 502 como visto', win3, '.updates-badge', 0, { timeout: 6000 });
    await waitUntilNeed('T', 'Feed fica zerado após marcar 502 como visto', async () => {
      const f = await getUpdatesFeed(win3);
      return f && f.unseen === 0 ? f : null;
    }, 6000, 150, (last) => JSON.stringify(last && { unseen: last.unseen }));

    // Novo capítulo 50103: marcar tudo como visto
    mock.addChapter('501', { id: '50103', name: 'Capítulo 3 — O horizonte', number: 3, source: 4, source_url: '' });
    await clearToasts(win3);
    await click(win3, '[data-testid="updates-refresh"]');
    await waitToastNeed('T', 'Nova verificação encontra o capítulo 50103', win3, '1 capítulo novo encontrado.', 8000);
    await waitCountNeed('T', 'Resumo mostra 1 não visto para 50103', win3, '[data-testid="updates-unseen-count"][data-unseen="1"]', 1, { timeout: 5000 });
    await waitCountNeed('T', 'Mangá 501 aparece com o capítulo 50103', win3, '[data-testid="update-item-501"]', 1, { timeout: 5000 });
    await clearToasts(win3);
    await click(win3, '[data-testid="updates-mark-all"]');
    await waitToastNeed('T', 'Marcar tudo como visto exibe toast', win3, 'Atualizações marcadas como vistas.', 6000);
    await waitCountNeed('T', 'Resumo zera após marcar tudo como visto', win3, '[data-testid="updates-unseen-count"][data-unseen="0"]', 1, { timeout: 6000 });
    await waitCountNeed('T', 'Nenhum cartão de atualização resta após marcar tudo', win3, '.update-card', 0, { timeout: 6000 });
    await waitCountNeed('T', 'Badge some após marcar tudo como visto', win3, '.updates-badge', 0, { timeout: 6000 });
    await waitUntilNeed('T', 'Feed fica zerado após marcar tudo como visto', async () => {
      const f = await getUpdatesFeed(win3);
      return f && f.unseen === 0 && f.items.length === 0 ? f : null;
    }, 6000, 150, (last) => JSON.stringify(last && { unseen: last.unseen }));

    // =====================================================================
    // U. Descoberta: ordenações e filtros combinados do catálogo, filtros e
    //    destaque da busca por animes e mangás
    // =====================================================================
    await goto(win3, 'U', '#/catalogo');
    await waitTextNeed('U', 'Catálogo abre com o título padrão', win3, '[data-testid="catalog-title"]', 'Catálogo', { timeout: 10000 });
    await waitCountNeed('U', 'Catálogo lista 24 títulos na primeira página', win3, '[data-testid="catalog-grid"] .anime-card', 24, { timeout: 12000 });

    await click(win3, '[data-testid="sort-year"]');
    await waitUntilNeed('U', 'Ordenação por ano atualiza a URL para sort=year', async () => queryMatches(win3.url(), { sort: 'year' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    check('U', 'Botão de ordenação por ano fica pressionado', await waitAttr(win3, '[data-testid="sort-year"]', 'aria-pressed', 'true'));
    await waitTextNeed('U', 'Título do catálogo por ano é Por ano', win3, '[data-testid="catalog-title"]', 'Por ano', { timeout: 6000 });
    await waitUntilNeed('U', 'Ordenação por ano traz 2024, 2023, 2022 e 2021 primeiro', async () => {
      const ids = (await attrs(win3, '[data-testid="catalog-grid"] .anime-card', 'data-anime-id')).slice(0, 4);
      return ids.join(',') === '101,102,103,104' ? ids : null;
    }, 8000, 150, (last) => `ids=${JSON.stringify(last)}`);

    await click(win3, '[data-testid="sort-az"]');
    await waitUntilNeed('U', 'Ordenação A–Z atualiza a URL para sort=az', async () => queryMatches(win3.url(), { sort: 'az' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    check('U', 'Botão de ordenação A–Z fica pressionado', await waitAttr(win3, '[data-testid="sort-az"]', 'aria-pressed', 'true'));
    await waitTextNeed('U', 'Título do catálogo A–Z é A–Z', win3, '[data-testid="catalog-title"]', 'A–Z', { timeout: 6000 });
    await waitUntilNeed('U', 'Ordenação A–Z começa por Aventura Estelar até Extra 01', async () => {
      const ids = (await attrs(win3, '[data-testid="catalog-grid"] .anime-card', 'data-anime-id')).slice(0, 5);
      return ids.join(',') === '101,102,103,104,901' ? ids : null;
    }, 8000, 150, (last) => `ids=${JSON.stringify(last)}`);

    await click(win3, '[data-testid="sort-rating"]');
    await waitUntilNeed('U', 'Ordenação por nota atualiza a URL para sort=rating', async () => queryMatches(win3.url(), { sort: 'rating' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    check('U', 'Botão de ordenação por nota fica pressionado', await waitAttr(win3, '[data-testid="sort-rating"]', 'aria-pressed', 'true'));
    await waitTextNeed('U', 'Título do catálogo por nota é Melhor nota', win3, '[data-testid="catalog-title"]', 'Melhor nota', { timeout: 6000 });
    await waitUntilNeed('U', 'Ordenação por nota começa pelos animes 101–104 (notas 8,7/8,2/7,9/7,1) e depois os extras', async () => {
      const ids = (await attrs(win3, '[data-testid="catalog-grid"] .anime-card', 'data-anime-id')).slice(0, 5);
      return ids.join(',') === '101,102,103,104,901' ? ids : null;
    }, 8000, 150, (last) => `ids=${JSON.stringify(last)}`);

    await click(win3, '[data-testid="sort-az"]');
    await waitUntilNeed('U', 'Preparar filtro combinado: A–Z ativo antes da categoria', async () => queryMatches(win3.url(), { sort: 'az' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    await click(win3, '[data-testid="catalog-cat-acao"]');
    await waitUntilNeed('U', 'Filtro de gênero combina com a ordenação na URL', async () => queryMatches(win3.url(), { cat: 'acao', sort: 'az' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    await waitTextNeed('U', 'Título do catálogo filtrado por Ação é Ação', win3, '[data-testid="catalog-title"]', 'Ação', { timeout: 6000 });
    await waitTextNeed('U', 'Catálogo filtrado informa 28 títulos', win3, '[data-testid="catalog-subtitle"]', /^28 títulos no catálogo/);
    await waitCountNeed('U', 'Catálogo filtrado mantém 24 cards por página', win3, '[data-testid="catalog-grid"] .anime-card', 24, { timeout: 8000 });
    check('U', 'Filtro de categoria Ação fica pressionado', await waitAttr(win3, '[data-testid="catalog-cat-acao"]', 'aria-pressed', 'true'));
    check('U', 'Ordenação A–Z continua pressionada com o filtro', await waitAttr(win3, '[data-testid="sort-az"]', 'aria-pressed', 'true'));
    await waitCountNeed('U', 'Botão Limpar filtros aparece com filtros ativos', win3, '[data-testid="catalog-clear-filters"]', 1, { timeout: 5000 });
    await waitTextNeed('U', 'Botão de limpar filtros do catálogo tem rótulo', win3, '[data-testid="catalog-clear-filters"]', /Limpar filtros/);

    await clearToasts(win3);
    await click(win3, '[data-testid="catalog-clear-filters"]');
    check('U', 'Limpar filtros do catálogo volta para #/catalogo', await waitHash(win3, '#/catalogo', 6000), hashOf(win3.url()));
    await waitTextNeed('U', 'Catálogo sem filtros volta ao título Catálogo', win3, '[data-testid="catalog-title"]', 'Catálogo', { timeout: 6000 });
    await waitCountNeed('U', 'Catálogo sem filtros volta a listar 24 cards', win3, '[data-testid="catalog-grid"] .anime-card', 24, { timeout: 10000 });
    await waitCountNeed('U', 'Botão Limpar filtros some sem filtros ativos', win3, '[data-testid="catalog-clear-filters"]', 0, { timeout: 4000 });

    await goto(win3, 'U', '#/buscar');
    await waitCountNeed('U', 'Página de busca abre', win3, '[data-testid="search-page"]', 1, { timeout: 10000 });
    await fill(win3, '[data-testid="search-input"]', 'estelar');
    await click(win3, '[data-testid="search-submit"]');
    check('U', 'Buscar por estelar atualiza a URL', await waitHash(win3, '#/buscar?q=estelar', 6000), hashOf(win3.url()));
    await waitCountNeed('U', 'Busca por estelar retorna o anime 101', win3, '[data-testid="search-grid"] .anime-card[data-anime-id="101"]', 1, { timeout: 10000 });
    await waitTextNeed('U', 'Resultado destaca o termo Estelar', win3, '[data-testid="search-grid"] .anime-card[data-anime-id="101"] mark.search-hit', /Estelar/);
    await waitCountNeed('U', 'Filtros de busca aparecem com resultados', win3, '[data-testid="search-filters"]', 1, { timeout: 5000 });
    await waitCountNeed('U', 'Opção de gênero Ação carrega no filtro de busca', win3, '[data-testid="search-genre-filter"] option[value="Ação"]', 1, { timeout: 8000 });

    await selectOpt(win3, '[data-testid="search-genre-filter"]', 'Ação');
    await waitUntilNeed('U', 'Filtro de gênero Ação combina com a busca na URL', async () => queryMatches(win3.url(), { q: 'estelar', tag: 'Ação' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    await waitCountNeed('U', 'Busca estelar no gênero Ação mantém o anime 101', win3, '[data-testid="search-grid"] .anime-card[data-anime-id="101"]', 1, { timeout: 10000 });

    await selectOpt(win3, '[data-testid="search-sort"]', 'rating');
    await waitUntilNeed('U', 'Ordenação por nota combina com busca e gênero na URL', async () => queryMatches(win3.url(), { q: 'estelar', tag: 'Ação', sort: 'rating' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    check('U', 'Select de ordenação da busca reflete rating', (await elValue(win3, '[data-testid="search-sort"]')) === 'rating', await elValue(win3, '[data-testid="search-sort"]'));
    await waitCountNeed('U', 'Busca com ordenação por nota mantém o anime 101', win3, '[data-testid="search-grid"] .anime-card[data-anime-id="101"]', 1, { timeout: 10000 });

    await selectOpt(win3, '[data-testid="search-sort"]', 'az');
    await waitUntilNeed('U', 'Ordenação A–Z combina com busca e gênero na URL', async () => queryMatches(win3.url(), { q: 'estelar', tag: 'Ação', sort: 'az' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    check('U', 'Select de ordenação da busca reflete az', (await elValue(win3, '[data-testid="search-sort"]')) === 'az', await elValue(win3, '[data-testid="search-sort"]'));

    await selectOpt(win3, '[data-testid="search-genre-filter"]', 'Comédia');
    await waitUntilNeed('U', 'Trocar gênero para Comédia mantém busca e ordenação na URL', async () => queryMatches(win3.url(), { q: 'estelar', tag: 'Comédia', sort: 'az' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    await waitCountNeed('U', 'Busca estelar em Comédia não retorna cards', win3, '[data-testid="search-grid"]', 0, { timeout: 10000 });
    await waitTextNeed('U', 'Estado vazio da busca informa nenhum resultado', win3, '.empty-state h3', 'Nenhum resultado encontrado', { timeout: 10000 });

    await click(win3, '[data-testid="search-clear-filters"]');
    check('U', 'Limpar filtros da busca mantém apenas a consulta estelar', await waitHash(win3, '#/buscar?q=estelar', 6000), hashOf(win3.url()));
    await waitCountNeed('U', 'Limpar filtros da busca traz o anime 101 de volta', win3, '[data-testid="search-grid"] .anime-card[data-anime-id="101"]', 1, { timeout: 10000 });
    await waitCountNeed('U', 'Botão Limpar filtros da busca some após limpar', win3, '[data-testid="search-clear-filters"]', 0, { timeout: 4000 });
    check('U', 'Limpar filtros restaura gênero e ordenação padrão', (await elValue(win3, '[data-testid="search-genre-filter"]')) === '' && (await elValue(win3, '[data-testid="search-sort"]')) === 'catalog', { genero: await elValue(win3, '[data-testid="search-genre-filter"]'), ordem: await elValue(win3, '[data-testid="search-sort"]') });

    await win3.evaluate(() => { location.hash = '#/buscar?tipo=manga&q=vento'; });
    await waitUntilNeed('U', 'Aba de mangás da busca atualiza a URL', async () => queryMatches(win3.url(), { tipo: 'manga', q: 'vento' }) ? hashOf(win3.url()) : null, 5000, 100, () => `hash=${hashOf(win3.url())}`);
    await waitCountNeed('U', 'Busca de mangás por vento retorna o mangá 501', win3, '[data-testid="search-grid"] a.manga-card[data-manga-id="501"]', 1, { timeout: 10000 });
    await waitTextNeed('U', 'Resultado de mangá destaca o termo Vento', win3, '[data-testid="search-grid"] a.manga-card[data-manga-id="501"] mark.search-hit', /Vento/);
    check('U', 'Aba de mangás fica selecionada na busca', await waitAttr(win3, '[data-testid="search-tab-manga"]', 'aria-selected', 'true'));

    // =====================================================================
    // V. Leitor de mangá: link direto com título correto da janela, prefetch
    //    e cache local de páginas servido por banana-media:// sem rede
    // =====================================================================
    await win3.evaluate(() => { location.hash = '#/manga/502/capitulo/50201'; });
    await waitTextNeed('V', 'Link direto abre o capítulo 50201 no leitor', win3, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 1 — Primeira aula', { timeout: 12000 });
    await waitMangaReaderImages(win3, 'V', 'Capítulo 50201 pelo link direto carrega as 3 páginas', 3);
    await waitUntilNeed('V', 'Título da janela traz capítulo, mangá e Banana Ani sem fallback', async () => {
      const t = await win3.title();
      return t.includes('Capítulo 1 — Primeira aula') && t.includes('Escola Mágica') && t.includes('Banana Ani') && !t.includes('Mangá') ? t : null;
    }, 8000, 150, (last) => `title=${last}`);
    const chapV = await win3.evaluate(() => window.bananaAni.getMangaChapter('502', '50201'));
    check('V', 'Capítulo 50201 retorna exatamente 3 páginas', !!chapV && Array.isArray(chapV.pages) && chapV.pages.length === 3, chapV && chapV.pages);
    const prefetchedV = await win3.evaluate((pages) => window.bananaAni.prefetchMangaPages(pages), chapV.pages);
    check('V', 'Pré-carregamento confirma as 3 páginas disponíveis em cache', prefetchedV === 3, prefetchedV);
    await waitUntilNeed('V', 'Cache local grava ao menos 3 páginas de mangá em disco', async () => {
      try {
        const entries = fs.readdirSync(path.join(USER_DATA, 'manga-pages'));
        return entries.length >= 3 ? entries : null;
      } catch {
        return null;
      }
    }, 6000, 150, (last) => `entradas=${Array.isArray(last) ? last.length : 0}`);

    await win3.evaluate(() => { location.hash = '#/manga/502'; });
    await waitTextNeed('V', 'Detalhes do mangá 502 reabrem antes do teste de cache', win3, '[data-testid="manga-title"]', 'Escola Mágica', { timeout: 10000 });
    mock.failOnce('/data/', 50);
    await win3.evaluate(() => { location.hash = '#/manga/502/capitulo/50201'; });
    await waitTextNeed('V', 'Capítulo 50201 reabre pelo link direto', win3, '[data-testid="manga-reader-chapter-title"]', 'Capítulo 1 — Primeira aula', { timeout: 12000 });
    await waitMangaReaderImages(win3, 'V', 'Capítulo 50201 reabre com as 3 páginas usando cache local', 3);
    check('V', 'Nenhuma requisição de página à rede foi necessária com cache local', mock.state.failOnce.get('/data/') === 50, { restantes: mock.state.failOnce.get('/data/') ?? 0 });
    mock.state.failOnce.delete('/data/');
    const srcsV = await attrs(win3, '[data-testid="manga-reader-image"]', 'src');
    check('V', 'Imagens do leitor usam o protocolo local banana-media://page/', srcsV.length >= 3 && srcsV.every((s) => typeof s === 'string' && s.startsWith('banana-media://page/?u=')), srcsV);

    // =====================================================================
    // W. Verificação de novas versões: checagem automática com aviso global,
    //    seção do aplicativo, disponível com download, atualizado, dispensa,
    //    erro de rede sem toast e servidor não configurado
    // =====================================================================
    const UPDATE_DOWNLOAD_URL = 'https://example.test/bananaani/download';
    const updateDownloadCount = async () => (await getE2E(app3)).openedExternal.filter((u) => u === UPDATE_DOWNLOAD_URL).length;

    await click(win3, '[data-testid="manga-reader-back"]');
    check('W', 'Voltar do leitor 50201 abre os detalhes do mangá 502', await waitHash(win3, '#/manga/502', 8000), hashOf(win3.url()));
    await waitTextNeed('W', 'Detalhes do mangá 502 carregam antes das configurações', win3, '[data-testid="manga-title"]', 'Escola Mágica', { timeout: 10000 });
    await goto(win3, 'W', '#/configuracoes');
    await waitCountNeed('W', 'Configurações abrem para verificar atualizações', win3, '[data-testid="settings-page"]', 1, { timeout: 8000 });
    await waitUntilNeed('W', 'Botão de verificar atualizações fica habilitado', async () => (await isDisabled(win3, '[data-testid="check-updates-btn"]')) === false, 6000, 120);

    // Checagem automática: recarrega a janela com o manifesto em 1.4.5 e espera o aviso sem clicar em nada.
    mock.state.updateManifest.version = '1.5.0';
    await win3.reload({ waitUntil: 'domcontentloaded' });
    await waitCountNeed('W', 'Configurações reabrem após recarregar para a checagem automática', win3, '[data-testid="settings-page"]', 1, { timeout: 10000 });
    await waitCountNeed('W', 'Checagem automática ao abrir exibe o banner de atualização disponível', win3, '[data-testid="app-update-banner"]', 1, { timeout: 15000 });
    const autoBannerText = await text(win3, '[data-testid="app-update-banner"]');
    check('W', 'Banner global informa versão 1.5.0 e versão atual 1.4.5', !!autoBannerText && autoBannerText.includes('Atualização disponível') && autoBannerText.includes('1.5.0') && autoBannerText.includes('1.4.5'), autoBannerText);
    check('W', 'Checagem automática não dispara toast', (await count(win3, '.toast-msg')) === 0, await text(win3, '.toast-msg'));
    check('W', 'Status da checagem automática é refletido em Configurações', await waitAttr(win3, '[data-testid="update-status"]', 'data-status', 'available', { timeout: 8000 }));
    await waitCountNeed('W', 'Banner oferece abrir o download', win3, '[data-testid="update-banner-download"]', 1, { timeout: 4000 });
    await waitCountNeed('W', 'Banner oferece ver detalhes', win3, '[data-testid="update-banner-details"]', 1, { timeout: 4000 });
    await click(win3, '[data-testid="update-banner-download"]');
    await waitUntilNeed('W', 'Baixar atualização do banner abre a página de download no navegador externo', async () => (await updateDownloadCount()) >= 1, 5000, 120);
    const openedAfterBanner = await updateDownloadCount();

    await click(win3, '[data-testid="update-banner-details"]');
    check('W', 'Ver detalhes do banner abre a página de atualizações', await waitHash(win3, '#/atualizacoes', 8000), hashOf(win3.url()));
    await waitCountNeed('W', 'Página de atualizações exibe a seção do aplicativo com versão disponível', win3, '[data-testid="app-update-section"][data-status="available"]', 1, { timeout: 8000 });
    const appSecText = await text(win3, '[data-testid="app-update-section"]');
    check('W', 'Seção do aplicativo mostra 1.5.0, versão atual 1.4.5 e notas do manifesto', !!appSecText && appSecText.includes('1.5.0') && appSecText.includes('1.4.5') && appSecText.includes('Correções e melhorias de teste.'), appSecText.slice(0, 500));
    check('W', 'Seção do aplicativo identifica a versão instalada do Banana Ani', (await text(win3, '[data-testid="app-update-current-version"]')) === 'Banana Ani 1.4.5', await text(win3, '[data-testid="app-update-current-version"]'));
    await waitCountNeed('W', 'Seção do aplicativo oferece abrir a página de download', win3, '[data-testid="app-update-download-btn"]', 1, { timeout: 5000 });
    await clearToasts(win3);
    await click(win3, '[data-testid="app-update-download-btn"]');
    await waitUntilNeed('W', 'Botão da seção do aplicativo abre a página de download no navegador externo', async () => (await updateDownloadCount()) >= openedAfterBanner + 1, 5000, 120);
    const openedAfterSection = await updateDownloadCount();

    await goto(win3, 'W', '#/configuracoes');
    await waitCountNeed('W', 'Configurações reabrem após a seção do aplicativo', win3, '[data-testid="settings-page"]', 1, { timeout: 8000 });
    await waitCountNeed('W', 'Banner global permanece visível nas demais telas', win3, '[data-testid="app-update-banner"]', 1, { timeout: 5000 });
    await click(win3, '[data-testid="update-banner-dismiss"]');
    await waitCountNeed('W', 'Agora não dispensa o banner de atualização', win3, '[data-testid="app-update-banner"]', 0, { timeout: 4000 });

    await waitUntilNeed('W', 'Botão de verificar atualizações fica habilitado para a checagem manual', async () => (await isDisabled(win3, '[data-testid="check-updates-btn"]')) === false, 6000, 120);
    await clearToasts(win3);
    await click(win3, '[data-testid="check-updates-btn"]');
    await waitToastNeed('W', 'Checagem com versão nova exibe toast', win3, 'Nova versão 1.5.0 disponível (atual: 1.4.5).', 8000);
    check('W', 'Status da checagem com versão nova é available', await waitAttr(win3, '[data-testid="update-status"]', 'data-status', 'available', { timeout: 8000 }));
    const updAvailText = await text(win3, '[data-testid="update-status"]');
    check('W', 'Texto de versão disponível cita 1.5.0 e 1.4.5', !!updAvailText && updAvailText.includes('1.5.0') && updAvailText.includes('1.4.5'), updAvailText);
    const updNotesText = await text(win3, '[data-testid="update-notes"]');
    check('W', 'Notas da versão aparecem em bloco próprio nas Configurações', !!updNotesText && updNotesText.includes('Correções e melhorias de teste.'), updNotesText);
    const updMetaText = await text(win3, '[data-testid="update-release-meta"]');
    check('W', 'Metadados da versão (tamanho/SHA-256) aparecem quando o manifesto os informa', !!updMetaText && updMetaText.includes('Tamanho:') && updMetaText.includes('SHA-256:'), updMetaText);
    await waitCountNeed('W', 'Botão para abrir página de download aparece com versão nova', win3, '[data-testid="update-download-btn"]', 1, { timeout: 5000 });
    await click(win3, '[data-testid="update-download-btn"]');
    await waitUntilNeed('W', 'Botão de download abre a URL do manifesto no navegador externo', async () => (await updateDownloadCount()) >= openedAfterSection + 1, 5000, 120);

    mock.state.updateManifest.version = '1.4.5';
    await clearToasts(win3);
    await click(win3, '[data-testid="check-updates-btn"]');
    check('W', 'Checagem sem versão nova fica com status up-to-date', await waitAttr(win3, '[data-testid="update-status"]', 'data-status', 'up-to-date', { timeout: 8000 }));
    await waitTextNeed('W', 'Status up-to-date informa que está na versão mais recente', win3, '[data-testid="update-status"]', /versão mais recente/);
    await waitCountNeed('W', 'Botão de download some quando está atualizado', win3, '[data-testid="update-download-btn"]', 0, { timeout: 4000 });
    await waitCountNeed('W', 'Banner de atualização some quando fica atualizado', win3, '[data-testid="app-update-banner"]', 0, { timeout: 4000 });
    await sleep(250);
    check('W', 'Checagem up-to-date não exibe toast', (await count(win3, '.toast-msg')) === 0, await text(win3, '.toast-msg'));

    await click(win3, '[data-testid="nav-updates"]');
    check('W', 'Item Atualizações abre a página de atualizações', await waitHash(win3, '#/atualizacoes', 8000), hashOf(win3.url()));
    await waitCountNeed('W', 'Seção do aplicativo reflete o estado atualizado na página de atualizações', win3, '[data-testid="app-update-section"][data-status="up-to-date"]', 1, { timeout: 8000 });
    await waitTextNeed('W', 'Seção do aplicativo informa versão mais recente', win3, '[data-testid="app-update-status"]', /versão mais recente/);
    await waitCountNeed('W', 'Seção do aplicativo sem versão nova não mostra botão de download', win3, '[data-testid="app-update-download-btn"]', 0, { timeout: 4000 });
    await goto(win3, 'W', '#/configuracoes');
    await waitCountNeed('W', 'Configurações reabrem para os cenários de erro', win3, '[data-testid="settings-page"]', 1, { timeout: 8000 });

    mock.failOnce('/update/manifest.json', 1);
    await clearToasts(win3);
    await click(win3, '[data-testid="check-updates-btn"]');
    check('W', 'Falha de rede na checagem fica com status error', await waitAttr(win3, '[data-testid="update-status"]', 'data-status', 'error', { timeout: 8000 }));
    const updErrText = await text(win3, '[data-testid="update-status"]');
    check('W', 'Status de erro explica a falha e cita HTTP 500', !!updErrText && updErrText.includes('Não foi possível verificar atualizações') && updErrText.includes('500'), updErrText);
    await sleep(250);
    check('W', 'Falha na checagem não exibe toast', (await count(win3, '.toast-msg')) === 0, await text(win3, '.toast-msg'));

    await app3.evaluate(() => { process.env.BANANAANI_UPDATE_URL = ''; });
    await clearToasts(win3);
    await click(win3, '[data-testid="check-updates-btn"]');
    check('W', 'Sem servidor configurado o status é not-configured', await waitAttr(win3, '[data-testid="update-status"]', 'data-status', 'not-configured', { timeout: 8000 }));
    await waitTextNeed('W', 'Status sem servidor orienta sobre a configuração', win3, '[data-testid="update-status"]', /Nenhum servidor de atualizações está configurado/);
    await waitCountNeed('W', 'Sem servidor configurado não há botão de download', win3, '[data-testid="update-download-btn"]', 0, { timeout: 4000 });
    await waitTextNeed('W', 'Origem sem servidor é exibida nas Configurações', win3, '[data-testid="update-server-current"]', /Nenhum servidor configurado/);

    // Configuração do servidor de atualizações pela própria interface (sem env).
    mock.state.updateManifest.version = '1.5.0';
    check('W', 'Campo do servidor de atualizações aceita digitação', await fill(win3, '[data-testid="update-server-url"]', 'http://example.test/latest.json'));
    await click(win3, '[data-testid="save-update-server-btn"]');
    await waitTextNeed('W', 'URL HTTP fora de loopback é rejeitada com orientação de HTTPS', win3, '[data-testid="update-server-error"]', /Use HTTPS/);
    const invalidSaved = await win3.evaluate(() => window.bananaAni.getSettings()).then((s) => s && s.updateServerUrl).catch(() => null);
    check('W', 'URL inválida não é salva nas Configurações', invalidSaved === '', String(invalidSaved));

    check('W', 'Campo do servidor aceita a URL local do manifesto', await fill(win3, '[data-testid="update-server-url"]', mock.url + '/update/manifest.json'));
    await click(win3, '[data-testid="save-update-server-btn"]');
    const savedServer = await until(async () => {
      const s = await win3.evaluate(() => window.bananaAni.getSettings()).catch(() => null);
      return s && s.updateServerUrl === mock.url + '/update/manifest.json' ? s : null;
    }, 6000, 120);
    check('W', 'Servidor configurado é salvo nas Configurações', !!savedServer, savedServer && savedServer.updateServerUrl);
    check('W', 'Salvar servidor dispara nova checagem e encontra a versão 1.5.0', await waitAttr(win3, '[data-testid="update-status"]', 'data-status', 'available', { timeout: 8000 }));
    await waitTextNeed('W', 'Origem do servidor ativo aparece como Configurações do aplicativo', win3, '[data-testid="update-server-current"]', /Configurações do aplicativo/);
    const currentServerText = await text(win3, '[data-testid="update-server-current"]');
    check('W', 'Endereço do servidor salvo é exibido na seção', currentServerText.includes(mock.url + '/update/manifest.json'), currentServerText);

    await click(win3, '[data-testid="clear-update-server-btn"]');
    const clearedServer = await until(async () => {
      const s = await win3.evaluate(() => window.bananaAni.getSettings()).catch(() => null);
      return s && s.updateServerUrl === '' ? s : null;
    }, 6000, 120);
    check('W', 'Limpar servidor remove a URL salva', !!clearedServer, clearedServer && clearedServer.updateServerUrl);
    check('W', 'Sem servidor salvo e sem ambiente o status volta a not-configured', await waitAttr(win3, '[data-testid="update-status"]', 'data-status', 'not-configured', { timeout: 8000 }));
    await waitTextNeed('W', 'Campo volta a indicar estado não configurado', win3, '[data-testid="update-server-current"]', /Nenhum servidor configurado/);
    check('W', 'Campo do servidor fica vazio após limpar', (await win3.evaluate(() => document.querySelector('[data-testid="update-server-url"]')?.value ?? null)) === '');
    mock.state.updateManifest.version = '1.4.5';
    await app3.evaluate((_e, v) => { process.env.BANANAANI_UPDATE_URL = v; }, mock.url + '/update/manifest.json');

  } catch (err) {
    if (!err.recorded) check('FATAL', 'Execução sem exceções', false, String((err && err.stack) || err).slice(0, 1200));
    try {
      await shot(win1 || win2 || win3, 'fail');
    } catch {
      /* ignore */
    }
  } finally {
    await closeAppSafe(app1);
    await closeAppSafe(app2);
    await closeAppSafe(app3);
  }
}

function normPath(p) {
  const r = path.resolve(String(p || ''));
  return process.platform === 'win32' ? r.toLowerCase() : r;
}
function need(section, name, cond, info = '') {
  if (!check(section, name, cond, info)) {
    const err = new Error(`${section} :: ${name}`);
    err.recorded = true;
    throw err;
  }
  return true;
}
async function waitUntilNeed(section, name, fn, timeout = 10000, interval = 120, describe = null) {
  let last = null;
  const hit = await until(async () => {
    last = await fn();
    return last || null;
  }, { timeout, interval });
  if (!hit) {
    let info = '';
    if (typeof describe === 'function') {
      try {
        info = await describe(last);
      } catch {
        info = '';
      }
    } else {
      info = describe || '';
    }
    if (info && typeof info !== 'string') info = JSON.stringify(info);
    fail(section, name, info || `timeout ${timeout}ms`);
  }
  check(section, name, true, typeof describe === 'string' ? describe : '');
  return hit;
}
async function waitTextNeed(section, name, win, sel, expected, opts = {}) {
  const got = await waitText(win, sel, expected, opts);
  if (!got) {
    const last = await text(win, sel, opts.i || 0);
    fail(section, name, `esperado ${String(expected)} em ${sel}; atual="${last}"`);
  }
  check(section, name, true, String(got).slice(0, 200));
  return got;
}
async function waitCountNeed(section, name, win, sel, expected, opts = {}) {
  const ok = await waitCount(win, sel, expected, opts);
  if (!ok) {
    const last = await count(win, sel);
    fail(section, name, `esperado ${String(expected)} para ${sel}; atual=${last}`);
  }
  check(section, name, true);
  return true;
}
async function waitHistoryNeed(win, section, name, episodeId, pred, timeout = 7000) {
  const h = await waitHistory(win, episodeId, pred, timeout);
  if (!h) {
    const list = await getHistoryList(win);
    const last = list.find((x) => String(x.episodeId) === String(episodeId));
    fail(section, name, `episódio ${episodeId} não satisfez a condição; atual=${JSON.stringify(last)}`);
  }
  check(section, name, true, `ep=${episodeId} pos=${Number(h.position).toFixed(2)} pct=${Number(h.percentage).toFixed(3)} completed=${h.completed}`);
  return h;
}
async function goto(win, section, href) {
  const ok = await navSidebar(win, href);
  if (!ok) {
    const cur = await attr(win, 'a.nav-item.is-active', 'href');
    fail(section, `navegar para ${href}`, `item ativo atual=${cur}; hash=${hashOf(win.url())}`);
  }
  return true;
}
async function styleOf(win, sel, prop) {
  try {
    return await win.evaluate(({ sel, prop }) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      return getComputedStyle(el)[prop];
    }, { sel, prop });
  } catch {
    return null;
  }
}
async function rootVar(win, varName) {
  try {
    return await win.evaluate((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim(), varName);
  } catch {
    return '';
  }
}
async function seekAndWait(win, section, name, target, tol = 0.35) {
  const ok = await setRange(win, '[data-testid="seek-bar"]', target);
  const hit = ok && (await waitVideo(win, (s) => Math.abs(s.t - Number(target)) <= tol, 5000, 80));
  if (!hit) {
    const st = await videoState(win);
    fail(section, name, `seek para ${target} falhou; st=${JSON.stringify(st)}`);
  }
  check(section, name, true, `alvo=${Number(target).toFixed(2)} t=${hit.t.toFixed(2)}`);
  return hit;
}
async function playBySpace(win, section, name) {
  await blur(win);
  await press(win, 'Space');
  const st = await waitVideo(win, (s) => !s.paused, 2500, 80);
  if (!st) fail(section, name, 'vídeo não retomou com Espaço');
  return true;
}
async function waitToastNeed(section, name, win, expected, timeout = 3600) {
  const t = await waitToast(win, expected, timeout);
  if (!t) fail(section, name, `toast esperado não apareceu: ${String(expected)}`);
  check(section, name, true, t);
  return t;
}
function idsOf(list) {
  return (list || []).map((x) => String(x.animeId ?? x.id ?? x.mangaId ?? x.anime_id ?? x.manga_id ?? ''));
}
function sortedIds(list) {
  return idsOf(list).sort();
}
function sameSet(a, b) {
  return a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');
}
async function clearToasts(win) {
  await win
    .evaluate(() => {
      document.querySelectorAll('.toast-close').forEach((b) => b.click());
    })
    .catch(() => undefined);
  await until(async () => (await count(win, '.toast-msg')) === 0, { timeout: 2500, interval: 80 });
  return true;
}
function hashQuery(url) {
  const h = hashOf(url);
  const idx = h.indexOf('?');
  return Object.fromEntries(new URLSearchParams(idx >= 0 ? h.slice(idx + 1) : ''));
}
function hashPath(url) {
  const h = hashOf(url);
  const idx = h.indexOf('?');
  return idx >= 0 ? h.slice(0, idx) : h;
}
function queryMatches(url, expected) {
  const q = hashQuery(url);
  const keys = Object.keys(expected);
  if (!sameSet(Object.keys(q), keys)) return false;
  return keys.every((k) => String(q[k]) === String(expected[k]));
}
async function getMangaFavList(win) {
  return (await win.evaluate(() => window.bananaAni.getMangaFavorites()).catch(() => null)) || [];
}
async function getMangaHistoryList(win) {
  return (await win.evaluate(() => window.bananaAni.getMangaHistory()).catch(() => null)) || [];
}
async function getMangaProgressList(win) {
  return (await win.evaluate(() => window.bananaAni.getMangaProgressList()).catch(() => null)) || [];
}
async function getMangaProgressOf(win, mangaId) {
  const list = await getMangaProgressList(win);
  return list.find((p) => String(p.mangaId) === String(mangaId)) || null;
}
async function getMangaReadList(win, mangaId) {
  return (await win.evaluate((id) => window.bananaAni.getMangaReadChapters(id), String(mangaId)).catch(() => null)) || [];
}
async function getUpdatesFeed(win) {
  return win.evaluate(() => window.bananaAni.getUpdates()).catch(() => null);
}
async function getAnimeIntros(win) {
  return (await win.evaluate(() => window.bananaAni.getAnimeIntros()).catch(() => null)) || {};
}
function mangaHistoryKeys(list) {
  return (list || []).map((h) => `${h.mangaId}-${h.chapterId}`).sort();
}

main()
  .then(async (result) => {
    const ms = Date.now() - startedAt;
    if (mock) {
      await mock.close().catch(() => undefined);
      mock = null;
    }
    const ignored = [];
    const unexpectedLogs = [];
    for (const l of logs) {
      if (NOISE_RE.test(l.text)) {
        ignored.push(l);
        continue;
      }
      const allowed = ALLOWED_LOGS.some((re) => re.test(l.text));
      if (allowed) ignored.push(l);
      else unexpectedLogs.push(l);
    }
    const pageErrors = logs.filter((l) => l.kind === 'pageerror' || l.kind === 'page-crash').map((l) => l.text);
    const failures = checks.filter((c) => !c.pass);
    const ok = failures.length === 0 && unexpectedLogs.length === 0 && pageErrors.length === 0 && !tokenLeak && checks.length > 0;
    const summary = {
      ok,
      total: checks.length,
      passed: checks.length - failures.length,
      failed: failures.length,
      ms,
      failures,
      checks,
    };
    const logSummary = {
      total: logs.length,
      allowed: ignored.length,
      unexpected: unexpectedLogs.length,
      pageErrors: pageErrors.length,
      tokenLeak,
      ignored: ignored.map((l) => ({ kind: l.kind, text: l.text.slice(0, 300) })),
      unexpectedLogs,
      pageErrorLogs: pageErrors,
    };
    try {
      fs.writeFileSync(path.join(OUT, 'e2e_result.json'), JSON.stringify(summary, null, 2), 'utf8');
      fs.writeFileSync(path.join(OUT, 'e2e_logs.json'), JSON.stringify(logSummary, null, 2), 'utf8');
    } catch (e) {
      console.error('Falha ao gravar resultados:', e);
    }
    console.log(`\nRESULTADO: ${ok ? 'PASS' : 'FAIL'} — ${summary.passed}/${summary.total} verificações em ${(ms / 1000).toFixed(1)}s`);
    if (failures.length) {
      console.log('FALHAS:');
      for (const f of failures) console.log(`  - ${f.section} :: ${f.name} :: ${f.info}`);
    }
    if (unexpectedLogs.length) {
      console.log(`LOGS INESPERADOS (${unexpectedLogs.length}):`);
      for (const l of unexpectedLogs.slice(0, 30)) console.log(`  - [${l.kind}] ${l.text.slice(0, 400)}`);
    }
    if (pageErrors.length) {
      console.log(`ERROS DE PÁGINA (${pageErrors.length}):`);
      for (const e of pageErrors.slice(0, 20)) console.log(`  - ${String(e).slice(0, 500)}`);
    }
    if (tokenLeak) console.log('ALERTA: token vazou em algum log!');
    console.log(`Arquivos: ${path.join(OUT, 'e2e_result.json')} e ${path.join(OUT, 'e2e_logs.json')}`);
    process.exit(ok ? 0 : 1);
  })
  .catch((err) => {
    console.error('Falha inesperada no teste:', err);
    process.exit(1);
  });

export {};
