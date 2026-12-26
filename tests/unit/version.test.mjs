import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_INSTALLER_BYTES,
  autoUpdateUnavailableReason,
  buildInstallerArgs,
  compareVersions,
  installerFileName,
  installerLogFileName,
  isLoopbackHost,
  isNewerVersion,
  isSecureUpdateUrl,
  isSha256Hex,
  normalizeUpdateServerUrl,
  parseUpdateManifest,
  parseVersion,
  resolveUpdateServer,
  resolveUpdateUrl,
  updateServerUrlError,
} from '../../src/shared/version.ts';

test('parseVersion aceita prefixo v, sufixo de pré-lançamento e metadados', () => {
  assert.deepEqual(parseVersion('1.2.3'), [1, 2, 3]);
  assert.deepEqual(parseVersion('v1.2.3-beta.1'), [1, 2, 3]);
  assert.deepEqual(parseVersion(' 2.0.0+build.7 '), [2, 0, 0]);
  assert.deepEqual(parseVersion('1.2'), [1, 2]);
  assert.deepEqual(parseVersion(''), []);
  assert.deepEqual(parseVersion(null), []);
});

test('compareVersions compara numericamente e trata partes ausentes como zero', () => {
  assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
  assert.equal(compareVersions('v1.2', '1.2.0'), 0);
  assert.ok(compareVersions('1.2.4', '1.2.3') > 0);
  assert.ok(compareVersions('1.2.3', '1.2.4') < 0);
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0);
  assert.ok(compareVersions('2', '1.9.9') > 0);
  assert.ok(compareVersions('1.0', '1.0.1') < 0);
});

