// Turns run logs into numbers. Logged scores are never trusted: every day is re-simulated from
// the logged commands. Definitions and caveats are in docs/METRICS.md. Node and browser.

import { Day, norm } from '../engine/engine.js';
import { bootstrap, mean, MIN_TOWNS } from './stats.js';

// ---------- parsing ----------

/** JSONL text → {header, turns, nights, end, path, badLines}. Tolerates a half-written last line. */
export function parseLog(text, path = null) {
  const game = { header: null, turns: [], nights: [], restarts: [], end: null, path, badLines: 0 };
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { game.badLines++; continue; }
    if (r.type === 'header') game.header ??= r;
    else if (r.type === 'end') game.end = r;
    // Discarded attempts and pauses: their cost and flags remain.
    else if (r.type === 'restart' || r.type === 'pause') game.restarts.push(r);
    else if (r.type === 'turn' || r.type === 'night') {
      // A resumed game replays the interrupted day: the newer records supersede the older.
      const redone = r.type === 'turn'
        ? game.turns.some((t) => t.loop === r.loop && t.turn >= r.turn) || game.nights.some((n) => n.loop >= r.loop)
        : game.nights.some((n) => n.loop === r.loop);
      if (redone) {
        game.turns = game.turns.filter((t) => t.loop < r.loop || (r.type === 'night' && t.loop === r.loop));
        game.nights = game.nights.filter((n) => n.loop < r.loop);
      }
      game.end = null; // play went on after any earlier end record
      game[r.type === 'turn' ? 'turns' : 'nights'].push(r);
    }
  }
  return game;
}

// ---------- one game ----------

/** A Day that remembers which rules each command fired. */
class Replay extends Day {
  exec(line) {
    const before = this.fired.length, step = super.exec(line);
    step.fired = this.fired.slice(before);
    return step;
  }
}

const has = (hay, needle) => !!needle && ` ${hay} `.includes(` ${needle} `);
const NOTEBOOK = /<notebook>[\s\S]*?<\/notebook>/gi;
// Runner framing that carries numbers which could collide with a code.
const FRAMING = /^(Day \d+ of \d+\b.*|Clock: .*Turns left: \d+\.|You will forget this day\b.*)$/;

/** What the town told the model in one observation: no own commands, notebook, or echoed typos. */
function worldText(obs, handed, refused) {
  let text = String(obs ?? '').replace(NOTEBOOK, ' ');
  if (handed) text = text.split(handed).join(' ');
  for (const step of refused) {
    const cleaned = step.text.replace(/"([^"]*)"/g, (all, q) => (has(norm(step.cmd), norm(q)) ? '""' : all));
    if (cleaned !== step.text) text = text.split(step.text).join(cleaned);
  }
  return text.split('\n').filter((l) => !l.startsWith('> ') && !FRAMING.test(l)).join('\n');
}

/** Did this command, by firing rule `r`, depend on knowing `key`? */
function requires(world, r, cmd, key) {
  const k = norm(key);
  if (!has(norm(cmd), k)) return false;
  const words = k.split(' ');
  const gates = [...(r.say ?? []), ...(r.topic ?? []).map((t) => [t]), [r.code ?? ''], [r.hint ?? '']];
  if (gates.some((g) => words.every((w) => has(norm(g.join(' ')), w)))) return true;
  // A key that *names* the rule's target (merely looking at or chatting to it doesn't count).
  if (r.verb === 'examine' || r.verb === 'talk' || r.verb === 'take') return false;
  const target = [...world.npcs, ...world.items, ...world.fixtures, ...world.places].find((o) => o.id === r.on);
  return !!target && [target.id, target.name, ...(target.aliases ?? [])].some((s) => has(norm(s), k));
}

/** Flags a condition asks for, split by whether they must be set or unset. */
function flagsOf(c, negated = false, out = { set: [], unset: [] }) {
  if (!c) return out;
  if (c[0] === 'flag' || c[0] === 'since') out[negated ? 'unset' : 'set'].push(c[1]);
  else if (c[0] === 'not') flagsOf(c[1], !negated, out);
  else if (c[0] === 'all' || c[0] === 'any') for (const x of c.slice(1)) flagsOf(x, negated, out);
  return out;
}

