import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_APP,
  BACKUP_KIND,
  BACKUP_VERSION,
  buildBackupPayload,
  validateBackupPayload,
} from '../../src/shared/backup.ts';

const historyItem = (episodeId, updatedAt, extra = {}) => ({
  animeId: '101',
  animeTitle: 'Aventura Estelar',
  animeCover: 'cover-101.jpg',
  episodeId,
  seasonId: 's1',
  seasonName: 'T1',
  episodeNumber: episodeId,
  episodeTitle: `Ep ${episodeId}`,
  position: 10,
  duration: 100,
  percentage: 0.25,
  updatedAt,
  completed: false,
  ...extra,
});

const sampleParts = () => ({
  settings: {
    accent: 'banana',
    defaultVolume: 0.8,
    defaultQuality: 'auto',
    autoNextDelay: 3,
    skipIntroEnabled: true,
    autoSkipIntro: true,
    shortcuts: { playPause: 'KeyK', mute: 'KeyM', invalido: 7 },
    token: 'TOKEN_SECRET_123',
    session: { token: 'SESSION_SECRET_456' },
    campoDesconhecido: true,
  },
  history: [historyItem('1012', 3000, { completed: true, percentage: 1 }), historyItem('1011', 2000)],
  favorites: [{ id: '101', title: 'Aventura Estelar', cover: 'cover-101.jpg', genres: ['Ação'] }],
  mangaFavorites: [{ id: '502', title: 'Mangá Exemplo', cover: 'm.jpg', addedAt: 1700000000000 }],
  mangaProgress: [
    {
      mangaId: '502',
      mangaTitle: 'Mangá Exemplo',
      mangaCover: 'm.jpg',
      chapterId: 'ch-2',
      chapterTitle: 'Capítulo 2',
      page: 1,
      totalPages: 3,
      pageProgress: 0.5,
      completed: false,
      updatedAt: 1700000001000,
    },
  ],
  mangaHistory: [
    {
      mangaId: '502',
      mangaTitle: 'Mangá Exemplo',
      mangaCover: 'm.jpg',
      chapterId: 'ch-2',
      chapterTitle: 'Capítulo 2',
      page: 1,
      totalPages: 3,
      progress: 0.5,
      completed: false,
      updatedAt: 1700000001000,
    },
  ],
  mangaChaptersRead: [
    { mangaId: '502', chapterId: 'ch-1' },
    { mangaId: '502', chapterId: 'ch-2' },
    { mangaId: '', chapterId: 'x' },
    null,
  ],
  animeIntro: {
    '101': { start: 90, end: 135 },
    '102': 2,
    '103': 9999,
    '104': 'abc',
    '105': { start: 30, end: 20 },
  },
  contentPrefs: {
    '101': { quality: 'mhd', audio: '1', subtitleId: 'off', extra: 'ignorado' },
    '102': { quality: 42 },
    '103': { quality: '', audio: '0' },
    '104': 'invalido',
  },
});

test('buildBackupPayload monta o cabeçalho e não inclui tokens/sessão', () => {
  const payload = buildBackupPayload(sampleParts(), '2026-01-02T03:04:05.000Z');
  assert.equal(payload.app, BACKUP_APP);
  assert.equal(payload.kind, BACKUP_KIND);
  assert.equal(payload.version, BACKUP_VERSION);
  assert.equal(payload.exportedAt, '2026-01-02T03:04:05.000Z');
  const json = JSON.stringify(payload);
  assert.ok(!json.includes('TOKEN_SECRET_123'));
  assert.ok(!json.includes('SESSION_SECRET_456'));
  assert.ok(!json.includes('campoDesconhecido'));
  assert.ok(!('token' in payload.settings));
  assert.ok(!('session' in payload.settings));
  assert.equal('campoDesconhecido' in payload.settings, false);
  assert.deepEqual(payload.settings.shortcuts, { playPause: 'KeyK', mute: 'KeyM' });
});

test('buildBackupPayload copia os dados e sanitiza listas e mapas', () => {
  const parts = sampleParts();
  const payload = buildBackupPayload(parts);
  assert.equal(typeof payload.exportedAt, 'string');
  assert.ok(!Number.isNaN(Date.parse(payload.exportedAt)));
  assert.notEqual(payload.history[0], parts.history[0], 'itens do histórico são copiados');
  assert.notEqual(payload.favorites[0], parts.favorites[0], 'favoritos são copiados');
  assert.equal(payload.history.length, 2);
  assert.equal(payload.favorites.length, 1);
  assert.equal(payload.mangaFavorites.length, 1);
  assert.equal(payload.mangaProgress.length, 1);
  assert.equal(payload.mangaHistory.length, 1);
  assert.deepEqual(payload.mangaChaptersRead, [
    { mangaId: '502', chapterId: 'ch-1' },
    { mangaId: '502', chapterId: 'ch-2' },
  ]);
  assert.deepEqual(payload.animeIntro, {
    '101': { start: 90, end: 135 },
    '102': { start: 0, end: 5 },
    '103': { start: 0, end: 300 },
  });
  assert.deepEqual(payload.contentPrefs, {
    '101': { quality: 'mhd', audio: '1', subtitleId: 'off' },
    '103': { audio: '0' },
  });
});

