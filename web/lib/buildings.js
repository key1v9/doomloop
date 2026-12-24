// Little buildings, cut one kind at a time. Origin = middle of the doorstep, y goes up as negative.
import { rng } from './util.js';

/** Collects shapes in ink order; every edge gets a slight hand-cut wobble. */
export class Cutter {
  constructor(x, y, s, seed) { Object.assign(this, { x, y, s, r: rng(seed), ops: [], windows: [], smokes: [], glows: [], movers: [], sil: new Path2D() }); }
  pt(x, y, w = 0.55) { return [this.x + (x + (this.r() - 0.5) * w * 2) * this.s, this.y + (y + (this.r() - 0.5) * w * 2) * this.s]; }
  poly(ink, pts, { solid = true, w = 0.55 } = {}) {
    let q = pts.map(([x, y]) => this.pt(x, y, w));
    let a = 0; q.forEach((p, i) => { const n = q[(i + 1) % q.length]; a += p[0] * n[1] - n[0] * p[1]; });
    if (a < 0) q = q.reverse();
    const path = new Path2D(); q.forEach((p, i) => (i ? path.lineTo(...p) : path.moveTo(...p))); path.closePath();
    this.ops.push({ ink, path }); if (solid) this.sil.addPath(path);
    return this;
  }
  rect(ink, x, y, w, h, o) { return this.poly(ink, [[x, y], [x + w, y], [x + w, y - h], [x, y - h]], o); }
  disc(ink, x, y, r, o = {}) { const n = o.n ?? 14; return this.poly(ink, Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 6.283) * r, y + Math.sin((i / n) * 6.283) * r * (o.sq ?? 1)]), { w: r > 6 ? 0.4 : 0.2, solid: o.solid ?? true }); }
  /** A gouge: the lens-shaped bite a cutter leaves. */
  cut(ink, x0, y0, x1, y1, w = 1) { const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = (-dy / L) * w * 0.5, ny = (dx / L) * w * 0.5; return this.poly(ink, [[x0, y0], [x0 + dx * 0.3 + nx, y0 + dy * 0.3 + ny], [x0 + dx * 0.75 + nx, y0 + dy * 0.75 + ny], [x1, y1], [x0 + dx * 0.7 - nx, y0 + dy * 0.7 - ny], [x0 + dx * 0.25 - nx, y0 + dy * 0.25 - ny]], { solid: false, w: 0.15 }); }
  window(x, y, w = 5, h = 7, skew = 0) {
    const pts = [[x, y], [x + w, y + w * skew], [x + w, y - h + w * skew], [x, y - h]].map((p) => this.pt(...p, 0.3));
    const path = new Path2D(); pts.forEach((p, i) => (i ? path.lineTo(...p) : path.moveTo(...p))); path.closePath();
    const bars = new Path2D(), m = this.s; const cx = (pts[0][0] + pts[1][0]) / 2, cy = (pts[0][1] + pts[2][1]) / 2;
    bars.rect(cx - 0.4 * m, pts[2][1], 0.8 * m, pts[0][1] - pts[2][1]); bars.rect(pts[0][0], cy - 0.4 * m, pts[1][0] - pts[0][0], 0.8 * m);
    this.windows.push({ path, bars, thr: this.r(), x: cx, y: cy }); return this;
  }
  row(x, y, n, gap, w, h, skew = 0) { for (let i = 0; i < n; i++) this.window(x + i * gap, y + i * gap * skew, w, h, skew); return this; }
  smoke(x, y, k = 1) { this.smokes.push({ x: this.x + x * this.s, y: this.y + y * this.s, k }); return this; }
  glow(x, y, r, day = 0) { this.glows.push({ x: this.x + x * this.s, y: this.y + y * this.s, r: r * this.s, day }); return this; }
}

