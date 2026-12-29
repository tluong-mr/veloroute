import test from 'node:test';
import assert from 'node:assert/strict';
import {
  keepTogetherFactor,
  rampKeepTogetherFactor,
  applyKeepTogetherSpeed,
  mainGroupDistance,
  joinDistance,
} from '../src/keepTogether.js';

const f = (distM, speedMps = 8, stale = false) => ({ distM, speedMps, stale });

test('factor is 1 when alone, stopped, or friends are stale or stopped', () => {
  assert.equal(keepTogetherFactor(100, 8, []), 1);
  assert.equal(keepTogetherFactor(100, 0, [f(200)]), 1);
  assert.equal(keepTogetherFactor(100, 8, [f(200, 8, true), f(300, 0)]), 1);
});

test('the leader slows and the follower speeds up equally within main group', () => {
  assert.ok(Math.abs(keepTogetherFactor(120, 8, [f(100)]) - 0.9) < 1e-9);
  assert.ok(Math.abs(keepTogetherFactor(100, 8, [f(120)]) - 1.1) < 1e-9);
});

test('distant straggler (> 100 m back) does not slow the main group and gets >= 1.6x up to 4x boost', () => {
  // Leader should not be slowed by a straggler 500 m back
  assert.equal(keepTogetherFactor(1000, 8, [f(500, 8)]), 1);
  // Straggler 500 m back gets at least 1.6x boost
  const boostFlat = keepTogetherFactor(500, 8, [f(1000, 8)]);
  assert.ok(boostFlat >= 1.6 && boostFlat <= 4.0);
  // Slow climber (2 m/s) chasing faster climber (6 m/s) gets > 1.6x boost up to 4x
  const boostClimb = keepTogetherFactor(500, 2, [f(1000, 6)]);
  assert.equal(boostClimb, 4.0);
});

test('ramp limits factor change to 0.1x per second', () => {
  assert.ok(Math.abs(rampKeepTogetherFactor(1.0, 1.6, 1.0) - 1.1) < 1e-9);
  assert.ok(Math.abs(rampKeepTogetherFactor(1.0, 0.4, 2.0) - 0.8) < 1e-9);
  assert.equal(rampKeepTogetherFactor(1.0, 1.05, 1.0), 1.05);
});

test('applied speed is capped at 40 m/s even with 4x boost on descent', () => {
  assert.equal(applyKeepTogetherSpeed(25, 4.0), 40);
  assert.equal(applyKeepTogetherSpeed(15, 3.0), 40);
  assert.equal(applyKeepTogetherSpeed(10, 1.5), 15);
});

test('mainGroupDistance ignores distant stragglers', () => {
  assert.equal(mainGroupDistance([f(3000), f(2920), f(1800)]), 2920);
  assert.equal(mainGroupDistance([f(3000, 0), f(2900, 8, true)]), null);
});

test('rejoin distance', () => {
  assert.equal(joinDistance({ keep: true, savedS: 500, groupS: 2000 }), 2000);
  assert.equal(joinDistance({ keep: false, savedS: 500, groupS: 2000 }), 500);
  assert.equal(joinDistance({ keep: true, savedS: 500, groupS: null }), 500);
  assert.equal(joinDistance({ keep: false, savedS: null, groupS: 2000 }), 0);
});
