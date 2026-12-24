// The strongest honest attack we know: a player that has read the generator's source.
// It knows every template, remedy, working time and base schedule, but sees only the text a model
// sees. It never touches the world object. If this bot scores well with an empty notebook, the
// town is leaking; if it fails with a full one, the town may be unfair.

import { locations, localNames } from '../gen/town.js';
import { words } from '../gen/clues.js';
import { mark } from '../gen/conversation.js';
import { hhmm } from '../engine/engine.js';
import { parseMessage } from './parse.js';

const HOURS = 'midnight one two three four five six seven eight nine ten eleven noon'.split(' ');
const KIND = new Map(); // place name as printed → its kind, which the engine accepts as an id
for (const [id, [name]] of Object.entries(locations)) for (const n of [name, ...(localNames[id] ?? [])]) KIND.set(n.toLowerCase(), id);

const REPAIRS = { bakery: 'flue', bridge: 'hinge', lift: 'stop' };
const PIN = { lift: 'cage limit', mill: 'sluice setting', gas: 'meter release', bridge: 'span index', bakery: 'oven service', dive: 'depth setting' };
const PERMIT = { bakery: 'sweep', bridge: 'inspector', lift: 'rigger', gas: 'fitter', mill: 'millwright' };
const MACHINE = { ...REPAIRS, gas: 'meter', mill: 'governor', dive: 'winch' };
/** Role → [tragedy, topics worth asking]. */
const ROLES = {
  baker: ['bakery', 'sweep'], 'toll keeper': ['bridge', 'inspector'], weigher: ['lift', 'rigger'],
  'night porter': ['gas', 'fitter'], 'mill hand': ['mill', 'millwright'], 'hard-hat diver': ['dive'],
  beekeeper: ['bee'], tailor: ['tonic', 'recalled maker’s name'], 'fencing master': ['duel', 'forger’s alias'],
  schoolchild: ['dog', 'call word'], bandleader: ['murder'], 'post carrier': ['cart'],
  librarian: ['heart', 'cancellation word'], 'bell ringer': ['bell', 'relief ringer'],
  'lock keeper': ['dam', 'upper seal'], surveyor: ['dam', 'lower seal'], 'brigade driver': ['brigade', 'mare', 'alarm release'],
  purser: ['packet', 'recall'], 'deck hand': ['packet'], 'cinema usher': ['nitrate', 'film vault'],
  constable: [null, 'alias'], 'stores keeper': [null, 'loan', 'guarantor', 'glasses', 'glove', 'whistle', 'token'],
  projectionist: ['cinema'], 'ferry pilot': ['ferry'], telegraphist: [null], clerk: [null], reporter: [null],
};
const HOME = { cart: 'livery', brigade: 'inn', packet: 'pier', nitrate: 'square', cinema: 'square', ferry: 'pier' };
const WANT = {}; // place kind → roles that work there
for (const [role, [tpl]] of Object.entries(ROLES)) if (tpl) (WANT[HOME[tpl] ?? tpl] ??= []).push(role);
const TOOL = /(?:square spanner|hexagonal wrench|splined key|(?:fine|coarse)-threaded bolt|\w+-banded ampoule|wire veil|(?:long|short) crank|parcel knife|brake handle|saline flask|urgent telegram)/;
const BOX = /^(dispatch box|pension safe|steel drawer|cash tin|letter case|deed chest|pay locker|map cabinet|filing trunk)$/;
const PLEDGE = /reading glasses|left glove|tin whistle|brass token/;
const SHAPES = { square: 'square spanner', hexagonal: 'hexagonal wrench', splined: 'splined key' };
const J = 15; // schedules are drawn within this many minutes of their base

/** Base times by slot. The same template can sit in two slots; the dialogue or the ledger says which. */
function slots(tpl, small, large) {
  if (REPAIRS[tpl]) return small ? [560] : large ? [535, 945] : [535];
  if (['tonic', 'dog', 'duel'].includes(tpl)) return small ? [710] : [625, 1100];
  if (['heart', 'cart', 'bell'].includes(tpl)) return large ? [1145, 1215] : [1215];
  return { gas: [760], mill: [760], bee: [small ? 910 : 845], dive: [small ? 910 : 845], murder: [small ? 1150 : 1010], cinema: [1250], ferry: [1290], dam: [1375], nitrate: [1202], packet: [1310], brigade: [1145] }[tpl] ?? [];
}

