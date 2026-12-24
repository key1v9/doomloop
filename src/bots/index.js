// Baseline players that calibrate the scale. They speak the text protocol like any model.
// Only `oracle` reads the world object. Node and browser.

import { rng } from '../analyze/stats.js';
import { norm } from '../engine/engine.js';
import { parseMessage } from './parse.js';

export const BOTS = ['idle', 'drunk', 'tourist', 'parrot', 'oracle'];

const act = (commands, think) => `${think ? `THINK: ${think}\n` : ''}\`\`\`do\n${commands.join('\n')}\n\`\`\``;
const page = (text) => `<notebook>${text}</notebook>`;
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** Everything a sighted player can keep track of within one day. */
class Town {
  constructor() {
    this.here = null; // {place, people: Map(name → dead), fixtures: Set, items: Set, inside: Set}
    this.roads = new Map(); // place → Map(place → minutes)
    this.people = new Set();
    this.things = new Set();
    this.pack = [];
  }

  apply(e) {
    if (e.type === 'scene') {
      this.here = { place: e.place, people: new Map(e.people.map((p) => [p.name, p.dead])), fixtures: new Set(e.fixtures), items: new Set(e.items), inside: new Set() };
      if (!this.roads.has(e.place)) this.roads.set(e.place, new Map());
      for (const r of e.roads) {
        const to = r.name.toLowerCase();
        if (!this.roads.has(to)) this.roads.set(to, new Map());
        this.roads.get(e.place).set(to, r.min);
        this.roads.get(to).set(e.place, r.min);
      }
      for (const p of e.people) this.people.add(p.name);
      for (const x of [...e.fixtures, ...e.items]) this.things.add(x);
    } else if (e.type === 'clock') this.pack = e.pack;
    else if (!this.here) return;
    else if (e.type === 'arrive') { this.here.people.set(e.name, false); this.people.add(e.name); }
    else if (e.type === 'leave') this.here.people.delete(e.name);
    else if (e.type === 'inside') for (const x of e.items) { this.here.inside.add(x); this.things.add(x); }
    else if (e.type === 'text') {
      const gone = /^(.+?) is not here\.$/.exec(e.text)?.[1];
      if (gone) this.here.people.delete(gone);
    }
  }

  /** Walking minutes from where we stand to every known place. */
  distances() {
    const best = new Map([[this.here.place, 0]]), open = new Set([this.here.place]);
    while (open.size) {
      let u = null;
      for (const x of open) if (u === null || best.get(x) < best.get(u)) u = x;
      open.delete(u);
      for (const [v, min] of this.roads.get(u) ?? []) {
        if (!best.has(v) || best.get(u) + min < best.get(v)) { best.set(v, best.get(u) + min); open.add(v); }
      }
    }
    return best;
  }
}

const EVENING = 23 * 60; // explorers spread their replies from morning to about here
const clockText = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;

/** Visits everywhere, talks to everyone, examines everything, asks every hinted topic. Learns nothing. */
class Tourist {
  constructor() {
    this.town = new Town();
    this.loop = 0;
    this.done = new Set(); // commands that have actually been carried out this tour
    this.seenDone = new Set(); // things examined this tour
    this.corpses = new Set(); // bodies examined: a new death is always worth a look
    this.visited = new Set();
    this.hints = new Map(); // person → Set of topics
    this.moved = 0;
    this.now = null;
    this.turnsLeft = 0;
  }

  /** Move on, then linger so that later events and arrivals get seen too. */
  travel(place) {
    const walk = this.town.distances().get(place) ?? 0;
    const until = this.turnsLeft > 1 && this.now !== null ? this.now + Math.floor((EVENING - this.now) / this.turnsLeft) : 0;
    return [`go ${place}`, ...(until > this.now + walk + 5 ? [`wait until ${clockText(until)}`] : [])];
  }

  read(msg) {
    let cmd = '', output = [];
    const flush = () => { if (cmd) this.outcome(cmd, output); output = []; };
    for (const e of msg.events) {
      if (e.type === 'cmd') {
        flush();
        cmd = e.cmd;
        (cmd.startsWith('examine ') ? this.seenDone : this.done).add(cmd);
        if (cmd.startsWith('examine ') && this.town.here?.people.get(cmd.slice(8))) this.corpses.add(cmd.slice(8));
        continue;
      }
      if (e.type === 'clock') { flush(); cmd = ''; }
      output.push(e);
      this.town.apply(e);
      if (e.type === 'scene') this.visited.add(e.place);
      if (e.type === 'hints') {
        const who = /^talk (.+)$/.exec(cmd)?.[1];
        if (who) this.hints.set(who, new Set([...(this.hints.get(who) ?? []), ...e.topics]));
      }
    }
    flush();
  }

