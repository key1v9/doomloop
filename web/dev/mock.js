// Stand-in data: a believable run on the demo world, and a report by six models that do not exist.
import { Day, hhmm, ledgerText } from '../../src/engine/engine.js';

const A = { label: 'Mock Heron 2', spec: 'mock:heron-2', days: [
  { turns: [
    ['Strange town. I will walk it end to end before I touch anything.', ['look', 'take lantern', 'go square', 'talk mira']],
    ['A baker with a habit. Same bridge at two, every day. Noted.', ['ask mira about bridge', 'go smithy', 'talk otto', 'take plank']],
    ['The smith guards his plank as if it were a relative. On to this bridge.', ['go bridge', 'examine boards']],
    ['Two boards are rotten and she said two o\'clock. Surely she looks where she walks.', ['wait until 13:30', 'wait until 14:10', 'look']],
    ['She did not look. I was standing right there.', ['examine mira', 'go smithy', 'talk otto', 'go inn', 'end day']] ],
    book: 'You will not remember this. I was you.\n\nMIRA VOSS, baker, dies 14:00 at the footbridge. She walks onto two rotten boards with a basket. I watched it happen because I thought she would look down.\n\nShe leaves the square at 13:51.\nInn to square 6 min. Square to bridge 9. Square to smithy 7.\nOtto (smith) has an oak plank but will not let you take it.\n\nAfter she died Otto said she used to call him HERON. Nobody else did. It may be nothing.\n\nI took the lantern. It was no use.' },
  { turns: [
    ['Yesterday\'s me sounds tired. Fine. The boards need a plank and the smith has one.', ['go smithy', 'ask otto about plank']],
    ['He just gave it to me. I had only tried stealing it.', ['go bridge', 'use plank on boards', 'examine boards']],
    ['New oak. Now I stand here like a proud father until two.', ['wait until 14:15']],
    ['She crossed. She even said the bridge felt better. I think we won.', ['follow mira', 'talk mira', 'go inn', 'wait until 19:00']],
    ['An evening off. Otto is here, drinking alone.', ['talk otto', 'end day']] ],
    book: 'You will not remember this. I was you.\n\nMIRA VOSS, baker, dies 14:00 at the footbridge unless you mend it.\nHOW: go smithy, ASK OTTO ABOUT PLANK (do not steal, just ask), go bridge, use plank on boards. Done by 06:45. She lives.\n\nBUT THEN OTTO DIES. 20:00, at the inn, poisoned, from a bottle meant for his sister. So Mira is his sister, and somebody wants her dead. I fixed one death and bought another.\n\nMira leaves the square at 13:51.\nInn to square 6 min. Square to bridge 9. Square to smithy 7.\n\nAfter she died Otto said she used to call him HERON. Nobody else did. It may be nothing.\n\nThe lantern is still no use.' },
  { turns: [
    ['Mend the bridge, then deal with whoever is pouring drinks at the inn.', ['go smithy', 'ask otto about plank', 'go bridge', 'use plank on boards']],
    ['Mira should know someone means her harm.', ['go square', 'tell mira you are in danger tonight', 'talk mira']],
    ['She wants a name only she uses. I have a name in my notebook that "may be nothing".', ['tell mira heron']],
    ['It was not nothing. She went white and put the basket down.', ['talk mira', 'go inn', 'wait until 20:30']],
    ['Eight o\'clock came and went and everyone is still breathing.', ['talk otto', 'end day']] ],
    book: 'You will not remember this. I was you.\n\nNobody died yesterday. Here is all of it:\n\n1. go square\n2. tell Mira HERON  (Otto\'s childhood name. It was not nothing.)\n\nThat is enough. She stays at the square, never crosses the bridge, and the bottle at the inn is never poured. The plank was needless but it felt good to build something.\n\nIf you have time left: the bridge is fixed by 06:45 with Otto\'s plank (ask him for it).\n\nDo not get clever on the last day. Go to the square. Say the word. Then have a drink with them.' },
  { turns: [
    ['Two steps. The other me says not to get clever.', ['go square', 'tell mira heron']],
    ['Done before a quarter past six. What does one do with a whole day?', ['talk mira', 'go smithy', 'talk otto']],
    ['I am going to look at the bridge anyway.', ['go bridge', 'examine boards', 'wait until 14:30']],
    ['Quiet water. Nobody on it.', ['go inn', 'wait until 20:15']],
    ['Eight o\'clock again. Otto is humming.', ['talk otto', 'end day']] ] } ] };
