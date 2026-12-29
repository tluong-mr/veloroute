import { parseGpx, sampleAtDistance, sampleGhostAtTime, exportRideGpx } from './gpx.js';
import {
  stepCyclingPhysics,
  getPowerZone,
  getGradeColor,
  formatDuration,
  formatSpeed,
  formatDistance,
  formatElevation,
} from './physics.js';
import { SmartTrainerController, BleHeartRateMonitor } from './ftms.js';
import { MapView } from './mapView.js';
import { StreetViewLayer } from './streetView.js';
import { ElevationChart } from './elevationChart.js';
import { RouteLibrary } from './routeLibrary.js';
import { routeStore } from './routeStore.js';
import { SimTrainer } from './simTrainer.js';
import { startTicker, substeps } from './ticker.js';

const STORAGE_KEY = 'veloroute_settings_v1';

function isMobileOrIpad() {
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod|Android/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

const DEFAULT_SETTINGS = {
  units: 'imperial',
  ftp: 200,
  totalMassKg: 84,
  trainerProfile: 'saris-h3',
  lowPowerMode: isMobileOrIpad(),
  streetProvider: 'mapillary',
  mapillaryToken: '',
  googleApiKey: '',
};

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(s) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
}

// DOM References
const el = {
  power: document.getElementById('hud-power'),
  zone: document.getElementById('hud-zone'),
  target: document.getElementById('hud-target'),
  cadence: document.getElementById('hud-cadence'),
  hr: document.getElementById('hud-hr'),
  speed: document.getElementById('hud-speed'),
  speedUnit: document.getElementById('hud-speed-unit'),
  dist: document.getElementById('hud-dist'),
  distRem: document.getElementById('hud-dist-rem'),
  time: document.getElementById('hud-time'),
  ele: document.getElementById('hud-ele'),
  grade: document.getElementById('hud-grade'),
  ghost: document.getElementById('hud-ghost'),
  routeName: document.getElementById('route-name'),

  btnH3: document.getElementById('btn-connect-h3'),
  dotH3: document.getElementById('dot-h3'),
  labelH3: document.getElementById('label-h3'),
  trainerPanelTitle: document.getElementById('trainer-panel-title'),
  labelSentGrade: document.getElementById('label-sent-grade'),
  btnHr: document.getElementById('btn-connect-hr'),
  dotHr: document.getElementById('dot-hr'),
  btnCamera: document.getElementById('btn-camera'),
  btnStreet: document.getElementById('btn-street'),
  btnRoutes: document.getElementById('btn-routes'),
  routeCount: document.getElementById('route-count'),
  btnSettings: document.getElementById('btn-settings'),

  libraryModal: document.getElementById('library-modal'),
  libraryGrid: document.getElementById('library-grid'),
  librarySearch: document.getElementById('library-search'),
  librarySort: document.getElementById('library-sort'),
  libraryDropzone: document.getElementById('library-dropzone'),
  libraryFileInput: document.getElementById('library-file-input'),
  libraryStatus: document.getElementById('library-status'),
  btnCloseLibrary: document.getElementById('btn-close-library'),

  segButtons: document.querySelectorAll('.seg-btn'),
  ctrlErgReplay: document.getElementById('controls-erg-replay'),
  ctrlErgManual: document.getElementById('controls-erg-manual'),
  ctrlSim: document.getElementById('controls-sim'),
  sliderIntensity: document.getElementById('slider-intensity'),
  valIntensity: document.getElementById('val-intensity'),
  selectSmoothing: document.getElementById('select-smoothing'),
  valGpxPower: document.getElementById('val-gpx-power'),
  sliderManualErg: document.getElementById('slider-manual-erg'),
  valManualErg: document.getElementById('val-manual-erg'),
  ergDeltaBtns: document.querySelectorAll('[data-erg-delta]'),
  sliderDifficulty: document.getElementById('slider-difficulty'),
  valDifficulty: document.getElementById('val-difficulty'),
  valSentGrade: document.getElementById('val-sent-grade'),

  btnPlayPause: document.getElementById('btn-play-pause'),
  btnReset: document.getElementById('btn-reset'),
  btnExport: document.getElementById('btn-export'),
  bleLog: document.getElementById('ble-log'),

  streetPanel: document.getElementById('street-panel'),
  streetImg: document.getElementById('street-img'),
  streetStatus: document.getElementById('street-status'),
  streetEmpty: document.getElementById('street-empty'),
  btnCloseStreet: document.getElementById('btn-close-street'),
  btnStreetSettings: document.getElementById('btn-street-settings'),

  elevCanvas: document.getElementById('elevation-canvas'),

  modal: document.getElementById('settings-modal'),
  setUnits: document.getElementById('set-units'),
  setFtp: document.getElementById('set-ftp'),
  setWeight: document.getElementById('set-weight'),
  setStreetProvider: document.getElementById('set-street-provider'),
  setMapillaryToken: document.getElementById('set-mapillary-token'),
  setGoogleKey: document.getElementById('set-google-key'),
  setLowPower: document.getElementById('set-low-power'),
  btnCancelSettings: document.getElementById('btn-cancel-settings'),
  btnSaveSettings: document.getElementById('btn-save-settings'),
};

