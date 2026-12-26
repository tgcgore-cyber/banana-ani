import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  MAX_INSTALLER_BYTES,
  MANIFEST_FILE,
  buildPublicManifest,
  installerNameFor,
  isLoopbackHost,
  isSafeInstallerName,
  joinPublicUrl,
  manifestPath,
  normalizePublicBaseUrl,
  normalizeVersion,
  publishRelease,
  readPublishedRelease,
  releasesPath,
  validateReleaseRecord,
} from '../../server/lib.mjs';
import {
  createUpdateServer,
  resolveServerOptions,
  startUpdateServer,
} from '../../server/update-server.mjs';

function tmpDir(prefix = 'bananaani-update-server-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeInstaller(dir, name, content) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

test('validacao de versao, nome de instalador, base publica e registro do servidor', () => {
  assert.equal(normalizeVersion(' v1.3.0 '), '1.3.0');
  assert.equal(normalizeVersion('1.4.0-beta.1'), '1.4.0-beta.1');
  assert.equal(installerNameFor('v1.4.0'), 'BananaAni-Setup-1.4.0.exe');
  for (const bad of ['', 'abc', '1.2.3.4.5', '1..2', null]) {
    assert.throws(() => normalizeVersion(bad), /Versão inválida/);
  }
  assert.equal(isSafeInstallerName('BananaAni-Setup-1.3.0.exe'), true);
  for (const bad of ['../latest.json', '..\\BananaAni-Setup-1.3.0.exe', 'outro.exe', 'BananaAni-Setup-..exe', 'BananaAni-Setup-1.3.0.exe/']) {
    assert.equal(isSafeInstallerName(bad), false, bad);
  }
  assert.equal(normalizePublicBaseUrl(''), '');
  assert.equal(normalizePublicBaseUrl('https://updates.exemplo.com/'), 'https://updates.exemplo.com');
  assert.equal(normalizePublicBaseUrl('https://updates.exemplo.com/bananaani///'), 'https://updates.exemplo.com/bananaani');
  assert.equal(normalizePublicBaseUrl('http://127.0.0.1:47820/'), 'http://127.0.0.1:47820');
  assert.equal(normalizePublicBaseUrl('http://localhost:47820'), 'http://localhost:47820');
  assert.throws(() => normalizePublicBaseUrl('http://updates.exemplo.com'), /HTTPS/);
  assert.throws(() => normalizePublicBaseUrl('https://user:pass@updates.exemplo.com'), /usuário ou senha/);
  assert.throws(() => normalizePublicBaseUrl('https://updates.exemplo.com/?x=1'), /query string/);
  assert.throws(() => normalizePublicBaseUrl('file:///C:/x'), /HTTPS/);
  assert.equal(joinPublicUrl('https://updates.exemplo.com/bananaani/', '/downloads/a.exe'), 'https://updates.exemplo.com/bananaani/downloads/a.exe');
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('example.com'), false);

  const record = {
    version: '1.3.0',
    file: 'BananaAni-Setup-1.3.0.exe',
    sha256: 'A'.repeat(64),
    size: 123,
    notes: 'Notas',
    publishedAt: '2026-12-25T23:00:00.000Z',
  };
  const normalized = validateReleaseRecord(record);
  assert.equal(normalized.sha256, 'a'.repeat(64));
  assert.equal(normalized.version, '1.3.0');
  assert.equal(validateReleaseRecord({ ...record, notes: undefined }).notes, '');
  assert.throws(() => validateReleaseRecord({ ...record, file: 'BananaAni-Setup-1.4.0.exe' }), /Arquivo do registro inválido/);
  assert.throws(() => validateReleaseRecord({ ...record, sha256: 'abc' }), /SHA-256/);
  assert.throws(() => validateReleaseRecord({ ...record, size: 0 }), /Tamanho inválido/);
  assert.throws(() => validateReleaseRecord({ ...record, size: MAX_INSTALLER_BYTES + 1 }), /Tamanho inválido/);
  assert.throws(() => validateReleaseRecord(null), /Registro de publicação inválido/);
  assert.throws(() => validateReleaseRecord({ ...record, notes: 42 }), /Notas inválidas/);

  const manifest = buildPublicManifest(normalized, 'https://updates.exemplo.com/base');
  assert.deepEqual(manifest, {
    version: '1.3.0',
    url: 'https://updates.exemplo.com/base/downloads/BananaAni-Setup-1.3.0.exe',
    sha256: 'a'.repeat(64),
    size: 123,
    notes: 'Notas',
    publishedAt: '2026-12-25T23:00:00.000Z',
  });
  assert.equal(buildPublicManifest(null, 'https://x'), null);
});

