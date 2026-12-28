import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AppError } from '../../src/shared/types.ts';
import {
  AUTH_V3_ACCEPT_LANGUAGE,
  AUTH_V3_DEVICE_MODEL,
  AUTH_V3_USER_AGENT,
  generateRefreshToken,
  isCanonicalRefreshToken,
  mapAuthV3HttpError,
  parseAuthV3Refresh,
  parseAuthV3Session,
  parseAuthV3SessionAccount,
} from '../../src/main/authV3.ts';
import { LiveProvider } from '../../src/main/liveProvider.ts';

const UUID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const ACCOUNT = {
  uuid: UUID,
  user_name: 'Testador',
  user_email: 'teste@exemplo.test',
  bio: 'Conta de teste',
  user_profile_picture: '/avatar.png',
};
const AUTH_OK = {
  status: true,
  access_token: 'access-1',
  expires_in: 1800,
  session_id: SESSION_ID,
  account: ACCOUNT,
};

test('generateRefreshToken gera tokens canônicos de 43 caracteres e únicos', () => {
  const seen = new Set();
  for (let i = 0; i < 50; i += 1) {
    const token = generateRefreshToken();
    assert.equal(token.length, 43);
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(token.includes('='), false);
    assert.ok(isCanonicalRefreshToken(token), `token fora do formato canônico: ${token}`);
    assert.equal(seen.has(token), false);
    seen.add(token);
  }
  assert.equal(isCanonicalRefreshToken('A'.repeat(43)), true);
  assert.equal(isCanonicalRefreshToken('B'.repeat(43)), false);
  assert.equal(isCanonicalRefreshToken('A'.repeat(42)), false);
  assert.equal(isCanonicalRefreshToken('A'.repeat(44)), false);
  assert.equal(isCanonicalRefreshToken(''), false);
  assert.equal(isCanonicalRefreshToken(null), false);
});

test('parseAuthV3Session valida o contrato de login/cadastro', () => {
  const rt = 'A'.repeat(43);
  const parsed = parseAuthV3Session(AUTH_OK, rt, 1000);
  assert.ok(parsed);
  assert.equal(parsed.accessToken, 'access-1');
  assert.equal(parsed.refreshToken, rt);
  assert.equal(parsed.sessionId, SESSION_ID);
  assert.equal(parsed.expiresIn, 1800);
  assert.equal(parsed.expiresAt, 1000 + 1800 * 1000);
  assert.deepEqual(parsed.account, ACCOUNT);

  assert.equal(parseAuthV3Session({ ...AUTH_OK, access_token: '' }, rt), null);
  assert.equal(parseAuthV3Session({ ...AUTH_OK, expires_in: 0 }, rt), null);
  assert.equal(parseAuthV3Session({ ...AUTH_OK, expires_in: -5 }, rt), null);
  assert.equal(parseAuthV3Session({ ...AUTH_OK, session_id: '' }, rt), null);
  assert.equal(parseAuthV3Session({ ...AUTH_OK, account: { ...ACCOUNT, uuid: '' } }, rt), null);
  assert.equal(parseAuthV3Session({ ...AUTH_OK, account: null }, rt), null);
  assert.equal(parseAuthV3Session({ ...AUTH_OK, status: false }, rt), null);
  assert.equal(parseAuthV3Session(AUTH_OK, 'B'.repeat(43)), null);
});

test('parseAuthV3Refresh e parseAuthV3SessionAccount validam as respostas de renovação/sessão', () => {
  const refreshed = parseAuthV3Refresh({ status: true, access_token: 'access-2', expires_in: 900 }, 5000);
  assert.deepEqual(refreshed, { accessToken: 'access-2', expiresIn: 900, expiresAt: 5000 + 900 * 1000 });
  assert.equal(parseAuthV3Refresh({ status: true, access_token: '', expires_in: 900 }), null);
  assert.equal(parseAuthV3Refresh({ status: true, access_token: 'x', expires_in: 0 }), null);
  assert.equal(parseAuthV3Refresh({ status: false, access_token: 'x', expires_in: 900 }), null);

  assert.deepEqual(parseAuthV3SessionAccount({ status: true, account: ACCOUNT }), ACCOUNT);
  assert.deepEqual(parseAuthV3SessionAccount(ACCOUNT), ACCOUNT);
  assert.equal(parseAuthV3SessionAccount({ status: false, account: ACCOUNT }), null);
  assert.equal(parseAuthV3SessionAccount({ status: false, error: { code: 'invalid_access_token' } }), null);
  assert.equal(parseAuthV3SessionAccount({ account: { user_name: 'sem uuid' } }), null);
  assert.equal(parseAuthV3SessionAccount(null), null);
});