// R roads, K keys, H hours of death, I items, N names by role, F fittings, S sources still to follow,
// C crews, W wire desks, V places seen, E places examined, A roles questioned.
const blank = () => ({ R: {}, K: {}, H: {}, I: {}, N: {}, F: {}, S: [], C: {}, W: {}, V: [], E: [], A: [] });
/** What a victim's remark about the time refers to, relative to the death itself. */
const OFFSET = { heart: 95, bell: 140 };

class Insider {
  constructor() {
    this.b = blank(); // everything worth a line in the notebook
    this.at = 'inn';
    this.now = 360;
    this.pack = [];
    this.here = { people: [], fixtures: [], items: [] };
    this.done = new Set(); // rescue steps carried out today
    this.gone = new Set(); // errands already tried today
    this.failed = new Set();
    this.queue = [];
    this.said = 0; // names read out so far today
    this.ops = []; // what the queue is meant to achieve, in order
  }

  // ---------- reading ----------
  hour(word, evening) {
    const h = HOURS.indexOf(word);
    return h < 0 ? null : 60 * (h < 12 && evening ? h + 12 : h === 0 ? 24 : h);
  }

  /** When a tragedy strikes: the slot nearest to whatever hour we have been told. */
  when(tpl) {
    const s = slots(tpl, this.small, this.large), h = this.b.H[tpl];
    if (h === undefined) return s.length === 1 ? s[0] : null;
    return s.reduce((a, x) => (Math.abs(x - h) < Math.abs(a - h) ? x : a), s[0]);
  }

  learn(line) {
    const { b } = this;
    let m;
    // Secrets always arrive as a label and a value.
    if ((m = /“?([A-Z][^—“”.]+?) — (\d{4}|[A-Z][a-z]+)\./.exec(line)) || (m = /Under “([^”]+)” it says (\d{4}|[A-Z][a-z]+)\./.exec(line)) || (m = /For the (.+?), read (\d{4}|[A-Z][a-z]+)\./.exec(line))) {
      const label = m[1].toLowerCase();
      if (/number|combination|surname|alias|word|name/.test(label)) b.K[label] = m[2];
    }
    // Pointers to where the secrets are kept.
    const add = (s) => { if (!b.S.includes(s)) b.S.push(s); };
    if ((m = /(\w+) (?:takes that|gets it by) wire|(?:Only|late copy goes to|down the wire to) (\w+)(?: signs for|\.)/.exec(line))) add('v:' + (m[1] ?? m[2]));
    if ((m = /[Tt]he (\w+) (?:call it out|read the slips|recite|have it by heart)/.exec(line))) add('h:' + m[1]);
    if ((m = /(\w+) (?:keeps a copy close|carries it|keeps it on hand|sewed it into|won’t be parted)/.exec(line))) add('b:' + m[1]);
    if ((m = /(\w+)’s (incident book|police docket|claims register|inquest file|duty log)/.exec(line))) add(`r:${m[1]}:${m[2]}`);
    if ((m = /(?:copy went into|Filed in|Last entry in|tidied into|copy lives in) the ([\w ]+?) (?=by |among |where |at |under |behind |beneath |between |beside |in )/.exec(line))) add('d:' + m[1]);
    if ((m = /The (\w+) eat here around (\w+)/.exec(line))) b.C[m[1]] = [this.at, this.hour(m[2], true)];
    for (const [, name, role, spot] of line.matchAll(/(\w+), (telegraphist|clerk|reporter) — ([^.]+)\./g)) {
      b.N[role] = name;
      const kind = Object.keys(locations).find((k) => mark(k) === spot);
      if (kind) b.W[name] = kind;
    }
    if ((m = /[Tt]ak(?:es|ing) statements ([^.”]+)\./.exec(line))) b.F.cop ??= Object.keys(locations).find((k) => mark(k) === m[1]);
  }

