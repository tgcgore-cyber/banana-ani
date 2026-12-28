// Servidor HTTP local que imita os endpoints oficiais do Tomato Animes usados pelo Banana Ani.
// Usado apenas pelos testes automatizados (tests/e2e.mjs): o aplicativo em si fala somente com a API real.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(__dirname, 'fixtures');
const MEDIA_DIR = path.join(FIXTURES, 'media');

const MIME = {
  '.mp4': 'video/mp4',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
};

// ---------------------------------------------------------------------------
// Dados de teste (fixtures)
// ---------------------------------------------------------------------------
const CATEGORIES = [
  { name: 'Ação', slug: 'acao', color: '#ffd43b' },
  { name: 'Aventura', slug: 'aventura', color: '#f59e0b' },
  { name: 'Comédia', slug: 'comedia', color: '#22c55e' },
];

const ANIMES = {
  101: {
    id: '101', name: 'Aventura Estelar', year: 2024, rating: 8.7, episodes: 3, genres: ['Ação', 'Aventura'], dubbed: false,
    description: 'Uma jornada por mundos desconhecidos ao lado de aliados improváveis. Sinopse de teste do catálogo local.',
    seasons: [
      { id: '1101', name: 'T1. A Partida', dubbed: false },
      { id: '1102', name: 'T2. O Retorno', dubbed: true },
    ],
  },
  102: {
    id: '102', name: 'Batalha HLS', year: 2023, rating: 8.2, episodes: 2, genres: ['Ação'], dubbed: false,
    description: 'Duelos transmitidos em HLS com duas qualidades para testar a troca de resolução no player.',
    seasons: [{ id: '2101', name: 'T1. Batalha HLS', dubbed: false }],
  },
  103: {
    id: '103', name: 'Comédia na Escola', year: 2022, rating: 7.9, episodes: 2, genres: ['Comédia', 'Aventura'], dubbed: false,
    description: 'Confusões diárias de uma turma nada comum. O segundo episódio está indisponível de propósito.',
    seasons: [{ id: '3101', name: 'T1. Escola', dubbed: false }],
  },
  104: {
    id: '104', name: 'Drama Perdido', year: 2021, rating: 7.1, episodes: 1, genres: ['Comédia'], dubbed: false,
    description: 'Um episódio único para completar o catálogo de teste.',
    seasons: [{ id: '4101', name: 'T1. Drama', dubbed: false }],
  },
};
// Títulos extras para exercitar a paginação do catálogo (24 por página).
const FILLER_IDS = [];
for (let i = 1; i <= 26; i++) {
  const id = String(900 + i);
  FILLER_IDS.push(id);
  ANIMES[id] = {
    id, name: `Extra ${String(i).padStart(2, '0')}`, year: 2020, rating: 6 + (i % 5) / 10, episodes: 12, genres: ['Ação'], dubbed: false,
    description: 'Título de teste usado para validar filtros e paginação do catálogo.',
    seasons: [],
  };
}

const MANGAS = {
  501: { id: '501', name: 'Crônica do Vento', author: 'Haru Sato', source: 4, sourceUrl: '', url: '', year: 2021, genres: ['Ação', 'Aventura'], description: 'Uma crônica ilustrada sobre viajantes e ventos.' },
  502: { id: '502', name: 'Escola Mágica', author: 'Mina Aoki', source: 2, sourceUrl: '', url: '', year: 2020, genres: ['Comédia', 'Aventura'], description: 'Estudantes aprendem magia em uma escola nada convencional.' },
  503: { id: '503', name: 'Lâmina Silenciosa', author: 'Kenji Mori', source: 1, sourceUrl: 'https://exemplo.test/lamina-silenciosa', url: '', year: 2019, genres: ['Ação'], description: 'Uma espadachim misteriosa cruza o país em busca de respostas.' },
};

// Fixtures de capítulos: a rota v3 oficial (/v3/mangas/:id/chapters) converte para
// { id, name, number, date, comments_count, source, source_url }; a rota legada
// /manga/chapters/query/:id devolve os mesmos itens para o fallback de sessões antigas.
// source: 1 NineManga, 2 MangaDex, 4 Tomato Animes.
const MANGA_CHAPTERS = {
  501: [
    { id: 50101, name: 'Capítulo 1 — O vento começa', number: 1, source: 4, source_url: '' },
    { id: 50102, name: 'Capítulo 2 — Além das colinas', number: 2, source: 4, source_url: '' },
  ],
  502: [
    { id: 50201, name: 'Capítulo 1 — Primeira aula', number: 1, source: 2, source_url: 'https://mangadex.org/chapter/11111111-1111-4111-8111-111111111111' },
    { id: 50202, name: 'Capítulo 2 — Feitiço perdido', number: 2, source: 2, source_url: 'https://mangadex.org/chapter/22222222-2222-4222-8222-222222222222' },
  ],
  503: [
    { id: 50301, name: 'Capítulo 1 — Lâmina', number: 1, source: 1, source_url: 'https://exemplo.test/lamina-silenciosa/capitulo-1' },
  ],
};
const MANGA_PAGES = 3;
const MANGADEX_HASHES = {
  '11111111-1111-4111-8111-111111111111': 'hash502c1',
  '22222222-2222-4222-8222-222222222222': 'hash502c2',
};
const MANGADEX_TITLES = {
  hash502c1: 'Capítulo 1 — Primeira aula',
  hash502c2: 'Capítulo 2 — Feitiço perdido',
};
// Capítulos do MangaDex adicionados durante o teste (source=2, source_url com UUID).
function registerMangaDexChapter(chapter) {
  const m = /mangadex\.org\/chapter\/([0-9a-f-]{20,})/i.exec(String(chapter.source_url || chapter.sourceUrl || ''));
  const uuid = m ? m[1] : String(chapter.id || '');
  const h = `hash${chapter.id}`;
  MANGADEX_HASHES[uuid] = h;
  MANGADEX_TITLES[h] = chapter.name || `Capítulo ${chapter.id}`;
}