test('buildBackupPayload tolera partes ausentes ou inválidas', () => {
  const payload = buildBackupPayload({});
  assert.deepEqual(payload.history, []);
  assert.deepEqual(payload.favorites, []);
  assert.deepEqual(payload.mangaFavorites, []);
  assert.deepEqual(payload.mangaProgress, []);
  assert.deepEqual(payload.mangaHistory, []);
  assert.deepEqual(payload.mangaChaptersRead, []);
  assert.deepEqual(payload.animeIntro, {});
  assert.deepEqual(payload.contentPrefs, {});
  assert.equal(payload.settings, undefined);
  const bad = buildBackupPayload({
    settings: 'x',
    history: 'x',
    animeIntro: [1, 2],
    contentPrefs: null,
    mangaChaptersRead: [{}],
  });
  assert.equal(bad.settings, undefined);
  assert.deepEqual(bad.history, []);
  assert.deepEqual(bad.animeIntro, {});
  assert.deepEqual(bad.contentPrefs, {});
  assert.deepEqual(bad.mangaChaptersRead, []);
});

test('validateBackupPayload aceita o próprio payload (ida e volta)', () => {
  const payload = buildBackupPayload(sampleParts(), '2026-01-02T03:04:05.000Z');
  const restored = validateBackupPayload(JSON.parse(JSON.stringify(payload)));
  assert.deepEqual(restored, payload);
});

test('validateBackupPayload aceita backup legado do TomaPC 1.3.0 e devolve o cabeçalho novo', () => {
  const legacy = {
    app: 'TomaPC',
    kind: 'tomapc-backup',
    version: 1,
    exportedAt: '2026-01-02T03:04:05.000Z',
    settings: { accent: 'tomato', shortcuts: { playPause: 'KeyK' } },
    history: [historyItem('e1', 100)],
    favorites: [{ id: '101', title: 'Aventura Estelar', cover: 'cover-101.jpg' }],
  };
  const out = validateBackupPayload(legacy);
  assert.equal(out.app, BACKUP_APP);
  assert.equal(out.kind, BACKUP_KIND);
  assert.equal(out.version, BACKUP_VERSION);
  assert.equal(out.exportedAt, '2026-01-02T03:04:05.000Z');
  assert.deepEqual(out.settings, { accent: 'tomato', shortcuts: { playPause: 'KeyK' } });
  assert.equal(out.history.length, 1);
  assert.equal(out.favorites.length, 1);
  const exported = buildBackupPayload(out);
  assert.equal(exported.app, 'Banana Ani');
  assert.equal(exported.kind, 'bananaani-backup');
});

test('validateBackupPayload rejeita arquivos que não são backups do Banana Ani', () => {
  assert.throws(() => validateBackupPayload(null), /inválido/i);
  assert.throws(() => validateBackupPayload([]), /inválido/i);
  assert.throws(() => validateBackupPayload('texto'), /inválido/i);
  assert.throws(() => validateBackupPayload({ app: 'Outro', kind: BACKUP_KIND, version: 1 }), /não é um backup/i);
  assert.throws(() => validateBackupPayload({ app: BACKUP_APP, kind: 'outro', version: 1 }), /não é um backup/i);
  assert.throws(() => validateBackupPayload({ app: 'TomaPC', kind: BACKUP_KIND, version: 1 }), /não é um backup/i);
  assert.throws(() => validateBackupPayload({ app: BACKUP_APP, kind: 'tomapc-backup', version: 1 }), /não é um backup/i);
  assert.throws(() => validateBackupPayload({ app: BACKUP_APP, kind: BACKUP_KIND, version: 2 }), /versão de backup/i);
});

