const EARTH_RADIUS_M = 6371000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function toDeg(rad) {
  return (rad * 180) / Math.PI;
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const a =
    Math.sin(dp / 2) ** 2 +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeBearing(lat1, lon1, lat2, lon2) {
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dl = toRad(lon2 - lon1);
  const y = Math.sin(dl) * Math.cos(p2);
  const x =
    Math.cos(p1) * Math.sin(p2) -
    Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function lerpAngle(a, b, t) {
  let diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

function getLocalText(parent, localName) {
  const all = parent.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.localName === localName && el.textContent != null) {
      return el.textContent.trim();
    }
  }
  return null;
}

export function parseGpx(xmlText, fallbackName = 'Uploaded Route') {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseErr = doc.querySelector('parsererror');
  if (parseErr) {
    throw new Error('Invalid GPX XML file');
  }

  const nameEl = doc.querySelector('trk > name') || doc.querySelector('metadata > name');
  const name = (nameEl?.textContent || fallbackName).trim();

  const trkpts = doc.getElementsByTagName('trkpt');
  if (!trkpts || trkpts.length < 2) {
    throw new Error('GPX file contains fewer than 2 trackpoints');
  }

  const raw = [];
  let startTimeMs = null;

  for (let i = 0; i < trkpts.length; i++) {
    const pt = trkpts[i];
    const lat = parseFloat(pt.getAttribute('lat'));
    const lon = parseFloat(pt.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const eleText = getLocalText(pt, 'ele');
    const ele = eleText !== null ? parseFloat(eleText) : 0;

    const timeText = getLocalText(pt, 'time');
    const timeMs = timeText ? Date.parse(timeText) : null;
    if (startTimeMs === null && Number.isFinite(timeMs)) {
      startTimeMs = timeMs;
    }

    const powerText = getLocalText(pt, 'power');
    const hrText = getLocalText(pt, 'hr');
    const cadText = getLocalText(pt, 'cad');

    raw.push({
      lat,
      lon,
      rawEle: Number.isFinite(ele) ? ele : 0,
      timeMs: Number.isFinite(timeMs) ? timeMs : null,
      elapsedSec:
        startTimeMs !== null && Number.isFinite(timeMs)
          ? (timeMs - startTimeMs) / 1000
          : i,
      power: powerText !== null && Number.isFinite(parseFloat(powerText)) ? parseFloat(powerText) : null,
      hr: hrText !== null && Number.isFinite(parseFloat(hrText)) ? parseFloat(hrText) : null,
      cad: cadText !== null && Number.isFinite(parseFloat(cadText)) ? parseFloat(cadText) : null,
    });
  }

  return buildRoute(name, raw);
}

export function buildRoute(name, raw) {
  // Build cumulative distance
  let cumDist = 0;
  for (let i = 0; i < raw.length; i++) {
    if (i > 0) {
      const seg = haversineMeters(raw[i - 1].lat, raw[i - 1].lon, raw[i].lat, raw[i].lon);
      cumDist += seg;
    }
    raw[i].dist = cumDist;
  }

  const n = raw.length;

  // Distance-windowed elevation smoothing (~50m half-window) to remove GPS vertical noise
  const smoothHalfWindowM = 45;
  let left = 0;
  let right = 0;
  let eleSum = 0;
  for (let i = 0; i < n; i++) {
    const d = raw[i].dist;
    while (right < n && raw[right].dist <= d + smoothHalfWindowM) {
      eleSum += raw[right].rawEle;
      right++;
    }
    while (left < i && raw[left].dist < d - smoothHalfWindowM) {
      eleSum -= raw[left].rawEle;
      left++;
    }
    const count = Math.max(1, right - left);
    raw[i].ele = eleSum / count;
  }

  // Compute smoothed grade (%) over a ~40m span and look-ahead camera bearing over ~70m
  let gLeft = 0;
  let gRight = 0;
  let bAhead = 0;
  for (let i = 0; i < n; i++) {
    const d = raw[i].dist;
    while (gLeft < i && raw[gLeft].dist < d - 20) gLeft++;
    while (gRight < n - 1 && raw[gRight].dist < d + 20) gRight++;
    const span = raw[gRight].dist - raw[gLeft].dist;
    let grade = 0;
    if (span > 5) {
      grade = ((raw[gRight].ele - raw[gLeft].ele) / span) * 100;
    }
    raw[i].grade = Math.max(-15, Math.min(20, grade));

    // Immediate bearing
    const nextIdx = Math.min(n - 1, i + 1);
    const prevIdx = Math.max(0, i - 1);
    raw[i].bearing =
      i < n - 1
        ? computeBearing(raw[i].lat, raw[i].lon, raw[nextIdx].lat, raw[nextIdx].lon)
        : computeBearing(raw[prevIdx].lat, raw[prevIdx].lon, raw[i].lat, raw[i].lon);

    // Look-ahead camera bearing (~80m ahead) for smooth chase-cam curves
    while (bAhead < n - 1 && raw[bAhead].dist < d + 80) bAhead++;
    raw[i].camBearing =
      bAhead > i
        ? computeBearing(raw[i].lat, raw[i].lon, raw[bAhead].lat, raw[bAhead].lon)
        : raw[i].bearing;
  }

  // Smooth power over 3s, 10s, and 30s time windows for comfortable ERG replay
  const hasPower = raw.some((p) => p.power !== null && p.power > 0);
  const windows = [
    { key: 'power3s', sec: 3 },
    { key: 'power10s', sec: 10 },
    { key: 'power30s', sec: 30 },
  ];

  for (const w of windows) {
    let wStart = 0;
    let sum = 0;
    let cnt = 0;
    for (let i = 0; i < n; i++) {
      const pVal = raw[i].power ?? 0;
      sum += pVal;
      cnt++;
      while (wStart < i && raw[i].elapsedSec - raw[wStart].elapsedSec > w.sec) {
        sum -= raw[wStart].power ?? 0;
        cnt--;
        wStart++;
      }
      raw[i][w.key] = hasPower ? Math.round(sum / Math.max(1, cnt)) : 150;
    }
  }

  // Summary metrics
  let minEle = Infinity;
  let maxEle = -Infinity;
  let elevGain = 0;
  let maxGrade = -Infinity;
  let pSum = 0;
  let pCnt = 0;
  let pMax = 0;
  let hrSum = 0;
  let hrCnt = 0;

  for (let i = 0; i < n; i++) {
    const p = raw[i];
    if (p.ele < minEle) minEle = p.ele;
    if (p.ele > maxEle) maxEle = p.ele;
    if (i > 0 && p.ele > raw[i - 1].ele) {
      elevGain += p.ele - raw[i - 1].ele;
    }
    if (p.grade > maxGrade) maxGrade = p.grade;
    if (p.power !== null) {
      pSum += p.power;
      pCnt++;
      if (p.power > pMax) pMax = p.power;
    }
    if (p.hr !== null) {
      hrSum += p.hr;
      hrCnt++;
    }
  }

  // Bounds for map fitting
  let minLat = Infinity,
    maxLat = -Infinity,
    minLon = Infinity,
    maxLon = -Infinity;
  for (let i = 0; i < n; i++) {
    if (raw[i].lat < minLat) minLat = raw[i].lat;
    if (raw[i].lat > maxLat) maxLat = raw[i].lat;
    if (raw[i].lon < minLon) minLon = raw[i].lon;
    if (raw[i].lon > maxLon) maxLon = raw[i].lon;
  }

  // Decimated GeoJSON LineString (~1200 points max) for ultra-fast map rendering
  const step = Math.max(1, Math.floor(n / 1200));
  const coords = [];
  for (let i = 0; i < n; i += step) {
    coords.push([raw[i].lon, raw[i].lat]);
  }
  const last = raw[n - 1];
  if (
    coords.length === 0 ||
    coords[coords.length - 1][0] !== last.lon ||
    coords[coords.length - 1][1] !== last.lat
  ) {
    coords.push([last.lon, last.lat]);
  }

  return {
    name,
    points: raw,
    totalDistanceM: cumDist,
    totalDurationSec: raw[n - 1].elapsedSec,
    minEle,
    maxEle,
    elevGainM: elevGain,
    maxGrade,
    hasPower,
    avgPower: pCnt ? Math.round(pSum / pCnt) : 150,
    maxPower: Math.round(pMax),
    avgHr: hrCnt ? Math.round(hrSum / hrCnt) : null,
    bounds: [
      [minLon, minLat],
      [maxLon, maxLat],
    ],
    geojson: {
      type: 'Feature',
      properties: { name },
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    },
  };
}

export function sampleAtDistance(route, distM) {
  const pts = route.points;
  const n = pts.length;
  if (distM <= 0) return { ...pts[0] };
  if (distM >= route.totalDistanceM) return { ...pts[n - 1] };

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].dist <= distM) lo = mid;
    else hi = mid;
  }

  const a = pts[lo];
  const b = pts[hi];
  const span = b.dist - a.dist;
  const t = span > 0 ? (distM - a.dist) / span : 0;

  return {
    dist: distM,
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
    ele: a.ele + (b.ele - a.ele) * t,
    grade: a.grade + (b.grade - a.grade) * t,
    bearing: lerpAngle(a.bearing, b.bearing, t),
    camBearing: lerpAngle(a.camBearing, b.camBearing, t),
    elapsedSec: a.elapsedSec + (b.elapsedSec - a.elapsedSec) * t,
    power: Math.round((a.power ?? 0) + ((b.power ?? 0) - (a.power ?? 0)) * t),
    power3s: Math.round(a.power3s + (b.power3s - a.power3s) * t),
    power10s: Math.round(a.power10s + (b.power10s - a.power10s) * t),
    power30s: Math.round(a.power30s + (b.power30s - a.power30s) * t),
    hr: a.hr !== null && b.hr !== null ? Math.round(a.hr + (b.hr - a.hr) * t) : a.hr,
    cad: a.cad !== null && b.cad !== null ? Math.round(a.cad + (b.cad - a.cad) * t) : a.cad,
  };
}