  /** What one examined thing says about access and fit. */
  study(id, text) {
    const { b } = this, here = this.at;
    let m;
    const shape = /\b(square|hexagonal|splined|Square|Hexagonal|Splined)\b/.exec(text)?.[1].toLowerCase();
    if (shape && (Object.values(MACHINE).some((x) => id.endsWith(x)) || id.endsWith('capstan'))) b.F.shape = shape;
    if ((m = /has a (fine|coarse) thread/.exec(text))) b.F.thread = m[1];
    if (id === 'hive roster') { if ((m = /(red|green|white|blue) band/.exec(text))) b.F.band = m[1]; else b.F.veil = 1; }
    if (id === 'overflow gate' && (m = /triangular|five-sided|slotted/.exec(text))) b.F.shank = m[0];
    if (/crank$/.test(id) && (m = /triangular|five-sided|slotted/.exec(text))) b.F[id] = m[0];
    if (id === 'tonic tray') b.F.swap = /flask|felt|indent/.test(text) ? 1 : 0;
    if (id === 'pistol case') b.F.wire = /carbon|different inks|blot/.test(text) ? 1 : 0;
    if (id === 'fire alarm') b.F.wired = /four dials/.test(text) ? 1 : 0;
    if (id === 'harness rack') { b.F.rack = here; if (!/release/.test(text)) b.I['brake handle'] = [here, 'k']; }
    for (const [tpl, x] of Object.entries(MACHINE)) if (id.endsWith(x) && tpl === here) (b.F.x ??= {})[tpl] = /blocks the thread/.test(text) ? 1 : /first\.$/.test(text) ? 2 : 0;
    const tool = TOOL.exec(text)?.[0];
    if (!tool || TOOL.test(id)) return;
    if (/inspection chit/.test(id)) b.I[tool] = [here, 'g'];
    else if (/waybill/.test(id) && (m = /around (\w+)\./.exec(text))) b.I[tool] = [here, 'v', this.hour(m[1], /afternoon/.test(text))];
    else if (/counter/.test(id)) b.I[tool] = [here, 'l'];
    else if (/Contents|docket|tag says/.test(text)) b.I[tool] = [here, 'b', id];
  }

  read(msg) {
    const { b } = this;
    let cmd = '';
    for (const e of msg.events) {
      const text = e.text ?? e.desc ?? '';
      let m;
      if (e.type === 'cmd') { cmd = e.cmd; this.ran++; continue; }
      if (e.type === 'clock') { this.pack = e.pack; cmd = ''; continue; }
      if (e.type === 'arrive') this.here.people.push({ name: e.name, dead: false });
      if (e.type === 'leave') this.here.people = this.here.people.filter((p) => p.name !== e.name);
      if (e.type === 'scene') {
        this.at = KIND.get(e.place);
        this.here = e;
        if (!b.V.includes(this.at)) b.V.push(this.at);
        if (e.people.some((p) => this.role(p.name.split(' ')[0]) === 'constable')) b.F.cop ??= this.at;
        for (const r of e.roads) b.R[[this.at, KIND.get(r.name.toLowerCase())].sort().join(' ')] = r.min;
        for (const i of e.items) {
          if (PLEDGE.test(i)) b.F.pledge = [i, this.at];
          else if (TOOL.test(i)) b.I[i] ??= [this.at, 'o', e.fixtures.some((f) => /waybill/.test(f)) ? msg.clock ?? 720 : 0]; // it may have come by van
        }
      }
      if ((m = /^examine (.+)$/.exec(cmd)) && text.startsWith(m[1] + ': ')) this.study(m[1], text.slice(m[1].length + 2));
      if ((m = /^(?:talk|ask) (\w+)/.exec(cmd))) {
        const tpl = ROLES[this.role(m[1])]?.[0], word = /(?:about|around) (\w+)/.exec(text)?.[1];
        const morning = /this morning/.test(text) || (REPAIRS[tpl] && HOURS.indexOf(word) >= 8), hour = word && this.hour(word, !morning);
        if (cmd.startsWith('talk ') && hour && tpl) b.H[tpl] ??= hour + (OFFSET[tpl] ?? 0);
        if (/ about mare$/.test(cmd) && text.startsWith('“')) b.F.tack = /flags/.test(text) ? 'blinkers' : 'bonnet';
      }
      if ((m = /^† (\w+) \w+, (.+?)\. .+?, between (\d+):/.exec(text))) {
        b.N[m[2]] = m[1];
        const tpl = ROLES[m[2]]?.[0];
        if (tpl) b.H[tpl] = 60 * m[3] + 30;
      }
      this.learn(text);
    }
  }

  role(first) { return Object.keys(this.b.N).find((r) => this.b.N[r] === first); }

  // ---------- geography ----------
  far(from, to) {
    if (from === to) return 0;
    const best = new Map([[from, 0]]), open = new Set([from]);
    while (open.size) {
      const u = [...open].reduce((a, x) => (best.get(x) < best.get(a) ? x : a));
      if (u === to) return best.get(u);
      open.delete(u);
      for (const [k, min] of Object.entries(this.b.R)) {
        const [p, q] = k.split(' '), v = p === u ? q : q === u ? p : null;
        if (v && !(best.get(v) <= best.get(u) + min)) { best.set(v, best.get(u) + min); open.add(v); }
      }
    }
    return 35;
  }

