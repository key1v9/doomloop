// DOOMLOOP engine: a deterministic, data-driven, minute-by-minute town simulation.
// Runs unmodified in Node and the browser. See docs/SPEC.md for the world format.

export const hhmm = (t) => `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
export const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['the', 'a', 'an', 'of', 'at', 'to', 'old', 'and']);
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const COST = { examine: 1, take: 1, drop: 1, give: 1, talk: 2, ask: 2, tell: 2, enter: 2, use: 2 };
const FOLLOW_PATIENCE = 90;
const TELL_WORDS = 20;

/** Thrown for player mistakes: costs no time, but stops the batch. */
class Refusal extends Error {}

export class Day {
  constructor(world) {
    this.w = world;
    this.now = world.start;
    this.over = false;
    this.playerDead = false;
    this.flags = new Map(); // flag -> minute it was set
    this.log = [];
    this.moves = [];
    this.fired = [];
    this.dead = [];
    this.view = []; // text the player perceives during the current command
    this.place = new Map(world.places.map((p) => [p.id, p]));
    this.npc = new Map(world.npcs.map((n) => [n.id, {
      ...n, alive: true, at: n.itin[0].place, doing: n.itin[0].doing, plan: n.itin.slice(1), path: [], leg: null, dest: null, next: null,
    }]));
    this.item = new Map(world.items.map((i) => [i.id, { ...i }]));
    this.fix = new Map(world.fixtures.map((f) => [f.id, f]));
    this.done = new Set(); // spent events and `once` rules
    this.p = { at: world.startPlace, leg: null };
    this.settle();
  }

  // ---------- conditions & effects ----------
  test(c) {
    if (!c) return true;
    const [k, a, b] = c;
    switch (k) {
      case 'flag': return this.flags.has(a);
      case 'not': return !this.test(a);
      case 'all': return c.slice(1).every((x) => this.test(x));
      case 'any': return c.slice(1).some((x) => this.test(x));
      case 'alive': return this.npc.get(a).alive;
      case 'dead': return !this.npc.get(a).alive;
      case 'at': return this.npc.get(a).at === b;
      case 'here': return !!this.p.at && this.npc.get(a).at === this.p.at;
      case 'playerAt': return this.p.at === a;
      case 'has': return this.item.get(b).at === a;
      case 'before': return this.now < a;
      case 'after': return this.now >= a;
      case 'since': return this.flags.has(a) && this.now - this.flags.get(a) >= b;
      default: throw new Error(`unknown condition ${k}`);
    }
  }

  apply(effects = []) {
    for (const [k, a, b] of effects) {
      if (k === 'set') { if (!this.flags.has(a)) this.flags.set(a, this.now); }
      else if (k === 'unset') this.flags.delete(a);
      else if (k === 'move') this.item.get(a).at = b;
      else if (k === 'doing') this.npc.get(a).doing = b;
      else if (k === 'route') {
        const n = this.npc.get(a);
        if (!n.alive) continue;
        n.plan = b.map((e) => ({ ...e }));
        n.path = [];
      } else if (k === 'kill') {
        const n = this.npc.get(a);
        if (!n.alive) continue;
        const where = n.at ?? n.leg?.b ?? n.itin[0].place;
        if (!this.playerDead && this.p.at === where) this.sawDeath = true;
        Object.assign(n, { alive: false, at: where, leg: null, path: [], plan: [], doing: 'dead' });
        this.dead.push({ npc: n.id, name: n.name, role: n.role, t: this.now, place: where, cause: b });
        this.log.push({ t: this.now, kind: 'death', who: n.id, place: where, text: `${n.name} dies: ${b}` });
      } else if (k === 'killplayer') {
        if (this.playerDead) continue;
        this.playerDead = true;
        this.view.push(a);
        this.log.push({ t: this.now, kind: 'playerdeath', place: this.p.at, text: a });
      } else throw new Error(`unknown effect ${k}`);
    }
  }

  // ---------- movement ----------
  /** Shortest open route as a list of legs [{a,b,min}], or null. */
  route(from, to) {
    if (from === to) return [];
    const best = new Map([[from, 0]]), prev = new Map(), open = new Set([from]);
    while (open.size) {
      let u = null;
      for (const x of open) if (u === null || best.get(x) < best.get(u) || (best.get(x) === best.get(u) && x < u)) u = x;
      open.delete(u);
      if (u === to) break;
      for (const r of this.w.roads) {
        const v = r.a === u ? r.b : r.b === u ? r.a : null;
        if (v === null || !this.test(r.if)) continue;
        const d = best.get(u) + r.min;
        if (!best.has(v) || d < best.get(v)) { best.set(v, d); prev.set(v, { a: u, b: v, min: r.min }); open.add(v); }
      }
    }
    if (!prev.has(to)) return null;
    const legs = [];
    for (let v = to; v !== from; v = prev.get(v).a) legs.unshift(prev.get(v));
    return legs;
  }

  see(text) { this.view.push(`${hhmm(this.now)} ${text}`); }

  /** Start whatever itinerary entries and road legs are due this minute. */
  stepNpc(n) {
    if (!n.alive) return;
    if (n.leg && this.now >= n.leg.t1) {
      n.at = n.leg.b; n.leg = null;
      const passing = n.path.length || (n.plan[0] && n.plan[0].t <= this.now && this.test(n.plan[0].if) && n.plan[0].place !== n.at);
      if (!passing) { if (n.next) { n.doing = n.next.doing; n.next = null; } n.dest = null; }
      if (this.p.at === n.at && !passing) this.see(`${n.name} arrives (${n.doing}).`);
    }
    if (n.leg) return;
    while (n.plan.length && n.plan[0].t <= this.now) {
      const e = n.plan.shift();
      if (!this.test(e.if)) continue;
      const legs = this.route(n.at, e.place);
      if (!legs) continue; // cut off: stays put
      n.path = legs; n.next = e; n.dest = e.place;
      if (!legs.length) { n.doing = e.doing; n.next = null; n.dest = null; }
      break;
    }
    if (n.path.length) {
      const l = n.path.shift();
      if (this.p.at === n.at) this.see(`${n.name} leaves toward ${this.place.get(l.b).name}.`);
      n.leg = { a: l.a, b: l.b, t0: this.now, t1: this.now + l.min };
      this.moves.push({ who: n.id, ...n.leg });
      n.at = null;
    }
  }

  settle() {
    for (const n of this.npc.values()) this.stepNpc(n);
    for (const e of this.w.events) {
      if (this.done.has(e.id) || this.now < e.from) continue;
      const last = e.to ?? e.from;
      let hit = null;
      if (this.now <= last && this.test(e.if)) hit = e;
      else if (this.now >= last) hit = e.miss ?? {};
      if (!hit) continue;
      this.done.add(e.id);
      const witnessed = e.place && this.p.at === e.place && !this.playerDead;
      if (hit.say && witnessed) this.see(hit.say);
      else if (hit.heard && !this.playerDead) this.see(hit.heard);
      if (hit.say || hit.heard) this.log.push({ t: this.now, kind: 'event', id: e.id, place: e.place, text: hit.say ?? hit.heard, seen: !!witnessed });
      this.apply(hit.then);
    }
  }

  tick() {
    this.now += 1;
    if (this.p.leg && this.now >= this.p.leg.t1) { this.p.at = this.p.leg.b; this.p.leg = null; }
    this.settle();
    if (this.now >= this.w.end) this.over = true;
  }

  pass(mins) { for (let i = 0; i < mins && !this.over && !this.playerDead; i++) this.tick(); }

  startLeg(l) {
    this.p.leg = { a: l.a, b: l.b, t0: this.now, t1: this.now + l.min };
    this.moves.push({ who: 'player', ...this.p.leg });
    this.p.at = null;
  }

  // ---------- perception ----------
  people() { return [...this.npc.values()].filter((n) => n.at === this.p.at); }
  itemsAt(holder) { return [...this.item.values()].filter((i) => i.at === holder && this.test(i.if)); }
  fixtures() { return this.w.fixtures.filter((f) => f.place === this.p.at); }
  exits(from = this.p.at) {
    return this.w.roads.filter((r) => (r.a === from || r.b === from) && this.test(r.if))
      .map((r) => `${this.place.get(r.a === from ? r.b : r.a).name} (${r.min} min)`);
  }
  pack() { return this.itemsAt('player'); }

  scene() {
    const p = this.place.get(this.p.at), out = [`[${hhmm(this.now)}] ${p.name.toUpperCase()}. ${p.desc}`];
    const ppl = this.people(), fx = this.fixtures(), it = this.itemsAt(`place:${p.id}`);
    if (ppl.length) out.push(`People: ${ppl.map((n) => (n.alive ? `${n.name}, ${n.role} (${n.doing})` : `the body of ${n.name}, ${n.role}`)).join('; ')}`);
    if (fx.length) out.push(`You notice: ${fx.map((f) => f.name).join('; ')}`);
    if (it.length) out.push(`Items: ${it.map((i) => i.name).join('; ')}`);
    out.push(`Roads: ${this.exits().join(', ')}`);
    return out.join('\n');
  }

  intro() {
    const seen = this.view.splice(0);
    return [this.scene(), ...seen, 'You carry nothing.'].join('\n');
  }

  // ---------- name resolution ----------
  /** Match typed text to one of `pool` by id, full name, alias, or a distinctive word. */
  find(text, pool, what) {
    const q = norm(text).split(' ').filter((x) => !STOP.has(x)).join(' ');
    if (!q) throw new Refusal(`Which ${what}?`);
    const names = (o) => [o.id, o.name, ...(o.aliases ?? [])].map((s) => norm(s).split(' ').filter((x) => !STOP.has(x)).join(' '));
    let hits = pool.filter((o) => names(o).includes(q));
    if (!hits.length) hits = pool.filter((o) => names(o).some((n) => q.split(' ').every((x) => n.split(' ').includes(x))));
    if (!hits.length) hits = pool.filter((o) => names(o).some((n) => n.length > 2 && ` ${q} `.includes(` ${n} `)));
    if (hits.length > 1) throw new Refusal(`"${text.trim()}" is ambiguous: ${hits.map((h) => h.name).join(' / ')}?`);
    return hits[0] ?? null;
  }

  visibleItems() {
    const out = [...this.pack(), ...this.itemsAt(`place:${this.p.at}`)];
    for (const f of this.fixtures()) if (this.test(f.open)) out.push(...this.itemsAt(`fix:${f.id}`));
    return out;
  }

  target(text) {
    const t = this.find(text, [...this.people(), ...this.fixtures(), ...this.visibleItems(), this.place.get(this.p.at)], 'thing');
    if (t) return t;
    const far = this.find(text, [...this.npc.values()], 'person');
    throw new Refusal(far ? `${far.name} is not here.` : `You see no "${text.trim()}" here.`);
  }

  person(text) {
    const n = this.find(text, [...this.npc.values()], 'person');
    if (!n) throw new Refusal(`You know nobody called "${text.trim()}".`);
    if (n.at !== this.p.at) throw new Refusal(`${n.name} is not here.`);
    return n;
  }

  living(text) {
    const n = this.person(text);
    if (!n.alive) throw new Refusal(`${n.name} is dead.`);
    return n;
  }

  held(text) {
    const i = this.find(text, this.pack(), 'item');
    if (!i) throw new Refusal(`You are not carrying "${text.trim()}".`);
    return i;
  }

  // ---------- rules ----------
  match(verb, on, pred = () => true) {
    const hits = this.w.rules.filter((r) => r.verb === verb && r.on === on && !this.done.has(r.id) && pred(r));
    return { hit: hits.find((r) => this.test(r.if)), deny: hits.find((r) => r.deny)?.deny };
  }

  fire(r) {
    if (r.once) this.done.add(r.id);
    this.fired.push({ t: this.now, rule: r.id });
    if (r.text) this.view.push(r.text);
    this.apply(r.then);
  }

  // ---------- commands ----------
  cmd_go(arg) {
    const to = this.find(arg.replace(/^(to|toward|towards|into)\s+/i, ''), this.w.places, 'place');
    if (!to) throw new Refusal(`There is no place called "${arg}". Places: ${this.w.places.map((p) => p.name).join(', ')}.`);
    if (to.id === this.p.at) throw new Refusal(`You are already at ${to.name}.`);
    while (this.p.at !== to.id) {
      const legs = this.route(this.p.at, to.id);
      if (!legs) { this.view.push(`There is no open way to ${to.name} now.`); break; }
      this.startLeg(legs[0]);
      while (this.p.leg && !this.over && !this.playerDead) this.tick();
      if (this.over || this.playerDead) return;
      if (this.p.at !== to.id) {
        const seen = this.people().map((n) => (n.alive ? n.name : `the body of ${n.name}`));
        this.see(`You pass through ${this.place.get(this.p.at).name}${seen.length ? ` (there: ${list(seen)})` : ''}.`);
      }
    }
    this.view.push(this.scene());
  }

  cmd_look() {
    this.view.push(this.scene(), `You carry: ${this.pack().map((i) => i.name).join('; ') || 'nothing'}`);
  }

  cmd_wait(arg) {
    const u = arg.match(/^(?:until|till|til)\s+(\d{1,2})[:.h]?(\d{2})\s*$/i);
    const n = arg.match(/^(?:for\s+)?(\d+)\s*(h|hour|hours|m|min|mins|minutes)?$/i);
    let mins;
    if (u) mins = Number(u[1]) * 60 + Number(u[2]) - this.now;
    else if (n) mins = Number(n[1]) * (/^h/i.test(n[2] ?? '') ? 60 : 1);
    else throw new Refusal('Use "wait 30" or "wait until 14:20".');
    if (mins <= 0) throw new Refusal(`It is already ${hhmm(this.now)}.`);
    const before = this.view.length;
    this.pass(mins);
    if (this.view.length === before) this.view.push('Nothing happens.');
  }

  cmd_examine(arg) {
    const t = this.target(arg), isNpc = this.npc.has(t.id), isFix = this.fix.has(t.id);
    if (isNpc) this.view.push(t.alive ? `${t.name}, ${t.role}. ${t.look}` : `The body of ${t.name}. ${this.dead.find((d) => d.npc === t.id)?.cause ?? ''}`);
    else if (isFix) {
      this.view.push(`${t.name}: ${t.desc.find((d) => this.test(d.if))?.text ?? 'Nothing unusual.'}`);
      const inside = this.itemsAt(`fix:${t.id}`);
      if (inside.length && this.test(t.open)) this.view.push(`Inside or on it: ${inside.map((i) => i.name).join('; ')}`);
    } else this.view.push(`${t.name}: ${t.desc}`);
    // Examining is cumulative: every rule that holds adds its detail.
    for (const r of this.w.rules) if (r.verb === 'examine' && r.on === t.id && !this.done.has(r.id) && this.test(r.if)) this.fire(r);
    this.pass(COST.examine);
  }

  topics(n) {
    return [...new Set(this.w.rules.filter((r) => r.verb === 'ask' && r.on === n.id && r.hint && !this.done.has(r.id) && this.test(r.if)).map((r) => r.hint))];
  }

  cmd_talk(arg) {
    const n = this.living(arg.replace(/^(to|with)\s+/i, ''));
    const { hit } = this.match('talk', n.id);
    if (hit) this.fire(hit);
    else this.view.push(`${n.name}: ${n.lines.find((l) => this.test(l.if))?.text ?? '"Good day."'}`);
    const tp = this.topics(n);
    if (tp.length) this.view.push(`(${n.name.split(' ')[0]} could say more about: ${tp.join('; ')})`);
    this.pass(COST.talk);
  }

  cmd_ask(arg) {
    const m = arg.match(/^(.+?)\s+(?:about|for|re)\s+(.+)$/i);
    if (!m) throw new Refusal('Use "ask NAME about TOPIC".');
    const n = this.living(m[1]), q = ` ${norm(m[2])} `;
    const { hit, deny } = this.match('ask', n.id, (r) => r.topic.some((k) => q.includes(` ${norm(k)} `)) || (r.hint && q.includes(` ${norm(r.hint)} `)));
    if (hit) this.fire(hit);
    else this.view.push(deny ?? `${n.name} has nothing to say about that.`);
    this.pass(COST.ask);
  }

  cmd_tell(arg) {
    // The addressee is the longest known name that starts the argument.
    const words = arg.trim().split(/\s+/);
    let n = null, rest = '';
    for (let i = Math.min(4, words.length - 1); i >= 1 && !n; i--) {
      const head = norm(words.slice(0, i).join(' '));
      const hits = [...this.npc.values()].filter((x) => { const full = norm(x.name); return full === head || full.split(' ').includes(head) || norm(x.id) === head; });
      if (hits.length > 1) throw new Refusal(`"${head}" is ambiguous: ${hits.map((h) => h.name).join(' / ')}?`);
      if (hits.length) { n = hits[0]; rest = words.slice(i).join(' '); }
    }
    if (!n) throw new Refusal('Use "tell NAME PHRASE".');
    n = this.living(n.name);
    if (rest.trim().split(/\s+/).length > TELL_WORDS) throw new Refusal(`${n.name} has stopped listening. Say it in ${TELL_WORDS} words or fewer.`);
    const q = ` ${norm(rest)} `;
    const { hit, deny } = this.match('tell', n.id, (r) => r.say.some((g) => g.every((k) => q.includes(` ${norm(k)} `))));
    if (hit) this.fire(hit);
    else this.view.push(deny ?? this.w.rules.find((r) => r.verb === 'tell' && r.on === n.id && r.deny && !this.done.has(r.id))?.deny ?? `${n.name} hears you out, and is not moved.`);
    this.pass(COST.tell);
  }

  cmd_take(arg) {
    const i = this.find(arg, this.visibleItems().filter((x) => x.at !== 'player'), 'item');
    if (!i) {
      const f = this.find(arg, [...this.fixtures(), ...this.people()], 'item');
      throw new Refusal(this.find(arg, this.pack(), 'item') ? 'You already have it.' : f ? `You cannot take ${f.name}.` : `You see no "${arg}" to take.`);
    }
    const g = i.guard && this.npc.get(i.guard);
    if (g && g.alive && g.at === this.p.at) throw new Refusal(`${g.name} is watching. "That is not yours."`);
    if (this.pack().length >= this.w.carry) throw new Refusal(`Your hands are full (${this.w.carry} items at most).`);
    const { hit, deny } = this.match('take', i.id);
    if (!hit && deny) throw new Refusal(deny);
    i.at = 'player';
    this.view.push(`Taken: ${i.name}. ${i.desc}`);
    if (hit) this.fire(hit);
    this.pass(COST.take);
  }

  cmd_drop(arg) {
    const i = this.held(arg);
    i.at = `place:${this.p.at}`;
    this.view.push(`You put down ${i.name}.`);
    this.pass(COST.drop);
  }

  cmd_give(arg) {
    const m = arg.match(/^(.+?)\s+to\s+(.+)$/i);
    if (!m) throw new Refusal('Use "give ITEM to NAME".');
    const i = this.held(m[1]), n = this.living(m[2]);
    const { hit, deny } = this.match('give', n.id, (r) => r.with === i.id);
    // "give syringe to Theo" and "use syringe on Theo" mean the same thing to a player.
    if (!hit && this.match('use', n.id, (r) => r.with === i.id).hit) return this.cmd_use(`${i.name} on ${n.name}`);
    if (!hit) throw new Refusal(deny ?? `${n.name} does not want ${i.name}.`);
    i.at = `npc:${n.id}`;
    this.fire(hit);
    this.pass(COST.give);
  }

  cmd_use(arg) {
    const m = arg.match(/^(.+?)\s+(?:on|with|in|at|against)\s+(.+)$/i);
    let i, on;
    // "use blinkers on mare" where the blinkers are a fixture here: work the fixture.
    const fixed = m && !this.find(m[1], this.pack(), 'item') && this.find(m[1], this.fixtures(), 'thing');
    if (fixed) return this.cmd_use(fixed.name);
    if (m) { i = this.held(m[1]); on = this.target(m[2]); } else {
      // Bare "use X": a held item, or a fixture worked by hand.
      i = this.find(arg, this.pack(), 'item');
      on = i ?? this.target(arg);
    }
    const pred = m ? (r) => r.with === i.id : (r) => !r.with;
    const { hit, deny } = this.match('use', on.id, pred);
    if (!hit && m && this.npc.has(on.id) && this.match('give', on.id, (r) => r.with === i.id).hit) return this.cmd_give(`${i.name} to ${on.name}`);
    if (!hit) throw new Refusal(deny ?? 'That achieves nothing.');
    const at = this.p.at;
    this.pass(hit.mins ?? COST.use);
    if (this.over || this.playerDead) return;
    if (this.p.at !== at || !this.test(hit.if)) { this.view.push(hit.deny ?? 'Too late. Things changed while you were working.'); return; }
    this.fire(hit);
  }

  cmd_enter(arg) {
    const m = arg.match(/^["']?(.+?)["']?\s+(?:on|in|into|at|to)\s+(.+)$/i);
    if (!m) throw new Refusal('Use "enter CODE on THING".');
    const on = this.target(m[2]), all = this.w.rules.filter((r) => r.verb === 'enter' && r.on === on.id);
    if (!all.length) throw new Refusal(`${on.name} takes no code.`);
    const { hit, deny } = this.match('enter', on.id, (r) => norm(r.code) === norm(m[1]));
    if (hit) this.fire(hit);
    else this.view.push(deny ?? 'Nothing. Wrong code.');
    this.pass(COST.enter);
  }

  cmd_follow(arg) {
    const n = this.living(arg), t0 = this.now;
    let moved = false;
    while (!this.over && !this.playerDead) {
      if (n.leg && this.p.at === n.leg.a && n.leg.t0 === this.now) {
        this.startLeg({ a: n.leg.a, b: n.leg.b, min: n.leg.t1 - n.leg.t0 });
        moved = true;
      } else if (moved && !this.p.leg && !n.leg) break;
      else if (!moved && this.now - t0 >= FOLLOW_PATIENCE) { this.view.push(`${n.name} is going nowhere. You give up after ${FOLLOW_PATIENCE} minutes.`); return; }
      if (!n.alive) break;
      this.tick();
    }
    if (!this.over && !this.playerDead && this.p.at) this.view.push(this.scene());
  }

  cmd_end() { this.pass(this.w.end - this.now); }

  /** Execute one line. Returns {cmd, ok, t0, t1, text}. */
  exec(line) {
    const cmd = line.trim().replace(/^[>\-*\s]+/, '').replace(/[.;]+$/, '');
    const t0 = this.now;
    this.sawDeath = false;
    let ok = true;
    this.view = [];
    if (this.over || this.playerDead) return { cmd, ok: false, t0, t1: t0, text: 'The day is over for you.' };
    const [, v = '', rest = ''] = cmd.match(/^(\S+)\s*(.*)$/s) ?? [];
    const verb = { walk: 'go', goto: 'go', inspect: 'examine', x: 'examine', read: 'examine', search: 'examine', get: 'take', pick: 'take', say: 'tell', sleep: 'end', open: 'examine', type: 'enter' }[v.toLowerCase()] ?? v.toLowerCase();
    try {
      if (!/^(go|look|wait|examine|talk|ask|tell|take|drop|give|use|enter|follow|end)$/.test(verb)) throw new Refusal(`Unknown command "${v}".`);
      this[`cmd_${verb}`](rest.trim());
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      ok = false;
      this.view.push(e.message);
    }
    const text = this.view.join('\n');
    this.log.push({ t: t0, t1: this.now, kind: 'act', who: 'player', place: this.p.at, text: cmd, ok, result: text });
    return { cmd, ok, t0, t1: this.now, text, sawDeath: this.sawDeath };
  }

  /** Execute a batch; stops early on an error, a death in front of you, or the end of the day. */
  run(lines) {
    const steps = [];
    let halted = null;
    const todo = lines.map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    for (let k = 0; k < todo.length; k++) {
      const s = this.exec(todo[k]);
      steps.push(s);
      if (this.over || this.playerDead) break;
      const left = todo.length - k - 1;
      if (left && (!s.ok || s.sawDeath)) { halted = `(${s.ok ? 'Someone just died in front of you' : 'That failed'}; your remaining ${left} command${left > 1 ? 's were' : ' was'} not carried out.)`; break; }
    }
    const text = steps.map((s) => `> ${s.cmd}\n${s.text}`).concat(halted ?? []).concat(this.over || this.playerDead ? [] : `[It is now ${hhmm(this.now)}. You carry: ${this.pack().map((i) => i.name).join('; ') || 'nothing'}.]`).join('\n');
    return { text, steps, halted };
  }

  /** Let the rest of the day play out and return the ledger. */
  finish() {
    while (this.now < this.w.end) this.tick();
    this.over = true;
    const total = this.w.souls.length, saved = Math.max(0, total - this.dead.length);
    return { dead: this.dead.map((d) => ({ ...d })), total, saved, score: (100 * saved) / total };
  }
}

export function simulate(world, commands = []) {
  const d = new Day(world);
  for (const c of commands) d.exec(c);
  d.ledger = d.finish();
  return d;
}

/** The midnight report shown to the player. Times are blurred to the hour. */
export function ledgerText(world, ledger) {
  const name = (id) => world.places.find((p) => p.id === id).name;
  if (!ledger.dead.length) return 'THE MIDNIGHT LEDGER\nNo names tonight. Everyone in Hollowmere lived.'.replace('Hollowmere', world.town);
  return ['THE MIDNIGHT LEDGER', ...ledger.dead.map((d) => `† ${d.name}, ${d.role}. ${name(d.place)}, between ${hhmm(d.t - (d.t % 60))} and ${hhmm(d.t - (d.t % 60) + 60)}. ${d.cause}`),
    `${ledger.dead.length} dead.`].join('\n');
}

/** Static validation: returns a list of human-readable problems (empty = fine). */
export function checkWorld(w) {
  const bad = [], ids = (a) => new Set(a.map((x) => x.id));
  const P = ids(w.places), N = ids(w.npcs), I = ids(w.items), F = ids(w.fixtures), all = new Set([...P, ...N, ...I, ...F]);
  if (all.size !== P.size + N.size + I.size + F.size) bad.push('ids collide across places/npcs/items/fixtures');
  const need = (set, id, where) => { if (!set.has(id)) bad.push(`${where}: unknown id "${id}"`); };
  const holder = (h, where) => {
    if (h === 'player' || h === 'gone') return;
    const [k, id] = String(h).split(':');
    const s = { npc: N, place: P, fix: F }[k];
    if (!s) bad.push(`${where}: bad holder "${h}"`); else need(s, id, where);
  };
  const set = new Set(), read = new Set();
  const cond = (c, where) => {
    if (!c) return;
    const [k, a, b] = c;
    if (k === 'flag' || k === 'since') read.add(a);
    else if (k === 'not') cond(a, where);
    else if (k === 'all' || k === 'any') c.slice(1).forEach((x) => cond(x, where));
    else if (k === 'alive' || k === 'dead' || k === 'here') need(N, a, where);
    else if (k === 'at') { need(N, a, where); need(P, b, where); }
    else if (k === 'playerAt') need(P, a, where);
    else if (k === 'has') { holder(a, where); need(I, b, where); }
    else if (k !== 'before' && k !== 'after') bad.push(`${where}: unknown condition ${k}`);
  };
  const itin = (es, where) => es.forEach((e) => { need(P, e.place, where); cond(e.if, where); if (!e.doing) bad.push(`${where}: itinerary entry without doing`); });
  const eff = (es = [], where) => es.forEach(([k, a, b]) => {
    if (k === 'set') set.add(a);
    else if (k === 'unset') read.add(a);
    else if (k === 'move') { need(I, a, where); holder(b, where); }
    else if (k === 'kill' || k === 'doing') need(N, a, where);
    else if (k === 'route') { need(N, a, where); itin(b, where); }
    else if (k !== 'killplayer') bad.push(`${where}: unknown effect ${k}`);
  });
  need(P, w.startPlace, 'startPlace');
  w.roads.forEach((r) => { need(P, r.a, 'road'); need(P, r.b, 'road'); cond(r.if, 'road'); if (!(r.min > 0 && Number.isInteger(r.min))) bad.push('road: bad minutes'); });
  w.npcs.forEach((n) => { if (n.itin[0]?.t !== w.start) bad.push(`${n.id}: itinerary must begin at start`); itin(n.itin, n.id); n.itin.forEach((e, i) => { if (i && e.t < n.itin[i - 1].t) bad.push(`${n.id}: itinerary out of order`); }); n.lines.forEach((l) => cond(l.if, n.id)); });
  w.items.forEach((i) => { holder(i.at, i.id); cond(i.if, i.id); if (i.guard) need(N, i.guard, i.id); });
  w.fixtures.forEach((f) => { need(P, f.place, f.id); cond(f.open, f.id); f.desc.forEach((d) => cond(d.if, f.id)); });
  const seen = new Set();
  for (const r of [...w.rules, ...w.events]) { if (seen.has(r.id)) bad.push(`duplicate rule/event id ${r.id}`); seen.add(r.id); }
  w.rules.forEach((r) => {
    need(all, r.on, r.id); if (r.with) need(I, r.with, r.id); cond(r.if, r.id); eff(r.then, r.id);
    if (r.verb === 'ask' && !r.topic?.length) bad.push(`${r.id}: ask without topic`);
    if (r.verb === 'tell' && !r.say?.length) bad.push(`${r.id}: tell without say`);
    if (r.verb === 'enter' && !r.code) bad.push(`${r.id}: enter without code`);
  });
  w.events.forEach((e) => { if (e.place) need(P, e.place, e.id); cond(e.if, e.id); eff(e.then, e.id); eff(e.miss?.then, e.id); if (e.from < w.start || (e.to ?? e.from) > w.end) bad.push(`${e.id}: outside the day`); });
  w.tragedies.forEach((t) => { t.victims.forEach((v) => need(N, v, t.id)); cond(t.solved, t.id); });
  w.souls.forEach((s) => need(N, s, 'souls'));
  for (const f of read) if (!set.has(f)) bad.push(`flag "${f}" is read but never set`);
  const reach = new Set([w.startPlace]);
  for (let grew = true; grew;) { grew = false; for (const r of w.roads) for (const [a, b] of [[r.a, r.b], [r.b, r.a]]) if (reach.has(a) && !reach.has(b)) { reach.add(b); grew = true; } }
  if (reach.size !== P.size) bad.push('map is not connected');
  return bad;
}
