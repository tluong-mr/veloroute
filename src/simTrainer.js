/**
 * Built-in Virtual Trainer Simulator (Demo Mode) so the user can test
 * the entire Rouvy-style route, ERG replay, manual ERG, and SIM grade
 * before pairing their Saris H3.
 */
export class SimTrainer {
  constructor() {
    this.enabled = false;
    this.targetPower = 150;
    this.currentPower = 0;
    this.currentCadence = 0;
    this.currentHr = 92;
    this.simEffortWatts = 165;
    this._phase = 0;
  }

  step({ mode, targetErgWatts, gradePct, dtSec, isRunning }) {
    if (!this.enabled || !isRunning) {
      this.currentPower = Math.max(0, this.currentPower - 120 * dtSec);
      this.currentCadence = Math.max(0, this.currentCadence - 50 * dtSec);
      this.currentHr = Math.max(72, this.currentHr - 4 * dtSec);
      return this.getTelemetry();
    }

    this._phase += dtSec;

    // In ERG modes, simulated rider tracks the target wattage smoothly with slight natural ripple
    let desiredPower;
    if (mode === 'sim') {
      // In SIM mode, rider naturally pushes a bit harder on climbs and eases off on descents
      const climbBoost = Math.max(-45, Math.min(85, gradePct * 11));
      desiredPower = Math.max(60, this.simEffortWatts + climbBoost);
    } else {
      desiredPower = Math.max(40, targetErgWatts);
    }

    const ripple = Math.sin(this._phase * 2.3) * 3.5 + Math.cos(this._phase * 5.1) * 1.8;
    const targetWithRipple = Math.max(0, desiredPower + ripple);
    this.currentPower += (targetWithRipple - this.currentPower) * Math.min(1, dtSec * 3.2);

    const desiredCadence = mode === 'sim'
      ? Math.max(62, Math.min(98, 86 - gradePct * 1.8))
      : Math.max(74, Math.min(96, 80 + (desiredPower - 120) * 0.05));
    this.currentCadence += (desiredCadence + Math.sin(this._phase * 1.4) * 1.5 - this.currentCadence) * Math.min(1, dtSec * 2.5);

    const desiredHr = Math.min(178, Math.max(88, 92 + this.currentPower * 0.28));
    this.currentHr += (desiredHr - this.currentHr) * Math.min(1, dtSec * 0.25);

    return this.getTelemetry();
  }

  getTelemetry() {
    return {
      powerWatts: Math.round(this.currentPower),
      cadenceRpm: Math.round(this.currentCadence),
      heartRateBpm: Math.round(this.currentHr),
    };
  }
}
