import { checkWorld, Day, simulate } from '../engine/engine.js';
import { random, map, cast } from './town.js';
import { build } from './build.js';
import { neighbourhood, mark } from './conversation.js';
import { clues } from './clues.js';
import { accident, emergency } from './accidents.js';
import { warning, murder, night, dam } from './mysteries.js';
import { cinema, ferry, alarm } from './consequences.js';
import { custody, fittings, interlocks } from './custody.js';
import { language } from './language.js';
import { city } from './city.js';
import { necessarySecrets } from './necessity.js';
import { plan } from './plan.js';

export const TIERS = {
  hamlet: { souls: 4, places: 9, npcs: 10, minimum: 2, depth: 2, loops: 5, turns: 14, notebook: 1400 },
  village: { souls: 7, places: 11, npcs: 14, minimum: 5, depth: 2, loops: 6, turns: 18, notebook: 2000 },
  town: { souls: 11, places: 14, npcs: 19, minimum: 8, depth: 3, loops: 7, turns: 24, notebook: 2600 },
  city: { souls: 14, places: 14, npcs: 22, minimum: 10, depth: 3, loops: 8, turns: 26, notebook: 3000 },
};

function make(tier, seed, r) {
  const { places, npcs, depth, loops, turns, notebook } = TIERS[tier];
  const small = tier === 'hamlet',
    large = tier === 'town' || tier === 'city';
  const [earlyRepair, lateRepair] = r.shuffle(['bridge', 'lift', 'bakery']);
  const [firstWarning, lastWarning] = r.shuffle(['tonic', 'dog', 'duel']);
  const [lateCase, extraCase] = r.shuffle(['heart', 'cart', 'bell']);
  const shift = r.pick(['gas', 'mill']),
    rescue = r.pick(['bee', 'dive']);
  const sites = [earlyRepair, firstWarning, rescue, 'murder'];
  if (!small) sites.push(shift, lastWarning, lateCase);
  if (large) sites.push(lateRepair, extraCase, 'dam');
  const w = {
    v: 1,
    id: tier + '-' + seed,
    tier,
    seed,
    start: 360,
    end: 1440,
    carry: 4,
    startPlace: 'inn',
    loops,
    turns,
    notebook,
    ...map(
      r,
      places,
      sites.map((p) => (p === 'cart' ? 'livery' : p)),
    ),
    npcs: cast(r, npcs),
    items: [],
    fixtures: [],
    rules: [],
    events: [],
    souls: [],
    secrets: [],
    tragedies: [],
  };
  const c = build(w, r);
  const castList = [...w.npcs];
  const actor = () => castList.shift();
  const time = (base) => base + 5 * (r.int(7) - 3);
  const witnesses = [actor(), actor(), actor()];
  const roles = r.shuffle([
    [
      'telegraphist',
      'trimming tape',
      'I can tell a man by the way he taps out a full stop.',
      'the ticking',
      'It’s the relay. No bomb. We had one of those in training.',
    ],
    [
      'clerk',
      'sharpening pencils',
      'Carbon paper’s a wonderful thing until you turn it over.',
      'the red stains',
      'Beetroot sandwiches. We tried to blot them.',
    ],
    [
      'reporter',
      'correcting proofs',
      'No news before lunch, by order of the proprietor.',
      'a missing person',
      'The clerk’s got the passenger list. I’d like to see the morning arrivals.',
    ],
  ]);
  const homes = r.shuffle(w.places.map((p) => p.id));
  for (const n of witnesses) {
    const [role, doing, line, topic, answer] = roles.pop();
    c.person(n, role, homes.pop(), doing, line);
    c.ask(n, topic, '“' + answer + '”');
  }
  c.secret = clues(c, witnesses, depth);
  c.item(
    c.site(earlyRepair, shift, lateRepair, 'dive'),
    'driver',
    r.pick(['square spanner', 'iron spanner', 'council spanner']),
    c.v(
      'The council’s only square jaw. They’ve chained it to a very small brick.',
      'A square jaw with a little play in it. Stamped COUNCIL PROPERTY.',
      'A square socket on a long iron arm. Three sets of initials under the rust.',
    ),
  );
  const loan = mark(w.items[0].at.slice(6));
  c.fixture(
    'inn',
    'tools',
    'council loan sheet',
    c.v(
      'Square tools. Last signed out ' + loan + '.',
      'The maintenance kit is overdue again. Last seen ' + loan + '.',
      'Under “square fittings” someone has pencilled “left ' + loan + '”.',
    ),
  );
  const first = accident(c, earlyRepair, actor(), time(small ? 560 : 535), true);
  warning(c, firstWarning, actor(), time(small ? 710 : 625), true);
  const second = !small && accident(c, shift, actor(), time(760), false);
  emergency(c, rescue, actor(), time(small ? 910 : 845));
  const musician = actor(),
    cop = actor();
  const crime = murder(c, musician, cop, time(small ? 1150 : 1010));
  if (!small) {
    alarm(c, crime, actor(), crime.at + 135);
    cinema(c, first, actor(), time(1250));
    warning(c, lastWarning, actor(), time(1100), false);
    night(c, lateCase, actor(), time(1215));
  }
  if (large) {
    accident(c, lateRepair, actor(), time(945), false);
    night(c, extraCase, actor(), time(1145));
    ferry(c, second, actor(), time(1290));
    if (tier === 'city') city(c, [actor(), actor()], actor());
    dam(c, [actor(), actor()], r.shuffle(witnesses), time(1375));
  }
  if (small) {
    const n = actor();
    c.person(n, 'innkeeper', 'inn', 'sorting keys', 'Nobody’s due in till the late boat. Try the square.');
    c.ask(n, 'the locked room', '“My mother’s furniture. We let the room by the year, to her memory.”');
  }
  neighbourhood(c, witnesses, cop);
  w.tragedies.sort((a, b) => a.at - b.at);
  w.souls = w.tragedies.filter((t) => !t.secondOrder).flatMap((t) => t.victims);
  fittings(c);
  const access = custody(c, witnesses, actor());
  interlocks(c);
  language(c);
  const commands = plan(w, c.jobs, access);
  if (!commands) return null;
  w.solution = { commands, saved: w.souls.length };
  return rename(w);
}