test('mapAuthV3HttpError traduz códigos e status do envelope v3', () => {
  const mapped = (op, status, body) => {
    const err = mapAuthV3HttpError(op, status, body);
    assert.ok(err instanceof AppError);
    return err;
  };

  const captcha = mapped('login', 422, { status: false, error: { code: 'captcha_failed', message: 'hCaptcha validation failed.' } });
  assert.equal(captcha.code, 'CAPTCHA');
  assert.match(captcha.message, /hCaptcha/);

  const creds = mapped('login', 401, { status: false, error: { code: 'invalid_credentials', message: 'Invalid email or password.' } });
  assert.equal(creds.code, 'INVALID_CREDENTIALS');
  assert.match(creds.message, /E-mail ou senha inválidos/);

  const exists = mapped('register', 409, { status: false, error: { code: 'account_exists', message: 'Account exists.' } });
  assert.equal(exists.code, 'EMAIL_EXISTS');
  assert.match(exists.message, /já está cadastrado/);

  const invalid = mapped('register', 400, { status: false, error: { code: 'validation_error', message: 'Invalid data.' } });
  assert.equal(invalid.code, 'INVALID_DATA');

  assert.equal(mapped('register', 403, { status: false, error: { code: 'forbidden' } }).code, 'REGISTER');
  assert.equal(mapped('login', 429, { status: false, error: { code: 'rate_limited' } }).code, 'RATE_LIMIT');
  assert.equal(mapped('login', 429, {}).code, 'RATE_LIMIT');
  assert.equal(mapped('login', 500, {}).code, 'SERVER');
  assert.equal(mapped('login', 401, { error: { code: 'invalid_refresh_token' } }).code, 'AUTH_RETRY');
  assert.equal(mapped('refresh', 401, { error: { code: 'invalid_refresh_token' } }).code, 'AUTH');
  assert.equal(mapped('refresh', 401, { error: { code: 'session_revoked' } }).code, 'AUTH');
  assert.equal(mapped('refresh', 403, {}).code, 'FORBIDDEN');
  assert.equal(mapped('session', 401, { error: { code: 'invalid_access_token' } }).code, 'ACCESS_TOKEN_INVALID');
  assert.equal(mapped('session', 401, { error: { code: 'account_deleted' } }).code, 'AUTH');
  assert.equal(mapped('refresh', 503, {}).code, 'SERVER');
  assert.equal(mapped('refresh', 401, { error: { code: 'session_revoked' } }).message, 'Sua sessão foi encerrada. Entre novamente para continuar.');

  const banned = mapped('login', 403, {
    status: false,
    error: { code: 'forbidden', details: { account: { user_isbanned: 1 } } },
  });
  assert.equal(banned.code, 'BANNED');
  assert.match(banned.message, /banida/);
});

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
    const call = { method: req.method, path: parsedUrl.pathname, headers: req.headers, body };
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

const newProvider = () => new LiveProvider({});