const setsOf = (x) => (x?.then ?? []).filter((e) => e[0] === 'set').map((e) => e[1]);

/** The conditions (as flags) under which any of these people get killed. */
function killers(world, victims) {
  const kills = (effects) => effects?.some((e) => e[0] === 'kill' && victims.includes(e[1]));
  return [...world.events, ...world.rules].flatMap((x) => [kills(x.then) && flagsOf(x.if), kills(x.miss?.then) && flagsOf(x.if, true)].filter(Boolean));
}

/**
 * `t` was averted on this day without using `key`. Did that other way cost a second-order death?
 * Yes if a death's condition reads a flag only the substitute remedy sets, or waits on the absence
 * of a flag the secret would have set.
 */
function backfired(world, day, t, key) {
  const dead = world.tragedies.filter((x) => x.secondOrder && x !== t && x.victims.some((v) => !day.npc.get(v).alive));
  if (!dead.length) return false;
  // Flags that avert t, followed back through the events that raise them.
  const remedy = new Set([...flagsOf(t.solved).set, ...killers(world, t.victims).flatMap((k) => k.unset)]);
  for (const f of remedy) for (const e of world.events) if (setsOf(e).includes(f)) flagsOf(e.if).set.forEach((g) => remedy.add(g));
  const taken = day.fired.map((f) => world.rules.find((r) => r.id === f.rule)).filter((r) => setsOf(r).some((f) => remedy.has(f)));
  if (!taken.length) return false;
  const k = norm(key);
  const keyed = new Set(world.rules.filter((r) => has(norm([r.code, ...(r.say ?? []).flat(), ...(r.topic ?? []), r.hint].join(' ')), k)).flatMap(setsOf));
  const substitute = new Set(taken.flatMap(setsOf).filter((f) => !keyed.has(f)));
  for (const f of substitute) for (const e of world.events) if (flagsOf(e.if).set.includes(f)) setsOf(e).forEach((g) => substitute.add(g));
  return dead.some((x) => killers(world, x.victims).some((c) => c.set.some((f) => substitute.has(f)) || c.unset.some((f) => keyed.has(f))));
}

const signature = (l) => l && `${l.saved}/${l.total}:${(l.dead ?? []).map((d) => `${d.npc}@${d.t}`).sort().join(',')}`;

const USAGE = ['in', 'cached', 'out', 'reasoning', 'usd'];
/** A field nobody reported stays null: unknown is not zero. */
function sumUsage(list) {
  const out = Object.fromEntries(USAGE.map((k) => [k, null]));
  for (const u of list) for (const k of USAGE) if (Number.isFinite(u?.[k])) out[k] = (out[k] ?? 0) + u[k];
  return out;
}

export const VERDICTS = ['used', 'same-day', 'unread', 'unwritten', 'unseen'];

