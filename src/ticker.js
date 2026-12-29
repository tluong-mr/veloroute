/**
 * Background-safe ticker and physics substepper.
 * Uses a Blob Web Worker so timers keep firing in hidden browser tabs,
 * falling back to page setInterval if Workers are unavailable.
 */

export function substeps(dtSec, maxStep = 0.1, maxTotal = 5) {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return [];
  const total = Math.min(dtSec, maxTotal);
  const count = Math.ceil(total / maxStep);
  const step = total / count;
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(step);
  }
  return out;
}

export function startTicker(callback, intervalMs = 66) {
  let stopped = false;

  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const code = `const id = setInterval(() => postMessage(0), ${Math.max(10, Math.round(intervalMs))}); self.onmessage = () => clearInterval(id);`;
      const blob = new Blob([code], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = () => {
        if (!stopped) callback();
      };
      return () => {
        stopped = true;
        try {
          worker.postMessage('stop');
          worker.terminate();
        } catch {
          // Ignore worker shutdown errors
        }
      };
    } catch {
      // Fall back to setInterval below
    }
  }

  const id = setInterval(() => {
    if (!stopped) callback();
  }, intervalMs);
  return () => {
    stopped = true;
    clearInterval(id);
  };
}
