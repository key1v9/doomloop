// A run log plus its world, re-lived minute by minute through the engine.
import { Day } from '../../src/engine/engine.js';
import { clamp } from './util.js';

export const NIGHT = 120; // virtual minutes after midnight used by the interlude: 1440..1560
/** A Day that remembers where everyone was at every minute. */
export class RecDay extends Day {
  constructor(world) { super(world); this.track = new Map(); this.snap(); }
  tick() { super.tick(); this.snap(); }
  note(who, at, doing, alive) { const a = this.track.get(who) ?? this.track.set(who, []).get(who), l = a.at(-1); if (!l || l.at !== at || l.doing !== doing || l.alive !== alive) a.push({ t: this.now, at, doing, alive }); }
  snap() {
    for (const n of this.npc.values()) this.note(n.id, n.at, n.doing, n.alive);
    this.note('player', this.p.at, '', !this.playerDead);
    if (!this.shut) this.shut = [];
    const key = this.w.roads.filter((r) => r.if && !this.test(r.if)).map((r) => `${r.a}|${r.b}`).join(' ');
    if (!this.shut.length || this.shut.at(-1).key !== key) this.shut.push({ t: this.now, key, set: new Set(key ? key.split(' ') : []) });
  }
}
/** Last entry of a time-sorted list with entry.t <= t. */
export const lastAt = (a, t) => { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m].t <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r < 0 ? null : a[r]; };

/** Presence intervals and walking legs per person, with a fixed standing slot per stay. */
function choreograph(world, day) {
  const people = new Map(), all = [];
  for (const [who, tr] of day.track) {
    const legs = day.moves.filter((m) => m.who === who), stays = [];
    for (const e of tr) { const l = stays.at(-1); if (l && l.t1 === null && l.place !== e.at) l.t1 = e.t; if (e.at && (!l || l.t1 !== null)) stays.push({ who, place: e.at, t: e.t, t1: null, slot: 0 }); }
    for (const x of stays) x.t1 ??= world.end + 1;
    people.set(who, { who, legs, stays, tr });
    if (who !== 'player') all.push(...stays.filter((x) => x.t1 > x.t));
  }
  all.sort((a, b) => a.t - b.t || (a.who < b.who ? -1 : 1));
  const busy = {};
  for (const x of all) { const b = (busy[x.place] ??= []); let i = 1; while (b[i] && b[i] > x.t) i++; b[i] = x.t1; x.slot = i; }
  return people;
}

export function parseLog(text) {
  const g = { header: null, loops: [], end: null };
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; } // a live file can end mid-line
    if (e.type === 'header') g.header = e;
    else if (e.type === 'end') g.end = e;
    else if (e.type === 'turn' || e.type === 'night') {
      const l = (g.loops[e.loop - 1] ??= { turns: [], night: null });
      if (e.type === 'night') l.night = e;
      else { if (l.turns.length && e.turn <= l.turns.at(-1).turn) l.turns = []; l.turns.push(e); } // resumed game replays the day
    }
  }
  g.loops = Array.from(g.loops, (l) => l ?? { turns: [], night: null });
  return g;
}