test('LiveProvider.login envia o payload v3 com refresh_token canônico e devolve a sessão/perfil', async () => {
  await withServer(
    (call) => {
      assert.equal(call.method, 'POST');
      assert.equal(call.path, '/v3/auth/login');
      assert.equal(call.headers['user-agent'], AUTH_V3_USER_AGENT);
      assert.equal(call.headers['accept-language'], AUTH_V3_ACCEPT_LANGUAGE);
      assert.match(String(call.headers['content-type']), /application\/json/);
      assert.equal(call.headers['x-app'], undefined);
      assert.equal(call.headers.authorization, undefined);
      assert.equal(call.body.email, 'teste@exemplo.test');
      assert.equal(call.body.password, 'senha123');
      assert.equal(call.body.verification, 'captcha-token');
      assert.equal(call.body.device_model, AUTH_V3_DEVICE_MODEL);
      assert.ok(call.body.fingerprint);
      assert.ok(isCanonicalRefreshToken(call.body.refresh_token));
      return { status: 200, body: AUTH_OK };
    },
    async ({ calls }) => {
      const provider = newProvider();
      const before = Date.now();
      const r = await provider.login('teste@exemplo.test', 'senha123', 'captcha-token');
      assert.equal(calls.length, 1);
      assert.equal(r.token, 'access-1');
      assert.equal(r.refreshToken, calls[0].body.refresh_token);
      assert.equal(r.sessionId, SESSION_ID);
      assert.ok(r.expiresAt >= before + 1800 * 1000 && r.expiresAt <= Date.now() + 1800 * 1000);
      assert.deepEqual(r.profile, {
        id: UUID,
        name: 'Testador',
        email: 'teste@exemplo.test',
        avatar: 'https://cdn.tomatoanimes.com/avatar.png',
        bio: 'Conta de teste',
      });
    },
  );
});

test('LiveProvider.register envia username e trata cadastro com sucesso e e-mail existente', async () => {
  const rtSeen = [];
  await withServer(
    (call) => {
      if (call.body.email === 'existente@exemplo.test') {
        return { status: 409, body: { status: false, error: { code: 'account_exists', message: 'Account exists.' } } };
      }
      rtSeen.push(call.body.refresh_token);
      assert.equal(call.path, '/v3/auth/register');
      assert.equal(call.body.username, 'NovoUsuario');
      assert.equal(call.body.device_model, AUTH_V3_DEVICE_MODEL);
      return { status: 201, body: AUTH_OK };
    },
    async () => {
      const provider = newProvider();
      const r = await provider.register('NovoUsuario', 'teste@exemplo.test', 'senha123', 'captcha-token');
      assert.equal(r.token, 'access-1');
      assert.equal(r.refreshToken, rtSeen[0]);
      assert.ok(isCanonicalRefreshToken(rtSeen[0]));

      await assert.rejects(
        () => provider.register('Outro', 'existente@exemplo.test', 'senha123', 'captcha-token'),
        (err) => err instanceof AppError && err.code === 'EMAIL_EXISTS' && /já está cadastrado/.test(err.message),
      );
    },
  );
});

test('LiveProvider.login propaga erro de captcha e repete uma vez com outro refresh_token se o servidor recusá-lo', async () => {
  let loginCalls = 0;
  const tokens = [];
  await withServer(
    (call) => {
      if (call.body.verification === 'captcha-errado') {
        return { status: 422, body: { status: false, error: { code: 'captcha_failed', message: 'hCaptcha validation failed.' } } };
      }
      loginCalls += 1;
      tokens.push(call.body.refresh_token);
      if (loginCalls === 1) {
        return { status: 401, body: { status: false, error: { code: 'invalid_refresh_token', message: 'Invalid refresh token.' } } };
      }
      return { status: 200, body: AUTH_OK };
    },
    async () => {
      const provider = newProvider();
      await assert.rejects(
        () => provider.login('teste@exemplo.test', 'senha123', 'captcha-errado'),
        (err) => err instanceof AppError && err.code === 'CAPTCHA',
      );
      const ok = await provider.login('teste@exemplo.test', 'senha123', 'captcha-ok');
      assert.equal(ok.token, 'access-1');
      assert.equal(loginCalls, 2);
      assert.equal(tokens.length, 2);
      assert.ok(isCanonicalRefreshToken(tokens[0]));
      assert.ok(isCanonicalRefreshToken(tokens[1]));
      assert.notEqual(tokens[0], tokens[1]);
    },
  );
});

