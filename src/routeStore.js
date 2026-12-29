import { haversineMeters } from './gpx.js';

const DB_NAME = 'veloroute_routes_db';
const STORE_NAME = 'routes';

function isNativeApp() {
  return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
}

function escapeXml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function updateGpxTrackName(xmlText, newName) {
  const safe = escapeXml(newName);
  if (/(<trk>[\s\S]*?<name>)[^<]*(<\/name>)/i.test(xmlText)) {
    return xmlText.replace(/(<trk>[\s\S]*?<name>)[^<]*(<\/name>)/i, `$1${safe}$2`);
  }
  if (/<trk>/i.test(xmlText)) {
    return xmlText.replace(/<trk>/i, `<trk>\n  <name>${safe}</name>`);
  }
  return xmlText;
}

function sanitizeFilename(rawName) {
  const base = String(rawName || 'route.gpx').split(/[\\/]/).pop().replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
  const clean = base.replace(/\s+/g, '_') || 'route';
  return /\.gpx$/i.test(clean) ? clean : `${clean}.gpx`;
}

function summarizeGpxClient(xmlText, filename, updatedAt = Date.now()) {
  const nameMatch =
    xmlText.match(/<trk>[\s\S]*?<name>([^<]+)<\/name>/i) ||
    xmlText.match(/<metadata>[\s\S]*?<name>([^<]+)<\/name>/i);
  const name = nameMatch ? nameMatch[1].trim() : filename.replace(/\.gpx$/i, '');

  const trkptRegex = /<trkpt\s+[^>]*lat="([^"]+)"[^>]*lon="([^"]+)"[^>]*>([\s\S]*?)<\/trkpt>/gi;
  const pts = [];
  let match;
  let firstTimeMs = null;
  let lastTimeMs = null;
  let powerSum = 0;
  let powerCnt = 0;

  while ((match = trkptRegex.exec(xmlText)) !== null) {
    const lat = parseFloat(match[1]);
    const lon = parseFloat(match[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const body = match[3];
    const eleM = body.match(/<ele>([^<]+)<\/ele>/i);
    const ele = eleM ? parseFloat(eleM[1]) : 0;
    const timeM = body.match(/<time>([^<]+)<\/time>/i);
    if (timeM) {
      const t = Date.parse(timeM[1]);
      if (Number.isFinite(t)) {
        if (firstTimeMs === null) firstTimeMs = t;
        lastTimeMs = t;
      }
    }
    const powM = body.match(/<power>([^<]+)<\/power>/i);
    if (powM) {
      const p = parseFloat(powM[1]);
      if (Number.isFinite(p)) {
        powerSum += p;
        powerCnt++;
      }
    }
    pts.push({ lat, lon, ele: Number.isFinite(ele) ? ele : 0 });
  }

  let distM = 0;
  let elevGainM = 0;
  let minEle = Infinity;
  let maxEle = -Infinity;
  let maxGrade = 0;
  const dists = new Float64Array(pts.length);

  for (let i = 0; i < pts.length; i++) {
    const e = pts[i].ele;
    if (e < minEle) minEle = e;
    if (e > maxEle) maxEle = e;
    if (i > 0) {
      const seg = haversineMeters(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
      distM += seg;
      dists[i] = distM;
      if (e > pts[i - 1].ele) elevGainM += e - pts[i - 1].ele;
    }
  }

  const sparkCount = 64;
  const sparkline = [];
  if (pts.length >= 2 && distM > 0) {
    let idx = 0;
    for (let s = 0; s < sparkCount; s++) {
      const targetD = (s / (sparkCount - 1)) * distM;
      while (idx < pts.length - 1 && dists[idx] < targetD) idx++;
      sparkline.push(Math.round(pts[idx].ele * 10) / 10);
    }
    for (let s = 1; s < sparkCount; s++) {
      const segD = distM / (sparkCount - 1);
      if (segD > 10) {
        const g = ((sparkline[s] - sparkline[s - 1]) / segD) * 100;
        if (g > maxGrade) maxGrade = g;
      }
    }
  }

  const durationSec =
    firstTimeMs !== null && lastTimeMs !== null && lastTimeMs > firstTimeMs
      ? Math.round((lastTimeMs - firstTimeMs) / 1000)
      : Math.round(distM / 7.5);

  return {
    filename,
    url: `idb://${encodeURIComponent(filename)}`,
    name,
    pointCount: pts.length,
    distanceM: Math.round(distM),
    elevGainM: Math.round(elevGainM),
    minEle: Number.isFinite(minEle) ? Math.round(minEle) : 0,
    maxEle: Number.isFinite(maxEle) ? Math.round(maxEle) : 0,
    maxGrade: Math.min(25, Math.round(maxGrade * 10) / 10),
    avgPower: powerCnt > 0 ? Math.round(powerSum / powerCnt) : null,
    hasPower: powerCnt > 0,
    durationSec,
    updatedAt,
    sparkline,
  };
}

// IndexedDB helper for iPad / static deployments
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'filename' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(filename) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(filename);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(record) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(filename) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(filename);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

let seededDefault = false;
async function ensureDefaultSeeded() {
  if (seededDefault) return;
  seededDefault = true;
  const existing = await idbGetAll();
  if (existing.length > 0) return;
  try {
    const resp = await fetch('public/routes/Default.gpx');
    if (resp.ok) {
      const xml = await resp.text();
      if (xml.includes('<trkpt')) {
        const meta = summarizeGpxClient(xml, 'Default.gpx');
        await idbPut({ filename: 'Default.gpx', xml, meta });
      }
    }
  } catch {
    // Ignore if Default.gpx not bundled
  }
}

let useLocalIdb =
  isNativeApp() ||
  (typeof window !== 'undefined' &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname));

export const routeStore = {
  isLocalStorageMode() {
    return useLocalIdb;
  },

  async list() {
    if (!useLocalIdb) {
      try {
        const resp = await fetch('/api/routes');
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        return data.routes || [];
      } catch {
        useLocalIdb = true;
      }
    }
    await ensureDefaultSeeded();
    const records = await idbGetAll();
    return records.map((r) => r.meta).sort((a, b) => b.updatedAt - a.updatedAt);
  },

  async getXml(meta) {
    if (!useLocalIdb && meta.url && !meta.url.startsWith('idb://')) {
      const resp = await fetch(meta.url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp.text();
    }
    const rec = await idbGet(meta.filename);
    if (!rec) throw new Error(`Route "${meta.filename}" not found on device.`);
    return rec.xml;
  },

  async save(rawFilename, xml) {
    if (!xml.includes('<trkpt')) {
      throw new Error('Invalid GPX file: no trackpoints (<trkpt>) found.');
    }
    if (!useLocalIdb) {
      const resp = await fetch('/api/routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: rawFilename, xml }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      return data.route;
    }
    const filename = sanitizeFilename(rawFilename);
    const meta = summarizeGpxClient(xml, filename);
    await idbPut({ filename, xml, meta });
    return meta;
  },

  async rename(filename, newName) {
    if (!useLocalIdb) {
      const resp = await fetch(`/api/routes/${encodeURIComponent(filename)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      return data.route;
    }
    const rec = await idbGet(filename);
    if (!rec) throw new Error('Route not found.');
    const updatedXml = updateGpxTrackName(rec.xml, newName);
    const meta = summarizeGpxClient(updatedXml, filename);
    await idbPut({ filename, xml: updatedXml, meta });
    return meta;
  },

  async remove(filename) {
    if (!useLocalIdb) {
      const resp = await fetch(`/api/routes/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      return;
    }
    await idbDelete(filename);
  },
};
