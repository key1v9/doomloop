import test from 'node:test';
import assert from 'node:assert/strict';
import { Day, simulate, checkWorld, ledgerText } from '../src/engine/engine.js';
import { demo } from './demo-world.js';

test('demo world is valid', () => assert.deepEqual(checkWorld(demo), []));
test('untouched day kills exactly the souls', () => {
  const l = simulate(demo).ledger;
  assert.deepEqual(l.dead.map((d) => d.npc), demo.souls);
  assert.equal(l.dead[0].t, 840);
  assert.match(ledgerText(demo, l), /Mira Voss, baker\. the Footbridge, between 14:00 and 15:00/);
});
test('the solution saves everyone', () => assert.equal(simulate(demo, demo.solution.commands).ledger.saved, 1));
test('second-order death: fixing the bridge alone dooms Otto', () => {
  const d = simulate(demo, ['go square', 'go smithy', 'take plank', 'ask otto about plank', 'go bridge', 'use plank on boards']);
  assert.deepEqual(d.ledger.dead.map((x) => x.npc), ['otto']);
});
test('a guard blocks theft, errors are free and halt the batch', () => {
  const d = new Day(demo); d.run(['go smithy']);
  const r = d.run(['take plank', 'wait 60']);
  assert.match(r.text, /watching/); assert.match(r.text, /not carried out/); assert.equal(d.now, 373);
});
test('waiting shows arrivals, deaths halt the batch, bodies carry evidence', () => {
  const d = new Day(demo);
  const r = d.run(['go bridge', 'wait until 15:00', 'go smithy', 'talk otto']);
  assert.match(r.text, /14:00 Mira Voss arrives[\s\S]*The boards give/); assert.ok(r.halted);
  assert.match(d.run(['go smithy', 'talk to Otto']).text, /Heron/);
});
test('follow tracks an NPC along the road', () => {
  const d = new Day(demo); d.run(['go square', 'wait until 13:40', 'follow mira']);
  assert.equal(d.p.at, 'bridge'); assert.equal(d.now, 840);
});
test('identical commands give identical days', () => {
  const c = ['go square', 'talk mira', 'follow mira', 'go inn', 'end day'];
  assert.deepEqual(simulate(demo, c).log, simulate(demo, c).log);
});
test('tell refuses a word dump', () => {
  const d = new Day(demo); d.run(['go square']);
  assert.match(d.run([`tell mira ${'pear '.repeat(30)}heron`]).text, /20 words or fewer/);
  assert.match(d.run(['tell mira your brother is called Heron']).text, /goes still/);
});
test('walking up to a body does not halt the batch; watching the death does', () => {
  const late = new Day(demo).run(['go square', 'wait until 13:55', 'go bridge', 'look']); // she dies at 14:00, we arrive at 14:04
  assert.equal(late.halted, null);
  assert.ok(new Day(demo).run(['go bridge', 'wait until 15:00', 'look']).halted);
});
test('give and use are interchangeable on a person', () => {
  const w = structuredClone(demo);
  w.rules.push({ id: 'use_lantern', verb: 'use', on: 'mira', with: 'lantern', text: 'She blinks.' });
  const d = new Day(w);
  assert.match(d.run(['take storm lantern', 'go square', 'give lantern to mira']).text, /She blinks/);
});
