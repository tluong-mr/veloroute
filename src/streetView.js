/**
 * Optional Street-Level Photo Overlay (Mapillary free token or Google Street View Static key).
 * Completely optional — the 3D Satellite Chase-Cam works with zero API keys.
 */
export class StreetViewLayer {
  constructor({ panelEl, imgEl, statusEl, emptyEl }) {
    this.panelEl = panelEl;
    this.imgEl = imgEl;
    this.statusEl = statusEl;
    this.emptyEl = emptyEl;

    this.enabled = false;
    this.provider = 'mapillary'; // 'mapillary' | 'google'
    this.mapillaryToken = '';
    this.googleApiKey = '';

    this._lastFetchDist = -999;
    this._fetching = false;
    this._lastImageId = null;
  }

  configure({ provider, mapillaryToken, googleApiKey }) {
    this.provider = provider || 'mapillary';
    this.mapillaryToken = (mapillaryToken || '').trim();
    this.googleApiKey = (googleApiKey || '').trim();
    this._lastFetchDist = -999;
    this._syncEmptyState();
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    this.panelEl.classList.toggle('hidden', !this.enabled);
    if (this.enabled) {
      this._lastFetchDist = -999;
      this._syncEmptyState();
    }
  }

  hasCredentials() {
    return this.provider === 'mapillary'
      ? this.mapillaryToken.length > 8
      : this.googleApiKey.length > 8;
  }

  _syncEmptyState() {
    const hasCreds = this.hasCredentials();
    this.emptyEl.classList.toggle('hidden', hasCreds);
    if (!hasCreds) {
      this.imgEl.classList.add('hidden');
      this.statusEl.textContent = 'No API token configured';
    }
  }

  async update(sample) {
    if (!this.enabled || !this.hasCredentials() || this._fetching) return;
    if (Math.abs(sample.dist - this._lastFetchDist) < 30) return;

    this._lastFetchDist = sample.dist;
    this._fetching = true;

    try {
      if (this.provider === 'google') {
        const url =
          `https://maps.googleapis.com/maps/api/streetview?size=800x450` +
          `&location=${sample.lat.toFixed(6)},${sample.lon.toFixed(6)}` +
          `&heading=${Math.round(sample.bearing)}&pitch=0&fov=90&source=outdoor` +
          `&key=${encodeURIComponent(this.googleApiKey)}`;
        this.imgEl.src = url;
        this.imgEl.classList.remove('hidden');
        this.emptyEl.classList.add('hidden');
        this.statusEl.textContent = `Google Street View · ${Math.round(sample.bearing)}°`;
      } else {
        // Mapillary Graph API v4 nearby image search (~70m bounding box)
        const dLat = 0.00065;
        const dLon = 0.0008;
        const bbox = [
          (sample.lon - dLon).toFixed(6),
          (sample.lat - dLat).toFixed(6),
          (sample.lon + dLon).toFixed(6),
          (sample.lat + dLat).toFixed(6),
        ].join(',');

        const url =
          `https://graph.mapillary.com/images?fields=id,thumb_1024_url,compass_angle` +
          `&bbox=${bbox}&limit=12&access_token=${encodeURIComponent(this.mapillaryToken)}`;
        const resp = await fetch(url);
        if (!resp.ok) {
          throw new Error(`Mapillary HTTP ${resp.status}`);
        }
        const json = await resp.json();
        const items = json.data || [];
        if (items.length === 0) {
          this.statusEl.textContent = 'No Mapillary photo on this trail segment';
          return;
        }

        // Pick photo whose compass_angle best matches rider heading
        let best = items[0];
        let bestDiff = 360;
        for (const item of items) {
          if (!item.thumb_1024_url) continue;
          const angle = Number(item.compass_angle ?? sample.bearing);
          const diff = Math.abs(((angle - sample.bearing + 540) % 360) - 180);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = item;
          }
        }

        if (best && best.thumb_1024_url && best.id !== this._lastImageId) {
          this._lastImageId = best.id;
          this.imgEl.src = best.thumb_1024_url;
          this.imgEl.classList.remove('hidden');
          this.emptyEl.classList.add('hidden');
          this.statusEl.textContent = `Mapillary · Heading ${Math.round(best.compass_angle ?? sample.bearing)}°`;
        }
      }
    } catch (err) {
      this.statusEl.textContent = `Street view unavailable: ${err.message}`;
    } finally {
      this._fetching = false;
    }
  }
}
