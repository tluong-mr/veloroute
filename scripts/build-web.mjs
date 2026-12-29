import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'www');

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function build() {
  await fs.rm(OUT, { recursive: true, force: true });
  await fs.mkdir(path.join(OUT, 'public', 'routes'), { recursive: true });

  await fs.copyFile(path.join(ROOT, 'index.html'), path.join(OUT, 'index.html'));
  await fs.copyFile(path.join(ROOT, 'styles.css'), path.join(OUT, 'styles.css'));
  await copyDir(path.join(ROOT, 'src'), path.join(OUT, 'src'));

  // Bundle Default.gpx so the iPad app works immediately on first launch
  const defaultGpx = path.join(ROOT, 'public', 'routes', 'Default.gpx');
  try {
    await fs.copyFile(defaultGpx, path.join(OUT, 'public', 'routes', 'Default.gpx'));
  } catch {
    console.warn('Warning: public/routes/Default.gpx not found.');
  }

  console.log(`Built Capacitor web bundle → ${OUT}`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