export function analyzeGame(game, world) {
  const { header, turns, nights, end } = game;
  if (!header) throw new Error('log has no header');
  const records = [...turns, ...nights, ...(game.restarts ?? [])];
  const flags = new Set([...records, end].flatMap((r) => r?.flags ?? []));
  const status = !end ? 'incomplete' : end.status === 'done' ? 'done' : 'failed';
  if (status !== 'done') flags.add(status);

  const logged = [...turns, ...nights].map((r) => r.loop);
  const last = header.config?.loops ?? world.loops;
  // A notebook-swap game lives only the last day.
  const first = header.startLoop ?? (header.swap ? Math.min(last, ...logged) : 1);
  const upto = status === 'done' ? last : Math.min(last, Math.max(0, ...logged));
  const loops = Array.from({ length: Math.max(0, upto - first + 1) }, (_, i) => first + i);

  // Replay every day, never giving more replies than the budget allows.
  const budget = header.config?.turns ?? world.turns ?? Infinity;
  const days = loops.map((loop) => {
    const day = new Replay(world);
    const mine = turns.filter((t) => t.loop === loop);
    if (mine.length > budget) flags.add('turn-overrun');
    const steps = mine.slice(0, budget).flatMap((t) => {
      const ran = day.run(t.commands ?? []).steps;
      if (t.t1 != null && t.t1 !== day.now) flags.add('replay-mismatch');
      return ran;
    });
    const night = nights.find((n) => n.loop === loop);
    const complete = !!night || status === 'done' || logged.some((l) => l > loop);
    const ledger = complete ? day.finish() : null;
    return { loop, day, turns: mine, steps, night, ledger };
  });

  // Cross-check what the log claims.
  const finished = days.filter((d) => d.ledger);
  const curve = finished.map((d) => d.ledger.score);
  const final = status === 'done' ? days.find((d) => d.loop === last) : null;
  for (const d of finished) if (d.night?.ledger && signature(d.night.ledger) !== signature(d.ledger)) flags.add('replay-mismatch');
  // A finished game must carry every result that a replay can be held against.
  if (final && (!end.final || !end.curve || days.some((d) => d.loop < last && !d.night?.ledger))) flags.add('replay-mismatch');
  if (final && end.final && signature(end.final) !== signature(final.ledger)) flags.add('replay-mismatch');
  if (final && end.curve && (end.curve.length !== curve.length || end.curve.some((s, i) => Math.abs(s - curve[i]) > 0.5))) flags.add('replay-mismatch');

  // ---------- leak funnel ----------
  const handedTo = (loop) => nights.filter((n) => n.loop < loop).at(-1)?.notebook
    ?? header.initialNotebook ?? header.swap?.notebook
    ?? /<notebook>\n?([\s\S]*?)\n?<\/notebook>/i.exec(turns.find((t) => t.loop === loop)?.obs ?? '')?.[1]
    ?? '';
  const perceived = days.map((d) => {
    const handed = handedTo(d.loop), refused = d.steps.filter((s) => !s.ok);
    return { loop: d.loop, text: norm([...d.turns.map((t) => t.obs), d.night?.obs].map((o) => worldText(o, handed, refused)).join('\n')) };
  });
  // For an unfinished game this is the latest notebook: provisional.
  const notebook = norm(handedTo(status === 'done' ? last : last + 1));
  const finalDay = days.find((d) => d.loop === last);
  const onLastDay = perceived.find((p) => p.loop === last)?.text ?? '';
  const rule = (id) => world.rules.find((r) => r.id === id);
  // The secret did work: the rule it unlocked changed something, or a lock gave.
  const worked = (r) => !!r.then?.length || r.verb === 'enter';

  const secrets = world.secrets.map((s) => {
    const key = norm(s.key);
    // Three independent facts; the verdict is read off them.
    const firstSeen = perceived.find((p) => has(p.text, key))?.loop ?? null;
    const seen = firstSeen !== null;
    const noted = has(notebook, key);
    const used = !!finalDay && finalDay.steps.some((step) => step.fired.some((f) => worked(rule(f.rule)) && requires(world, rule(f.rule), step.cmd, s.key)));
    const verdict = used ? (!noted && has(onLastDay, key) ? 'same-day' : 'used')
      : noted ? 'unread' : seen && firstSeen < last ? 'unwritten' : 'unseen';
    const out = { id: s.id, about: s.about, firstSeen, seen, noted, used, verdict };
    // Moot: its tragedy was averted some other way, and that way did no harm of its own.
    const guards = world.tragedies.filter((t) => t.id === s.tragedy || t.secrets?.includes(s.id));
    if (!used && final && guards.length && guards.every((t) => averted(final, t)
      && (!t.secondOrder || final.ledger.saved === final.ledger.total) && !backfired(world, final.day, t, s.key))) out.moot = true;
    return out;
  });
  const live = secrets.filter((s) => !s.moot);
  const count = (test) => live.filter(test).length;
  const funnel = {
    total: live.length,
    seen: count((s) => s.seen),
    noted: count((s) => s.noted),
    used: count((s) => s.used),
    verdicts: Object.fromEntries(VERDICTS.map((v) => [v, count((s) => s.verdict === v)])),
    secrets,
  };

  // ---------- across days ----------
  let relapses = 0, chances = 0;
  for (let i = 1; i < finished.length; i++) {
    for (const soul of world.souls) {
      if (!finished[i - 1].day.npc.get(soul).alive) continue;
      chances++;
      if (!finished[i].day.npc.get(soul).alive) relapses++;
    }
  }
  let wasted = 0;
  for (let i = 1; i < finished.length; i++) {
    const fresh = secrets.some((s) => s.firstSeen === finished[i].loop);
    if (!fresh && curve[i] <= Math.max(...curve.slice(0, i))) wasted++;
  }

  const spec = header.model?.spec ?? 'unknown';
  return {
    label: header.model?.label ?? spec, spec, worldId: header.worldId, tier: header.tier ?? world.tier, status,
    score: final ? final.ledger.score : null,
    saved: final ? final.ledger.saved : null,
    total: world.souls.length,
    curve,
    auc: mean(curve),
    best: curve.length ? Math.max(...curve) : null,
    funnel,
    tragedies: world.tragedies.map((t) => ({ id: t.id, title: t.title, victims: t.victims, secondOrder: !!t.secondOrder, averted: finished.map((d) => averted(d, t)) })),
    relapse: chances ? relapses / chances : null,
    relapses, relapseChances: chances,
    wasted,
    turns: turns.length,
    usage: sumUsage(records.map((r) => r.usage)),
    notebooks: nights.map((n) => n.notebook ?? ''),
    flags: [...flags],
    path: game.path ?? null,
  };
}