test('LiveProvider.validateSession valida v3 via /v3/auth/session e renova via /v3/auth/refresh quando expirado', async () => {
  const refreshToken = generateRefreshToken();
  const updates = [];
  await withServer(
    (call) => {
      if (call.path === '/v3/auth/session') {
        if (call.headers.authorization === 'Bearer access-1' || call.headers.authorization === 'Bearer access-2') {
          return { status: 200, body: { status: true, account: ACCOUNT } };
        }
        return { status: 401, body: { status: false, error: { code: 'invalid_access_token', message: 'Invalid access token.' } } };
      }
      if (call.path === '/v3/auth/refresh') {
        assert.equal(call.method, 'POST');
        assert.equal(call.headers.authorization, undefined);
        assert.equal(call.body.refresh_token, refreshToken);
        assert.equal(call.body.access_token, 'access-1');
        assert.equal(call.body.device_model, AUTH_V3_DEVICE_MODEL);
        return { status: 200, body: { status: true, access_token: 'access-2', expires_in: 1800 } };
      }
      return { status: 404, body: {} };
    },
    async ({ calls }) => {
      const provider = newProvider();
      provider.onAuthUpdated = (a) => updates.push(a);
      // Sessão ainda válida: só consulta /v3/auth/session.
      provider.setAuthSession('access-1', {
        refreshToken,
        sessionId: SESSION_ID,
        expiresAt: Date.now() + 10 * 60 * 1000,
        version: 'v3',
      });
      const valid = await provider.validateSession();
      assert.equal(valid.valid, true);
      assert.equal(valid.profile.name, 'Testador');
      assert.equal(calls.filter((c) => c.path === '/v3/auth/refresh').length, 0);

      // Token expirado: renova direto antes de consultar a sessão.
      provider.setAuthSession('access-1', {
        refreshToken,
        sessionId: SESSION_ID,
        expiresAt: Date.now() - 1000,
        version: 'v3',
      });
      const refreshed = await provider.validateSession();
      assert.equal(refreshed.valid, true);
      assert.equal(provider.token, 'access-2');
      assert.equal(updates.length, 1);
      assert.equal(updates[0].token, 'access-2');
      assert.equal(updates[0].refreshToken, refreshToken);
      assert.ok(updates[0].expiresAt > Date.now());
      const refreshCalls = calls.filter((c) => c.path === '/v3/auth/refresh');
      assert.equal(refreshCalls.length, 1);
      const sessionAfter = calls.filter((c) => c.path === '/v3/auth/session').at(-1);
      assert.equal(sessionAfter.headers.authorization, 'Bearer access-2');
    },
  );
});

test('LiveProvider.validateSession renova quando a sessão responde invalid_access_token', async () => {
  const refreshToken = generateRefreshToken();
  await withServer(
    (call) => {
      if (call.path === '/v3/auth/session') {
        if (call.headers.authorization === 'Bearer access-2') {
          return { status: 200, body: { status: true, account: ACCOUNT } };
        }
        return { status: 401, body: { status: false, error: { code: 'invalid_access_token', message: 'Invalid access token.' } } };
      }
      if (call.path === '/v3/auth/refresh') {
        return { status: 200, body: { status: true, access_token: 'access-2', expires_in: 900 } };
      }
      return { status: 404, body: {} };
    },
    async ({ calls }) => {
      const provider = newProvider();
      provider.setAuthSession('access-1', {
        refreshToken,
        sessionId: SESSION_ID,
        expiresAt: Date.now() + 10 * 60 * 1000,
        version: 'v3',
      });
      const r = await provider.validateSession();
      assert.equal(r.valid, true);
      assert.equal(provider.token, 'access-2');
      assert.equal(calls.map((c) => c.path).join(','), '/v3/auth/session,/v3/auth/refresh,/v3/auth/session');
    },
  );
});

test('LiveProvider.validateSession desloga quando o refresh é recusado e ignora falhas transitórias', async () => {
  const refreshToken = generateRefreshToken();
  let mode = 'revoked';
  await withServer(
    (call) => {
      if (call.path === '/v3/auth/session') {
        return { status: 401, body: { status: false, error: { code: 'invalid_access_token', message: 'Invalid access token.' } } };
      }
      if (call.path === '/v3/auth/refresh') {
        if (mode === 'revoked') {
          return { status: 401, body: { status: false, error: { code: 'invalid_refresh_token', message: 'Invalid refresh token.' } } };
        }
        return { status: 503, body: { status: false, message: 'unavailable' } };
      }
      return { status: 404, body: {} };
    },
    async () => {
      const provider = newProvider();
      provider.setAuthSession('access-1', {
        refreshToken,
        sessionId: SESSION_ID,
        expiresAt: Date.now() + 10 * 60 * 1000,
        version: 'v3',
      });
      const revoked = await provider.validateSession();
      assert.equal(revoked.valid, false);
      assert.match(revoked.reason, /sessão expirou/);

      mode = 'error';
      provider.setAuthSession('access-1', {
        refreshToken,
        sessionId: SESSION_ID,
        expiresAt: Date.now() + 10 * 60 * 1000,
        version: 'v3',
      });
      const transient = await provider.validateSession();
      assert.equal(transient.valid, true);
      assert.equal(transient.skipped, true);
    },
  );
});