/** Gable house seen three-quarter: front gable w wide, body running d to the right, h to the eaves, rh of roof. */
function house(g, { x = -30, w = 26, d = 34, h = 24, rh = 16, roof = 'roof', wall = 'wall', side = 'wall2', win = 2, floors = 1, door = true, chimney = true, tiles = true }) {
  const k = -0.12, yd = d * k, X = x + w;
  g.poly(side, [[X, 0], [X + d, yd], [X + d, yd - h], [X, -h]]);
  g.poly(wall, [[x, 0], [X, 0], [X, -h], [x + w / 2, -h - rh], [x, -h]]);
  if (chimney) { const cx = X + d * 0.55; g.rect('key', cx, yd * 0.5 - h - rh * 0.55, 6, rh * 0.75 + 5); g.smoke(cx + 3, yd * 0.5 - h - rh * 1.35 - 6); }
  g.poly(roof, [[x + w / 2 - 1, -h - rh - 2], [x + w / 2 + d + 1, yd - h - rh - 1], [X + d + 4, yd - h + 3], [X + 3, -h + 4]]);
  g.poly('key', [[x - 4, -h + 3], [x + w / 2, -h - rh - 3], [X + 4, -h + 4], [X + 1, -h + 4.5], [x + w / 2, -h - rh + 1.5], [x - 1, -h + 4.5]], { w: 0.3 });
  if (tiles) for (let i = 1; i < 4; i++) for (let j = 0; j < 4; j++) { const u = i / 4, a = x + w / 2 + (w / 2) * u + (j + 0.1 + (i % 2) * 0.35) * (d / 4.4), b = -h - rh + rh * u + ((a - x - w / 2) * k); if (a + d / 7 < X + d + (u - 0.5) * 6) g.cut('key', a, b, a + d / 7, b + (d / 7) * k, 1.1); }
  if (door) { g.rect('key', x + w / 2 - 4, 0, 8, 13); g.cut('wall2', x + w / 2 + 2, -6, x + w / 2 + 2, -7.6, 1.2); }
  for (let f = 0; f < floors; f++) {
    const fy = -(h / floors) * f - h / floors / 2 + 4 - (floors > 1 ? 1 : 0);
    if (win) g.row(X + 5, fy + 5 * k, win, (d - 5) / win, Math.min(6, d / win - 4), 7, k);
    if (f || !door) { g.window(x + 4, fy, 5, 7); g.window(X - 9, fy, 5, 7); }
  }
  g.window(x + w / 2 - 2.5, -h - rh * 0.22 + 2, 5, 6);
  return g;
}
const pine = (g, x, y, h = 24, ink = 'tree') => { for (let i = 0; i < 3; i++) { const b = y - h * (0.12 + i * 0.27), w = h * (0.33 - i * 0.075); g.poly(i % 2 ? 'tree2' : ink, [[x - w, b], [x - w * 0.5, b - 2], [x, b - h * 0.42], [x + w * 0.5, b - 2], [x + w, b]]); } };
const bush = (g, x, y, r = 8, ink = 'tree') => { g.disc(ink, x, y - r, r); g.cut('tree2', x - r * 0.5, y - r * 0.7, x + r * 0.6, y - r * 0.5, 2); g.rect('key', x - 0.8, y + 1, 1.8, r * 0.5, { solid: false }); };
const boat = (g, x, y, L = 22, ink = 'key') => { g.poly(ink, [[x, y - 4], [x + L, y - 4], [x + L - 5, y + 1], [x + 4, y + 1]]); g.cut('wall', x + 3, y - 2.6, x + L - 4, y - 2.6, 1.2); };
const waves = (g, x, y, w) => { for (let i = 0; i < 3; i++) g.cut('glint', x + i * 6, y + i * 3.4, x + i * 6 + w * 0.5, y + i * 3.4, 1.4); };

