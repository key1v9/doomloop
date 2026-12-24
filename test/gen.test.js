import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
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
    place: w.places.find((p) => p.id === item.at.slice(6)).name.toLowerCase(),
  }));
  for (const line of hints) {
    assert.doesNotMatch(line, /\d{1,2}:\d{2}|\(\d+\s*min|(?:after|before)\s+\d|undefined/i);
    const lower = line.toLowerCase();
    for (const { tool, place } of loans) {
      assert.ok(!(lower.includes(tool) && lower.includes(place)), w.id + ' gives away a pickup in ' + line);
    }
  }
  for (const f of w.fixtures) {
    for (const d of f.desc) assert.doesNotMatch(d.text, /(?:use|give|enter|tell|take|ask|examine)/i);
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
  assert.equal(Math.max(...w.tragedies.filter((t) => t.tpl !== 'dam').map((t) => t.secrets.length)), tier.depth);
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
    const used = w.rules.filter((r) => r.with === 'spanner' && perfect.fired.some((l) => l.rule === r.id));
    assert.ok(new Set(used.map((r) => r.on)).size >= (w.tier === 'town' ? 3 : 2));
    const secondary = w.tragedies.filter((t) => t.secondOrder);
    assert.ok(secondary.length >= (w.tier === 'town' ? 2 : 1));
    const unprotected = simulate(
      w,
      commands.filter((c) => !/earthing|capstan/.test(c)),
    );
    for (const t of secondary.filter((t) => t.tpl !== 'brigade')) {
      assert.ok(unprotected.dead.some((d) => t.victims.includes(d.npc)));
    }
  }
}

for (const [name, tier] of Object.entries(TIERS)) {
  test(name + ' / 40 seeds: reproducibility, carriers, roads, causal rescues and Perfect Days', () => {
    const mixes = new Set(),
      codes = new Set(),
      roles = new Set(),
      maps = new Set(),
      kinds = new Set();
    for (let seed = 0; seed < 40; seed++) {
      const w = generate(name, seed);
      assert.deepEqual(checkWorld(w), []);
      assert.deepEqual(w, JSON.parse(JSON.stringify(generate(name, seed))));
      mixes.add(
        w.tragedies
          .map((t) => t.tpl)
          .sort()
          .join(),
      );
      codes.add(w.secrets.map((s) => s.key).join());
      roles.add(w.npcs.map((n) => n.name + n.role).join());
      maps.add(JSON.stringify(w.places));
      checkMap(w, tier);
      checkHints(w);
      checkClues(w, tier, kinds);
      checkDays(w, tier);
    }
    assert.ok(mixes.size >= 10);
    for (const set of [codes, roles, maps]) assert.equal(set.size, 40);
    assert.deepEqual(kinds, new Set(['document', 'voice', 'body', 'report', 'hearing']));
  });
}

test('fire alarm saves the musician but costs the driver unless the horse is calmed', () => {
  const w = generate('village', 201);
  const victim = (tpl) => w.tragedies.find((t) => t.tpl === tpl).victims[0];
  const alarm = ['go Dance Hall', 'use fire alarm'];
  const first = simulate(w, alarm);
  assert.ok(first.test(['alive', victim('murder')]));
  assert.ok(first.test(['dead', victim('brigade')]));
  const second = simulate(w, [...alarm, 'go Anchor Inn', 'use horse blinkers']);
  assert.ok(second.test(['alive', victim('brigade')]));
});

test('the constable needs evidence, and a bad lead costs three hours', () => {
  const w = generate('hamlet', 101);
  const d = new Day(w),
    cop = w.npcs.find((n) => n.role === 'constable');
  const go = (id) => {
    if (d.p.at !== id) d.exec('go ' + id);
  };
  const accuse = (name) => d.exec('tell ' + cop.name + ' ' + name);
  const alias = w.secrets.find((s) => s.tragedy === 'murder').key;
  go(w.items.find((i) => i.id === 'knife').at.slice(6));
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

test('published worlds match the generator and replay without deaths', () => {
  for (const id of ['hamlet-101', 'village-201', 'village-202', 'town-301']) {
    const w = JSON.parse(readFileSync(new URL('../worlds/' + id + '.json', import.meta.url), 'utf8'));
    assert.equal(w.id, id);
    assert.deepEqual(w, generate(w.tier, w.seed));
    assert.equal(simulate(w, w.solution.commands).ledger.score, 100);
  }
});
