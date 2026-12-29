/**
 * Dual-Mode Bluetooth Low Energy Smart Trainer & Heart Rate Controller
 * - On Mac / Windows Chrome & Edge: uses Web Bluetooth (navigator.bluetooth)
 * - On iPad / iPhone (Capacitor native app): uses Apple CoreBluetooth via @capacitor-community/bluetooth-le
 *
 * Supports Saris H3/H3+, Wahoo KICKR/CORE/SNAP/MOVE (FTMS + legacy CPS), Zwift Hub/Hub One,
 * any FTMS (0x1826) smart trainer, and any BLE Heart Rate Monitor (0x180D).
 */

const FTMS_SERVICE = 0x1826;
const INDOOR_BIKE_DATA_CHAR = 0x2ad2;
const CONTROL_POINT_CHAR = 0x2ad9;
const SUPPORTED_POWER_RANGE_CHAR = 0x2ad8;
const FTMS_STATUS_CHAR = 0x2ada;

const CPS_SERVICE = 0x1818;
const CPS_MEASUREMENT_CHAR = 0x2a63;
const WAHOO_TRAINER_CHAR = 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b';

const HRS_SERVICE = 0x180d;
const HR_MEASUREMENT_CHAR = 0x2a37;

const OP_REQUEST_CONTROL = 0x00;
const OP_RESET = 0x01;
const OP_SET_TARGET_POWER = 0x05;
const OP_START_RESUME = 0x07;
const OP_STOP_PAUSE = 0x08;
const OP_SET_INDOOR_BIKE_SIM = 0x11;
const OP_RESPONSE_CODE = 0x80;

// Wahoo legacy CPS trainer opcodes
const WAHOO_OP_UNLOCK = 0x20;
const WAHOO_OP_SET_ERG = 0x42;
const WAHOO_OP_SET_GRADE = 0x46;

const RESULT_NAMES = {
  0x01: 'Success',
  0x02: 'Op Code Not Supported',
  0x03: 'Invalid Parameter',
  0x04: 'Operation Failed',
  0x05: 'Control Not Permitted',
};