/** Commands accept ids, so an item's id must say no more than its name does. */
function rename(w) {
  const ids = new Map(w.items.map((i) => [i.id, i.name.replace(/\W+/g, '_')]));
  const walk = (x) => {
    if (!Array.isArray(x)) return;
    if (x[0] === 'move') x[1] = ids.get(x[1]);
    else if (x[0] === 'has') x[2] = ids.get(x[2]);
    else x.forEach(walk);
  };
  for (const i of w.items) i.id = ids.get(i.id);
  for (const x of [...w.rules, ...w.events]) {
    if (x.with) x.with = ids.get(x.with);
    walk(x.then);
    walk(x.if);
    walk(x.miss?.then);
  }
  return w;
}

// Only a carrier may contain the literal in player-facing text. Match against
// the static corpus too, including branches the reference solution never visits.
function verify(w) {
  const problems = checkWorld(w);
  if (problems.length) throw new Error(problems.join('\n'));
  if (necessarySecrets(w).length < TIERS[w.tier].minimum) return false;
  const idle = simulate(w).ledger.dead;
  if (idle.length !== w.souls.length || idle.some((d) => !w.souls.includes(d.npc))) return false;
  const { commands } = w.solution;
  const perfect = simulate(w, commands);
  if (perfect.dead.length || perfect.log.some((l) => l.ok === false)) return false;
  const prose = JSON.stringify([
    w.town,
    w.places,
    w.npcs,
    w.items,
    w.fixtures,
    w.events,
    w.rules.map(({ code, say, ...rest }) => rest),
  ]).toLowerCase();
  for (const { key, carrier } of w.secrets) {
    if (prose.split(key.toLowerCase()).length !== 2) return false;
    if (!w.rules.some((x) => x.code === key || x.say?.some((group) => group.includes(key)))) return false;
    const day = new Day(w);
    const { steps, halted } = day.run(carrier.witness);
    if (halted || steps.some((s) => !s.ok) || !steps.some((s) => s.text.includes(key))) return false;
  }
  for (let k = 0; k < commands.length; k++) {
    if (/^(go|wait) /.test(commands[k])) continue;
    const omitted = commands.filter((_, j) => j !== k);
    if (!simulate(w, omitted).dead.length) return false;
  }
  return true;
}

/** Generate a reproducible JSON world. No filesystem, current clock or global RNG. */
export function generate(tier, seed) {
  if (!Object.hasOwn(TIERS, tier) || !Number.isSafeInteger(seed))
    throw new TypeError('Expected a tier and an integer seed.');
  const r = random(tier + '-' + seed);
  for (let attempt = 0; attempt < 64; attempt++) {
    const w = make(tier, seed, r);
    if (w && verify(w)) return w;
  }
  throw new Error('No verified Perfect Day for ' + tier + '-' + seed);
}
