// The block itself: sky, hills, fields, river, lake, roads and buildings as an ordered list of cuts,
// re-inked for any minute. Everything here is a pure function of (world, size, minute).
import { clamp, lerp, rng, smooth } from './util.js';
import { inks, css, mix, LAMP, PAPER } from './ink.js';
import { build } from './buildings.js';
import { nearLine } from './layout.js';

const poly = (pts, close = true) => { const p = new Path2D(); pts.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); if (close) p.closePath(); return p; };
/** Append a lens-shaped gouge to a path. */
export function gouge(p, x, y, len, ang, w) {
  const c = Math.cos(ang), s = Math.sin(ang), at = (u, v) => [x + c * u - s * v, y + s * u + c * v];
  const a = at(-len / 2, 0), b = at(len / 2, 0), m = at(len * 0.08, w), n = at(-len * 0.1, -w);
  p.moveTo(...a); p.quadraticCurveTo(...m, ...b); p.quadraticCurveTo(...n, ...a);
}
/** Sun and moon cross the strip of sky left to right. */
export function heavens(L, t) {
  const day = (t - 345) / (1175 - 345), nite = (t - 1190) / 560, up = (k) => L.sky * (1.12 - 0.86 * Math.sin(Math.PI * clamp(k, -0.1, 1.1)));
  const sun = { x: lerp(L.W * 0.03, L.W * 0.97, day), y: up(day), on: t < 1190 }, moon = { x: lerp(L.W * 0.12, L.W * 1.25, nite), y: up(nite * 0.9 + 0.02), on: t > 1180 };
  return { sun, moon, lit: sun.on ? sun : moon };
}

