import test from 'node:test';
import assert from 'node:assert/strict';
import { substeps } from '../src/ticker.js';

const sum = (a) => a.reduce((x, y) => x + y, 0);

test('one second is split into steps of at most 0.1 s', () => {
  const s = substeps(1);
  assert.ok(s.every((x) => x > 0 && x <= 0.1 + 1e-9));
  assert.ok(Math.abs(sum(s) - 1) < 1e-9);
});

test('laptop sleep is capped at 5 s', () => {
  assert.ok(Math.abs(sum(substeps(600)) - 5) < 1e-9);
});

test('zero time gives no steps', () => {
  assert.deepEqual(substeps(0), []);
  assert.deepEqual(substeps(-1), []);
  assert.deepEqual(substeps(NaN), []);
});
