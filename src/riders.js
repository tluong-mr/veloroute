/**
 * Friends' live state validation, dead-reckoning interpolation, staleness, and palette.
 */

export const MAX_VALID_SPEED_MPS = 45;
export const MAX_NAME_LENGTH = 20;
const PREDICT_STOP_MS = 3000;
const STALE_MS = 5000;
const REMOVE_MS = 60000;
const SNAP_THRESHOLD_M = 50;

// 8 high-contrast colours readable on satellite imagery (excludes rider orange #f97316 & ghost purple #c084fc)
export const RIDER_PALETTE = [
  '#22d3ee', // cyan
  '#4ade80', // green
  '#facc15', // yellow
  '#f472b6', // pink
  '#60a5fa', // sky blue
  '#2dd4bf', // teal
  '#a3e635', // lime
  '#fb7185', // rose
];

export function sanitizeName(raw) {
  if (typeof raw !== 'string') return 'Rider';
  const trimmed = raw.trim().slice(0, MAX_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : 'Rider';
}

export function parseState(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const { id, name, s, v, w, has, go } = payload;

  if (typeof id !== 'string' || id.length < 1 || id.length > 64) return null;
  if (typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s > 1_000_000) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_VALID_SPEED_MPS) return null;
  if (typeof w !== 'number' || !Number.isFinite(w) || w < 0 || w > 3000) return null;
  if (typeof has !== 'boolean' || typeof go !== 'boolean') return null;

  return {
    id,
    name: sanitizeName(name),
    s,
    v,
    w: Math.round(w),
    has,
    go,
  };
}

export class RiderRoster {
  constructor() {
    this._riders = new Map();
    this._lastAdvanceMs = null;
  }

  _pickColor() {
    const used = new Set();
    for (const r of this._riders.values()) {
      used.add(r.color);
    }
    for (const c of RIDER_PALETTE) {
      if (!used.has(c)) return c;
    }
    return RIDER_PALETTE[this._riders.size % RIDER_PALETTE.length];
  }

  receive(state, nowMs) {
    const parsed = parseState(state);
    if (!parsed) return false;

    const existing = this._riders.get(parsed.id);
    if (!existing) {
      this._riders.set(parsed.id, {
        id: parsed.id,
        name: parsed.name,
        color: this._pickColor(),
        shownDistM: parsed.s,
        targetDistM: parsed.s,
        speedMps: parsed.v,
        watts: parsed.w,
        has: parsed.has,
        go: parsed.go,
        lastUpdateMs: nowMs,
      });
    } else {
      existing.name = parsed.name;
      existing.targetDistM = parsed.s;
      existing.speedMps = parsed.v;
      existing.watts = parsed.w;
      existing.has = parsed.has;
      existing.go = parsed.go;
      existing.lastUpdateMs = nowMs;
      if (Math.abs(existing.targetDistM - existing.shownDistM) > SNAP_THRESHOLD_M) {
        existing.shownDistM = existing.targetDistM;
      }
    }

    if (this._lastAdvanceMs === null) {
      this._lastAdvanceMs = nowMs;
    }
    return true;
  }

  remove(id) {
    this._riders.delete(id);
  }

  clear() {
    this._riders.clear();
    this._lastAdvanceMs = null;
  }

  advance(nowMs) {
    const prevMs = this._lastAdvanceMs === null ? nowMs : this._lastAdvanceMs;
    const dtSec = Math.max(0, Math.min(5, (nowMs - prevMs) / 1000));
    this._lastAdvanceMs = nowMs;

    for (const [id, r] of this._riders.entries()) {
      const ageMs = nowMs - r.lastUpdateMs;
      if (ageMs > REMOVE_MS) {
        this._riders.delete(id);
        continue;
      }

      if (dtSec > 0) {
        if (ageMs <= PREDICT_STOP_MS) {
          r.targetDistM += r.speedMps * dtSec;
          r.shownDistM += r.speedMps * dtSec;
        }
        const err = r.targetDistM - r.shownDistM;
        if (Math.abs(err) > SNAP_THRESHOLD_M) {
          r.shownDistM = r.targetDistM;
        } else {
          r.shownDistM += err * Math.min(1, 2 * dtSec);
        }
      }
    }
  }

  list(nowMs) {
    const out = [];
    for (const r of this._riders.values()) {
      const ageMs = nowMs - r.lastUpdateMs;
      if (ageMs > REMOVE_MS) continue;
      out.push({
        id: r.id,
        name: r.name,
        color: r.color,
        distM: r.shownDistM,
        speedMps: r.speedMps,
        watts: r.watts,
        has: r.has,
        go: r.go,
        stale: ageMs > STALE_MS,
      });
    }
    return out;
  }
}
