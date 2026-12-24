// Seeded bootstrap. Towns are the sampling unit; see docs/METRICS.md for the assumptions.

export const RESAMPLES = 2000;
export const SEED = 0x100f;
export const SMALL_SAMPLE = 5; // below this many towns, souls are resampled within each town too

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
 * `towns` is one array per town, one value per soul (the town's score is their mean).
 * Returns {mean, lo, hi} with a 95% percentile interval, or lo/hi null when the resamples
 * never vary (identical outcomes everywhere say nothing about the spread).
 */
export function bootstrap(towns, { seed = SEED, resamples = RESAMPLES } = {}) {
  const n = towns.length;
  if (!n) return { mean: null, lo: null, hi: null };
  const means = towns.map(mean), next = rng(seed), draws = new Float64Array(resamples);
  for (let b = 0; b < resamples; b++) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.floor(next() * n);
      if (n >= SMALL_SAMPLE) { sum += means[k]; continue; }
      const souls = towns[k];
      let s = 0;
      for (let j = 0; j < souls.length; j++) s += souls[Math.floor(next() * souls.length)];
      sum += s / souls.length;
    }
    draws[b] = sum / n;
  }
  draws.sort();
  const lo = draws[Math.floor(0.025 * (resamples - 1))], hi = draws[Math.ceil(0.975 * (resamples - 1))];
  const flat = hi - lo < 1e-9;
  return { mean: mean(means), lo: flat ? null : lo, hi: flat ? null : hi };
}