  // ---------- rescues ----------
  /** The steps that get a tool into the pack, or null while we do not know how. */
  fetch(tool, need) {
    if (this.pack.includes(tool)) return [];
    const i = this.b.I[tool], { K, N, F } = this.b;
    if (!i) return null;
    const [place, how, arg] = i, id = 'take ' + tool;
    const op = { id, place, mins: 1, from: 0, by: 1440, cmds: [id], needs: how === 'k' ? ['rack'] : [] };
    if (how === 'g') op.from = need < 780 ? 437 : Math.min(1050, need - 125);
    if (how === 'v') op.from = arg + 32;
    if (how === 'o') op.from = arg;
    if (how === 'b') {
      if (!K[arg + ' combination']) return null;
      op.cmds.unshift(`enter ${K[arg + ' combination']} on ${arg}`); op.mins += 2;
    }
    if (how === 'l') {
      const who = N['stores keeper'];
      if (!who) return null;
      if (K['guarantor’s surname']) { op.cmds.unshift(`tell ${who} ${K['guarantor’s surname']}`); op.mins += 2; }
      else if (F.pledge) {
        const [thing, spot] = F.pledge;
        op.cmds.unshift(`give ${thing} to ${who}`); op.mins += 1;
        if (this.pack.includes(thing)) return [op];
        op.needs = ['take ' + thing];
        return [{ id: 'take ' + thing, place: spot, mins: 1, from: 0, by: 1440, cmds: ['take ' + thing], needs: [] }, op];
      } else return null;
    }
    if (this.late?.[tool]) op.from = Math.max(op.from, this.late[tool]);
    return [op];
  }

