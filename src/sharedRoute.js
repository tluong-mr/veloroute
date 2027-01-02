import { buildRoute } from './gpx.js';

const MAX_SHARED_POINTS = 3000;
const MIN_TRIM_ROUTE_M = 1000;
const MAX_NAME_LEN = 80;

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

/**
 * Strips personal telemetry (power, heart rate, cadence, timestamps) and
 * optionally trims the first/last `trimM` metres for home privacy.
 * Evenly samples down to at most 3,000 points so payloads stay well under
 * Supabase Realtime's 256 KB broadcast limit.
 */
export function toSharedRoute(route, { trimM = 200 } = {}) {
  if (!route || !Array.isArray(route.points) || route.points.length < 2) {
    throw new Error('Invalid route');
  }

  const trim = Number.isFinite(trimM) && trimM > 0 ? trimM : 0;
  if (trim > 0 && route.totalDistanceM < MIN_TRIM_ROUTE_M) {
    throw new Error('Route is too short to hide its start and end');
  }

  let pts = route.points;
  if (trim > 0) {
    const startD = trim;
    const endD = route.totalDistanceM - trim;
    pts = pts.filter((p) => p.dist >= startD && p.dist <= endD);
    if (pts.length < 2) {
      throw new Error('Route is too short to hide its start and end');
    }
  }

  // Pick evenly spaced points up to MAX_SHARED_POINTS, always preserving first & last
  let sampled = pts;
  if (pts.length > MAX_SHARED_POINTS) {
    sampled = [];
    const lastIdx = pts.length - 1;
    for (let i = 0; i < MAX_SHARED_POINTS; i++) {
      const idx = Math.round((i * lastIdx) / (MAX_SHARED_POINTS - 1));
      sampled.push(pts[idx]);
    }
  }

  const rawName = typeof route.name === 'string' ? route.name.trim() : '';
  const name = (rawName || 'Shared Route').slice(0, MAX_NAME_LEN);

  return {
    name,
    pts: sampled.map((p) => [
      round6(p.lat),
      round6(p.lon),
      round1(Number.isFinite(p.rawEle) ? p.rawEle : p.ele ?? 0),
    ]),
  };
}

/**
 * Validates an untrusted shared route payload and rebuilds a full Route object.
 */
export function fromSharedRoute(shared) {
  if (!shared || typeof shared !== 'object' || !Array.isArray(shared.pts)) {
    throw new Error('Invalid shared route');
  }

  const pts = shared.pts;
  if (pts.length < 2 || pts.length > MAX_SHARED_POINTS + 1) {
    throw new Error('Invalid shared route');
  }

  const raw = [];
  for (let i = 0; i < pts.length; i++) {
    const entry = pts[i];
    if (!Array.isArray(entry) || entry.length !== 3) {
      throw new Error('Invalid shared route');
    }
    const [lat, lon, ele] = entry;
    if (
      typeof lat !== 'number' ||
      typeof lon !== 'number' ||
      typeof ele !== 'number' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !Number.isFinite(ele) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      throw new Error('Invalid shared route');
    }
    raw.push({
      lat,
      lon,
      rawEle: ele,
      timeMs: null,
      elapsedSec: i,
      power: null,
      hr: null,
      cad: null,
    });
  }

  const rawName = typeof shared.name === 'string' ? shared.name.trim() : '';
  const name = (rawName || 'Shared Route').slice(0, MAX_NAME_LEN);
  return buildRoute(name, raw);
}
