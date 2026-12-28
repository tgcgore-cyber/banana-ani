import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AppError } from '../../src/shared/types.ts';
import { generateRefreshToken } from '../../src/main/authV3.ts';
import { LiveProvider } from '../../src/main/liveProvider.ts';

const SESSION_ID = '22222222-2222-4222-8222-222222222222';

function makeDb(seed = {}) {
  const cache = new Map();
  for (const [key, value] of Object.entries(seed)) {
    cache.set(`live:${key}`, { payload: JSON.stringify(value), updatedAt: Date.now() });
  }
  return {
    cacheGet(kind, key) {
      return cache.get(`${kind}:${key}`) ?? null;
    },
    cacheSet(kind, key, value) {
      cache.set(`${kind}:${key}`, { payload: JSON.stringify(value), updatedAt: Date.now() });
    },
    getContentPref() {
      return {};
    },
    getAnimeIntro() {
      return undefined;
    },
  };
}

function newV3Provider(db = makeDb()) {
  const provider = new LiveProvider(db);
  provider.setAuthSession('access-1', {
    refreshToken: generateRefreshToken(),
    sessionId: SESSION_ID,
    expiresAt: Date.now() + 10 * 60 * 1000,
    version: 'v3',
  });
  return provider;
}

function newLegacyProvider(db = makeDb()) {
  const provider = new LiveProvider(db);
  provider.setAuthSession('token-legado', { version: 'legacy' });
  return provider;
}

async function withServer(handler, fn) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = raw;
    }
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const call = {
      method: req.method,
      path: parsedUrl.pathname,
      query: parsedUrl.searchParams,
      headers: req.headers,
      body,
    };
    calls.push(call);
    let out;
    try {
      out = await handler(call, calls);
    } catch (err) {
      out = { status: 500, body: { status: false, message: String(err && err.message ? err.message : err) } };
    }
    const status = out?.status ?? 200;
    const payload = out?.body === undefined ? '' : typeof out.body === 'string' ? out.body : JSON.stringify(out.body);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(payload);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const previous = process.env.BANANAANI_API_BASE;
  process.env.BANANAANI_API_BASE = url;
  try {
    return await fn({ url, calls });
  } finally {
    if (previous === undefined) delete process.env.BANANAANI_API_BASE;
    else process.env.BANANAANI_API_BASE = previous;
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }
}

test('LiveProvider.getEpisodes usa GET /v3/seasons/:id/episodes, pagina por offset/has_more e ordena', async () => {
  const EPS = Array.from({ length: 30 }, (_, i) => ({
    id: 3000 + i + 1,
    number: i + 1,
    name: `${i + 1}. Episódio ${i + 1}`,
    description: null,
    thumbnail: `https://cdn.exemplo.test/thumb/${i + 1}.jpg`,
    duration_minutes: 24,
    comments_count: 0,
    progress: null,
  }));
  await withServer(
    (call) => {
      assert.equal(call.method, 'GET');
      assert.equal(call.path, '/v3/seasons/31/episodes');
      assert.equal(call.headers.authorization, 'Bearer access-1');
      assert.equal(call.headers['x-app'], '1.4.3');
      assert.equal(call.headers['user-agent'], 'tomato-android');
      assert.ok(call.headers['request-time']);
      const order = call.query.get('order');
      const limit = Number(call.query.get('limit'));
      const offset = Number(call.query.get('offset'));
      assert.ok(order === 'asc' || order === 'desc');
      assert.equal(limit, 25);
      const list = order === 'desc' ? [...EPS].reverse() : EPS;
      const page = list.slice(offset, offset + limit);
      return {
        status: 200,
        body: {
          status: true,
          season: { type: 'season', id: 31, number: 1, name: 'T1' },
          content: { type: 'anime', id: 1011, name: 'Anime de teste' },
          order,
          pagination: { limit, offset, total: list.length, has_more: offset + page.length < list.length },
          episodes: page,
        },
      };
    },
    async ({ calls }) => {
      const provider = newV3Provider();
      const asc = await provider.getEpisodes('1011', '31', 'asc');
      assert.equal(asc.seasonId, '31');
      assert.equal(asc.total, 30);
      assert.equal(asc.episodes.length, 30);
      assert.equal(asc.episodes[0].id, '3001');
      assert.equal(asc.episodes[0].title, 'Episódio 1');
      assert.equal(asc.episodes[0].thumbnail, 'https://cdn.exemplo.test/thumb/1.jpg');
      assert.equal(asc.episodes[0].durationMinutes, 24);
      assert.equal(asc.episodes[29].id, '3030');

      const desc = await provider.getEpisodes('1011', '31', 'desc');
      assert.equal(desc.episodes.length, 30);
      assert.equal(desc.episodes[0].id, '3030');
      assert.equal(desc.episodes[29].id, '3001');
      assert.equal(desc.total, 30);

      assert.deepEqual(
        calls.map((c) => [c.path, c.query.get('order'), c.query.get('offset')]),
        [
          ['/v3/seasons/31/episodes', 'asc', '0'],
          ['/v3/seasons/31/episodes', 'asc', '25'],
          ['/v3/seasons/31/episodes', 'desc', '0'],
          ['/v3/seasons/31/episodes', 'desc', '25'],
        ],
      );
    },
  );
});

