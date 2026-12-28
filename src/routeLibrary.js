import { formatDistance, formatElevation, formatDuration } from './physics.js';

function buildSparklineSvg(sparkline = []) {
  if (!sparkline || sparkline.length < 2) {
    return '<div class="card-spark-empty">No elevation data</div>';
  }
  const w = 260;
  const h = 48;
  const min = Math.min(...sparkline);
  const max = Math.max(...sparkline);
  const span = Math.max(8, max - min);

  const pts = sparkline.map((e, i) => {
    const x = (i / (sparkline.length - 1)) * w;
    const y = h - 4 - ((e - min) / span) * (h - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePts = pts.join(' ');
  const areaPts = `0,${h} ${linePts} ${w},${h}`;

  return `
    <svg class="card-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="sparkGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.45" />
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.03" />
        </linearGradient>
      </defs>
      <polygon points="${areaPts}" fill="url(#sparkGrad)" />
      <polyline points="${linePts}" fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-linejoin="round" />
    </svg>
  `;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class RouteLibrary {
  constructor({
    modalEl,
    gridEl,
    searchEl,
    sortEl,
    dropzoneEl,
    fileInputEl,
    statusEl,
    countBadgeEl,
    onSelectRoute,
    onRenameRoute,
    onLog,
  }) {
    this.modalEl = modalEl;
    this.gridEl = gridEl;
    this.searchEl = searchEl;
    this.sortEl = sortEl;
    this.dropzoneEl = dropzoneEl;
    this.fileInputEl = fileInputEl;
    this.statusEl = statusEl;
    this.countBadgeEl = countBadgeEl;

    this.onSelectRoute = onSelectRoute || (() => {});
    this.onRenameRoute = onRenameRoute || (() => {});
    this.onLog = onLog || (() => {});

    this.routes = [];
    this.activeFilename = null;
    this.units = 'imperial';

    this._bindEvents();
  }

  _bindEvents() {
    this.searchEl.addEventListener('input', () => this.render());
    this.sortEl.addEventListener('change', () => this.render());

    this.fileInputEl.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length) {
        await this.uploadFiles(files);
      }
      this.fileInputEl.value = '';
    });

    // Drag-and-drop onto dropzone
    const prevent = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    ['dragenter', 'dragover'].forEach((evt) => {
      this.dropzoneEl.addEventListener(evt, (e) => {
        prevent(e);
        this.dropzoneEl.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      this.dropzoneEl.addEventListener(evt, (e) => {
        prevent(e);
        this.dropzoneEl.classList.remove('dragover');
      });
    });
    this.dropzoneEl.addEventListener('drop', async (e) => {
      const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
        /\.(gpx|xml)$/i.test(f.name)
      );
      if (files.length) {
        await this.uploadFiles(files);
      }
    });
  }

  setUnits(units) {
    this.units = units;
    this.render();
  }

  setActiveFilename(filename) {
    this.activeFilename = filename;
    this.render();
  }

  open() {
    this.modalEl.classList.remove('hidden');
    this.refresh();
  }

  close() {
    this.modalEl.classList.add('hidden');
  }

  async refresh() {
    try {
      const resp = await fetch('/api/routes');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      this.routes = data.routes || [];
      if (this.countBadgeEl) {
        this.countBadgeEl.textContent = String(this.routes.length);
      }
      this.render();
      return this.routes;
    } catch (err) {
      this.statusEl.textContent = `Could not load route library: ${err.message}`;
      return [];
    }
  }

  async uploadFiles(files, autoSelectFirst = false) {
    let added = 0;
    let firstAdded = null;
    this.statusEl.textContent = `Saving ${files.length} GPX file${files.length > 1 ? 's' : ''} to library...`;

    for (const file of files) {
      try {
        const xml = await file.text();
        const resp = await fetch('/api/routes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, xml }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
        added++;
        if (!firstAdded) firstAdded = data.route;
        this.onLog(`Saved "${data.route.name}" (${data.route.filename}) to Route Library.`);
      } catch (err) {
        this.statusEl.textContent = `Error saving ${file.name}: ${err.message}`;
      }
    }

    await this.refresh();
    if (added > 0) {
      this.statusEl.textContent = `Added ${added} route${added > 1 ? 's' : ''} to public/routes/`;
      if (autoSelectFirst && firstAdded) {
        this.onSelectRoute(firstAdded);
        this.close();
      }
    }
  }

  async renameRoute(route, newName) {
    const trimmed = String(newName || '').trim();
    if (!trimmed || trimmed === route.name) {
      this.render();
      return;
    }
    try {
      const resp = await fetch(`/api/routes/${encodeURIComponent(route.filename)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      this.statusEl.textContent = `Renamed to "${trimmed}"`;
      this.onLog(`Renamed ${route.filename} → "${trimmed}".`);
      this.onRenameRoute(data.route);
      await this.refresh();
    } catch (err) {
      this.statusEl.textContent = `Rename failed: ${err.message}`;
      this.render();
    }
  }

  async deleteRoute(route) {
    if (!confirm(`Delete "${route.name}" (${route.filename}) from your route library?`)) {
      return;
    }
    try {
      const resp = await fetch(`/api/routes/${encodeURIComponent(route.filename)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      this.onLog(`Removed ${route.filename} from Route Library.`);
      await this.refresh();
    } catch (err) {
      this.statusEl.textContent = `Delete failed: ${err.message}`;
    }
  }

  render() {
    const query = (this.searchEl.value || '').trim().toLowerCase();
    const sortBy = this.sortEl.value || 'newest';

    let list = this.routes.filter(
      (r) =>
        !query ||
        r.name.toLowerCase().includes(query) ||
        r.filename.toLowerCase().includes(query)
    );

    list = [...list].sort((a, b) => {
      if (sortBy === 'distance') return b.distanceM - a.distanceM;
      if (sortBy === 'climbing') return b.elevGainM - a.elevGainM;
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return b.updatedAt - a.updatedAt;
    });

    if (list.length === 0) {
      this.gridEl.innerHTML = `
        <div class="library-empty">
          ${this.routes.length === 0
            ? 'No GPX routes saved yet. Drop any .gpx file above to build your collection.'
            : 'No routes match your search.'}
        </div>
      `;
      return;
    }

    this.gridEl.innerHTML = '';
    for (const r of list) {
      const isActive = r.filename === this.activeFilename;
      const dist = formatDistance(r.distanceM, this.units);
      const climb = formatElevation(r.elevGainM, this.units);
      const dur = formatDuration(r.durationSec);

      const card = document.createElement('div');
      card.className = `route-card${isActive ? ' active' : ''}`;
      card.innerHTML = `
        <div class="route-card-top">
          <div class="route-card-titles">
            <h3>${escapeHtml(r.name)}</h3>
            <span class="route-card-file">${escapeHtml(r.filename)}</span>
          </div>
          ${isActive ? '<span class="active-pill">ACTIVE</span>' : ''}
        </div>
        ${buildSparklineSvg(r.sparkline)}
        <div class="route-card-stats">
          <div><span>Distance</span><strong>${dist.value} ${dist.unit}</strong></div>
          <div><span>Climb</span><strong>${climb.value} ${climb.unit}</strong></div>
          <div><span>Time</span><strong>${dur}</strong></div>
          <div><span>${r.hasPower ? 'Avg Power' : 'Max Grade'}</span><strong>${
            r.hasPower ? `${r.avgPower} W` : `+${r.maxGrade}%`
          }</strong></div>
        </div>
        <div class="route-card-actions">
          <button class="btn btn-primary btn-ride-route">${isActive ? 'Resume Route' : 'Ride Route'}</button>
          <button class="btn btn-rename-route" title="Rename this route">Rename</button>
          <button class="btn btn-delete-route" title="Remove from library">Delete</button>
        </div>
      `;

      card.querySelector('.btn-ride-route').addEventListener('click', () => {
        this.onSelectRoute(r);
        this.close();
      });
      card.querySelector('.btn-rename-route').addEventListener('click', () => {
        const titleEl = card.querySelector('.route-card-titles h3');
        if (!titleEl) return;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'route-rename-input';
        input.value = r.name;
        titleEl.replaceWith(input);
        input.focus();
        input.select();

        let committed = false;
        const commit = () => {
          if (committed) return;
          committed = true;
          this.renameRoute(r, input.value);
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            committed = true;
            this.render();
          }
        });
        input.addEventListener('blur', commit);
      });
      card.querySelector('.btn-delete-route').addEventListener('click', () => {
        this.deleteRoute(r);
      });

      this.gridEl.appendChild(card);
    }
  }
}