test('LiveProvider.validateSession mantém fallback legado via /tokenlogin/', async () => {
  await withServer(
    (call) => {
      assert.equal(call.path, '/tokenlogin/');
      if (call.body.token === 'token-legado') {
        return { status: 200, body: { status_code: 4, ...ACCOUNT } };
      }
      return { status: 200, body: { status_code: 3, message: 'Invalid token.' } };
    },
    async () => {
      const provider = newProvider();
      provider.setAuthSession('token-legado', { version: 'legacy' });
      const ok = await provider.validateSession();
      assert.equal(ok.valid, true);
      assert.equal(ok.profile.id, UUID);

      provider.setAuthSession('token-ruim', { version: 'legacy' });
      const bad = await provider.validateSession();
      assert.equal(bad.valid, false);
    },
  );
});

test('LiveProvider renova o token e repete a requisição autenticada em 401 (cabeçalho e corpo)', async () => {
  const refreshToken = generateRefreshToken();
  const updates = [];
  let apiCalls = 0;
  await withServer(
    (call) => {
      if (call.path === '/v3/auth/refresh') {
        assert.equal(call.body.refresh_token, refreshToken);
        assert.equal(call.body.access_token, 'access-1');
        return { status: 200, body: { status: true, access_token: 'access-2', expires_in: 1800 } };
      }
      if (call.path === '/v2/content/search') {
        apiCalls += 1;
        if (call.headers.authorization !== 'Bearer access-2') {
          return { status: 401, body: { status: false, error: { code: 'invalid_access_token', message: 'Invalid access token.' } } };
        }
        assert.equal(call.headers['x-app'], '1.4.3');
        assert.equal(call.headers['user-agent'], 'tomato-android');
        assert.ok(call.headers['request-time']);
        assert.equal(call.body.token, 'access-2');
        return { status: 200, body: { status: true, result: [] } };
      }
      return { status: 404, body: {} };
    },
    async () => {
      const provider = newProvider();
      provider.onAuthUpdated = (a) => updates.push(a);
      provider.setAuthSession('access-1', {
        refreshToken,
        sessionId: SESSION_ID,
        expiresAt: Date.now() + 10 * 60 * 1000,
        version: 'v3',
      });
      const result = await provider.request('/v2/content/search', {
        method: 'POST',
        auth: true,
        body: { search: '', content_type: 'all', page: 0 },
      });
      assert.deepEqual(result, { status: true, result: [] });
      assert.equal(apiCalls, 2);
      assert.equal(provider.token, 'access-2');
      assert.equal(updates.length, 1);
    },
  );
});

test('LiveProvider.logout limpa a sessão local e avisa /v3/auth/logout sem device_model', async () => {
  const refreshToken = generateRefreshToken();
  let resolveLogout;
  const logoutSeen = new Promise((resolve) => {
    resolveLogout = resolve;
  });
  await withServer(
    (call) => {
      if (call.path === '/v3/auth/logout') {
        resolveLogout(call);
        return { status: 200, body: { status: true } };
      }
      return { status: 404, body: {} };
    },
    async () => {
      const provider = newProvider();
      provider.setAuthSession('access-1', {
        refreshToken,
        sessionId: SESSION_ID,
        expiresAt: Date.now() + 10 * 60 * 1000,
        version: 'v3',
      });
      provider.logout();
      assert.equal(provider.token, null);
      assert.deepEqual(provider.authMeta(), { refreshToken: null, sessionId: null, expiresAt: null, version: null });
      const call = await Promise.race([
        logoutSeen,
        new Promise((_, reject) => setTimeout(() => reject(new Error('logout remoto não chegou')), 1500)),
      ]);
      assert.equal(call.method, 'POST');
      assert.equal(call.body.refresh_token, refreshToken);
      assert.equal('device_model' in call.body, false);
      assert.equal(call.headers.authorization, undefined);
    },
  );
});