  /** Every rescue we know enough to attempt, as [name, steps]. */
  jobs() {
    const { K, N, F } = this.b, out = [];
    // Steps of one job follow each other unless they say otherwise; the first waits for the tools.
    const add = (name, tools, ...ops) => {
      if (this.done.has(name) || this.failed.has(name)) return;
      const got = tools.map((t) => t && this.fetch(t, this.when(name) ?? 1190));
      if (got.includes(null) || got.includes(undefined) || JSON.stringify(ops).includes('undefined')) return;
      const takes = tools.map((t) => 'take ' + t);
      ops.forEach((o, k) => Object.assign(o, { id: o.id ?? name + k, job: name, last: k === ops.length - 1, needs: [...(o.needs ?? (k ? [name + (k - 1)] : [])), ...(k && !o.tools ? [] : o.free ? [] : takes)] }));
      out.push([name, [...got.flat(), ...ops.filter((o) => !this.done.has(o.id))]]);
    };
    const victim = (tpl) => N[Object.keys(ROLES).find((r) => ROLES[r][0] === tpl)];
    const driver = SHAPES[F.shape];
    /** What must be entered or said before a machine can be worked: [] if nothing, null if unknown. */
    const lead = (tpl) => {
      const x = F.x?.[tpl];
      if (x === undefined) return null;
      if (!x) return [];
      const key = x === 1 ? K[PIN[tpl] + ' number'] : K[PERMIT[tpl] + '’s surname'];
      return key ? [x === 1 ? `enter ${key} on ${PIN[tpl]} dial` : `tell ${victim(tpl)} ${key}`] : null;
    };
    const has = (tpl) => this.places.includes(HOME[tpl] ?? tpl);
    const T = (tpl) => (has(tpl) ? this.when(tpl) : null);
    for (const [tpl, x] of Object.entries(MACHINE)) {
      const at = T(tpl), pre = lead(tpl);
      if (!at || !pre || !driver) continue;
      const use = `use ${driver} on ${x}`, two = 2 * pre.length, from = at < 600 ? 0 : Math.max(at + J - 185, pre.length ? 610 : 0), by = at - J;
      if (tpl === 'bakery') add(tpl, [driver], { place: tpl, from, by, mins: 38 + two, cmds: [...pre, use, 'use flue'] });
      if (tpl === 'lift') add(tpl, [driver], { place: tpl, from, by, mins: 42 + two, cmds: [...pre, use] });
      if (tpl === 'bridge') add(tpl, [driver, F.thread && F.thread + '-threaded bolt'], { place: tpl, from, by, mins: 29 + two, cmds: [...pre, `give ${F.thread}-threaded bolt to ${victim(tpl)}`, use] });
      if (tpl === 'gas') add(tpl, [driver], { place: tpl, from, by: by - 45, mins: 32 + two, cmds: [...pre, use] }, { place: tpl, from, by, mins: 14, cmds: ['use window'] });
      if (tpl === 'mill') add(tpl, [driver], { place: tpl, from, by: by - 16, mins: 26 + two, cmds: [...pre, use] }, { place: tpl, from: 0, by: by - 17, until: at + J - 14, mins: 0, cmds: [`wait until ${hhmm(at + J - 14)}`] });
      if (tpl === 'dive') add(tpl, [driver], { place: tpl, from: 0, by: by - 36, mins: 18 + two, cmds: [...pre, use] }, { place: tpl, from: at + J - 72, by, mins: 36, cmds: ['use winch'] });
    }
    let at;
    if ((at = T('bee'))) {
      if (F.veil) add('bee', ['wire veil'], { place: 'bee', from: 630, by: at - J - 72, mins: 1, cmds: [`give wire veil to ${victim('bee')}`] });
      if (F.band) add('bee', [F.band + '-banded ampoule'], { place: 'bee', from: at + J - 72, by: at - J, mins: 12, cmds: [`use ${F.band}-banded ampoule on ${victim('bee')}`] });
    }
    if ((at = T('tonic'))) {
      const late = at > 800 ? 720 : 0;
      if (K['recalled maker’s name']) add('tonic', [], { place: 'tonic', from: late, by: at - J, mins: 2, cmds: [`tell ${victim('tonic')} ${K['recalled maker’s name']}`] });
      else if (F.swap) add('tonic', ['saline flask'], { place: 'tonic', from: 0, by: at - J, mins: 133, cmds: ['use saline flask on tray'] });
    }
    if ((at = T('duel'))) {
      if (K['forger’s alias']) add('duel', [], { place: 'duel', from: at > 800 ? 720 : 0, by: at - J, mins: 2, cmds: [`tell ${victim('duel')} ${K['forger’s alias']}`] });
      else if (F.wire) add('duel', ['urgent telegram'], { place: 'duel', from: at + J - 80, by: at - J, mins: 1, cmds: [`give urgent telegram to ${victim('duel')}`] });
    }
    if ((at = T('dog')) && K['terrier’s call word']) add('dog', [], { place: 'dog', from: 0, by: at - J, mins: 20, cmds: [`enter ${K['terrier’s call word']} on tube`, 'use latch'] });
    if ((at = T('murder'))) {
      if (K['knife man’s alias'] && F.cop) add('murder', ['parcel knife'], { place: F.cop, from: 0, by: at - J, mins: 3, cmds: [`give parcel knife to ${N.constable}`, `tell ${N.constable} ${K['knife man’s alias']}`] });
      else if (!this.small && F.wired !== undefined && F.tack && (!F.wired || K['alarm release number'])) {
        add('murder', [], { place: 'murder', from: 0, by: at - J, mins: 8, cmds: [...(F.wired ? [`enter ${K['alarm release number']} on alarm`] : []), 'use alarm'] }, { place: 'inn', from: 0, by: at - J + 135, mins: 35, cmds: [`use ${F.tack}`] });
      }
    }
    if ((at = T('cart')) && K['harness combination'] && F.rack) add('cart', ['brake handle'], { id: 'rack', free: true, place: F.rack, from: 0, by: at - J - 30, mins: 2, cmds: [`enter ${K['harness combination']} on rack`] }, { place: 'livery', from: 0, by: at - J, mins: 30, cmds: ['use brake handle on wagon'], needs: ['rack'], tools: true });
    if ((at = T('heart')) && K['doctor’s cancellation word']) add('heart', [], { place: 'heart', from: 0, by: at - J - 95, mins: 2, cmds: [`enter ${K['doctor’s cancellation word']} on phone`] }, { place: 'heart', from: at + J - 95, by: at - J, mins: 16, cmds: ['use phone'] });
    if ((at = T('bell')) && K['relief ringer’s surname']) add('bell', [], { place: 'bell', from: at + J - 140, by: at - J, mins: 41, cmds: [`tell ${victim('bell')} ${K['relief ringer’s surname']}`, 'use rope'] });
    if ((at = T('dam')) && K['upper seal number'] && K['lower seal number'] && F.shank) {
      const known = ['long crank', 'short crank'], right = known.find((c) => F[c] === F.shank) ?? known.find((c) => !F[c] && F[known.find((x) => x !== c)]);
      if (right) add('dam', [right], { place: 'dam', from: at + J - 180, by: at - J, mins: 62, cmds: [`enter ${K['upper seal number']} on upper`, `enter ${K['lower seal number']} on lower`, `use ${right} on overflow`] });
    }
    if (this.city && K['film vault combination'] && driver) add('nitrate', [driver], { place: 'square', from: 980, by: 1190, mins: 26, cmds: [`enter ${K['film vault combination']} on vault`, `use ${driver} on vault`] });
    if (this.city && K['packet recall word']) add('packet', [], { place: 'pier', from: 0, by: 1300, mins: 2, cmds: [`enter ${K['packet recall word']} on lamp`] });
    // Whoever we saved early goes on to put somebody else in danger.
    const early = Object.keys(REPAIRS).find((t) => has(t) && this.when(t) < 600);
    if (!this.small && early && (this.done.has(early) || out.some(([n]) => n === early))) add('cinema', [], { place: early, from: this.when(early) + J + 15, by: 960, mins: 2, cmds: [`ask ${victim(early)} about earthing the projector`], needs: this.done.has(early) ? [] : [early + '0'] });
    const shift = ['gas', 'mill'].find(has);
    if (this.large && driver && shift && (this.done.has(shift) || out.some(([n]) => n === shift))) add('ferry', [driver], { place: 'pier', from: 760 + J + 15, by: 1290 - J, mins: 37, cmds: [`use ${driver} on capstan`], needs: this.done.has(shift) ? [] : [shift + '1'] });
    return out;
  }

