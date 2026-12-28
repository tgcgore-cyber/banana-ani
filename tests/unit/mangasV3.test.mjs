import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AppError } from '../../src/shared/types.ts';
import { LiveProvider } from '../../src/main/liveProvider.ts';

function makeDb(seed = {}) {
  const cache = new Map();
  for (const [key, value] of Object.entries(seed)) {
    cache.set(`live:${key}`, { payload: JSON.stringify(value), updatedAt: Date.now() });
  }
  return {
    cache,
    cacheGet(kind, key) {
      return cache.get(`${kind}:${key}`) ?? null;
    },
    cacheSet(kind, key, value) {
      cache.set(`${kind}:${key}`, { payload: JSON.stringify(value), updatedAt: Date.now() });
    },
  };
}

function newV3Provider(db = makeDb()) {
  const provider = new LiveProvider(db);
  provider.setAuthSession('access-1', { version: 'v3' });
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
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const call = {
      method: req.method,
      path: parsedUrl.pathname,
      query: parsedUrl.searchParams,
      headers: req.headers,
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
  const previous = process.env.BANANAANI_API_BASE;
  process.env.BANANAANI_API_BASE = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn({ calls });
  } finally {
    if (previous === undefined) delete process.env.BANANAANI_API_BASE;
    else process.env.BANANAANI_API_BASE = previous;
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }
}

function chapterV3Raw(c) {
  return {
    id: c.id,
    name: c.name,
    number: c.number,
    date: c.date ?? null,
    comments_count: c.comments_count ?? 0,
    source: c.source,
    source_url: c.source_url ?? '',
  };
}

function paginate(chapters, order, offset, limit) {
  const asc = chapters
    .map((chapter, index) => ({ chapter, index }))
    .sort((a, b) => Number(a.chapter.number) - Number(b.chapter.number) || a.index - b.index)
    .map((entry) => entry.chapter);
  const ordered = order === 'desc' ? [...asc].reverse() : asc;
  const page = ordered.slice(offset, offset + limit);
  return {
    page,
    total: ordered.length,
    hasMore: offset + page.length < ordered.length,
  };
}

test('LiveProvider.getMangaChapters usa GET /v3/mangas/:id/chapters, pagina em asc e normaliza/ordena', async () => {
  const chapters = Array.from({ length: 205 }, (_, i) => ({
    id: 7000 + i + 1,
    name: i === 0 ? 'Capítulo 1 — Início' : `Capítulo ${i + 1} — Extra`,
    number: i + 1,
    date: i === 0 ? '2026-01-15' : null,
    comments_count: i,
    source: i === 0 ? 2 : 4,
    source_url:
      i === 0
        ? 'https://mangadex.org/chapter/11111111-1111-4111-8111-111111111111'
        : '',
  }));
  let legacyCalls = 0;
  await withServer(
    (call) => {
      if (call.path === '/manga/chapters/query/501' || call.path.startsWith('/manga/chapters/query/')) {
        legacyCalls += 1;
        return { status: 500, body: {} };
      }
      assert.equal(call.method, 'GET');
      assert.equal(call.path, '/v3/mangas/501/chapters');
      assert.equal(call.headers.authorization, 'Bearer access-1');
      assert.equal(call.headers['x-app'], '1.4.3');
      assert.equal(call.headers['user-agent'], 'tomato-android');
      assert.ok(call.headers['request-time']);
      const order = call.query.get('order');
      const limit = Number(call.query.get('limit'));
      const offset = Number(call.query.get('offset'));
      assert.equal(order, 'asc');
      assert.equal(limit, 100);
      const { page, total, hasMore } = paginate(chapters, order, offset, limit);
      return {
        status: 200,
        body: {
          status: true,
          order,
          pagination: { total, has_more: hasMore, limit, offset },
          chapters: page.map(chapterV3Raw),
        },
      };
    },
    async ({ calls }) => {
      const db = makeDb({
        'manga_chapters:v1:501': [
          { id: 'antigo', title: 'Capítulo antigo', number: 1, source: 4, sourceName: 'Tomato Animes', url: 'antigo' },
        ],
      });
      const provider = newV3Provider(db);
      const result = await provider.getMangaChapters('501');
      assert.equal(legacyCalls, 0);
      assert.equal(result.length, 205);
      assert.equal(result[0].id, '7001');
      assert.equal(result[0].title, 'Capítulo 1 — Início');
      assert.equal(result[0].number, '1');
      assert.equal(result[0].date, '2026-01-15');
      assert.equal(result[0].source, 2);
      assert.equal(result[0].sourceName, 'MangaDex');
      assert.equal(result[0].sourceUrl, 'https://mangadex.org/chapter/11111111-1111-4111-8111-111111111111');
      assert.equal(result[0].url, '11111111-1111-4111-8111-111111111111');
      assert.equal(result[1].source, 4);
      assert.equal(result[1].sourceName, 'Tomato Animes');
      assert.equal(result[1].url, '7002');
      assert.deepEqual(result.map((c) => Number(c.number)), Array.from({ length: 205 }, (_, i) => i + 1));
      assert.equal(result[204].id, '7205');
      assert.deepEqual(
        calls.map((c) => [c.query.get('order'), c.query.get('offset'), c.query.get('limit')]),
        [
          ['asc', '0', '100'],
          ['asc', '100', '100'],
          ['asc', '200', '100'],
        ],
      );
      assert.ok(db.cache.has('live:manga_chapters:v2:501'));
      assert.ok(!db.cache.get('live:manga_chapters:v2:501').payload.includes('antigo'));

      const cached = await provider.getMangaChapters('501');
      assert.equal(cached.length, 205);
      assert.equal(calls.length, 3);
    },
  );
});