// App State
const state = {
  settings: loadSettings(),
  route: null,
  isRunning: false,
  mode: 'erg-replay', // 'erg-replay' | 'erg-manual' | 'sim'
  intensityPct: 100,
  smoothingKey: 'power10s',
  manualErgWatts: 150,
  trainerDifficultyPct: 100,

  distM: 0,
  elapsedSec: 0,
  speedMps: 0,

  livePower: 0,
  liveCadence: 0,
  liveHr: 0,
  externalHr: 0,

  recordedSamples: [],
  lastRecordSec: -1,
  lastProgressDrawMs: 0,
  lastHudDrawMs: 0,
};

const logLines = [];
function appendLog(msg) {
  logLines.push(msg);
  if (logLines.length > 40) logLines.shift();
  el.bleLog.textContent = logLines.join('\n');
  el.bleLog.scrollTop = el.bleLog.scrollHeight;
}

// Controllers
const simTrainer = new SimTrainer();
const simParam = new URLSearchParams(window.location.search).get('sim');
if (simParam !== null) {
  const watts = Number(simParam);
  simTrainer.enabled = true;
  simTrainer.simEffortWatts = Number.isFinite(watts) && watts > 0 ? watts : 165;
}

const mapView = new MapView('map', { lowPower: Boolean(state.settings.lowPowerMode) });
document.body.classList.toggle('low-power', Boolean(state.settings.lowPowerMode));
const streetView = new StreetViewLayer({
  panelEl: el.streetPanel,
  imgEl: el.streetImg,
  statusEl: el.streetStatus,
  emptyEl: el.streetEmpty,
});
const elevChart = new ElevationChart(el.elevCanvas, {
  onSeek: (targetDistM) => {
    if (!state.route) return;
    state.distM = Math.max(0, Math.min(state.route.totalDistanceM, targetDistM));
    const sample = sampleAtDistance(state.route, state.distM);
    state.elapsedSec = sample.elapsedSec;
    mapView.updateProgressLine(state.route, state.distM);
    updateFrame(0, true);
    sendTrainerCommand(sample, true);
  },
});

const routeLibrary = new RouteLibrary({
  modalEl: el.libraryModal,
  gridEl: el.libraryGrid,
  searchEl: el.librarySearch,
  sortEl: el.librarySort,
  dropzoneEl: el.libraryDropzone,
  fileInputEl: el.libraryFileInput,
  statusEl: el.libraryStatus,
  countBadgeEl: el.routeCount,
  onSelectRoute: async (meta) => {
    await loadRouteByMeta(meta);
  },
  onRenameRoute: (meta) => {
    if (meta && meta.filename === routeLibrary.activeFilename && state.route) {
      state.route.name = meta.name;
      el.routeName.textContent = meta.name;
    }
  },
  onLog: appendLog,
});