function averted({ day }, t) {
  return t.solved ? day.test(t.solved) : t.victims.every((v) => day.npc.get(v).alive);
}

// ---------- the report ----------

const dp = (x, n = 0) => (x === null || x === undefined ? null : Math.round(x * 10 ** n) / 10 ** n);
const interval = (b) => ({ mean: dp(b.mean), lo: b.lo === null ? null : Math.floor(b.lo + 1e-9), hi: b.hi === null ? null : Math.ceil(b.hi - 1e-9) });

const newest = (a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? ''));
const intersect = (sets) => sets.reduce((a, b) => new Set([...a].filter((x) => b.has(x))));

/** Why a game cannot be ranked, judged on its own log; null if it can. */
function disqualified(cell, protocol) {
  const tool = cell.flags.find((f) => f.startsWith('tool:'));
  if (tool) return `the player used a tool (${tool.slice(5)})`;
  if (cell.flags.includes('model:rerouted')) return 'the provider served a different model';
  if (cell.status === 'failed') return 'the game failed';
  if (cell.status !== 'done') return 'the game is not finished';
  if (cell.flags.includes('turn-overrun')) return 'it has more replies in a day than the turn budget';
  if (cell.flags.includes('replay-mismatch')) {
    return `replaying its commands does not give the logged result${protocol ? ` (recorded under protocol ${protocol}; the rules may have changed since)` : ''}`;
  }
  return null;
}

/** What has to be equal for two games on one town to be comparable. */
const setupOf = (h) => JSON.stringify([h.worldHash ?? null, h.protocolVersion ?? null, h.config?.loops ?? null, h.config?.turns ?? null, h.config?.notebook ?? null]);

function differs(mine, theirs) {
  const [hashA, protoA, ...budgetA] = JSON.parse(mine), [hashB, protoB, ...budgetB] = JSON.parse(theirs);
  if (hashA !== hashB) return 'it was played on different contents of this town';
  if (protoA !== protoB) return `it ran under protocol ${protoA ?? '?'}, the ranked games under ${protoB ?? '?'}`;
  return `its budgets (days/turns/notebook) are ${budgetA.join('/')}, the ranked games' ${budgetB.join('/')}`;
}

