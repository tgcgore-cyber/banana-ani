import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeHistory } from '../../src/shared/mergeHistory.ts';

const entry = (episodeId, updatedAt, extra = {}) => ({
  animeId: '101',
  animeTitle: 'Aventura Estelar',
  animeCover: 'cover.jpg',
  episodeId,
  episodeNumber: episodeId,
  episodeTitle: `Ep ${episodeId}`,
  position: 0,
  duration: 100,
  percentage: 0.1,
  updatedAt,
  completed: false,
  ...extra,
});

test('mergeHistory mantém a versão mais recente de cada episódio e ordena por updatedAt', () => {
  const existing = [entry('e1', 100), entry('e2', 300)];
  const incoming = [entry('e1', 200, { position: 50 }), entry('e2', 100, { position: 9 }), entry('e3', 250)];
  const out = mergeHistory(existing, incoming);
  assert.deepEqual(out.map((h) => h.episodeId), ['e2', 'e3', 'e1']);
  assert.equal(out.find((h) => h.episodeId === 'e2').updatedAt, 300);
  assert.equal(out.find((h) => h.episodeId === 'e2').position, 0);
  assert.equal(out.find((h) => h.episodeId === 'e1').updatedAt, 200);
  assert.equal(out.find((h) => h.episodeId === 'e1').position, 50);
  assert.deepEqual(out.find((h) => h.episodeId === 'e3'), entry('e3', 250));
});

test('mergeHistory aceita apenas itens válidos e não muta as entradas', () => {
  const existing = [entry('e1', 100), null, { episodeId: '', updatedAt: 999 }];
  const incoming = [undefined, entry('e2', 150)];
  const out = mergeHistory(existing, incoming);
  assert.deepEqual(out.map((h) => h.episodeId), ['e2', 'e1']);
  assert.notEqual(out[1], existing[0], 'cria cópias dos itens');
  assert.deepEqual(mergeHistory([], []), []);
});

test('mergeHistory em empate mantém o item existente', () => {
  const existing = [entry('e1', 100, { position: 12 })];
  const incoming = [entry('e1', 100, { position: 99 })];
  const out = mergeHistory(existing, incoming);
  assert.equal(out.length, 1);
  assert.equal(out[0].position, 12);
});

test('mergeHistory trata updatedAt ausente como zero', () => {
  const existing = [{ ...entry('e1', 0), updatedAt: undefined }];
  const incoming = [entry('e1', 5)];
  assert.equal(mergeHistory(existing, incoming)[0].updatedAt, 5);
  const zero = mergeHistory(existing, [{ ...entry('e1', 0), updatedAt: undefined }]);
  assert.equal(zero.length, 1);
});