export function sampleGhostAtTime(route, elapsedSec) {
  const pts = route.points;
  const n = pts.length;
  if (elapsedSec <= 0) return { ...pts[0] };
  if (elapsedSec >= route.totalDurationSec) return { ...pts[n - 1] };

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].elapsedSec <= elapsedSec) lo = mid;
    else hi = mid;
  }

  const a = pts[lo];
  const b = pts[hi];
  const span = b.elapsedSec - a.elapsedSec;
  const t = span > 0 ? (elapsedSec - a.elapsedSec) / span : 0;

  return {
    dist: a.dist + (b.dist - a.dist) * t,
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
    ele: a.ele + (b.ele - a.ele) * t,
    power: Math.round((a.power ?? 0) + ((b.power ?? 0) - (a.power ?? 0)) * t),
    hr: a.hr !== null && b.hr !== null ? Math.round(a.hr + (b.hr - a.hr) * t) : a.hr,
    cad: a.cad !== null && b.cad !== null ? Math.round(a.cad + (b.cad - a.cad) * t) : a.cad,
  };
}

export function exportRideGpx(samples, routeName = 'Virtual Ride') {
  const safeName = routeName.replace(/[<>&'"]/g, '');
  const nowIso = new Date().toISOString();
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx creator="VeloRoute Virtual Cycling" version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">',
    `  <metadata><time>${nowIso}</time></metadata>`,
    '  <trk>',
    `    <name>${safeName} (Indoor Saris H3)</name>`,
    '    <type>VirtualRide</type>',
    '    <trkseg>',
  ];

  for (const s of samples) {
    lines.push(`      <trkpt lat="${s.lat.toFixed(7)}" lon="${s.lon.toFixed(7)}">`);
    lines.push(`        <ele>${s.ele.toFixed(1)}</ele>`);
    lines.push(`        <time>${s.timeIso}</time>`);
    lines.push('        <extensions>');
    lines.push(`          <power>${Math.round(s.power)}</power>`);
    lines.push('          <gpxtpx:TrackPointExtension>');
    if (s.hr > 0) lines.push(`            <gpxtpx:hr>${Math.round(s.hr)}</gpxtpx:hr>`);
    if (s.cad >= 0) lines.push(`            <gpxtpx:cad>${Math.round(s.cad)}</gpxtpx:cad>`);
    lines.push('          </gpxtpx:TrackPointExtension>');
    lines.push('        </extensions>');
    lines.push('      </trkpt>');
  }

  lines.push('    </trkseg>', '  </trk>', '</gpx>');
  return lines.join('\n');
}