const h3 = new SmartTrainerController({
  onTelemetry: (data) => {
    if (data.powerWatts !== null) state.livePower = data.powerWatts;
    if (data.cadenceRpm !== null) state.liveCadence = Math.round(data.cadenceRpm);
    if (data.heartRateBpm !== null && data.heartRateBpm > 0 && state.externalHr === 0) {
      state.liveHr = data.heartRateBpm;
    }
    // Auto-start ride when user begins pedaling on trainer
    if (!state.isRunning && state.livePower > 20) {
      setRunning(true);
    }
  },
  onStatus: ({ state: st, name }) => {
    if (st === 'connected') {
      const displayName = name || h3.profile.shortName || 'Trainer';
      el.btnH3.classList.remove('btn-primary');
      el.btnH3.classList.add('btn-connected');
      el.dotH3.classList.add('live');
      el.labelH3.textContent = displayName;
      el.trainerPanelTitle.textContent = `${h3.profile.shortName} Control`;
      el.labelSentGrade.textContent = `Grade Sent to ${h3.profile.shortName}`;
      if (state.route) {
        sendTrainerCommand(sampleAtDistance(state.route, state.distM), true);
      }
    } else if (st === 'connecting') {
      el.labelH3.textContent = 'Pairing...';
    } else {
      el.btnH3.classList.remove('btn-connected');
      el.btnH3.classList.add('btn-primary');
      el.dotH3.classList.remove('live');
      el.labelH3.textContent = 'Connect Trainer';
      el.trainerPanelTitle.textContent = 'Trainer Control';
      el.labelSentGrade.textContent = 'Grade Sent to Trainer';
      state.livePower = 0;
      state.liveCadence = 0;
    }
  },
  onLog: appendLog,
});

const hrMonitor = new BleHeartRateMonitor({
  onHeartRate: (bpm) => {
    state.externalHr = bpm;
    state.liveHr = bpm;
  },
  onStatus: ({ state: st }) => {
    if (st === 'connected') {
      el.btnHr.classList.add('btn-connected');
      el.dotHr.classList.add('live');
    } else {
      el.btnHr.classList.remove('btn-connected');
      el.dotHr.classList.remove('live');
      state.externalHr = 0;
    }
  },
  onLog: appendLog,
});

function computeTargetErg(sample) {
  if (state.mode === 'erg-manual') {
    return state.manualErgWatts;
  }
  const base = sample[state.smoothingKey] ?? sample.power10s ?? 150;
  // Keep a gentle floor (55W) in ERG replay so brief outdoor coasting doesn't drop chain tension completely
  const scaled = Math.round((Math.max(55, base) * state.intensityPct) / 100);
  return Math.max(40, Math.min(800, scaled));
}

function sendTrainerCommand(sample, force = false) {
  if (!h3.connected) return;
  if (state.mode === 'sim') {
    const scaledGrade = (sample.grade * state.trainerDifficultyPct) / 100;
    h3.setSimGrade(scaledGrade, force);
  } else {
    const targetWatts = computeTargetErg(sample);
    h3.setTargetPower(targetWatts, force);
  }
}

function setMode(mode) {
  state.mode = mode;
  el.segButtons.forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  el.ctrlErgReplay.classList.toggle('hidden', mode !== 'erg-replay');
  el.ctrlErgManual.classList.toggle('hidden', mode !== 'erg-manual');
  el.ctrlSim.classList.toggle('hidden', mode !== 'sim');

  if (state.route) {
    const sample = sampleAtDistance(state.route, state.distM);
    sendTrainerCommand(sample, true);
    updateHud(sample, sampleGhostAtTime(state.route, state.elapsedSec));
  }
}

function setRunning(running) {
  state.isRunning = running;
  el.btnPlayPause.textContent = running ? '⏸ Pause' : '▶ Start Ride';
  el.btnPlayPause.classList.toggle('btn-orange', !running);
  el.btnPlayPause.classList.toggle('btn-active', running);
}

