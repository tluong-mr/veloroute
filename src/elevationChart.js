/**
 * Interactive high-DPI Elevation & Recorded Power Profile Chart (Canvas).
 * Supports clicking/dragging to scrub to any kilometer along the route.
 */
export class ElevationChart {
  constructor(canvasEl, { onSeek } = {}) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onSeek = onSeek || (() => {});
    this.route = null;
    this.riderDistM = 0;
    this.ghostDistM = 0;
    this.ghostVisible = true;
    this.riders = [];
    this.units = 'imperial';
    this.showPowerOverlay = true;
    this._dragging = false;

    this._bindEvents();
  }

  _bindEvents() {
    const seekFromEvent = (e) => {
      if (!this.route) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const ratio = x / Math.max(1, rect.width);
      this.onSeek(ratio * this.route.totalDistanceM);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this._dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      seekFromEvent(e);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this._dragging) seekFromEvent(e);
    });
    this.canvas.addEventListener('pointerup', () => {
      this._dragging = false;
    });
    window.addEventListener('resize', () => this.render());
  }

  setRoute(route) {
    this.route = route;
    this.render();
  }

  setUnits(units) {
    this.units = units;
    this.render();
  }

  setGhostVisible(visible) {
    this.ghostVisible = Boolean(visible);
    this.render();
  }

  setRiders(riders) {
    const next = riders || [];
    let changed = next.length !== this.riders.length;
    if (!changed) {
      for (let i = 0; i < next.length; i++) {
        if (
          next[i].color !== this.riders[i].color ||
          Math.abs((next[i].distM ?? 0) - (this.riders[i].distM ?? 0)) >= 12
        ) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) return;
    this.riders = next.map((r) => ({ distM: r.distM, color: r.color }));
    this.render();
  }

  update(riderDistM, ghostDistM, force = false) {
    if (
      !force &&
      Math.abs(riderDistM - this.riderDistM) < 12 &&
      Math.abs(ghostDistM - this.ghostDistM) < 12
    ) {
      return;
    }
    this.riderDistM = riderDistM;
    this.ghostDistM = ghostDistM;
    this.render();
  }

  render() {
    if (!this.route) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = window.devicePixelRatio || 1;
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const pts = this.route.points;
    const totalDist = Math.max(1, this.route.totalDistanceM);
    const minEle = this.route.minEle;
    const eleSpan = Math.max(15, this.route.maxEle - minEle);

    const padTop = 14;
    const padBottom = 18;
    const plotH = h - padTop - padBottom;

    const xOf = (dist) => (dist / totalDist) * w;
    const yOfEle = (ele) => padTop + plotH - ((ele - minEle) / eleSpan) * plotH;

    // Decimate to pixel width for crisp fast drawing
    const samples = [];
    const sampleCount = Math.min(w, 420);
    let idx = 0;
    for (let s = 0; s <= sampleCount; s++) {
      const targetD = (s / sampleCount) * totalDist;
      while (idx < pts.length - 1 && pts[idx].dist < targetD) idx++;
      samples.push(pts[idx]);
    }

    const riderX = xOf(this.riderDistM);

    // Subtle horizontal grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const gy = padTop + (plotH * i) / 2;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    // Build elevation path
    const traceElePath = () => {
      ctx.beginPath();
      ctx.moveTo(0, h - padBottom);
      for (let i = 0; i < samples.length; i++) {
        ctx.lineTo(xOf(samples[i].dist), yOfEle(samples[i].ele));
      }
      ctx.lineTo(w, h - padBottom);
      ctx.closePath();
    };

    // Upcoming area fill
    traceElePath();
    const upcomingGrad = ctx.createLinearGradient(0, padTop, 0, h - padBottom);
    upcomingGrad.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
    upcomingGrad.addColorStop(1, 'rgba(15, 23, 42, 0.15)');
    ctx.fillStyle = upcomingGrad;
    ctx.fill();

    // Completed area fill (clipped to riderX)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, riderX, h);
    ctx.clip();
    traceElePath();
    const doneGrad = ctx.createLinearGradient(0, padTop, 0, h - padBottom);
    doneGrad.addColorStop(0, 'rgba(249, 115, 22, 0.52)');
    doneGrad.addColorStop(1, 'rgba(249, 115, 22, 0.08)');
    ctx.fillStyle = doneGrad;
    ctx.fill();
    ctx.restore();

    // Recorded Power curve overlay (10s smoothed)
    if (this.showPowerOverlay && this.route.hasPower) {
      const maxP = Math.max(250, this.route.maxPower * 0.9);
      ctx.beginPath();
      for (let i = 0; i < samples.length; i++) {
        const px = xOf(samples[i].dist);
        const py = padTop + plotH - (Math.min(maxP, samples[i].power10s) / maxP) * (plotH * 0.85);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.48)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Top elevation contour stroke
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const px = xOf(samples[i].dist);
      const py = yOfEle(samples[i].ele);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Ghost rider marker
    if (this.ghostVisible) {
      const ghostX = xOf(this.ghostDistM);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.8)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ghostX, padTop);
      ctx.lineTo(ghostX, h - padBottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Friends' dots on elevation line
    if (this.riders.length > 0) {
      for (const r of this.riders) {
        const rx = xOf(Math.max(0, Math.min(totalDist, r.distM)));
        // Find elevation at rider distance via binary search
        let lo = 0;
        let hi = pts.length - 1;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (pts[mid].dist <= r.distM) lo = mid;
          else hi = mid;
        }
        const a = pts[lo];
        const b = pts[hi];
        const span = b.dist - a.dist;
        const frac = span > 0 ? Math.max(0, Math.min(1, (r.distM - a.dist) / span)) : 0;
        const rEle = a.ele + (b.ele - a.ele) * frac;
        const ry = yOfEle(rEle);

        ctx.fillStyle = r.color || '#22d3ee';
        ctx.beginPath();
        ctx.arc(rx, ry, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#090e1a';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // Active rider marker
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(riderX, padTop - 4);
    ctx.lineTo(riderX, h - padBottom);
    ctx.stroke();

    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(riderX, padTop + 2, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Distance ticks along bottom
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.font = '10px -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
    ctx.textAlign = 'center';
    const totalDisp = this.units === 'metric' ? totalDist / 1000 : totalDist / 1609.344;
    const unitLabel = this.units === 'metric' ? 'km' : 'mi';
    const ticks = 6;
    for (let t = 1; t < ticks; t++) {
      const frac = t / ticks;
      const tx = frac * w;
      ctx.fillText(`${(totalDisp * frac).toFixed(1)} ${unitLabel}`, tx, h - 4);
    }

    // Min/max elevation labels
    ctx.textAlign = 'left';
    const maxEleLabel =
      this.units === 'metric'
        ? `${Math.round(this.route.maxEle)}m`
        : `${Math.round(this.route.maxEle * 3.28084)}ft`;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.fillText(`Peak ${maxEleLabel}`, 6, 11);

    ctx.restore();
  }
}