test('LiveProvider.getEpisodes não usa o endpoint legado em erros de sessão v3 (401/403/404/405)', async () => {
  let legacyCalls = 0;
  let v3Status = 403;
  await withServer(
    (call) => {
      if (call.path === '/v3/seasons/31/episodes') {
        return { status: v3Status, body: { status: false, message: 'erro simulado' } };
      }
      if (call.path === '/season/31/episodes' && call.method === 'POST') {
        legacyCalls += 1;
        return { status: 200, body: { status: true, total: 0, episodes: [] } };
      }
      return { status: 500, body: {} };
    },
    async ({ calls }) => {
      const expected = {
        401: 'AUTH',
        403: 'AUTH',
        404: 'NOT_FOUND',
        405: 'METHOD_NOT_ALLOWED',
      };
      for (const [status, code] of Object.entries(expected)) {
        v3Status = Number(status);
        calls.length = 0;
        const provider = new LiveProvider(makeDb());
        provider.setAuthSession('access-1', { version: 'v3' });
        await assert.rejects(
          () => provider.getEpisodes('1011', '31', 'asc'),
          (err) => err instanceof AppError && err.code === code && err.status === Number(status),
        );
        assert.equal(legacyCalls, 0);
        assert.deepEqual(calls.map((c) => c.path), ['/v3/seasons/31/episodes']);
      }
    },
  );
});

test('LiveProvider.getEpisodes tenta v3 e usa o endpoint legado em sessão antiga (só token)', async () => {
  await withServer(
    (call) => {
      if (call.path === '/v3/seasons/31/episodes') {
        return { status: 403, body: { status: false, message: 'Unauthorized.' } };
      }
      if (call.path === '/season/31/episodes' && call.method === 'POST') {
        assert.equal(call.headers.authorization, 'Bearer token-legado');
        assert.equal(call.body.token, 'token-legado');
        return {
          status: 200,
          body: {
            status: true,
            total: 2,
            episodes: [
              { ep_id: 2183, ep_anime_id: 1011, ep_number: 1, ep_name: '1. Piloto' },
              { ep_id: 2184, ep_anime_id: 1011, ep_number: 2, ep_name: '2. Segundo' },
            ],
          },
        };
      }
      return { status: 500, body: {} };
    },
    async ({ calls }) => {
      const provider = newLegacyProvider();
      const r = await provider.getEpisodes('1011', '31', 'asc');
      assert.deepEqual(r.episodes.map((e) => e.id), ['2183', '2184']);
      assert.deepEqual(r.episodes.map((e) => e.title), ['Piloto', 'Segundo']);
      assert.deepEqual(calls.map((c) => c.path), ['/v3/seasons/31/episodes', '/season/31/episodes']);
    },
  );
});