test('isNewerVersion só é verdadeiro quando a versão mais nova é maior', () => {
  assert.equal(isNewerVersion('1.0.1', '1.0.0'), true);
  assert.equal(isNewerVersion('1.0.0', '1.0.1'), false);
  assert.equal(isNewerVersion('1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('v1.2', '1.1.9'), true);
});

test('parseUpdateManifest normaliza manifesto válido', () => {
  const m = parseUpdateManifest({ version: ' v1.2.3 ', url: ' https://example.com/dl ', notes: 'Correções' });
  assert.deepEqual(m, { version: '1.2.3', url: 'https://example.com/dl', notes: 'Correções' });
  assert.deepEqual(parseUpdateManifest({ version: '1.0.0' }), { version: '1.0.0', url: undefined, notes: undefined });
  const http = parseUpdateManifest({ version: '1.0.1', url: 'http://example.com/app' });
  assert.equal(http.url, 'http://example.com/app');
  assert.equal(parseUpdateManifest({ version: '1.0.0', url: '   ' }).url, undefined);
});

test('parseUpdateManifest limita notas e ignora notas não textuais', () => {
  const long = 'x'.repeat(3000);
  assert.equal(parseUpdateManifest({ version: '1.0.0', notes: long }).notes.length, 2000);
  assert.equal(parseUpdateManifest({ version: '1.0.0', notes: 123 }).notes, undefined);
});

test('parseUpdateManifest rejeita manifestos e URLs inválidos', () => {
  for (const raw of [null, undefined, 'texto', 42, []]) {
    assert.throws(() => parseUpdateManifest(raw), /inválido/i);
  }
  assert.throws(() => parseUpdateManifest({}), /versão/i);
  assert.throws(() => parseUpdateManifest({ version: 'abc' }), /versão/i);
  assert.throws(() => parseUpdateManifest({ version: '1.2.3.4.5' }), /versão/i);
  assert.throws(() => parseUpdateManifest({ version: null }), /versão/i);
  for (const url of ['javascript:alert(1)', 'file:///C:/app.exe', 'ftp://example.com/app', 'example.com/app']) {
    assert.throws(() => parseUpdateManifest({ version: '1.0.0', url }), /endereço/i, url);
  }
});

test('parseUpdateManifest aceita sha256/size válidos e normaliza o hash', () => {
  const hash = 'A'.repeat(64);
  const m = parseUpdateManifest({ version: '1.3.0', url: 'https://example.com/setup.exe', sha256: ` ${hash} `, size: 123456 });
  assert.equal(m.sha256, 'a'.repeat(64));
  assert.equal(m.size, 123456);
  const semOpcionais = parseUpdateManifest({ version: '1.3.0', sha256: '', size: 0 });
  assert.equal('sha256' in semOpcionais, false);
  assert.equal('size' in semOpcionais, false);
  assert.equal(parseUpdateManifest({ version: '1.3.0', size: MAX_INSTALLER_BYTES }).size, MAX_INSTALLER_BYTES);
  for (const size of [-1, 1.5, MAX_INSTALLER_BYTES + 1, '123']) {
    assert.equal('size' in parseUpdateManifest({ version: '1.3.0', size }), false, String(size));
  }
  for (const sha256 of ['abc', 'g'.repeat(64), 'a'.repeat(63), 123, {}]) {
    assert.throws(() => parseUpdateManifest({ version: '1.3.0', sha256 }), /SHA-256/i, String(sha256));
  }
});

test('isSha256Hex, isLoopbackHost e isSecureUpdateUrl protegem o download automático', () => {
  assert.equal(isSha256Hex('a'.repeat(64)), true);
  assert.equal(isSha256Hex('A'.repeat(64)), true);
  assert.equal(isSha256Hex('a'.repeat(63)), false);
  assert.equal(isSha256Hex(null), false);
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('[::1]'), true);
  assert.equal(isLoopbackHost('localhost.evil.com'), false);
  assert.equal(isLoopbackHost('127.0.0.1.evil.com'), false);
  assert.equal(isSecureUpdateUrl('https://example.com/BananaAni-Setup.exe'), true);
  assert.equal(isSecureUpdateUrl('https://example.com:8443/a.exe?x=1'), true);
  assert.equal(isSecureUpdateUrl('http://127.0.0.1:8080/a.exe'), true);
  assert.equal(isSecureUpdateUrl('http://localhost:8080/a.exe'), true);
  assert.equal(isSecureUpdateUrl('http://[::1]:8080/a.exe'), true);
  assert.equal(isSecureUpdateUrl('http://example.com/a.exe'), false);
  assert.equal(isSecureUpdateUrl('http://localhost.evil.com/a.exe'), false);
  assert.equal(isSecureUpdateUrl('http://127.0.0.1.evil.com/a.exe'), false);
  assert.equal(isSecureUpdateUrl('https://user:pass@example.com/a.exe'), false);
  for (const url of ['ftp://example.com/a.exe', 'file:///C:/a.exe', 'javascript:alert(1)', '', 'nada']) {
    assert.equal(isSecureUpdateUrl(url), false, url);
  }
});

test('installerFileName e buildInstallerArgs geram nomes seguros e flags silenciosas', () => {
  assert.equal(installerFileName('1.3.0'), 'BananaAni-Setup-1.3.0.exe');
  assert.equal(installerFileName('v1.2.0-beta.1'), 'BananaAni-Setup-1.2.0-beta.1.exe');
  assert.equal(installerFileName(''), 'BananaAni-Setup-update.exe');
  const evil = installerFileName('../../evil name/..');
  assert.equal(/[\\/]/.test(evil), false, evil);
  assert.equal(evil.startsWith('BananaAni-Setup-'), true, evil);
  assert.equal(installerLogFileName('1.3.0'), 'install-1.3.0.log');
  const args = buildInstallerArgs({ logPath: 'C:\\Temp\\install.log' });
  for (const flag of ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/NOCLOSEAPPLICATIONS', '/RELAUNCH=1', '/LOG=C:\\Temp\\install.log']) {
    assert.ok(args.includes(flag), flag);
  }
  assert.equal(args.includes('/CLOSEAPPLICATIONS'), false);
  assert.equal(buildInstallerArgs().some((a) => a.startsWith('/LOG=')), false);
});

test('autoUpdateUnavailableReason só libera cópia instalada no Windows com HTTPS, URL e SHA-256', () => {
  const sha256 = 'b'.repeat(64);
  const ok = { packaged: true, platform: 'win32', installedCopy: true, manifest: { url: 'https://example.com/setup.exe', sha256 } };
  assert.equal(autoUpdateUnavailableReason(ok), null);
  assert.equal(autoUpdateUnavailableReason({ ...ok, manifest: { url: 'http://127.0.0.1:9/setup.exe', sha256 } }), null);
  assert.match(autoUpdateUnavailableReason({ ...ok, packaged: false }), /instalada/i);
  assert.match(autoUpdateUnavailableReason({ ...ok, platform: 'linux' }), /Windows/i);
  assert.match(autoUpdateUnavailableReason({ ...ok, installedCopy: false }), /instalador/i);
  assert.match(autoUpdateUnavailableReason({ ...ok, manifest: { url: '', sha256 } }), /endereço/i);
  assert.match(autoUpdateUnavailableReason({ ...ok, manifest: { url: ok.manifest.url } }), /SHA-256/i);
  assert.match(autoUpdateUnavailableReason({ ...ok, manifest: { url: 'http://example.com/setup.exe', sha256 } }), /HTTPS/i);
});

test('resolveUpdateUrl prioriza a variável de execução e usa a URL do build como padrão', () => {
  assert.equal(resolveUpdateUrl('https://runtime.test/latest.json', 'https://build.test/latest.json'), 'https://runtime.test/latest.json');
  assert.equal(resolveUpdateUrl('  https://runtime.test/latest.json  ', ''), 'https://runtime.test/latest.json');
  assert.equal(resolveUpdateUrl('', 'https://build.test/latest.json'), 'https://build.test/latest.json');
  assert.equal(resolveUpdateUrl('   ', '  https://build.test/latest.json  '), 'https://build.test/latest.json');
  assert.equal(resolveUpdateUrl(undefined, undefined), '');
  assert.equal(resolveUpdateUrl(null, null), '');
  assert.equal(resolveUpdateUrl(123, {}), '');
});

test('updateServerUrlError e normalizeUpdateServerUrl aceitam HTTPS e HTTP só em loopback', () => {
  for (const ok of [
    '',
    '   ',
    'https://updates.exemplo.com/latest.json',
    'https://updates.exemplo.com:8443/bananaani/latest.json?v=1',
    'http://127.0.0.1:47820/latest.json',
    'http://localhost:47820/latest.json',
    'http://[::1]:47820/latest.json',
  ]) {
    assert.equal(updateServerUrlError(ok), null, ok);
  }
  assert.match(updateServerUrlError('http://updates.exemplo.com/latest.json'), /HTTPS/);
  assert.match(updateServerUrlError('ftp://updates.exemplo.com/latest.json'), /HTTPS/);
  assert.match(updateServerUrlError('javascript:alert(1)'), /HTTPS/);
  assert.match(updateServerUrlError('nao-e-url'), /URL completa/);
  assert.match(updateServerUrlError('https://user:pass@updates.exemplo.com/latest.json'), /usuário ou senha/);
  assert.match(updateServerUrlError(`https://exemplo.com/${'a'.repeat(2048)}`), /longo demais/);
  assert.equal(updateServerUrlError(null), null);
  assert.equal(updateServerUrlError(42), null);

  assert.equal(normalizeUpdateServerUrl('  https://updates.exemplo.com/latest.json  '), 'https://updates.exemplo.com/latest.json');
  assert.equal(normalizeUpdateServerUrl('http://127.0.0.1:47820/latest.json'), 'http://127.0.0.1:47820/latest.json');
  assert.equal(normalizeUpdateServerUrl('http://updates.exemplo.com/latest.json'), '');
  assert.equal(normalizeUpdateServerUrl('nao-e-url'), '');
  assert.equal(normalizeUpdateServerUrl(123), '');
  assert.equal(normalizeUpdateServerUrl(null), '');
});

test('resolveUpdateServer aplica a prioridade ambiente > Configurações > build', () => {
  const runtime = 'https://runtime.test/latest.json';
  const setting = 'https://settings.test/latest.json';
  const build = 'https://build.test/latest.json';
  assert.deepEqual(resolveUpdateServer({ runtimeUrl: runtime, settingUrl: setting, buildUrl: build }), {
    url: runtime,
    source: 'env',
  });
  assert.deepEqual(resolveUpdateServer({ runtimeUrl: '  ', settingUrl: setting, buildUrl: build }), {
    url: setting,
    source: 'settings',
  });
  assert.deepEqual(resolveUpdateServer({ runtimeUrl: '', settingUrl: 'http://externo.test/latest.json', buildUrl: build }), {
    url: build,
    source: 'build',
  });
  assert.deepEqual(resolveUpdateServer({ runtimeUrl: '', settingUrl: '', buildUrl: '' }), { url: '', source: 'none' });
  assert.deepEqual(resolveUpdateServer({}), { url: '', source: 'none' });
  // Configuração HTTP em loopback é aceita; em host público é descartada e cai para o build.
  assert.deepEqual(
    resolveUpdateServer({ settingUrl: 'http://127.0.0.1:47820/latest.json', buildUrl: build }),
    { url: 'http://127.0.0.1:47820/latest.json', source: 'settings' },
  );
  assert.deepEqual(resolveUpdateServer({ settingUrl: 'http://externo.test/latest.json', buildUrl: '' }), {
    url: '',
    source: 'none',
  });
});
