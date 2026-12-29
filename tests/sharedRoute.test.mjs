import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/gpx.js';
import { toSharedRoute, fromSharedRoute } from '../src/sharedRoute.js';

function makeStraightRoute(numPoints, stepMeters = 10, name = 'Bay Trail') {
  const latStep = stepMeters / 111194.9266;
  const raw = [];
  for (let i = 0; i < numPoints; i++) {
    raw.push({
      lat: 37.5 + i * latStep,
      lon: -122.3,
      rawEle: 10 + (i % 20) * 0.5,
      timeMs: 1700000000000 + i * 1000,
      elapsedSec: i,
      power: 210,
      hr: 148,
      cad: 88,
    });
  }
  return buildRoute(name, raw);
}

const route = makeStraightRoute(501, 10); // 5 km
const shortRoute = makeStraightRoute(81, 10); // 800 m
const hugeRoute = makeStraightRoute(40000, 2); // 80 km

test('shares only name and coordinates', () => {
  const shared = toSharedRoute(route);
  assert.deepEqual(Object.keys(shared).sort(), ['name', 'pts']);
  assert.ok(shared.pts.every((p) => p.length === 3));
});

test('hides 200 m at each end', () => {
  const len = fromSharedRoute(toSharedRoute(route)).totalDistanceM;
  assert.ok(Math.abs(len - 4600) <= 20, `expected ~4600, got ${len}`);
});

test('refuses to trim a route under 1 km', () => {
  assert.throws(() => toSharedRoute(shortRoute), /too short to hide/);
});

test('trimM 0 keeps the full length', () => {
  const len = fromSharedRoute(toSharedRoute(route, { trimM: 0 })).totalDistanceM;
  assert.ok(Math.abs(len - route.totalDistanceM) < 5);
});

test('a 40,000 point route stays under 120 KB and caps at 3,000 points', () => {
  const shared = toSharedRoute(hugeRoute);
  assert.equal(shared.pts.length, 3000);
  assert.ok(JSON.stringify(shared).length < 120_000);
});

test('rebuilt route strips power, hr, cad and timeMs', () => {
  const rebuilt = fromSharedRoute(toSharedRoute(route));
  assert.equal(rebuilt.hasPower, false);
  assert.equal(rebuilt.points[0].power, null);
  assert.equal(rebuilt.points[0].hr, null);
  assert.equal(rebuilt.points[0].timeMs, null);
  assert.equal(rebuilt.points[0].elapsedSec, 0);
});

test('rejects bad input', () => {
  const badInputs = [
    null,
    {},
    { name: 'x', pts: [[1, 2, 3]] },
    { name: 'x', pts: [[1, 2, 3], ['a', 2, 3]] },
    { name: 'x', pts: [[95, 2, 3], [1, 2, 3]] },
    { name: 'x', pts: [[1, 185, 3], [1, 2, 3]] },
    { name: 'x', pts: [[1, 2, NaN], [1, 2, 3]] },
  ];
  for (const bad of badInputs) {
    assert.throws(() => fromSharedRoute(bad), /Invalid shared route/);
  }
});
