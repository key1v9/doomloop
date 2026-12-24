// The same block, printed again in different ink for every hour of the day.
import { clamp, lerp } from './util.js';
const N = ['sky1', 'sky2', 'sun', 'hill1', 'hill2', 'land', 'land2', 'field', 'grass', 'lake', 'glint', 'road', 'wall', 'wall2', 'roof', 'roof2', 'tree', 'tree2', 'key', 'shadow', 'coat'];
const K = {
  300: '6f8fa3 e9b6a4 ffe3c2 6b8794 55707e 9fb0a2 8fa396 aebaa6 7d9489 7d9fae f3cbb8 d6d5c6 dde0d8 9fb0b3 566b7b 7e7f77 5e7a72 48645f 1b2d3a 3f5a66 e9e7db',
  390: '86a7b5 f3c4a6 ffeec9 7a9a9c 49696f a9b896 8fa283 c4c294 6d8a74 5a8799 f8d7bc e4e0cb ecebdf a9b9b7 4b6275 9a865f 4b6f62 2a4c46 13252f 456570 efeadb',
  540: '9cc6cf efe6c4 fff6d6 6d9a8f 3f6f68 b3bf86 97ab72 d2c47c 64875a 34818f d8eddc efe6c6 f8f2dc a5b6ad 3f6076 c08c34 3f7258 1d4a40 0f242e 41695f f4efde',
  780: '7dbac9 e8ecd0 fffbe4 679b84 34695f bcc47a 9fb068 dcc76c 648a4e 237688 d2efe0 f4eacb fcf6e4 a6b8ac 365d78 c79232 3b7054 184638 0d2129 3f6a58 f6f1e0',
  990: 'a9ab80 f5cf78 fff0b5 7f8a5c 45583f c3ac57 a8944a dfbb58 73753c 2f6874 f7da86 f0d9a0 fbe8b8 a99d78 41566a b97c2e 51663a 283f28 121f24 5f6337 f4e8c6',
  1110: '5d6b75 f0a45c ffd890 5b6652 46543f a6924f 8c8146 b99c50 706f3f 35606e f5ac64 d3b77f e3c491 94876e 3f4f5e a4692f 4b5a37 374628 142026 4a4c33 ecd8b0',
  1170: '2c4a5c d87a4c ffc07a 3b4c4c 2d3d3e 657052 556248 737a53 48573f 28495a e58d58 8f8d70 a39c80 616a64 2c3f4d 70522f 33473a 25362d 0f1b22 2f3d35 d9cba9',
  1230: '16303f 47646b f2dfa9 24393f 1b2d33 38514c 2f4643 415852 2a4240 1a3645 8faeab 566c67 5f7672 3f5554 213643 3d4139 213a35 1a2f2b 0a141a 1f3331 c9c8b2',
  1320: '0d2230 1f4250 f4ecc8 173039 10252d 254247 1f393f 2b494c 1b3438 0f2938 7ba0a5 40595a 476164 2c4549 182c38 2c3532 17302f 112624 060e13 142a2d c0c5b5',
  1440: '081a26 143340 f4ecc8 102731 0b1d26 1b363d 162f36 203c42 132a31 0a202d 6b939c 334c50 385257 233a40 122430 232c2c 102725 0b1d1c 04090d 0e2227 b9c2b4',
};
const STOPS = Object.entries(K).map(([t, s]) => [Number(t), s.split(' ').map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)))]).sort((a, b) => a[0] - b[0]);
export const css = (c, a = 1) => (a >= 1 ? `rgb(${c.map(Math.round).join(',')})` : `rgba(${c.map(Math.round).join(',')},${a})`);
export const mix = (a, b, k) => a.map((x, i) => lerp(x, b[i], k));
/** Palette for a minute of the day: {name: [r,g,b]} plus `.night` 0..1. */
export function inks(t) {
  t = clamp(t, 300, 1440);
  let i = 0; while (i < STOPS.length - 2 && STOPS[i + 1][0] <= t) i++;
  const [t0, a] = STOPS[i], [t1, b] = STOPS[i + 1], k = clamp((t - t0) / (t1 - t0)), out = {};
  N.forEach((n, j) => { out[n] = mix(a[j], b[j], k); });
  out.night = clamp((t - 1080) / 170) || clamp((400 - t) / 120) * 0.5;
  return out;
}
export const RED = [214, 40, 57], LAMP = [255, 201, 77], PAPER = [207, 217, 216], INK = [18, 35, 44];
