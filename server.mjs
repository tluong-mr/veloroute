import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROUTES_DIR = path.join(__dirname, 'public', 'routes');
const PORT = Number(process.env.PORT || 5173);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.gpx': 'application/gpx+xml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

// In-memory metadata cache keyed by `${filename}:${mtimeMs}`
const metaCache = new Map();

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Fast, zero-dependency GPX metadata & elevation sparkline extractor for the route library.
 */
function summarizeGpx(xmlText, filename, stat) {
  const nameMatch = xmlText.match(/<trk>[\s\S]*?<name>([^<]+)<\/name>/i)
    || xmlText.match(/<metadata>[\s\S]*?<name>([^<]+)<\/name>/i);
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

  // Build 64-point smoothed sparkline and compute realistic max grade over ~60m spans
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
      : Math.round(distM / 7.5); // ~27 km/h fallback

  return {
    filename,
    url: `/public/routes/${encodeURIComponent(filename)}`,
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
    updatedAt: stat.mtimeMs,
    sparkline,
  };
}

async function listRoutes() {
  await fs.mkdir(ROUTES_DIR, { recursive: true });
  const entries = await fs.readdir(ROUTES_DIR, { withFileTypes: true });
  const routes = [];

  for (const entry of entries) {
    if (!entry.isFile() || !/\.gpx$/i.test(entry.name)) continue;
    const full = path.join(ROUTES_DIR, entry.name);
    const stat = await fs.stat(full);
    const cacheKey = `${entry.name}:${stat.mtimeMs}`;

    let meta = metaCache.get(cacheKey);
    if (!meta) {
      const xml = await fs.readFile(full, 'utf8');
      meta = summarizeGpx(xml, entry.name, stat);
      metaCache.set(cacheKey, meta);
    }
    routes.push(meta);
  }

  routes.sort((a, b) => b.updatedAt - a.updatedAt);
  return routes;
}

function sanitizeFilename(rawName) {
  const base = path.basename(rawName || 'route.gpx').replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
  const clean = base.replace(/\s+/g, '_') || 'route';
  return /\.gpx$/i.test(clean) ? clean : `${clean}.gpx`;
}

function readRequestBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('File too large (max 25 MB)'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    // API: List saved GPX routes
    if (req.method === 'GET' && pathname === '/api/routes') {
      const routes = await listRoutes();
      return sendJson(res, 200, { routes });
    }

    // API: Save uploaded GPX file into public/routes/
    if (req.method === 'POST' && pathname === '/api/routes') {
      const rawBody = await readRequestBody(req);
      let filename;
      let xml;

      const contentType = req.headers['content-type'] || '';
      if (contentType.includes('application/json')) {
        const parsed = JSON.parse(rawBody);
        filename = sanitizeFilename(parsed.filename);
        xml = String(parsed.xml || '');
      } else {
        filename = sanitizeFilename(req.headers['x-filename'] || 'uploaded_route.gpx');
        xml = rawBody;
      }

      if (!xml.includes('<trkpt')) {
        return sendJson(res, 400, { error: 'Invalid GPX file: no trackpoints (<trkpt>) found.' });
      }

      await fs.mkdir(ROUTES_DIR, { recursive: true });
      const targetPath = path.join(ROUTES_DIR, filename);
      if (!targetPath.startsWith(ROUTES_DIR)) {
        return sendJson(res, 403, { error: 'Invalid filename.' });
      }

      await fs.writeFile(targetPath, xml, 'utf8');
      const stat = await fs.stat(targetPath);
      const meta = summarizeGpx(xml, filename, stat);
      metaCache.set(`${filename}:${stat.mtimeMs}`, meta);
      return sendJson(res, 201, { route: meta });
    }

    // API: Rename route (updates <trk><name> inside the .gpx file)
    if (req.method === 'PATCH' && pathname.startsWith('/api/routes/')) {
      const requested = path.basename(pathname.slice('/api/routes/'.length));
      if (!/\.gpx$/i.test(requested)) {
        return sendJson(res, 400, { error: 'Invalid route filename.' });
      }
      const targetPath = path.join(ROUTES_DIR, requested);
      if (!targetPath.startsWith(ROUTES_DIR)) {
        return sendJson(res, 403, { error: 'Forbidden.' });
      }
      const body = JSON.parse(await readRequestBody(req, 64 * 1024));
      const newName = String(body.name || '').trim();
      if (!newName) {
        return sendJson(res, 400, { error: 'Route name cannot be empty.' });
      }
      const xml = await fs.readFile(targetPath, 'utf8');
      const updatedXml = updateGpxTrackName(xml, newName);
      await fs.writeFile(targetPath, updatedXml, 'utf8');
      const stat = await fs.stat(targetPath);
      const meta = summarizeGpx(updatedXml, requested, stat);
      metaCache.set(`${requested}:${stat.mtimeMs}`, meta);
      return sendJson(res, 200, { route: meta });
    }

    // API: Delete saved GPX route
    if (req.method === 'DELETE' && pathname.startsWith('/api/routes/')) {
      const requested = path.basename(pathname.slice('/api/routes/'.length));
      if (!/\.gpx$/i.test(requested)) {
        return sendJson(res, 400, { error: 'Invalid route filename.' });
      }
      const targetPath = path.join(ROUTES_DIR, requested);
      if (!targetPath.startsWith(ROUTES_DIR)) {
        return sendJson(res, 403, { error: 'Forbidden.' });
      }
      await fs.unlink(targetPath);
      return sendJson(res, 200, { deleted: requested });
    }

    // Static file serving
    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const fullPath = path.resolve(__dirname, relPath);

    if (!fullPath.startsWith(__dirname)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }

    const stat = await fs.stat(fullPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fs.readFile(fullPath);

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: err.message }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  VeloRoute Virtual Cycling running at:`);
  console.log(`  ➜  http://localhost:${PORT}\n`);
  console.log(`  Routes folder: ${ROUTES_DIR}`);
  console.log(`  Open in Chrome or Edge to connect your Saris H3 via Web Bluetooth.\n`);
});