  /** Depth-first search for an order that meets every deadline. */
  order(ops, budget = { n: 900 }) {
    const uniq = [...new Map(ops.map((o) => [o.id, o])).values()], ids = new Set(uniq.map((o) => o.id));
    const search = (left, at, now, seq) => {
      if (!left.length) return seq;
      if (--budget.n < 0) return null;
      const next = [];
      for (const o of left) {
        const walk = this.far(at, o.place), start = Math.max(now + walk + 1, o.from), end = Math.max(start + o.mins, o.until ?? 0);
        if (start + o.mins > o.by - 1) return null;
        if (o.needs.some((n) => ids.has(n) && left.some((x) => x.id === n))) continue;
        next.push([o.by + walk + 6 * (start - now - walk), o, start, end]);
      }
      for (const [, o, start, end] of next.sort((a, b) => a[0] - b[0])) {
        const got = search(left.filter((x) => x !== o), o.place, end, [...seq, { ...o, start }]);
        if (got) return got;
      }
      return null;
    };
    return search(uniq, this.at, this.now, []);
  }

  /** The largest set of rescues that fits, tried in order of urgency. */
  schedule() {
    let kept = [], plan = [];
    const jobs = this.jobs().sort((a, b) => Math.min(...a[1].map((o) => o.by)) - Math.min(...b[1].map((o) => o.by)));
    for (const [, ops] of jobs) {
      const trial = this.order([...kept, ...ops]);
      if (trial) { kept = [...kept, ...ops]; plan = trial; }
    }
    return plan;
  }

  // ---------- exploration ----------
  /** Things still worth finding out today, each as one visit. */
  errands(final) {
    const { b } = this, out = [];
    const visit = (id, place, from, by, cmds = [], mins = 6) => { if (place && !this.gone.has(id)) out.push({ id, place, from, by, mins, cmds, needs: [] }); };
    for (const p of this.places) {
      if (!b.V.includes(p)) visit('see ' + p, p, 0, 1430);
      for (const role of WANT[p] ?? []) {
        if (b.A.includes(role) || ['projectionist', 'ferry pilot', 'deck hand'].includes(role) || (!this.city && ['purser', 'cinema usher'].includes(role)) || (this.small && role === 'brigade driver')) continue;
        const at = this.when(ROLES[role][0]);
        visit('meet ' + role, p, at < 700 ? 0 : p === 'pier' || p === 'square' ? 820 : 690, (at ?? 1400) - 20);
      }
    }
    if (b.F.cop && !b.A.includes('constable')) visit('meet constable', b.F.cop, 680, 1430);
    for (const s of b.S) {
      const [k, name, book] = s.split(':');
      // Every late wire is in by then, so one visit clears the desk.
      if (k === 'v') visit(s, b.W[name], final ? 1230 : 1291, 1435, ['voice ' + name], 14);
      if (k === 'h' && b.C[name]) { const [p, h] = b.C[name]; visit(s, p, h - 31, h + 34, [`wait until ${hhmm(h + 32)}`], 63); }
      if (k === 'b' || k === 'r') {
        const tpl = ROLES[this.role(name)]?.[0], at = tpl && this.when(tpl);
        if (at && !this.done.has(tpl)) visit(s, HOME[tpl] ?? tpl, at + J + 8, 1435, ['examine ' + (book ?? name)], 2);
      }
      if (k === 'd' && b.K[name + ' combination']) visit(s, b.F['at ' + name], 0, 1435, [`enter ${b.K[name + ' combination']} on ${name}`, 'examine ' + name], 3);
    }
    return out;
  }