export class Print {
  constructor(L, { known = null } = {}) {
    this.L = L; this.known = known; // known: Set of place ids to draw in full (play mode), null = all
    const { W, H, s, sky } = L, R = rng(L.seed ^ 77);
    // Hills
    const ridge = (base, amp, f, ph) => Array.from({ length: 61 }, (_, i) => { const x = (i / 60) * W; return [x, base - amp * (0.55 + 0.3 * Math.sin(i * f + ph) + 0.22 * Math.sin(i * f * 2.7 + ph * 2) + 0.08 * Math.sin(i * f * 7 + ph))]; });
    const r1 = ridge(sky * 0.99, sky * 0.46, 0.115, L.ph), r2 = ridge(sky * 1.07, sky * 0.24, 0.17, L.ph + 2.4);
    this.hill1 = poly([...r1, [W, sky * 1.3], [0, sky * 1.3]]); this.hill2 = poly([...r2, [W, sky * 1.4], [0, sky * 1.4]]);
    this.hillCut = new Path2D(); for (let i = 0; i < 150; i++) { const q = r1[Math.floor(R() * 61)], x = q[0] + R() * 20, d = R(); gouge(this.hillCut, x, q[1] + 6 * s + d * sky * 0.4, (10 + R() * 22) * s, 0.9 + R() * 0.3, 1.5 * s); }
    this.firs = new Path2D(); for (let x = 0; x < W; x += (3.4 + R() * 6) * s) { const i = Math.min(59, Math.floor((x / W) * 60)), y = lerp(r2[i][1], r2[i + 1][1], (x / W) * 60 - i) + 2, h = (5 + R() * 9) * s; if (Math.sin(x / (70 * s) + L.ph) + R() > 0.1) { this.firs.moveTo(x - h * 0.3, y); this.firs.lineTo(x, y - h); this.firs.lineTo(x + h * 0.3, y); } }
    this.clouds = [0, 1, 2, 3, 4].map((i) => { const p = new Path2D(), cx = R() * W, cy = sky * (0.12 + R() * 0.4), n = 3 + Math.floor(R() * 4); for (let j = 0; j < n; j++) gouge(p, (j - n / 2) * 18 * s + R() * 14 * s, (R() - 0.5) * 12 * s, (50 + R() * 80) * s, (R() - 0.5) * 0.03, (3 + R() * 5) * s); return { p, x: cx, y: cy, v: 0.05 + R() * 0.05 }; });
    this.stars = Array.from({ length: 90 }, () => [R() * W, R() * sky * 0.86, (0.6 + R() * 1.1) * s, R()]);
    // Fields: a jittered parcel plan, each ploughed its own way.
    const g = 128 * s, sites = []; for (let y = sky; y < H; y += g * 0.78) for (let x = -g / 2; x < W + g; x += g) sites.push([x + (R() - 0.5) * g * 0.95, y + (R() - 0.5) * g * 0.7]);
    this.parcels = sites.map((c, i) => {
      let q = [[c[0] - g * 1.4, c[1] - g * 1.2], [c[0] + g * 1.4, c[1] - g * 1.2], [c[0] + g * 1.4, c[1] + g * 1.2], [c[0] - g * 1.4, c[1] + g * 1.2]];
      for (const o of sites) { if (o === c || Math.hypot(o[0] - c[0], o[1] - c[1]) > g * 2.6) continue; const nx = o[0] - c[0], ny = o[1] - c[1], l = Math.hypot(nx, ny), m = l / 2 - 1.4 * s, side = (p) => ((p[0] - c[0]) * nx + (p[1] - c[1]) * ny) / l - m, out = []; q.forEach((p, k) => { const n = q[(k + 1) % q.length], a = side(p), b = side(n); if (a <= 0) out.push(p); if ((a <= 0) !== (b <= 0)) { const u = a / (a - b); out.push([lerp(p[0], n[0], u), lerp(p[1], n[1], u)]); } }); q = out; if (!q.length) break; }
      if (q.length < 3) return null;
      const near = L.A.some((a) => Math.hypot(a.x - c[0], (a.y - c[1])) < 95 * s), kind = near ? 3 : Math.floor(R() * 4), ang = R() * Math.PI, rows = new Path2D(), ca = Math.cos(ang), sa = Math.sin(ang), gap = (kind === 0 ? 7 : kind === 1 ? 9 : 14) * s;
      if (kind < 3) for (let o = -g * 1.6; o < g * 1.6; o += gap) { // clip each furrow to the parcel
        let a = -1e9, b = 1e9; q.forEach((p, k) => { const n = q[(k + 1) % q.length], ex = n[0] - p[0], ey = n[1] - p[1], px = c[0] - sa * o - p[0], py = c[1] + ca * o - p[1], den = ex * sa - ey * ca, num = -(ex * py - ey * px); if (Math.abs(den) < 1e-6) return; const t = num / den; if (den > 0) a = Math.max(a, t); else b = Math.min(b, t); });
        if (b - a < 10 * s) continue; let u = a + 4 * s; while (u < b - 6 * s) { const l = Math.min(b - 4 * s - u, (26 + R() * 60) * s); gouge(rows, c[0] - sa * o + ca * (u + l / 2), c[1] + ca * o + sa * (u + l / 2), l, ang, (kind === 2 ? 1.2 : 2) * s); u += l + (3 + R() * 4) * s; }
      }
      return { path: poly(q), kind, rows, i };
    }).filter(Boolean);
    this.tufts = new Path2D(); for (let i = 0; i < 420; i++) { const x = R() * W, y = sky + R() * (H - sky); gouge(this.tufts, x, y, (5 + R() * 8) * s, (R() - 0.5) * 0.5, 1.1 * s); }
    // Lake
    this.lake = poly([...L.shore, [W, H + 2], [0, H + 2]]);
    this.foam = new Path2D(); L.shore.forEach(([x, y], i) => { if (i % 2) gouge(this.foam, x, y + 7 * s, (18 + R() * 16) * s, 0, 1.6 * s); if (R() < 0.6) gouge(this.foam, x, y + 14 * s, (12 + R() * 22) * s, 0, 1.2 * s); });
    this.ripples = [0, 1, 2].map(() => { const p = new Path2D(); for (let i = 0; i < 230; i++) { const x = R() * W, y0 = L.shoreAt(x) + 20 * s, d = R(), y = lerp(y0, H, d); gouge(p, x, y, (12 + R() * 34) * s * (0.6 + d * 0.7), 0, (0.9 + d * 1) * s); } return p; });
    this.river = L.river && { line: poly(L.river, false), cuts: new Path2D() };
    if (this.river) for (let i = 1; i < L.river.length; i++) { const a = L.river[i - 1], b = L.river[i]; if (i % 2) gouge(this.river.cuts, a[0] + (R() - 0.5) * 9 * s, a[1], 14 * s, Math.atan2(b[1] - a[1], b[0] - a[0]), 1.4 * s); }
    // Roads
    this.roads = L.roads.map((r) => ({ r, line: poly(r.pts, false) }));
    this.ruts = new Path2D(); for (const r of L.roads) for (let i = 2; i < r.pts.length - 1; i += 3) { const a = r.pts[i], b = r.pts[i + 1]; gouge(this.ruts, a[0], a[1] + (R() - 0.5) * 4 * s, 9 * s, Math.atan2(b[1] - a[1], b[0] - a[0]), 0.9 * s); }
    // Buildings + trees in depth order
    this.build = new Map(L.A.map((a) => [a.id, build(a.p, a.x, a.y, s, L.seed)]));
    const T = L.trees.map((t) => {
      const { x, y, h } = t, lo = new Path2D(), hi = new Path2D();
      if (t.fir) {
        for (let i = 0; i < 3; i++) { const b = y - h * (0.08 + i * 0.27), w = h * (0.34 - i * 0.075); lo.moveTo(x - w, b); lo.lineTo(x, b - h * 0.46); lo.lineTo(x + w, b); lo.closePath(); gouge(hi, x - w * 0.34, b - h * 0.13, h * 0.26, -0.95, 1.1 * s); gouge(hi, x - w * 0.06, b - h * 0.07, h * 0.15, -1.1, 0.9 * s); }
        lo.rect(x - 0.9 * s, y - h * 0.1, 1.8 * s, h * 0.13);
      } else {
        const r = h * 0.37; lo.ellipse(x, y - h * 0.54, r, r * 0.95, 0, 0, 7); lo.rect(x - 1 * s, y - h * 0.24, 2 * s, h * 0.27);
        for (let i = 0; i < 4; i++) gouge(hi, x - r * (0.42 - i * 0.16), y - h * (0.74 - i * 0.11), r * (0.6 + i * 0.13), -0.35, 1.3 * s);
      }
      return { y, x, lo, hi };
    });
    this.chatter = new Path2D(); for (let i = 0; i < 260; i++) { const x = R() * W, y = sky * 1.1 + R() * (H - sky), a = R() * 3, n = 1 + Math.floor(R() * 4); for (let j = 0; j < n; j++) gouge(this.chatter, x + j * 5 * s, y + j * 3 * s, (5 + R() * 12) * s, a, 0.9 * s); }
    this.sunCut = new Path2D(); for (let i = 0; i < 210; i++) { const k = Math.floor(R() * 60), q = r1[k], n = r1[k + 1], sl = Math.atan2(n[1] - q[1], n[0] - q[0]), d = R(); gouge(this.sunCut, q[0] + R() * 16 * s, q[1] + 5 * s + d * d * sky * 0.35, (9 + R() * 26) * s, sl + (sl < 0 ? -0.5 : 0.6), 1.2 * s); }
    this.depth = [...T, ...L.A.map((a) => ({ y: a.y, a, g: this.build.get(a.id) }))].sort((p, q) => p.y - q.y);
    this.speck = new Path2D(); for (let i = 0; i < (W * H) / 900; i++) { const x = R() * W, y = R() * H, r = (0.25 + R() * R() * 1.1) * Math.max(0.7, s); this.speck.moveTo(x + r, y); this.speck.arc(x, y, r, 0, 7); }
    // Rough deckle: the block's own edge
    const e = [], j = () => (R() - 0.5) * 2.4, st = 26; for (let x = 1.4; x < W - 9; x += st) e.push([x, 1.4 + j()]); e.push([W - 1.6, 2]); for (let y = st; y < H - 9; y += st) e.push([W - 1.4 + j(), y]); e.push([W - 2, H - 1.6]); for (let x = W - st; x > 9; x -= st) e.push([x, H - 1.4 + j()]); e.push([1.8, H - 1.4]); for (let y = H - st; y > 9; y -= st) e.push([1.4 + j(), y]);
    this.edge = poly(e); this.cache = null; this.key = '';
  }
  lit(w, t, live) { return t < 372 + w.thr * 80 || (t > 1035 + w.thr * 170 && (live || t < 1270 + w.thr * 260)); }