test('validateBackupPayload normaliza dados, ignora campos extras e descarta inválidos', () => {
  const raw = {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: 123,
    token: 'TOKEN_SECRET_123',
    session: { token: 'SESSION_SECRET_456' },
    settings: { accent: 'banana', token: 'TOKEN_SECRET_123', shortcuts: { playPause: 'KeyK', lixo: 1 } },
    history: [
      { episodeId: 'e1', animeId: '101', updatedAt: 100, percentage: 2, position: 'abc' },
      { episodeId: 'e1', animeId: '101', updatedAt: 200, percentage: -1, position: 50, completed: 1 },
      { episodeId: 'e2', animeId: '102', updatedAt: 'x', duration: 60 },
      { animeId: 'sem-episode' },
      null,
      'lixo',
    ],
    favorites: [{ id: '101', title: 'Aventura Estelar' }, { id: '102' }, { title: 'sem id' }],
    mangaFavorites: [{ id: '502', title: 'Mangá Exemplo' }, { id: 'x' }],
    mangaProgress: [
      { mangaId: '502', chapterId: 'ch-1', page: -3, totalPages: 0, pageProgress: 5, completed: 1 },
      { mangaId: '502' },
    ],
    mangaHistory: [{ mangaId: '502', chapterId: 'ch-1', page: 1.9, totalPages: 2.9, progress: -2 }],
    mangaChaptersRead: [{ mangaId: '502', chapterId: 'ch-1' }, { mangaId: '502', chapterId: 9 }, { mangaId: '502' }],
    animeIntro: {
      '101': 1,
      '102': 1000,
      '103': 'x',
      '104': { start: 30, end: 90 },
      '105': { start: 120, end: 60 },
      '106': { start: 0, end: 0 },
    },
    contentPrefs: { '101': { quality: 'fhd', lixo: 'x' }, '102': { audio: 3 }, '103': 'nada' },
  };
  const out = validateBackupPayload(raw);
  const json = JSON.stringify(out);
  assert.ok(!json.includes('TOKEN_SECRET_123'));
  assert.ok(!json.includes('SESSION_SECRET_456'));
  assert.equal(out.exportedAt, '');
  assert.deepEqual(out.settings, { accent: 'banana', shortcuts: { playPause: 'KeyK' } });

  assert.equal(out.history.length, 2);
  const e1 = out.history.find((h) => h.episodeId === 'e1');
  const e2 = out.history.find((h) => h.episodeId === 'e2');
  assert.equal(e1.updatedAt, 200);
  assert.equal(e1.position, 50);
  assert.equal(e1.percentage, 0);
  assert.equal(e1.completed, true);
  assert.equal(e2.position, 0);
  assert.equal(e2.duration, 60);
  assert.equal(typeof e2.updatedAt, 'number');
  assert.ok(Number.isFinite(e2.updatedAt));

  assert.deepEqual(out.favorites.map((f) => f.id), ['101']);
  assert.equal(out.favorites[0].cover, '');
  assert.deepEqual(out.mangaFavorites.map((f) => f.id), ['502']);
  assert.equal(typeof out.mangaFavorites[0].addedAt, 'number');

  assert.equal(out.mangaProgress.length, 1);
  assert.equal(out.mangaProgress[0].page, 0);
  assert.equal(out.mangaProgress[0].totalPages, 1);
  assert.equal(out.mangaProgress[0].pageProgress, 1);
  assert.equal(out.mangaProgress[0].completed, true);

  assert.equal(out.mangaHistory.length, 1);
  assert.equal(out.mangaHistory[0].page, 1);
  assert.equal(out.mangaHistory[0].totalPages, 2);
  assert.equal(out.mangaHistory[0].progress, 0);
  assert.equal(out.mangaHistory[0].completed, false);

  assert.deepEqual(out.mangaChaptersRead, [{ mangaId: '502', chapterId: 'ch-1' }]);
  assert.deepEqual(out.animeIntro, {
    '101': { start: 0, end: 5 },
    '102': { start: 0, end: 300 },
    '104': { start: 30, end: 90 },
  });
  assert.deepEqual(out.contentPrefs, { '101': { quality: 'fhd' } });
});

test('validateBackupPayload aceita backup mínimo com listas vazias', () => {
  const out = validateBackupPayload({ app: BACKUP_APP, kind: BACKUP_KIND, version: BACKUP_VERSION });
  assert.deepEqual(out.history, []);
  assert.deepEqual(out.favorites, []);
  assert.deepEqual(out.mangaFavorites, []);
  assert.deepEqual(out.mangaProgress, []);
  assert.deepEqual(out.mangaHistory, []);
  assert.deepEqual(out.mangaChaptersRead, []);
  assert.deepEqual(out.animeIntro, {});
  assert.deepEqual(out.contentPrefs, {});
  assert.equal(out.settings, undefined);
  assert.equal(out.exportedAt, '');
});