test('LiveProvider.getStream usa GET /v3/episodes/:id/stream e mantém qualidades e próximo episódio', async () => {
  const db = makeDb({
    'anime_meta:v2:1011': {
      title: 'Kobayashi-san',
      cover: 'https://cdn.exemplo.test/capa.jpg',
      seasons: [{ id: '31', name: 'T1. Legendado', dubbed: false }],
    },
    'flat:v2:1011': [
      {
        seasonId: '31',
        episodes: [
          {
            id: '2183',
            animeId: '1011',
            seasonId: '31',
            number: 1,
            numberLabel: '1',
            title: 'A empregada',
            thumbnail: 'https://cdn.exemplo.test/2183.jpg',
            durationMinutes: 23,
            dubbed: false,
          },
          {
            id: '2184',
            animeId: '1011',
            seasonId: '31',
            number: 2,
            numberLabel: '2',
            title: 'Segundo dragão',
            thumbnail: 'https://cdn.exemplo.test/2184.jpg',
            durationMinutes: 23,
            dubbed: false,
          },
        ],
      },
    ],
  });
  const streamBody = {
    status: true,
    streams: {
      shd: 'https://cdn.exemplo.test/hls/2183/480.m3u8',
      mhd: 'https://cdn.exemplo.test/hls/2183/720.m3u8',
      fhd: 'https://cdn.exemplo.test/hls/2183/1080.m3u8',
    },
    episodeType: 4,
    episodeAnimeID: 1011,
    episodeNumber: 1,
    episodeName: '1. A empregada mais forte',
    episodeHasNext: true,
    nextEpisodeID: 2184,
    nextEpisodeTitle: 'Segundo dragão',
    nextEpisodeData: {
      episodeID: 2184,
      episodeName: '2. Segundo dragão',
      episodeThumbnail: 'https://cdn.exemplo.test/2184.jpg',
    },
    showInterstitial: true,
    interstitialCooldownSeconds: 2400,
    customInterstitial: false,
    cast: {},
  };
  await withServer(
    (call) => {
      assert.equal(call.method, 'GET');
      assert.equal(call.path, '/v3/episodes/2183/stream');
      assert.equal(call.headers.authorization, 'Bearer access-1');
      return { status: 200, body: streamBody };
    },
    async ({ calls }) => {
      const provider = newV3Provider(db);
      const info = await provider.getStream('1011', '2183');
      assert.equal(info.episodeId, '2183');
      assert.equal(info.animeId, '1011');
      assert.equal(info.animeTitle, 'Kobayashi-san');
      assert.equal(info.animeCover, 'https://cdn.exemplo.test/capa.jpg');
      assert.equal(info.seasonId, '31');
      assert.equal(info.seasonName, 'T1. Legendado');
      assert.equal(info.episodeNumber, '1');
      assert.equal(info.episodeTitle, 'A empregada');
      assert.equal(info.episodeThumbnail, 'https://cdn.exemplo.test/2183.jpg');
      assert.deepEqual(
        info.qualities.map((q) => [q.id, q.label, q.height, q.url]),
        [
          ['fhd', '1080p', 1080, 'https://cdn.exemplo.test/hls/2183/1080.m3u8'],
          ['mhd', '720p', 720, 'https://cdn.exemplo.test/hls/2183/720.m3u8'],
          ['shd', '480p', 480, 'https://cdn.exemplo.test/hls/2183/480.m3u8'],
        ],
      );
      assert.equal(info.unavailable, undefined);
      assert.equal(info.nextEpisode?.id, '2184');
      assert.equal(info.nextEpisode?.number, 2);
      assert.equal(info.nextEpisode?.title, 'Segundo dragão');
      assert.equal(info.previousEpisode, null);
      assert.deepEqual(calls.map((c) => c.path), ['/v3/episodes/2183/stream']);
    },
  );
});