const SEASONS = {};
for (const a of Object.values(ANIMES)) for (const s of a.seasons) SEASONS[s.id] = { ...s, animeId: a.id };

const EPISODES = {
  1011: { id: '1011', animeId: '101', seasonId: '1101', number: 1, title: 'O Início', minutes: 24, kind: 'direct' },
  1012: { id: '1012', animeId: '101', seasonId: '1101', number: 2, title: 'O Portal', minutes: 24, kind: 'direct' },
  1021: { id: '1021', animeId: '101', seasonId: '1102', number: 3, title: 'A Nova Jornada', minutes: 24, kind: 'direct' },
  2011: { id: '2011', animeId: '102', seasonId: '2101', number: 1, title: 'Primeiro Golpe', minutes: 24, kind: 'hls' },
  2012: { id: '2012', animeId: '102', seasonId: '2101', number: 2, title: 'Segundo Golpe', minutes: 24, kind: 'hls' },
  3011: { id: '3011', animeId: '103', seasonId: '3101', number: 1, title: 'Primeiro Dia', minutes: 24, kind: 'direct' },
  3012: { id: '3012', animeId: '103', seasonId: '3101', number: 2, title: 'Prova Final', minutes: 24, kind: 'unavailable' },
  4011: { id: '4011', animeId: '104', seasonId: '4101', number: 1, title: 'O Começo', minutes: 24, kind: 'direct' },
};
// Próximo episódio informado pela API (inclui virada de temporada: 1012 -> 1021).
const NEXT = { 1011: '1012', 1012: '1021', 2011: '2012', 3011: '3012' };

