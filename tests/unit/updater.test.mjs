import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { UpdateManager } from '../../src/main/updater.ts';
import { INSTALL_MARKER_FILE, isInstalledCopy } from '../../src/main/installInfo.ts';
import { buildInstallerArgs } from '../../src/shared/version.ts';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function makePayload(size, seed = 7) {
  const buf = Buffer.alloc(size);
  for (let i = 0; i < size; i += 1) buf[i] = (i * 31 + seed) & 0xff;
  return buf;
}

function makeTempDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `bananaani-updater-${name}-`));
}

async function startServer(handler) {
  const sockets = new Set();
  const server = http.createServer(handler);
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function waitFor(condition, label = 'condição', timeout = 6000) {
  const started = Date.now();
  for (;;) {
    const result = await condition();
    if (result) return result;
    if (Date.now() - started > timeout) throw new Error(`timeout aguardando ${label}`);
    await sleep(10);
  }
}

function makeSpawnFake() {
  const calls = [];
  const spawnInstaller = (file, args, options) => {
    const call = { file, args, options, unrefCalled: false };
    calls.push(call);
    const listeners = new Map();
    const child = {
      pid: 4242,
      on(event, listener) {
        const list = listeners.get(event) || [];
        list.push(listener);
        listeners.set(event, list);
        return child;
      },
      emit(event, ...args) {
        for (const listener of listeners.get(event) || []) listener(...args);
        return true;
      },
      unref() {
        call.unrefCalled = true;
      },
    };
    queueMicrotask(() => child.emit('spawn'));
    return child;
  };
  return { calls, spawnInstaller };
}

function makeManager(tmp, overrides = {}) {
  const states = [];
  const spawnFake = overrides.spawnFake ?? makeSpawnFake();
  let quitCalls = 0;
  const manager = new UpdateManager({
    currentVersion: '1.2.0',
    tempDir: path.join(tmp, 'updates'),
    spawnInstaller: spawnFake.spawnInstaller,
    quitApp: () => {
      quitCalls += 1;
    },
    readyDelayMs: 10,
    quitDelayMs: 10,
    onStateChange: (state) => states.push({ ...state }),
    ...overrides,
  });
  return {
    manager,
    states,
    spawnCalls: spawnFake.calls,
    get quits() {
      return quitCalls;
    },
  };
}

test('UpdateManager baixa, confere SHA-256, instala em silêncio, reabre e evita repetição automática', async () => {
  const tmp = makeTempDir('ok');
  const payload = makePayload(128 * 1024);
  let requests = 0;
  const server = await startServer(async (req, res) => {
    requests += 1;
    if (req.url !== '/BananaAni-Setup-1.3.0.exe') {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
    res.write(payload.subarray(0, payload.length / 2));
    await sleep(35);
    res.end(payload.subarray(payload.length / 2));
  });
  const manifest = {
    version: '1.3.0',
    url: `${server.url}/BananaAni-Setup-1.3.0.exe`,
    sha256: sha256(payload).toUpperCase(),
    size: payload.length,
    notes: 'teste',
  };
  const a = makeManager(tmp);
  try {
    const returned = await a.manager.maybeAutoInstall(manifest);
    assert.equal(returned.phase, 'downloading');
    assert.equal(returned.version, '1.3.0');
    assert.equal(returned.receivedBytes, 0);
    assert.equal(returned.percent, 0);

    await waitFor(() => a.quits >= 1, 'quitApp');
    const phases = a.states.map((s) => s.phase);
    const idx = (phase) => phases.indexOf(phase);
    assert.ok(idx('downloading') >= 0 && idx('verifying') > idx('downloading'));
    assert.ok(idx('ready') > idx('verifying') && idx('installing') > idx('ready'), phases.join(','));
    assert.ok(
      a.states.some(
        (s) =>
          s.phase === 'downloading' &&
          s.receivedBytes > 0 &&
          s.receivedBytes < payload.length &&
          s.totalBytes === payload.length &&
          s.percent > 0 &&
          s.percent < 100,
      ),
      JSON.stringify(a.states.filter((s) => s.phase === 'downloading')),
    );
    assert.ok(a.states.some((s) => s.phase === 'verifying' && s.percent === 100));

    const finalState = a.manager.getState();
    assert.equal(finalState.phase, 'installing');
    assert.equal(finalState.version, '1.3.0');
    assert.equal(finalState.percent, 100);
    assert.equal(finalState.receivedBytes, payload.length);
    assert.match(finalState.message, /Instalando o Banana Ani 1\.3\.0/);

    const updateDir = path.join(tmp, 'updates');
    const exePath = path.join(updateDir, 'BananaAni-Setup-1.3.0.exe');
    assert.deepEqual(fs.readFileSync(exePath), payload);
    assert.equal(fs.existsSync(`${exePath}.part`), false);
    assert.equal(fs.existsSync(path.join(updateDir, 'attempt.json')), true);

    assert.equal(a.spawnCalls.length, 1);
    assert.equal(a.spawnCalls[0].file, exePath);
    assert.deepEqual(a.spawnCalls[0].args, buildInstallerArgs({ logPath: path.join(updateDir, 'install-1.3.0.log') }));
    assert.ok(a.spawnCalls[0].args.includes('/VERYSILENT'));
    assert.ok(a.spawnCalls[0].args.includes('/RELAUNCH=1'));
    assert.equal(a.spawnCalls[0].options.detached, true);
    assert.equal(a.spawnCalls[0].options.cwd, updateDir);
    assert.equal(a.spawnCalls[0].unrefCalled, true);
    assert.equal(requests, 1);

    // A mesma versão não dispara outra instalação automática na mesma execução.
    const again = await a.manager.maybeAutoInstall(manifest);
    assert.equal(again.phase, 'installing');
    assert.equal(requests, 1);
    assert.equal(a.spawnCalls.length, 1);
    assert.equal(a.quits, 1);

    // Nova execução: se o app continua na versão antiga após uma tentativa recente,
    // não repete sozinho; o usuário pode tentar manualmente.
    const b = makeManager(tmp);
    try {
      const blocked = await b.manager.maybeAutoInstall(manifest);
      assert.equal(blocked.phase, 'error');
      assert.match(blocked.error, /Tentar novamente/);
      assert.match(blocked.error, /1\.3\.0/);
      assert.equal(requests, 1);
      assert.equal(b.spawnCalls.length, 0);
      assert.equal(b.quits, 0);

      const manual = b.manager.startManual(manifest);
      assert.equal(manual.phase, 'downloading');
      await waitFor(() => b.quits >= 1, 'quitApp manual');
      assert.ok(b.states.some((s) => s.phase === 'verifying'));
      assert.ok(b.states.some((s) => s.phase === 'installing'));
      assert.equal(requests, 2);
      assert.equal(b.spawnCalls.length, 1);
    } finally {
      b.manager.dispose();
    }
  } finally {
    a.manager.dispose();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('UpdateManager descarta o download quando o SHA-256 não confere e não executa o instalador', async () => {
  const tmp = makeTempDir('hash');
  const payload = makePayload(4096, 1);
  const server = await startServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
    res.end(payload);
  });
  const manifest = {
    version: '1.3.0',
    url: `${server.url}/BananaAni-Setup-1.3.0.exe`,
    sha256: sha256(Buffer.from('outro arquivo')),
    size: payload.length,
  };
  const m = makeManager(tmp);
  try {
    await m.manager.maybeAutoInstall(manifest);
    await waitFor(() => m.manager.getState().phase === 'error', 'erro de hash');
    const state = m.manager.getState();
    assert.match(state.error, /SHA-256/);
    assert.match(state.error, /descartado/);
    assert.equal(m.spawnCalls.length, 0);
    assert.equal(m.quits, 0);
    const updateDir = path.join(tmp, 'updates');
    assert.equal(fs.existsSync(path.join(updateDir, 'BananaAni-Setup-1.3.0.exe')), false);
    assert.equal(fs.existsSync(path.join(updateDir, 'BananaAni-Setup-1.3.0.exe.part')), false);
    assert.equal(fs.existsSync(path.join(updateDir, 'attempt.json')), false);
  } finally {
    m.manager.dispose();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('UpdateManager confere o tamanho do manifesto mesmo sem Content-Length', async () => {
  const tmp = makeTempDir('size');
  const payload = makePayload(3000, 2);
  const server = await startServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.write(payload.subarray(0, 1000));
    res.end(payload.subarray(1000));
  });
  const m = makeManager(tmp);
  try {
    await m.manager.maybeAutoInstall({
      version: '1.3.0',
      url: `${server.url}/BananaAni-Setup-1.3.0.exe`,
      sha256: sha256(payload),
      size: payload.length + 5,
    });
    await waitFor(() => m.manager.getState().phase === 'error', 'erro de tamanho');
    const state = m.manager.getState();
    assert.match(state.error, /manifesto informa/);
    assert.equal(m.spawnCalls.length, 0);
    assert.equal(m.quits, 0);
    const updateDir = path.join(tmp, 'updates');
    assert.equal(fs.existsSync(path.join(updateDir, 'BananaAni-Setup-1.3.0.exe')), false);
  } finally {
    m.manager.dispose();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('UpdateManager trata erro HTTP, limite de tamanho, URL inválida e versão não mais nova', async () => {
  const tmp = makeTempDir('errors');
  const big = makePayload(6000, 3);
  const server = await startServer((req, res) => {
    if (req.url === '/fail') {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('indisponível');
      return;
    }
    if (req.url === '/chunkedbig') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.write(big.subarray(0, 3000));
      res.end(big.subarray(3000));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(big.length) });
    res.end(big);
  });
  const m = makeManager(tmp, { maxInstallerBytes: 1000 });
  const hash = sha256(big);
  try {
    // URL insegura e versão igual são rejeitadas antes de qualquer rede.
    const insecure = m.manager.startManual({ version: '1.3.0', url: 'http://example.com/setup.exe', sha256: hash });
    assert.equal(insecure.phase, 'error');
    assert.match(insecure.error, /URL HTTPS e hash SHA-256/);
    const same = m.manager.startManual({ version: '1.2.0', url: `${server.url}/big`, sha256: hash });
    assert.equal(same.phase, 'error');
    assert.match(same.error, /não é mais nova/);
    assert.equal(m.spawnCalls.length, 0);

    m.manager.startManual({ version: '1.3.0', url: `${server.url}/fail`, sha256: hash });
    await waitFor(() => /503/.test(m.manager.getState().error || ''), 'erro HTTP 503');
    assert.equal(m.manager.getState().phase, 'error');

    m.manager.startManual({ version: '1.3.0', url: `${server.url}/big`, sha256: hash });
    await waitFor(() => /limite permitido/.test(m.manager.getState().error || ''), 'limite de tamanho declarado');
    assert.equal(m.manager.getState().phase, 'error');

    m.manager.startManual({ version: '1.3.0', url: `${server.url}/chunkedbig`, sha256: hash });
    await waitFor(() => /tamanho máximo permitido/.test(m.manager.getState().error || ''), 'limite de tamanho em streaming');
    assert.equal(m.manager.getState().phase, 'error');
    assert.equal(m.spawnCalls.length, 0);
    assert.equal(m.quits, 0);
  } finally {
    m.manager.dispose();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('UpdateManager informa falha ao iniciar o instalador e limpa o marcador de tentativa', async () => {
  const tmp = makeTempDir('spawn');
  const payload = makePayload(2048, 4);
  const server = await startServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
    res.end(payload);
  });
  const spawnFake = {
    calls: [],
    spawnInstaller: () => {
      throw new Error('spawn EACCES');
    },
  };
  const m = makeManager(tmp, { spawnFake });
  try {
    await m.manager.maybeAutoInstall({
      version: '1.3.0',
      url: `${server.url}/BananaAni-Setup-1.3.0.exe`,
      sha256: sha256(payload),
      size: payload.length,
    });
    await waitFor(() => m.manager.getState().phase === 'error', 'erro de spawn');
    const state = m.manager.getState();
    assert.match(state.error, /Não foi possível iniciar o instalador/);
    assert.match(state.error, /spawn EACCES/);
    assert.equal(m.quits, 0);
    const updateDir = path.join(tmp, 'updates');
    assert.equal(fs.existsSync(path.join(updateDir, 'attempt.json')), false);
    assert.equal(fs.existsSync(path.join(updateDir, 'BananaAni-Setup-1.3.0.exe')), true);
  } finally {
    m.manager.dispose();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('UpdateManager nao fecha o app quando o spawn falha de forma assincrona', async () => {
  const tmp = makeTempDir('spawn-async');
  const payload = makePayload(2048, 6);
  const server = await startServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
    res.end(payload);
  });
  const spawnFake = {
    calls: [],
    spawnInstaller: (file, args, options) => {
      const call = { file, args, options, unrefCalled: false };
      spawnFake.calls.push(call);
      const listeners = new Map();
      const child = {
        pid: undefined,
        on(event, listener) {
          const list = listeners.get(event) || [];
          list.push(listener);
          listeners.set(event, list);
          return child;
        },
        emit(event, ...args) {
          for (const listener of listeners.get(event) || []) listener(...args);
          return true;
        },
        unref() {
          call.unrefCalled = true;
        },
      };
      queueMicrotask(() => child.emit('error', Object.assign(new Error('spawn EPERM'), { code: 'EPERM' })));
      return child;
    },
  };
  const m = makeManager(tmp, { spawnFake });
  try {
    await m.manager.maybeAutoInstall({
      version: '1.3.0',
      url: `${server.url}/BananaAni-Setup-1.3.0.exe`,
      sha256: sha256(payload),
      size: payload.length,
    });
    await waitFor(() => m.manager.getState().phase === 'error', 'erro assincrono de spawn');
    const state = m.manager.getState();
    assert.match(state.error, /Não foi possível iniciar o instalador/);
    assert.match(state.error, /spawn EPERM/);
    assert.equal(m.quits, 0);
    assert.equal(m.spawnCalls.length, 1);
    assert.equal(m.spawnCalls[0].unrefCalled, false);
    const updateDir = path.join(tmp, 'updates');
    assert.equal(fs.existsSync(path.join(updateDir, 'attempt.json')), false);
  } finally {
    m.manager.dispose();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('UpdateManager aborta quando o servidor demora a responder e explica o tempo esgotado', async () => {
  const tmp = makeTempDir('timeout');
  const server = await startServer(() => {
    /* nunca responde: o app precisa abortar */
  });
  const m = makeManager(tmp, { headerTimeoutMs: 70, idleTimeoutMs: 70 });
  try {
    await m.manager.maybeAutoInstall({
      version: '1.3.0',
      url: `${server.url}/BananaAni-Setup-1.3.0.exe`,
      sha256: 'a'.repeat(64),
    });
    await waitFor(() => m.manager.getState().phase === 'error', 'timeout');
    assert.match(m.manager.getState().error, /demorou para responder/);
    assert.equal(m.spawnCalls.length, 0);
    assert.equal(m.quits, 0);
  } finally {
    m.manager.dispose();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('UpdateManager.dispose interrompe um download em andamento sem instalar', async () => {
  const tmp = makeTempDir('dispose');
  const payload = makePayload(64 * 1024, 5);
  let releaseSecondChunk;
  const server = await startServer(async (req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
    res.write(payload.subarray(0, 1024));
    await new Promise((resolve) => {
      releaseSecondChunk = resolve;
    });
    res.end(payload.subarray(1024));
  });
  const m = makeManager(tmp);
  try {
    await m.manager.maybeAutoInstall({
      version: '1.3.0',
      url: `${server.url}/BananaAni-Setup-1.3.0.exe`,
      sha256: sha256(payload),
      size: payload.length,
    });
    await waitFor(() => m.states.some((s) => s.phase === 'downloading' && (s.receivedBytes ?? 0) >= 1024), 'primeiro bloco');
    assert.equal(m.manager.isRunning(), true);
    m.manager.dispose();
    releaseSecondChunk?.();
    await sleep(80);
    assert.equal(m.spawnCalls.length, 0);
    assert.equal(m.quits, 0);
    assert.notEqual(m.manager.getState().phase, 'installing');
  } finally {
    m.manager.dispose();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('isInstalledCopy só aceita pasta com marcador do instalador, empacotada e no Windows', () => {
  const dir = makeTempDir('marker');
  try {
    fs.writeFileSync(path.join(dir, INSTALL_MARKER_FILE), JSON.stringify({ appId: 'com.bananaani.pc', version: '1.2.0' }));
    assert.equal(isInstalledCopy(dir, 'com.bananaani.pc', true, 'win32'), true);
    assert.equal(isInstalledCopy(dir, 'com.bananaani.pc', false, 'win32'), false);
    assert.equal(isInstalledCopy(dir, 'com.bananaani.pc', true, 'linux'), false);
    assert.equal(isInstalledCopy(dir, 'com.bananaani.pc.sandbox', true, 'win32'), false);
    fs.writeFileSync(path.join(dir, INSTALL_MARKER_FILE), '{invalido');
    assert.equal(isInstalledCopy(dir, 'com.bananaani.pc', true, 'win32'), false);
    fs.rmSync(path.join(dir, INSTALL_MARKER_FILE));
    assert.equal(isInstalledCopy(dir, 'com.bananaani.pc', true, 'win32'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
