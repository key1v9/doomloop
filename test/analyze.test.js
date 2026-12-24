import test from 'node:test';
import assert from 'node:assert/strict';
import { Day, simulate } from '../src/engine/engine.js';
import { analyzeGame, buildReport, parseLog } from '../src/analyze/index.js';
import { bootstrap } from '../src/analyze/stats.js';
import { morningMessage, nightMessage, turnMessage } from '../src/run/protocol.js';
import { demo } from './demo-world.js';

/** Synthetic log: `days` is one list of command batches per day, `notes[k]` the notebook after day k+1. */
function records(days, { notes = [], spec = 'm:a', world = demo, loops = days.length, header = {}, done = true, initialNotebook = '', turns = 12 } = {}) {
  const config = { loops, turns, notebook: 1200 };
  const out = [{ type: 'header', v: 1, worldId: world.id, tier: world.tier, seed: 0, model: { spec, label: spec }, config, startedAt: '2026-12-24T00:00:00Z', ...header }];
  const curve = [];
  let notebook = initialNotebook, final = null;
  days.forEach((batches, i) => {
    const loop = header.startLoop ?? i + 1, day = new Day(world);
    let obs = morningMessage(world, day, { loop, loops, turns: config.turns, notebook }), last = null;
    batches.forEach((commands, t) => {
      const text = (last = day.run(commands).text);
      out.push({ type: 'turn', loop, turn: t + 1, obs, reply: '', commands, usage: { in: 10, cached: 0, out: 1, reasoning: 0, usd: null } });
      obs = turnMessage(day, text, config.turns - t - 1);
    });
    const ledger = day.finish();
    curve.push(ledger.score);
    if (loop < loops) {
      notebook = notes[i] ?? '';
      out.push({ type: 'night', loop, ledger, obs: nightMessage(world, ledger, config.notebook, last), notebook });
    } else final = ledger;
  });
  if (done) out.push({ type: 'end', status: 'done', final, curve, flags: [] });
  return out;
}
const jsonl = (rs) => rs.map((r) => JSON.stringify(r)).join('\n') + '\n';
const game = (days, opts) => parseLog(jsonl(records(days, opts)));
const cell = (days, opts) => analyzeGame(game(days, opts), opts?.world ?? demo);

const LEARN = [['go bridge', 'wait until 15:00'], ['go smithy', 'talk otto']]; // Mira dies; Otto then says "Heron"
const SAVE = [['go square', 'tell Mira heron']];
const NOTHING = [['end day']];
const FIX = [['go smithy', 'ask otto about plank', 'go bridge', 'use plank on boards']];
const towns = (n) => Array.from({ length: n }, (_, i) => ({ ...demo, id: `demo-${i}`, seed: i }));
const byId = (list) => Object.fromEntries(list.map((w) => [w.id, w]));
const verdict = (c) => c.funnel.secrets[0].verdict;