export function relive(world, log) {
  const planned = log.header?.config?.loops ?? world.loops ?? log.loops.length;
  const name = new Map(world.npcs.map((n) => [n.id, n.name]));
  const base = Math.max(0, (log.header?.startLoop ?? 1) - 1), opening = log.header?.initialNotebook ?? ''; // notebook swaps live one late day
  let drift = 0; // first day whose replay disagrees with what the log recorded: the town file has changed since
  const loops = log.loops.slice(base).map((L, i) => {
    const day = new RecDay(world), turns = [];
    for (const [j, T] of L.turns.entries()) { const t0 = day.now, r = day.run(T.commands ?? []); turns.push({ n: T.turn ?? j + 1, think: T.think || '', steps: r.steps, halted: r.halted, t0, t1: day.now, empty: !(T.commands ?? []).length }); if (T.t1 !== undefined && T.t1 !== day.now) drift ||= i + 1; }
    const stopped = day.now, ledger = day.finish(), names = (d) => d.map((x) => `${x.npc}${x.t}`).sort().join();
    if (L.night?.ledger?.dead && names(L.night.ledger.dead) !== names(ledger.dead)) drift ||= i + 1;
    if (!base && log.end?.curve?.[i] !== undefined && Math.abs(log.end.curve[i] - ledger.score) > 0.01) drift ||= i + 1;
    return { k: i + 1, day, ledger, turns, stopped, people: choreograph(world, day), notebook: L.night?.notebook ?? null, before: '', open: !L.night && log.end?.status !== 'done' }; // an open day has no midnight: nothing after `stopped` happened
  });
  loops.forEach((l, i) => {
    l.before = loops[i - 1]?.notebook ?? opening;
    l.deaths = l.ledger.dead.filter((d) => !l.open || d.t <= l.stopped).map((d) => ({ ...d }));
    // Souls who died in an earlier life and are still standing at that hour in this one.
    l.spared = [];
    for (const n of world.npcs) {
      const prev = loops.slice(0, i).reverse().find((p) => p.deaths.some((d) => d.npc === n.id)); if (!prev) continue;
      const d = prev.deaths.find((x) => x.npc === n.id), mine = l.deaths.find((x) => x.npc === n.id);
      if ((!mine || mine.t > d.t + 1) && (!l.open || d.t < l.stopped)) l.spared.push({ npc: n.id, name: n.name, role: n.role, t: Math.min(d.t + 1, world.end - 1), fresh: prev.k === l.k - 1, since: prev.k, cause: d.cause });
    }
    l.spared.sort((a, b) => a.t - b.t);
    l.events = l.day.log.filter((e) => e.kind === 'event' && (!l.open || e.t <= l.stopped));
    l.gone = l.day.log.find((e) => e.kind === 'playerdeath') ?? null;
    l.final = l.k + base === planned;
  });
  const second = [...new Set(loops.flatMap((l) => l.deaths.map((d) => d.npc)))].filter((id) => !world.souls.includes(id));
  return { world, log, loops, planned, base, name, second, drift, label: (log.header?.model?.label ?? log.header?.model?.spec ?? 'unknown') + inherited(log.header?.swap?.author), spec: log.header?.model?.spec ?? '', done: !!log.end, status: log.end?.status ?? 'live' };
}

/** Wall-clock pacing: how many seconds each minute deserves. Slow at deaths, brisk when nothing happens. */
export function pace(loop, world) {
  const out = [0], beats = [...loop.deaths.map((d) => [d.t, 3]), ...loop.spared.filter((d) => d.fresh).map((d) => [d.t, 2])];
  const acts = loop.turns.map((x) => x.t0);
  for (let m = world.start; m < world.end; m++) {
    let v = 1 / 13; // seconds per minute at 1x
    if (!acts.some((a) => m >= a - 3 && m < a + 26) && m > world.start + 10) v = 1 / 30;
    for (const [t, k] of beats) if (m >= t - 1 && m < t + 12) v = Math.max(v, k / 13);
    out.push(out.at(-1) + v);
  }
  if (loop.open) return out.slice(0, Math.max(2, loop.stopped - world.start + 1));
  const quiet = loop.notebook ? 13 : loop.final ? 9 : 5; for (let m = 0; m < NIGHT; m++) out.push(out.at(-1) + quiet / NIGHT);
  return out;
}
export function minuteAt(table, sec, start) { let lo = 0, hi = table.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (table[m] <= sec) lo = m; else hi = m - 1; } return start + Math.min(table.length - 1, lo + clamp((sec - table[lo]) / ((table[lo + 1] ?? table[lo] + 1) - table[lo]))); }

/** Whose notebook a swap game was given. */
function inherited(author) { return !author ? '' : author === 'blank' ? ', blank notebook' : `, notebook by ${author.replace(/^[^:]*:|@.*$/g, '')}`; }
