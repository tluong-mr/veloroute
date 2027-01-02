import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, makeRoomCode } from '../src/room.js';

const SAMPLE_SHARED = {
  name: 'Bay Trail',
  pts: [
    [37.5, -122.3, 10],
    [37.51, -122.3, 12],
    [37.52, -122.3, 15],
  ],
};

function makeHub() {
  const peers = new Set();
  const dropped = new Set();
  const log = [];

  return {
    log,
    drop(transport, flag) {
      if (flag) dropped.add(transport);
      else dropped.delete(transport);
    },
    connect() {
      const msgListeners = [];
      const statusListeners = [];
      const transport = {
        send(event, payload) {
          if (dropped.has(transport)) return;
          const cloned = JSON.parse(JSON.stringify(payload));
          log.push({ from: transport, event, payload: cloned });
          for (const other of peers) {
            if (other === transport || dropped.has(other)) continue;
            for (const fn of other._msgListeners) {
              fn(event, JSON.parse(JSON.stringify(cloned)));
            }
          }
        },
        onMessage(fn) {
          msgListeners.push(fn);
        },
        onStatus(fn) {
          statusListeners.push(fn);
        },
        close() {
          peers.delete(transport);
        },
        _msgListeners: msgListeners,
        _statusListeners: statusListeners,
      };
      peers.add(transport);
      return transport;
    },
  };
}

function advanceAll(rooms, startMs, durationMs, stepMs = 100, telemetryFn = () => ({})) {
  for (let t = startMs; t <= startMs + durationMs; t += stepMs) {
    for (const r of rooms) {
      r.tick(t, telemetryFn(r, t));
    }
  }
  return startMs + durationMs;
}

