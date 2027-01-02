import { RiderRoster, parseState, sanitizeName } from './riders.js';
import { fromSharedRoute } from './sharedRoute.js';
import { mainGroupDistance } from './keepTogether.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LEN = 10;
const MAX_ROOM_RIDERS = 8;
const SNAP_REQ_INTERVAL_MS = 3000;
const EMPTY_ROOM_TIMEOUT_MS = 6000;
const COUNTDOWN_MS = 5000;
const RIDING_SEND_INTERVAL_MS = 1000;
const LOBBY_SEND_INTERVAL_MS = 3000;

export function makeRoomCode() {
  const bytes = new Uint8Array(ROOM_CODE_LEN);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < ROOM_CODE_LEN; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

export class Room {
  constructor({ code, id, name, transport, shared = null, keep = true, saved = null }) {
    this.code = String(code || '').toUpperCase();
    this.id = String(id || '');
    this.name = sanitizeName(name);
    this.transport = transport;
    this.riders = new RiderRoster();

    this._shared = shared || null;
    this.keep = Boolean(keep);
    this._saved = saved || null;
    this.phase = this._shared ? 'lobby' : 'joining';

    // Public callbacks
    this.onReady = null;
    this.onCountdown = null;
    this.onStarted = null;
    this.onProblem = null;
    this.onStatus = null;

    // Internal timing (driven purely by tick(nowMs))
    this._nowMs = 0;
    this._joinStartMs = null;
    this._lastSnapReqMs = -Infinity;
    this._snapAttempt = 0;
    this._lastStateSendMs = -Infinity;
    this._countdownEndMs = null;
    this._lastCountdownSec = null;
    this._selfState = { distM: 0, speedMps: 0, watts: 0 };

    this._refused = false;
    this._left = false;
    this._warnedDuplicate = false;
    this._warnedWaiting = false;

    this.transport.onMessage((event, payload) => this._handleMessage(event, payload));
    if (typeof this.transport.onStatus === 'function') {
      this.transport.onStatus((status) => {
        if (!this._left && typeof this.onStatus === 'function') {
          this.onStatus(status);
        }
      });
    }
  }

  _emitProblem(kind) {
    if (typeof this.onProblem === 'function') {
      this.onProblem(kind);
    }
  }

  _beginCountdown(nowMs) {
    this.phase = 'countdown';
    this._countdownEndMs = nowMs + COUNTDOWN_MS;
    this._lastCountdownSec = 5;
    if (typeof this.onCountdown === 'function') {
      this.onCountdown(5);
    }
  }

  _enterRiding() {
    this.phase = 'riding';
    this._countdownEndMs = null;
    this._lastCountdownSec = null;
    this._lastStateSendMs = -Infinity; // broadcast go:true promptly on next tick
    if (typeof this.onStarted === 'function') {
      this.onStarted();
    }
  }

  start() {
    if (this._left || this._refused || this.phase !== 'lobby') return;
    this.transport.send('start', {});
    this._beginCountdown(this._nowMs);
  }

  leave() {
    if (this._left) return;
    this._left = true;
    try {
      this.transport.send('bye', { id: this.id });
    } catch {
      // Ignore send errors on leave
    }
    try {
      this.transport.close();
    } catch {
      // Ignore close errors
    }
  }

  tick(nowMs, selfTelemetry = {}) {
    if (this._left || this._refused) return;
    this._nowMs = nowMs;

    if (Number.isFinite(selfTelemetry.distM)) this._selfState.distM = selfTelemetry.distM;
    if (Number.isFinite(selfTelemetry.speedMps)) this._selfState.speedMps = selfTelemetry.speedMps;
    if (Number.isFinite(selfTelemetry.watts)) this._selfState.watts = selfTelemetry.watts;

    this.riders.advance(nowMs);

    if (this.phase === 'joining') {
      if (this._joinStartMs === null) {
        this._joinStartMs = nowMs;
      }

      if (nowMs - this._lastSnapReqMs >= SNAP_REQ_INTERVAL_MS) {
        this._lastSnapReqMs = nowMs;
        this.transport.send('snap-req', { id: this.id, n: this._snapAttempt });
        this._snapAttempt += 1;
      }

      if (nowMs - this._joinStartMs >= EMPTY_ROOM_TIMEOUT_MS) {
        if (this._saved && this._saved.shared) {
          try {
            fromSharedRoute(this._saved.shared);
            this._shared = this._saved.shared;
            this.keep = Boolean(this._saved.keep);
            const go = Boolean(this._saved.go);
            this.phase = go ? 'riding' : 'lobby';
            this._lastStateSendMs = -Infinity;
            if (typeof this.onReady === 'function') {
              this.onReady({ shared: this._shared, keep: this.keep, go, groupS: null });
            }
            if (go && typeof this.onStarted === 'function') {
              this.onStarted();
            }
            return;
          } catch {
            // Invalid saved route; fall through to waiting
          }
        }
        if (!this._warnedWaiting) {
          this._warnedWaiting = true;
          this._emitProblem('waiting');
        }
      }
      return;
    }

    if (this.phase === 'countdown' && this._countdownEndMs !== null) {
      const remainingMs = this._countdownEndMs - nowMs;
      if (remainingMs <= 0) {
        this._enterRiding();
      } else {
        const secsLeft = Math.ceil(remainingMs / 1000);
        if (secsLeft !== this._lastCountdownSec && secsLeft >= 1 && secsLeft <= 5) {
          this._lastCountdownSec = secsLeft;
          if (typeof this.onCountdown === 'function') {
            this.onCountdown(secsLeft);
          }
        }
      }
    }

    const sendInterval =
      this.phase === 'riding' ? RIDING_SEND_INTERVAL_MS : LOBBY_SEND_INTERVAL_MS;
    if (nowMs - this._lastStateSendMs >= sendInterval) {
      this._lastStateSendMs = nowMs;
      this.transport.send('state', {
        id: this.id,
        name: this.name,
        s: Math.max(0, Math.round(this._selfState.distM * 10) / 10),
        v: Math.max(0, Math.min(45, Math.round(this._selfState.speedMps * 100) / 100)),
        w: Math.max(0, Math.min(3000, Math.round(this._selfState.watts))),
        has: Boolean(this._shared),
        go: this.phase === 'riding',
      });
    }
  }

  _handleMessage(event, payload) {
    if (this._left || this._refused) return;
    if (!payload || typeof payload !== 'object') return;

    if (event === 'state') {
      const parsed = parseState(payload);
      if (!parsed) return;

      if (parsed.id === this.id) {
        if (!this._warnedDuplicate) {
          this._warnedDuplicate = true;
          this._emitProblem('duplicate');
        }
        return;
      }

      this.riders.receive(parsed, this._nowMs);

      if (parsed.go && this.phase === 'lobby') {
        this._enterRiding();
      }
      return;
    }

    if (event === 'bye') {
      if (typeof payload.id === 'string' && payload.id.length > 0 && payload.id !== this.id) {
        this.riders.remove(payload.id);
      }
      return;
    }

    if (event === 'start') {
      if (this.phase === 'lobby') {
        this._beginCountdown(this._nowMs);
      }
      return;
    }

    if (event === 'snap-req') {
      const reqId = payload.id;
      const attempt = payload.n;
      if (
        typeof reqId !== 'string' ||
        reqId.length < 1 ||
        reqId.length > 64 ||
        typeof attempt !== 'number' ||
        !Number.isInteger(attempt) ||
        attempt < 0
      ) {
        return;
      }

      if (reqId === this.id) {
        if (!this._warnedDuplicate) {
          this._warnedDuplicate = true;
          this._emitProblem('duplicate');
        }
        return;
      }

      if (!this._shared) return;

      const freshPeers = this.riders
        .list(this._nowMs)
        .filter((r) => !r.stale && r.id !== reqId);

      const answerers = [
        this.id,
        ...freshPeers.filter((r) => r.has).map((r) => r.id),
      ].sort();

      const chosenIndex = attempt % answerers.length;
      if (answerers[chosenIndex] !== this.id) return;

      const activeForGroup = [
        {
          distM: this._selfState.distM,
          speedMps: this._selfState.speedMps,
          stale: false,
        },
        ...freshPeers,
      ];
      const groupS = mainGroupDistance(activeForGroup);
      const count = freshPeers.length + 1;

      this.transport.send('snap', {
        to: reqId,
        shared: this._shared,
        keep: this.keep,
        go: this.phase === 'riding',
        groupS,
        count,
      });
      return;
    }

    if (event === 'snap') {
      if (this.phase !== 'joining') return;
      if (payload.to !== this.id) return;

      if (
        typeof payload.count === 'number' &&
        Number.isFinite(payload.count) &&
        payload.count >= MAX_ROOM_RIDERS
      ) {
        this._refused = true;
        this._emitProblem('full');
        return;
      }

      try {
        fromSharedRoute(payload.shared);
      } catch {
        return;
      }

      this._shared = payload.shared;
      this.keep = Boolean(payload.keep);
      const go = Boolean(payload.go);
      const groupS =
        typeof payload.groupS === 'number' && Number.isFinite(payload.groupS)
          ? payload.groupS
          : null;

      this.phase = go ? 'riding' : 'lobby';
      this._lastStateSendMs = -Infinity;

      if (typeof this.onReady === 'function') {
        this.onReady({ shared: this._shared, keep: this.keep, go, groupS });
      }
      if (go && typeof this.onStarted === 'function') {
        this.onStarted();
      }
    }
  }
}