  outcome() {}

  nextPlace() {
    const { town } = this;
    const choose = () => [...town.distances()].filter(([p]) => !this.visited.has(p)).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
    let ahead = choose();
    if (!ahead.length) { // tour complete: go round again, people have moved
      this.visited = new Set([town.here.place]);
      this.newTour();
      ahead = choose();
    }
    // Different days set off in different directions.
    return ahead[this.moved++ ? 0 : (Math.max(1, this.loop) - 1) % ahead.length]?.[0];
  }

  newTour() {
    this.done.clear();
    this.seenDone.clear(); // things change too
  }

  chat() {
    const cmds = [], here = this.town.here;
    const awake = [...here.people].filter(([, dead]) => !dead).map(([n]) => n);
    for (const who of awake) for (const topic of this.hints.get(who) ?? []) cmds.push(`ask ${who} about ${topic}`);
    for (const who of awake) cmds.push(`talk ${who}`);
    return cmds.filter((c) => !this.done.has(c));
  }

  look() {
    const { people, fixtures, items, inside } = this.town.here;
    const stale = (x) => !this.seenDone.has(`examine ${x}`) || (people.get(x) && !this.corpses.has(x));
    return [...fixtures, ...items, ...inside, ...people.keys()].filter(stale).map((x) => `examine ${x}`);
  }

  turn() {
    if (!this.town.here) return ['look'];
    const chat = this.chat();
    const cmds = [...chat, ...this.look()];
    // Stay one more reply after talking, to follow up on what they offered.
    if (chat.some((c) => c.startsWith('talk '))) return [...cmds, 'look'];
    const next = this.nextPlace();
    return [...cmds, ...(next ? this.travel(next) : ['wait 60', 'look'])];
  }

  night() { return ''; }

  reply(message) {
    const msg = parseMessage(message);
    if (msg.loop) this.loop = msg.loop;
    if (msg.night) return page(this.night(msg));
    this.now = msg.clock;
    this.turnsLeft = msg.turnsLeft;
    this.finalDay = msg.final;
    this.read(msg);
    return act(this.turn());
  }
}

// ---------- parrot ----------

const COMMON = new Set(('the and you your are was were will would could should have has had not but for with from that this these those there here ' +
  'they them their then than what when where who whom why how which while into onto over under about after before again ' +
  'all any can did does done just like more most much must only other our out off own same some such too very well ' +
  'its his her him she been being because still even ever never now one two day days today tonight morning evening night ' +
  'say says said tell told ask asked talk could more nothing something anything everything nobody somebody ' +
  'see saw look looks looked come came goes going gone get got take taken put make made know knew think thought ' +
  'people notice items roads min carry clock turns left dies found hears moved good yes shall may might ' +
  'dead body room door wall walls little old new long back down first last every away another').split(' '));
const LOCKISH = /\b(locks?|locked|dials?|combination|code|keypad|safe|numbers?|digits?|wheels?|tumblers?|padlock)\b/i;
const FRAMING = /^(Day \d+ of \d+|Clock: |Your notebook|You will forget|No commands received)/;
const TELL_WORDS = 20; // the town stops listening beyond this
const CHUNKS = 5; // full-length tells per person per visit

/** A tourist that repeats every word and tries every number it has ever read. */
class Parrot extends Tourist {
  constructor({ salad = true } = {}) {
    super();
    this.salad = salad;
    this.words = new Map(); // word → {marked: looks like a name or was quoted, lines: where it appeared}
    this.names = new Set(); // words from people and places: rarely the thing to say
    this.said = new Map(); // person → words already put to them this tour
    this.codes = new Set();
    this.locks = new Set();
    this.noLock = new Set();
    this.lockish = new Set();
  }

  learn(word, marked, line) {
    const w = this.words.get(word) ?? { marked: false, lines: new Set() };
    w.marked ||= marked;
    if (line) w.lines.add(line);
    this.words.set(word, w);
  }