const D = {
  inn(g) {
    house(g, { x: -42, w: 32, d: 48, h: 34, rh: 19, win: 4, floors: 2, roof: 'roof2' });
    g.rect('key', -50, -26, 9, 1.8); g.poly('key', [[-50, -24], [-43, -24], [-41.6, -14], [-51.6, -14]]); g.disc('wall', -46.6, -13, 1.5, { solid: false });
    g.rect('key', 6, -3, 14, 4); g.glow(-26, -4, 30);
  },
  square(g) {
    for (let i = 0; i < 26; i++) { const a = g.r() * 6.28, d = 20 + g.r() * 32; g.cut('wall2', Math.cos(a) * d, -6 + Math.sin(a) * d * 0.38, Math.cos(a) * d + 5, -6 + Math.sin(a) * d * 0.38, 2); }
    for (const [x, c] of [[-50, 'roof'], [24, 'roof2']]) {
      g.rect('wall2', x + 2, -2, 24, 9); g.rect('key', x + 1, -2, 1.6, 24); g.rect('key', x + 25, -2, 1.6, 24);
      for (let i = 0; i < 4; i++) g.poly(i % 2 ? 'wall' : c, [[x - 2 + i * 8, -17], [x + 6 + i * 8, -17], [x + 4 + i * 6.4 + 1, -29], [x + 2 + i * 6.4, -29]]);
      for (let i = 0; i < 4; i++) g.disc(i % 2 ? 'roof2' : 'wall', x + 6 + i * 6, -12, 2.2, { solid: false, n: 8 });
    }
    g.disc('wall2', 0, -8, 18, { sq: 0.36, n: 20 }); g.disc('lake', 0, -9.5, 14, { sq: 0.32, n: 18, solid: false });
    g.rect('wall', -2.6, -9, 5.2, 20); g.disc('wall', 0, -27, 7.5, { sq: 0.34 }); g.rect('wall', -1.4, -28, 2.8, 8); g.disc('wall', 0, -37, 2.8);
    g.cut('glint', -4, -29, -8, -14, 1.4); g.cut('glint', 4, -29, 8, -14, 1.4); g.glow(0, -20, 26);
  },
  bridge(g) {
    const arc = (x) => -4 - 13 * (1 - (x / 58) ** 2);
    const top = [], low = []; for (let x = -58; x <= 58; x += 8.3) { top.push([x, arc(x) - 5]); } for (let x = 58; x >= -58; x -= 8.3) low.push([x, arc(x) + 6]);
    g.poly('wall2', [...top, [58, 6], [40, 6], [30, -3], [14, -7], [0, -8], [-14, -7], [-30, -3], [-40, 6], [-58, 6]]);
    g.poly('wall', [...top, ...low]);
    for (let x = -50; x < 54; x += 9) g.cut('wall2', x, arc(x) - 3, x + 1, arc(x) + 4, 1.3);
    for (let x = -54; x <= 55; x += 13.5) g.rect('key', x - 0.9, arc(x) - 4, 1.8, 11);
    const rail = []; for (let x = -56; x <= 56; x += 8) rail.push([x, arc(x) - 14.5]); g.poly('key', [...rail, ...rail.slice().reverse().map(([x, y]) => [x, y + 1.8])], { w: 0.2 });
    house(g, { x: 44, w: 13, d: 11, h: 17, rh: 10, win: 1, chimney: false, tiles: false });
    g.glow(44, -20, 20);
  },
  smithy(g) {
    house(g, { x: -36, w: 34, d: 36, h: 20, rh: 15, win: 1, door: false, roof: 'roof' });
    g.poly('key', [[-31, 0], [-7, 0], [-7, -11], [-12, -17], [-26, -17], [-31, -11]]); g.poly('lamp', [[-25, 0], [-13, 0], [-15, -8], [-19, -12], [-23, -8]], { solid: false });
    g.rect('key', 6, -30, 9, 22); g.smoke(10, -54, 2.2); g.poly('key', [[36, 0], [50, 0], [47, -5], [52, -8], [34, -8], [39, -5]]); g.glow(-19, -4, 34, 0.5);
  },
  bakery(g) {
    house(g, { x: -38, w: 30, d: 40, h: 24, rh: 15, win: 3, roof: 'roof2' });
    g.rect('wall', 14, -26, 11, 34); g.rect('key', 13, -58, 13, 3); g.smoke(19, -64, 2);
    for (let i = 0; i < 5; i++) g.poly(i % 2 ? 'wall' : 'roof', [[-8 + i * 8, -13], [0 + i * 8, -14], [1 + i * 8, -20], [-7 + i * 8, -19]]);
    g.disc('roof2', -23, -32, 4.4, { solid: false }); g.disc('wall', -23, -32, 1.6, { solid: false }); g.glow(-23, -4, 26);
  },
  mill(g) {
    house(g, { x: -30, w: 26, d: 46, h: 36, rh: 14, win: 4, floors: 2 });
    g.rect('wall2', 34, -42, 9, 36); g.rect('key', 33, -76, 11, 3); g.smoke(38, -82, 2.4);
    g.movers.push({ kind: 'wheel', x: g.x - 41 * g.s, y: g.y - 12 * g.s, r: 17 * g.s }); waves(g, -58, 2, 18);
  },
  windmill(g) { g.poly('wall', [[-16, 0], [16, 0], [10, -48], [-10, -48]]); g.poly('roof', [[-12, -47], [12, -47], [0, -60]]); g.rect('key', -4, 0, 8, 13); g.window(-3, -22, 6, 7); g.movers.push({ kind: 'sails', x: g.x, y: g.y - 48 * g.s, r: 34 * g.s }); },
  chapel(g) {
    house(g, { x: -20, w: 24, d: 44, h: 22, rh: 17, win: 3, chimney: false });
    g.rect('wall', -40, 0, 19, 46); g.poly('wall2', [[-21, 0], [-15, -1], [-15, -46], [-21, -46]]); g.poly('roof', [[-43, -45], [-12, -45], [-28, -80]]); g.rect('key', -28.8, -79, 1.8, 11); g.rect('key', -31.6, -85, 7.4, 1.8);
    g.poly('key', [[-36, -30], [-26, -30], [-26, -38], [-31, -42], [-36, -38]]); g.disc('roof2', -31, -33, 2.8, { solid: false }); g.rect('key', -35, 0, 9, 14); g.glow(-30, -4, 24);
  },
  station(g) {
    g.poly('wall2', [[-56, 6], [56, 6], [56, 2], [-56, 2]]); for (let x = -54; x < 56; x += 9) g.rect('key', x, 11, 5, 2, { solid: false });
    g.rect('key', -58, 9, 116, 1.4, { solid: false }); g.rect('key', -58, 13, 116, 1.4, { solid: false });
    g.rect('wall', -34, 2, 68, 26); g.poly('roof', [[-39, -23], [39, -23], [30, -36], [-30, -36]]); g.rect('wall', -10, -24, 20, 20); g.poly('roof', [[-13, -43], [13, -43], [0, -53]]);
    g.row(-29, -5, 3, 8, 5, 10); g.row(12, -5, 3, 8, 5, 10); g.poly('key', [[-54, -15], [54, -15], [50, -19], [-50, -19]]); for (const x of [-49, 48]) g.rect('key', x, 2, 1.8, 18);
    g.rect('key', -4, 2, 8, 15); g.movers.push({ kind: 'clock', x: g.x, y: g.y - 33 * g.s, r: 6.4 * g.s }); g.glow(-20, 0, 28); g.glow(22, 0, 28);
  },
  tower(g) {
    house(g, { x: 6, w: 18, d: 24, h: 18, rh: 12, win: 2, door: false });
    g.rect('wall', -20, 0, 24, 58); g.poly('wall2', [[4, 0], [10, -1], [10, -59], [4, -58]]); g.poly('key', [[-23, -57], [13, -57], [11, -61], [-21, -61]]);
    g.poly('roof2', [[-20, -60], [10, -60], [6, -72], [-14, -72]]); g.poly('roof', [[-9, -71], [2, -71], [-4, -92]]); g.rect('key', -4, -90, 1.4, 8);
    g.rect('key', -12, 0, 8, 14); g.window(-11, -20, 6, 8); g.movers.push({ kind: 'clock', x: g.x - 8 * g.s, y: g.y - 44 * g.s, r: 8.6 * g.s }); g.glow(-8, -44, 22); g.glow(-8, -3, 18);
  },
  school(g) {
    house(g, { x: -44, w: 26, d: 56, h: 24, rh: 14, win: 5 }); g.rect('wall', 0, -38, 9, 9); g.poly('roof2', [[-2, -46], [11, -46], [4.5, -57]]); g.disc('key', 4.5, -42, 2.2, { solid: false });
    for (let x = -52; x < 52; x += 6.5) g.rect('key', x, 7, 1.4, 6, { solid: false }); g.rect('key', -52, 3.5, 104, 1.2, { solid: false });
  },
  post(g) {
    house(g, { x: -34, w: 28, d: 36, h: 28, rh: 14, win: 3 }); g.poly('roof2', [[-38, -15], [-3, -15], [-3, -21], [-38, -21]]); g.poly('wall', [[-26, -16], [-15, -16], [-15, -20.5], [-26, -20.5]]); g.cut('key', -26, -20, -20.5, -17.4, 1); g.cut('key', -15, -20, -20.5, -17.4, 1);
    g.rect('key', 40, 0, 2.2, 52); for (const y of [-46, -40]) g.rect('key', 33, y, 16, 1.6); for (const x of [34, 38.5, 43, 47]) g.disc('wall', x, -48.5, 1.2, { solid: false, n: 6 });
  },
  laundry(g) {
    house(g, { x: -52, w: 24, d: 32, h: 20, rh: 13, win: 2 }); g.smoke(-10, -44, 1.8);
    g.rect('key', 14, 2, 1.8, 28); g.rect('key', 54, 2, 1.8, 28); g.cut('key', 14, -25, 56, -25, 1.2);
    [['wall', 17, 10, 17], ['wall2', 29, 8, 13], ['wall', 39, 14, 18]].forEach(([c, x, w, h]) => g.poly(c, [[x, -25], [x + w, -25], [x + w + 2, -25 + h], [x + 2, -25 + h - 2]]));
  },
  market(g) {
    g.poly('wall2', [[-48, 0], [48, 0], [48, -20], [-48, -20]]); for (let i = 0; i < 5; i++) { const x = -45 + i * 18.6; g.poly('key', [[x, 0], [x + 14, 0], [x + 14, -10], [x + 7, -16], [x, -10]]); g.window(x + 3.5, -2, 7, 8); }
    g.poly('roof', [[-53, -19], [53, -19], [42, -36], [-42, -36]]); for (let i = 0; i < 9; i++) g.cut('key', -44 + i * 10, -21, -38 + i * 9.4, -33, 1); g.rect('wall', -12, -34, 24, 9); g.row(-9, -35, 3, 7, 4, 5); g.poly('roof2', [[-15, -42], [15, -42], [0, -54]]); g.glow(0, 0, 40);
  },
  exchange(g) {
    g.rect('wall', -28, 0, 44, 66); g.poly('wall2', [[16, 0], [34, -3], [34, -66], [16, -66]]); g.poly('roof', [[-32, -64], [-6, -86], [20, -64]]); g.poly('roof2', [[-6, -87], [12, -88], [39, -65], [20, -63]]);
    for (let f = 0; f < 4; f++) { g.row(-24, -8 - f * 14, 1, 9, 6, 8); g.row(4, -8 - f * 14, 1, 9, 6, 8); g.window(20, -11 - f * 14, 5, 7, -0.16); }
    g.rect('key', -14, 0, 14, 62); g.cut('wall2', -7, -60, -7, -28, 1.2); g.movers.push({ kind: 'lift', x: g.x - 7 * g.s, y: g.y, r: 5 * g.s, h: 50 * g.s }); g.rect('key', -16, -66, 18, 2.4);
  },
  pharmacy(g) {
    house(g, { x: -30, w: 26, d: 32, h: 30, rh: 15, win: 2, floors: 2, roof: 'roof' }); g.rect('key', -44, -28, 14, 1.6); g.disc('key', -40, -19, 7.4); g.rect('wall', -41.4, -14.5, 2.8, 9, { solid: false }); g.rect('wall', -44.5, -17.6, 9, 2.8, { solid: false });
  },
  range(g) {
    house(g, { x: -48, w: 28, d: 40, h: 18, rh: 15, win: 3, roof: 'roof2' }); g.cut('key', -34, -28, -28, -36, 1.4); g.cut('key', -34, -28, -40, -36, 1.4);
    for (const x of [32, 50]) { g.rect('key', x - 1, 2, 2, 18); g.disc('wall', x, -20, 8); g.disc('key', x, -20, 5.4, { solid: false }); g.disc('wall', x, -20, 2.7, { solid: false }); }
  },
  icehouse(g) {
    g.poly('wall', [[-34, 0], [34, 0], [31, -14], [20, -27], [0, -32], [-20, -27], [-31, -14]]); g.poly('wall2', [[6, 0], [34, 0], [31, -14], [20, -27], [8, -31]]);
    for (let i = 0; i < 8; i++) g.cut('wall2', -26 + i * 5, -6 - (i % 3) * 6, -19 + i * 5, -6 - (i % 3) * 6, 1.4); g.poly('key', [[-11, 0], [9, 0], [9, -11], [-1, -18], [-11, -11]]);
    g.poly('glint', [[38, 2], [49, 2], [49, -7], [38, -7]]); g.poly('wall', [[42, -7], [52, -7], [52, -15], [42, -15]]); g.poly('glint', [[-54, 9], [-20, 7], [6, 12], [-14, 16], [-46, 14]], { solid: false }); g.window(-4, -21, 5, 5);
  },
  boarding(g) {
    g.rect('wall', -26, 0, 36, 48); g.poly('wall2', [[10, 0], [34, -4], [34, -48], [10, -48]]); g.poly('roof', [[-29, -46], [13, -46], [8, -62], [-22, -62]]); g.poly('roof2', [[13, -46], [37, -49], [30, -62], [8, -62]]);
    for (let f = 0; f < 3; f++) { g.row(-22, -8 - f * 14, f ? 3 : 1, 12, 6, 8); g.window(15, -10 - f * 14, 5, 7, -0.16); g.window(25, -12 - f * 14, 5, 7, -0.16); }
    g.rect('key', -4, 0, 9, 14); g.rect('key', 20, -58, 6, 13); g.smoke(23, -74); g.rect('key', -16, -58, 6, 11);
    g.rect('key', 42, 2, 2, 30); g.poly('lamp', [[39.5, -27], [46.5, -27], [45.5, -35], [40.5, -35]]); g.glow(43, -30, 26);
  },
  orchard(g) {
    for (const [x, y] of [[-46, -24], [-18, -28], [12, -27], [42, -23], [-34, 0], [38, 2]]) { g.rect('key', x - 1.2, y, 2.4, 9); g.disc('tree', x, y - 14, 10.5); g.cut('tree2', x - 6, y - 11, x + 6, y - 10, 3); for (let i = 0; i < 4; i++) g.disc('roof2', x - 6 + g.r() * 12, y - 20 + g.r() * 11, 1.3, { solid: false, n: 6 }); }
    for (const x of [-13, 2, 17]) { for (let i = 0; i < 3; i++) g.disc(i % 2 ? 'roof2' : 'wall', x, -3 - i * 4, 6.6 - i * 1.5, { sq: 0.6 }); g.disc('key', x, -3, 1.4, { solid: false, n: 7 }); }
  },
  boatyard(g) {
    house(g, { x: -48, w: 34, d: 34, h: 24, rh: 13, win: 2, door: false, chimney: false }); g.poly('key', [[-44, 0], [-19, 0], [-19, -18], [-44, -18]]); boat(g, -42, 0, 22, 'wall');
    g.cut('key', 30, 4, 34, -48, 2.4); g.cut('key', 33, -47, 54, -34, 2.4); g.cut('key', 53, -35, 53, -14, 1); g.disc('roof2', 53, -9, 5); g.disc('key', 53, -9, 2.6, { solid: false }); boat(g, 14, 12, 26); waves(g, -30, 13, 22);
  },
  dance(g) {
    g.rect('wall', -40, 0, 62, 28); g.poly('wall2', [[22, 0], [44, -3], [44, -30], [22, -28]]); g.poly('roof', [[-44, -26], [26, -26], [48, -29], [40, -40], [-34, -40]]);
    g.poly('wall', [[-24, -26], [6, -26], [6, -44], [-2, -52], [-16, -52], [-24, -44]]); g.disc('lamp', -9, -38, 6.4, { solid: false }); for (let i = 0; i < 8; i++) g.cut('key', -9 + Math.cos(i * 0.785) * 8, -38 + Math.sin(i * 0.785) * 8, -9 + Math.cos(i * 0.785) * 11, -38 + Math.sin(i * 0.785) * 11, 1.4);
    g.row(-36, -7, 2, 9, 6, 12); g.row(6, -7, 2, 8, 6, 12); g.window(27, -8, 5, 12, -0.14); g.window(36, -9, 5, 12, -0.14); g.rect('key', -14, 0, 11, 16); g.glow(-9, -4, 40);
  },
  library(g) {
    g.rect('wall', -36, 0, 72, 30); g.poly('roof', [[-41, -29], [41, -29], [0, -48]]); g.poly('wall2', [[-29, -31], [29, -31], [0, -44]]); for (let i = 0; i < 6; i++) g.rect('wall2', -32 + i * 12, -3, 4, 25); g.row(-26, -8, 5, 12, 5, 12); g.rect('key', -4, 0, 8, 17); g.rect('wall', -40, 4, 80, 5); g.disc('lamp', 0, -36, 3, { solid: false });
  },
  livery(g) {
    house(g, { x: -50, w: 30, d: 50, h: 22, rh: 17, win: 0, door: false, roof: 'roof2' }); g.poly('key', [[-44, 0], [-26, 0], [-26, -18], [-44, -18]]); g.cut('wall', -43, -1, -27, -17, 1.6); g.cut('wall', -43, -17, -27, -1, 1.6);
    for (let i = 0; i < 4; i++) { g.poly('key', [[-14 + i * 11, -6 - i * 1.3], [-6 + i * 11, -7 - i * 1.3], [-6 + i * 11, -16 - i * 1.3], [-14 + i * 11, -15 - i * 1.3]]); } g.rect('roof', 42, 2, 8, 20); g.disc('wall', 46, -24, 5.4); g.disc('key', 46, -13, 2, { solid: false });
  },
  dam(g) {
    g.poly('wall2', [[-60, 14], [60, 14], [52, -22], [-52, -22]]); g.poly('wall', [[-56, -18], [56, -18], [54, -25], [-54, -25]]); for (let i = 0; i < 4; i++) { const x = -40 + i * 22; g.poly('key', [[x, 6], [x + 13, 6], [x + 12, -10], [x + 6.5, -14], [x + 1, -10]]); g.cut('glint', x + 4, -6, x + 3, 13, 3); g.cut('glint', x + 9, -8, x + 9, 12, 2.6); }
    house(g, { x: 20, w: 14, d: 14, h: 14, rh: 10, win: 1, chimney: false, tiles: false }); for (const x of [-50, -34, -18, -2]) g.rect('key', x, -25, 1.4, 7);
  },
  pier(g) {
    g.poly('road', [[-13, 4], [13, 4], [20, 34], [-20, 34]]); for (let i = 0; i < 8; i++) g.cut('key', -13 - i * 0.8, 6 + i * 3.6, 14 + i * 0.7, 6 + i * 3.6, 1); for (const [x, y] of [[-15, 12], [15, 12], [-18, 24], [18, 24], [-21, 37], [21, 37]]) g.rect('key', x - 1.4, y, 2.8, 9);
    house(g, { x: -46, w: 17, d: 18, h: 16, rh: 11, win: 1, roof: 'roof2', chimney: false }); g.rect('key', 30, -4, 1.8, 34); g.poly('wall', [[32, -37], [45, -33], [32, -29]]); boat(g, 27, 22, 26); boat(g, -52, 28, 22); g.rect('key', 0, 5, 2, 25); g.poly('lamp', [[-2.4, -19], [4.4, -19], [3.4, -26], [-1.4, -26]]); g.glow(1, -20, 26);
  },
  lighthouse(g) { g.poly('wall', [[-11, 0], [11, 0], [7, -62], [-7, -62]]); for (const y of [-14, -38]) g.poly('roof', [[-10 - y / 25, y], [10 + y / 25, y], [9 + y / 25, y - 12], [-9 - y / 25, y - 12]]); g.rect('key', -10, -61, 20, 3); g.rect('lamp', -5, -64, 10, 9); g.poly('key', [[-8, -72], [8, -72], [0, -81]]); g.rect('key', -3.5, 0, 7, 12); house(g, { x: 14, w: 14, d: 18, h: 14, rh: 10, win: 1 }); g.glow(0, -68, 60); },
  hall(g) { g.rect('wall', -42, 0, 84, 30); g.poly('roof', [[-46, -29], [46, -29], [36, -41], [-36, -41]]); g.rect('wall', -9, -30, 18, 30); g.poly('roof2', [[-12, -59], [12, -59], [0, -76]]); g.row(-37, -7, 3, 9, 5, 9); g.row(13, -7, 3, 9, 5, 9); g.row(-37, -19, 3, 9, 5, 7); g.row(13, -19, 3, 9, 5, 7); g.rect('key', -5, 0, 10, 16); g.movers.push({ kind: 'clock', x: g.x, y: g.y - 48 * g.s, r: 7 * g.s }); g.glow(0, -4, 34); },
  manor(g) { g.rect('wall', -46, 0, 92, 30); g.poly('roof', [[-49, -29], [49, -29], [40, -46], [-40, -46]]); for (const x of [-30, 24]) { g.rect('key', x, -44, 6, 13); g.smoke(x + 3, -60, 0.8); } for (let f = 0; f < 2; f++) g.row(-40, -5 - f * 13, 7, 12, 6, 8); g.poly('wall2', [[-13, -28], [13, -28], [0, -40]]); g.rect('key', -5, 0, 10, 15); pine(g, -54, 4, 26); pine(g, 54, 4, 26); g.glow(0, -3, 34); },
  farm(g) { g.poly('wall2', [[-40, 0], [-6, 0], [-6, -20], [-12, -33], [-23, -40], [-34, -33], [-40, -20]]); g.poly('roof', [[-23, -42], [18, -46], [30, -38], [36, -22], [-4, -18], [-11, -34]]); g.poly('wall', [[-6, 0], [34, -4], [34, -22], [-6, -19]]); g.poly('key', [[-32, 0], [-14, 0], [-14, -17], [-32, -17]]); g.cut('wall', -31, -1, -15, -16, 1.6); g.cut('wall', -31, -16, -15, -1, 1.6); g.disc('roof2', 46, -8, 9); g.poly('roof2', [[38, -10], [54, -10], [46, -28]]); g.row(4, -7, 2, 13, 6, 7); },
  graves(g) { house(g, { x: -48, w: 16, d: 18, h: 16, rh: 14, win: 1, chimney: false }); for (let i = 0; i < 9; i++) { const x = -6 + (i % 5) * 12 + (i > 4 ? 5 : 0), y = i > 4 ? 2 : -14; if (i % 3) g.poly('wall', [[x, y], [x + 7, y], [x + 7, y - 9], [x + 3.5, y - 12], [x, y - 9]]); else { g.rect('wall2', x + 2.4, y, 2.4, 14); g.rect('wall2', x - 0.6, y - 8.5, 8.4, 2.4); } } pine(g, 54, -10, 32); },
  woods(g) { for (const [x, y, h] of [[-44, -16, 34], [-22, -22, 40], [4, -18, 44], [30, -22, 36], [48, -12, 32], [-54, 0, 30], [-32, 3, 36], [34, 4, 38], [54, 4, 28]]) pine(g, x, y, h, g.r() < 0.5 ? 'tree' : 'tree2'); },
  mine(g) { g.poly('wall2', [[-54, 2], [56, 2], [40, -26], [12, -38], [-26, -30]]); for (let i = 0; i < 9; i++) g.cut('key', -38 + i * 9, -6 - (i % 3) * 7, -30 + i * 9, -10 - (i % 3) * 7, 1.6); g.poly('key', [[-14, 2], [8, 2], [8, -12], [-3, -19], [-14, -12]]); g.cut('key', 18, 2, 28, -56, 2.4); g.cut('key', 40, 2, 30, -56, 2.4); g.disc('key', 29, -56, 6); g.disc('wall', 29, -56, 3, { solid: false }); },
  works(g) { g.rect('wall', -46, 0, 78, 22); for (let i = 0; i < 4; i++) { const x = -46 + i * 19.5; g.poly('roof', [[x, -21], [x + 19.5, -21], [x + 19.5, -34]]); } g.row(-40, -7, 6, 12, 7, 8); g.rect('wall2', 38, 0, 11, 66); g.rect('key', 37, -65, 13, 4); g.smoke(43, -73, 2.6); g.rect('key', -10, 0, 10, 13); },
  glass(g) { g.poly('glint', [[-40, 0], [40, 0], [40, -18], [22, -36], [-22, -36], [-40, -18]]); for (let x = -40; x <= 40; x += 11.4) g.cut('key', x, 0, x * 0.72, -35, 1.3); g.rect('key', -40, -17, 80, 1.4); g.rect('key', -42, 1, 84, 3); bush(g, -52, 2, 9); bush(g, 52, 3, 8); g.glow(0, -10, 34); },
  shop(g) { house(g, { x: -32, w: 28, d: 34, h: 28, rh: 14, win: 3, roof: g.r() < 0.5 ? 'roof' : 'roof2' }); for (let i = 0; i < 5; i++) g.poly(i % 2 ? 'wall' : 'roof2', [[-3 + i * 7, -13 - i * 0.8], [4 + i * 7, -14 - i * 0.8], [3.6 + i * 6.6, -20 - i * 0.8], [-3 + i * 6.6, -19 - i * 0.8]]); g.rect('key', -44, -22, 11, 8); g.rect('wall', -42.4, -24.4, 8, 3.4, { solid: false }); },
  cottage(g) { const a = g.r(); house(g, { x: -34, w: 24 + a * 6, d: 30 + g.r() * 14, h: 20 + g.r() * 12, rh: 13 + g.r() * 8, win: 2 + Math.round(g.r()), roof: a < 0.5 ? 'roof' : 'roof2' }); bush(g, -46, 3, 7); if (a > 0.4) pine(g, 46, 0, 28); for (let x = 12; x < 48; x += 6) g.rect('key', x, 5, 1.4, 6, { solid: false }); },
};
const MATCH = [
  [/boat ?(works|house|yard)|repair yard|shipyard|dive|slip/, 'boatyard'], [/pier|jetty|dock|ferry|harbou?r|quay|wharf|landing/, 'pier'], [/ice ?(house|shed)|^dog$/, 'icehouse'], [/lighthouse|beacon/, 'lighthouse'], [/\bdam\b|weir|\block\b|sluice/, 'dam'],
  [/bridge/, 'bridge'], [/grave|cemet|church ?yard|crypt/, 'graves'], [/school/, 'school'], [/rifle|duel|shooting|range/, 'range'], [/dance|theat|cinema|ballroom|club|murder|casino|music/, 'dance'],
  [/reading|library|museum|heart|archive|court/, 'library'], [/clock|bell|tower/, 'tower'], [/post|telegra|exchange office/, 'post'], [/grain|lift|granary|hotel|elevator/, 'exchange'], [/station|rail|depot|tram/, 'station'],
  [/auction|market hall|^market$|arcade/, 'market'], [/square|green|plaza|fountain|market/, 'square'], [/boarding|gas|lodging|tenement|rooms/, 'boarding'], [/bak/, 'bakery'], [/laundry|wash/, 'laundry'], [/apothe|pharm|tonic|doctor|surgery|clinic|hospital|infirm|sanator/, 'pharmacy'],
  [/windmill/, 'windmill'], [/mill|sawmill/, 'mill'], [/smith|forge|foundry/, 'smithy'], [/livery|stable|cart|garage|coach/, 'livery'], [/orchard|\bbee|apiar|apple|garden|vineyard/, 'orchard'], [/chapel|church|abbey|priory|minster|kirk/, 'chapel'],
  [/glass ?house|green ?house|conserv/, 'glass'], [/wood|forest|grove|copse|park/, 'woods'], [/mine|quarry|pit|cave|cellar/, 'mine'], [/hall|bank|constab|police|council/, 'hall'], [/manor|villa|estate|house on|mansion/, 'manor'], [/farm|barn|dairy|croft/, 'farm'],
  [/works|factory|cannery|warehouse|brew|tannery|power|plant/, 'works'], [/inn|tavern|pub|bar|cafe|beer/, 'inn'], [/shop|store|tailor|barber|grocer|butcher|press|print/, 'shop'],
];
/** Which drawing suits a place. Name first (it is what people read), then kind, then a plain house. */
export function kindOf(place) {
  if (D[place.kind] && !/market/.test(place.kind)) return place.kind;
  for (const src of [place.name.toLowerCase(), String(place.kind).toLowerCase()]) for (const [re, k] of MATCH) if (re.test(src)) return k;
  return 'cottage';
}
export function build(place, x, y, s, seed) { const g = new Cutter(x, y, s * 1.2, `${seed}-${place.id}`); D[kindOf(place)](g, place); return g; }
export const KINDS = Object.keys(D);
