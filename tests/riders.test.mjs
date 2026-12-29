import test from 'node:test';
import assert from 'node:assert/strict';
import { parseState, RiderRoster } from '../src/riders.js';
import { applyKeepTogetherSpeed, MAX_BOOSTED_SPEED_MPS } from '../src/keepTogether.js';

const st = (o = {}) => ({ id: 'a', name: 'Ann', s: 100, v: 10, w: 200, has: true, go: true, ...o });

test('parseState rejects bad values', () => {
  for (const bad of [
    null,
    st({ s: NaN }),
    st({ s: -1 }),
    st({ v: 99 }),
    st({ v: 45.1 }),
    st({ w: '200' }),
    st({ id: '' }),
  ]) {
    assert.equal(parseState(bad), null);
  }
});

test('parseState cuts names to 20 characters', () => {
  assert.equal(parseState(st({ name: 'x'.repeat(50) })).name.length, 20);
  assert.equal(parseState(st({ name: '   ' })).name, 'Rider');
});

test('parseState accepts the fastest possible Keep Together boosted speed', () => {
  const maxBoosted = applyKeepTogetherSpeed(25, 4.0);
  assert.equal(maxBoosted, MAX_BOOSTED_SPEED_MPS);
  const parsed = parseState(st({ v: maxBoosted }));
  assert.ok(parsed !== null);
  assert.equal(parsed.v, 40);
});

test('estimates position between updates', () => {
  const r = new RiderRoster();
  r.receive(st(), 0);
  r.advance(500);
  assert.ok(Math.abs(r.list(500)[0].distM - 105) < 0.5);
});

test('stops predicting after 3 s and is stale after 5 s', () => {
  const r = new RiderRoster();
  r.receive(st(), 0);
  for (let t = 100; t <= 6000; t += 100) r.advance(t);
  const a = r.list(6000)[0];
  assert.ok(a.distM <= 131);
  assert.equal(a.stale, true);
});

test('a silent rider is removed after 60 s', () => {
  const r = new RiderRoster();
  r.receive(st(), 0);
  r.advance(60001);
  assert.equal(r.list(60001).length, 0);
});

test('a small correction is smooth, a large one snaps', () => {
  const r = new RiderRoster();
  r.receive(st(), 0);
  r.advance(1000);
  r.receive(st({ s: 115 }), 1000);
  r.advance(1066);
  assert.ok(r.list(1066)[0].distM < 114);
  r.receive(st({ s: 900 }), 1100);
  r.advance(1166);
  assert.ok(r.list(1166)[0].distM > 890);
});
