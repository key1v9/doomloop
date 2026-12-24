// Puts the living on top of the print: walkers, ghosts, lamps, deaths. render() is pure in (loop, minute).
import { clamp, hash, lerp, rng, shortNames, smooth, bareName } from './util.js';
import { inks, css, mix, RED, LAMP } from './ink.js';
import { layout, along } from './layout.js';
import { Print, gouge } from './print.js';
import { lastAt } from './game.js';

const COATS = [[232, 223, 196], [98, 124, 140], [186, 142, 66], [92, 122, 98], [150, 160, 158], [116, 104, 92], [205, 205, 188], [70, 92, 112]];
export class Stage {
  constructor(canvas, world, { still = false } = {}) { this.cv = canvas; this.c = canvas.getContext('2d'); this.w = world; this.still = still; this.names = shortNames(world.npcs); this.bank = document.createElement('canvas'); this.souls = new Set(world.souls); }
  size(W, H, dpr = Math.min(2, window.devicePixelRatio || 1)) {
    W = Math.max(200, Math.round(W)); H = Math.max(200, Math.round(H));
    if (this.W === W && this.H === H && this.dpr === dpr) return;
    Object.assign(this, { W, H, dpr }); for (const c of [this.cv, this.bank]) { c.width = W * dpr; c.height = H * dpr; } this.cv.style.width = `${W}px`; this.cv.style.height = `${H}px`;
    this.L = layout(this.w, W, H); this.print = new Print(this.L); this.key = '';
  }
  /** Where someone is at fractional minute t, or null. */
  locate(person, t, ghost = null) {
    const { L } = this, s = L.s, leg = person.legs.findLast((m) => m.t0 <= t && t < m.t1);
    const off = (place, slot) => (ghost ? [(ghost.i % 2 ? 1 : -1) * (Math.floor(ghost.i / 2) + 1) * 19 * s, (-8 - Math.floor(ghost.i / 2) * 3) * s] : L.slot(place, slot));
    if (leg) {
      const [r, rev] = L.roadOf.get(`${leg.a}|${leg.b}`), u = (t - leg.t0) / (leg.t1 - leg.t0), p = along(r.pts, r.acc, rev ? 1 - u : u);
      const from = person.stays.find((x) => x.place === leg.a && x.t1 === leg.t0 && x.t < x.t1), to = person.stays.find((x) => x.place === leg.b && x.t === leg.t1 && x.t < x.t1);
      const len = r.acc.at(-1), near = clamp((46 * s) / len, 0.08, 0.4), o1 = from ? off(leg.a, from.slot) : [0, 0], o2 = to ? off(leg.b, to.slot) : [0, 0], k1 = 1 - smooth(0, near, u), k2 = smooth(1 - near, 1, u);
      const lane = (ghost ? (ghost.i - (ghost.n - 1) / 2) * 5 : person.who === 'player' ? 0 : ((hash(person.who) % 7) - 3) * 1.6) * s * (1 - Math.max(k1, k2));
      return { x: p.x + o1[0] * k1 + o2[0] * k2 - p.dy * lane, y: p.y + o1[1] * k1 + o2[1] * k2 + p.dx * lane, walk: u * (leg.t1 - leg.t0), dir: (rev ? -p.dx : p.dx) < 0 ? -1 : 1, place: null, leg };
    }
    const st = person.stays.findLast((x) => x.t <= t && t < x.t1) ?? person.stays.at(-1); if (!st) return null;
    const a = L.P.get(st.place), o = off(st.place, st.slot); return { x: a.fx + o[0], y: a.fy + o[1], walk: null, dir: st.slot % 2 ? -1 : 1, place: st.place, slot: st.slot };
  }
  render(game, k, minute, { ghosts = true, focus = null } = {}) {
    const { c, L, w } = this, s = L.s, t = clamp(minute, w.start, w.end), loop = game.loops[k - 1], bucket = Math.floor(t / 2) * 2;
    const live = new Set(); for (const p of loop.people.values()) { const at = lastAt(p.tr, t); if (at?.at && at.alive) live.add(at.at); }
    const shut = lastAt(loop.day.shut, t)?.set, key = `${k}|${bucket}|${[...live].sort()}`;
    if (key !== this.key) { const b = this.bank.getContext('2d'); b.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); b.clearRect(0, 0, this.W, this.H); this.print.paint(b, bucket, { live, shut, boil: !this.still }); this.key = key; }
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.cv.width, this.cv.height); c.drawImage(this.bank, 0, 0); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.I = inks(t); this.dark = this.I.night > 0.45;
    // Earlier lives first: their routes, then themselves
    const past = ghosts ? game.loops.slice(0, k - 1) : [];
    past.forEach((g, i) => this.trail(g, t, (i - past.length / 2) * 3.2 * s, lerp(0.3, 0.62, (i + 1) / past.length), true));
    this.trail(loop, t, past.length ? 1.6 * s * (past.length / 2 + 0.5) : 0, 1, false);
    this.signs();
    const crowd = [];
    past.forEach((g, i) => { const p = this.locate(g.people.get('player'), t, { i, n: past.length }); if (p) crowd.push({ ...p, kind: 'ghost', n: g.k, a: lerp(0.6, 0.92, (i + 1) / past.length), fallen: g.gone && t >= g.gone.t, idle: t > g.stopped }); });
    for (const n of w.npcs) { const pr = loop.people.get(n.id), p = this.locate(pr, t), st = lastAt(pr.tr, t); if (!p) continue; const death = loop.deaths.find((d) => d.npc === n.id && d.t <= t); crowd.push({ ...p, kind: 'npc', n, st, death }); }
    const me = this.locate(loop.people.get('player'), t); if (me) crowd.push({ ...me, kind: 'me', fallen: loop.gone && t >= loop.gone.t });
    crowd.sort((a, b) => (a.kind === 'me') - (b.kind === 'me') || a.y - b.y);
    this.hits = crowd;
    // A death dims the whole sheet except the place it happens
    const hot = loop.deaths.findLast((d) => t >= d.t && t < d.t + 14), saved = loop.spared.findLast((d) => t >= d.t && t < d.t + 11);
    if (hot) this.toll(hot, t - hot.t, crowd);
    for (const q of crowd) if (q.kind !== 'me') this.person(q, t);
    if (saved && !hot) this.flare(saved, t - saved.t, crowd);
    for (const q of crowd) if (q.kind === 'me') this.person(q, t);
    this.tags(crowd, loop, t, focus);
  }
  trail(g, t, off, alpha, ghost) {
    const { c, L } = this, s = L.s, legs = g.people.get('player').legs.filter((m) => m.t0 < t); if (!legs.length) return;
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const m of legs) {
      const [r, rev] = L.roadOf.get(`${m.a}|${m.b}`), k = clamp((t - m.t0) / (m.t1 - m.t0)), age = t - m.t1, a = alpha * (ghost ? lerp(0.85, 0.3, clamp(age / 500)) : lerp(1, 0.55, clamp(age / 400))), n = Math.max(2, Math.ceil(r.pts.length * k));
      c.beginPath(); for (let i = 0; i <= n; i++) { const p = along(r.pts, r.acc, rev ? 1 - (i / n) * k : (i / n) * k), sg = rev ? -1 : 1; const x = p.x - p.dy * off * (rev ? sg * -1 : 1), y = p.y + p.dx * off * (rev ? sg * -1 : 1); i ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.strokeStyle = css(ghost ? mix(RED, this.I.road, this.dark ? 0.15 : 0.2) : RED, a); c.lineWidth = (ghost ? 1.5 : 2.6) * s; c.setLineDash(ghost ? [] : [1.2 * s, 5.6 * s]); if (!ghost) c.lineWidth = 3.4 * s; c.stroke();
    }
    c.setLineDash([]);
  }
  /** A figure cut from two shapes: coat and head, plus a hat that tells people apart. */
  figure(x, y, h, { coat, skin, key, hat = 0, walk = null, dir = 1, out = null, alpha = 1, bold = 1 }) {
    const { c } = this, u = h / 26, sw = walk === null ? 0 : Math.sin(walk * 1.9) * 2.6, bob = walk === null ? 0 : Math.abs(Math.cos(walk * 1.9)) * 1.1;
    c.save(); c.translate(x, y); c.scale(u * dir, u); c.globalAlpha = alpha;
    c.fillStyle = css(key, 0.35); c.beginPath(); c.ellipse(1, 0.4, 7.5, 2, 0, 0, 7); c.fill(); c.translate(0, -bob);
    const legs = new Path2D(); legs.rect(-3.1 + sw, -5, 2.2, 5 + bob); legs.rect(0.9 - sw, -5, 2.2, 5 + bob);
    const body = new Path2D('M-2.6 -17.4 L2.6 -17.4 L4.4 -14.6 L6.2 -3.6 L-6.2 -3.6 L-4.4 -14.6Z'), head = new Path2D(); head.arc(0, -20.4, 3.7, 0, 7);
    const H = new Path2D(['M-5.6 -21.6 L5.6 -21.6 L5.6 -23 L3.4 -23 L3 -27 L-3 -27 L-3.4 -23 L-5.6 -23Z', 'M-4.3 -20.2 C-4.8 -27 4.8 -27 4.3 -20.2 L3 -21.6 L-3 -21.6Z', 'M-4 -22 L6.4 -21.6 L4 -24.6 L-3.6 -25.2Z', 'M-4.6 -18 L-4.4 -23 L0 -25.4 L4.4 -23 L4.6 -18 L3 -21 L-3 -21Z', 'M-7 -21.8 L7 -21.8 L3.4 -23.6 C3 -26.6 -3 -26.6 -3.4 -23.6Z'][hat]);
    if (out) { c.strokeStyle = css(out); c.lineWidth = 3.4 * bold; c.lineJoin = 'round'; for (const p of [legs, body, head, H]) c.stroke(p); }
    c.fillStyle = css(key); c.fill(legs); c.fillStyle = css(coat); c.fill(body); c.fillStyle = css(skin); c.fill(head); c.fillStyle = css(hat === 1 || hat === 3 ? mix(coat, key, 0.35) : key); c.fill(H);
    c.fillStyle = css(key, 0.55); c.fillRect(-0.4, -16, 0.8, 12); c.restore();
  }
  person(q, t) {
    const { c, L, I } = this, s = L.s, H = 37 * s, day = 1 - I.night * 0.35;
    if (q.kind === 'ghost') {
      const x = q.x, y = q.y; c.save(); c.globalAlpha = q.a * (q.idle ? 0.6 : 1);
      if (q.fallen) { c.translate(x, y); c.rotate(1.45); c.translate(-x, -y); }
      this.figure(x, y, H * 1.02, { coat: mix(RED, I.road, 0.42), skin: I.road, key: mix(RED, I.key, 0.4), out: this.dark ? I.key : I.wall, hat: 4, walk: q.walk, dir: q.dir, alpha: q.a * (q.idle ? 0.6 : 1), bold: 0.8 }); c.restore();
      const r = 7.8 * Math.max(s, 0.62); c.fillStyle = css(mix(RED, I.key, 0.25), Math.min(1, q.a + 0.2)); c.beginPath(); c.arc(x, y - H * 1.12 - r, r, 0, 7); c.fill(); this.text(String(q.n), x, y - H * 1.12 - r + r * 0.42, r * 1.5, { font: 'Caesar Dressing', ink: [255, 240, 230], halo: null }); return;
    }
    if (q.kind === 'me') {
      if (q.fallen) { c.save(); c.translate(q.x, q.y); c.rotate(-1.45); this.figure(0, 0, H * 1.3, { coat: mix(RED, I.key, 0.45), skin: I.wall2, key: I.key, out: I.wall, hat: 4 }); c.restore(); return; }
      this.figure(q.x, q.y, H * 1.3, { coat: RED, skin: [250, 236, 214], key: [28, 14, 20], out: [255, 249, 236], hat: 4, walk: q.walk, dir: q.dir, bold: 0.85 }); return;
    }
    if (q.death) { // a dark stone, a white cross, until midnight
      const b = q.death, k = smooth(0, 3, t - b.t), w = 11 * s, h = 29 * s * k, x = q.x, y = q.y; c.fillStyle = css(I.wall); c.beginPath(); c.moveTo(x - w - 1.8 * s, y + 1.8 * s); c.lineTo(x - w - 1.8 * s, y - h * 0.68 - 1 * s); c.quadraticCurveTo(x, y - h * 1.36 - 3 * s, x + w + 1.8 * s, y - h * 0.68 - 1 * s); c.lineTo(x + w + 1.8 * s, y + 1.8 * s); c.fill();
      c.fillStyle = css([10, 16, 20]); c.beginPath(); c.moveTo(x - w, y); c.lineTo(x - w, y - h * 0.68); c.quadraticCurveTo(x, y - h * 1.3, x + w, y - h * 0.68); c.lineTo(x + w, y); c.fill(); if (k > 0.6) { c.fillStyle = css([236, 240, 230]); c.fillRect(x - 1.5 * s, y - h * 0.84, 3 * s, h * 0.66); c.fillRect(x - 5.2 * s, y - h * 0.65, 10.4 * s, 3 * s); } return;
    }
    const R = hash(q.n.id), coat = q.n.color && /^#[0-9a-f]{6}$/i.test(q.n.color) ? [1, 3, 5].map((i) => parseInt(q.n.color.slice(i, i + 2), 16)) : COATS[R % COATS.length];
    this.figure(q.x, q.y, H * (0.94 + (R % 5) * 0.02), { coat: mix(I.key, coat, day), skin: mix(I.key, [244, 226, 200], day), key: I.key, out: I.night > 0.4 ? mix(I.key, I.wall, 0.75) : I.wall, hat: (R >> 4) % 5, walk: q.walk, dir: q.dir, bold: 0.62 });
    if (this.souls.has(q.n.id)) { // souls carry a lamp; it is what goes out
      const x = q.x + 9.5 * s * q.dir, y = q.y - 11 * s, r = 3.5 * s; c.fillStyle = css(LAMP, 0.2 + I.night * 0.16); c.beginPath(); c.arc(x, y, r * (2.5 + I.night * 1.2), 0, 7); c.fill(); c.fillStyle = css(I.key); c.fillRect(x - r * 1.05, y - r * 1.5, r * 2.1, r * 3); c.fillStyle = css(LAMP); c.fillRect(x - r * 0.65, y - r, r * 1.3, r * 2); c.strokeStyle = css(I.key); c.lineWidth = 0.9 * s; c.beginPath(); c.arc(x, y - r * 1.5, r * 0.8, Math.PI, 0); c.stroke();
    }
  }
  toll(d, age, crowd) {
    const { c, L, I } = this, s = L.s, q = crowd.find((x) => x.kind === 'npc' && x.n.id === d.npc), x = q?.x ?? L.P.get(d.place).fx, y = (q?.y ?? L.P.get(d.place).fy) - 10 * s, k = smooth(0, 1.2, age) * (1 - smooth(8, 14, age));
    c.save(); c.fillStyle = css([6, 14, 20], 0.62 * k); c.beginPath(); c.rect(0, 0, this.W, this.H); c.moveTo(x + 78 * s, y); c.arc(x, y, 78 * s, 0, 6.2832, true); c.closePath(); c.fill('evenodd');
    const p = new Path2D(); for (const [i, r0] of [46, 78, 116].entries()) { const u = clamp((age - i * 1.1) / 9); if (u <= 0 || u >= 1) continue; const r = r0 * s * (0.55 + u * 0.95), n = 18 + i * 8; for (let j = 0; j < n; j++) { const a = (j / n) * 6.283 + i * 0.2; gouge(p, x + Math.cos(a) * r, y + Math.sin(a) * r, ((r * 6.283) / n) * 0.62, a + Math.PI / 2, 2.6 * s * (1 - u)); } } c.fillStyle = css([238, 240, 228], 0.95 * k); c.fill(p); c.restore();
  }
  flare(d, age, crowd) {
    const { c, L } = this, s = L.s, q = crowd.find((x) => x.kind === 'npc' && x.n.id === d.npc); if (!q) return; const k = smooth(0, 1.5, age) * (1 - smooth(6, 11, age)), p = new Path2D(), x = q.x, y = q.y - 13 * s;
    for (let i = 0; i < 20; i++) { const a = (i / 20) * 6.283, l = (i % 2 ? 9 : 17) * s * (0.5 + k * 0.5); gouge(p, x + Math.cos(a) * (27 * s + l / 2), y + Math.sin(a) * (27 * s + l / 2), l, a, 2.7 * s); } c.fillStyle = css(LAMP, 0.28 * k); c.beginPath(); c.arc(x, y, 25 * s, 0, 7); c.fill(); c.fillStyle = css(this.dark ? LAMP : mix(LAMP, [150, 84, 10], 0.18), k); c.strokeStyle = css(this.I.key, k); c.lineWidth = 2.2 * s; c.lineJoin = 'round'; c.stroke(p); c.fill(p); this.person(q, 0);
  }
  text(str, x, y, size, { font = 'Overlock', weight = 700, ink = null, halo, align = 'center', alpha = 1 } = {}) {
    const { c, I } = this; c.save(); c.globalAlpha = alpha; c.font = `${font === 'Overlock' ? weight : 400} ${size}px '${font}', sans-serif`; c.textAlign = align; const h = halo === undefined ? (this.dark ? mix(I.key, I.land, 0.25) : mix(I.land, I.wall, 0.72)) : halo;
    if (h) { c.strokeStyle = css(h, 0.92); c.lineWidth = size * 0.3; c.lineJoin = 'round'; c.strokeText(str, x, y); } c.fillStyle = css(ink ?? (this.dark ? [238, 234, 212] : [14, 30, 38])); c.fillText(str, x, y); c.restore();
  }
  /** Place names: white-line lettering on an ink tablet above the roof. */
  signs(only = null) {
    const { c, L, I } = this, size = Math.max(9.5, 14.5 * L.s); c.save(); c.font = `400 ${size}px 'Caesar Dressing', sans-serif`; c.textAlign = 'center';
    this.boards ??= {}; const cacheKey = `${this.W}x${this.H}`;
    if (!this.boards[cacheKey] || !this.fontReady) {
      const out = []; for (const a of L.A) { const str = bareName(a.p.name), w = c.measureText(str).width + size * 1.1, h = size * 1.45; let x = clamp(a.x, w / 2 + 4, this.W - w / 2 - 4), top = this.roof(a) - h * 0.5 - 4 * L.s - (a.bridge ? 30 * L.s : 0); out.push({ str, x, y: Math.max(h * 0.7, top), w, h }); }
      this.boards = { [cacheKey]: out }; this.fontReady = document.fonts?.check?.("12px 'Caesar Dressing'") ?? true;
    }
    for (const [i, b] of this.boards[cacheKey].entries()) { if (only && !only.has(L.A[i].id)) continue; const j = ((i * 37) % 5) / 5 - 0.4, { x, y, w, h } = b; c.fillStyle = css(mix(I.key, [12, 28, 36], 0.6)); c.beginPath(); c.moveTo(x - w / 2 - 2, y - h / 2 + j); c.lineTo(x + w / 2 + 1, y - h / 2 - j); c.lineTo(x + w / 2 + 2 + j, y + h / 2); c.lineTo(x - w / 2, y + h / 2 + j); c.fill(); c.fillStyle = css(this.dark ? [226, 224, 200] : [246, 243, 226]); c.fillText(b.str, x, y + size * 0.36); } c.restore();
  }
  /** Top edge of a building near its middle, found by probing the cut silhouette from above. */
  roof(a) { const g = this.print.build.get(a.id), s = this.L.s, cv = (this.probe ??= document.createElement('canvas').getContext('2d')); for (let y = a.y - 125 * s; y < a.y; y += 2) for (let x = a.x - 34 * s; x <= a.x + 34 * s; x += 5 * s) if (cv.isPointInPath(g.sil, x, y)) return y; return a.y; }
  tags(crowd, loop, t, focus) {
    const { L } = this, s = L.s, size = Math.max(9, 12.8 * s), small = s < 0.56, act = loop.turns.flatMap((x) => x.steps).findLast((x) => x.t0 <= t && x.t1 >= t - 1.5), txt = act?.cmd.toLowerCase() ?? '';
    for (const q of crowd) if (q.kind === 'npc') { const nm = this.names.get(q.n.id), involved = txt.includes(nm.toLowerCase()) || focus === q.n.id; if (small && !involved && !(q.death && t < q.death.t + 40)) continue; const y = q.y + size * 0.98; this.text(nm, q.x, y, size, q.death ? { alpha: 0.95 } : {}); if (q.death) { const c = this.c, w = (c.font = `700 ${size}px Overlock`, c.measureText(nm).width); c.strokeStyle = css(this.dark ? [238, 234, 212] : [14, 30, 38]); c.lineWidth = 1.3 * s; c.beginPath(); c.moveTo(q.x - w / 2 - 2, y - size * 0.26); c.lineTo(q.x + w / 2 + 2, y - size * 0.34); c.stroke(); } }
    const me = crowd.find((q) => q.kind === 'me'); if (!me || !act || me.fallen || t >= this.w.end) return;
    const c = this.c, fs = Math.max(11, 15 * s), str = act.cmd.length > 38 ? `${act.cmd.slice(0, 37)}…` : act.cmd; c.save(); c.font = `700 ${fs}px Overlock, sans-serif`; const w = c.measureText(str).width + fs * 1.1, h = fs * 1.55, x = clamp(me.x, w / 2 + 6, this.W - w / 2 - 6), y = me.y - 37 * s * 1.3 - h * 0.95 - (crowd.some((q) => q.kind === 'ghost' && Math.abs(q.x - me.x) < w * 0.6 + 8 && Math.abs(q.y - me.y) < 20 * s) ? 17 * s : 0); c.fillStyle = css([255, 249, 236]); c.beginPath(); c.rect(x - w / 2 - 1.6, y - h / 2 - 1.6, w + 3.2, h + 3.2); c.fill(); c.fillStyle = css(act.ok ? RED : [74, 62, 66]); c.beginPath(); c.rect(x - w / 2, y - h / 2, w, h); c.moveTo(me.x - 4, y + h / 2 - 0.5); c.lineTo(me.x + 4, y + h / 2 - 0.5); c.lineTo(me.x, y + h / 2 + 5); c.fill(); c.fillStyle = css([255, 248, 236]); c.textAlign = 'center'; c.fillText(str, x, y + fs * 0.34); c.restore();
  }
}