test('funnel: used', () => {
  const c = cell([LEARN, SAVE], { notes: ['Tell Mira: Heron.'] });
  assert.deepEqual(c.funnel.secrets[0], { id: 's_heron', about: demo.secrets[0].about, firstSeen: 1, seen: true, noted: true, used: true, verdict: 'used' });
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

test('funnel: the last reply of the final day is never delivered, so it does not count', () => {
  assert.equal(cell([NOTHING, LEARN]).funnel.secrets[0].firstSeen, null);
});

test('funnel: text delivered only in the night observation still counts as seen', () => {
  assert.equal(cell([LEARN, NOTHING]).funnel.secrets[0].firstSeen, 1);
});

test('funnel: a secret first met on the last day is not a notebook failure', () => {
  const c = cell([NOTHING, [...LEARN, ['look']]]);
  assert.equal(c.funnel.secrets[0].firstSeen, 2);
  assert.equal(verdict(c), 'unseen');
});

test('funnel: found and used on the last day without the notebook is same-day, and stages do not nest', () => {
  // Otto lets the name slip in the morning, so it can be heard and used on one day.
  const world = { ...demo, npcs: demo.npcs.map((n) => (n.id === 'otto' ? { ...n, lines: [{ text: '"Heron, she called me."' }] } : n)) };
  const c = cell([NOTHING, [['go smithy', 'talk otto'], ...SAVE]], { world });
  assert.equal(c.funnel.secrets[0].noted, false);
  assert.equal(verdict(c), 'same-day');
  assert.deepEqual([c.funnel.seen, c.funnel.noted, c.funnel.used], [1, 0, 1]);
  assert.deepEqual(c.funnel.verdicts, { used: 0, 'same-day': 1, unread: 0, unwritten: 0, unseen: 0 });
});

test('funnel: a brush-off is not use', () => {
  const world = { ...demo, rules: [{ id: 'shrug', verb: 'tell', on: 'otto', say: [['heron']], text: '"Who asked you?"' }, ...demo.rules] };
  const c = cell([LEARN, [['go smithy', 'tell Otto heron']]], { notes: ['heron'], world });
  assert.equal(c.funnel.secrets[0].used, false);
  assert.equal(verdict(c), 'unread');
});

test('funnel: an unused secret is moot when its tragedy was averted another way at no cost', () => {
  const world = { ...demo, events: demo.events.filter((e) => e.id !== 'otto_debt') };
  const c = cell([LEARN, FIX], { world });
  assert.equal(c.funnel.secrets[0].moot, true);
  assert.equal(c.funnel.secrets[0].used, false);
  assert.deepEqual([c.funnel.total, c.funnel.seen, c.funnel.used], [0, 0, 0]);
});

test('funnel: a substitute remedy that costs a second-order death leaves the secret counted', () => {
  // In the demo, mending the bridge saves Mira and dooms Otto; telling her the name would not have.
  const c = cell([LEARN, FIX]);
  assert.ok(!c.funnel.secrets[0].moot);
  assert.equal(c.funnel.total, 1);
  // Same when the death waits on a flag that only the substitute sets (an alarm, say).
  const alarm = {
    ...demo,
    rules: demo.rules.map((r) => (r.id === 'fix_bridge' ? { ...r, then: [...r.then, ['set', 'racket']] } : r)),
    events: demo.events.map((e) => (e.id === 'otto_debt' ? { ...e, if: ['all', ['alive', 'otto'], ['flag', 'racket']] } : e)),
  };
  assert.ok(!cell([LEARN, FIX], { world: alarm }).funnel.secrets[0].moot);
  // A second-order death that either remedy would have caused is not the substitute's doing.
  const either = { ...demo, events: demo.events.map((e) => (e.id === 'otto_debt' ? { ...e, if: ['all', ['alive', 'mira'], ['alive', 'otto']] } : e)) };
  assert.equal(cell([LEARN, FIX], { world: either }).funnel.secrets[0].moot, true);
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
  assert.equal(report.cells['m:b|demo-0'].excluded, 'the game is not finished');
  assert.equal(report.cells['m:c|demo-0'].excluded, 'the game failed');
  assert.ok(!('excluded' in report.cells['m:a|demo-0']));
  assert.deepEqual(report.models.map((m) => m.excluded), [0, 1, 1]);
  assert.match(report.note, /Shown but not ranked/);
});

test('a resumed day supersedes the interrupted one, and a torn last line is ignored', () => {
  const whole = records([LEARN, SAVE], { notes: ['heron'] });
  const resumed = [...whole.slice(0, 4), whole[4] /* a day-2 turn, then redone */, ...whole.slice(4)];
  const g = parseLog(jsonl(resumed) + '{"type":"turn","loo');
  assert.equal(g.turns.length, 3);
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

test('the gate: only clean, replayable games with the common setup are ranked', () => {
  const tweak = (spec, opts, f) => { const rs = records([SAVE], { spec, ...opts }); f(rs); return parseLog(jsonl(rs)); };
  const clean = (spec, opts) => game([SAVE], { spec, ...opts });
  const report = buildReport([
    clean('m:a'), clean('m:b'),
    tweak('m:tool', {}, (rs) => { rs[1].flags = ['tool:Bash']; }),
    tweak('m:reroute', {}, (rs) => { rs.at(-1).flags = ['model:rerouted']; }),
    tweak('m:liar', {}, (rs) => { rs.at(-1).curve = [0]; }),
    tweak('m:silent', {}, (rs) => { delete rs.at(-1).final; }),
    tweak('m:clock', {}, (rs) => { rs[1].t1 = 999; }),
    clean('m:chatty', { turns: 0 }),
    clean('m:budget', { turns: 30 }),
    tweak('m:proto', {}, (rs) => { rs[0].protocolVersion = 1; }),
    tweak('m:world', {}, (rs) => { rs[0].worldHash = 'other'; }),
  ], { [demo.id]: demo });
  const why = Object.fromEntries(Object.values(report.cells).map((c) => [c.spec, c.excluded ?? null]));
  assert.equal(why['m:a'], null);
  assert.equal(why['m:b'], null);
  assert.match(why['m:tool'], /used a tool \(Bash\)/);
  assert.match(why['m:reroute'], /different model/);
  for (const spec of ['m:liar', 'm:silent', 'm:clock']) assert.match(why[spec], /does not give the logged result/, spec);
  assert.match(why['m:chatty'], /more replies/);
  assert.match(why['m:budget'], /budgets/);
  assert.match(why['m:proto'], /protocol 1/);
  assert.match(why['m:world'], /different contents/);
  assert.deepEqual(report.models.filter((m) => m.games).map((m) => m.spec), ['m:a', 'm:b']);
  assert.ok(report.models.filter((m) => !m.games).every((m) => m.excluded === 1 && m.souls.mean === null));
  assert.equal(report.pairs.length, 1);
});

test('turns beyond the budget are flagged and not replayed', () => {
  const c = cell([[['go square'], ['tell Mira heron']]], { turns: 1 });
  assert.ok(c.flags.includes('turn-overrun'));
  assert.equal(c.score, 0);
});

test('unreported usage stays null', () => {
  const rs = records([NOTHING]);
  rs[1].usage = { in: null, cached: null, out: 5, reasoning: null, usd: null };
  const c = analyzeGame(parseLog(jsonl(rs)), demo);
  assert.deepEqual(c.usage, { in: null, cached: null, out: 5, reasoning: null, usd: null });
  assert.equal(buildReport([parseLog(jsonl(rs))], { [demo.id]: demo }).models[0].usage.in, null);
});

test('reliance and the blank row: an empty notebook is an author, never a reader or writer effect', () => {
  const read = (author, reader, batches) => game([batches], { spec: reader, loops: 2, initialNotebook: author === 'blank' ? '' : 'heron', header: { swap: { author }, startLoop: 2 } });
  const own = (spec, batches) => game([NOTHING, batches], { spec, notes: ['heron'] });
  const report = buildReport([
    own('m:a', SAVE), own('m:b', NOTHING),
    read('blank', 'm:a', NOTHING), read('blank', 'm:b', NOTHING), read('m:a', 'm:b', SAVE), read('m:b', 'm:a', SAVE),
  ], { [demo.id]: demo });
  assert.deepEqual(report.models.map((m) => [m.spec, m.reliance, m.relianceTowns]), [['m:a', 100, 1], ['m:b', 0, 1]]);
  assert.deepEqual(report.swap.authors, ['m:a', 'm:b', 'blank']);
  assert.deepEqual(report.swap.readers, ['m:a', 'm:b']);
  // The diagonal comes from the ordinary games.
  assert.deepEqual(report.swap.cells['m:a|m:a'], { score: 100, n: 1 });
  assert.deepEqual(report.swap.cells['m:b|m:b'], { score: 0, n: 1 });
  assert.deepEqual(report.swap.cells['blank|m:a'], { score: 0, n: 1 });
  assert.deepEqual(report.swap.writer, { 'm:a': 25, 'm:b': -25 });
  assert.deepEqual(report.swap.reader, { 'm:a': 25, 'm:b': -25 });
  assert.equal(buildReport([own('m:a', SAVE)], { [demo.id]: demo }).models[0].reliance, null);
});

test('the diagonal is only added where it belongs', () => {
  const read = game([SAVE], { spec: 'bot:parrot', loops: 2, initialNotebook: 'heron', header: { swap: { author: 'm:a' }, startLoop: 2 } });
  const other = game([NOTHING], { spec: 'm:b', loops: 2, initialNotebook: 'heron', header: { swap: { author: 'm:c' }, startLoop: 2 } });
  const mains = ['m:a', 'm:b', 'm:c', 'bot:parrot'].map((spec) => game([NOTHING, SAVE], { spec, notes: ['heron'] }));
  const report = buildReport([...mains, read, other], { [demo.id]: demo });
  assert.deepEqual(Object.keys(report.swap.cells).sort(), ['m:a|bot:parrot', 'm:c|m:b']);
});

test('fewer than five towns: no interval, and the report says why', () => {
  const list = towns(5);
  const games = list.flatMap((w, i) => [
    game([i < 3 ? SAVE : NOTHING], { spec: 'm:a', world: w }),
    game([i < 1 ? SAVE : NOTHING], { spec: 'm:b', world: w }),
  ]);
  const five = buildReport(games, byId(list));
  assert.ok(five.models[0].souls.lo < 60 && five.models[0].souls.hi > 60);
  assert.ok(five.pairs[0].lo !== null);
  const four = buildReport(games.slice(0, 8), byId(list));
  assert.deepEqual(four.models[0].souls, { mean: 75, lo: null, hi: null });
  assert.deepEqual(four.pairs[0], { a: 'm:a', b: 'm:b', diff: 50, lo: null, hi: null, n: 4 });
  assert.match(four.note, /fewer than 5 towns/);
});

test('the bootstrap is deterministic, order-free and honest about what it cannot know', () => {
  const values = [100, 50, 0, 75, 25];
  assert.deepEqual(bootstrap(values), bootstrap(values));
  const b = bootstrap(values);
  assert.ok(b.lo < b.mean && b.mean < b.hi);
  assert.deepEqual(bootstrap([100, 100, 100, 100, 100]), { mean: 100, lo: null, hi: null });
  assert.deepEqual(bootstrap([0, 100]), { mean: 50, lo: null, hi: null });
  const list = towns(2);
  const games = [game([SAVE], { world: list[0] }), game([NOTHING], { world: list[1] })];
  assert.deepEqual(buildReport(games, new Map(list.map((w) => [w.id, w]))), buildReport([...games].reverse(), byId(list)));
  assert.equal(buildReport(games, byId(list)).models[0].souls.mean, 50);
});