test('publishRelease copia o instalador, calcula SHA-256/tamanho e grava latest.json atomico', async () => {
  const base = tmpDir();
  try {
    const dataDir = path.join(base, 'data');
    const sourceDir = path.join(base, 'dist');
    await fsp.mkdir(sourceDir, { recursive: true });
    const payload = Buffer.from('instalador-fake-do-bananaani-1.3.0\n'.repeat(500));
    const source = makeInstaller(sourceDir, 'BananaAni-Setup-1.3.0.exe', payload);

    assert.equal(await readPublishedRelease(dataDir), null);
    const messages = [];
    const record = await publishRelease({
      installerPath: source,
      version: 'v1.3.0',
      notes: '  Correções e melhorias.\nNova tela de atualizações.  ',
      dataDir,
      log: (m) => messages.push(m),
    });
    assert.equal(record.version, '1.3.0');
    assert.equal(record.file, 'BananaAni-Setup-1.3.0.exe');
    assert.equal(record.size, payload.length);
    assert.equal(record.sha256, sha256(payload));
    assert.equal(record.notes, 'Correções e melhorias.\nNova tela de atualizações.');
    assert.ok(!Number.isNaN(Date.parse(record.publishedAt)));
    assert.ok(messages.some((m) => m.includes('Publicado Banana Ani 1.3.0')));

    // origem preservada e copia identica em releases/
    assert.equal(fs.readFileSync(source).equals(payload), true);
    const copied = path.join(releasesPath(dataDir), 'BananaAni-Setup-1.3.0.exe');
    assert.equal(fs.readFileSync(copied).equals(payload), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(manifestPath(dataDir), 'utf8')), record);
    assert.deepEqual(await readPublishedRelease(dataDir), record);
    // nenhum temporario deixado para tras
    assert.deepEqual(
      (await fsp.readdir(releasesPath(dataDir))).filter((n) => n.includes('.tmp-')),
      [],
    );
    assert.deepEqual(
      (await fsp.readdir(dataDir)).filter((n) => n.includes('.tmp-')),
      [],
    );

    // notas longas sao limitadas a 2000 caracteres
    const longNotes = 'x'.repeat(3000);
    const again = await publishRelease({ installerPath: source, version: '1.3.0', notes: longNotes, dataDir });
    assert.equal(again.notes.length, 2000);
    assert.equal(again.sha256, record.sha256);

    // publicar versao mais nova mantem a anterior em releases e atualiza o manifesto
    const newer = Buffer.from('instalador-1.4.0');
    const source2 = makeInstaller(sourceDir, 'BananaAni-Setup-1.4.0.exe', newer);
    const rec2 = await publishRelease({ installerPath: source2, version: '1.4.0', notes: 'Mais nova', dataDir, log: () => {} });
    assert.equal(rec2.version, '1.4.0');
    assert.equal((await readPublishedRelease(dataDir)).version, '1.4.0');
    assert.equal(fs.existsSync(path.join(releasesPath(dataDir), 'BananaAni-Setup-1.3.0.exe')), true);
    assert.equal(fs.readFileSync(path.join(releasesPath(dataDir), 'BananaAni-Setup-1.4.0.exe')).equals(newer), true);

    // rollback para versao anterior e permitido (com aviso no log)
    const warnings = [];
    const rolled = await publishRelease({ installerPath: source, version: '1.3.0', notes: '', dataDir, log: (m) => warnings.push(m) });
    assert.equal(rolled.version, '1.3.0');
    assert.ok(warnings.some((m) => m.includes('anterior')));
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('publishRelease rejeita entradas invalidas sem corromper a publicacao existente', async () => {
  const base = tmpDir();
  try {
    const dataDir = path.join(base, 'data');
    const okSource = makeInstaller(base, 'BananaAni-Setup-1.3.0.exe', 'conteudo-valido');
    await publishRelease({ installerPath: okSource, version: '1.3.0', notes: 'ok', dataDir, log: () => {} });
    const before = await readPublishedRelease(dataDir);

    await assert.rejects(() => publishRelease({ installerPath: path.join(base, 'nao-existe.exe'), version: '1.4.0', dataDir }), /não encontrado/);
    await assert.rejects(() => publishRelease({ installerPath: okSource, version: 'invalida', dataDir }), /Versão inválida/);
    const empty = makeInstaller(base, 'vazio.exe', '');
    await assert.rejects(() => publishRelease({ installerPath: empty, version: '1.4.0', dataDir }), /vazio/);
    await assert.rejects(() => publishRelease({ installerPath: base, version: '1.4.0', dataDir }), /não é um arquivo/);
    const huge = path.join(base, 'huge.exe');
    await fsp.writeFile(huge, '');
    await fsp.truncate(huge, MAX_INSTALLER_BYTES + 10);
    try {
      await assert.rejects(() => publishRelease({ installerPath: huge, version: '1.4.0', dataDir }), /excede o limite/);
    } finally {
      await fsp.rm(huge, { force: true });
    }

    assert.deepEqual(await readPublishedRelease(dataDir), before);
    assert.deepEqual(
      (await fsp.readdir(releasesPath(dataDir))).filter((n) => n.includes('.tmp-')),
      [],
    );

    // latest.json corrompido e detectado
    await fsp.writeFile(manifestPath(dataDir), '{invalido', 'utf8');
    await assert.rejects(() => readPublishedRelease(dataDir), /JSON válido/);
    await fsp.writeFile(manifestPath(dataDir), JSON.stringify({ ...before, sha256: 'xyz' }), 'utf8');
    await assert.rejects(() => readPublishedRelease(dataDir), /SHA-256/);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('resolveServerOptions exige base publica fora do loopback e normaliza porta/log', () => {
  assert.throws(
    () => resolveServerOptions({ host: '0.0.0.0', dataDir: tmpDir(), publicBaseUrl: '', logFile: '' }),
    /BANANAANI_PUBLIC_BASE_URL/,
  );
  const opts = resolveServerOptions({
    host: '0.0.0.0',
    port: 0,
    dataDir: path.join(os.tmpdir(), 'bananaani-opts'),
    publicBaseUrl: 'https://updates.exemplo.com/',
    logFile: '',
  });
  assert.equal(opts.port, 0);
  assert.equal(opts.publicBaseUrl, 'https://updates.exemplo.com');
  assert.equal(opts.logFile, '');
  assert.throws(() => resolveServerOptions({ port: 70000, dataDir: os.tmpdir(), logFile: '' }), /Porta inválida/);
  assert.throws(() => resolveServerOptions({ port: -1, dataDir: os.tmpdir(), logFile: '' }), /Porta inválida/);
});

test('createUpdateServer nao inicia com host publico sem URL publica', () => {
  const dataDir = tmpDir();
  try {
    assert.throws(() => createUpdateServer({ host: '0.0.0.0', dataDir, logFile: '', publicBaseUrl: '' }), /BANANAANI_PUBLIC_BASE_URL/);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('servidor HTTP: health, latest.json, download, HEAD, Range e protecao contra caminhos', async () => {
  const base = tmpDir();
  let running;
  try {
    const dataDir = path.join(base, 'data');
    running = await startUpdateServer({ host: '127.0.0.1', port: 0, dataDir, logFile: '' });
    const origin = `http://127.0.0.1:${running.port}`;
    assert.equal(running.baseUrl, origin);
    assert.equal(running.manifestUrl, `${origin}/latest.json`);

    // antes de publicar
    const h0 = await fetch(`${origin}/health`);
    assert.equal(h0.status, 200);
    const health0 = await h0.json();
    assert.equal(health0.ok, true);
    assert.equal(health0.published, false);
    const l0 = await fetch(`${origin}/latest.json`);
    assert.equal(l0.status, 503);
    assert.match((await l0.json()).error, /Nenhuma atualização/);

    const html0 = await fetch(`${origin}/`);
    assert.equal(html0.status, 200);
    const html0Text = await html0.text();
    assert.match(html0Text, /Servidor de atualizações/);
    assert.match(html0Text, /nenhuma atualização publicada/);

    // publica 1.3.0 com notas contendo HTML (deve ser escapado na pagina)
    const payload = Buffer.alloc(200_000);
    for (let i = 0; i < payload.length; i += 1) payload[i] = (i * 31 + 7) & 0xff;
    const sourceDir = path.join(base, 'dist');
    await fsp.mkdir(sourceDir, { recursive: true });
    const source = makeInstaller(sourceDir, 'BananaAni-Setup-1.3.0.exe', payload);
    const notes = 'Correções <script>alert("x")</script> & melhorias\nSegunda linha.';
    const record = await publishRelease({ installerPath: source, version: '1.3.0', notes, dataDir, log: () => {} });

    const h1 = await (await fetch(`${origin}/health`)).json();
    assert.equal(h1.published, true);
    assert.equal(h1.version, '1.3.0');
    assert.equal(h1.size, payload.length);
    assert.equal(h1.sha256, record.sha256);

    const latestRes = await fetch(`${origin}/latest.json`);
    assert.equal(latestRes.status, 200);
    assert.match(latestRes.headers.get('content-type') || '', /application\/json/);
    assert.match(latestRes.headers.get('cache-control') || '', /no-store/);
    const latest = await latestRes.json();
    assert.equal(latest.version, '1.3.0');
    assert.equal(latest.sha256, record.sha256);
    assert.equal(latest.size, payload.length);
    assert.equal(latest.notes, notes.slice(0, 2000));
    assert.equal(latest.url, `${origin}/downloads/BananaAni-Setup-1.3.0.exe`);

    const page = await fetch(`${origin}/`);
    assert.equal(page.status, 200);
    const pageText = await page.text();
    assert.ok(pageText.includes('Banana Ani 1.3.0'));
    assert.ok(pageText.includes(record.sha256));
    assert.ok(pageText.includes('/downloads/BananaAni-Setup-1.3.0.exe'));
    assert.equal(pageText.includes('<script>alert("x")</script>'), false);
    assert.ok(pageText.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'));

    // download completo
    const dl = await fetch(latest.url);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'application/octet-stream');
    assert.equal(dl.headers.get('accept-ranges'), 'bytes');
    assert.equal(Number(dl.headers.get('content-length')), payload.length);
    assert.match(dl.headers.get('content-disposition') || '', /BananaAni-Setup-1\.3\.0\.exe/);
    const body = Buffer.from(await dl.arrayBuffer());
    assert.equal(body.equals(payload), true);
    assert.equal(sha256(body), latest.sha256);

    // HEAD sem corpo e com Content-Length
    const head = await fetch(latest.url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(Number(head.headers.get('content-length')), payload.length);
    assert.equal((await head.arrayBuffer()).byteLength, 0);

    // Range básico e sufixo
    const r1 = await fetch(latest.url, { headers: { Range: 'bytes=10-19' } });
    assert.equal(r1.status, 206);
    assert.equal(r1.headers.get('content-range'), `bytes 10-19/${payload.length}`);
    assert.equal(Number(r1.headers.get('content-length')), 10);
    assert.equal(Buffer.from(await r1.arrayBuffer()).equals(payload.subarray(10, 20)), true);
    const r2 = await fetch(latest.url, { headers: { Range: 'bytes=-16' } });
    assert.equal(r2.status, 206);
    assert.equal(r2.headers.get('content-range'), `bytes ${payload.length - 16}-${payload.length - 1}/${payload.length}`);
    assert.equal(Buffer.from(await r2.arrayBuffer()).equals(payload.subarray(payload.length - 16)), true);
    const r3 = await fetch(latest.url, { headers: { Range: 'bytes=199990-' } });
    assert.equal(r3.status, 206);
    assert.equal(Buffer.from(await r3.arrayBuffer()).equals(payload.subarray(199990)), true);
    const rBad = await fetch(latest.url, { headers: { Range: `bytes=${payload.length}-` } });
    assert.equal(rBad.status, 416);
    assert.equal(rBad.headers.get('content-range'), `bytes */${payload.length}`);
    // multiplos intervalos: responde 200 com o arquivo inteiro
    const rMulti = await fetch(latest.url, { headers: { Range: 'bytes=0-1,3-4' } });
    assert.equal(rMulti.status, 200);
    assert.equal((await rMulti.arrayBuffer()).byteLength, payload.length);

    // ETag/304
    const etag = dl.headers.get('etag');
    assert.ok(etag);
    const notModified = await fetch(latest.url, { headers: { 'If-None-Match': etag } });
    assert.equal(notModified.status, 304);
    assert.equal((await notModified.arrayBuffer()).byteLength, 0);

    // caminhos proibidos e ausentes
    for (const p of [
      '/downloads/..%2Flatest.json',
      '/downloads/%2e%2e%2fBananaAni-Setup-1.3.0.exe',
      '/downloads/BananaAni-Setup-9.9.9.exe',
      '/downloads/outro.exe',
      '/outro',
    ]) {
      const res = await fetch(`${origin}${p}`);
      assert.equal(res.status, 404, p);
    }
    const post = await fetch(`${origin}/latest.json`, { method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD');
    const badHead = await fetch(`${origin}/latest.json`, { method: 'HEAD' });
    assert.equal(badHead.status, 200);
    assert.equal((await badHead.arrayBuffer()).byteLength, 0);

    // atualizacao publicada aparece imediatamente sem reiniciar o servidor
    const newer = Buffer.from('novo-instalador-1.4.0');
    const source2 = makeInstaller(sourceDir, 'BananaAni-Setup-1.4.0.exe', newer);
    await publishRelease({ installerPath: source2, version: '1.4.0', notes: '', dataDir, log: () => {} });
    const latest2 = await (await fetch(`${origin}/latest.json`)).json();
    assert.equal(latest2.version, '1.4.0');
    assert.equal('notes' in latest2, false);
    assert.equal(latest2.url, `${origin}/downloads/BananaAni-Setup-1.4.0.exe`);
    const dl2 = await fetch(latest2.url);
    assert.equal(Buffer.from(await dl2.arrayBuffer()).toString(), 'novo-instalador-1.4.0');
    // instalador anterior continua acessivel pelo nome seguro
    const oldAgain = await fetch(`${origin}/downloads/BananaAni-Setup-1.3.0.exe`);
    assert.equal(oldAgain.status, 200);
    assert.equal((await oldAgain.arrayBuffer()).byteLength, payload.length);
  } finally {
    if (running) await running.close();
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('servidor HTTP usa BANANAANI_PUBLIC_BASE_URL no manifesto e serve pagina 503 com latest.json corrompido', async () => {
  const base = tmpDir();
  let running;
  try {
    const dataDir = path.join(base, 'data');
    running = await startUpdateServer({
      host: '127.0.0.1',
      port: 0,
      dataDir,
      publicBaseUrl: 'https://updates.exemplo.com/bananaani/',
      logFile: '',
    });
    const source = makeInstaller(base, 'setup.exe', 'abc123');
    await publishRelease({ installerPath: source, version: '1.3.0', dataDir, log: () => {} });
    const manifest = await (await fetch(`http://127.0.0.1:${running.port}/latest.json`)).json();
    assert.equal(manifest.url, 'https://updates.exemplo.com/bananaani/downloads/BananaAni-Setup-1.3.0.exe');

    await fsp.writeFile(manifestPath(dataDir), '{quebrado', 'utf8');
    const l = await fetch(`http://127.0.0.1:${running.port}/latest.json`);
    assert.equal(l.status, 500);
    assert.match((await l.json()).error, /inválido/);
    const page = await fetch(`http://127.0.0.1:${running.port}/`);
    assert.equal(page.status, 503);
    const text = await page.text();
    assert.match(text, /latest\.json/);
    const health = await (await fetch(`http://127.0.0.1:${running.port}/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.published, false);
    assert.match(health.manifestError, /JSON válido/);
    // download usa apenas o nome seguro e nao depende do manifesto
    const dl = await fetch(`http://127.0.0.1:${running.port}/downloads/BananaAni-Setup-1.3.0.exe`);
    assert.equal(dl.status, 200);
  } finally {
    if (running) await running.close();
    await fsp.rm(base, { recursive: true, force: true });
  }
});