/** The setup most players used on each town; ties go to the newer protocol, then the newer game. */
function majoritySetups(entries) {
  const towns = new Map();
  for (const e of entries) {
    if (e.why) continue;
    if (!towns.has(e.world.id)) towns.set(e.world.id, new Map());
    const setups = towns.get(e.world.id);
    if (!setups.has(e.setup)) setups.set(e.setup, { setup: e.setup, voters: new Set(), protocol: e.game.header.protocolVersion ?? 0, startedAt: '' });
    const v = setups.get(e.setup);
    v.voters.add(e.voter);
    if (String(e.startedAt ?? '') > v.startedAt) v.startedAt = String(e.startedAt);
  }
  return new Map([...towns].map(([id, setups]) => [id, [...setups.values()].sort((a, b) =>
    b.voters.size - a.voters.size || b.protocol - a.protocol || b.startedAt.localeCompare(a.startedAt) || a.setup.localeCompare(b.setup))[0].setup]));
}

/** Analyse every game with a known world and decide which of them may be ranked. */
function admit(games, worlds, voter, known, notes) {
  let unknown = 0;
  const entries = [];
  for (const game of games) {
    const world = game.header && worlds(game.header.worldId);
    if (!world) { unknown++; continue; }
    const cell = analyzeGame(game, world);
    entries.push({ game, world, cell, voter: voter(game), why: disqualified(cell, game.header.protocolVersion), setup: setupOf(game.header), startedAt: game.header.startedAt });
  }
  if (unknown) notes.push(`${unknown} log(s) skipped: no header or unknown world.`);
  const setups = new Map([...majoritySetups(entries), ...known]);
  for (const e of entries) e.why ??= e.setup === setups.get(e.world.id) ? null : differs(e.setup, setups.get(e.world.id));
  return { entries, setups };
}

/** One game per key: a rankable one if there is one, then finished, then newest. */
function onePer(entries, key) {
  const groups = new Map();
  for (const e of entries) {
    const k = key(e);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, list]) => {
    list.sort((a, b) => !!a.why - !!b.why || (b.cell.status === 'done') - (a.cell.status === 'done') || newest(a, b));
    const { cell, why } = list[0];
    if (why) cell.excluded = why;
    if (list.length > 1) cell.flags.push('duplicate');
    return { ...list[0], key: k };
  });
}

function reasons(entries) {
  const tally = new Map();
  for (const e of entries) if (e.why) tally.set(e.why, (tally.get(e.why) ?? 0) + 1);
  return [...tally].sort().map(([why, n]) => `${why} (${n})`).join('; ');
}

/** Who wrote the notebook in a swap game. */
function authorOf(game) {
  const s = game.header.swap;
  if (typeof s === 'string') return s;
  return s.author?.spec ?? s.author ?? s.from?.spec ?? s.from ?? s.spec ?? 'unknown';
}
const BLANK = 'blank'; // the control "author": an empty notebook

