// Turns world coordinates (0..100) into a composed picture: places, roads, river, shore, fields, trees.
// Deterministic for a given world and size.
import { clamp, lerp, rng, hash } from './util.js';

const WATER = /pier|jetty|dock|ferry|boat|lighthouse|dam\b|dive|ice ?house|^dog$|harbou?r|quay|wharf|lido|bath|island|slip/i;
const BRIDGE = /bridge/i;
export const isWater = (p) => WATER.test(p.kind) || WATER.test(p.name);
export const isBridge = (p) => BRIDGE.test(p.kind) || BRIDGE.test(p.name);

const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], k = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)); return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy); };
export const nearLine = (p, pts) => { let d = 1e9; for (let i = 1; i < pts.length; i++) d = Math.min(d, seg(p, pts[i - 1], pts[i])); return d; };

/** Catmull-Rom through control points, sampled evenly enough for walking. */
function spline(c, n = 10) {
  const out = [], g = (i) => c[clamp(i, 0, c.length - 1)];
  for (let i = 0; i < c.length - 1; i++) for (let j = 0; j < n; j++) {
    const t = j / n, [a, b, d, e] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
    out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (d[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * d[k] - e[k]) * t * t + (3 * b[k] - a[k] - 3 * d[k] + e[k]) * t * t * t)));
  }
  out.push(c.at(-1));
  return out;
}
export function measure(pts) { const acc = [0]; for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return acc; }
/** Point and direction at fraction k along a measured line. */
export function along(pts, acc, k) {
  const d = clamp(k) * acc.at(-1);
  let i = 1; while (i < pts.length - 1 && acc[i] < d) i++;
  const u = (d - acc[i - 1]) / (acc[i] - acc[i - 1] || 1), a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: lerp(a[0], b[0], u), y: lerp(a[1], b[1], u), dx: (b[0] - a[0]) / L, dy: (b[1] - a[1]) / L };
}
const cross = (p, q) => { // number of crossings between two polylines
  let n = 0; const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 1; i < p.length; i += 1) for (let j = 1; j < q.length; j += 1) if (o(p[i - 1], p[i], q[j - 1]) !== o(p[i - 1], p[i], q[j]) && o(q[j - 1], q[j], p[i - 1]) !== o(q[j - 1], q[j], p[i])) n++;
  return n;
};