function applySettingsToUi() {
  const s = state.settings;
  el.setUnits.value = s.units;
  el.setFtp.value = s.ftp;
  el.setWeight.value = s.totalMassKg;
  el.setStreetProvider.value = s.streetProvider;
  el.setMapillaryToken.value = s.mapillaryToken;
  el.setGoogleKey.value = s.googleApiKey;
  if (el.setLowPower) el.setLowPower.checked = Boolean(s.lowPowerMode);
  document.body.classList.toggle('low-power', Boolean(s.lowPowerMode));

  elevChart.setUnits(s.units);
  routeLibrary.setUnits(s.units);
  streetView.configure({
    provider: s.streetProvider,
    mapillaryToken: s.mapillaryToken,
    googleApiKey: s.googleApiKey,
  });
}

async function loadRouteByMeta(meta) {
  try {
    const xmlText = await routeStore.getXml(meta);
    loadRouteFromXml(xmlText, meta.filename.replace(/\.gpx$/i, ''));
    routeLibrary.setActiveFilename(meta.filename);
    localStorage.setItem('veloroute_last_route', meta.filename);
  } catch (err) {
    appendLog(`Could not load ${meta.filename}: ${err.message}`);
  }
}

function loadRouteFromXml(xmlText, filename) {
  const route = parseGpx(xmlText, filename);
  state.route = route;
  state.distM = 0;
  state.elapsedSec = 0;
  state.speedMps = 0;
  state.recordedSamples = [];
  state.lastRecordSec = -1;

  el.routeName.textContent = route.name || filename;
  mapView.setRoute(route);
  elevChart.setRoute(route);

  const distFmt = formatDistance(route.totalDistanceM, state.settings.units);
  appendLog(
    `Loaded "${route.name}": ${distFmt.value} ${distFmt.unit}, avg ${route.avgPower}W, ${route.points.length} pts.`
  );
  updateFrame(0, true);
}

function updateHud(sample, ghost) {
  const units = state.settings.units;

  // Power & Zone
  el.power.textContent = Math.round(state.livePower);
  const z = getPowerZone(state.livePower, state.settings.ftp);
  el.zone.textContent = `Z${z.zone} ${z.name}`;
  el.zone.style.background = z.color;

  if (state.mode === 'sim') {
    const sentGrade = (sample.grade * state.trainerDifficultyPct) / 100;
    el.target.textContent = `SIM ${sentGrade >= 0 ? '+' : ''}${sentGrade.toFixed(1)}%`;
    el.valSentGrade.textContent = `${sentGrade >= 0 ? '+' : ''}${sentGrade.toFixed(1)}%`;
  } else {
    const targetW = computeTargetErg(sample);
    el.target.textContent = `ERG ${targetW} W`;
  }

  el.valGpxPower.textContent = `${sample[state.smoothingKey] ?? sample.power ?? 0} W`;
  el.cadence.textContent = Math.round(state.liveCadence);
  el.hr.textContent = state.liveHr > 0 ? Math.round(state.liveHr) : '--';

  // Speed, Distance, Elevation, Time
  const spd = formatSpeed(state.speedMps, units);
  el.speed.textContent = spd.value;
  el.speedUnit.textContent = spd.unit;

  const done = formatDistance(state.distM, units);
  const total = formatDistance(state.route.totalDistanceM, units);
  el.dist.textContent = done.value;
  el.distRem.textContent = `of ${total.value} ${total.unit}`;

  el.time.textContent = formatDuration(state.elapsedSec);
  const eleFmt = formatElevation(sample.ele, units);
  el.ele.textContent = `${eleFmt.value} ${eleFmt.unit}`;

  // Grade
  el.grade.textContent = `${sample.grade >= 0 ? '+' : ''}${sample.grade.toFixed(1)}%`;
  el.grade.style.color = getGradeColor(sample.grade);

  // Ghost Delta
  const deltaM = state.distM - ghost.dist;
  if (Math.abs(deltaM) < 8) {
    el.ghost.textContent = 'EVEN';
  } else {
    const sign = deltaM > 0 ? '+' : '-';
    const absM = Math.abs(deltaM);
    if (units === 'metric') {
      el.ghost.textContent = absM >= 1000 ? `${sign}${(absM / 1000).toFixed(2)} km` : `${sign}${Math.round(absM)} m`;
    } else {
      const ft = absM * 3.28084;
      el.ghost.textContent = ft >= 1000 ? `${sign}${(absM / 1609.344).toFixed(2)} mi` : `${sign}${Math.round(ft)} ft`;
    }
  }
}

