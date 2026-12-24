// Small shared helpers. No DOM state, no randomness that is not seeded.
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a || 1)); return k * k * (3 - 2 * k); };
export const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
/** Seeded generator (mulberry32) returning floats in [0,1). */
export const rng = (seed) => { let a = (typeof seed === 'string' ? hash(seed) : seed) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const clock = (t) => { t = Math.max(0, Math.min(1440, Math.floor(t))); return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
export const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
};
const TITLES = /^(dr|doctor|mr|mrs|ms|miss|father|fr|sister|brother|captain|capt|sgt|sergeant|constable|professor|prof|old|widow|nurse|pastor|reverend|rev|herr|frau|lady|sir|madame|baron|baroness|count|countess|judge|mayor|uncle|aunt|little|the)\.?$/i;
/** Short map names: first name, or title + surname; doubled first names get an initial. */
export function shortNames(npcs) {
  const base = npcs.map((n) => { const w = n.name.split(/\s+/); return TITLES.test(w[0]) && w.length > 1 ? `${w[0]} ${w.at(-1)}` : w[0]; });
  return new Map(npcs.map((n, i) => [n.id, base.filter((b) => b === base[i]).length > 1 && n.name.includes(' ') ? `${base[i]} ${n.name.split(/\s+/).at(-1)[0]}.` : base[i]]));
}
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const bareName = (s) => s.replace(/^the /i, '');