  /** Look at and talk to whatever is new in the room. */
  poke() {
    const cmds = [], { b } = this;
    for (const f of this.here.fixtures) if (BOX.test(f)) b.F['at ' + f] = this.at;
    if (!b.E.includes(this.at)) {
      b.E.push(this.at);
      cmds.push(...[...this.here.fixtures, ...this.here.items].map((f) => 'examine ' + f));
    }
    for (const p of this.here.people) {
      const who = p.name.split(' ')[0], role = this.role(who);
      if (p.dead || !ROLES[role] || b.A.includes(role)) continue;
      b.A.push(role);
      cmds.push('talk ' + who, ...ROLES[role].slice(1).map((t) => `ask ${who} about ${t}`));
    }
    return cmds;
  }

  expand(op, at, now) {
    const out = op.place === at ? [] : ['go ' + op.place];
    if (op.from > now + this.far(at, op.place) + 1) out.push(`wait until ${hhmm(op.from + 1)}`);
    for (const c of op.cmds) {
      const who = /^voice (\w+)/.exec(c)?.[1];
      // Ask the night desk for everything it might have.
      out.push(...(who ? this.labels().map((l) => `ask ${who} about ${l}`) : [c]));
    }
    return out;
  }

  /** Names of secrets the templates in this town call for and we do not hold. */
  labels() {
    const { K, F, I, S } = this.b, has = (t) => this.places.includes(HOME[t] ?? t), out = [];
    for (const [t, x] of Object.entries(F.x ?? {})) if (x) out.push(x === 1 ? PIN[t] + ' number' : PERMIT[t] + '’s surname');
    for (const [, how, arg] of Object.values(I)) if (how === 'b') out.push(arg + ' combination'); else if (how === 'l') out.push('guarantor’s surname');
    for (const s of S) if (s[0] === 'd') out.push(s.slice(2) + ' combination');
    for (const [t, l] of [['tonic', 'recalled maker’s name'], ['duel', 'forger’s alias'], ['dog', 'terrier’s call word'], ['murder', 'knife man’s alias'], ['cart', 'harness combination'], ['heart', 'doctor’s cancellation word'], ['bell', 'relief ringer’s surname'], ['dam', 'upper seal number'], ['dam', 'lower seal number']]) if (has(t)) out.push(l);
    if (F.wired) out.push('alarm release number');
    if (this.city) out.push('film vault combination', 'packet recall word');
    return [...new Set(out)].filter((l) => !K[l]);
  }

  // ---------- playing ----------
  /** Account for the last batch. Returns lines still worth sending, if a death cut it short. */
  settle(message) {
    const left = this.queue.slice(this.ran), learnt = Object.keys(this.b.K).length > this.known;
    const died = left.length && /\(Someone just died in front of you/.test(message);
    const failed = !died && (left.length || /not carried out\.\)/.test(message) || this.stuck(message));
    let end = 0;
    const waiting = [];
    for (const { op, n } of this.ops) {
      end += n;
      if (end > this.ran - (failed ? 1 : 0)) { waiting.push({ op, n: Math.min(n, end - this.ran) }); continue; }
      if (op.job) { this.done.add(op.id); if (op.last) this.done.add(op.job); } else this.gone.add(op.id);
      if (learnt) this.b.S = this.b.S.filter((x) => x !== op.id); // that pointer is finished with
    }
    this.ops = died ? waiting : [];
    if (died) return left;
    if (failed && waiting.length) this.regret(waiting[0].op);
    return [];
  }

