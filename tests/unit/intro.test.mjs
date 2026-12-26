import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatIntroDuration,
  resolveIntroDuration,
} from '../../src/shared/intro.ts';

test('resolveIntroDuration prioriza o ajuste por anime', () => {
  assert.equal(resolveIntroDuration(45, 90), 45);
  assert.equal(resolveIntroDuration('45', 90), 45);
  assert.equal(resolveIntroDuration(42.6, 90), 43);
});

test('resolveIntroDuration usa o global como fallback quando não há ajuste', () => {
  assert.equal(resolveIntroDuration(null, 90), 90);
  assert.equal(resolveIntroDuration(undefined, 90), 90);
  assert.equal(resolveIntroDuration(NaN, 90), 90);
  assert.equal(resolveIntroDuration(undefined, 12), 12);
});

test('resolveIntroDuration limita a 5–300s e cai para 90s se ambos forem inválidos', () => {
  assert.equal(resolveIntroDuration(2, 90), 5);
  assert.equal(resolveIntroDuration(999, 90), 300);
  assert.equal(resolveIntroDuration(null, 0), 5);
  assert.equal(resolveIntroDuration(null, 999), 300);
  assert.equal(resolveIntroDuration(null, NaN), 90);
  assert.equal(resolveIntroDuration(undefined, undefined), 90);
});

test('formatIntroDuration formata M:SS', () => {
  assert.equal(formatIntroDuration(90), '1:30');
  assert.equal(formatIntroDuration(5), '0:05');
  assert.equal(formatIntroDuration(0), '0:00');
  assert.equal(formatIntroDuration(65.4), '1:05');
  assert.equal(formatIntroDuration(-3), '0:00');
  assert.equal(formatIntroDuration(NaN), '0:00');
});