  /** Paint the print for minute t. opts: {live:Set of occupied places, shut:Set of closed road keys}. */
  paint(c, t, { live = new Set(), shut = null, boil = true } = {}) {
    const { L } = this, { W, H, s, sky } = L, I = inks(t), f = (n, p, a) => { c.fillStyle = css(I[n], a); c.fill(p); }, night = I.night, K = this.known;
    const drawn = (a) => !K || K.has(a.id);
    c.save(); c.clip(this.edge);
    // Sky in flat steps
    const steps = 7; for (let i = 0; i < steps; i++) { c.fillStyle = css(mix(I.sky1, I.sky2, (i / (steps - 1)) ** 1.15)); const y = (i / steps) * sky * 1.02; c.beginPath(); c.moveTo(0, y); for (let x = 0; x <= W; x += 24) c.lineTo(x, y + (i ? Math.sin(x / (90 * s) + i * 2.1 + L.ph) * 3 * s : 0)); c.lineTo(W + 1, y); c.lineTo(W + 1, sky * 1.3); c.lineTo(0, sky * 1.3); c.fill(); }
    const h = heavens(L, t), body = h.lit, moonish = !h.sun.on;
    if (night > 0.55) { c.fillStyle = css(I.sun, (night - 0.55) * 1.7); c.beginPath(); for (const [x, y, r, k] of this.stars) if (k < (night - 0.5) * 2) { c.moveTo(x + r, y); c.lineTo(x, y + r * 1.6); c.lineTo(x - r, y); c.lineTo(x, y - r * 1.6); } c.fill(); }
    { const r = (moonish ? 13 : 19) * s, p = new Path2D(); c.fillStyle = css(I.sun); if (!moonish) for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283 + 0.06, r0 = r * 1.35, len = r * (i % 2 ? 0.8 : 1.5); gouge(p, body.x + Math.cos(a) * (r0 + len / 2), body.y + Math.sin(a) * (r0 + len / 2), len, a, 2.1 * s); } p.moveTo(body.x + r, body.y); p.arc(body.x, body.y, r, 0, 7); c.fill(p); if (moonish) { c.fillStyle = css(I.sky1); c.beginPath(); c.arc(body.x + r * 0.45, body.y - r * 0.2, r * 0.86, 0, 7); c.fill(); } }
    for (const k of this.clouds) { c.save(); const span = W + 260 * s; c.translate(((k.x + t * k.v * s * 1.6) % span) - 130 * s, k.y); c.fillStyle = css(mix(I.sky2, I.sun, 0.35), 0.85); c.fill(k.p); c.restore(); }
    f('hill1', this.hill1); c.save(); c.clip(this.hill1); f('hill2', this.hillCut, 0.8); c.fillStyle = css(mix(I.hill1, I.sun, 0.42 - night * 0.3)); c.fill(this.sunCut); c.restore(); f('hill2', this.hill2); f('hill2', this.firs);
    // Land
    c.save(); c.beginPath(); c.rect(0, sky * 1.05, W, H); c.clip(); c.fillStyle = css(I.grass); c.fillRect(0, sky * 1.05, W, H);
    for (const p of this.parcels) { f(['land2', 'field', 'land', 'land'][p.kind], p.path); if (p.kind < 3) f(['land', 'land2', 'land2'][p.kind], p.rows, p.kind === 2 ? 0.8 : 1); }
    f('grass', this.tufts, 0.9); f('tree2', this.chatter, 0.7); c.restore();
    // River & lake
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (this.river && (!K || [...K].some((id) => L.P.get(id)?.bridge))) { c.strokeStyle = css(I.tree, 0.75); c.save(); c.beginPath(); c.rect(0, sky * 1.05, W, H); c.clip(); c.lineWidth = 27 * s; c.stroke(this.river.line); c.strokeStyle = css(I.lake); c.lineWidth = 21 * s; c.stroke(this.river.line); f('glint', this.river.cuts, 0.7); c.restore(); }
    c.save(); c.translate(0, -5 * s); f('road', this.lake); c.restore(); f('lake', this.lake);
    c.save(); c.clip(this.lake); f('glint', this.foam, 0.75); const rip = this.ripples[boil ? Math.floor(t / 9) % 3 : 0]; c.fillStyle = css(mix(I.lake, I.glint, 0.42)); c.fill(rip);
    { const p = new Path2D(), Rg = rng(9 + (boil ? Math.floor(t / 6) % 5 : 0)); for (let y = L.shoreAt(clamp(body.x, 0, W)) + 12 * s; y < H; y += 6.5 * s) { const w = (moonish ? 26 : 46) * s * (0.5 + 0.9 * Rg()); gouge(p, body.x + (Rg() - 0.5) * 34 * s, y, w, 0, 2 * s); } f('glint', p, 0.95); }
    c.restore();
    // Roads
    const half = (r) => (K ? !(K.has(r.a) && K.has(r.b)) : r.cond), vis = this.roads.filter(({ r }) => !K || this.knownRoads.has(`${r.a}|${r.b}`));
    c.strokeStyle = css(mix(I.grass, I.key, 0.55)); c.lineWidth = 11 * s; for (const { r, line } of vis) { c.setLineDash(half(r) ? [9 * s, 11 * s] : []); c.stroke(line); }
    c.strokeStyle = css(I.road); c.lineWidth = 7 * s; for (const { r, line } of vis) { const closed = shut?.has(`${r.a}|${r.b}`); c.setLineDash(half(r) ? [9 * s, 11 * s] : []); if (!closed) c.stroke(line); } c.setLineDash([]);
    if (!K) f('land2', this.ruts, 0.7);
    // Aprons in front of each place
    c.fillStyle = css(I.road); for (const a of L.A) if (!a.bridge && drawn(a)) { c.beginPath(); c.ellipse(a.fx, a.fy - 2 * s, 52 * s, 13 * s, 0, 0, 7); c.fill(); }
    // Shadows swing with the sun
    const el = clamp((h.sun.on ? 1 : 0.8) * Math.sin(Math.PI * clamp((h.sun.on ? (t - 345) / 830 : (t - 1190) / 560), 0.02, 0.98)), 0.12, 1), len = clamp(0.42 / el, 0.3, 1.5), sa = (moonish ? 0.35 : 0.6) * (moonish ? smooth(1190, 1260, t) : 1 - smooth(1150, 1188, t));
    if (sa > 0.01) { c.fillStyle = css(I.shadow, sa); for (const d of this.depth) { if (d.a && (!drawn(d.a) || d.a.bridge)) continue; const bx = d.a ? d.a.x : d.x, by = d.y, kx = clamp((bx - body.x) / (W * 0.62), -1.25, 1.25) * len, ky = 0.3 * len + 0.08; c.save(); c.transform(1, 0, -kx, -ky, kx * by, by * (1 + ky)); c.fill(d.a ? d.g.sil : d.lo); c.restore(); } }
    // Trees and buildings, back to front
    for (const d of this.depth) {
      if (!d.a) { f('tree2', d.lo); c.fillStyle = css(mix(I.tree, I.land, 0.45)); c.fill(d.hi); continue; }
      if (!drawn(d.a)) continue;
      c.strokeStyle = css(I.key); c.lineWidth = 3.8 * s; c.stroke(d.g.sil); c.lineWidth = 0.7 * s;
      for (const o of d.g.ops) { c.fillStyle = o.ink === 'lamp' ? css(mix(LAMP, I.sun, 0.25)) : css(I[o.ink]); c.fill(o.path); if (o.ink !== 'key' && o.ink !== 'glint') c.stroke(o.path); }
      for (const m of d.g.movers) this.mover(c, m, t, I);
      for (const w of d.g.windows) { const on = this.lit(w, t, live.has(d.a.id)); c.fillStyle = on ? css(LAMP) : css(mix(I.key, I.lake, 0.35)); c.fill(w.path); c.fillStyle = css(on ? mix(I.key, LAMP, 0.25) : mix(I.key, I.wall, 0.4)); c.fill(w.bars); }
    }
    // Chimney smoke
    for (const a of L.A) if (drawn(a)) for (const m of this.build.get(a.id).smokes) for (let i = 0; i < 5; i++) { const u = ((t * 0.018 + i / 5 + a.x) % 1), r = (2.2 + u * 6.5) * s * Math.sqrt(m.k); c.fillStyle = css(mix(I.wall, I.sky2, 0.4), (1 - u) * 0.75 * (m.k < 1 ? 0.6 : 1)); c.beginPath(); c.arc(m.x + (u * 26 + Math.sin(u * 7 + i) * 3) * s, m.y - u * 34 * s * Math.sqrt(m.k), r, 0, 7); c.fill(); }
    // Lamplight: flat rings, like a third colour pulled on top
    if (night > 0.05) {
      c.globalCompositeOperation = 'screen';
      for (const a of L.A) { if (!drawn(a)) continue; const g = this.build.get(a.id), lit = g.windows.filter((w) => this.lit(w, t, live.has(a.id))).length, k = night * clamp(0.25 + lit / 6 + (live.has(a.id) ? 0.35 : 0)); if (!lit && !live.has(a.id)) continue;
        for (const [r, al] of [[84, 0.07], [58, 0.1], [36, 0.13]]) { c.fillStyle = css(LAMP, al * k); c.beginPath(); c.ellipse(a.fx, a.fy - 3 * s, r * s, r * 0.42 * s, 0, 0, 7); c.fill(); }
        for (const q of g.glows) for (const [r, al] of [[1, 0.1], [0.6, 0.16]]) { c.fillStyle = css(LAMP, al * night); c.beginPath(); c.arc(q.x, q.y, q.r * r, 0, 7); c.fill(); }
        if (a.y > L.shoreAt(a.x) - 60 * s) { const p = new Path2D(), Rl = rng(a.id.length + (boil ? Math.floor(t / 7) % 4 : 0)); for (let y = L.shoreAt(a.x) + 6 * s, i = 0; i < 9; i++, y += 6 * s) gouge(p, a.x + (Rl() - 0.5) * 16 * s, y, (26 - i * 1.6) * s, 0, 1.6 * s); c.fillStyle = css(LAMP, 0.5 * k); c.fill(p); } }
      c.globalCompositeOperation = 'source-over';
    }
    // Where the ink did not take
    c.fillStyle = css(mix(PAPER, I.sky2, night * 0.75), 0.5 - night * 0.3); c.fill(this.speck);
    c.restore();
  }
  mover(c, m, t, I) {
    c.save(); c.translate(m.x, m.y); c.strokeStyle = css(I.key); c.fillStyle = css(I.wall); c.lineCap = 'butt';
    if (m.kind === 'clock') { c.beginPath(); c.arc(0, 0, m.r, 0, 7); c.fillStyle = css(I.night > 0.4 ? LAMP : I.wall); c.fill(); c.lineWidth = m.r * 0.22; c.stroke(); for (const [a, l, w] of [[(t / 720) * 6.283, 0.5, 0.26], [((t % 60) / 60) * 6.283, 0.78, 0.16]]) { c.lineWidth = m.r * w; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.sin(a) * m.r * l, -Math.cos(a) * m.r * l); c.stroke(); } }
    else if (m.kind === 'lift') { const u = (1 - Math.cos(t / 11)) / 2; c.fillStyle = css(I.night > 0.4 ? LAMP : I.roof2); c.fillRect(-m.r, -m.h * u - m.r * 1.7, m.r * 2, m.r * 1.7); }
    else if (m.kind === 'wheel') { c.rotate(t / 26); c.lineWidth = m.r * 0.16; c.strokeStyle = css(I.key); c.beginPath(); c.arc(0, 0, m.r, 0, 7); c.stroke(); for (let i = 0; i < 8; i++) { c.rotate(Math.PI / 4); c.fillStyle = css(I.roof2); c.fillRect(-m.r * 0.07, 0, m.r * 0.14, m.r); c.fillStyle = css(I.key); c.fillRect(-m.r * 0.2, m.r * 0.92, m.r * 0.4, m.r * 0.24); } }
    else if (m.kind === 'sails') { c.rotate(t / 34); for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); c.fillStyle = css(I.key); c.fillRect(-m.r * 0.03, 0, m.r * 0.06, m.r); c.fillStyle = css(I.wall); c.fillRect(0, m.r * 0.22, m.r * 0.22, m.r * 0.74); } }
    c.restore();
  }
}