export function layout(world, W, H) {
  const R = rng(`lay-${world.id}`), ps = world.places, n = ps.length;
  // Scale: how big a building may be, given the room each place gets.
  const s = clamp(Math.min(Math.sqrt((W * H * 0.66) / Math.max(n, 7)) / 216, H / 600), 0.3, 1.9);
  const sky = Math.round(H * (H > W * 1.15 ? 0.13 : 0.15)), lakeTop = H * 0.825;
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const span = (v, min) => { let a = Math.min(...v), b = Math.max(...v); if (b - a < min) { const c = (a + b) / 2; a = c - min / 2; b = c + min / 2; } return [a, b]; };
  const [x0, x1] = span(xs, 50), [y0, y1] = span(ys, 40);
  const mx = Math.max(88 * s, W * 0.07), top = sky + 74 * s, bot = lakeTop - 66 * s;
  const P = new Map(ps.map((p) => {
    const water = isWater(p);
    return [p.id, { id: p.id, p, water, bridge: isBridge(p), x: lerp(mx, W - mx, (p.x - x0) / (x1 - x0)), y: lerp(top, bot, (p.y - y0) / (y1 - y0)) + (water ? 44 * s : 0) }];
  }));
  const A = [...P.values()];
  // Give every place elbow room without losing its bearing.
  for (let it = 0; it < 90; it++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = A[i], b = A[j], dx = (b.x - a.x) / (176 * s), dy = (b.y - a.y) / (168 * s), d = Math.hypot(dx, dy) || 0.01;
    if (d >= 1) continue;
    const f = (1 - d) * 0.22;
    const ux = (dx / d) * f * 176 * s, uy = (dy / d) * f * 168 * s;
    a.x = clamp(a.x - ux, mx, W - mx); b.x = clamp(b.x + ux, mx, W - mx);
    a.y = clamp(a.y - uy, top, bot + (a.water ? 52 : 0) * s); b.y = clamp(b.y + uy, top, bot + (b.water ? 52 : 0) * s);
  }
  // Shoreline: land keeps a strand in front of it, waterside places touch the lake.
  const NS = 48; let sh = Array.from({ length: NS + 1 }, (_, i) => {
    const x = (i / NS) * W; let y = lakeTop - 6 * s, w = null;
    for (const a of A) { const dx = Math.abs(a.x - x); if (a.water && dx < 62 * s) w = Math.max(w ?? 0, a.y + 13 * s); else if (!a.water && dx < 100 * s) y = Math.max(y, a.y + 72 * s); }
    return w ?? y;
  });
  for (let k = 0; k < 3; k++) sh = sh.map((y, i) => (y * 2 + (sh[i - 1] ?? y) + (sh[i + 1] ?? y)) / 4);
  const ph = R() * 9; sh = sh.map((y, i) => y + (Math.sin(i * 0.9 + ph) + Math.sin(i * 0.37 + ph * 2)) * 3.2 * s);
  const shoreAt = (x) => { const u = clamp(x / W) * NS, i = Math.min(NS - 1, Math.floor(u)); return lerp(sh[i], sh[i + 1], u - i); };
  const shore = Array.from({ length: 97 }, (_, i) => [(i / 96) * W, shoreAt((i / 96) * W)]);
  // Where people stand and where roads meet: the doorstep.
  for (const a of A) { a.fx = a.x; a.fy = a.y + (a.bridge ? -3 : 17) * s; }

  // Roads: gentle curves that leave by the side of a building when they head north.
  const roads = [];
  for (const r of [...world.roads].sort((p, q) => p.min - q.min)) {
    const a = P.get(r.a), b = P.get(r.b), dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
    let best = null;
    for (const bend of [0.05, -0.05, 0.13, -0.13, 0.22, -0.22, 0.32, -0.32]) for (const sa of [1, -1]) for (const sb of [1, -1]) {
      const upA = dy < -0.55 * Math.abs(dx) && !a.bridge, upB = dy > 0.55 * Math.abs(dx) && !b.bridge;
      if ((!upA && sa < 0) || (!upB && sb < 0)) continue;
      const c = [[a.fx, a.fy]];
      if (upA) c.push([a.x + sa * 60 * s, a.y - 2 * s]);
      c.push([(a.fx + b.fx) / 2 - (dy / L) * bend * L, (a.fy + b.fy) / 2 + (dx / L) * bend * L]);
      if (upB) c.push([b.x + sb * 60 * s, b.y - 2 * s]);
      c.push([b.fx, b.fy]);
      const pts = spline(c, 9);
      let cost = measure(pts).at(-1) / L + Math.abs(bend) * 1.2;
      for (const o of A) if (o !== a && o !== b) { const d = nearLine([o.x, o.y - 6 * s], pts); if (d < 74 * s) cost += (74 * s - d) / (13 * s); }
      for (const o of roads) cost += (o.a === r.a || o.a === r.b || o.b === r.a || o.b === r.b ? 0.35 : 1.3) * cross(pts.slice(2, -2), o.pts.slice(2, -2));
      for (const [x, y] of pts) { if (x < 8 * s || x > W - 8 * s) cost += 2; if (y > shoreAt(x) - 4 * s) cost += 0.5; }
      if (!best || cost < best.cost) best = { cost, pts };
    }
    roads.push({ a: r.a, b: r.b, min: r.min, cond: r.if, pts: best.pts, acc: measure(best.pts) });
  }
  const roadOf = new Map(roads.flatMap((r) => [[`${r.a}|${r.b}`, [r, false]], [`${r.b}|${r.a}`, [r, true]]]));

  // River: from the hills, under the bridge, to the lake, around everything else.
  let river = null; const br = A.find((a) => a.bridge);
  if (br) {
    const c = Math.max(9, 15 * s), gw = Math.ceil(W / c), gh = Math.ceil(H / c), cost = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const x = (i + 0.5) * c, y = (j + 0.5) * c; let k = 1 + Math.abs(Math.sin(i * 0.31 + ph) + Math.sin(j * 0.23 + ph)) * 1.1;
      for (const a of A) if (a !== br) { const d = Math.hypot((x - a.x) / 100, (y - a.y - 2 * s) / 92) / s; if (d < 1) k += (1 - d) * 60; }
      for (const r of roads) if (nearLine([x, y], r.pts) < 20 * s) k += 5;
      if (x < 40 * s || x > W - 40 * s) k += 3;
      cost[j * gw + i] = k;
    }
    const run = (from, done) => {
      const D = new Float32Array(gw * gh).fill(1e9), prev = new Int32Array(gw * gh).fill(-1), open = [from]; D[from] = 0; const seen = new Uint8Array(gw * gh);
      while (open.length) {
        let m = 0; for (let i = 1; i < open.length; i++) if (D[open[i]] < D[open[m]]) m = i;
        const u = open.splice(m, 1)[0]; if (seen[u]) continue; seen[u] = 1;
        const ux = u % gw, uy = (u / gw) | 0;
        if (done(ux, uy)) { const out = []; for (let v = u; v >= 0; v = prev[v]) out.push([((v % gw) + 0.5) * c, (((v / gw) | 0) + 0.5) * c]); return out; }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = ux + dx, y = uy + dy; if ((!dx && !dy) || x < 0 || y < 0 || x >= gw || y >= gh) continue; const v = y * gw + x, d = D[u] + cost[v] * Math.hypot(dx, dy); if (d < D[v]) { D[v] = d; prev[v] = u; open.push(v); } }
      }
      return [];
    };
    const at = (x, y) => clamp(Math.floor(y / c), 0, gh - 1) * gw + clamp(Math.floor(x / c), 0, gw - 1);
    const up = run(at(br.x, br.y - 34 * s), (x, y) => y * c <= sky - c), down = run(at(br.x, br.y + 34 * s), (x, y) => y * c > shoreAt(x * c) + 26 * s).reverse();
    const thin = (a) => a.filter((_, i) => i % 5 === 2 || i === 0 || i === a.length - 1);
    river = spline([...thin(up), [br.x, br.y - 10 * s], ...thin(down)], 6);
  }

  const clear = (x, y, m) => {
    if (y > shoreAt(x) - 9 * s || y < sky + 8 * s) return false;
    for (const a of A) if (Math.abs(x - a.x) < (74 + m) * s && y > a.y - (62 + m) * s && y < a.y + (52 + m) * s) return false;
    for (const r of roads) if (nearLine([x, y - 2 * s], r.pts) < (13 + m) * s) return false;
    return !river || nearLine([x, y], river) > (17 + m) * s;
  };
  // Woods gather in the empty quarters.
  const trees = [], wood = (x, y) => Math.sin(x / (120 * s) + ph) + Math.sin(y / (90 * s) + ph * 3) + Math.sin((x + y) / (170 * s));
  const want = Math.min(330, ((W * H) / (s * s)) / 5200);
  for (let i = 0; i < want * 9 && trees.length < want; i++) {
    const x = R() * W, y = sky + R() * (H * 0.86 - sky), w = wood(x, y);
    if (w < R() * 2.6 - 0.9 || !clear(x, y, 2)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, (t.y - y) * 1.5) < 11 * s)) continue;
    trees.push({ x, y, h: (20 + R() * 17) * s, fir: w > 0.25 ? R() < 0.85 : R() < 0.25, r: R() });
  }
  trees.sort((a, b) => a.y - b.y);

  /** Standing room at a place. Slot 0 is the stranger's; others fan out. */
  const slot = (id, i) => {
    const a = P.get(id);
    if (i === 0) return [0, a.bridge ? 0 : 7 * s];
    const per = a.bridge ? 2 : 2, order = []; // columns ±1, ±2 on the first row, then full rows below
    for (let row = 0; order.length <= i; row++) { const c = row % 2 ? [0.5, -0.5, 1.5, -1.5] : [1, -1, 2, -2]; for (const x of c.slice(0, per * 2)) order.push([x * (a.bridge ? 38 : 43), row * 30 + (row % 2 ? 0 : Math.abs(x) * -2)]); }
    let [x, y] = order[i - 1];
    x *= s; y *= s;
    const px = a.fx + x; if (px < 22 * s) x += 22 * s - px; if (px > W - 22 * s) x -= px - (W - 22 * s);
    return [x, y];
  };
  return { W, H, s, sky, P, A, roads, roadOf, river, shore, shoreAt, trees, slot, lakeY: Math.max(...sh), seed: hash(world.id), ph };
}