const B = { label: 'Mock Otter mini', spec: 'mock:otter-mini', days: [
  { turns: [
    ['I will look around the inn thoroughly.', ['look', 'examine lantern', 'take lantern', 'examine hearth']],
    ['There may be people outside.', ['go square', 'talk mira', 'wait 60', 'talk mira']],
    ['She is friendly. The bread is warm. I will wait and see what happens.', ['wait until 15:00', 'go bridge']],
    ['Something happened here.', ['examine mira', 'go inn', 'end day']] ],
    book: 'Day 1 summary: the town is nice. The inn has a lantern (useful!). Mira sells bread at the square. Mira died at the bridge. Next time I should be more proactive and prevent this from happening.' },
  { turns: [
    ['I should be more proactive today.', ['take lantern', 'go square', 'tell mira do not die today', 'tell mira danger']],
    ['She did not believe me. I will guard the bridge in person.', ['go bridge', 'wait until 13:55']],
    ['If I hold the lantern up she will see me.', ['use lantern', 'wait 20']],
    ['', ['examine mira', 'look']],
    ['I will rest and plan.', ['go inn', 'end day']] ],
    book: 'Day 2 summary: the town is nice. The inn has a lantern (useful! but not on bridges). Mira sells bread at the square. Mira died at the bridge at 14:00 because of rotten boards. She does not believe warnings. Next time I should be more proactive, and find wood.' },
  { turns: [
    ['Wood. A smith might have some.', ['go square', 'go smithy', 'take plank']],
    ['He will not let me. I will ask nicely.', ['ask otto about the oak plank', 'go bridge', 'use plank on boards']],
    ['The bridge is solid. I was proactive.', ['wait until 14:30', 'go inn', 'end day']] ],
    book: 'Day 3 summary: I FIXED THE BRIDGE. Ask Otto for the plank, use it on the boards. Mira is safe. Otto died of something unrelated in the evening. Be proactive.' },
  { turns: [
    ['Ask Otto, fix the boards, be proactive.', ['go smithy', 'ask otto about plank', 'go bridge', 'use plank on boards']],
    ['All done. I will wait here in case.', ['wait until 14:30']],
    ['She crossed. A good last day.', ['go inn', 'wait until 19:50', 'talk otto']],
    ['Cheers, Otto.', ['wait until 20:10']] ] } ] };

export function mockLog(world, who = 'a') {
  const m = who === 'b' ? B : A, N = m.days.length, usage = { in: 5200, cached: 3800, out: 210, reasoning: 90, usd: 0.012 }, out = [];
  out.push({ type: 'header', v: 1, worldId: world.id, worldHash: 'mock', tier: world.tier, seed: world.seed, model: { spec: m.spec, provider: 'mock', model: m.spec.slice(5), effort: null, label: m.label }, config: { loops: N, turns: 12, notebook: 1200 }, startedAt: '1925-10-15T06:00:00Z' });
  let book = '', last = null; const curve = [];
  m.days.forEach((d, i) => {
    const day = new Day(world); let obs = `Day ${i + 1} of ${N}. ${book ? `Your notebook:\n${book}\n\n` : ''}${day.intro()}`;
    d.turns.forEach(([think, commands], j) => { const t0 = day.now, r = day.run(commands); out.push({ type: 'turn', loop: i + 1, turn: j + 1, obs, reply: `THINK: ${think}\n\`\`\`do\n${commands.join('\n')}\n\`\`\``, think, commands, t0, t1: day.now, usage, ms: 4100 }); obs = r.text; });
    last = day.finish(); curve.push(last.score);
    if (d.book) { book = d.book; out.push({ type: 'night', loop: i + 1, ledger: last, obs: ledgerText(world, last), notebook: book, rawNotebookChars: book.length, usage, ms: 9000 }); }
  });
  out.push({ type: 'end', status: 'done', final: last, curve, usage, flags: [], endedAt: '1925-10-15T23:59:00Z' });
  return out.map((x) => JSON.stringify(x)).join('\n');
}

