import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT_AUTO_INTERVAL_MS,
  CONTENT_FOCUS_MIN_INTERVAL_MS,
  UPDATE_AUTO_INITIAL_DELAY_MS,
  UPDATE_AUTO_INTERVAL_MS,
  UPDATE_FOCUS_MIN_INTERVAL_MS,
  shouldRunScheduledCheck,
} from '../../src/shared/updateSchedule.ts';

test('agendamento automático usa atraso inicial e intervalos positivos', () => {
  assert.equal(UPDATE_AUTO_INITIAL_DELAY_MS, 4000);
  assert.equal(UPDATE_AUTO_INTERVAL_MS, 6 * 60 * 60 * 1000);
  assert.equal(UPDATE_FOCUS_MIN_INTERVAL_MS, 30 * 60 * 1000);
  assert.equal(CONTENT_AUTO_INTERVAL_MS, 30 * 60 * 1000);
  assert.equal(CONTENT_FOCUS_MIN_INTERVAL_MS, 5 * 60 * 1000);
  assert.ok(UPDATE_FOCUS_MIN_INTERVAL_MS < UPDATE_AUTO_INTERVAL_MS);
  assert.ok(CONTENT_FOCUS_MIN_INTERVAL_MS < CONTENT_AUTO_INTERVAL_MS);
});

test('shouldRunScheduledCheck respeita o intervalo mínimo desde a última verificação', () => {
  const minute = 60 * 1000;
  assert.equal(shouldRunScheduledCheck(0, 1000, 5 * minute), true);
  assert.equal(shouldRunScheduledCheck(1000, 1000 + 4 * minute, 5 * minute), false);
  assert.equal(shouldRunScheduledCheck(1000, 1000 + 5 * minute, 5 * minute), true);
  assert.equal(shouldRunScheduledCheck(1000, 1000 + 20 * minute, 5 * minute), true);
  assert.equal(shouldRunScheduledCheck(1000, 500, 5 * minute), false);
  assert.equal(shouldRunScheduledCheck(1000, Number.NaN, 5 * minute), false);
  assert.equal(shouldRunScheduledCheck(Number.NaN, 10_000, 5 * minute), true);
  assert.equal(shouldRunScheduledCheck(1000, 1000, 0), true);
  assert.equal(shouldRunScheduledCheck(1000, 999, 0), false);
});