test('makeRoomCode creates 10-character unambiguous codes', () => {
  const c = makeRoomCode();
  assert.equal(c.length, 10);
  assert.match(c, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
});

test('newcomer receives the route', () => {
  const hub = makeHub();
  const a = new Room({ code: 'TEST1', id: 'a', name: 'Alice', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const b = new Room({ code: 'TEST1', id: 'b', name: 'Bob', transport: hub.connect() });
  let readyPayload = null;
  b.onReady = (p) => { readyPayload = p; };

  advanceAll([a, b], 0, 1000);
  assert.ok(readyPayload);
  assert.deepEqual(readyPayload.shared.pts, SAMPLE_SHARED.pts);
  assert.equal(readyPayload.keep, true);
  assert.equal(b.phase, 'lobby');
});

test('only one rider answers a request', () => {
  const hub = makeHub();
  const a = new Room({ code: 'TEST2', id: 'a', name: 'A', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const b = new Room({ code: 'TEST2', id: 'b', name: 'B', transport: hub.connect() });
  const c = new Room({ code: 'TEST2', id: 'c', name: 'C', transport: hub.connect() });

  let t = advanceAll([a, b, c], 0, 3500);
  assert.equal(b.phase, 'lobby');
  assert.equal(c.phase, 'lobby');

  hub.log.length = 0;
  const d = new Room({ code: 'TEST2', id: 'd', name: 'D', transport: hub.connect() });
  advanceAll([a, b, c, d], t + 100, 1000);

  const snaps = hub.log.filter((m) => m.event === 'snap');
  assert.equal(snaps.length, 1);
  assert.equal(d.phase, 'lobby');
});

test('asks someone else if the first does not answer', () => {
  const hub = makeHub();
  const ta = hub.connect();
  const tb = hub.connect();
  const a = new Room({ code: 'TEST3', id: 'a', name: 'A', transport: ta, shared: SAMPLE_SHARED, keep: true });
  const b = new Room({ code: 'TEST3', id: 'b', name: 'B', transport: tb });

  let t = advanceAll([a, b], 0, 3500);
  assert.equal(b.phase, 'lobby');

  hub.drop(ta, true);
  const d = new Room({ code: 'TEST3', id: 'd', name: 'D', transport: hub.connect() });
  advanceAll([a, b, d], t + 100, 7000);
  assert.equal(d.phase, 'lobby');
});

test('anyone can start', () => {
  const hub = makeHub();
  const a = new Room({ code: 'TEST4', id: 'a', name: 'A', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const b = new Room({ code: 'TEST4', id: 'b', name: 'B', transport: hub.connect() });

  const countdownA = [];
  const countdownB = [];
  let startA = null;
  let startB = null;
  a.onCountdown = (n) => countdownA.push(n);
  b.onCountdown = (n) => countdownB.push(n);
  a.onStarted = () => { startA = a._nowMs; };
  b.onStarted = () => { startB = b._nowMs; };

  let t = advanceAll([a, b], 0, 1000);
  b.start();
  advanceAll([a, b], t + 100, 5500);

  assert.equal(a.phase, 'riding');
  assert.equal(b.phase, 'riding');
  assert.ok(Math.abs(startA - startB) <= 200);
  assert.deepEqual(countdownA, [5, 4, 3, 2, 1]);
  assert.deepEqual(countdownB, [5, 4, 3, 2, 1]);
});

test('a lost start message still starts', () => {
  const hub = makeHub();
  const ta = hub.connect();
  const tb = hub.connect();
  const a = new Room({ code: 'TEST5', id: 'a', name: 'A', transport: ta, shared: SAMPLE_SHARED, keep: true });
  const b = new Room({ code: 'TEST5', id: 'b', name: 'B', transport: tb });

  let t = advanceAll([a, b], 0, 1000);
  hub.drop(tb, true);
  a.start();
  hub.drop(tb, false);

  t = advanceAll([a, b], t + 100, 5000);
  assert.equal(a.phase, 'riding');
  advanceAll([a, b], t + 100, 1500);
  assert.equal(b.phase, 'riding');
});

test('late joiner gets the main group position (ignoring distant straggler)', () => {
  const hub = makeHub();
  const a = new Room({ code: 'TEST6', id: 'a', name: 'A', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const b = new Room({ code: 'TEST6', id: 'b', name: 'B', transport: hub.connect() });
  const s = new Room({ code: 'TEST6', id: 's', name: 'Straggler', transport: hub.connect() });

  let t = advanceAll([a, b, s], 0, 1000);
  a.start();
  t = advanceAll([a, b, s], t + 100, 6500, 100, (r) => {
    if (r === a) return { distM: 3000, speedMps: 8, watts: 200 };
    if (r === b) return { distM: 2900, speedMps: 8, watts: 180 };
    return { distM: 1200, speedMps: 8, watts: 120 };
  });

  const c = new Room({ code: 'TEST6', id: 'c', name: 'C', transport: hub.connect() });
  let ready = null;
  c.onReady = (p) => { ready = p; };
  advanceAll([a, b, s, c], t + 100, 1500, 100, (r) => {
    if (r === a) return { distM: 3000, speedMps: 8, watts: 200 };
    if (r === b) return { distM: 2900, speedMps: 8, watts: 180 };
    if (r === s) return { distM: 1200, speedMps: 8, watts: 120 };
    return {};
  });

  assert.ok(ready);
  assert.equal(ready.go, true);
  assert.ok(Math.abs(ready.groupS - 2900) <= 20, `expected ~2900, got ${ready.groupS}`);
});

test('a reloaded rider is answered', () => {
  const hub = makeHub();
  const a = new Room({ code: 'TEST7', id: 'a', name: 'A', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const tb1 = hub.connect();
  const b1 = new Room({ code: 'TEST7', id: 'b', name: 'B', transport: tb1 });

  let t = advanceAll([a, b1], 0, 1000);
  a.start();
  t = advanceAll([a, b1], t + 100, 6000);
  tb1.close(); // hard reload without bye

  const b2 = new Room({ code: 'TEST7', id: 'b', name: 'B', transport: hub.connect() });
  let ready = false;
  b2.onReady = () => { ready = true; };
  advanceAll([a, b2], t + 100, 1000);
  assert.equal(ready, true);
  assert.equal(b2.phase, 'riding');
});

test('sends at the agreed rate', () => {
  const hub = makeHub();
  const ta = hub.connect();
  const a = new Room({ code: 'TEST8', id: 'a', name: 'A', transport: ta, shared: SAMPLE_SHARED, keep: true });

  // Lobby for 30 s (~10 messages)
  let t = advanceAll([a], 0, 29900);
  const lobbyCount = hub.log.filter((m) => m.from === ta && m.event === 'state').length;
  assert.ok(lobbyCount >= 9 && lobbyCount <= 11, `expected 10±1 in lobby, got ${lobbyCount}`);

  // Start and ride for 30 s (~30 messages)
  a.start();
  t = advanceAll([a], t + 100, 5100);
  assert.equal(a.phase, 'riding');
  hub.log.length = 0;
  advanceAll([a], t + 100, 29900);
  const ridingCount = hub.log.filter((m) => m.from === ta && m.event === 'state').length;
  assert.ok(ridingCount >= 29 && ridingCount <= 31, `expected 30±1 riding, got ${ridingCount}`);
});

test('ninth rider is refused', () => {
  const hub = makeHub();
  const rooms = [
    new Room({ code: 'TEST9', id: 'r1', name: 'R1', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true }),
  ];
  for (let i = 2; i <= 8; i++) {
    rooms.push(new Room({ code: 'TEST9', id: `r${i}`, name: `R${i}`, transport: hub.connect() }));
  }

  let t = advanceAll(rooms, 0, 4000);
  const t9 = hub.connect();
  const r9 = new Room({ code: 'TEST9', id: 'r9', name: 'R9', transport: t9 });
  let problem = null;
  r9.onProblem = (p) => { problem = p; };

  t = advanceAll([...rooms, r9], t + 100, 1000);
  assert.equal(problem, 'full');

  hub.log.length = 0;
  advanceAll([...rooms, r9], t + 100, 4000);
  assert.equal(hub.log.filter((m) => m.from === t9).length, 0);
});

test('same id twice warns', () => {
  const hub = makeHub();
  const a1 = new Room({ code: 'TEST10', id: 'dup', name: 'A', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const a2 = new Room({ code: 'TEST10', id: 'dup', name: 'A', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const probs1 = [];
  const probs2 = [];
  a1.onProblem = (p) => probs1.push(p);
  a2.onProblem = (p) => probs2.push(p);

  advanceAll([a1, a2], 0, 7000);
  assert.deepEqual(probs1, ['duplicate']);
  assert.deepEqual(probs2, ['duplicate']);
});

test('empty room uses saved ride', () => {
  const hub = makeHub();
  const a = new Room({
    code: 'TEST11',
    id: 'a',
    name: 'A',
    transport: hub.connect(),
    saved: { shared: SAMPLE_SHARED, keep: false, go: true },
  });
  let ready = null;
  a.onReady = (p) => { ready = p; };

  advanceAll([a], 0, 6500);
  assert.ok(ready);
  assert.equal(ready.keep, false);
  assert.equal(ready.go, true);
  assert.equal(a.phase, 'riding');
});

test('empty room without a saved ride waits', () => {
  const hub = makeHub();
  const ta = hub.connect();
  const a = new Room({ code: 'TEST12', id: 'a', name: 'A', transport: ta });
  const probs = [];
  a.onProblem = (p) => probs.push(p);

  advanceAll([a], 0, 10000);
  assert.deepEqual(probs, ['waiting']);
  const reqs = hub.log.filter((m) => m.from === ta && m.event === 'snap-req');
  assert.ok(reqs.length >= 4);
});

test('bad messages are ignored', () => {
  const hub = makeHub();
  const rawSender = hub.connect();
  const a = new Room({ code: 'TEST13', id: 'a', name: 'A', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const b = new Room({ code: 'TEST13', id: 'b', name: 'B', transport: hub.connect() });

  a.tick(0);
  // Don't tick b so b stays in joining while receiving hostile payloads
  assert.doesNotThrow(() => {
    rawSender.send('state', null);
    rawSender.send('state', {});
    rawSender.send('state', { id: 5 });
    rawSender.send('snap', { to: 'b', shared: { name: 'bad', pts: [[999, 0, 0]] }, keep: true, go: false, count: 1 });
  });
  assert.equal(a.phase, 'lobby');
  assert.equal(b.phase, 'joining');
});

test('leaving removes the rider at once', () => {
  const hub = makeHub();
  const a = new Room({ code: 'TEST14', id: 'a', name: 'A', transport: hub.connect(), shared: SAMPLE_SHARED, keep: true });
  const b = new Room({ code: 'TEST14', id: 'b', name: 'B', transport: hub.connect() });

  let t = advanceAll([a, b], 0, 3500);
  assert.equal(a.riders.list(t).length, 1);

  b.leave();
  a.tick(t + 100);
  assert.equal(a.riders.list(t + 100).length, 0);
});