function updateFrame(dtSec, forceCamera = false) {
  if (!state.route) return;

  if (simTrainer.enabled && !h3.connected && dtSec > 0) {
    const sampleForSim = sampleAtDistance(state.route, state.distM);
    const simTel = simTrainer.step({
      mode: state.mode,
      targetErgWatts: computeTargetErg(sampleForSim),
      gradePct: sampleForSim.grade,
      dtSec: Math.min(dtSec, 5),
      isRunning: state.isRunning,
    });
    state.livePower = simTel.powerWatts;
    state.liveCadence = simTel.cadenceRpm;
    if (state.externalHr === 0) {
      state.liveHr = simTel.heartRateBpm;
    }
  }

  if (state.isRunning && dtSec > 0) {
    for (const stepDt of substeps(dtSec)) {
      const stepSample = sampleAtDistance(state.route, state.distM);
      state.elapsedSec += stepDt;
      state.speedMps = stepCyclingPhysics({
        speedMps: state.speedMps,
        powerWatts: state.livePower,
        gradePct: stepSample.grade,
        totalMassKg: state.settings.totalMassKg,
        dtSec: stepDt,
      });
      state.distM = Math.min(state.route.totalDistanceM, state.distM + state.speedMps * stepDt);
      if (state.distM >= state.route.totalDistanceM) break;
    }

    const recSample = sampleAtDistance(state.route, state.distM);
    // Record 1 Hz sample for GPX export
    const secBucket = Math.floor(state.elapsedSec);
    if (secBucket > state.lastRecordSec) {
      state.lastRecordSec = secBucket;
      state.recordedSamples.push({
        lat: recSample.lat,
        lon: recSample.lon,
        ele: recSample.ele,
        timeIso: new Date().toISOString(),
        power: state.livePower,
        hr: state.liveHr,
        cad: state.liveCadence,
      });
    }

    // Stop cleanly at route finish
    if (state.distM >= state.route.totalDistanceM) {
      setRunning(false);
      appendLog('🎉 Route complete! Click Export to save your indoor GPX.');
    }
  } else if (!state.isRunning) {
    state.speedMps = Math.max(0, state.speedMps - 4 * Math.min(dtSec, 5));
  }

  const nextSample = sampleAtDistance(state.route, state.distM);
  const ghost = sampleGhostAtTime(state.route, state.elapsedSec);

  // Send ERG/SIM command to Saris H3 (internally throttled)
  if (state.isRunning && h3.connected) {
    sendTrainerCommand(nextSample, false);
  }

  const now = performance.now();
  if (forceCamera || now - state.lastHudDrawMs > 200) {
    state.lastHudDrawMs = now;
    updateHud(nextSample, ghost);
  }

  mapView.update(nextSample, ghost, state.route, forceCamera);
  elevChart.update(state.distM, ghost.dist, forceCamera);

  if (forceCamera || (state.isRunning && now - state.lastProgressDrawMs > 1500)) {
    state.lastProgressDrawMs = now;
    mapView.updateProgressLine(state.route, state.distM);
  }

  if (streetView.enabled) {
    streetView.update(nextSample);
  }
}

// Background-safe simulation loop (~15 Hz active, ~2.5 Hz idle)
let lastTs = performance.now();
function loop() {
  const now = performance.now();
  const isIdle = !state.isRunning && state.speedMps <= 0.05;
  if (isIdle && now - lastTs < 400) return;
  const dtSec = Math.max(0, (now - lastTs) / 1000);
  lastTs = now;
  updateFrame(dtSec, false);
}

