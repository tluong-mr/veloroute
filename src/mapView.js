import { lerpAngle } from './gpx.js';

/**
 * 3D Satellite Chase-Cam Map powered by MapLibre GL JS
 * Uses free Esri World Imagery + AWS Terrarium 3D Terrain DEM (zero API keys required).
 */
export class MapView {
  constructor(containerId, { lowPower = false } = {}) {
    this.containerId = containerId;
    this.lowPower = Boolean(lowPower);
    this.map = null;
    this.ready = false;
    this.cameraMode = 'chase3d'; // 'chase3d' | 'follow2d' | 'overview'
    this.riderMarker = null;
    this.ghostMarker = null;
    this.ghostVisible = true;
    this.friendMarkers = new Map();
    this.currentBearing = 0;
    this.route = null;
    this._lastCamUpdate = 0;
    this._lastRiderDist = -1;
    this._lastGhostDist = -1;
  }

  init(initialCenter = [-122.3407, 37.531]) {
    if (typeof window.maplibregl === 'undefined') {
      throw new Error('MapLibre GL failed to load. Please check your internet connection.');
    }

    const sources = {
      'esri-satellite': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: this.lowPower ? 17 : 19,
        attribution: 'Imagery © Esri',
      },
    };

    const layers = [
      {
        id: 'satellite-layer',
        type: 'raster',
        source: 'esri-satellite',
        paint: {
          'raster-saturation': 0.08,
          'raster-contrast': 0.06,
        },
      },
    ];

    if (!this.lowPower) {
      sources['esri-labels'] = {
        type: 'raster',
        tiles: [
          'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 19,
      };
      sources['terrain-dem'] = {
        type: 'raster-dem',
        tiles: [
          'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
        ],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15,
      };
      layers.push({
        id: 'labels-layer',
        type: 'raster',
        source: 'esri-labels',
        paint: { 'raster-opacity': 0.55 },
      });
    }

    const style = {
      version: 8,
      sources,
      layers,
    };

    if (!this.lowPower) {
      style.sky = {
        'sky-color': '#0b192c',
        'sky-horizon-blend': 0.45,
        'horizon-color': '#38bdf8',
        'horizon-fog-blend': 0.55,
        'fog-color': '#0f172a',
        'fog-ground-blend': 0.35,
      };
      style.terrain = {
        source: 'terrain-dem',
        exaggeration: 1.35,
      };
    }

    this.map = new window.maplibregl.Map({
      container: this.containerId,
      style,
      center: initialCenter,
      zoom: this.lowPower ? 16.0 : 16.8,
      pitch: this.lowPower ? 42 : 68,
      bearing: 0,
      maxPitch: this.lowPower ? 55 : 82,
      antialias: false,
      fadeDuration: this.lowPower ? 0 : 150,
      pixelRatio: this.lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 1.5),
      maxTileCacheSize: this.lowPower ? 18 : 60,
    });

    this.map.on('load', () => {
      this.ready = true;

      // Full route source
      this.map.addSource('route-full', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      // Completed progress source
      this.map.addSource('route-progress', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      // Outer glow
      this.map.addLayer({
        id: 'route-glow',
        type: 'line',
        source: 'route-full',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#38bdf8',
          'line-width': 12,
          'line-opacity': 0.28,
          'line-blur': 4,
        },
      });

      // Main route ribbon
      this.map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route-full',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#0ea5e9',
          'line-width': 5,
          'line-opacity': 0.92,
        },
      });