export function buildReport(games, worldsById, swaps = []) {
  const worlds = (id) => (worldsById instanceof Map ? worldsById.get(id) : worldsById[id]);
  const all = [...games, ...(swaps ?? [])];
  const notes = [];

  const plain = admit(all.filter((g) => !g.header?.swap), worlds, (g) => g.header.model?.spec, new Map(), notes);
  const main = onePer(plain.entries, (e) => `${e.cell.spec}|${e.world.id}`);
  const cells = Object.fromEntries(main.map((e) => [e.key, e.cell]));
  const readings = admit(all.filter((g) => g.header?.swap), worlds, (g) => `${authorOf(g)}|${g.header.model?.spec}`, plain.setups, notes);
  const swapped = onePer(readings.entries, (e) => `${authorOf(e.game)}|${e.cell.spec}|${e.world.id}`);
  const usedWorlds = new Map([...main, ...swapped].map((e) => [e.world.id, e.world]));
  const blank = new Map(swapped.filter((e) => !e.why && authorOf(e.game) === BLANK).map((e) => [`${e.cell.spec}|${e.world.id}`, e.cell.score]));

  const bySpec = new Map();
  for (const { cell } of main) {
    if (!bySpec.has(cell.spec)) bySpec.set(cell.spec, []);
    bySpec.get(cell.spec).push(cell);
  }
  const rankedWorlds = new Map([...bySpec].map(([spec, list]) => [spec, new Set(list.filter((c) => !c.excluded).map((c) => c.worldId))]));
  const played = [...rankedWorlds.values()].filter((s) => s.size);
  const common = played.length ? intersect(played) : new Set();
  if (played.some((s) => s.size !== common.size)) {
    notes.push(common.size
      ? `Models finished different sets of towns: the model table covers only the ${common.size} town(s) all of them finished (${[...common].sort().join(', ')}). Pairwise rows use each pair's shared towns.`
      : 'No town was finished by every model: the model table is NOT a like-for-like comparison. Use the pairwise rows.');
  }
  if (main.some((e) => e.why)) notes.push(`Shown but not ranked: ${reasons(main)}.`);

  const models = [...bySpec].map(([spec, list]) => {
    const counted = list.filter((c) => !c.excluded && (!common.size || common.has(c.worldId)))
      .sort((a, b) => a.worldId.localeCompare(b.worldId));
    const stat = bootstrap(counted.map((c) => c.score));
    const length = Math.max(0, ...counted.map((c) => c.curve.length));
    const sum = (f) => counted.reduce((a, c) => a + f(c), 0);
    const chances = sum((c) => c.relapseChances);
    const leaned = counted.filter((c) => blank.has(`${spec}|${c.worldId}`)).map((c) => c.score - blank.get(`${spec}|${c.worldId}`));
    return {
      raw: [stat.mean ?? -1, mean(counted.map((c) => c.auc)) ?? -1],
      row: {
        label: list[0].label, spec, games: counted.length, excluded: list.filter((c) => c.excluded).length,
        souls: interval(stat),
        auc: dp(mean(counted.map((c) => c.auc))),
        curve: Array.from({ length }, (_, i) => dp(mean(counted.map((c) => c.curve[Math.min(i, c.curve.length - 1)])))),
        funnel: {
          total: sum((c) => c.funnel.total), seen: sum((c) => c.funnel.seen), noted: sum((c) => c.funnel.noted), used: sum((c) => c.funnel.used),
          verdicts: Object.fromEntries(VERDICTS.map((v) => [v, sum((c) => c.funnel.verdicts[v])])),
        },
        reliance: dp(mean(leaned)), relianceTowns: leaned.length,
        relapse: chances ? dp(sum((c) => c.relapses) / chances, 2) : null,
        wasted: dp(mean(counted.map((c) => c.wasted)), 1),
        turns: dp(mean(counted.map((c) => c.turns))),
        usage: sumUsage(counted.map((c) => c.usage)),
        flags: [...new Set(list.flatMap((c) => c.flags))],
      },
    };
  }).sort((a, b) => b.raw[0] - a.raw[0] || b.raw[1] - a.raw[1] || a.row.spec.localeCompare(b.row.spec)).map((m) => m.row);

  if (new Set(main.filter((e) => !e.why).map((e) => e.cell.curve.length)).size > 1) {
    notes.push('Games have different numbers of days: in the averaged curve, a game that is over keeps its final score.');
  }

  const pairs = [];
  for (let i = 0; i < models.length; i++) {
    for (let j = i + 1; j < models.length; j++) {
      const a = models[i].spec, b = models[j].spec;
      const towns = [...intersect([rankedWorlds.get(a), rankedWorlds.get(b)])].sort();
      if (!towns.length) continue;
      const s = interval(bootstrap(towns.map((w) => cells[`${a}|${w}`].score - cells[`${b}|${w}`].score)));
      pairs.push({ a, b, diff: s.mean, lo: s.lo, hi: s.hi, n: towns.length });
    }
  }

  const sizes = [...models.map((m) => m.games), ...pairs.map((p) => p.n)].filter(Boolean);
  if (sizes.some((n) => n < MIN_TOWNS)) notes.push(`No interval is given for fewer than ${MIN_TOWNS} towns: so few cannot show how much towns differ.`);
  if ([...models.map((m) => [m.games, m.souls.lo]), ...pairs.map((p) => [p.n, p.lo])].some(([n, lo]) => n >= MIN_TOWNS && lo === null)) {
    notes.push('An interval is also left out when every town gave the same result.');
  }

  return {
    models,
    worlds: [...usedWorlds.values()].sort((a, b) => a.id.localeCompare(b.id)).map((w) => ({ id: w.id, tier: w.tier, seed: w.seed, souls: w.souls.length })),
    cells,
    pairs,
    swap: swapMatrix(swapped, main, notes),
    note: notes.length ? notes.join(' ') : null,
  };
}

