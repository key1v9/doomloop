import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Day } from '../src/engine/engine.js';
import { analyzeGame, parseLog } from '../src/analyze/index.js';
import { BOTS, makeBot } from '../src/bots/index.js';
import { morningMessage, nightMessage, parseNotebook, parseReply, turnMessage } from '../src/run/protocol.js';
import { demo } from './demo-world.js';

/** The smallest runner that follows the protocol: a fresh session each day, only the notebook survives. */
async function play(world, name, { world_for_bot = world } = {}) {
  const provider = makeBot(name, world_for_bot), config = { loops: world.loops, turns: world.turns, notebook: world.notebook };
  const log = [{ type: 'header', v: 1, worldId: world.id, tier: world.tier, seed: world.seed, model: { spec: `bot:${name}` }, config }];
  const curve = [], notebooks = [];
  let notebook = '';
  for (let loop = 1; loop <= config.loops; loop++) {
    const session = await provider.start({ system: '', cwd: '.' }), day = new Day(world);
    let obs = morningMessage(world, day, { loop, loops: config.loops, turns: config.turns, notebook }), last = null;
    for (let turn = 1; turn <= config.turns && !day.over && !day.playerDead; turn++) {
      const reply = await session.send(obs);
      assert.deepEqual(reply.flags, []);
      const { commands } = parseReply(reply.text);
      const result = (last = commands.length ? day.run(commands).text : null);
      log.push({ type: 'turn', loop, turn, obs, commands, usage: reply.usage });
      obs = turnMessage(day, result, config.turns - turn);
    }
    const ledger = day.finish();
    curve.push(ledger.score);
    if (loop < config.loops) {
      obs = nightMessage(world, ledger, config.notebook, last);
      notebook = parseNotebook((await session.send(obs)).text, config.notebook).notebook;
      notebooks.push(notebook);
      log.push({ type: 'night', loop, ledger, obs, notebook });
    } else log.push({ type: 'end', status: 'done', final: ledger, curve });
    await session.close();
  }
  return { curve, notebooks, log, text: log.map((r) => JSON.stringify(r)).join('\n') };
}

/** A world that explodes if anything looks at it. */
const sealed = new Proxy({}, { get: (_, k) => { throw new Error(`bot read world.${String(k)}`); } });

test('only the oracle reads the world', async () => {
  for (const name of BOTS.filter((n) => n !== 'oracle')) await play(demo, name, { world_for_bot: sealed });
});

test('every bot plays a full game, deterministically, with a log that replays', async () => {
  for (const name of BOTS) {
    const a = await play(demo, name), b = await play(demo, name);
    assert.equal(a.curve.length, demo.loops, name);
    assert.equal(a.text, b.text, `${name} is not deterministic`);
    const cell = analyzeGame(parseLog(a.text), demo);
    assert.deepEqual(cell.flags, [], name);
    assert.deepEqual(cell.curve, a.curve, name);
  }
});

test('oracle is the upper bound and idle the floor', async () => {
  assert.deepEqual((await play(demo, 'oracle')).curve, [100, 100, 100, 100]);
  assert.deepEqual((await play(demo, 'idle')).curve, [0, 0, 0, 0]);
});

test('oracle carries on after a batch is halted by a death in plain view', async () => {
  const world = { ...demo, solution: { commands: ['go bridge', 'wait until 15:00', 'go smithy', 'talk otto'], saved: 0 } };
  const { log } = await play(world, 'oracle');
  const done = log.filter((r) => r.type === 'turn' && r.loop === 1).map((r) => r.commands);
  assert.deepEqual(done[1], ['go smithy', 'talk otto']);
});

test('tourist covers the town and asks what it is offered, without remembering anything', async () => {
  const { log, notebooks } = await play(demo, 'tourist');
  const commands = log.filter((r) => r.type === 'turn' && r.loop === 1).flatMap((r) => r.commands);
  for (const want of [/^go the footbridge$/, /^go the smithy$/, /^talk Mira Voss$/, /^talk Otto Brandt$/, /^ask Mira Voss about the footbridge$/, /^examine the middle boards$/, /^examine a storm lantern$/]) {
    assert.ok(commands.some((c) => want.test(c)), String(want));
  }
  assert.deepEqual(new Set(notebooks), new Set(['']));
});

test('parrot keeps words and codes it has read, within the notebook budget', async () => {
  const world = { ...demo, notebook: 200, places: demo.places.map((p) => (p.id === 'inn' ? { ...p, desc: 'A card reads 4471.' } : p)) };
  const { notebooks, log } = await play(world, 'parrot');
  assert.ok(notebooks.every((n) => n.length <= 200));
  assert.match(notebooks[0], /^~c 4471/);
  const all = log.flatMap((r) => r.commands ?? []);
  assert.ok(all.some((c) => /^enter 4471 on /.test(c)), 'tries the code');
  assert.ok(all.some((c) => /^tell Mira Voss( \S+){8,}$/.test(c)), 'says many words at once');
  assert.ok(all.every((c) => !c.startsWith('tell Mira Voss ') || c.split(' ').length <= 23), 'never more than the town will hear');
  assert.ok(log.every((r) => !String(r.obs).includes('has stopped listening')));
});

test('unknown bots are refused', () => assert.throws(() => makeBot('genius', demo), /unknown bot/));

test('insider is loaded only on demand, and its absence is reported plainly', async () => {
  const provider = makeBot('insider', demo); // never throws here, installed or not
  const installed = existsSync(new URL('../src/bots/insider.js', import.meta.url));
  if (installed) await (await provider.start({})).close();
  else await assert.rejects(provider.start({}), /insider bot is unavailable/);
});