      // Completed ribbon
      this.map.addLayer({
        id: 'route-done',
        type: 'line',
        source: 'route-progress',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#f97316',
          'line-width': 6,
          'line-opacity': 0.95,
        },
      });

      // Ghost marker
      const ghostEl = document.createElement('div');
      ghostEl.className = 'marker-ghost';
      ghostEl.innerHTML = '<div class="marker-ghost-dot"></div><span class="marker-tag">GHOST</span>';
      if (!this.ghostVisible) ghostEl.classList.add('hidden');
      this.ghostMarker = new window.maplibregl.Marker({ element: ghostEl, anchor: 'center' })
        .setLngLat(initialCenter)
        .addTo(this.map);

      // Rider marker
      const riderEl = document.createElement('div');
      riderEl.className = 'marker-rider';
      riderEl.innerHTML = '<div class="marker-rider-pulse"></div><div class="marker-rider-core"></div>';
      this.riderMarker = new window.maplibregl.Marker({ element: riderEl, anchor: 'center' })
        .setLngLat(initialCenter)
        .addTo(this.map);

      if (this.route) {
        this.setRoute(this.route);
      }
    });
  }

  setGhostVisible(visible) {
    this.ghostVisible = Boolean(visible);
    if (this.ghostMarker) {
      this.ghostMarker.getElement().classList.toggle('hidden', !this.ghostVisible);
    }
  }

  /**
   * Renders live friend markers on the map, reused by id and removed when they leave.
   * All names are rendered strictly via textContent.
   */
  setRiders(riders) {
    if (!this.ready || !this.map) return;
    const seen = new Set();

    for (const r of riders || []) {
      seen.add(r.id);
      let entry = this.friendMarkers.get(r.id);
      if (!entry) {
        const el = document.createElement('div');
        el.className = 'marker-friend';

        const dot = document.createElement('div');
        dot.className = 'marker-friend-dot';
        dot.style.background = r.color;

        const tag = document.createElement('span');
        tag.className = 'marker-friend-tag';
        tag.textContent = r.name;

        el.appendChild(dot);
        el.appendChild(tag);

        const marker = new window.maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([r.lon, r.lat])
          .addTo(this.map);
        entry = { marker, el, dot, tag };
        this.friendMarkers.set(r.id, entry);
      } else {
        entry.marker.setLngLat([r.lon, r.lat]);
        if (entry.tag.textContent !== r.name) entry.tag.textContent = r.name;
        if (entry.dot.style.background !== r.color) entry.dot.style.background = r.color;
      }
      entry.el.classList.toggle('stale', Boolean(r.stale));
    }

    for (const [id, entry] of this.friendMarkers.entries()) {
      if (!seen.has(id)) {
        entry.marker.remove();
        this.friendMarkers.delete(id);
      }
    }
  }

  setRoute(route) {
    this.route = route;
    if (!this.ready || !this.map) return;

    const fullSrc = this.map.getSource('route-full');
    if (fullSrc) {
      fullSrc.setData(route.geojson);
    }

    const start = route.points[0];
    this.currentBearing = start.camBearing;
    this.riderMarker?.setLngLat([start.lon, start.lat]);
    this.ghostMarker?.setLngLat([start.lon, start.lat]);

    this.updateCamera(start, true);
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    if (!this.ready || !this.map || !this.route) return;

    if (mode === 'overview') {
      this.map.fitBounds(this.route.bounds, {
        padding: { top: 100, bottom: 180, left: 60, right: 320 },
        pitch: 0,
        bearing: 0,
        duration: 850,
      });
    }
  }

  /**
   * Updates rider/ghost markers, completed ribbon, and 3D chase camera.
   */
  update(riderSample, ghostSample, route, forceCamera = false) {
    if (!this.ready || !this.map) return;

    const riderMoved = forceCamera || Math.abs((riderSample.dist ?? 0) - this._lastRiderDist) >= 0.4;
    const ghostMoved =
      ghostSample && (forceCamera || Math.abs((ghostSample.dist ?? 0) - this._lastGhostDist) >= 0.8);

    if (riderMoved) {
      this._lastRiderDist = riderSample.dist ?? 0;
      this.riderMarker?.setLngLat([riderSample.lon, riderSample.lat]);
    }
    if (ghostMoved) {
      this._lastGhostDist = ghostSample.dist ?? 0;
      this.ghostMarker?.setLngLat([ghostSample.lon, ghostSample.lat]);
    }

    const now = performance.now();
    const camInterval = this.lowPower ? 420 : 220;
    if (forceCamera || (riderMoved && now - this._lastCamUpdate > camInterval)) {
      this._lastCamUpdate = now;

      if (this.cameraMode !== 'overview') {
        this.updateCamera(riderSample, forceCamera);
      }
    }
  }

  updateProgressLine(route, currentDistM) {
    if (!this.ready || !this.map) return;
    const src = this.map.getSource('route-progress');
    if (!src) return;

    const pts = route.points;
    const coords = [];
    const step = Math.max(1, Math.floor(pts.length / 800));
    for (let i = 0; i < pts.length; i += step) {
      if (pts[i].dist <= currentDistM) {
        coords.push([pts[i].lon, pts[i].lat]);
      } else {
        break;
      }
    }
    if (coords.length < 2) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    src.setData({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  updateCamera(sample, immediate = false) {
    if (!this.ready || !this.map) return;

    this.currentBearing = immediate
      ? sample.camBearing
      : lerpAngle(this.currentBearing, sample.camBearing, 0.08);

    // Offset camera slightly ahead of rider in chase3d so rider sits in lower-third like Rouvy
    const lookAheadDeg = this.cameraMode === 'chase3d' ? 0.00055 : 0;
    const rad = (this.currentBearing * Math.PI) / 180;
    const centerLat = sample.lat + Math.cos(rad) * lookAheadDeg;
    const centerLon = sample.lon + (Math.sin(rad) * lookAheadDeg) / Math.cos((sample.lat * Math.PI) / 180);

    const opts =
      this.cameraMode === 'chase3d'
        ? {
            center: [centerLon, centerLat],
            zoom: this.lowPower ? 16.0 : 17.2,
            pitch: this.lowPower ? 42 : 70,
            bearing: this.currentBearing,
          }
        : {
            center: [sample.lon, sample.lat],
            zoom: 15.2,
            pitch: this.lowPower ? 0 : 32,
            bearing: this.currentBearing,
          };

    if (immediate) {
      this.map.jumpTo(opts);
    } else {
      this.map.easeTo({
        ...opts,
        duration: this.lowPower ? 420 : 240,
        easing: (t) => t,
      });
    }
  }
}