// Event Listeners
el.btnH3.addEventListener('click', async () => {
  try {
    if (h3.connected) {
      await h3.disconnect();
    } else {
      await h3.connect();
    }
  } catch (err) {
    if (err.name !== 'NotFoundError') {
      appendLog(`BLE error: ${err.message}`);
    } else {
      appendLog('Bluetooth pairing canceled.');
    }
  }
});

el.btnHr.addEventListener('click', async () => {
  try {
    if (hrMonitor.connected) {
      hrMonitor.disconnect();
    } else {
      await hrMonitor.connect();
    }
  } catch (err) {
    if (err.name !== 'NotFoundError') {
      appendLog(`HR BLE error: ${err.message}`);
    }
  }
});

const CAMERA_MODES = [
  { id: 'chase3d', label: 'Cam: 3D Chase' },
  { id: 'follow2d', label: 'Cam: 2D Follow' },
  { id: 'overview', label: 'Cam: Overview' },
];
let camIdx = 0;
el.btnCamera.addEventListener('click', () => {
  camIdx = (camIdx + 1) % CAMERA_MODES.length;
  const m = CAMERA_MODES[camIdx];
  el.btnCamera.textContent = m.label;
  mapView.setCameraMode(m.id);
  if (m.id !== 'overview' && state.route) {
    mapView.updateCamera(sampleAtDistance(state.route, state.distM), true);
  }
});

el.btnStreet.addEventListener('click', () => {
  const next = !streetView.enabled;
  streetView.setEnabled(next);
  el.btnStreet.classList.toggle('btn-active', next);
  if (next && state.route) {
    streetView.update(sampleAtDistance(state.route, state.distM));
  }
});

el.btnCloseStreet.addEventListener('click', () => {
  streetView.setEnabled(false);
  el.btnStreet.classList.remove('btn-active');
});

el.btnStreetSettings.addEventListener('click', () => {
  applySettingsToUi();
  el.modal.classList.remove('hidden');
});

el.segButtons.forEach((btn) => {
  btn.addEventListener('click', () => setMode(btn.dataset.mode));
});

el.sliderIntensity.addEventListener('input', () => {
  state.intensityPct = Number(el.sliderIntensity.value);
  el.valIntensity.textContent = `${state.intensityPct}%`;
  if (state.route) sendTrainerCommand(sampleAtDistance(state.route, state.distM), true);
});

el.selectSmoothing.addEventListener('change', () => {
  state.smoothingKey = el.selectSmoothing.value;
  if (state.route) sendTrainerCommand(sampleAtDistance(state.route, state.distM), true);
});

function setManualErg(watts) {
  state.manualErgWatts = Math.max(40, Math.min(500, Math.round(watts / 5) * 5));
  el.sliderManualErg.value = state.manualErgWatts;
  el.valManualErg.textContent = `${state.manualErgWatts} W`;
  if (state.mode === 'erg-manual' && state.route) {
    sendTrainerCommand(sampleAtDistance(state.route, state.distM), true);
  }
}

el.sliderManualErg.addEventListener('input', () => setManualErg(Number(el.sliderManualErg.value)));
el.ergDeltaBtns.forEach((b) => {
  b.addEventListener('click', () => setManualErg(state.manualErgWatts + Number(b.dataset.ergDelta)));
});

el.sliderDifficulty.addEventListener('input', () => {
  state.trainerDifficultyPct = Number(el.sliderDifficulty.value);
  el.valDifficulty.textContent = `${state.trainerDifficultyPct}%`;
  if (state.mode === 'sim' && state.route) {
    sendTrainerCommand(sampleAtDistance(state.route, state.distM), true);
  }
});

el.btnPlayPause.addEventListener('click', () => setRunning(!state.isRunning));

el.btnReset.addEventListener('click', () => {
  setRunning(false);
  state.distM = 0;
  state.elapsedSec = 0;
  state.speedMps = 0;
  state.recordedSamples = [];
  state.lastRecordSec = -1;
  if (state.route) {
    mapView.updateProgressLine(state.route, 0);
    updateFrame(0, true);
  }
});

