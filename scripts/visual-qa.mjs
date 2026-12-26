#!/usr/bin/env node
// QA visual, responsividade/DPI e acessibilidade do Banana Ani.
//
// Abre o aplicativo (build de desenvolvimento em out/) com a API oficial simulada
// (tests/mockApi.mjs) e dados de usuário isolados em %TEMP%/opencode/visual-qa,
// percorre as telas principais em 1440×900, 1366×768 (zoom 1, 125% e 150%) e
// 1024×768, salva capturas e verifica em cada tela:
//   - ausência de estouro horizontal (documento, conteúdo e elementos soltos);
//   - controles interativos com nome acessível e imagens com alt;
//   - contraste mínimo WCAG AA (4,5:1 texto normal; 3:1 texto grande);
//   - imagens visíveis carregadas sem erros;
//   - foco visível ao navegar por Tab (tela inicial e login).
//
// Uso:
//   npm run test:visual
//   npm run test:visual -- --profiles=desktop-1440x900,minimum-1024x768 --screens=home,player
//   VISUAL_QA_PUBLISH=0 npm run test:visual   (não publica em docs/evidencias/visual-qa)
//
// Saídas: %TEMP%/opencode/visual-qa/{shots,visual-qa.json}; quando tudo passa,
// as capturas selecionadas e o relatório são copiados para docs/evidencias/visual-qa.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { _electron: electron } = require('playwright-core');
const ELECTRON_PATH = require('electron');
const { startMockApi } = await import(pathToFileURL(path.join(ROOT, 'tests', 'mockApi.mjs')).href);

const OUT = path.join(os.tmpdir(), 'opencode', 'visual-qa');
const SHOTS = path.join(OUT, 'shots');
const USER_DATA = path.join(OUT, 'userdata');
const LOGIN_USER_DATA = path.join(OUT, 'userdata-login');
const PUBLISH = process.env.VISUAL_QA_PUBLISH === '0' ? '' : path.join(ROOT, 'docs', 'evidencias', 'visual-qa');
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const argOf = (name) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3).split(',').map((s) => s.trim()).filter(Boolean) : [];
};
const ONLY_PROFILES = argOf('profiles');
const ONLY_SCREENS = argOf('screens');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, timeout = 12000, interval = 140) {
  const t0 = Date.now();
  let last = null;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      last = err;
    }
    if (Date.now() - t0 >= timeout) return null;
    await sleep(interval);
  }
}

// ---------------------------------------------------------------------------
// Perfis de tela / DPI
// ---------------------------------------------------------------------------
const PROFILES = [
  { id: 'desktop-1440x900', width: 1440, height: 900, zoom: 1 },
  { id: 'laptop-1366x768', width: 1366, height: 768, zoom: 1 },
  { id: 'laptop-1366x768-dpi125', width: 1366, height: 768, zoom: 1.25 },
  { id: 'laptop-1366x768-dpi150', width: 1366, height: 768, zoom: 1.5 },
  { id: 'minimum-1024x768', width: 1024, height: 768, zoom: 1 },
].filter((p) => !ONLY_PROFILES.length || ONLY_PROFILES.includes(p.id));

const LOGIN_PROFILES = ['desktop-1440x900', 'laptop-1366x768-dpi150', 'minimum-1024x768'];

const PUBLISH_PLAN = {
  'desktop-1440x900': ['home', 'catalog', 'search', 'mangas', 'manga-detail', 'manga-reader', 'anime', 'updates', 'settings', 'settings-updates', 'player'],
  'laptop-1366x768': ['home', 'player'],
  'laptop-1366x768-dpi125': ['home', 'player', 'manga-reader'],
  'laptop-1366x768-dpi150': ['home', 'catalog', 'anime', 'player', 'settings', 'manga-reader'],
  'minimum-1024x768': ['home', 'catalog', 'manga-detail', 'player', 'manga-reader', 'settings'],
};

