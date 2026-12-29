/**
 * Keep Together speed-factor calculation, smooth ramp, final speed cap (40 m/s),
 * and main-group distance selection for rejoins.
 */

export const MAX_BOOSTED_SPEED_MPS = 40; // 144 km/h — always below parseState's 45 m/s limit
const ACTIVE_SPEED_MPS = 1;
const STRAGGLER_GAP_M = 100;
const NORMAL_MIN_FACTOR = 0.4;
const NORMAL_MAX_FACTOR = 1.6;
const STRAGGLER_MAX_FACTOR = 4.0;
const FACTOR_RAMP_PER_SEC = 0.1;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Identifies the main group among active (fresh & moving >= 1 m/s) riders.
 * Riders more than 100 m behind the front-most active rider are treated as stragglers
 * so they do not pull the main group backward.
 */
function findMainGroup(activeRiders) {
  if (activeRiders.length === 0) return [];
  let maxDist = -Infinity;
  for (const r of activeRiders) {
    if (r.distM > maxDist) maxDist = r.distM;
  }
  return activeRiders.filter((r) => maxDist - r.distM <= STRAGGLER_GAP_M);
}

/**
 * Target Keep Together speed multiplier before ramp smoothing.
 */
export function keepTogetherFactor(selfDistM, selfSpeedMps, riders) {
  if (!Number.isFinite(selfSpeedMps) || selfSpeedMps < ACTIVE_SPEED_MPS) return 1;

  const activeFriends = (riders || []).filter(
    (r) => r && !r.stale && Number.isFinite(r.speedMps) && r.speedMps >= ACTIVE_SPEED_MPS
  );
  if (activeFriends.length === 0) return 1;

  const allActive = [
    { distM: selfDistM, speedMps: selfSpeedMps },
    ...activeFriends,
  ];
  const mainGroup = findMainGroup(allActive);
  if (mainGroup.length === 0) return 1;

  let distSum = 0;
  let speedSum = 0;
  for (const r of mainGroup) {
    distSum += r.distM;
    speedSum += r.speedMps;
  }
  const centre = distSum / mainGroup.length;
  const groupSpeed = speedSum / mainGroup.length;

  const delta = selfDistM - centre;

  // Straggler (> 100 m behind main group): at least 1.6x, rising up to 4x so they gain on the group
  if (delta < -STRAGGLER_GAP_M) {
    const needed = (groupSpeed + 2.0) / Math.max(0.5, selfSpeedMps);
    return clamp(Math.max(NORMAL_MAX_FACTOR, needed), NORMAL_MAX_FACTOR, STRAGGLER_MAX_FACTOR);
  }

  // If self is the sole rider in the main group (all friends are distant stragglers), don't slow self
  if (mainGroup.length === 1) {
    return 1;
  }

  return 1 - clamp(delta * 0.01, -0.6, 0.6);
}

/**
 * Eases the current factor toward targetFactor at most 0.1x per second.
 */
export function rampKeepTogetherFactor(currentFactor, targetFactor, dtSec) {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return currentFactor;
  const maxChange = FACTOR_RAMP_PER_SEC * dtSec;
  const diff = targetFactor - currentFactor;
  if (Math.abs(diff) <= maxChange) return targetFactor;
  return currentFactor + Math.sign(diff) * maxChange;
}

/**
 * Applies the Keep Together factor and clamps final speed to 40 m/s everywhere
 * (distance, HUD display, and broadcast).
 */
export function applyKeepTogetherSpeed(rawSpeedMps, factor) {
  if (!Number.isFinite(rawSpeedMps) || rawSpeedMps <= 0) return 0;
  const f = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return Math.min(MAX_BOOSTED_SPEED_MPS, rawSpeedMps * f);
}

/**
 * Picks the smallest distance in the main group (excluding distant stragglers)
 * for late joiners or rejoining riders.
 */
export function mainGroupDistance(riders) {
  const active = (riders || []).filter(
    (r) => r && !r.stale && Number.isFinite(r.speedMps) && r.speedMps >= ACTIVE_SPEED_MPS
  );
  const mainGroup = findMainGroup(active);
  if (mainGroup.length === 0) return null;
  let minDist = Infinity;
  for (const r of mainGroup) {
    if (r.distM < minDist) minDist = r.distM;
  }
  return minDist;
}

export function joinDistance({ keep, savedS, groupS }) {
  if (keep && Number.isFinite(groupS)) return groupS;
  if (Number.isFinite(savedS)) return savedS;
  return 0;
}
