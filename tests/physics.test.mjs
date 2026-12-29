import test from 'node:test';
import assert from 'node:assert/strict';
import { formatGap } from '../src/physics.js';

test('formatGap', () => {
  assert.equal(formatGap(5, 'metric'), 'EVEN');
  assert.equal(formatGap(42, 'metric'), '+42 m');
  assert.equal(formatGap(-1500, 'metric'), '-1.50 km');
  assert.equal(formatGap(100, 'imperial'), '+328 ft');
  assert.equal(formatGap(-1609.344, 'imperial'), '-1.00 mi');
});
