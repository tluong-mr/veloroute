const GRAVITY = 9.80665;
const AIR_DENSITY = 1.225; // kg/m^3 at sea level (Bay Area)

/**
 * Integrates virtual cycling velocity (m/s) from instantaneous power and road grade.
 * Works seamlessly in both ERG mode (power drives speed on the virtual road) and SIM mode.
 */
export function stepCyclingPhysics({
  speedMps,
  powerWatts,
  gradePct,
  totalMassKg = 84, // ~75kg rider + ~9kg bike
  cda = 0.32,       // hoods/drops average aerodynamic drag area
  crr = 0.004,      // good road tires on asphalt
  dtSec = 0.1,
}) {
  const grade = gradePct / 100;
  const slopeAngle = Math.atan(grade);

  const fGravity = totalMassKg * GRAVITY * Math.sin(slopeAngle);
  const fRolling = totalMassKg * GRAVITY * Math.cos(slopeAngle) * crr;
  const fAero = 0.5 * AIR_DENSITY * cda * speedMps * speedMps;
  const fResist = fGravity + fRolling + fAero;

  // Drivetrain efficiency ~97%
  const effectivePower = Math.max(0, powerWatts) * 0.97;

  // Avoid division by zero at standstill; apply realistic launch force
  const vForForce = Math.max(speedMps, 1.4);
  const fDrive = effectivePower > 0 ? effectivePower / vForForce : 0;

  let accel = (fDrive - fResist) / totalMassKg;

  // Slight extra brake/drag when not pedaling on flat/uphill so avatar stops cleanly
  if (effectivePower <= 1 && speedMps < 1.0 && grade >= -0.005) {
    accel -= 1.2;
  }

  let nextSpeed = speedMps + accel * dtSec;
  // Clamp to realistic road cycling bounds (0 to 25 m/s = 90 km/h)
  nextSpeed = Math.max(0, Math.min(25, nextSpeed));

  return nextSpeed;
}

export function getPowerZone(watts, ftp = 200) {
  const pct = (watts / Math.max(50, ftp)) * 100;
  if (pct < 55) return { zone: 1, name: 'Recovery', color: '#94a3b8' };
  if (pct < 76) return { zone: 2, name: 'Endurance', color: '#38bdf8' };
  if (pct < 91) return { zone: 3, name: 'Tempo', color: '#22c55e' };
  if (pct < 106) return { zone: 4, name: 'Threshold', color: '#facc15' };
  if (pct < 121) return { zone: 5, name: 'VO2 Max', color: '#f97316' };
  return { zone: 6, name: 'Anaerobic', color: '#ef4444' };
}

export function getGradeColor(gradePct) {
  if (gradePct >= 8) return '#ef4444';
  if (gradePct >= 5) return '#f97316';
  if (gradePct >= 2) return '#facc15';
  if (gradePct <= -3) return '#38bdf8';
  return '#4ade80';
}

export function formatDuration(totalSec) {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (v) => String(v).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatSpeed(mps, units = 'imperial') {
  if (units === 'metric') {
    return { value: (mps * 3.6).toFixed(1), unit: 'km/h' };
  }
  return { value: (mps * 2.236936).toFixed(1), unit: 'mph' };
}

export function formatDistance(meters, units = 'imperial') {
  if (units === 'metric') {
    return { value: (meters / 1000).toFixed(2), unit: 'km' };
  }
  return { value: (meters / 1609.344).toFixed(2), unit: 'mi' };
}

export function formatElevation(meters, units = 'imperial') {
  if (units === 'metric') {
    return { value: Math.round(meters).toString(), unit: 'm' };
  }
  return { value: Math.round(meters * 3.28084).toString(), unit: 'ft' };
}

export function formatGap(deltaM, units = 'imperial') {
  if (!Number.isFinite(deltaM) || Math.abs(deltaM) < 8) {
    return 'EVEN';
  }
  const sign = deltaM > 0 ? '+' : '-';
  const absM = Math.abs(deltaM);
  if (units === 'metric') {
    return absM >= 1000 ? `${sign}${(absM / 1000).toFixed(2)} km` : `${sign}${Math.round(absM)} m`;
  }
  const ft = absM * 3.28084;
  return ft >= 1000 ? `${sign}${(absM / 1609.344).toFixed(2)} mi` : `${sign}${Math.round(ft)} ft`;
}