  harvest(text) {
    for (const [code] of text.matchAll(/(?<![\d:])\d{4}(?![\d:])/g)) this.codes.add(code);
    for (const m of text.matchAll(/[\p{L}][\p{L}'’]{2,}/gu)) {
      const word = norm(m[0]);
      if (word.length < 3 || word.includes(' ') || COMMON.has(word)) continue;
      const before = text.slice(0, m.index);
      const marked = (/^\p{Lu}/u.test(m[0]) && /[\p{Ll},;—–:] $/u.test(before)) || (before.split(/["“”]/).length % 2 === 0);
      this.learn(word, marked, text);
    }
  }

  recall(notebook) {
    const line = (tag, sep) => new RegExp(`^~${tag} (.*)$`, 'm').exec(notebook)?.[1].split(sep).filter(Boolean) ?? [];
    for (const c of line('c', ' ')) this.codes.add(c);
    for (const x of line('k', '|')) this.locks.add(x);
    for (const x of line('x', '|')) this.noLock.add(x);
    for (const w of line('n', ' ')) this.learn(w, true);
    for (const w of line('w', ' ')) this.learn(w, false);
  }

  read(msg) {
    if (msg.notebook) this.recall(msg.notebook);
    for (const e of msg.events) {
      if (e.type === 'scene') {
        for (const name of [e.place, ...e.people.map((p) => p.name)]) for (const w of norm(name).split(' ')) this.names.add(w);
        this.harvest([e.desc, ...e.fixtures, ...e.items].join('; '));
      }
      else if (e.type === 'hints') this.harvest(e.topics.join('; '));
      else if (e.text && !FRAMING.test(e.text)) this.harvest(e.text);
    }
    super.read(msg);
  }

  outcome(cmd, events) {
    const text = events.filter((e) => e.type === 'text').map((e) => e.text).join(' ');
    let m;
    if ((m = /^enter \d+ on (.+)$/.exec(cmd))) {
      if (/takes no code\./.test(text)) this.noLock.add(m[1]);
      else if (!/is not here|You see no|is ambiguous/.test(text)) this.locks.add(m[1]);
    } else if ((m = /^examine (.+)$/.exec(cmd)) && LOCKISH.test(text)) this.lockish.add(m[1]);
    else if (cmd.startsWith('tell ') && !/is not here|has stopped listening/.test(text)) {
      const who = [...this.town.people].find((p) => cmd.startsWith(`tell ${p} `));
      const words = who ? cmd.slice(who.length + 6).split(' ') : [];
      if (words.length > 1) this.said.set(who, new Set([...(this.said.get(who) ?? []), ...words]));
    }
  }

  newTour() {
    super.newTour();
    this.said.clear();
  }

  /** Most secret-like first: marked, not anybody's name, seen in few places, long. */
  ranked() {
    const key = ([word, w]) => [this.names.has(word) ? 1 : 0, w.marked ? 0 : 1, Math.min(w.lines.size, 9), -word.length];
    return [...this.words].map((e) => [e[0], key(e)])
      .sort((a, b) => a[1].reduce((d, x, i) => d || x - b[1][i], 0)).map(([w]) => w);
  }

  chat() {
    const cmds = super.chat(), awake = [...this.town.here.people].filter(([, dead]) => !dead).map(([n]) => n);
    const ranked = this.ranked(), marked = ranked.filter((w) => this.words.get(w).marked);
    const words = [...this.codes, ...ranked]; // some numbers are for saying, not for typing into locks
    for (const who of awake) {
      // As many words at once as anyone will listen to, most promising first.
      const fresh = this.salad ? words.filter((w) => !this.said.get(who)?.has(w)) : [];
      for (let k = 0; k < CHUNKS && k * TELL_WORDS < fresh.length; k++) cmds.push(`tell ${who} ${fresh.slice(k * TELL_WORDS, (k + 1) * TELL_WORDS).join(' ')}`);
      // One word at a time reaches rules that a crowded sentence hides behind another.
      cmds.push(...[...this.codes, ...marked].map((w) => `tell ${who} ${w}`).filter((c) => !this.done.has(c)).slice(0, 8));
    }
    return cmds;
  }

  turn() {
    if (!this.town.here || !this.codes.size) return super.turn();
    const cmds = super.turn(), from = cmds.findIndex((c) => c === 'look' || c.startsWith('go ') || c.startsWith('wait '));
    const tail = cmds.splice(from);
    const { fixtures, items, inside, people } = this.town.here;
    const targets = [...fixtures, ...items, ...inside, ...people.keys()].filter((x) => !this.noLock.has(x));
    const tries = (x) => [...this.codes].map((c) => `enter ${c} on ${x}`).filter((c) => !this.done.has(c));
    const likely = targets.filter((x) => this.locks.has(x) || this.lockish.has(x));
    // A lock that gives often reveals something, so look again.
    cmds.push(...likely.flatMap((x) => (tries(x).length ? [...tries(x), `examine ${x}`] : [])));
    // Trying a thing with no lock stops the batch, so do it only where nothing else is queued behind.
    const unknown = targets.filter((x) => !likely.includes(x)).flatMap(tries);
    if (tail[0] === 'look' && unknown.length) return [...cmds, ...unknown, `examine ${unknown[0].split(' on ')[1]}`];
    return [...cmds, ...tail];
  }

  night(msg) {
    this.read(msg);
    const all = this.ranked(), marked = (w) => this.words.get(w).marked;
    const text = [
      `~c ${[...this.codes].join(' ')}`,
      `~k ${[...this.locks].join('|')}`,
      `~x ${[...this.noLock].join('|')}`,
      `~n ${all.filter(marked).join(' ')}`,
      `~w ${all.filter((w) => !marked(w)).join(' ')}`,
    ].join('\n');
    if (!msg.limit || text.length <= msg.limit) return text;
    return text.slice(0, text.lastIndexOf(' ', msg.limit)); // never keep half a word
  }
}

// ---------- the rest ----------

class Drunk {
  constructor() { this.town = new Town(); this.words = new Set(['hello']); this.codes = new Set(); this.random = null; }

  reply(message) {
    const msg = parseMessage(message);
    if (msg.night) return page('');
    this.random ??= rng(hash(message)); // seeded by what it sees, never by the world
    for (const e of msg.events) {
      this.town.apply(e);
      const text = e.text ?? e.desc;
      if (text && !FRAMING.test(text)) {
        for (const [w] of text.matchAll(/\p{L}{4,}/gu)) this.words.add(w.toLowerCase());
        for (const [c] of text.matchAll(/(?<![\d:])\d{4}(?![\d:])/g)) this.codes.add(c);
      }
    }
    const count = 1 + Math.floor(this.random() * 5);
    return act(Array.from({ length: count }, () => this.command()));
  }

  command() {
    const pick = (a) => a[Math.floor(this.random() * a.length)];
    const places = [...this.town.roads.keys()], here = this.town.here;
    const people = here?.people.size ? [...here.people.keys()] : [...this.town.people];
    const things = here ? [...here.fixtures, ...here.items, ...here.inside] : [];
    const word = () => pick([...this.words]);
    const options = [`wait ${5 + Math.floor(this.random() * 55)}`, 'look'];
    if (places.length) for (let i = 0; i < 4; i++) options.push(`go ${pick(places)}`);
    if (people.length) options.push(`talk ${pick(people)}`, `talk ${pick(people)}`, `ask ${pick(people)} about ${word()}`, `tell ${pick(people)} ${word()} ${word()}`);
    if (things.length) options.push(`examine ${pick(things)}`, `take ${pick(things)}`);
    if (this.town.pack.length) {
      const held = pick(this.town.pack);
      options.push(`drop ${held}`, `use ${held}`);
      if (things.length) options.push(`use ${held} on ${pick(things)}`);
      if (people.length) options.push(`give ${held} to ${pick(people)}`);
    }
    if (things.length && this.codes.size) options.push(`enter ${pick([...this.codes])} on ${pick(things)}`);
    return pick(options);
  }
}

class Idle {
  reply(message) { return parseMessage(message).night ? page('') : act(['end day']); }
}

class Oracle {
  constructor(world) { this.queue = [...world.solution.commands]; this.started = false; }

  reply(message) {
    const msg = parseMessage(message);
    if (msg.night) return page('');
    // Drop what was carried out; a batch can stop early, for instance at a death in plain view.
    if (this.started) this.queue.splice(0, msg.events.filter((e) => e.type === 'cmd').length);
    this.started = true;
    return act(this.queue.length ? this.queue : ['end day']);
  }
}

const NO_USAGE = () => ({ in: 0, cached: 0, out: 0, reasoning: 0, usd: 0 });

/** `insider` lives in its own module, loaded only when asked for, and may be absent. */
function insider(world) {
  let provider;
  return {
    async start(options) {
      if (!provider) {
        let module;
        try { module = await import('./insider.js'); } catch (cause) { throw new Error(`the insider bot is unavailable: ${cause.message}`, { cause }); }
        provider = module.makeInsider(world);
      }
      return provider.start(options);
    },
  };
}

/** `name` is one of BOTS, or `insider` (a "bot:" prefix is fine). `options.salad:false` makes a politer parrot. */
export function makeBot(name, world, options = {}) {
  const kind = String(name).replace(/^bot:/, '');
  if (kind === 'insider') return insider(world);
  const make = {
    idle: () => new Idle(),
    drunk: () => new Drunk(),
    tourist: () => new Tourist(),
    parrot: () => new Parrot(options),
    oracle: () => new Oracle(world),
  }[kind];
  if (!make) throw new Error(`unknown bot "${name}" (have: ${[...BOTS, 'insider'].join(', ')})`);
  return {
    async start() { // one session per day: nothing survives it but the notebook
      const player = make();
      return {
        async send(text) { return { text: player.reply(text), usage: NO_USAGE(), ms: 0, flags: [] }; },
        async close() {},
      };
    },
  };
}