el.btnExport.addEventListener('click', async () => {
  if (state.recordedSamples.length < 2) {
    appendLog('Ride for a few seconds before exporting a GPX file.');
    return;
  }
  const xml = exportRideGpx(state.recordedSamples, state.route?.name || 'BayTrail Ride');
  const filename = `VeloRoute_${new Date().toISOString().slice(0, 10)}.gpx`;
  const file = new File([xml], filename, { type: 'application/gpx+xml' });

  // On iPad/iOS, use native Share Sheet (AirDrop / Save to Files / Strava) when supported
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      appendLog(`Shared ${state.recordedSamples.length}s indoor ride GPX.`);
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }

  const blob = new Blob([xml], { type: 'application/gpx+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  appendLog(`Exported ${state.recordedSamples.length}s indoor ride GPX.`);
});

el.btnRoutes.addEventListener('click', () => routeLibrary.open());
el.btnCloseLibrary.addEventListener('click', () => routeLibrary.close());
el.libraryModal.addEventListener('click', (e) => {
  if (e.target === el.libraryModal) routeLibrary.close();
});

// Allow dragging & dropping a .gpx file anywhere on the window to save & load it
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  if (el.libraryDropzone.contains(e.target)) return;
  e.preventDefault();
  const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
    /\.(gpx|xml)$/i.test(f.name)
  );
  if (files.length) {
    await routeLibrary.uploadFiles(files, true);
  }
});

// Settings Modal
el.btnSettings.addEventListener('click', () => {
  applySettingsToUi();
  el.modal.classList.remove('hidden');
});
el.btnCancelSettings.addEventListener('click', () => el.modal.classList.add('hidden'));
el.btnSaveSettings.addEventListener('click', () => {
  const prevLowPower = Boolean(state.settings.lowPowerMode);
  const nextLowPower = Boolean(el.setLowPower?.checked);
  state.settings = {
    ...state.settings,
    units: el.setUnits.value,
    ftp: Math.max(80, Math.min(500, Number(el.setFtp.value) || 200)),
    totalMassKg: Math.max(45, Math.min(150, Number(el.setWeight.value) || 84)),
    lowPowerMode: nextLowPower,
    streetProvider: el.setStreetProvider.value,
    mapillaryToken: el.setMapillaryToken.value.trim(),
    googleApiKey: el.setGoogleKey.value.trim(),
  };
  saveSettings(state.settings);
  applySettingsToUi();
  el.modal.classList.add('hidden');
  if (prevLowPower !== nextLowPower) {
    location.reload();
    return;
  }
  if (state.route) updateFrame(0, false);
});

// Keyboard shortcuts (Space = play/pause, ArrowUp/Down = adjust ERG)
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    setRunning(!state.isRunning);
  } else if (e.code === 'ArrowUp' && state.mode === 'erg-manual') {
    e.preventDefault();
    setManualErg(state.manualErgWatts + 5);
  } else if (e.code === 'ArrowDown' && state.mode === 'erg-manual') {
    e.preventDefault();
    setManualErg(state.manualErgWatts - 5);
  }
});

// Boot
async function boot() {
  applySettingsToUi();
  try {
    mapView.init([-122.3407, 37.531]);
  } catch (err) {
    appendLog(`Map init warning: ${err.message}`);
  }

  try {
    const routes = await routeLibrary.refresh();
    const lastSaved = localStorage.getItem('veloroute_last_route');
    const chosen =
      routes.find((r) => r.filename === lastSaved) ||
      routes.find((r) => r.filename === 'Default.gpx') ||
      routes[0];
    if (chosen) {
      await loadRouteByMeta(chosen);
    } else {
      appendLog('No routes in public/routes/ yet. Click "Routes" to add a GPX file.');
    }
  } catch (err) {
    appendLog(`Could not load route library: ${err.message}`);
  }

  startTicker(loop, 66);
}

boot();
