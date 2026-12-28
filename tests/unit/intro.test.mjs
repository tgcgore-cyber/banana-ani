import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSkipIntro,
  formatIntroDuration,
  formatIntroRange,
  introLength,
  normalizeIntroRange,
  resolveIntroRange,
} from '../../src/shared/intro.ts';

test('normalizeIntroRange aceita intervalo { start, end }', () => {
  assert.deepEqual(normalizeIntroRange({ start: 90, end: 180 }), { start: 90, end: 180 });
  assert.deepEqual(normalizeIntroRange({ start: 12.9, end: 45.2 }), { start: 12, end: 45 });
  assert.deepEqual(normalizeIntroRange({ start: '30', end: '75' }), { start: 30, end: 75 });
});

test('normalizeIntroRange limita o intervalo aos limites aceitos', () => {
  assert.deepEqual(normalizeIntroRange({ start: -10, end: 45 }), { start: 0, end: 45 });
  assert.deepEqual(normalizeIntroRange({ start: 90, end: 9999 }), { start: 90, end: 600 });
  assert.deepEqual(normalizeIntroRange({ start: 700, end: 800 }), { start: 599, end: 600 });
});

test('normalizeIntroRange aceita o formato legado numérico (duração a partir de 0)', () => {
  assert.deepEqual(normalizeIntroRange(45), { start: 0, end: 45 });
  assert.deepEqual(normalizeIntroRange('45'), { start: 0, end: 45 });
  assert.deepEqual(normalizeIntroRange(42.6), { start: 0, end: 43 });
  assert.deepEqual(normalizeIntroRange(2), { start: 0, end: 5 });
  assert.deepEqual(normalizeIntroRange(999), { start: 0, end: 300 });
});

test('normalizeIntroRange rejeita valores inválidos ou invertidos', () => {
  assert.equal(normalizeIntroRange(null), null);
  assert.equal(normalizeIntroRange(undefined), null);
  assert.equal(normalizeIntroRange(NaN), null);
  assert.equal(normalizeIntroRange('abc'), null);
  assert.equal(normalizeIntroRange({}), null);
  assert.equal(normalizeIntroRange({ start: 60, end: 60 }), null);
  assert.equal(normalizeIntroRange({ start: 120, end: 60 }), null);
  assert.equal(normalizeIntroRange({ start: 0, end: 0 }), null);
  assert.equal(normalizeIntroRange([1, 2]), null);
  assert.equal(resolveIntroRange(undefined), null);
  assert.deepEqual(resolveIntroRange({ start: 15, end: 75 }), { start: 15, end: 75 });
});

test('introLength e formatIntroRange descrevem o intervalo', () => {
  assert.equal(introLength({ start: 90, end: 180 }), 90);
  assert.equal(introLength(null), 0);
  assert.equal(formatIntroRange({ start: 90, end: 180 }), '1:30–3:00');
  assert.equal(formatIntroRange({ start: 0, end: 45 }), '0:00–0:45');
  assert.equal(formatIntroRange(null), '');
});

test('canSkipIntro só atua dentro do intervalo configurado (sem fallback global)', () => {
  const range = { start: 90, end: 180 };
  assert.equal(canSkipIntro(null, 10), false);
  assert.equal(canSkipIntro(undefined, 10), false);
  assert.equal(canSkipIntro(range, 89), false);
  assert.equal(canSkipIntro(range, 90), true);
  assert.equal(canSkipIntro(range, 120), true);
  assert.equal(canSkipIntro(range, 179.4), true, 'ainda dentro do intervalo');
  assert.equal(canSkipIntro(range, 179.6), false, 'perto demais do fim');
  assert.equal(canSkipIntro(range, 179.9, 300), false);
  assert.equal(canSkipIntro(range, 180), false);
  // Episódio mais curto que o fim do intervalo: o botão some perto do final.
  assert.equal(canSkipIntro(range, 140, 140.2), false);
});

test('formatIntroDuration formata M:SS', () => {
  assert.equal(formatIntroDuration(90), '1:30');
  assert.equal(formatIntroDuration(5), '0:05');
  assert.equal(formatIntroDuration(0), '0:00');
  assert.equal(formatIntroDuration(65.4), '1:05');
  assert.equal(formatIntroDuration(-3), '0:00');
  assert.equal(formatIntroDuration(NaN), '0:00');
});
