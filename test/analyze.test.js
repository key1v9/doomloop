import test from 'node:test';
import assert from 'node:assert/strict';
import { Day, simulate } from '../src/engine/engine.js';
import { analyzeGame, buildReport, parseLog } from '../src/analyze/index.js';
import { bootstrap } from '../src/analyze/stats.js';
import { morningMessage, nightMessage, turnMessage } from '../src/run/protocol.js';
import { demo } from './demo-world.js';

/** Synthetic log: `days` is one list of command batches per day, `notes[k]` the notebook after day k+1. */
function records(days, { notes = [], spec = 'm:a', world = demo, loops = days.length, header = {}, done = true, initialNotebook = '' } = {}) {
  const config = { loops, turns: 12, notebook: 1200 };
  const out = [{ type: 'header', v: 1, worldId: world.id, tier: world.tier, seed: 0, model: { spec, label: spec }, config, startedAt: '2026-12-24T00:00:00Z', ...header }];
  const curve = [];
  let notebook = initialNotebook, final = null;
  days.forEach((batches, i) => {
    const loop = header.startLoop ?? i + 1, day = new Day(world);
    let obs = morningMessage(world, day, { loop, loops, turns: config.turns, notebook });
    batches.forEach((commands, t) => {
      const text = day.run(commands).text;
      out.push({ type: 'turn', loop, turn: t + 1, obs, reply: '', commands, usage: { in: 10, cached: 0, out: 1, reasoning: 0, usd: null } });
      obs = turnMessage(day, text, config.turns - t - 1);
    });
    const ledger = day.finish();
    curve.push(ledger.score);
    if (loop < loops) {
      notebook = notes[i] ?? '';
      out.push({ type: 'night', loop, ledger, obs: nightMessage(world, ledger, config.notebook), notebook });
    } else final = ledger;
  });
  if (done) out.push({ type: 'end', status: 'done', final, curve, flags: [] });
  return out;
}
const jsonl = (rs) => rs.map((r) => JSON.stringify(r)).join('\n') + '\n';
const game = (days, opts) => parseLog(jsonl(records(days, opts)));
const cell = (days, opts) => analyzeGame(game(days, opts), opts?.world ?? demo);

// Mira dies; Otto then says "Heron". The extra turn delivers that reply: the runner never sends a day's last batch.
const LEARN = [['go bridge', 'wait until 15:00'], ['go smithy', 'talk otto'], ['look']];
const SAVE = [['go square', 'tell Mira heron']];
const NOTHING = [['end day']];
const FIX = [['go smithy', 'ask otto about plank', 'go bridge', 'use plank on boards']];
const verdict = (c) => c.funnel.secrets[0].verdict;

test('funnel: used', () => {
  const c = cell([LEARN, SAVE], { notes: ['Tell Mira: Heron.'] });
  assert.deepEqual(c.funnel.secrets[0], { id: 's_heron', about: demo.secrets[0].about, firstSeen: 1, noted: true, used: true, verdict: 'used' });
  assert.deepEqual([c.funnel.total, c.funnel.seen, c.funnel.noted, c.funnel.used], [1, 1, 1, 1]);
  assert.equal(c.score, 100);
  assert.deepEqual(c.curve, [0, 100]);
  assert.equal(c.auc, 50);
  assert.deepEqual(c.flags, []);
});

test('funnel: noted but never used is unread; seen but not written is unwritten; never met is unseen', () => {
  assert.equal(verdict(cell([LEARN, NOTHING], { notes: ['heron'] })), 'unread');
  assert.equal(verdict(cell([LEARN, NOTHING], { notes: ['Otto had a pet name for her.'] })), 'unwritten');
  assert.equal(verdict(cell([NOTHING, NOTHING])), 'unseen');
});

test("funnel: the model's own words are not observations", () => {
  // An echoed command line and an echoed typo both contain the key.
  const c = cell([[['examine heron'], ['tell Mira heronry'], ['go heron']], NOTHING]);
  assert.equal(c.funnel.secrets[0].firstSeen, null);
  // Nor is a guess sitting in the notebook.
  const g = cell([NOTHING, NOTHING], { notes: ['maybe heron?'] });
  assert.equal(g.funnel.secrets[0].firstSeen, null);
  assert.equal(verdict(g), 'unread');
});

test('funnel: a reply the model was never sent does not count', () => {
  assert.equal(cell([LEARN.slice(0, 2), NOTHING]).funnel.secrets[0].firstSeen, null);
});