// ---------------------------------------------------------------------------
// Helpers de SVG (capas, banners, miniaturas e categorias)
// ---------------------------------------------------------------------------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function svgArt({ w, h, title, sub, seed, fontSize }) {
  const hu = hash(seed);
  const h1 = hu % 360;
  const h2 = (h1 + 55 + (hu % 90)) % 360;
  const fs1 = fontSize ?? Math.round(Math.min(w / 7.5, h / 7));
  const short = String(title ?? '').length > 26 ? `${String(title).slice(0, 25)}…` : String(title ?? '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${h1} 72% 46%)"/>
      <stop offset="1" stop-color="hsl(${h2} 68% 22%)"/>
    </linearGradient>
    <radialGradient id="r" cx="0.72" cy="0.2" r="0.8">
      <stop offset="0" stop-color="rgba(255,255,255,0.36)"/>
      <stop offset="1" stop-color="rgba(255,255,255,0)"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <rect width="${w}" height="${h}" fill="url(#r)"/>
  <circle cx="${w * 0.22}" cy="${h * 0.2}" r="${Math.min(w, h) * 0.09}" fill="rgba(255,255,255,0.14)"/>
  <path d="M0 ${h * 0.78} L${w * 0.35} ${h * 0.58} L${w * 0.62} ${h * 0.74} L${w} ${h * 0.5} L${w} ${h} L0 ${h} Z" fill="rgba(0,0,0,0.26)"/>
  <text x="${w / 2}" y="${h * (sub ? 0.87 : 0.9)}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="${fs1}" fill="#ffffff" stroke="rgba(0,0,0,0.25)" stroke-width="${Math.max(1, fs1 / 22)}">${esc(short)}</text>
  ${sub ? `<text x="${w / 2}" y="${h * 0.95}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="${Math.max(12, Math.round(fs1 * 0.42))}" fill="rgba(255,255,255,0.82)">${esc(sub)}</text>` : ''}
</svg>`;
}

// ---------------------------------------------------------------------------
// Servidor
// ---------------------------------------------------------------------------
export async function startMockApi() {
  const state = {
    favorites: new Set(),
    recentsPosts: [],
    requests: [],
    mediaRequests: [],
    failOnce: new Map(),
    delays: [],
    validToken: 'mock-token-banana-ani',
    validAccessToken: 'mock-access-token-banana-ani',
    issuedRefreshTokens: new Set(),
    user: { uuid: '11111111-1111-4111-8111-111111111111', user_name: 'Testador', user_email: 'teste@exemplo.test', user_profile_picture: '', bio: 'Conta de teste automatizado' },
    updateManifest: { version: '1.5.3', url: 'https://example.test/bananaani/download', notes: 'Correções e melhorias de teste.' },
  };
  let base = '';

  /** Consome uma falha simulada para o caminho (prefixo) e informa se deve responder 500. */
  const consumeFail = (p) => {
    const failKey = [...state.failOnce.keys()].find((k) => p === k || p.startsWith(k));
    if (!failKey) return false;
    const left = state.failOnce.get(failKey);
    if (left <= 1) state.failOnce.delete(failKey);
    else state.failOnce.set(failKey, left - 1);
    return true;
  };

  /** Consome um atraso simulado para a mídia (prefixo do caminho) e devolve os ms a aguardar. */
  const consumeDelay = (p) => {
    const entry = state.delays.find((d) => p === d.prefix || p.startsWith(d.prefix));
    if (!entry) return 0;
    if (entry.left <= 1) state.delays.splice(state.delays.indexOf(entry), 1);
    else entry.left -= 1;
    return entry.ms;
  };

  const url = (p) => `${base}${p}`;
  const coverUrl = (kind, id) => url(`/img/cover/${kind === 'manga' ? 'm' : 'a'}${id}.svg`);
  const bannerUrl = (id) => url(`/img/banner/a${id}.svg`);
  const thumbUrl = (epId) => url(`/img/thumb/${epId}.svg`);

  const send = (res, status, body, headers = {}) => {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
      'Content-Length': buf.length,
      ...headers,
    });
    res.end(buf);
  };
  const json = (res, status, obj) => send(res, status, JSON.stringify(obj));

  const readBody = (req) =>
    new Promise((resolve) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
      });
      req.on('error', () => resolve({}));
    });

  // ------------------------------ JSON da API ------------------------------
  const animeRaw = (a) => ({
    id: Number(a.id), name: a.name, author: undefined,
    episodes: a.episodes, date: String(a.year), thumbnail: coverUrl('anime', a.id),
    tags: a.genres, accepted: 1, priority: 0,
  });
  const mangaRaw = (m) => ({
    id: Number(m.id), name: m.name, author: m.author, source: m.source, source_url: m.sourceUrl, url: m.url,
    date: m.year, thumbnail: coverUrl('manga', m.id), tags: m.genres, description: m.description,
  });
  const searchItem = (kind, obj) => ({
    type: kind,
    id: Number(obj.id),
    name: obj.name,
    episodes: kind === 'anime' ? obj.episodes : undefined,
    date: String(obj.year),
    image: coverUrl(kind, obj.id),
    tags: [...obj.genres],
    priority: 0,
  });
  const searchItemsByTag = (tag) => {
    const out = [];
    if (tag === 'Ação') {
      for (const id of ['101', '102', ...FILLER_IDS]) out.push(searchItem('anime', ANIMES[id]));
      for (const id of ['501', '503']) out.push(searchItem('manga', MANGAS[id]));
    } else if (tag === 'Aventura') {
      for (const id of ['101', '103']) out.push(searchItem('anime', ANIMES[id]));
      for (const id of ['501', '502']) out.push(searchItem('manga', MANGAS[id]));
    } else if (tag === 'Comédia') {
      for (const id of ['103', '104']) out.push(searchItem('anime', ANIMES[id]));
      for (const id of ['502']) out.push(searchItem('manga', MANGAS[id]));
    }
    return out;
  };
  const episodeRaw = (ep, i) => ({
    ep_id: Number(ep.id), ep_anime_id: Number(ep.animeId), ep_season_id: Number(ep.seasonId),
    ep_number: ep.number, ep_name: `${ep.number}. ${ep.title}`, ep_thumbnail: thumbUrl(ep.id),
    ep_lenght_minutes: ep.minutes, ep_dubbed: 0, _order: i,
  });
  // Formato do endpoint oficial v3: GET /v3/seasons/:id/episodes
  const episodeV3Raw = (ep) => ({
    id: Number(ep.id),
    number: ep.number,
    name: `${ep.number}. ${ep.title}`,
    description: null,
    thumbnail: thumbUrl(ep.id),
    duration_minutes: ep.minutes,
    comments_count: 0,
    progress: null,
  });
  const acceptsDemoAuth = (headers) =>
    headers.authorization === `Bearer ${state.validToken}` ||
    headers.authorization === `Bearer ${state.validAccessToken}`;
  // Formato do endpoint oficial v3: GET /v3/mangas/:id/chapters
  const mangaChapterV3Raw = (m) => ({
    id: Number(m.id),
    name: m.name,
    number: m.number,
    date: m.date ?? null,
    comments_count: m.comments_count ?? 0,
    source: m.source,
    source_url: m.source_url ?? '',
  });
  // Formato do endpoint oficial v3: GET /v3/episodes/:id/stream (mesmo payload de streams)
  const streamPayload = (ep) => {
    let streams = { fhd: null, mhd: null, shd: null };
    if (ep.kind === 'direct') streams = { fhd: null, mhd: url('/media/ep1.mp4'), shd: null };
    else if (ep.kind === 'hls') streams = { fhd: url('/media/hls/fhd/index.m3u8'), mhd: url('/media/hls/mhd/index.m3u8'), shd: null };
    const next = NEXT[ep.id] ? EPISODES[NEXT[ep.id]] : null;
    return {
      status: true,
      streams,
      episodeAnimeID: Number(ep.animeId),
      episodeNumber: String(ep.number),
      episodeName: `${ep.number}. ${ep.title}`,
      episodeThumbnail: thumbUrl(ep.id),
      episodeHasNext: !!next,
      nextEpisodeID: next ? Number(next.id) : 0,
      nextEpisodeTitle: next ? next.title : '',
      nextEpisodeData: next ? { episodeID: Number(next.id), episodeName: `${next.number}. ${next.title}`, episodeThumbnail: thumbUrl(next.id) } : null,
    };
  };

  // ------------------------------ Rotas /api -------------------------------
  async function handleApi(req, res, pathname, query, body) {
    const method = req.method || 'GET';
    const p = pathname.replace(/\/+$/, '') || '/';
    state.requests.push({ method, path: p, body: ['POST', 'PUT'].includes(method) ? body : undefined });
    if (consumeFail(p)) {
      return json(res, 500, { status: false, message: 'Falha simulada pelo servidor de testes.' });
    }

    // Manifesto de atualização (checagem de nova versão) ----------------------
    if (p === '/update/manifest.json' && method === 'GET') {
      return json(res, 200, state.updateManifest);
    }

    // Autenticação -----------------------------------------------------------
    const isCanonicalRefreshToken = (value) =>
      typeof value === 'string' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value);
    const authV3Error = (status, code, message) =>
      json(res, status, { status: false, server_time: new Date().toISOString(), error: { code, message } });
    const authV3Success = (refreshToken, status = 200) => {
      if (isCanonicalRefreshToken(refreshToken)) state.issuedRefreshTokens.add(refreshToken);
      return json(res, status, {
        status: true,
        access_token: state.validAccessToken,
        expires_in: 3600,
        session_id: '22222222-2222-4222-8222-222222222222',
        account: { ...state.user },
      });
    };

    // Endpoints legados (compatibilidade com sessões antigas e com /tokenlogin/).
    if (p === '/login' && method === 'POST') {
      if (body.email === state.user.user_email && body.password === 'senha123' && body.verification === 'captcha-ok') {
        return json(res, 200, { status_code: 4, token: state.validToken, uuid: state.user.uuid, user_name: state.user.user_name, user_email: state.user.user_email, user_profile_picture: state.user.user_profile_picture, bio: state.user.bio, user_isbanned: 0 });
      }
      return json(res, 200, { status_code: 3, message: 'Invalid email or password.' });
    }
    if (p === '/register' && method === 'POST') {
      if (body.email === 'existente@exemplo.test') return json(res, 200, { status_code: 9, message: 'Account Exists' });
      state.user = { ...state.user, user_name: body.username || state.user.user_name, user_email: body.email || state.user.user_email };
      return json(res, 200, { status_code: 4, token: state.validToken, uuid: state.user.uuid, user_name: state.user.user_name, user_email: state.user.user_email });
    }
    if (p === '/tokenlogin' && method === 'POST') {
      if (body.token === state.validToken) return json(res, 200, { status_code: 4, ...state.user });
      return json(res, 200, { status_code: 3, message: 'Invalid token.' });
    }

    // API v3 (app oficial): /v3/auth/<operation>
    if (p === '/v3/auth/login' && method === 'POST') {
      if (!isCanonicalRefreshToken(body.refresh_token)) return authV3Error(401, 'invalid_refresh_token', 'Invalid refresh token.');
      if (body.verification !== 'captcha-ok') return authV3Error(422, 'captcha_failed', 'hCaptcha validation failed.');
      if (body.email !== state.user.user_email || body.password !== 'senha123') {
        return authV3Error(401, 'invalid_credentials', 'Invalid email or password.');
      }
      return authV3Success(body.refresh_token);
    }
    if (p === '/v3/auth/register' && method === 'POST') {
      if (!isCanonicalRefreshToken(body.refresh_token)) return authV3Error(401, 'invalid_refresh_token', 'Invalid refresh token.');
      if (body.verification !== 'captcha-ok') return authV3Error(422, 'captcha_failed', 'hCaptcha validation failed.');
      if (body.email === 'existente@exemplo.test') return authV3Error(409, 'account_exists', 'Account already exists.');
      state.user = {
        ...state.user,
        user_name: body.username || state.user.user_name,
        user_email: body.email || state.user.user_email,
      };
      return authV3Success(body.refresh_token, 201);
    }
    if (p === '/v3/auth/session' && method === 'GET') {
      if (req.headers.authorization !== `Bearer ${state.validAccessToken}`) {
        return authV3Error(401, 'invalid_access_token', 'Invalid access token.');
      }
      return json(res, 200, { status: true, account: { ...state.user } });
    }
    if (p === '/v3/auth/refresh' && method === 'POST') {
      if (!isCanonicalRefreshToken(body.refresh_token) || !state.issuedRefreshTokens.has(body.refresh_token)) {
        return authV3Error(401, 'invalid_refresh_token', 'Invalid refresh token.');
      }
      return json(res, 200, { status: true, access_token: state.validAccessToken, expires_in: 3600 });
    }
    if (p === '/v3/auth/logout' && method === 'POST') {
      if (typeof body.refresh_token === 'string') state.issuedRefreshTokens.delete(body.refresh_token);
      return json(res, 200, { status: true });
    }

    // Categorias / catálogo ---------------------------------------------------
    if (p === '/v2/content/categories') {
      return json(res, 200, { categories: CATEGORIES.map((c) => ({ ...c, cape: url(`/img/cape/${c.slug}.svg`) })) });
    }
    if (p === '/v2/content/search' && method === 'POST') {
      const tag = Array.isArray(body.tags) ? String(body.tags[0] ?? '') : '';
      const page = Number(body.page) || 0;
      const items = searchItemsByTag(tag);
      return json(res, 200, { status: true, page, result: page === 0 ? items : [] });
    }

    // Home / feed -------------------------------------------------------------
    if (p === '/v2/animes/feed') {
      return json(res, 200, {
        status: true,
        data: [
          { type: 6, anime_id: 101, episode_id: 1011, title: ANIMES[101].name, banner: bannerUrl(101), text: ANIMES[101].description, tags: ANIMES[101].genres, year: 2024, rating: 8.7, hyper_title: 'Destaque da semana' },
          {
            type: 7,
            data: [
              { ep_id: 1012, ep_anime_id: 101, ep_name: '2. O Portal', anime_name: ANIMES[101].name, thumbnail: thumbUrl(1012), ep_number: 2 },
              { ep_id: 2012, ep_anime_id: 102, ep_name: '2. Segundo Golpe', anime_name: ANIMES[102].name, thumbnail: thumbUrl(2012), ep_number: 2 },
            ],
          },
          { type: 3, title: 'Em alta', data: [{ anime_id: 101, thumbnail: bannerUrl(101) }, { anime_id: 102, thumbnail: bannerUrl(102) }] },
          { type: 5, title: 'Recém adicionados', data: [{ anime_id: 104, thumbnail: coverUrl('anime', 104) }, { anime_id: 103, thumbnail: coverUrl('anime', 103) }] },
          { type: 5, title: 'Recomendados', data: [{ anime_id: 102, thumbnail: coverUrl('anime', 102) }, { anime_id: 101, thumbnail: coverUrl('anime', 101) }] },
          { type: 5, title: 'Ação', data: [{ anime_id: 101, thumbnail: coverUrl('anime', 101) }, { anime_id: 102, thumbnail: coverUrl('anime', 102) }] },
        ],
      });
    }
    if (p === '/v2/manga/feed') {
      return json(res, 200, {
        status: true,
        data: [
          { title: 'Os mais lidos', data: [mangaRaw(MANGAS[501]), mangaRaw(MANGAS[503])] },
          { title: 'Recomendados', data: [mangaRaw(MANGAS[502]), mangaRaw(MANGAS[501])] },
        ],
      });
    }
    if (p === '/manga/query' && method === 'POST') {
      const m = MANGAS[String(body.id)];
      if (!m) return json(res, 404, { status: false, message: 'Mangá não encontrado.' });
      return json(res, 200, {
        status: true,
        details: mangaRaw(m),
      });
    }
    // Capítulos (API v3 oficial, usada pelo app Android e pelo Banana Ani).
    const mChaptersV3 = /^\/v3\/mangas\/([^/]+)\/chapters$/.exec(p);
    if (mChaptersV3 && method === 'GET') {
      if (!acceptsDemoAuth(req.headers)) return json(res, 403, { status: false, message: 'Unauthorized.' });
      const list = MANGA_CHAPTERS[mChaptersV3[1]];
      if (!list) return json(res, 404, { status: false, message: 'Mangá não encontrado.' });
      const order = String(query.get('order') || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';
      const limitRaw = Number(query.get('limit'));
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(100, Math.floor(limitRaw)) : 100;
      const offsetRaw = Number(query.get('offset'));
      const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;
      const asc = list
        .map((chapter, index) => ({ chapter, index }))
        .sort((a, b) => Number(a.chapter.number) - Number(b.chapter.number) || a.index - b.index)
        .map((entry) => entry.chapter);
      const ordered = order === 'desc' ? [...asc].reverse() : asc;
      const page = ordered.slice(offset, offset + limit);
      return json(res, 200, {
        status: true,
        order,
        pagination: { total: ordered.length, has_more: offset + page.length < ordered.length, limit, offset },
        chapters: page.map(mangaChapterV3Raw),
      });
    }
    // Rota legada de capítulos (mantida para exercitar o fallback de sessões antigas).
    const mChapters = /^\/manga\/chapters\/query\/([^/]+)$/.exec(p);
    if (mChapters && method === 'GET') {
      if (req.headers.authorization !== `Bearer ${state.validToken}` && req.headers.authorization !== `Bearer ${state.validAccessToken}`) {
        return json(res, 403, { status: false, message: 'authentication failed', status_code: 403 });
      }
      const list = MANGA_CHAPTERS[mChapters[1]];
      if (!list) return json(res, 404, { status: false, message: 'Mangá não encontrado.' });
      return json(res, 200, { status: true, data: list });
    }
    const mPages = /^\/manga\/pages\/query\/([^/]+)$/.exec(p);
    if (mPages && method === 'GET') {
      if (req.headers.authorization !== `Bearer ${state.validToken}` && req.headers.authorization !== `Bearer ${state.validAccessToken}`) {
        return json(res, 403, { status: false, message: 'authentication failed', status_code: 403 });
      }
      const chapterId = mPages[1];
      const chapter = Object.values(MANGA_CHAPTERS).flat().find((c) => String(c.id) === chapterId);
      if (!chapter) return json(res, 404, { status: false, message: 'Capítulo não encontrado.' });
      return json(res, 200, {
        status: true,
        data: Array.from({ length: MANGA_PAGES }, (_, i) => ({
          page_url: url(`/img/manga-page/${chapterId}-${i + 1}.svg`),
        })),
      });
    }
    // MangaDex@Home (usado pelos capítulos com source=2; BANANAANI_MANGADEX_API_BASE aponta para o mock nos testes).
    const mAtHome = /^\/at-home\/server\/([^/]+)$/.exec(p);
    if (mAtHome && method === 'GET') {
      const hash = MANGADEX_HASHES[mAtHome[1]];
      if (!hash) return json(res, 404, { result: 'error', message: 'Chapter not found' });
      const data = Array.from({ length: MANGA_PAGES }, (_, i) => `p${i + 1}.svg`);
      return json(res, 200, {
        result: 'ok',
        baseUrl: base,
        chapter: { hash, data, dataSaver: data },
      });
    }

    // Anime / temporadas / episódios / stream ---------------------------------
    const mAnime = /^\/v2\/anime\/(\d+)$/.exec(p);
    if (mAnime && method === 'GET') {
      const a = ANIMES[mAnime[1]];
      if (!a) return json(res, 404, { status: false, message: 'Anime não encontrado.' });
      return json(res, 200, {
        status: true,
        anime_details: {
          anime_id: Number(a.id), anime_name: a.name, anime_cover_url: coverUrl('anime', a.id), anime_cape_url: bannerUrl(a.id),
          anime_banner_url: bannerUrl(a.id), anime_description: a.description, anime_genre: a.genres.join(', '),
          anime_date: `${a.year}-01-15`, anime_year: a.year, anime_rating: a.rating, anime_episodes: a.episodes,
          anime_parental_rating: '14', anime_release_day: 'Sexta', dub_available: a.dubbed ? 1 : 0,
        },
        anime_seasons: a.seasons.map((s) => ({ season_id: Number(s.id), season_name: s.name, season_dubbed: s.dubbed ? 1 : 0 })),
        favorited: state.favorites.has(a.id),
        liked: false,
        comments_count: 0,
      });
    }
    // Episódios e stream (API v3 oficial, usada pelo app Android e pelo Banana Ani).
    const mSeasonV3 = /^\/v3\/seasons\/(\d+)\/episodes$/.exec(p);
    if (mSeasonV3 && method === 'GET') {
      if (!acceptsDemoAuth(req.headers)) return json(res, 403, { status: false, message: 'Unauthorized.' });
      const sid = mSeasonV3[1];
      const season = SEASONS[sid];
      if (!season) return json(res, 404, { status: false, message: 'Temporada não encontrada.' });
      const order = String(query.get('order') || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';
      const limitRaw = Number(query.get('limit'));
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(25, Math.floor(limitRaw)) : 25;
      const offsetRaw = Number(query.get('offset'));
      const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;
      const asc = Object.values(EPISODES).filter((e) => e.seasonId === sid).sort((a, b) => a.number - b.number);
      const list = order === 'desc' ? [...asc].reverse() : asc;
      const episodes = list.slice(offset, offset + limit).map(episodeV3Raw);
      const anime = ANIMES[season.animeId];
      const seasonNumber = anime ? anime.seasons.findIndex((s) => String(s.id) === sid) + 1 : 1;
      return json(res, 200, {
        status: true,
        season: { type: 'season', id: Number(sid), number: seasonNumber, name: season.name },
        content: { type: 'anime', id: Number(season.animeId), name: anime ? anime.name : '' },
        order,
        pagination: { limit, offset, total: list.length, has_more: offset + episodes.length < list.length },
        episodes,
      });
    }
    const mStreamV3 = /^\/v3\/episodes\/(\d+)\/stream$/.exec(p);
    if (mStreamV3 && method === 'GET') {
      if (!acceptsDemoAuth(req.headers)) return json(res, 403, { status: false, message: 'Unauthorized.' });
      const ep = EPISODES[mStreamV3[1]];
      if (!ep) return json(res, 404, { status: false, message: 'Episódio não encontrado.' });
      return json(res, 200, streamPayload(ep));
    }
    // Rotas legadas (mantidas no mock para exercitar o fallback de compatibilidade).
    const mSeason = /^\/season\/(\d+)\/episodes$/.exec(p);
    if (mSeason && method === 'POST') {
      const sid = mSeason[1];
      if (!SEASONS[sid]) return json(res, 404, { status: false, message: 'Temporada não encontrada.' });
      const page = Number(body.page) || 0;
      const asc = Object.values(EPISODES).filter((e) => e.seasonId === sid).sort((a, b) => a.number - b.number);
      const list = String(body.order || 'ASC').toUpperCase() === 'DESC' ? [...asc].reverse() : asc;
      const raw = list.map(episodeRaw);
      return json(res, 200, { status: true, episodes: page === 0 ? raw : [], total: raw.length });
    }
    const mStream = /^\/v2\/anime\/episode\/(\d+)\/stream$/.exec(p);
    if (mStream && method === 'GET') {
      const ep = EPISODES[mStream[1]];
      if (!ep) return json(res, 404, { status: false, message: 'Episódio não encontrado.' });
      return json(res, 200, streamPayload(ep));
    }

    // Favoritos / histórico no servidor ---------------------------------------
    if (p === '/favoritesaction' && method === 'POST') {
      const id = String(body.animeid);
      if (!ANIMES[id]) return json(res, 200, { status: false, status_code: 0, message: 'Anime inválido.' });
      if (body.action === 'remove') state.favorites.delete(id);
      else state.favorites.add(id);
      return json(res, 200, { status: true, status_code: 4, message: 'ok' });
    }
    if (p === '/v2/user/favorites') {
      const page = Number(query.get('page')) || 0;
      if (page > 0) return json(res, 200, { status: true, items: [] });
      const items = [...state.favorites].map((id) => ANIMES[id]).filter(Boolean).map((a) => ({
        type: 'anime', anime_id: Number(a.id), anime_name: a.name, anime_cover_url: coverUrl('anime', a.id),
        anime_genre: a.genres, anime_year: a.year, rating: a.rating, thumbnail: coverUrl('anime', a.id),
      }));
      return json(res, 200, { status: true, items });
    }
    if (p === '/v2/anime/recents' && method === 'POST') {
      state.recentsPosts.push(body);
      return json(res, 200, { status: true });
    }

    return json(res, 404, { status: false, message: `Rota de teste não implementada: ${method} ${p}` });
  }

  // ------------------------------ Imagens SVG ------------------------------
  function handleImage(res, pathname) {
    const parts = pathname.split('/').filter(Boolean); // img, kind, file
    const kind = parts[1];
    const file = (parts[2] || '').replace(/\.svg$/, '');
    if (kind === 'cover') {
      const isManga = file.startsWith('m');
      const id = file.replace(/^[am]/, '');
      const obj = isManga ? MANGAS[id] : ANIMES[id];
      const title = obj ? obj.name : `Capa ${id}`;
      return send(res, 200, svgArt({ w: 400, h: 600, title, sub: obj ? (isManga ? obj.author : String(obj.year)) : '', seed: file, fontSize: 36 }), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    }
    if (kind === 'banner') {
      const id = file.replace(/^a/, '');
      const obj = ANIMES[id];
      return send(res, 200, svgArt({ w: 1280, h: 560, title: obj ? obj.name : `Banner ${id}`, sub: obj ? obj.genres.join(' • ') : '', seed: `banner-${file}`, fontSize: 78 }), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    }
    if (kind === 'thumb') {
      const ep = EPISODES[file];
      return send(res, 200, svgArt({ w: 640, h: 360, title: ep ? `Ep. ${ep.number} — ${ep.title}` : `Episódio ${file}`, sub: '', seed: `thumb-${file}`, fontSize: 34 }), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    }
    if (kind === 'cape') {
      const cat = CATEGORIES.find((c) => c.slug === file);
      return send(res, 200, svgArt({ w: 600, h: 240, title: cat ? cat.name : file, sub: '', seed: `cape-${file}`, fontSize: 46 }), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    }
    if (kind === 'manga-page') {
      const m = /^(\d+)-(\d+)$/.exec(file);
      const chapter = m ? Object.values(MANGA_CHAPTERS).flat().find((c) => String(c.id) === m[1]) : null;
      if (!chapter || !m) return json(res, 404, { message: 'Página não encontrada.' });
      const svg = mangaPageSvg(chapter.name, Number(m[2]), MANGA_PAGES);
      return send(res, 200, svg, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    }
    return json(res, 404, { message: 'Imagem não encontrada.' });
  }

  function handleMangaDexImage(res, pathname) {
    const parts = pathname.split('/').filter(Boolean); // data, hash, file
    const hash = parts[1];
    const file = (parts[2] || '').replace(/\.svg$/, '');
    const found = Object.values(MANGADEX_HASHES).includes(hash) || Object.prototype.hasOwnProperty.call(MANGADEX_TITLES, hash);
    if (!found) return json(res, 404, { message: 'Página não encontrada.' });
    const p = /^p(\d+)$/.exec(file);
    const page = p ? Number(p[1]) : 1;
    const title = MANGADEX_TITLES[hash] || 'Capítulo do MangaDex';
    const svg = mangaPageSvg(title, page, MANGA_PAGES);
    return send(res, 200, svg, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
  }

  function mangaPageSvg(title, page, total) {
    const panels = [
      '<rect x="34" y="34" width="732" height="330" rx="4" fill="#ffffff" stroke="#1b1c1f" stroke-width="3"/><circle cx="570" cy="170" r="82" fill="rgba(255,212,59,0.18)" stroke="#1b1c1f" stroke-width="3"/><path d="M80 320 L250 120 L360 250 L470 150 L720 320" fill="none" stroke="#1b1c1f" stroke-width="5"/>',
      '<rect x="34" y="380" width="350" height="380" rx="4" fill="#ffffff" stroke="#1b1c1f" stroke-width="3"/><path d="M70 700 C140 520 230 560 330 450" fill="none" stroke="#1b1c1f" stroke-width="6"/><circle cx="140" cy="470" r="38" fill="rgba(27,28,31,0.12)"/>',
      '<rect x="400" y="380" width="366" height="380" rx="4" fill="#ffffff" stroke="#1b1c1f" stroke-width="3"/><path d="M440 460 H720 M440 540 H690 M440 620 H710 M440 700 H620" stroke="#1b1c1f" stroke-width="4" stroke-linecap="round"/>',
      '<rect x="34" y="776" width="732" height="230" rx="4" fill="#ffffff" stroke="#1b1c1f" stroke-width="3"/><path d="M80 960 C260 820 420 980 720 840" fill="none" stroke="#1b1c1f" stroke-width="6"/>',
    ];
    const rotate = (page - 1) % panels.length;
    const order = [...panels.slice(rotate), ...panels.slice(0, rotate)];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200">
  <rect width="800" height="1200" fill="#f3f0e8"/>
  ${order.join('\n  ')}
  <text x="400" y="1086" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="32" fill="#16171a">${esc(title)}</text>
  <text x="400" y="1134" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="24" fill="#5a5d63">Página ${page} de ${total}</text>
</svg>`;
  }

  // ------------------------------ Arquivos de mídia -------------------------
  async function handleMedia(req, res, pathname) {
    state.mediaRequests.push(pathname);
    const delayMs = consumeDelay(pathname);
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (res.destroyed || res.writableEnded) return;
    if (consumeFail(pathname)) {
      return send(res, 500, 'falha simulada de mídia', { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    const rel = decodeURIComponent(pathname.replace(/^\/media\//, ''));
    const file = path.resolve(MEDIA_DIR, rel);
    if (!file.startsWith(path.resolve(MEDIA_DIR) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return send(res, 404, 'not found', { 'Content-Type': 'text/plain' });
    }
    const stat = fs.statSync(file);
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = {
      'Content-Type': type,
      'Access-Control-Allow-Origin': '*',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    };
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(range));
      let start = m && m[1] !== '' ? Number(m[1]) : 0;
      let end = m && m[2] !== '' ? Number(m[2]) : stat.size - 1;
      if (!m) { start = 0; end = stat.size - 1; }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stat.size) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` });
        return res.end();
      }
      end = Math.min(end, stat.size - 1);
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    if ((req.method || 'GET') === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(u.pathname);
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, HEAD',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-app, request-time, Range',
          'Access-Control-Max-Age': '600',
        });
        return res.end();
      }
      if (pathname.startsWith('/img/')) {
        if (consumeFail(pathname)) return send(res, 500, 'falha simulada de imagem', { 'Content-Type': 'text/plain; charset=utf-8' });
        return handleImage(res, pathname);
      }
      if (pathname.startsWith('/data/')) {
        if (consumeFail(pathname)) return json(res, 500, { message: 'Falha simulada pelo servidor de testes.' });
        return handleMangaDexImage(res, pathname);
      }
      if (pathname.startsWith('/media/')) return await handleMedia(req, res, pathname);
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method || '') ? await readBody(req) : {};
      return await handleApi(req, res, pathname, u.searchParams, body);
    } catch (err) {
      console.error('[mockApi] erro interno:', err);
      try { json(res, 500, { status: false, message: String(err && err.message || err) }); } catch { /* ignore */ }
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = server.address().port;
  base = `http://127.0.0.1:${port}`;

  return {
    url: base,
    port,
    state,
    /** Faz a próxima requisição cujo caminho comece com `prefix` responder HTTP 500. */
    failOnce(prefix, times = 1) { state.failOnce.set(prefix, times); },
    /** Adiciona um capítulo ao mangá em memória (e registra o hash quando for MangaDex). */
    addChapter(mangaId, chapter) {
      const id = String(mangaId);
      if (!MANGA_CHAPTERS[id]) MANGA_CHAPTERS[id] = [];
      MANGA_CHAPTERS[id].push(chapter);
      if (Number(chapter.source) === 2) registerMangaDexChapter(chapter);
      return chapter;
    },
    /** Adiciona uma temporada (e seus episódios) ao anime em memória, encadeando o "próximo". */
    addSeason(animeId, season, episodes = []) {
      const id = String(animeId);
      const a = ANIMES[id];
      if (!a) throw new Error(`Anime ${id} não existe no mock.`);
      const sid = String(season.id);
      if (SEASONS[sid]) throw new Error(`Temporada ${sid} já existe no mock.`);
      const entry = { id: sid, name: season.name || `T${a.seasons.length + 1}`, dubbed: !!season.dubbed };
      a.seasons.push(entry);
      SEASONS[sid] = { ...entry, animeId: id };
      const added = [];
      for (let i = 0; i < episodes.length; i += 1) {
        const raw = episodes[i];
        const eid = String(raw.id);
        if (EPISODES[eid]) throw new Error(`Episódio ${eid} já existe no mock.`);
        const full = {
          id: eid,
          animeId: id,
          seasonId: sid,
          number: raw.number ?? i + 1,
          title: raw.title || `Episódio ${raw.number ?? i + 1}`,
          minutes: raw.minutes ?? 24,
          kind: raw.kind || 'direct',
        };
        EPISODES[eid] = full;
        added.push(full);
      }
      for (let i = 0; i < added.length - 1; i += 1) NEXT[added[i].id] = added[i + 1].id;
      a.episodes = Object.values(EPISODES).filter((e) => e.animeId === id).length;
      return { season: SEASONS[sid], episodes: added };
    },
    /** Faz a mídia cujo caminho comece com `prefix` demorar `ms` antes de responder (para testes de cancelamento/progresso). */
    delay(prefix, ms, times = 1) { state.delays.push({ prefix, ms, left: times }); },
    /** Limpa contadores e estado mutável (favoritos, recents, requisições, falhas e atrasos). */
    reset() { state.favorites.clear(); state.recentsPosts.length = 0; state.requests.length = 0; state.mediaRequests.length = 0; state.failOnce.clear(); state.delays.length = 0; },
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections?.(); }),
  };
}

// Permite rodar o mock isoladamente para depuração: node tests/mockApi.mjs
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startMockApi().then((m) => {
    console.log(`Mock API do Banana Ani em ${m.url}`);
    console.log('Fixtures:', FIXTURES);
  });
}