// ---------------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------------
const checks = [];
function addCheck(section, name, pass, info = '') {
  let textInfo = '';
  if (typeof info === 'string') textInfo = info;
  else if (info !== undefined && info !== null) textInfo = JSON.stringify(info);
  checks.push({ section, name, pass: !!pass, info: textInfo.slice(0, 4000) });
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${section} :: ${name}${textInfo ? ` :: ${textInfo.slice(0, 260)}` : ''}`);
  return !!pass;
}

// ---------------------------------------------------------------------------
// Auditoria executada dentro da página (precisa ser autocontida)
// ---------------------------------------------------------------------------
function pageAudit() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const doc = document.documentElement;
  const appContent = document.querySelector('#app-content');
  const pageRoot = document.querySelector('.manga-reader-page, .player-page, .login-page');
  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const snippet = (s, n) => {
    const t = clean(s);
    return t.length > n ? `${t.slice(0, n)}…` : t;
  };
  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const labelOf = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
    if (cls) s += `.${cls}`;
    const tid = el.getAttribute('data-testid');
    if (tid) s += `[${tid}]`;
    return s;
  };

  // ---------------- Overflow horizontal ----------------
  const docOverflow = Math.max(0, doc.scrollWidth - doc.clientWidth);
  const appOverflow = appContent ? Math.max(0, appContent.scrollWidth - appContent.clientWidth) : 0;
  const pageOverflow = pageRoot ? Math.max(0, pageRoot.scrollWidth - pageRoot.clientWidth) : 0;
  const clippedByAncestor = (el) => {
    let p = el.parentElement;
    while (p && p !== document.body && p !== doc) {
      const cs = getComputedStyle(p);
      const ox = cs.overflowX;
      if (ox === 'hidden' || ox === 'clip') return true;
      if ((ox === 'auto' || ox === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true;
      p = p.parentElement;
    }
    return false;
  };
  const offenders = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'NOSCRIPT') continue;
    if (el.ownerSVGElement) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (cs.position === 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.right > vw + 2 || r.left < -2) {
      if (clippedByAncestor(el)) continue;
      offenders.push({ el: labelOf(el), left: Math.round(r.left), right: Math.round(r.right) });
      if (offenders.length >= 8) break;
    }
  }

  // ---------------- Controles, nomes acessíveis e imagens ----------------
  const interactiveSel =
    'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [tabindex]:not([tabindex="-1"])';
  const accName = (el) => {
    const lb = el.getAttribute('aria-labelledby');
    if (lb) {
      const t = clean(lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' '));
      if (t) return t;
    }
    const al = clean(el.getAttribute('aria-label'));
    if (al) return al;
    if (el.labels && el.labels.length) {
      const t = clean(Array.from(el.labels).map((l) => l.textContent || '').join(' '));
      if (t) return t;
    }
    const txt = clean(el.textContent);
    if (txt) return txt;
    const img = el.querySelector ? el.querySelector('img[alt]') : null;
    if (img) {
      const a = clean(img.getAttribute('alt'));
      if (a) return a;
    }
    const title = clean(el.getAttribute('title'));
    if (title) return title;
    if (el.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(String(el.type).toLowerCase())) return clean(el.value);
    return '';
  };
  const controlEls = Array.from(new Set(document.querySelectorAll(interactiveSel))).filter(
    (el) => isVisible(el) && !el.closest('[aria-hidden="true"]') && !el.closest('[inert]'),
  );
  const unnamed = [];
  for (const el of controlEls) {
    if (!accName(el)) unnamed.push({ el: labelOf(el), html: snippet(el.outerHTML, 130) });
  }

  const images = Array.from(document.querySelectorAll('img')).filter(isVisible);
  const loaded = images.filter((i) => i.complete && i.naturalWidth > 0).length;
  const broken = images.filter((i) => i.complete && i.naturalWidth === 0).length;
  const pending = images.length - loaded - broken;
  const missingAlt = images.filter((i) => !i.hasAttribute('alt')).map((i) => labelOf(i));

  // ---------------- Contraste WCAG AA ----------------
  const parseColor = (str) => {
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(String(str || ''));
    if (!m) return null;
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  };
  const blend = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  });
  const lum = (c) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratioOf = (a, b) => {
    const la = lum(a);
    const lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  const bgOf = (el) => {
    const layers = [];
    let node = el;
    while (node && node.nodeType === 1) {
      const cs = getComputedStyle(node);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return { overImage: true };
      const c = parseColor(cs.backgroundColor);
      if (c && c.a > 0.001) {
        layers.push(c);
        if (c.a >= 0.999) break;
      }
      node = node.parentElement;
    }
    let bg = { r: 12, g: 13, b: 15, a: 1 };
    for (let i = layers.length - 1; i >= 0; i -= 1) bg = blend(layers[i], bg);
    return { bg };
  };
  const rgbText = (c) => `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;
  let contrastChecked = 0;
  let contrastSkipped = 0;
  let contrastOverImage = 0;
  const issues = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (el.ownerSVGElement) continue;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'OPTION' || tag === 'TITLE') continue;
    let direct = '';
    for (const n of el.childNodes) if (n.nodeType === 3) direct += n.nodeValue;
    direct = clean(direct);
    if (!direct) continue;
    if (el.closest('button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled="true"]')) {
      contrastSkipped += 1;
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    // Opacidade acumulada (controles ocultos do player, animações de entrada etc.).
    let opacity = 1;
    let p = el;
    while (p && p.nodeType === 1) {
      const o = parseFloat(getComputedStyle(p).opacity);
      if (Number.isFinite(o)) opacity *= o;
      p = p.parentElement;
    }
    if (opacity < 0.99) {
      contrastSkipped += 1;
      continue;
    }
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') continue;
    const size = parseFloat(cs.fontSize);
    if (!Number.isFinite(size) || size < 1) continue;
    const fill = cs.webkitTextFillColor;
    if (fill && /^rgba\(0,\s*0,\s*0,\s*0\)$/.test(fill)) continue;
    const fgRaw = parseColor(cs.color);
    if (!fgRaw || fgRaw.a < 0.01) continue;
    const bgInfo = bgOf(el);
    if (bgInfo.overImage) {
      contrastOverImage += 1;
      continue;
    }
    const bg = bgInfo.bg;
    const fg = fgRaw.a < 0.999 ? blend(fgRaw, bg) : fgRaw;
    const ratio = ratioOf(fg, bg);
    const weightRaw = cs.fontWeight;
    const weight = weightRaw === 'bold' ? 700 : weightRaw === 'normal' ? 400 : parseInt(weightRaw, 10) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const need = large ? 3 : 4.5;
    contrastChecked += 1;
    if (ratio + 0.02 < need) {
      const key = `${direct}|${rgbText(fg)}|${rgbText(bg)}|${need}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({
        el: labelOf(el),
        text: snippet(direct, 46),
        ratio: Math.round(ratio * 100) / 100,
        need,
        fg: rgbText(fg),
        bg: rgbText(bg),
        size: Math.round(size * 10) / 10,
        weight,
      });
    }
  }
  issues.sort((a, b) => a.ratio - b.ratio);

  return {
    vw,
    vh,
    dpr: window.devicePixelRatio,
    lang: doc.lang || '',
    title: document.title,
    overflow: {
      doc: docOverflow,
      app: appOverflow,
      page: pageOverflow,
      offenders,
    },
    controls: { total: controlEls.length, unnamedCount: unnamed.length, unnamed: unnamed.slice(0, 10) },
    images: { total: images.length, loaded, broken, pending, missingAlt },
    contrast: {
      checked: contrastChecked,
      skipped: contrastSkipped,
      overImage: contrastOverImage,
      issueCount: issues.length,
      issues: issues.slice(0, 12),
    },
  };
}

// ---------------------------------------------------------------------------
// Preparação do aplicativo e dos dados de teste
// ---------------------------------------------------------------------------
async function launchApp(mock, userData, session) {
  fs.rmSync(userData, { recursive: true, force: true });
  fs.mkdirSync(userData, { recursive: true });
  const env = { ...process.env };
  delete env.ELECTRON_RENDERER_URL;
  delete env.VITE_DEV_SERVER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.BANANAANI_TEST_SESSION;
  env.BANANAANI_API_BASE = mock.url;
  env.BANANAANI_MANGADEX_API_BASE = mock.url;
  env.BANANAANI_USER_DATA = userData;
  env.BANANAANI_UPDATE_URL = `${mock.url}/update/manifest.json`;
  if (session) env.BANANAANI_TEST_SESSION = JSON.stringify(session);
  const app = await electron.launch({ executablePath: ELECTRON_PATH, args: ['.'], cwd: ROOT, env });
  const win = await app.firstWindow();
  // Janela sempre no tamanho pedido pelo roteiro; o estado de zoom é controlado por applyProfile.
  await win.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  return { app, win };
}

async function closeApp(app) {
  if (!app) return;
  try {
    await app.close();
  } catch {
    /* ignore */
  }
  await sleep(400);
}

async function applyProfile(app, win, profile) {
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w && Math.abs(w.webContents.getZoomFactor() - 1) > 0.001) w.webContents.setZoomFactor(1);
  });
  await sleep(150);
  await win.setViewportSize({ width: profile.width, height: profile.height });
  await sleep(180);
  if (profile.zoom !== 1) {
    await app.evaluate(({ BrowserWindow }, zoom) => {
      BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(zoom);
    }, profile.zoom);
  }
  await sleep(320);
  return win.evaluate(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    dpr: Math.round(window.devicePixelRatio * 1000) / 1000,
  }));
}

async function seedLibrary(win, mock) {
  // Espera o catálogo oficial simulado ser indexado no SQLite.
  const cat = await until(async () => {
    const c = await win.evaluate(() => window.bananaAni.getCatalog({ sort: 'catalog', page: 1 }));
    return c && c.total >= 30 ? c : null;
  }, 20000, 250);
  if (!cat) throw new Error('Catálogo não sincronizou durante a preparação da QA visual.');

  const base = await win.evaluate(async () => {
    const t = window.bananaAni;
    await t.toggleFavorite('101');
    await t.toggleFavorite('103');

    const a101 = await t.getAnime('101');
    const s101 = a101.seasons[0];
    const e101 = await t.getEpisodes({ animeId: '101', seasonId: s101.id });
    const ep101 = e101.episodes.find((e) => e.number === 2) || e101.episodes[0];
    await t.saveProgress({
      animeId: '101',
      animeTitle: a101.details.title,
      animeCover: a101.details.cover,
      episodeId: ep101.id,
      seasonId: s101.id,
      seasonName: s101.name,
      episodeNumber: ep101.numberLabel,
      episodeTitle: ep101.title,
      thumbnail: ep101.thumbnail || '',
      position: 310,
      duration: 960,
    });

    const a102 = await t.getAnime('102');
    const s102 = a102.seasons[0];
    const e102 = await t.getEpisodes({ animeId: '102', seasonId: s102.id });
    const ep102 = e102.episodes[0];
    await t.saveProgress({
      animeId: '102',
      animeTitle: a102.details.title,
      animeCover: a102.details.cover,
      episodeId: ep102.id,
      seasonId: s102.id,
      seasonName: s102.name,
      episodeNumber: ep102.numberLabel,
      episodeTitle: ep102.title,
      thumbnail: ep102.thumbnail || '',
      position: 95,
      duration: 960,
    });

    const m502 = await t.getManga('502');
    const m501 = await t.getManga('501');
    const cardOf = (m) => ({
      id: m.id,
      title: m.title,
      cover: m.cover,
      author: m.author,
      source: m.source,
      sourceName: m.sourceName,
      genres: m.genres,
      year: m.year,
      url: m.url,
      sourceUrl: m.sourceUrl,
    });
    await t.toggleMangaFavorite(cardOf(m502));
    await t.toggleMangaFavorite(cardOf(m501));
    await t.saveMangaProgress({
      mangaId: '502',
      mangaTitle: m502.title,
      mangaCover: m502.cover,
      chapterId: '50202',
      chapterTitle: 'Capítulo 2 — Feitiço perdido',
      chapterNumber: '2',
      page: 0,
      totalPages: 3,
      completed: false,
    });
    await t.saveMangaProgress({
      mangaId: '501',
      mangaTitle: m501.title,
      mangaCover: m501.cover,
      chapterId: '50101',
      chapterTitle: 'Capítulo 1 — O vento começa',
      chapterNumber: '1',
      page: 1,
      totalPages: 3,
      completed: false,
    });
    await t.setMangaChapterRead('502', '50201', true, {
      mangaTitle: m502.title,
      mangaCover: m502.cover,
      chapterTitle: 'Capítulo 1 — Primeira aula',
      chapterNumber: '1',
    });
    await t.setMangaChapterRead('501', '50101', true, {
      mangaTitle: m501.title,
      mangaCover: m501.cover,
      chapterTitle: 'Capítulo 1 — O vento começa',
      chapterNumber: '1',
    });

    const baseline = await t.getUpdates();
    return { baselineUnseen: baseline.unseen, baselineFollowed: baseline.followedCount };
  });

  // Novo capítulo no mangá 502 para a tela de Atualizações (1 capítulo não visto).
  mock.addChapter('502', {
    id: 50203,
    name: 'Capítulo 3 — Exame final',
    number: 3,
    source: 2,
    source_url: 'https://mangadex.org/chapter/33333333-3333-4333-8333-333333333333',
  });
  const feed = await win.evaluate(() => window.bananaAni.getUpdates({ refresh: true }));
  if (!feed || feed.unseen < 1) throw new Error(`Feed de atualizações sem capítulo novo após a preparação: ${JSON.stringify(feed)}`);

  // Recarrega a interface para o AppContext ler favoritos, histórico, progresso e badge de atualizações do SQLite.
  await win.evaluate(() => {
    location.hash = '#/';
  });
  await sleep(250);
  await win.evaluate(() => location.reload()).catch(() => undefined);
  await win.waitForSelector('[data-testid="home-page"]', { timeout: 25000 });
  return { baseline: base, unseen: feed.unseen, followed: feed.followedCount };
}

// ---------------------------------------------------------------------------
// Roteiro de telas
// ---------------------------------------------------------------------------
async function waitScreen(win, hash) {
  await win.evaluate((h) => {
    if (location.hash !== h) location.hash = h;
  }, hash);
}

const SCREENS = [
  {
    id: 'home',
    hash: '#/',
    focusAudit: true,
    async ready(win) {
      await win.waitForSelector('[data-testid="home-page"]', { timeout: 15000 });
      return until(async () => {
        const r = await win.evaluate(() => ({
          hero: document.querySelector('.hero-title')?.textContent?.trim() || '',
          continueCards: document.querySelectorAll('[data-testid="continue-row"] [data-testid^="continue-card-"]').length,
          mangaCards: document.querySelectorAll('[data-testid="manga-continue-row"] [data-testid^="manga-continue-card-"]').length,
          genres: document.querySelectorAll('[data-testid="your-genres-row"] .genre-interest-chip').length,
          newChapters: document.querySelectorAll('[data-testid="new-chapters-row"] .chapter-update-card').length,
          categories: document.querySelectorAll('[data-testid="home-categories"] .category-tile').length,
        }));
        return r.hero === 'Aventura Estelar' && r.continueCards >= 2 && r.mangaCards >= 2 && r.genres >= 1 && r.newChapters >= 1 && r.categories >= 3
          ? r
          : null;
      }, 15000, 160);
    },
  },
  {
    id: 'catalog',
    hash: '#/catalogo?sort=az&cat=acao',
    async ready(win) {
      await win.waitForSelector('[data-testid="catalog-page"]', { timeout: 15000 });
      return until(async () => {
        const r = await win.evaluate(() => ({
          title: document.querySelector('[data-testid="catalog-title"]')?.textContent?.trim() || '',
          subtitle: document.querySelector('[data-testid="catalog-subtitle"]')?.textContent?.trim() || '',
          cards: document.querySelectorAll('[data-testid="catalog-grid"] .anime-card').length,
          catPressed: document.querySelector('[data-testid="catalog-cat-acao"]')?.getAttribute('aria-pressed'),
          sortPressed: document.querySelector('[data-testid="sort-az"]')?.getAttribute('aria-pressed'),
          clear: !!document.querySelector('[data-testid="catalog-clear-filters"]'),
        }));
        return r.title === 'Ação' && r.cards === 24 && r.catPressed === 'true' && r.sortPressed === 'true' && r.clear ? r : null;
      }, 15000, 160);
    },
  },
  {
    id: 'search',
    hash: '#/buscar?q=estelar&tag=A%C3%A7%C3%A3o&sort=rating',
    async ready(win) {
      await win.waitForSelector('[data-testid="search-page"]', { timeout: 15000 });
      return until(async () => {
        const r = await win.evaluate(() => ({
          results: document.querySelectorAll('[data-testid="search-grid"] .anime-card').length,
          hit: document.querySelector('[data-testid="search-grid"] .anime-card[data-anime-id="101"] mark.search-hit')?.textContent || '',
          genre: document.querySelector('[data-testid="search-genre-filter"]')?.value || '',
          sort: document.querySelector('[data-testid="search-sort"]')?.value || '',
          hasOption: !!document.querySelector('[data-testid="search-genre-filter"] option[value="Ação"]'),
          filters: !!document.querySelector('[data-testid="search-filters"]'),
        }));
        return r.results >= 1 && /Estelar/.test(r.hit) && r.genre === 'Ação' && r.sort === 'rating' && r.hasOption && r.filters ? r : null;
      }, 15000, 160);
    },
  },
  {
    id: 'mangas',
    hash: '#/mangas',
    async ready(win) {
      await win.waitForSelector('[data-testid="manga-page"]', { timeout: 15000 });
      return until(async () => {
        const r = await win.evaluate(() => ({
          cards: document.querySelectorAll('[data-testid="manga-feed"] a.manga-card').length,
          hero: document.querySelector('[data-testid="manga-page"] h1')?.textContent?.trim() || '',
        }));
        return r.cards >= 3 ? r : null;
      }, 15000, 160);
    },
  },
  {
    id: 'manga-detail',
    hash: '#/manga/502',
    async ready(win) {
      await win.waitForSelector('[data-testid="manga-title"]', { timeout: 15000 });
      return until(async () => {
        const r = await win.evaluate(() => ({
          title: document.querySelector('[data-testid="manga-title"]')?.textContent?.trim() || '',
          chapters: document.querySelectorAll('[data-testid="manga-chapter-item"]').length,
          read: !!document.querySelector('[data-testid="manga-read-start"]'),
          progress: document.querySelector('[data-testid="manga-detail-progress"]')?.textContent?.trim() || '',
        }));
        return r.title === 'Escola Mágica' && r.chapters >= 2 && r.read && r.progress ? r : null;
      }, 15000, 160);
    },
  },
  {
    id: 'manga-reader',
    hash: '#/manga/502/capitulo/50201',
    async ready(win) {
      await win.waitForSelector('[data-testid="manga-reader-page"]', { timeout: 15000 });
      const hit = await until(async () => {
        const r = await win.evaluate(() => {
          const imgs = Array.from(document.querySelectorAll('[data-testid="manga-reader-image"]'));
          return {
            title: document.querySelector('[data-testid="manga-reader-chapter-title"]')?.textContent?.trim() || '',
            frames: document.querySelectorAll('[data-testid="manga-page-frame"]').length,
            total: imgs.length,
            loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
            broken: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
            tools: !!document.querySelector('[data-testid="manga-reader-tools"]'),
            windowTitle: document.title,
          };
        });
        return r.title === 'Capítulo 1 — Primeira aula' && r.frames >= 3 && r.total >= 3 && r.loaded >= 2 && r.broken === 0 && r.tools ? r : null;
      }, 18000, 180);
      await sleep(350);
      return hit;
    },
  },
  {
    id: 'anime',
    hash: '#/anime/101',
    async ready(win) {
      await win.waitForSelector('[data-testid="anime-title"]', { timeout: 15000 });
      return until(async () => {
        const r = await win.evaluate(() => ({
          title: document.querySelector('[data-testid="anime-title"]')?.textContent?.trim() || '',
          progress: document.querySelector('[data-testid="anime-progress-meta"]')?.textContent?.trim() || '',
          related: document.querySelectorAll('[data-testid="anime-related"] .anime-card').length,
          episodes: document.querySelectorAll('[data-testid="episode-card"], .episode-card').length,
          play: document.querySelector('[data-testid="anime-play"]')?.textContent?.trim() || '',
        }));
        return r.title === 'Aventura Estelar' && /assistido/.test(r.progress) && r.related >= 1 && r.episodes >= 1 ? r : null;
      }, 15000, 160);
    },
  },
  {
    id: 'updates',
    hash: '#/atualizacoes',
    async ready(win) {
      await win.waitForSelector('[data-testid="updates-page"]', { timeout: 15000 });
      return until(async () => {
        const r = await win.evaluate(() => ({
          unseen: document.querySelector('[data-testid="updates-unseen-count"]')?.getAttribute('data-unseen') || '',
          items: document.querySelectorAll('[data-testid="updates-list"] .update-card').length,
          manga502: !!document.querySelector('[data-testid="update-item-502"]'),
          chapter: document.querySelector('[data-testid="update-chapter-502-50203"]')?.textContent?.trim() || '',
        }));
        return r.unseen === '1' && r.items >= 1 && r.manga502 && r.chapter ? r : null;
      }, 15000, 180);
    },
  },
  {
    id: 'settings',
    hash: '#/configuracoes',
    async ready(win) {
      await win.waitForSelector('[data-testid="settings-page"]', { timeout: 15000 });
      return until(async () => {
        const r = await win.evaluate(() => ({
          updateBtn: !!document.querySelector('[data-testid="check-updates-btn"]'),
          disabled: document.querySelector('[data-testid="check-updates-btn"]')?.disabled ?? true,
          backupExport: !!document.querySelector('[data-testid="backup-export-btn"]'),
          backupImport: !!document.querySelector('[data-testid="backup-import-btn"]'),
          sections: document.querySelectorAll('.settings-card').length,
        }));
        return r.updateBtn && !r.disabled && r.backupExport && r.backupImport && r.sections >= 3 ? r : null;
      }, 12000, 160);
    },
  },
  {
    id: 'player',
    hash: '#/assistir/1011?anime=101',
    beforeShot: async (win) => {
      await win.mouse.move(640, 380);
      await sleep(180);
    },
    async ready(win) {
      await win.waitForSelector('[data-testid="player-shell"]', { timeout: 15000 });
      const ok = await until(async () => {
        await win.mouse.move(620, 360);
        const r = await win.evaluate(() => {
          const shell = document.querySelector('[data-testid="player-shell"]');
          const v = document.querySelector('video');
          const c = document.querySelector('[data-testid="player-controls"]');
          if (!shell || !v || !c) return null;
          const cs = getComputedStyle(c);
          const rect = c.getBoundingClientRect();
          const ready = v.readyState >= 2 && !v.error;
          const controls = !shell.classList.contains('controls-hidden') && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.5 && rect.height > 10;
          return {
            ready,
            controls,
            paused: v.paused,
            t: Number(v.currentTime.toFixed(2)),
            dur: Number.isFinite(v.duration) ? Number(v.duration.toFixed(1)) : 0,
            w: v.videoWidth,
            h: v.videoHeight,
            title: document.title,
          };
        });
        return r && r.ready ? r : null;
      }, 22000, 180);
      await win.mouse.move(640, 380);
      await sleep(300);
      return ok;
    },
  },
];

// ---------------------------------------------------------------------------
// Foco visível (Tab)
// ---------------------------------------------------------------------------
const TABBABLES_SELECTOR =
  'a[href], button, input:not([type="hidden"]), select, textarea, iframe, [tabindex]:not([tabindex="-1"])';
async function focusAudit(win, section, name, tabs = 10) {
  await win.evaluate((sel) => {
    const el = document.activeElement;
    if (el && el.blur) el.blur();
    const content = document.querySelector('#app-content');
    if (content) content.scrollTop = 0;
    // Posiciona o início da navegação sequencial no primeiro controle focável do app
    // (sem isso o Tab continuaria a partir do último campo focado antes da auditoria).
    const visible = (node) => {
      if (node.disabled || node.getAttribute('aria-hidden') === 'true') return false;
      const cs = getComputedStyle(node);
      const r = node.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0.5 && r.height > 0.5;
    };
    const first = Array.from(document.querySelectorAll(sel)).find((node) => node.tagName !== 'IFRAME' && visible(node));
    if (first) first.focus();
  }, TABBABLES_SELECTOR);
  await sleep(160);
  const stops = [];
  const skippedFrames = [];
  let skipNextTab = false;
  for (let i = 0; i < tabs * 2 && stops.length < tabs; i += 1) {
    if (i > 0) {
      if (!skipNextTab) {
        await win.keyboard.press('Tab');
        await sleep(70);
      }
      skipNextTab = false;
    }
    const info = await win.evaluate((sel) => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return { kind: 'body' };
      if (el.tagName === 'IFRAME') {
        // Widget externo (ex.: hCaptcha): não pertence ao app; sai do iframe indo ao próximo controle do documento.
        const visible = (node) => {
          if (node.disabled || node.getAttribute('aria-hidden') === 'true') return false;
          const cs = getComputedStyle(node);
          const r = node.getBoundingClientRect();
          return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0.5 && r.height > 0.5;
        };
        const all = Array.from(document.querySelectorAll(sel)).filter(visible);
        const pos = all.indexOf(el);
        const next = all.slice(pos + 1).find((node) => node.tagName !== 'IFRAME');
        if (next) next.focus();
        else if (el.blur) el.blur();
        return { kind: 'iframe', next: !!next, title: el.getAttribute('title') || el.getAttribute('src') || 'iframe' };
      }
      const ring = (e) => {
        const s = getComputedStyle(e);
        const ow = parseFloat(s.outlineWidth) || 0;
        return (s.outlineStyle !== 'none' && ow > 0) || (s.boxShadow && s.boxShadow !== 'none');
      };
      let ringFound = ring(el);
      if (!ringFound) {
        let a = el.parentElement;
        let depth = 0;
        while (a && a !== document.body && depth < 5) {
          if (ring(a)) {
            ringFound = true;
            break;
          }
          a = a.parentElement;
          depth += 1;
        }
      }
      if (!ringFound) {
        const desc = el.querySelectorAll('*');
        for (let k = 0; k < desc.length && k < 40; k += 1) {
          if (ring(desc[k])) {
            ringFound = true;
            break;
          }
        }
      }
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
      const label =
        el.getAttribute('aria-label') ||
        (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48) ||
        el.getAttribute('title') ||
        el.tagName.toLowerCase();
      return {
        kind: 'stop',
        stop: {
          key: `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}`,
          label,
          focusVisible: el.matches(':focus-visible'),
          ringFound,
        },
      };
    }, TABBABLES_SELECTOR);
    if (info.kind === 'iframe') {
      skippedFrames.push(String(info.title).slice(0, 90));
      if (info.next) skipNextTab = true;
      else break;
      continue;
    }
    if (info.kind !== 'stop') break;
    stops.push(info.stop);
  }
  await win.evaluate(() => {
    const el = document.activeElement;
    if (el && el.blur) el.blur();
  });
  await sleep(100);
  const noRing = stops.filter((s) => !s.ringFound);
  const noFV = stops.filter((s) => !s.focusVisible);
  addCheck(
    section,
    `${name}: foco visível em ${stops.length} paradas de Tab`,
    stops.length >= Math.min(6, tabs) && noRing.length === 0 && noFV.length === 0,
    {
      paradas: stops.length,
      semAnel: noRing.map((s) => `${s.key} "${s.label}"`),
      semFocusVisible: noFV.map((s) => s.key),
      iframesExternosIgnorados: skippedFrames,
      amostra: stops.slice(0, 4).map((s) => s.key),
    },
  );
  return stops;
}

// ---------------------------------------------------------------------------
// Auditoria de uma tela
// ---------------------------------------------------------------------------
async function settleImages(win, minLoaded = 1) {
  await until(async () => {
    const r = await win.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img')).filter((i) => {
        const cs = getComputedStyle(i);
        const rect = i.getBoundingClientRect();
        return cs.display !== 'none' && cs.visibility !== 'hidden' && rect.width > 0.5 && rect.height > 0.5;
      });
      return {
        total: imgs.length,
        loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
        broken: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
        pending: imgs.filter((i) => !i.complete).length,
      };
    });
    return r.broken === 0 && r.loaded >= Math.min(minLoaded, r.total) && r.pending <= Math.max(2, Math.floor(r.total * 0.15)) ? r : null;
  }, 5000, 160);
}

async function auditAndShoot(win, profile, screen, publishFlags) {
  const section = `${profile.id}/${screen.id}`;
  await waitScreen(win, screen.hash);
  let readyInfo = null;
  try {
    readyInfo = await screen.ready(win);
  } catch (err) {
    readyInfo = null;
    addCheck(section, 'Tela pronta (sem exceção ao carregar)', false, String(err && err.message ? err.message : err).slice(0, 300));
  }
  addCheck(section, 'Tela pronta', !!readyInfo, readyInfo || 'tempo esgotado ao aguardar os elementos da tela');
  if (!readyInfo) return null;

  await settleImages(win, screen.id === 'manga-reader' ? 2 : 1);
  // Volta ao topo antes da captura (o AppLayout preserva rolagem entre rotas).
  await win.evaluate(() => {
    window.scrollTo(0, 0);
    const app = document.querySelector('#app-content');
    if (app) app.scrollTop = 0;
    const mr = document.querySelector('.manga-reader-scroll');
    if (mr) mr.scrollTop = 0;
  });
  if (screen.beforeShot) await screen.beforeShot(win);
  await sleep(260);

  const shotFile = path.join(SHOTS, profile.id, `${screen.id}.png`);
  fs.mkdirSync(path.dirname(shotFile), { recursive: true });
  await win.screenshot({ path: shotFile });
  const audit = await win.evaluate(pageAudit);

  const ov = audit.overflow;
  addCheck(section, 'Sem estouro horizontal (documento, conteúdo e elementos)', ov.doc === 0 && ov.app === 0 && ov.page === 0 && ov.offenders.length === 0, {
    doc: ov.doc,
    app: ov.app,
    page: ov.page,
    elementos: ov.offenders,
    janela: `${audit.vw}x${audit.vh}`,
  });
  addCheck(section, 'Idioma da página é pt-BR', audit.lang === 'pt-BR', audit.lang);
  addCheck(
    section,
    `${audit.controls.total} controles interativos com nome acessível`,
    audit.controls.unnamedCount === 0 && audit.controls.total > 0,
    { total: audit.controls.total, semNome: audit.controls.unnamedCount, exemplos: audit.controls.unnamed.slice(0, 6) },
  );
  addCheck(
    section,
    'Imagens visíveis com alt e carregadas sem erro',
    audit.images.missingAlt.length === 0 && audit.images.broken === 0 && audit.images.loaded >= Math.min(2, audit.images.total),
    audit.images,
  );
  const contrastOverVideo = screen.id === 'player' && audit.contrast.checked === 0 && audit.contrast.overImage > 0;
  addCheck(
    section,
    contrastOverVideo
      ? `Contraste AA no player (${audit.contrast.overImage} textos sobre vídeo/gradiente não mensuráveis pelo DOM; 0 problemas nos demais)`
      : `Contraste AA (${audit.contrast.checked} textos avaliados)`,
    audit.contrast.issueCount === 0 && (audit.contrast.checked > 0 || contrastOverVideo),
    {
      problemas: audit.contrast.issueCount,
      ignorados: audit.contrast.skipped,
      sobreImagem: audit.contrast.overImage,
      exemplos: audit.contrast.issues.slice(0, 8),
    },
  );

  if (publishFlags) publishFlags.push({ profile: profile.id, screen: screen.id, file: shotFile, audit });

  if (!ONLY_SCREENS.length || ONLY_SCREENS.includes(screen.id)) {
    if (screen.focusAudit) await focusAudit(win, section, 'Home');
  }
  await win.evaluate(() => {
    const el = document.activeElement;
    if (el && el.blur) el.blur();
  });
  return audit;
}

// ---------------------------------------------------------------------------
// Capturas extras de evidência (seção de backup/atualizações)
// ---------------------------------------------------------------------------
async function captureSettingsExtra(app, win, mock) {
  const profile = PROFILES.find((p) => p.id === 'desktop-1440x900');
  if (!profile) return;
  const section = 'desktop-1440x900/settings-updates';
  try {
    await applyProfile(app, win, profile);
    await waitScreen(win, '#/configuracoes');
    await win.waitForSelector('[data-testid="check-updates-btn"]', { timeout: 15000 });
    const enabled = await until(async () => !(await win.evaluate(() => document.querySelector('[data-testid="check-updates-btn"]')?.disabled ?? true)), 8000, 150);
    addCheck(section, 'Botão de verificar atualizações habilitado', !!enabled);
    if (enabled) {
      // O manifesto padrão do mock está na versão atual; simula uma versão nova só nesta checagem manual.
      mock.state.updateManifest.version = '1.5.0';
      await win.click('[data-testid="check-updates-btn"]');
      const status = await until(async () => {
        const el = await win.evaluate(() => document.querySelector('[data-testid="update-status"]')?.getAttribute('data-status'));
        return el === 'available' ? el : null;
      }, 8000, 150);
      addCheck(section, 'Checagem manual mostra versão 1.5.0 disponível', status === 'available', status || 'sem status');
      const banner = await win.evaluate(() => document.querySelector('[data-testid="app-update-banner"]')?.textContent || '');
      addCheck(section, 'Aviso global de atualização disponível aparece com a versão 1.5.0', banner.includes('Atualização disponível') && banner.includes('1.5.0'), banner.trim().slice(0, 200));
      await win.evaluate(() => {
        document.querySelector('[data-testid="settings-update-section"]')?.scrollIntoView({ block: 'center' });
      });
      await sleep(500);
      const shotFile = path.join(SHOTS, profile.id, 'settings-updates.png');
      await win.screenshot({ path: shotFile });
      const audit = await win.evaluate(pageAudit);
      addCheck(section, 'Seção de backup e atualizações sem estouro horizontal', audit.overflow.doc === 0 && audit.overflow.app === 0 && audit.overflow.offenders.length === 0, audit.overflow);
      addCheck(section, 'Contraste AA na seção de backup e atualizações', audit.contrast.issueCount === 0, { problemas: audit.contrast.issueCount, exemplos: audit.contrast.issues.slice(0, 5) });
    }
  } catch (err) {
    addCheck(section, 'Captura extra de configurações', false, String(err && err.message ? err.message : err).slice(0, 300));
  }
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------
async function runLoginChecks(mock, profileMeta, publishFiles) {
  const profiles = PROFILES.filter((p) => LOGIN_PROFILES.includes(p.id));
  if (!profiles.length || (ONLY_SCREENS.length && !ONLY_SCREENS.includes('login'))) return;
  let app = null;
  try {
    const launched = await launchApp(mock, LOGIN_USER_DATA, null);
    app = launched.app;
    const win = launched.win;
    for (const profile of profiles) {
      const section = `${profile.id}/login`;
      const actual = await applyProfile(app, win, profile);
      profileMeta[profile.id] = { ...(profileMeta[profile.id] || {}), ...actual };
      await win.waitForSelector('.login-card', { timeout: 20000 });
      await sleep(1100);
      await settleImages(win, 1);
      const shotFile = path.join(SHOTS, profile.id, 'login.png');
      fs.mkdirSync(path.dirname(shotFile), { recursive: true });
      await win.screenshot({ path: shotFile });
      const audit = await win.evaluate(pageAudit);
      addCheck(section, 'Tela de login pronta', true, { janela: `${audit.vw}x${audit.vh}`, dpr: audit.dpr });
      addCheck(section, 'Sem estouro horizontal na tela de login', audit.overflow.doc === 0 && audit.overflow.page === 0 && audit.overflow.offenders.length === 0, audit.overflow);
      addCheck(section, 'Controles do login com nome acessível', audit.controls.unnamedCount === 0 && audit.controls.total > 0, { total: audit.controls.total, semNome: audit.controls.unnamedCount, exemplos: audit.controls.unnamed.slice(0, 6) });
      addCheck(section, 'Imagens do login com alt e carregadas', audit.images.missingAlt.length === 0 && audit.images.broken === 0, audit.images);
      addCheck(section, `Contraste AA no login (${audit.contrast.checked} textos)`, audit.contrast.issueCount === 0 && audit.contrast.checked > 0, { problemas: audit.contrast.issueCount, exemplos: audit.contrast.issues.slice(0, 8) });
      if (profile.id === 'desktop-1440x900') await focusAudit(win, section, 'Login', 8);
      publishFiles.push({ profile: profile.id, screen: 'login', file: shotFile, audit });
    }
  } catch (err) {
    addCheck('login', 'Execução da QA de login sem exceções', false, String(err && err.stack ? err.stack : err).slice(0, 600));
  } finally {
    await closeApp(app);
  }
}

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const mock = await startMockApi();
  let app = null;
  let seedInfo = null;
  const publishFiles = [];
  const profileMeta = {};
  const startedAt = Date.now();
  try {
    console.log('QA visual do Banana Ani — abrindo aplicativo com API simulada...');
    const launched = await launchApp(mock, USER_DATA, {
      token: 'mock-token-banana-ani',
      profile: { id: 'mock-user-uuid-0001', name: 'Testador', email: 'teste@exemplo.test', bio: 'Bio de teste' },
    });
    app = launched.app;
    const win = launched.win;
    await win.waitForSelector('[data-testid="home-page"]', { timeout: 25000 });
    seedInfo = await seedLibrary(win, mock);
    console.log(`  Dados de QA: ${seedInfo.followed} mangás acompanhados, ${seedInfo.unseen} capítulo novo não visto.`);

    for (const profile of PROFILES) {
      console.log(`\nPerfil ${profile.id}: ${profile.width}x${profile.height} @ zoom ${profile.zoom}`);
      const actual = await applyProfile(app, win, profile);
      profileMeta[profile.id] = { id: profile.id, width: profile.width, height: profile.height, zoom: profile.zoom, ...actual };
      addCheck(profile.id, 'Viewport/zoom aplicado conforme o perfil', Math.abs(actual.innerWidth - profile.width / profile.zoom) <= 2 && Math.abs(actual.innerHeight - profile.height / profile.zoom) <= 2, { esperado: `${Math.round(profile.width / profile.zoom)}x${Math.round(profile.height / profile.zoom)}`, obtido: `${actual.innerWidth}x${actual.innerHeight}`, dpr: actual.dpr });

      for (const screen of SCREENS) {
        if (ONLY_SCREENS.length && !ONLY_SCREENS.includes(screen.id)) continue;
        const shouldPublish = !!(PUBLISH_PLAN[profile.id] && PUBLISH_PLAN[profile.id].includes(screen.id));
        const audit = await auditAndShoot(win, profile, screen, shouldPublish ? publishFiles : null).catch((err) => {
          addCheck(`${profile.id}/${screen.id}`, 'Auditoria da tela sem exceções', false, String(err && err.stack ? err.stack : err).slice(0, 600));
          return null;
        });
        if (screen.id === 'player' && audit) {
          const playing = /assistir/.test(await win.url());
          addCheck(`${profile.id}/player`, 'Player permanece na rota de reprodução durante a captura', playing);
        }
      }
    }

    if (!ONLY_SCREENS.length || ONLY_SCREENS.includes('settings')) {
      if (PROFILES.some((p) => p.id === 'desktop-1440x900')) {
        const extraShot = path.join(SHOTS, 'desktop-1440x900', 'settings-updates.png');
        await captureSettingsExtra(app, win, mock);
        if (fs.existsSync(extraShot)) publishFiles.push({ profile: 'desktop-1440x900', screen: 'settings-updates', file: extraShot });
      }
    }
  } catch (err) {
    addCheck('FATAL', 'Execução da QA visual sem exceções', false, String(err && err.stack ? err.stack : err).slice(0, 900));
  } finally {
    await closeApp(app);
  }

  try {
    if (!ONLY_SCREENS.length || ONLY_SCREENS.includes('login')) {
      await runLoginChecks(mock, profileMeta, publishFiles);
    }
  } finally {
    await mock.close().catch(() => undefined);
  }

  const failures = checks.filter((c) => !c.pass);
  const ok = failures.length === 0 && checks.length > 0;
  const report = {
    generatedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    electron: process.versions.electron,
    durationMs: Date.now() - startedAt,
    filters: { profiles: ONLY_PROFILES, screens: ONLY_SCREENS },
    seed: seedInfo,
    profiles: Object.values(profileMeta),
    summary: { ok, total: checks.length, passed: checks.length - failures.length, failed: failures.length },
    failures,
    checks,
  };
  fs.writeFileSync(path.join(OUT, 'visual-qa.json'), JSON.stringify(report, null, 2), 'utf8');

  if (ok && PUBLISH) {
    fs.rmSync(PUBLISH, { recursive: true, force: true });
    fs.mkdirSync(PUBLISH, { recursive: true });
    for (const item of publishFiles) {
      if (!fs.existsSync(item.file)) continue;
      const dir = path.join(PUBLISH, item.profile);
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(item.file, path.join(dir, `${item.screen}.png`));
    }
    fs.copyFileSync(path.join(OUT, 'visual-qa.json'), path.join(PUBLISH, 'visual-qa.json'));
    console.log(`\nEvidências publicadas em ${PUBLISH}`);
  } else if (ok) {
    console.log('\nPublicação desativada (VISUAL_QA_PUBLISH=0).');
  } else {
    console.log('\nEvidências NÃO publicadas porque há falhas.');
  }

  console.log(`\nRESULTADO QA VISUAL: ${ok ? 'PASS' : 'FAIL'} (${checks.length - failures.length}/${checks.length}) em ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  for (const f of failures.slice(0, 40)) console.log(`  [FAIL] ${f.section} :: ${f.name} :: ${f.info.slice(0, 700)}`);
  console.log(`Artefatos: ${OUT}`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error('Falha inesperada na QA visual:', err);
  process.exit(1);
});