function streamSeedDb() {
  return makeDb({
    'anime_meta:v2:1011': {
      title: 'Anime',
      cover: '',
      seasons: [{ id: '31', name: 'T1', dubbed: false }],
    },
    'flat:v2:1011': [
      {
        seasonId: '31',
        episodes: [
          {
            id: '2183',
            animeId: '1011',
            seasonId: '31',
            number: 1,
            numberLabel: '1',
            title: 'Piloto',
            thumbnail: 'https://cdn.exemplo.test/2183.jpg',
            durationMinutes: 23,
            dubbed: false,
          },
        ],
      },
    ],
  });
}

test('LiveProvider.getStream não mascara 403 v3 e usa fallback legado em sessão antiga', async () => {
  const streamPayload = {
    status: true,
    streams: { fhd: null, mhd: 'https://cdn.exemplo.test/ep1.mp4', shd: null },
    episodeAnimeID: 1011,
    episodeNumber: 1,
    episodeName: '1. Piloto',
    episodeHasNext: false,
    nextEpisodeData: null,
  };
  let legacyCalls = 0;
  await withServer(
    (call) => {
      if (call.path === '/v3/episodes/2183/stream') {
        return { status: 403, body: { status: false, message: 'Unauthorized.' } };
      }
      if (call.path === '/v2/anime/episode/2183/stream') {
        legacyCalls += 1;
        return { status: 200, body: streamPayload };
      }
      return { status: 500, body: {} };
    },
    async ({ calls }) => {
      const v3 = newV3Provider(streamSeedDb());
      await assert.rejects(
        () => v3.getStream('1011', '2183'),
        (err) => err instanceof AppError && err.code === 'AUTH' && err.status === 403,
      );
      assert.equal(legacyCalls, 0);
      assert.deepEqual(calls.map((c) => c.path), ['/v3/episodes/2183/stream']);

      calls.length = 0;
      const legacy = newLegacyProvider(streamSeedDb());
      const info = await legacy.getStream('1011', '2183');
      assert.equal(legacyCalls, 1);
      assert.equal(info.qualities.length, 1);
      assert.equal(info.qualities[0].id, 'mhd');
      assert.equal(info.unavailable, undefined);
      assert.deepEqual(calls.map((c) => c.path), ['/v3/episodes/2183/stream', '/v2/anime/episode/2183/stream']);
    },
  );
});

test('LiveProvider.getStream renova o token v3 em 401 e repete o endpoint v3', async () => {
  const refreshToken = generateRefreshToken();
  const db = streamSeedDb();
  await withServer(
    (call) => {
      if (call.path === '/v3/auth/refresh') {
        assert.equal(call.method, 'POST');
        assert.equal(call.body.refresh_token, refreshToken);
        assert.equal(call.body.access_token, 'access-1');
        return { status: 200, body: { status: true, access_token: 'access-2', expires_in: 1800 } };
      }
      if (call.path === '/v3/episodes/2183/stream') {
        if (call.headers.authorization !== 'Bearer access-2') {
          return { status: 401, body: { status: false, error: { code: 'invalid_access_token', message: 'Invalid access token.' } } };
        }
        return {
          status: 200,
          body: {
            status: true,
            streams: { mhd: 'https://cdn.exemplo.test/ep1.mp4' },
            episodeAnimeID: 1011,
            episodeNumber: 1,
            episodeName: '1. Piloto',
            episodeHasNext: false,
          },
        };
      }
      return { status: 404, body: {} };
    },
    async ({ calls }) => {
      const provider = new LiveProvider(db);
      provider.setAuthSession('access-1', {
        refreshToken,
        sessionId: SESSION_ID,
        expiresAt: Date.now() + 10 * 60 * 1000,
        version: 'v3',
      });
      const info = await provider.getStream('1011', '2183');
      assert.equal(info.qualities.length, 1);
      assert.equal(provider.token, 'access-2');
      assert.deepEqual(
        calls.map((c) => c.path),
        ['/v3/episodes/2183/stream', '/v3/auth/refresh', '/v3/episodes/2183/stream'],
      );
    },
  );
});