test('LiveProvider.getMangaChapters completa com order=desc até o limite de offset 1000 quando asc ainda tem has_more', async () => {
  const chapters = Array.from({ length: 1210 }, (_, i) => ({
    id: 8000 + i + 1,
    name: `Capítulo ${i + 1}`,
    number: i + 1,
    source: 4,
    source_url: '',
  }));
  await withServer(
    (call) => {
      assert.equal(call.method, 'GET');
      assert.equal(call.path, '/v3/mangas/501/chapters');
      assert.equal(call.headers.authorization, 'Bearer access-1');
      const order = call.query.get('order');
      const limit = Number(call.query.get('limit'));
      const offset = Number(call.query.get('offset'));
      assert.ok(order === 'asc' || order === 'desc');
      assert.equal(limit, 100);
      const { page, total, hasMore } = paginate(chapters, order, offset, limit);
      return {
        status: 200,
        body: {
          status: true,
          order,
          pagination: { total, has_more: hasMore, limit, offset },
          chapters: page.map(chapterV3Raw),
        },
      };
    },
    async ({ calls }) => {
      const provider = newV3Provider();
      const result = await provider.getMangaChapters('501');
      assert.equal(result.length, 1210);
      assert.equal(new Set(result.map((c) => c.id)).size, 1210);
      assert.equal(result[0].id, '8001');
      assert.equal(result[1209].id, '9210');
      assert.deepEqual(result.map((c) => Number(c.number)), Array.from({ length: 1210 }, (_, i) => i + 1));
      const expectedCalls = [
        ...Array.from({ length: 11 }, (_, i) => ['asc', String(i * 100)]),
        ['desc', '0'],
        ['desc', '100'],
      ];
      assert.deepEqual(
        calls.map((c) => [c.query.get('order'), c.query.get('offset')]),
        expectedCalls,
      );
    },
  );
});

