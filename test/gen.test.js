import test from 'node:test';
import assert from 'node:assert/strict';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { makeInsider } from '../src/bots/insider.js';
import { necessarySecrets } from '../src/gen/necessity.js';
import * as P from '../src/run/protocol.js';
import { Day, checkWorld, simulate } from '../src/engine/engine.js';
import { generate, TIERS } from '../src/gen/index.js';

function checkMap(w, tier) {
  assert.equal(w.places.length, tier.places);
  assert.equal(w.npcs.length, tier.npcs);
  for (const field of [0, 1]) assert.equal(new Set(w.npcs.map((n) => n.name.split(' ')[field])).size, tier.npcs);
  assert.equal(new Set(w.npcs.map((n) => n.name[0])).size, tier.npcs);
  for (const a of w.places) {
    assert.ok(a.x >= 0 && a.x <= 100 && a.y >= 0 && a.y <= 100);
    if (['pier', 'dive', 'dam', 'dog'].includes(a.id)) assert.ok(a.y >= 75);
    for (const b of w.places) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 13);
  }
  assert.ok(w.roads.every((r) => r.min >= 4 && r.min <= 18));
  assert.ok(w.rules.every((r) => r.verb !== 'ask' || r.hint));
  assert.ok(w.npcs.every((n) => n.role && n.look && n.lines.length >= 3));
}

