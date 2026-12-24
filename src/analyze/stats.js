// Seeded bootstrap. Towns are the sampling unit; see docs/METRICS.md for the assumptions.

export const RESAMPLES = 2000;
export const SEED = 0x100f;
export const MIN_TOWNS = 5; // below this, no interval: a handful of towns cannot show how towns differ

/** Mulberry32: returns a function giving floats in [0,1). */
export function rng(seed) {
  let x = seed >>> 0;
  return () => {
    let z = (x = (x + 0x6d2b79f5) >>> 0);
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

export const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

/**
 * `values` holds one number per town. Returns {mean, lo, hi}: a 95% percentile interval over
 * resampled towns, or lo/hi null with fewer than MIN_TOWNS towns or when the resamples never vary.
 * Souls within a town are never resampled: they share a schedule and a notebook, so they are not independent.
 */
export function bootstrap(values, { seed = SEED, resamples = RESAMPLES } = {}) {
  const n = values.length;
  if (n < MIN_TOWNS) return { mean: mean(values), lo: null, hi: null };
  const next = rng(seed), draws = new Float64Array(resamples);
  for (let b = 0; b < resamples; b++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += values[Math.floor(next() * n)];
    draws[b] = sum / n;
  }
  draws.sort();
  const lo = draws[Math.floor(0.025 * (resamples - 1))], hi = draws[Math.ceil(0.975 * (resamples - 1))];
  const flat = hi - lo < 1e-9;
  return { mean: mean(values), lo: flat ? null : lo, hi: flat ? null : hi };
}