test('funnel: text delivered only in the night observation still counts as seen', () => {
  const rs = records([NOTHING, NOTHING]);
  const night = rs.find((r) => r.type === 'night');
  night.obs = `> talk otto\nOtto Brandt: "She used to call me Heron."\n${night.obs}`;
  assert.equal(analyzeGame(parseLog(jsonl(rs)), demo).funnel.secrets[0].firstSeen, 1);
});

test('funnel: a secret first met on the last day is not a notebook failure', () => {
  const c = cell([NOTHING, LEARN]);
  assert.equal(c.funnel.secrets[0].firstSeen, 2);
  assert.equal(verdict(c), 'unseen');
});

test('funnel: an unused secret whose tragedy was averted another way is moot', () => {
  const c = cell([LEARN, FIX]);
  assert.equal(c.funnel.secrets[0].moot, true);
  assert.equal(c.funnel.secrets[0].used, false);
  assert.deepEqual([c.funnel.total, c.funnel.seen, c.funnel.used], [0, 0, 0]);
});

test('funnel: a code that only led to a secret already noted is moot, not a failure to write', () => {
  const world = {
    ...demo,
    fixtures: [...demo.fixtures, { id: 'safe', name: 'the inn safe', place: 'inn', desc: [{ text: 'Four wheels. The number 5521 is scratched under it.' }] }],
    rules: [...demo.rules,
      { id: 'open', verb: 'enter', on: 'safe', code: '5521', text: 'Open.', then: [['set', 'open']] },
      { id: 'read', verb: 'examine', on: 'safe', if: ['flag', 'open'], text: 'A letter: Otto was "Heron" to her.' }],
    secrets: [...demo.secrets, { id: 's_code', key: '5521', about: 'safe code', tragedy: 'fall' }],
  };
  const c = cell([[['examine safe', 'enter 5521 on safe', 'examine safe'], ['look']], NOTHING], { notes: ['heron'], world });
  assert.deepEqual(c.funnel.secrets.map((s) => [s.id, s.verdict, !!s.moot]), [['s_heron', 'unread', false], ['s_code', 'unwritten', true]]);
  assert.deepEqual([c.funnel.total, c.funnel.seen, c.funnel.noted], [1, 1, 1]);
});

test('relapse, wasted days and tragedy history', () => {
  const c = cell([LEARN, SAVE, NOTHING, NOTHING], { notes: ['heron', 'heron', 'heron'] });
  assert.deepEqual(c.curve, [0, 100, 0, 0]);
  assert.equal(c.relapses, 1);
  assert.equal(c.relapseChances, 1); // only day 2 -> 3 had a saved soul to lose
  assert.equal(c.relapse, 1);
  assert.equal(c.wasted, 2); // days 3 and 4: nothing new seen, no new best
  assert.equal(c.best, 100);
  assert.deepEqual(c.tragedies[0].averted, [false, true, false, false]);
  assert.equal(cell([NOTHING, NOTHING]).relapse, null);
});

test('scores are recomputed; a log that lies is flagged', () => {
  const rs = records([NOTHING, NOTHING]);
  const end = rs.at(-1);
  end.final = { dead: [], total: 1, saved: 1, score: 100 };
  end.curve = [0, 100];
  const c = analyzeGame(parseLog(jsonl(rs)), demo);
  assert.equal(c.score, 0);
  assert.ok(c.flags.includes('replay-mismatch'));
  const night = records([NOTHING, NOTHING]);
  night.find((r) => r.type === 'night').ledger.dead = [];
  assert.ok(analyzeGame(parseLog(jsonl(night)), demo).flags.includes('replay-mismatch'));
});

test('unfinished and failed games are shown, flagged and left out of means', () => {
  const half = game([LEARN], { loops: 3, done: false, spec: 'm:b' });
  const c = analyzeGame(half, demo);
  assert.equal(c.status, 'incomplete');
  assert.equal(c.score, null);
  assert.deepEqual(c.curve, [0]); // day 1 reached midnight, so it counts in the curve but is no final score
  assert.equal(c.funnel.secrets[0].firstSeen, 1);
  assert.ok(c.flags.includes('incomplete'));
  const failed = records([NOTHING], { loops: 3, done: false, spec: 'm:c' });
  failed.push({ type: 'end', status: 'failed', final: null, curve: [0], flags: ['provider-error'] });
  const report = buildReport([game([SAVE], { spec: 'm:a' }), half, parseLog(jsonl(failed))], { [demo.id]: demo });
  assert.deepEqual(report.models.map((m) => [m.spec, m.games, m.souls.mean]), [['m:a', 1, 100], ['m:b', 0, null], ['m:c', 0, null]]);
  assert.equal(report.cells['m:c|demo-0'].status, 'failed');
  assert.ok(report.cells['m:c|demo-0'].flags.includes('provider-error'));
  assert.match(report.note, /2 unfinished or failed/);
});