function uuid16(num) {
  return `0000${num.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
}

function hexToDataView(hex) {
  if (!hex || typeof hex !== 'string') return new DataView(new ArrayBuffer(0));
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return new DataView(out.buffer);
}

function getNativeBle() {
  if (
    typeof window !== 'undefined' &&
    window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === 'function' &&
    window.Capacitor.isNativePlatform() &&
    window.Capacitor.Plugins &&
    window.Capacitor.Plugins.BluetoothLe
  ) {
    return window.Capacitor.Plugins.BluetoothLe;
  }
  return null;
}

let nativeBleInitialized = false;
async function ensureNativeBle() {
  const ble = getNativeBle();
  if (!ble) return null;
  if (!nativeBleInitialized) {
    await ble.initialize();
    nativeBleInitialized = true;
  }
  return ble;
}

export const TRAINER_PROFILES = {
  'saris-h3': {
    id: 'saris-h3',
    label: 'Saris H3 / H3+',
    shortName: 'Saris H3',
    connectLabel: 'Connect Saris H3',
    panelTitle: 'Saris H3 Control',
    ergThrottleMs: 350,
    simThrottleMs: 450,
    defaultPowerRange: { min: 25, max: 2000, inc: 1 },
  },
  wahoo: {
    id: 'wahoo',
    label: 'Wahoo KICKR / CORE',
    shortName: 'Wahoo',
    connectLabel: 'Connect Wahoo',
    panelTitle: 'Wahoo KICKR Control',
    ergThrottleMs: 250,
    simThrottleMs: 300,
    defaultPowerRange: { min: 25, max: 2200, inc: 1 },
  },
  zwift: {
    id: 'zwift',
    label: 'Zwift Hub / Hub One',
    shortName: 'Zwift Hub',
    connectLabel: 'Connect Zwift Hub',
    panelTitle: 'Zwift Hub Control',
    ergThrottleMs: 250,
    simThrottleMs: 300,
    defaultPowerRange: { min: 25, max: 1800, inc: 1 },
  },
  generic: {
    id: 'generic',
    label: 'Any FTMS Trainer',
    shortName: 'Trainer',
    connectLabel: 'Connect Trainer',
    panelTitle: 'Trainer Control',
    ergThrottleMs: 350,
    simThrottleMs: 400,
    defaultPowerRange: { min: 25, max: 1800, inc: 1 },
  },
};

export function isWebBluetoothSupported() {
  return Boolean(getNativeBle()) || (typeof navigator !== 'undefined' && 'bluetooth' in navigator);
}

/**
 * Decodes FTMS Indoor Bike Data (0x2AD2) per Bluetooth SIG FTMS v1.0 spec.
 */
export function parseIndoorBikeData(dataView) {
  const result = {
    speedKph: null,
    cadenceRpm: null,
    powerWatts: null,
    heartRateBpm: null,
    resistanceLevel: null,
  };

  if (dataView.byteLength < 2) return result;
  const flags = dataView.getUint16(0, true);
  let offset = 2;

  const hasMore = (need) => offset + need <= dataView.byteLength;

  if ((flags & 0x0001) === 0 && hasMore(2)) {
    result.speedKph = dataView.getUint16(offset, true) * 0.01;
    offset += 2;
  }
  if (flags & 0x0002 && hasMore(2)) offset += 2;
  if (flags & 0x0004 && hasMore(2)) {
    result.cadenceRpm = dataView.getUint16(offset, true) * 0.5;
    offset += 2;
  }
  if (flags & 0x0008 && hasMore(2)) offset += 2;
  if (flags & 0x0010 && hasMore(3)) offset += 3;
  if (flags & 0x0020 && hasMore(2)) {
    result.resistanceLevel = dataView.getInt16(offset, true);
    offset += 2;
  }
  if (flags & 0x0040 && hasMore(2)) {
    result.powerWatts = Math.max(0, dataView.getInt16(offset, true));
    offset += 2;
  }
  if (flags & 0x0080 && hasMore(2)) offset += 2;
  if (flags & 0x0100 && hasMore(5)) offset += 5;
  if (flags & 0x0200 && hasMore(1)) {
    result.heartRateBpm = dataView.getUint8(offset);
    offset += 1;
  }

  return result;
}

/**
 * Decodes Cycling Power Measurement (0x2A63) for legacy Wahoo KICKR fallback.
 */
export function parseCyclingPowerData(dataView) {
  const result = {
    speedKph: null,
    cadenceRpm: null,
    powerWatts: null,
    heartRateBpm: null,
    resistanceLevel: null,
  };
  if (dataView.byteLength < 4) return result;
  result.powerWatts = Math.max(0, dataView.getInt16(2, true));
  return result;
}

const AUTO_FILTERS = [
  { services: [FTMS_SERVICE] },
  { namePrefix: 'KICKR', services: [CPS_SERVICE] },
  { namePrefix: 'Wahoo', services: [CPS_SERVICE] },
];

function detectTrainerProfile(deviceName = '') {
  const n = deviceName.toLowerCase();
  if (n.includes('hammer') || n.includes('saris') || n.includes('h3') || n.includes('magnus')) {
    return TRAINER_PROFILES['saris-h3'];
  }
  if (n.includes('kickr') || n.includes('wahoo')) {
    return TRAINER_PROFILES.wahoo;
  }
  if (n.includes('zwift') || n.includes('hub')) {
    return TRAINER_PROFILES.zwift;
  }
  return TRAINER_PROFILES.generic;
}

export class SmartTrainerController {
  constructor({ onTelemetry, onStatus, onLog } = {}) {
    this.profile = TRAINER_PROFILES.generic;
    this.onTelemetry = onTelemetry || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onLog = onLog || (() => {});

    this.device = null;
    this.nativeDeviceId = null;
    this.nativeListeners = [];
    this.server = null;
    this.protocol = 'ftms'; // 'ftms' | 'wahoo-cps'
    this.controlPoint = null;
    this.wahooChar = null;
    this.bikeDataChar = null;
    this.connected = false;
    this.hasControl = false;

    this.powerRange = { ...this.profile.defaultPowerRange };
    this._writeQueue = Promise.resolve();
    this._pendingResolve = null;
    this._lastSentErg = null;
    this._lastSentGrade = null;
    this._lastCommandTime = 0;
    this._rawPacketLogs = 0;

    this._onDisconnected = this._handleDisconnected.bind(this);
    this._onBikeData = this._handleBikeData.bind(this);
    this._onCpsData = this._handleCpsData.bind(this);
    this._onControlResponse = this._handleControlResponse.bind(this);
  }

  log(msg) {
    const ts = new Date().toLocaleTimeString();
    this.onLog(`[${ts}] ${msg}`);
  }

  async connect() {
    const nativeBle = await ensureNativeBle();
    if (nativeBle) {
      return this._connectNative(nativeBle);
    }

    if (!isWebBluetoothSupported()) {
      throw new Error('Web Bluetooth is not supported in this browser. Please use Chrome or Edge.');
    }

    this.onStatus({ state: 'connecting', name: 'Scanning...' });
    this.log('Scanning for smart trainers (Saris, Wahoo, Zwift Hub, FTMS)...');

    const device = await navigator.bluetooth.requestDevice({
      filters: AUTO_FILTERS,
      optionalServices: [FTMS_SERVICE, CPS_SERVICE, HRS_SERVICE, 0x180a],
    });

    this.profile = detectTrainerProfile(device.name || '');
    this.device = device;
    this.device.addEventListener('gattserverdisconnected', this._onDisconnected);
    this.log(`Selected ${device.name || 'Smart Trainer'} (profile: ${this.profile.label})`);

    this.server = await device.gatt.connect();

    let ftmsService = null;
    try {
      ftmsService = await this.server.getPrimaryService(FTMS_SERVICE);
    } catch {
      ftmsService = null;
    }

    if (ftmsService) {
      await this._initFtmsWeb(ftmsService, device);
    } else {
      const cpsService = await this.server.getPrimaryService(CPS_SERVICE);
      await this._initWahooLegacyWeb(cpsService, device);
    }
  }

  async _connectNative(ble) {
    this.onStatus({ state: 'connecting', name: 'Scanning...' });
    this.log('Scanning via Apple CoreBluetooth (Saris, Wahoo, Zwift Hub, FTMS)...');

    const device = await ble.requestDevice({
      services: [uuid16(FTMS_SERVICE)],
      optionalServices: [uuid16(FTMS_SERVICE), uuid16(CPS_SERVICE), uuid16(HRS_SERVICE)],
    });

    this.profile = detectTrainerProfile(device.name || '');
    this.nativeDeviceId = device.deviceId;
    this.powerRange = { ...this.profile.defaultPowerRange };
    this.log(`Selected ${device.name || 'Smart Trainer'} (CoreBluetooth)`);

    const discListener = await ble.addListener(`disconnected|${device.deviceId}`, () => {
      this._handleDisconnected();
    });
    this.nativeListeners.push(discListener);

    await ble.connect({ deviceId: device.deviceId });
    const { services = [] } = await ble.getServices({ deviceId: device.deviceId });
    const hasFtms = services.some((s) => s.uuid.toLowerCase() === uuid16(FTMS_SERVICE));

    if (hasFtms) {
      this.protocol = 'ftms';
      const ftmsUuid = uuid16(FTMS_SERVICE);
      const bikeChar = uuid16(INDOOR_BIKE_DATA_CHAR);
      const ctrlChar = uuid16(CONTROL_POINT_CHAR);

      // Optional: read Supported Power Range
      try {
        const res = await ble.read({
          deviceId: device.deviceId,
          service: ftmsUuid,
          characteristic: uuid16(SUPPORTED_POWER_RANGE_CHAR),
        });
        const dv = hexToDataView(res.value);
        if (dv.byteLength >= 6) {
          this.powerRange = {
            min: dv.getInt16(0, true),
            max: dv.getInt16(2, true),
            inc: dv.getUint16(4, true) || 1,
          };
        }
      } catch {
        // Optional
      }

      const bikeListener = await ble.addListener(
        `notification|${device.deviceId}|${ftmsUuid}|${bikeChar}`,
        (ev) => this._handleBikeDataView(hexToDataView(ev?.value))
      );
      this.nativeListeners.push(bikeListener);
      await ble.startNotifications({ deviceId: device.deviceId, service: ftmsUuid, characteristic: bikeChar });

      const ctrlListener = await ble.addListener(
        `notification|${device.deviceId}|${ftmsUuid}|${ctrlChar}`,
        (ev) => this._handleControlDataView(hexToDataView(ev?.value))
      );
      this.nativeListeners.push(ctrlListener);
      await ble.startNotifications({ deviceId: device.deviceId, service: ftmsUuid, characteristic: ctrlChar });

      this.connected = true;
      this._lastSentErg = null;
      this._lastSentGrade = null;
      this._rawPacketLogs = 0;

      const ctrlOk = await this._sendControlCommand(new Uint8Array([OP_REQUEST_CONTROL]), 'Request Control');
      this.hasControl = ctrlOk;
      await this._sendControlCommand(new Uint8Array([OP_START_RESUME]), 'Start/Resume');

      this.onStatus({
        state: 'connected',
        name: device.name || this.profile.shortName,
        hasControl: this.hasControl,
        protocol: 'FTMS (CoreBluetooth)',
      });
      this.log(`Connected via CoreBluetooth FTMS (${device.name || this.profile.shortName}).`);
    } else {
      this.protocol = 'wahoo-cps';
      const cpsUuid = uuid16(CPS_SERVICE);
      const measChar = uuid16(CPS_MEASUREMENT_CHAR);

      const cpsListener = await ble.addListener(
        `notification|${device.deviceId}|${cpsUuid}|${measChar}`,
        (ev) => this.onTelemetry(parseCyclingPowerData(hexToDataView(ev?.value)))
      );
      this.nativeListeners.push(cpsListener);
      await ble.startNotifications({ deviceId: device.deviceId, service: cpsUuid, characteristic: measChar });

      this.connected = true;
      this.hasControl = true;
      await this._writeWahooCommand(new Uint8Array([WAHOO_OP_UNLOCK, 0xee, 0xfc]), 'Wahoo Unlock');

      this.onStatus({
        state: 'connected',
        name: device.name || 'Wahoo KICKR',
        hasControl: true,
        protocol: 'Wahoo CPS (CoreBluetooth)',
      });
      this.log(`Connected via CoreBluetooth Wahoo CPS (${device.name || 'Wahoo KICKR'}).`);
    }
  }

  async _initFtmsWeb(service, device) {
    this.protocol = 'ftms';
    this.powerRange = { ...this.profile.defaultPowerRange };

    try {
      const rangeChar = await service.getCharacteristic(SUPPORTED_POWER_RANGE_CHAR);
      const dv = await rangeChar.readValue();
      if (dv.byteLength >= 6) {
        this.powerRange = {
          min: dv.getInt16(0, true),
          max: dv.getInt16(2, true),
          inc: dv.getUint16(4, true) || 1,
        };
        this.log(
          `Power range: ${this.powerRange.min}W – ${this.powerRange.max}W (step ${this.powerRange.inc}W)`
        );
      }
    } catch {
      // Optional
    }

    this.bikeDataChar = await service.getCharacteristic(INDOOR_BIKE_DATA_CHAR);
    this.bikeDataChar.addEventListener('characteristicvaluechanged', this._onBikeData);
    await this.bikeDataChar.startNotifications();
    this.log('Subscribed to FTMS Indoor Bike Data (0x2AD2).');

    this.controlPoint = await service.getCharacteristic(CONTROL_POINT_CHAR);
    this.controlPoint.addEventListener('characteristicvaluechanged', this._onControlResponse);
    await this.controlPoint.startNotifications();
    this.log('Subscribed to FTMS Control Point (0x2AD9).');

    try {
      const statusChar = await service.getCharacteristic(FTMS_STATUS_CHAR);
      await statusChar.startNotifications();
    } catch {
      // Optional
    }

    this.connected = true;
    this._lastSentErg = null;
    this._lastSentGrade = null;
    this._rawPacketLogs = 0;

    const ctrlOk = await this._sendControlCommand(new Uint8Array([OP_REQUEST_CONTROL]), 'Request Control');
    this.hasControl = ctrlOk;
    await this._sendControlCommand(new Uint8Array([OP_START_RESUME]), 'Start/Resume');

    this.onStatus({
      state: 'connected',
      name: device.name || this.profile.shortName,
      hasControl: this.hasControl,
      protocol: 'FTMS',
    });
    this.log(`Connected via FTMS (${device.name || this.profile.shortName}).`);
  }

  async _initWahooLegacyWeb(cpsService, device) {
    this.protocol = 'wahoo-cps';
    this.powerRange = { ...this.profile.defaultPowerRange };

    this.bikeDataChar = await cpsService.getCharacteristic(CPS_MEASUREMENT_CHAR);
    this.bikeDataChar.addEventListener('characteristicvaluechanged', this._onCpsData);
    await this.bikeDataChar.startNotifications();
    this.log('Subscribed to Cycling Power (0x2A63).');

    this.wahooChar = await cpsService.getCharacteristic(WAHOO_TRAINER_CHAR);
    await this.wahooChar.startNotifications().catch(() => {});
    this.connected = true;
    this.hasControl = true;
    this._lastSentErg = null;
    this._lastSentGrade = null;

    await this._writeWahooCommand(new Uint8Array([WAHOO_OP_UNLOCK, 0xee, 0xfc]), 'Wahoo Unlock');

    this.onStatus({
      state: 'connected',
      name: device.name || 'Wahoo KICKR',
      hasControl: true,
      protocol: 'Wahoo CPS',
    });
    this.log(`Connected via Wahoo Legacy Control (${device.name || 'Wahoo KICKR'}).`);
  }

  async disconnect() {
    const ble = getNativeBle();
    if (ble && this.nativeDeviceId) {
      try {
        if (this.connected && this.protocol === 'ftms') {
          await this._sendControlCommand(new Uint8Array([OP_STOP_PAUSE, 0x01]), 'Stop').catch(() => {});
        }
        await ble.disconnect({ deviceId: this.nativeDeviceId });
      } catch {
        // Ignore disconnect errors
      }
      for (const l of this.nativeListeners) {
        await l?.remove?.().catch(() => {});
      }
      this.nativeListeners = [];
      this.nativeDeviceId = null;
    }

    if (this.device) {
      try {
        if (this.connected && this.protocol === 'ftms' && this.controlPoint) {
          await this._sendControlCommand(new Uint8Array([OP_STOP_PAUSE, 0x01]), 'Stop').catch(() => {});
        }
      } catch {
        // Ignore
      }
      this.device.removeEventListener('gattserverdisconnected', this._onDisconnected);
      if (this.device.gatt?.connected) {
        this.device.gatt.disconnect();
      }
    }
    this._cleanup();
    this.onStatus({ state: 'disconnected', name: null });
    this.log('Disconnected from trainer.');
  }

  _handleDisconnected() {
    this._cleanup();
    this.onStatus({ state: 'disconnected', name: null });
    this.log('Trainer connection lost.');
  }

  _cleanup() {
    this.connected = false;
    this.hasControl = false;
    this.controlPoint = null;
    this.wahooChar = null;
    this.bikeDataChar = null;
    this.server = null;
    this._lastSentErg = null;
    this._lastSentGrade = null;
  }

  _handleBikeData(event) {
    this._handleBikeDataView(event.target.value);
  }

  _handleBikeDataView(dv) {
    const parsed = parseIndoorBikeData(dv);
    if (this._rawPacketLogs < 4 && (parsed.powerWatts > 0 || parsed.cadenceRpm > 0 || this._rawPacketLogs === 0)) {
      this._rawPacketLogs++;
      const hex = bytesToHex(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));
      this.log(`FTMS raw [${hex}] → P:${parsed.powerWatts}W C:${parsed.cadenceRpm}rpm`);
    }
    this.onTelemetry(parsed);
  }

  _handleCpsData(event) {
    this.onTelemetry(parseCyclingPowerData(event.target.value));
  }

  _handleControlResponse(event) {
    this._handleControlDataView(event.target.value);
  }

  _handleControlDataView(dv) {
    if (dv.byteLength >= 3 && dv.getUint8(0) === OP_RESPONSE_CODE) {
      const reqOp = dv.getUint8(1);
      const resCode = dv.getUint8(2);
      const resText = RESULT_NAMES[resCode] || `Code 0x${resCode.toString(16)}`;
      if (resCode !== 0x01) {
        this.log(`FTMS response for 0x${reqOp.toString(16)}: ${resText}`);
      }
      if (this._pendingResolve) {
        const fn = this._pendingResolve;
        this._pendingResolve = null;
        fn(resCode === 0x01);
      }
    }
  }

  _writeWahooCommand(bytes, label = '') {
    const ble = getNativeBle();
    if (!this.connected || (!this.wahooChar && !(ble && this.nativeDeviceId))) {
      return Promise.resolve(false);
    }
    this._writeQueue = this._writeQueue
      .catch(() => {})
      .then(async () => {
        if (!this.connected) return false;
        try {
          if (ble && this.nativeDeviceId) {
            await ble.write({
              deviceId: this.nativeDeviceId,
              service: uuid16(CPS_SERVICE),
              characteristic: WAHOO_TRAINER_CHAR,
              value: bytesToHex(bytes),
            });
          } else if (typeof this.wahooChar.writeValueWithResponse === 'function') {
            await this.wahooChar.writeValueWithResponse(bytes);
          } else {
            await this.wahooChar.writeValue(bytes);
          }
          return true;
        } catch (err) {
          this.log(`Wahoo write error (${label}): ${err.message}`);
          return false;
        }
      });
    return this._writeQueue;
  }

  _sendControlCommand(bytes, label = '') {
    const ble = getNativeBle();
    if (!this.connected || (!this.controlPoint && !(ble && this.nativeDeviceId))) {
      return Promise.resolve(false);
    }

    this._writeQueue = this._writeQueue
      .catch(() => {})
      .then(async () => {
        if (!this.connected) return false;
        return new Promise(async (resolve) => {
          let settled = false;
          const finish = (ok) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              this._pendingResolve = null;
              resolve(ok);
            }
          };

          const timer = setTimeout(() => finish(true), 900);
          this._pendingResolve = finish;

          try {
            if (ble && this.nativeDeviceId) {
              await ble.write({
                deviceId: this.nativeDeviceId,
                service: uuid16(FTMS_SERVICE),
                characteristic: uuid16(CONTROL_POINT_CHAR),
                value: bytesToHex(bytes),
              });
            } else if (typeof this.controlPoint.writeValueWithResponse === 'function') {
              await this.controlPoint.writeValueWithResponse(bytes);
            } else {
              await this.controlPoint.writeValue(bytes);
            }
          } catch (err) {
            this.log(`Write error (${label}): ${err.message}`);
            finish(false);
          }
        });
      });

    return this._writeQueue;
  }

  async setTargetPower(watts, force = false) {
    if (!this.connected) return false;
    const clamped = Math.round(
      Math.max(this.powerRange.min, Math.min(this.powerRange.max, watts))
    );
    const now = performance.now();
    if (!force && this._lastSentErg === clamped && now - this._lastCommandTime < 4000) {
      return true;
    }
    if (!force && now - this._lastCommandTime < this.profile.ergThrottleMs) {
      return false;
    }

    this._lastSentErg = clamped;
    this._lastSentGrade = null;
    this._lastCommandTime = now;

    this.log(`ERG → ${clamped} W`);

    if (this.protocol === 'wahoo-cps') {
      const buf = new ArrayBuffer(3);
      const dv = new DataView(buf);
      dv.setUint8(0, WAHOO_OP_SET_ERG);
      dv.setUint16(1, clamped, true);
      return this._writeWahooCommand(new Uint8Array(buf), `Wahoo ERG ${clamped}W`);
    }

    const buf = new ArrayBuffer(3);
    const dv = new DataView(buf);
    dv.setUint8(0, OP_SET_TARGET_POWER);
    dv.setInt16(1, clamped, true);
    return this._sendControlCommand(new Uint8Array(buf), `ERG ${clamped}W`);
  }

  async setSimGrade(gradePct, force = false) {
    if (!this.connected) return false;
    const clamped = Math.max(-10, Math.min(20, Math.round(gradePct * 10) / 10));
    const now = performance.now();
    if (!force && this._lastSentGrade === clamped && now - this._lastCommandTime < 4000) {
      return true;
    }
    if (!force && now - this._lastCommandTime < this.profile.simThrottleMs) {
      return false;
    }

    this._lastSentGrade = clamped;
    this._lastSentErg = null;
    this._lastCommandTime = now;

    this.log(`SIM → ${clamped >= 0 ? '+' : ''}${clamped.toFixed(1)}% grade`);

    if (this.protocol === 'wahoo-cps') {
      const frac = Math.max(-1, Math.min(1, clamped / 100));
      const encoded = Math.round((frac + 1) * 32768);
      const buf = new ArrayBuffer(3);
      const dv = new DataView(buf);
      dv.setUint8(0, WAHOO_OP_SET_GRADE);
      dv.setUint16(1, encoded, true);
      return this._writeWahooCommand(new Uint8Array(buf), `Wahoo Grade ${clamped}%`);
    }

    const buf = new ArrayBuffer(7);
    const dv = new DataView(buf);
    dv.setUint8(0, OP_SET_INDOOR_BIKE_SIM);
    dv.setInt16(1, 0, true);
    dv.setInt16(3, Math.round(clamped * 100), true);
    dv.setUint8(5, 40);
    dv.setUint8(6, 51);
    return this._sendControlCommand(new Uint8Array(buf), `SIM ${clamped}%`);
  }

  async reset() {
    if (!this.connected || this.protocol !== 'ftms') return false;
    return this._sendControlCommand(new Uint8Array([OP_RESET]), 'Reset');
  }
}

/**
 * Dual-mode BLE Heart Rate Monitor (0x180D) connector (Web Bluetooth + CoreBluetooth).
 */
export class BleHeartRateMonitor {
  constructor({ onHeartRate, onStatus, onLog } = {}) {
    this.onHeartRate = onHeartRate || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onLog = onLog || (() => {});
    this.device = null;
    this.nativeDeviceId = null;
    this.nativeListeners = [];
    this.connected = false;
    this._onHr = this._handleHr.bind(this);
    this._onDisc = this._handleDisc.bind(this);
  }

  log(msg) {
    const ts = new Date().toLocaleTimeString();
    this.onLog(`[${ts}] ${msg}`);
  }

  async connect() {
    const nativeBle = await ensureNativeBle();
    if (nativeBle) {
      return this._connectNative(nativeBle);
    }

    if (!isWebBluetoothSupported()) {
      throw new Error('Web Bluetooth is not supported in this browser.');
    }
    this.onStatus({ state: 'connecting', name: 'Scanning...' });
    this.log('Scanning for Heart Rate Monitor (Garmin Fenix, Polar, Wahoo, etc.)...');

    const device = await navigator.bluetooth.requestDevice({
      filters: [
        { services: [HRS_SERVICE] },
        { namePrefix: 'fēnix' },
        { namePrefix: 'fenix' },
        { namePrefix: 'Fenix' },
        { namePrefix: 'Garmin' },
        { namePrefix: 'Forerunner' },
      ],
      optionalServices: [HRS_SERVICE],
    });

    this.device = device;
    this.device.addEventListener('gattserverdisconnected', this._onDisc);
    this.log(`Connecting to HR device: ${device.name || 'Unknown BLE Device'}...`);

    const server = await device.gatt.connect();
    let service;
    try {
      service = await server.getPrimaryService(HRS_SERVICE);
    } catch {
      this.disconnect();
      throw new Error(
        `"${device.name || 'Device'}" is not broadcasting Heart Rate (0x180D). On Garmin Fenix 7, confirm Broadcast Heart Rate is active and not connected to another app.`
      );
    }

    const char = await service.getCharacteristic(HR_MEASUREMENT_CHAR);
    char.addEventListener('characteristicvaluechanged', this._onHr);
    await char.startNotifications();
    this.connected = true;
    this.onStatus({ state: 'connected', name: device.name || 'HR Monitor' });
    this.log(`Heart Rate connected: ${device.name || 'HR Monitor'}`);
  }

  async _connectNative(ble) {
    this.onStatus({ state: 'connecting', name: 'Scanning...' });
    this.log('Scanning for Heart Rate Monitor via CoreBluetooth...');

    const hrsUuid = uuid16(HRS_SERVICE);
    const hrChar = uuid16(HR_MEASUREMENT_CHAR);

    const device = await ble.requestDevice({
      services: [hrsUuid],
      optionalServices: [hrsUuid],
    });

    this.nativeDeviceId = device.deviceId;
    const discListener = await ble.addListener(`disconnected|${device.deviceId}`, () => {
      this._handleDisc();
    });
    this.nativeListeners.push(discListener);

    await ble.connect({ deviceId: device.deviceId });

    const hrListener = await ble.addListener(
      `notification|${device.deviceId}|${hrsUuid}|${hrChar}`,
      (ev) => this._parseHrDataView(hexToDataView(ev?.value))
    );
    this.nativeListeners.push(hrListener);
    await ble.startNotifications({ deviceId: device.deviceId, service: hrsUuid, characteristic: hrChar });

    this.connected = true;
    this.onStatus({ state: 'connected', name: device.name || 'HR Monitor' });
    this.log(`Heart Rate connected via CoreBluetooth: ${device.name || 'HR Monitor'}`);
  }

  async disconnect() {
    const ble = getNativeBle();
    if (ble && this.nativeDeviceId) {
      await ble.disconnect({ deviceId: this.nativeDeviceId }).catch(() => {});
      for (const l of this.nativeListeners) {
        await l?.remove?.().catch(() => {});
      }
      this.nativeListeners = [];
      this.nativeDeviceId = null;
    }
    if (this.device) {
      this.device.removeEventListener('gattserverdisconnected', this._onDisc);
      if (this.device.gatt?.connected) this.device.gatt.disconnect();
    }
    this.connected = false;
    this.onStatus({ state: 'disconnected', name: null });
  }

  _handleDisc() {
    this.connected = false;
    this.onStatus({ state: 'disconnected', name: null });
  }

  _handleHr(event) {
    this._parseHrDataView(event.target.value);
  }

  _parseHrDataView(dv) {
    if (dv.byteLength < 2) return;
    const flags = dv.getUint8(0);
    const is16Bit = (flags & 0x01) !== 0;
    const bpm = is16Bit ? dv.getUint16(1, true) : dv.getUint8(1);
    this.onHeartRate(bpm);
  }
}