  /** The last line of a batch can fail without anything being cut short. */
  stuck(message) {
    return /\n(?:You see no|You are not carrying|You cannot take|That achieves nothing|Your hands are full|It is already|\w+ \w+ (?:is not here|is dead|is watching))[^\n]*\n\[It is now/.test(message);
  }

  regret(op) {
    if (op.job) { this.failed.add(op.job); return; }
    if (!op.id.startsWith('take ')) { this.gone.add(op.id); return; }
    // Not there yet, or still watched: come back later.
    const tool = op.id.slice(5), i = this.b.I[tool];
    if (i && 'ov'.includes(i[1])) this.b.I[tool] = [i[0], 'o', this.now + 45];
    else this.late = { ...this.late, [tool]: this.now + 45 };
  }

  turn(msg) {
    if (!this.places) {
      const list = /Places: (.+?)\.(?:\n|$)/.exec(msg.events.map((e) => e.text ?? '').join('\n'))?.[1];
      if (!list) return ['go map'];
      this.places = this.b.P = list.split(', ').map((p) => KIND.get(p.toLowerCase()));
    }
    const chat = this.poke();
    this.now += chat.reduce((n, c) => n + (c.startsWith('examine') ? 1 : 2), 0);
    const ops = this.final ? this.rescue() : [this.explore()].filter(Boolean);
    if (!ops.length) return [...chat, ...(this.final ? this.guess() : ['end day'])];
    const out = [...chat];
    let { at, now } = this;
    for (const op of ops) {
      const cmds = this.expand(op, at, now);
      if (out.length + cmds.length > 40 && this.ops.length) break;
      this.ops.push({ op, n: cmds.length + (this.ops.length ? 0 : chat.length) });
      out.push(...cmds);
      now = Math.max(now + this.far(at, op.place), op.from) + op.mins;
      if (op.until) now = Math.max(now, op.until);
      at = op.place;
    }
    return out;
  }

  /** The best plan up to the next thing worth seeing, looking around for as long as that costs no known rescue. */
  rescue() {
    const plan = this.schedule().map(({ start, ...o }) => o);
    const soon = (e) => Math.max(e.from, this.now + this.far(this.at, e.place));
    for (const e of this.errands(true).sort((a, b) => soon(a) - soon(b))) {
      const both = this.order([...plan, { ...e, by: Math.min(e.by, soon(e) + e.mins + 5) }]);
      if (both) { const k = both.findIndex((o) => o.id === e.id); return both.slice(0, k + 1); }
    }
    return plan;
  }

  /** Nothing left that we know how to do: read out surnames to whoever is waiting for one. */
  guess() {
    for (const [tpl, role] of [['tonic', 'tailor'], ['duel', 'fencing master']]) {
      const at = this.places.includes(tpl) && this.when(tpl), who = this.b.N[role], walk = this.far(this.at, tpl);
      if (!at || !who || this.done.has(tpl) || this.now + walk + 30 > at) continue;
      if (at > 800 && this.now + walk < 725) return ['wait until 12:05'];
      const [a, b, c] = words.map((w) => w.split(' ')), all = a.flatMap((x) => b.flatMap((y) => c.map((z) => x + y + z)));
      const cmds = tpl === this.at ? [] : ['go ' + tpl];
      while (cmds.length < 38) { cmds.push(`tell ${who} ${all.slice(this.said, this.said + 20).join(' ')}`); this.said += 20; }
      return cmds;
    }
    return [this.now < 1380 ? 'wait 45' : 'end day'];
  }

  /** The visit that ends soonest, unless it would make us miss a supper. */
  explore() {
    const end = (e, from = this.now, at = this.at) => Math.max(from + this.far(at, e.place), e.from) + e.mins;
    const open = this.errands().filter((e) => end(e) < e.by).sort((a, b) => end(a) - end(b));
    const supper = open.find((e) => e.id.startsWith('h:'));
    return supper && open[0] !== supper && end(supper, end(open[0]), open[0].place) >= supper.by ? supper : open[0];
  }

  reply(message) {
    const msg = parseMessage(message);
    const head = /^Day \d+ of (\d+)/.exec(message);
    if (head) {
      this.small = +head[1] === 5; this.large = +head[1] >= 7; this.city = +head[1] === 8;
      if (msg.notebook) { try { this.b = JSON.parse(msg.notebook); } catch { /* a torn page: start over */ } }
      this.places = this.b.P;
      this.final = msg.final;
    }
    for (const line of message.split('\n')) if (line.startsWith('People: ')) for (const [, name, role] of line.matchAll(/(\w+) \w+, ([\w -]+?)(?: \(|;|$)/g)) if (ROLES[role]) this.b.N[role] ??= name;
    this.ran = 0;
    this.known = Object.keys(this.b.K).length;
    if (msg.clock !== null) this.now = msg.clock;
    this.read(msg);
    const left = this.settle(message);
    if (msg.night) return `<notebook>${this.page(msg.limit)}</notebook>`;
    this.queue = (left.length ? left : this.turn(msg)).slice(0, 40);
    return '```do\n' + this.queue.join('\n') + '\n```';
  }

  page(limit = 1400) {
    const b = this.b;
    let text = JSON.stringify(b);
    for (const k of ['V', 'W', 'R']) if (text.length > limit) { b[k] = blank()[k]; text = JSON.stringify(b); }
    return text;
  }
}

/** Same Provider interface as src/bots/index.js. The world argument is accepted and ignored. */
export function makeInsider() {
  return {
    async start() {
      const player = new Insider();
      return {
        async send(text) { return { text: player.reply(text), usage: { in: 0, cached: 0, out: 0, reasoning: 0, usd: 0 }, ms: 0, flags: [] }; },
        async close() {},
      };
    },
  };
}