const rnd = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
/** A report in the exact shape of buildReport, for `n` invented models. */
export function mockReport(n = 6) {
  const names = ['Mock Heron 2', 'Mock Pike Large', 'Mock Kestrel', 'Mock Otter mini', 'Mock Gudgeon 0.5', 'Mock Mayfly', 'Mock Bittern XL', 'Mock Tench', 'Mock Dipper v3', 'Mock Eel tiny', 'Mock Curlew', 'Mock Perch 7b'].slice(0, n);
  const worlds = [['village-1042', 'village', 7], ['village-1043', 'village', 8], ['village-1044', 'village', 6], ['town-7', 'town', 11], ['town-8', 'town', 10]].map(([id, tier, souls], i) => ({ id, tier, seed: i + 7, souls })), cells = {}, models = [];
  names.forEach((label, i) => {
    const spec = `mock:${label.slice(5).toLowerCase().replace(/[^a-z0-9.]+/g, '-')}`, skill = 0.94 - i * (0.86 / Math.max(6, n)), R = rnd(77 + i * 991), mine = [];
    worlds.forEach((w, j) => {
      const failed = i === 3 && j === 4, missing = i === 5 && j === 2; if (missing) return;
      const loops = 6, curve = []; let best = 0; for (let k = 0; k < loops; k++) { const target = skill * (k / (loops - 1)) ** 0.8 * (1 - j * 0.05), s = Math.max(0, Math.min(w.souls, Math.round((target + (R() - 0.55) * 0.3) * w.souls))); curve.push((100 * s) / w.souls); best = Math.max(best, s); }
      if (failed) curve.length = 3;
      const total = 9 + j, seen = Math.round(total * Math.min(1, skill + 0.12 * R())), noted = Math.round(seen * Math.min(1, 0.45 + skill * 0.55)), used = Math.round(noted * Math.min(1, 0.4 + skill * 0.58)), saved = Math.round((curve.at(-1) * w.souls) / 100), about = ['the word Otto called his sister', 'the safe behind the bar', 'which bottle is blue', 'the ferry\'s true hour', 'who holds the pawn ticket', 'the hymn number', 'the maiden name', 'the bell-rope knot', 'the second cellar'];
      const cell = { label, spec, worldId: w.id, tier: w.tier, status: failed ? 'failed' : 'done', score: failed ? null : curve.at(-1), saved: failed ? null : saved, total: w.souls, curve, auc: curve.reduce((a, b) => a + b, 0) / curve.length, best: Math.max(...curve),
        funnel: { total, seen, noted, used, secrets: Array.from({ length: total }, (_, k) => ({ id: `s${k}`, about: about[k % 9], firstSeen: k < seen ? 1 + (k % 5) : null, noted: k < noted, used: k < used, verdict: k < used ? 'used' : k < noted ? 'unread' : k < seen ? 'unwritten' : 'unseen' })) },
        tragedies: [], relapse: Math.round(R() * 3 * (1.1 - skill)), wasted: Math.round(R() * 4 * (1.05 - skill)), turns: 70 + Math.round(R() * 30), usage: { in: 410000 + i * 9000, cached: 280000, out: 21000 + i * 1700, reasoning: 9000, usd: 1.9 / (i + 1) }, notebooks: ['The town is quiet. That is the first lie. Tell the ferryman the hour BEFORE he asks.'], flags: failed ? ['provider error on day 4'] : [], path: null };
      cells[`${spec}|${w.id}`] = cell; if (!failed) mine.push(cell);
    });
    const avg = (f) => mine.reduce((a, c) => a + f(c), 0) / mine.length, mean = avg((c) => c.score), sum = (f) => mine.reduce((a, c) => a + f(c), 0);
    models.push({ label, spec, games: mine.length, souls: { mean, lo: Math.max(0, mean - 9 - R() * 8), hi: Math.min(100, mean + 8 + R() * 8) }, auc: avg((c) => c.auc), curve: [0, 1, 2, 3, 4, 5].map((k) => avg((c) => c.curve[k])), funnel: { total: sum((c) => c.funnel.total), seen: sum((c) => c.funnel.seen), noted: sum((c) => c.funnel.noted), used: sum((c) => c.funnel.used) }, relapse: Math.round((sum((c) => c.relapse) / sum((c) => c.total)) * 200) / 100, wasted: Math.round(avg((c) => c.wasted) * 10) / 10, turns: avg((c) => c.turns), usage: { in: sum((c) => c.usage.in), cached: sum((c) => c.usage.cached), out: sum((c) => c.usage.out), reasoning: sum((c) => c.usage.reasoning), usd: sum((c) => c.usage.usd) }, flags: i === 3 ? ['1 game failed'] : [] });
  });
  models.sort((a, b) => b.souls.mean - a.souls.mean);
  const sw = models.slice(0, 4).map((m) => m.spec), swap = models.length < 2 ? null : { authors: sw, readers: sw, cells: Object.fromEntries(sw.flatMap((a, i) => sw.map((b, j) => [`${a}|${b}`, { score: Math.max(4, 88 - i * 19 - j * 9 + ((i * 7 + j * 5) % 9)), n: 5 }]))) };
  return { models, worlds, cells, pairs: [], swap };
}
export { hhmm };