test('LiveProvider.getMangaChapters não usa o endpoint legado em erros de sessão v3 (401/403/404/405/500)', async () => {
  let legacyCalls = 0;
  let v3Status = 403;
  await withServer(
    (call) => {
      if (call.path === '/v3/mangas/501/chapters') {
        return { status: v3Status, body: { status: false, message: 'erro simulado' } };
      }
      if (call.path === '/manga/chapters/query/501') {
        legacyCalls += 1;
        return { status: 200, body: { status: true, data: [] } };
      }
      return { status: 500, body: {} };
    },
    async ({ calls }) => {
      const expected = {
        401: 'AUTH',
        403: 'AUTH',
        404: 'NOT_FOUND',
        405: 'METHOD_NOT_ALLOWED',
        500: 'SERVER',
      };
      for (const [status, code] of Object.entries(expected)) {
        v3Status = Number(status);
        calls.length = 0;
        const provider = newV3Provider();
        await assert.rejects(
          () => provider.getMangaChapters('501'),
          (err) => err instanceof AppError && err.code === code && err.status === Number(status),
        );
        assert.equal(legacyCalls, 0);
        assert.deepEqual(calls.map((c) => c.path), ['/v3/mangas/501/chapters']);
      }
    },
  );
});

test('LiveProvider.getMangaChapters trata status:false da API v3 sem cair no legado em sessão v3', async () => {
  let legacyCalls = 0;
  let response = null;
  await withServer(
    (call) => {
      if (call.path === '/v3/mangas/501/chapters') return { status: 200, body: response };
      if (call.path === '/manga/chapters/query/501') {
        legacyCalls += 1;
        return { status: 200, body: { status: true, data: [] } };
      }
      return { status: 500, body: {} };
    },
    async ({ calls }) => {
      response = { status: false, status_code: 403, message: 'Sessão inválida.' };
      await assert.rejects(
        () => newV3Provider().getMangaChapters('501'),
        (err) => err instanceof AppError && err.code === 'AUTH' && err.status === 403,
      );

      response = { status: false, error: { code: 'forbidden', message: 'Acesso negado.', status: 403 } };
      await assert.rejects(
        () => newV3Provider().getMangaChapters('501'),
        (err) => err instanceof AppError && err.code === 'AUTH' && err.status === 403,
      );

      response = { status: false, status_code: 404, message: 'Mangá não encontrado.' };
      await assert.rejects(
        () => newV3Provider().getMangaChapters('501'),
        (err) => err instanceof AppError && err.code === 'NOT_FOUND' && err.status === 404,
      );

      response = { status: false, message: 'Falha ao listar capítulos.' };
      await assert.rejects(
        () => newV3Provider().getMangaChapters('501'),
        (err) => err instanceof AppError && err.code === 'CHAPTERS' && err.message === 'Falha ao listar capítulos.',
      );

      assert.equal(legacyCalls, 0);
      assert.ok(calls.every((c) => c.path === '/v3/mangas/501/chapters'));
    },
  );
});

test('LiveProvider.getMangaChapters usa o endpoint legado em sessão antiga quando v3 recusa o token', async () => {
  await withServer(
    (call) => {
      if (call.path === '/v3/mangas/501/chapters') {
        return { status: 403, body: { status: false, message: 'Unauthorized.' } };
      }
      if (call.path === '/manga/chapters/query/501') {
        assert.equal(call.method, 'GET');
        assert.equal(call.headers.authorization, 'Bearer token-legado');
        assert.equal(call.headers['user-agent'], 'tomato-android');
        return {
          status: 200,
          body: {
            status: true,
            data: [
              { id: 5102, name: 'Capítulo 2 — Depois', number: 2, source: 4, source_url: '' },
              { id: 5101, name: 'Capítulo 1 — Antes', number: 1, source: 4, source_url: '' },
            ],
          },
        };
      }
      return { status: 500, body: {} };
    },
    async ({ calls }) => {
      const provider = newLegacyProvider();
      const result = await provider.getMangaChapters('501');
      assert.deepEqual(result.map((c) => c.id), ['5101', '5102']);
      assert.deepEqual(result.map((c) => c.title), ['Capítulo 1 — Antes', 'Capítulo 2 — Depois']);
      assert.deepEqual(calls.map((c) => c.path), ['/v3/mangas/501/chapters', '/manga/chapters/query/501']);
      assert.equal(calls[0].query.get('order'), 'asc');
      assert.equal(calls[0].query.get('limit'), '100');
      assert.equal(calls[0].query.get('offset'), '0');
    },
  );
});