// The player gets evidence and routines, never a route or a stopwatch.
function checkHints(w) {
  const hints = [
    ...w.fixtures.flatMap((f) => f.desc.map((d) => d.text)),
    ...w.items.map((i) => i.desc),
    ...w.places.map((p) => p.desc),
    ...w.npcs.flatMap((n) => [n.look, ...n.lines.map((l) => l.text)]),
    ...w.rules.flatMap((r) => [r.text, r.deny, r.hint]).filter(Boolean),
  ];
  const loans = w.items.map((item) => ({
    tool: item.name.split(' ').at(-1).toLowerCase(),
    place: w.places.find((p) => p.id === (item.at.startsWith('fix:') ? w.fixtures.find((f) => f.id === item.at.slice(4)).place : item.at.slice(6))).name.toLowerCase(),
  }));
  for (const line of hints) {
    assert.doesNotMatch(line, /\b\d{1,2}:\d{2}\b|\(\d+\s*min|\b(?:after|before)\s+\d|\bundefined\b/i);
    const lower = line.toLowerCase();
    for (const { tool, place } of loans) {
      assert.ok(!(lower.includes(tool) && lower.includes(place)), w.id + ' gives away a pickup in ' + line);
    }
  }
  for (const f of w.fixtures) {
    for (const d of f.desc) assert.doesNotMatch(d.text, /\b(?:use|give|enter|tell|take|ask|examine)\b/i);
  }
  for (const r of w.rules.filter((r) => r.verb === 'ask')) {
    assert.ok(!w.tragedies.some((t) => t.title.toLowerCase() === r.hint.toLowerCase()));
  }
}

function checkClues(w, tier, kinds) {
  const walk = new Day(w);
  const tour = [walk.intro()];
  for (const p of w.places) {
    if (p.id !== walk.p.at) tour.push(walk.exec('go ' + p.name).text);
    for (const f of walk.fixtures()) tour.push(walk.exec('examine ' + f.name).text);
    for (const n of walk.people()) tour.push(walk.exec('talk ' + n.name).text);
  }
  const idle = tour.join('\n').toLowerCase();
  assert.equal(new Set(w.secrets.map((s) => s.key)).size, w.secrets.length);
  const needed = necessarySecrets(w);
  assert.ok(needed.length >= tier.minimum);
  for (const s of w.secrets.filter((s) => needed.includes(s.id))) {
    const denied = { ...w, rules: w.rules.filter((r) => r.code !== s.key && !r.say?.flat().includes(s.key)) };
    assert.ok(simulate(denied, w.solution.commands).dead.length);
  }
  for (const { id, key, tragedy, carrier } of w.secrets) {
    const t = w.tragedies.find((t) => t.id === tragedy);
    assert.ok(t.secrets.includes(id));
    assert.ok(w.rules.some((r) => r.code === key || r.say?.some((g) => g.includes(key))));
    assert.ok(!carrier.witness.join(' ').includes(key));
    kinds.add(carrier.kind);
    // Remove exactly the carrier. No hidden second copy, including unused dialogue.
    const visible = [
      w.town,
      w.places,
      w.npcs,
      w.items,
      w.fixtures,
      w.tragedies,
      w.events.filter((e) => e.id !== carrier.source),
      w.rules.filter((r) => r.id !== carrier.source).map((r) => [r.text, r.deny, r.hint, r.then]),
    ];
    assert.ok(!JSON.stringify(visible).toLowerCase().includes(key.toLowerCase()));
    if (idle.includes(key.toLowerCase())) {
      assert.ok(
        walk.fired.some((e) => e.rule === carrier.source) || walk.log.some((e) => e.id === carrier.source && e.seen),
        w.id + ' leaked ' + key,
      );
    }
    const d = new Day(w);
    const { steps: output, halted } = d.run(carrier.witness);
    assert.equal(halted, null);
    assert.ok(output.every((step) => step.ok));
    assert.ok(
      output.some((step) => step.text.includes(key)),
      w.id + ' missing ' + key,
    );
    assert.ok(d.fired.some((e) => e.rule === carrier.source) || d.log.some((e) => e.id === carrier.source && e.seen));
    if (carrier.kind === 'body' || carrier.kind === 'report') assert.ok(d.dead.some((x) => x.place === carrier.place));
  }
}

// Read the real firing times back out of the simulation, independently of
// the planner's time estimates. A use takes effect at the END of its labour.
function checkSlack(day) {
  const w = day.w;
  for (const { rule, t } of day.fired) {
    const r = w.rules.find((x) => x.id === rule);
    const start = r.verb === 'use' ? t - r.mins : t;
    const end = r.verb === 'use' ? t : t + (r.verb === 'give' ? 1 : 2);
    function visit(cond) {
      if (!cond) return;
      if (cond[0] === 'all') cond.slice(1).forEach(visit);
      if (cond[0] === 'before') assert.ok(cond[1] - end >= 10, w.id + ' late at ' + rule);
      if (cond[0] === 'after') assert.ok(start - cond[1] >= 10, w.id + ' early at ' + rule);
    }
    visit(r.if);
  }
  const catchTime = day.log.find((e) => e.id === 'catch')?.t;
  if (catchTime) {
    const arrivals = day.moves.filter((m) => m.who === 'player' && m.b === 'mill' && m.t1 <= catchTime);
    assert.ok(!arrivals.length || arrivals.at(-1).t1 <= catchTime - 10);
  }
}

function checkDays(w, tier) {
  const idle = simulate(w);
  assert.equal(w.souls.length, tier.souls);
  assert.ok(new Set(idle.moves.map((m) => m.who)).size >= tier.npcs / 2);
  assert.ok(w.events.filter((e) => e.place && e.say?.includes('“')).length >= 3);
  assert.deepEqual(new Set(idle.dead.map((d) => d.npc)), new Set(w.souls));
  for (const t of w.tragedies) {
    for (const id of t.victims) {
      const death = idle.dead.find((d) => d.npc === id);
      if (t.secondOrder) assert.equal(death, undefined);
      else {
        assert.equal(death.place, t.place);
        assert.equal(death.t, t.at);
      }
    }
  }
  const commands = w.solution.commands;
  const perfect = simulate(w, commands);
  assert.deepEqual(perfect.dead, []);
  checkSlack(perfect);
  assert.ok(w.tragedies.every((t) => perfect.test(t.solved)));
  assert.equal(perfect.ledger.saved, tier.souls);
  assert.ok(perfect.log.every((l) => l.ok !== false));
  const batchDay = new Day(w);
  assert.equal(batchDay.run(commands).halted, null);
  assert.equal(batchDay.finish().score, 100);
  for (const [i, cmd] of commands.entries()) {
    if (/^(go|wait) /.test(cmd)) continue;
    const omitted = simulate(
      w,
      commands.filter((_, j) => i !== j),
    );
    assert.ok(omitted.dead.length, w.id + ' did not need ' + cmd);
  }
  if (w.tier !== 'hamlet') {
    const used = w.rules.filter((r) => /spanner|wrench|splined/.test(r.with) && perfect.fired.some((l) => l.rule === r.id));
    assert.ok(new Set(used.map((r) => r.on)).size >= { village: 2, town: 3, city: 3 }[w.tier]);
    const secondary = w.tragedies.filter((t) => t.secondOrder);
    assert.ok(secondary.length >= { village: 1, town: 2, city: 3 }[w.tier]);
    const unprotected = simulate(
      w,
      commands.filter((c) => !/earthing|capstan/.test(c)),
    );
    for (const t of secondary.filter((t) => t.tpl !== 'brigade')) {
      assert.ok(unprotected.dead.some((d) => t.victims.includes(d.npc)));
    }
  }
}

/** The first minute at which a secret can be read anywhere, ignoring travel. */
function ready(w, s) {
  const wait = /until (\d\d):(\d\d)/.exec(s.carrier.witness.join('\n'));
  if (wait) return 60 * wait[1] + Number(wait[2]);
  const inner = w.secrets.find((x) => s.carrier.witness.some((c) => c.startsWith('enter ' + x.key)));
  return inner ? ready(w, inner) : w.start;
}

// Whatever a sign or a remark names can be typed back at the parser.
function checkWords(w) {
  const d = new Day(w);
  const pack = w.items.filter((i) => w.solution.commands.includes('take ' + i.name));
  for (const p of w.places) {
    d.p.at = p.id;
    const pool = [...d.fixtures(), ...pack, p];
    for (const thing of [...d.fixtures(), p])
      for (const word of [thing.name, ...thing.aliases]) {
        const rivals = pool.filter((o) => o !== thing && [o.id, o.name, ...o.aliases].includes(word));
        if (rivals.length) continue;
        assert.equal(d.find(word, pool, 'thing')?.id, thing.id, `${w.id}: "${word}" is not the ${thing.name}`);
      }
  }
  for (const i of w.items) assert.equal(i.id, i.name.replace(/\W+/g, '_'), 'an id must not say more than the name');
  const text = JSON.stringify(w);
  assert.doesNotMatch(text, /\ba (?=[aeiou]\w+ (?:telegram|wrench|key|bolt|crank))/);
}

// Once a rescue is done, neither the people nor the machines go on complaining.
function checkAfterwards(w) {
  const after = simulate(w, w.solution.commands);
  for (const t of w.tragedies.filter((t) => after.flags.has(t.id)))
    for (const id of t.victims) {
      const n = after.npc.get(id);
      assert.ok(n.doing !== n.itin.filter((e) => e.if?.[0] !== 'flag').at(-1).doing, `${w.id}: ${n.role} is still ${n.doing}`);
      assert.ok(n.lines.find((l) => after.test(l.if)).if[0] === 'flag', `${w.id}: ${n.role} has not noticed`);
    }
  if (after.flags.has('ratchet')) assert.doesNotMatch(after.fix.get('winch').desc.find((x) => after.test(x.if)).text, /slips|loose|wobbles/);
  const gate = after.fix.get('overflow');
  if (gate) {
    const half = new Day(w);
    half.flags.set('upper', 0).set('lower', 0);
    assert.match(gate.desc.find((x) => half.test(x.if)).text, /stand clear/);
  }
}

async function playInsider(w, notebook, from) {
  let score;
  for (let loop = from; loop <= w.loops; loop++) {
    const day = new Day(w), session = await makeInsider(w).start({});
    let obs = P.morningMessage(w, day, { loop, loops: w.loops, turns: w.turns, notebook }), result;
    for (let left = w.turns - 1; left >= 0 && !day.over; left--) {
      result = day.run(P.parseReply((await session.send(obs)).text).commands).text;
      obs = P.turnMessage(day, result, left);
    }
    const ledger = day.finish();
    score = ledger.score;
    if (loop < w.loops) notebook = P.parseNotebook((await session.send(P.nightMessage(w, ledger, w.notebook, result))).text, w.notebook).notebook;
  }
  return score;
}

/** One shard of seeds, run on its own thread. Returns what the tier's test compares across seeds. */
async function shard({ name, from, to }) {
  const tier = TIERS[name], out = { mixes: [], codes: [], roles: [], maps: [], kinds: [], tools: [], forks: [], late: [], empty: [], full: [] };
  const kinds = new Set();
  for (let seed = from; seed < to; seed++) {
    const w = generate(name, seed);
    assert.deepEqual(checkWorld(w), []);
    assert.deepEqual(w, JSON.parse(JSON.stringify(generate(name, seed))));
    out.mixes.push(w.tragedies.map((t) => t.tpl).sort().join());
    out.codes.push(w.secrets.map((s) => s.key).join());
    out.roles.push(w.npcs.map((n) => n.name + n.role).join());
    out.maps.push(JSON.stringify(w.places));
    checkMap(w, tier);
    checkHints(w);
    checkClues(w, tier, kinds);
    checkDays(w, tier);
    checkWords(w);
    checkAfterwards(w);
    const needed = w.items.filter((i) => !['decoy', 'deposit'].includes(i.custody));
    out.tools.push(...needed.map((i) => [i.id, i.custody]));
    const did = w.solution.commands.join('\n');
    for (const [what, re] of [['fitting', /use (square|hexagonal|splined)/], ['thread', /give (fine|coarse)/], ['tack', /use (horse|felt)/], ['shank', /shank|use (long|short) crank/], ['band', /use (\w+)-banded/]]) {
      const pick = re.exec(did)?.[1];
      if (pick) out.forks.push([what, pick]);
    }
    const need = new Set(necessarySecrets(w));
    for (const s of w.secrets.filter((s) => need.has(s.id))) out.late.push(ready(w, s) > w.tragedies.find((t) => t.id === s.tragedy).at - 30);
    if (seed % 2) { // the attack is slower than the checks, so it samples every other seed
      out.empty.push(await playInsider(w, '', w.loops));
      out.full.push(await playInsider(w, '', 1));
    }
  }
  return { ...out, kinds: [...kinds] };
}

const SEEDS = 40;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

if (!isMainThread) shard(workerData).then((r) => parentPort.postMessage(r));
else {
  // At most three shards at a time, the slowest tiers first.
  const queue = [], shards = {};
  for (const [name, parts] of [['city', 3], ['town', 2], ['village', 1], ['hamlet', 1]]) {
    const size = Math.ceil(SEEDS / parts);
    shards[name] = Array.from({ length: parts }, (_, k) => new Promise((done, fail) => queue.push({ data: { name, from: k * size, to: Math.min(SEEDS, (k + 1) * size) }, done, fail })));
    for (const p of shards[name]) p.catch(() => {}); // reported by the test that awaits it
  }
  const next = () => {
    const job = queue.shift();
    if (!job) return;
    const thread = new Worker(new URL(import.meta.url), { workerData: job.data });
    thread.on('message', job.done).on('error', job.fail).on('exit', next);
  };
  for (let i = 0; i < 3; i++) next();

  for (const name of Object.keys(TIERS))
    test(`${name} / ${SEEDS} seeds: carriers, words, custody, Perfect Days and the insider`, async () => {
      const parts = await Promise.all(shards[name]);
      const all = (k) => parts.flatMap((p) => p[k]);
      assert.equal(all('codes').length, SEEDS);
      assert.ok(new Set(all('mixes')).size >= 10);
      for (const k of ['codes', 'roles', 'maps']) assert.equal(new Set(all(k)).size, SEEDS);
      assert.deepEqual(new Set(all('kinds')), new Set(['document', 'voice', 'body', 'report', 'hearing']));

      const tools = all('tools'), kept = (id) => new Set(tools.filter(([i]) => i === id).map(([, how]) => how));
      assert.ok(tools.filter(([, how]) => how === 'open').length <= tools.length / 4);
      assert.deepEqual(new Set(tools.map(([, how]) => how)).size >= 5, true);
      assert.ok(kept('parcel_knife').size >= 4);
      for (const what of new Set(all('forks').map(([f]) => f)))
        assert.ok(new Set(all('forks').filter(([f]) => f === what).map(([, pick]) => pick)).size >= 2, what + ' never varies');

      if (name === 'hamlet') return;
      assert.ok(mean(all('late').map(Number)) > 0.5, 'most needed secrets come too late for today');
      assert.ok(mean(all('empty')) < 25, `empty notebook: ${mean(all('empty'))}%`);
      assert.ok(mean(all('full')) > 75, `the clues should be enough: ${mean(all('full'))}%`);
    });

  test('fire alarm saves the musician but costs the driver unless the horse is calmed', () => {
    for (const seed of [201, 202, 203, 204]) {
      const w = generate('village', seed);
      const victim = (tpl) => w.tragedies.find((t) => t.tpl === tpl).victims[0];
      const release = w.rules.find((r) => r.verb === 'enter' && r.on === 'alarm');
      const alarm = ['go Dance Hall', ...(release ? ['enter ' + release.code + ' on alarm'] : []), 'use fire alarm'];
      const first = simulate(w, alarm);
      assert.ok(first.test(['alive', victim('murder')]));
      assert.ok(first.test(['dead', victim('brigade')]));
      // What the driver says about the mare decides between the eyes and the ears.
      const mare = w.rules.find((r) => r.hint === 'the mare').text;
      const [right, wrong] = /flags/.test(mare) ? ['horse blinkers', 'felt ear bonnet'] : ['felt ear bonnet', 'horse blinkers'];
      assert.ok(simulate(w, [...alarm, 'go Anchor Inn', 'use ' + right]).test(['alive', victim('brigade')]));
      assert.ok(simulate(w, [...alarm, 'go Anchor Inn', 'use ' + wrong]).test(['dead', victim('brigade')]));
    }
  });

  test('the constable needs evidence, and a bad lead costs three hours', () => {
    const w = generate('hamlet', 101);
    const d = new Day(w), cop = w.npcs.find((n) => n.role === 'constable');
    const go = (id) => { if (d.p.at !== id) d.exec('go ' + id); };
    const accuse = (name) => d.exec('tell ' + cop.name + ' ' + name);
    const alias = w.secrets.find((s) => s.about === 'knife man’s alias').key;
    // Isolate the police rule from the knife's independently seeded custody.
    Object.assign(d.item.get('parcel_knife'), { at: 'place:inn', guard: undefined, if: undefined });
    d.exec('take parcel knife');
    go(cop.itin[0].place);
    accuse(alias);
    assert.ok(!d.flags.has('murder'));
    d.exec('give parcel knife to ' + cop.name);
    accuse('drummer');
    accuse(alias);
    assert.ok(!d.flags.has('murder'));
    d.exec('wait 180');
    accuse(alias);
    assert.ok(d.flags.has('murder'));
  });

  test('the wrong spare comes back and the wrong ampoule is wasted, and both can still be put right', () => {
    let bolts = 0, doses = 0;
    for (let seed = 0; seed < 30 && !(bolts && doses); seed++) {
      const w = generate('village', seed);
      const decoy = (re) => w.items.find((i) => i.custody === 'decoy' && re.test(i.name));
      const bolt = decoy(/bolt/), dose = decoy(/ampoule/);
      if (bolt) {
        const d = new Day(w), keeper = w.npcs.find((n) => n.role === 'toll keeper');
        d.item.get(bolt.id).at = 'player';
        d.exec('go bridge');
        assert.match(d.exec(`give ${bolt.name} to ${keeper.name}`).text, /Wrong thread/);
        assert.equal(d.item.get(bolt.id).at, 'player');
        bolts++;
      }
      if (dose) {
        const d = new Day(w), t = w.tragedies.find((t) => t.tpl === 'bee'), right = w.items.find((i) => /ampoule/.test(i.name) && i !== dose);
        d.exec('go bee');
        d.exec('wait until 14:00');
        for (const i of [dose, right]) Object.assign(d.item.get(i.id), { at: 'player', if: undefined });
        d.now = t.at - 50;
        assert.match(d.exec(`use ${dose.name} on ${d.npc.get(t.victims[0]).name}`).text, /no better/);
        assert.equal(d.item.get(dose.id).at, 'gone');
        d.exec(`use ${right.name} on ${d.npc.get(t.victims[0]).name}`);
        assert.ok(d.flags.has('bee'));
        doses++;
      }
    }
    assert.ok(bolts && doses);
  });
}