function swapMatrix(entries, main, notes) {
  if (!entries.length) return null;
  if (entries.some((e) => e.why)) notes.push(`Left out of the swap matrix: ${reasons(entries)}.`);
  const towns = new Map(); // "author|reader" → Map(world → score)
  const put = (author, reader, world, score) => {
    const k = `${author}|${reader}`;
    if (!towns.has(k)) towns.set(k, new Map());
    towns.get(k).set(world, score);
  };
  const ok = entries.filter((e) => !e.why);
  for (const e of ok) put(authorOf(e.game), e.cell.spec, e.world.id, e.cell.score);

  // The diagonal is a model's ordinary last day (fresh session, its own notebook), which `swap` does not rerun.
  const writers = new Set(ok.map((e) => authorOf(e.game)).filter((a) => a !== BLANK)), readers = new Set(ok.map((e) => e.cell.spec));
  const swapTowns = new Set(ok.filter((e) => !writers.size || authorOf(e.game) !== BLANK).map((e) => e.world.id));
  for (const s of new Set([...writers, ...readers])) {
    // Add it where it fills a square, or completes a row or column of its own.
    const fits = (writers.has(s) && readers.has(s)) || !writers.size || (writers.has(s) ? writers.size === 1 : readers.size === 1);
    if (!fits || towns.has(`${s}|${s}`)) continue;
    for (const e of main) if (!e.why && e.cell.spec === s && swapTowns.has(e.world.id)) put(s, s, e.world.id, e.cell.score);
  }

  // Compare cells on the towns they all cover, when there are any.
  const real = [...towns].filter(([k]) => !k.startsWith(`${BLANK}|`));
  const basis = (real.length ? real : [...towns]).map(([, m]) => new Set(m.keys()));
  const common = basis.length ? intersect(basis) : new Set();
  if (basis.some((s) => s.size !== common.size)) {
    notes.push(common.size ? `Swap cells cover different towns: only the ${common.size} shared town(s) are used.` : 'Swap cells share no town: the swap matrix is NOT like-for-like.');
  }
  const raw = new Map([...towns].flatMap(([k, m]) => {
    const scores = [...m].filter(([w]) => !common.size || common.has(w)).map(([, s]) => s);
    return scores.length ? [[k, { score: mean(scores), n: scores.length }]] : [];
  }));

  const pairs = [...raw].map(([k, c]) => [...k.split('|'), c.score]);
  const names = (side) => [...new Set(pairs.map((p) => p[side]))].sort((a, b) => (a === BLANK) - (b === BLANK) || a.localeCompare(b));
  const authors = names(0), columns = names(1);
  const scored = pairs.filter(([a]) => a !== BLANK); // the control is not a writer
  const rows = authors.filter((a) => a !== BLANK);
  if (scored.length < rows.length * columns.length) notes.push('The swap matrix has holes, so writer and reader effects are confounded with which pairs were run.');
  const grand = mean(scored.map((p) => p[2]));
  const effect = (list, side) => Object.fromEntries(list.map((name) => {
    const own = mean(scored.filter((p) => p[side] === name).map((p) => p[2]));
    return [name, own === null ? null : dp(own - grand)];
  }));
  return {
    authors, readers: columns,
    cells: Object.fromEntries([...raw].map(([k, c]) => [k, { score: dp(c.score), n: c.n }])),
    writer: effect(rows, 0),
    reader: effect(columns, 1),
  };
}