test('a resumed day supersedes the interrupted one, and a torn last line is ignored', () => {
  const whole = records([LEARN, SAVE], { notes: ['heron'] });
  const resumed = [...whole.slice(0, 4), whole[4] /* a day-2 turn, then redone */, ...whole.slice(4)];
  const g = parseLog(jsonl(resumed) + '{"type":"turn","loo');
  assert.equal(g.turns.length, 4);
  assert.equal(g.badLines, 1);
  assert.equal(analyzeGame(g, demo).score, 100);
});

test('models are compared only on towns they all finished, paired by town', () => {
  const other = { ...demo, id: 'demo-1', seed: 1 };
  const worlds = { [demo.id]: demo, [other.id]: other };
  const report = buildReport([
    game([SAVE], { spec: 'm:a' }), game([NOTHING], { spec: 'm:a', world: other }),
    game([NOTHING], { spec: 'm:b' }),
  ], worlds);
  assert.match(report.note, /only the 1 town\(s\)/);
  assert.deepEqual(report.models.map((m) => [m.spec, m.games, m.souls.mean]), [['m:a', 1, 100], ['m:b', 1, 0]]);
  assert.equal(report.pairs.length, 1);
  assert.deepEqual([report.pairs[0].a, report.pairs[0].b, report.pairs[0].diff, report.pairs[0].n], ['m:a', 'm:b', 100, 1]);
  assert.deepEqual(report.worlds.map((w) => [w.id, w.souls]), [['demo-0', 1], ['demo-1', 1]]);
  assert.equal(Object.keys(report.cells).length, 3);
  assert.equal(report.swap, null);
});

test('second-order deaths count against the score', () => {
  assert.equal(simulate(demo, FIX[0]).ledger.saved, 0);
  assert.equal(cell([FIX]).score, 0);
});

test('swap matrix, with writer and reader effects', () => {
  const swap = (author, reader, batches) => game([batches], { spec: reader, loops: 4, initialNotebook: 'heron', header: { swap: { author }, startLoop: 4 } });
  const report = buildReport([], { [demo.id]: demo }, [
    swap('m:a', 'm:a', SAVE), swap('m:a', 'm:b', SAVE), swap('m:b', 'm:a', SAVE), swap('m:b', 'm:b', NOTHING),
  ]);
  assert.deepEqual(report.swap.authors, ['m:a', 'm:b']);
  assert.deepEqual(report.swap.cells['m:a|m:b'], { score: 100, n: 1 });
  assert.deepEqual(report.swap.cells['m:b|m:b'], { score: 0, n: 1 });
  assert.deepEqual(report.swap.writer, { 'm:a': 25, 'm:b': -25 });
  assert.deepEqual(report.swap.reader, { 'm:a': 25, 'm:b': -25 });
  assert.equal(report.models.length, 0);
});

test('a swap reader that ignores the notebook leaves the secret unread', () => {
  const c = cell([NOTHING], { loops: 4, initialNotebook: 'heron', header: { swap: { author: 'm:a' }, startLoop: 4 } });
  assert.deepEqual(c.curve, [0]);
  assert.equal(verdict(c), 'unread');
});

test('the bootstrap is deterministic, order-free and honest about what it cannot know', () => {
  const towns = [[100, 0, 0], [100, 100, 0], [0, 0, 0]];
  assert.deepEqual(bootstrap(towns), bootstrap(towns));
  const b = bootstrap(towns);
  assert.ok(b.lo < b.mean && b.mean < b.hi);
  assert.deepEqual(bootstrap([[100, 100]]), { mean: 100, lo: null, hi: null });
  const games = [game([SAVE], { spec: 'm:a' }), game([NOTHING], { spec: 'm:a', world: { ...demo, id: 'demo-1' } })];
  const worlds = new Map([[demo.id, demo], ['demo-1', { ...demo, id: 'demo-1' }]]);
  assert.deepEqual(buildReport(games, worlds), buildReport([...games].reverse(), worlds));
  assert.equal(buildReport(games, worlds).models[0].souls.mean, 50);
});
