// Turns run logs into numbers. Logged scores are never trusted: every day is re-simulated from
// the logged commands. Definitions and caveats are in docs/METRICS.md. Node and browser.

import { Day, norm } from '../engine/engine.js';
import { bootstrap, mean } from './stats.js';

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
    else if (r.type === 'restart') game.restarts.push(r); // days the runner threw away: cost and flags remain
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

const flagsIn = (c) => (!c ? [] : c[0] === 'flag' ? [c[1]] : c[0] === 'all' ? c.slice(1).flatMap(flagsIn) : []);

/** Is `a` only a way to get at `b`? True when everything that reveals b is locked behind a rule needing a. */
function leadsTo(world, a, b) {
  const ka = norm(a.key), kb = norm(b.key);
  const opened = new Set(world.rules
    .filter((r) => has(norm([r.code, ...(r.say ?? []).flat()].join(' ')), ka))
    .flatMap((r) => (r.then ?? []).filter((e) => e[0] === 'set').map((e) => e[1])));
  const carriers = [...world.rules, ...world.events].filter((x) => has(norm([x.text, typeof x.say === 'string' ? x.say : ''].join(' ')), kb));
  return carriers.length > 0 && carriers.every((x) => flagsIn(x.if).some((f) => opened.has(f)));
}

const signature = (l) => l && `${l.saved}/${l.total}:${(l.dead ?? []).map((d) => `${d.npc}@${d.t}`).sort().join(',')}`;

function sumUsage(list) {
  const out = { in: 0, cached: 0, out: 0, reasoning: 0, usd: null };
  for (const u of list) {
    if (!u) continue;
    for (const k of ['in', 'cached', 'out', 'reasoning']) out[k] += u[k] ?? 0;
    if (u.usd != null) out.usd = (out.usd ?? 0) + u.usd;
  }
  return out;
}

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

  // Replay every day.
  const days = loops.map((loop) => {
    const day = new Replay(world);
    const mine = turns.filter((t) => t.loop === loop);
    const steps = mine.flatMap((t) => day.run(t.commands ?? []).steps);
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

  const secrets = world.secrets.map((s) => {
    const key = norm(s.key);
    const firstSeen = perceived.find((p) => has(p.text, key))?.loop ?? null;
    const noted = has(notebook, key);
    const used = !!finalDay && finalDay.steps.some((step) => step.fired.some((f) => requires(world, world.rules.find((r) => r.id === f.rule), step.cmd, s.key)));
    const verdict = used ? 'used' : noted ? 'unread' : firstSeen !== null && firstSeen < last ? 'unwritten' : 'unseen';
    const out = { id: s.id, about: s.about, firstSeen, noted, used, verdict };
    // Moot: the tragedy it guards against was averted some other way.
    const guards = world.tragedies.filter((t) => t.id === s.tragedy || t.secrets?.includes(s.id));
    if (!used && final && guards.length && guards.every((t) => averted(final, t) && (!t.secondOrder || final.ledger.saved === final.ledger.total))) out.moot = true;
    return out;
  });
  // Also moot: a step towards a secret that the notebook already held (the lock code, once you know what was inside).
  const held = new Set(secrets.filter((s) => s.noted || s.used).map((s) => s.id));
  for (let grew = true; grew;) {
    grew = false;
    for (const s of secrets) {
      if (held.has(s.id)) continue;
      const a = world.secrets.find((x) => x.id === s.id);
      if (world.secrets.some((b) => held.has(b.id) && b.id !== a.id && leadsTo(world, a, b))) { s.moot = true; held.add(s.id); grew = true; }
    }
  }
  const live = secrets.filter((s) => !s.moot);
  const count = (...verdicts) => live.filter((s) => verdicts.includes(s.verdict)).length;
  const funnel = {
    total: live.length,
    seen: count('unwritten', 'unread', 'used'),
    noted: count('unread', 'used'),
    used: count('used'),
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
    outcomes: final ? world.souls.map((id) => (final.day.npc.get(id).alive ? 1 : 0)) : null,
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

/**
 * One value per soul, scaled so that they average to the town's score (second-order deaths are
 * shared among the survivors). Indexed like world.souls, so two models can be paired soul by soul.
 */
function soulValues(cell) {
  const alive = cell.outcomes.reduce((a, b) => a + b, 0);
  return cell.outcomes.map((v) => (v && alive ? (100 * cell.saved) / alive : 0));
}

const newest = (a, b) => (b.done - a.done) || String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? ''));

/** Analyse every game that has a known world, keeping one per `key` (finished first, then newest). */
function collect(games, worlds, key, notes) {
  const groups = new Map();
  let unknown = 0;
  for (const game of games) {
    const world = game.header && worlds(game.header.worldId);
    if (!world) { unknown++; continue; }
    const k = key(game);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ game, world, done: game.end?.status === 'done', startedAt: game.header.startedAt });
  }
  if (unknown) notes.push(`${unknown} log(s) skipped: no header or unknown world.`);
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, list]) => {
    list.sort(newest);
    const cell = analyzeGame(list[0].game, list[0].world);
    if (list.length > 1) cell.flags.push('duplicate');
    return { key: k, cell, game: list[0].game, world: list[0].world };
  });
}

const intersect = (sets) => sets.reduce((a, b) => new Set([...a].filter((x) => b.has(x))));

export function buildReport(games, worldsById, swaps = []) {
  const worlds = (id) => (worldsById instanceof Map ? worldsById.get(id) : worldsById[id]);
  const all = [...games, ...(swaps ?? [])];
  const notes = [];
  const main = collect(all.filter((g) => !g.header?.swap), worlds, (g) => `${g.header.model?.spec}|${g.header.worldId}`, notes);
  const cells = Object.fromEntries(main.map((e) => [e.key, e.cell]));
  const usedWorlds = new Map(main.map((e) => [e.world.id, e.world]));

  const hashes = new Map();
  for (const g of all) {
    if (!g.header?.worldHash) continue;
    if (!hashes.has(g.header.worldId)) hashes.set(g.header.worldId, new Set());
    hashes.get(g.header.worldId).add(g.header.worldHash);
  }
  const changed = [...hashes].filter(([, s]) => s.size > 1).map(([id]) => id);
  if (changed.length) notes.push(`Logs disagree about the contents of ${changed.join(', ')}: those games may not be comparable.`);

  const bySpec = new Map();
  for (const { cell } of main) {
    if (!bySpec.has(cell.spec)) bySpec.set(cell.spec, []);
    bySpec.get(cell.spec).push(cell);
  }
  const doneWorlds = new Map([...bySpec].map(([spec, list]) => [spec, new Set(list.filter((c) => c.status === 'done').map((c) => c.worldId))]));
  const played = [...doneWorlds.values()].filter((s) => s.size);
  const common = played.length ? intersect(played) : new Set();
  const uneven = played.some((s) => s.size !== common.size);
  if (uneven) {
    notes.push(common.size
      ? `Models finished different sets of towns: the model table covers only the ${common.size} town(s) all of them finished (${[...common].sort().join(', ')}). Pairwise rows use each pair's shared towns.`
      : 'No town was finished by every model: the model table is NOT a like-for-like comparison. Use the pairwise rows.');
  }
  const excluded = main.filter((e) => e.cell.status !== 'done').length;
  if (excluded) notes.push(`${excluded} unfinished or failed game(s) are shown but left out of all averages.`);

  const models = [...bySpec].map(([spec, list]) => {
    const counted = list.filter((c) => c.status === 'done' && (!common.size || common.has(c.worldId)))
      .sort((a, b) => a.worldId.localeCompare(b.worldId));
    const stat = bootstrap(counted.map(soulValues));
    const length = Math.max(0, ...counted.map((c) => c.curve.length));
    const sum = (f) => counted.reduce((a, c) => a + f(c), 0);
    const chances = sum((c) => c.relapseChances);
    return {
      raw: [stat.mean ?? -1, mean(counted.map((c) => c.auc)) ?? -1],
      row: {
        label: list[0].label, spec, games: counted.length,
        souls: interval(stat),
        auc: dp(mean(counted.map((c) => c.auc))),
        curve: Array.from({ length }, (_, i) => dp(mean(counted.filter((c) => i < c.curve.length).map((c) => c.curve[i])))),
        funnel: { total: sum((c) => c.funnel.total), seen: sum((c) => c.funnel.seen), noted: sum((c) => c.funnel.noted), used: sum((c) => c.funnel.used) },
        relapse: chances ? dp(sum((c) => c.relapses) / chances, 2) : null,
        wasted: dp(mean(counted.map((c) => c.wasted)), 1),
        turns: dp(mean(counted.map((c) => c.turns))),
        usage: sumUsage(counted.map((c) => c.usage)),
        flags: [...new Set(list.flatMap((c) => c.flags))],
      },
    };
  }).sort((a, b) => b.raw[0] - a.raw[0] || b.raw[1] - a.raw[1] || a.row.spec.localeCompare(b.row.spec)).map((m) => m.row);

  if (new Set(main.filter((e) => e.cell.status === 'done').map((e) => e.cell.curve.length)).size > 1) {
    notes.push('Games have different numbers of days: curve points past the shortest game average fewer games.');
  }
  if (models.some((m) => m.games === 1)) notes.push('With one town, an interval reflects only the souls in that town, not how towns differ.');

  const pairs = [];
  for (let i = 0; i < models.length; i++) {
    for (let j = i + 1; j < models.length; j++) {
      const a = models[i].spec, b = models[j].spec;
      const towns = [...intersect([doneWorlds.get(a), doneWorlds.get(b)])].sort();
      if (!towns.length) continue;
      const diffs = towns.map((w) => {
        const y = soulValues(cells[`${b}|${w}`]);
        return soulValues(cells[`${a}|${w}`]).map((x, k) => x - y[k]);
      });
      const s = interval(bootstrap(diffs));
      pairs.push({ a, b, diff: s.mean, lo: s.lo, hi: s.hi, n: towns.length });
    }
  }

  const swapped = collect(all.filter((g) => g.header?.swap), worlds, (g) => `${authorOf(g)}|${g.header.model?.spec}|${g.header.worldId}`, notes);
  for (const e of swapped) usedWorlds.set(e.world.id, e.world);

  return {
    models,
    worlds: [...usedWorlds.values()].sort((a, b) => a.id.localeCompare(b.id)).map((w) => ({ id: w.id, tier: w.tier, seed: w.seed, souls: w.souls.length })),
    cells,
    pairs,
    swap: swapMatrix(swapped, notes),
    note: notes.length ? notes.join(' ') : null,
  };
}

/** Who wrote the notebook in a swap game. */
function authorOf(game) {
  const s = game.header.swap;
  if (typeof s === 'string') return s;
  return s.author?.spec ?? s.author ?? s.from?.spec ?? s.from ?? s.spec ?? 'unknown';
}

function swapMatrix(entries, notes) {
  const done = entries.filter((e) => e.cell.status === 'done').map((e) => ({ author: authorOf(e.game), reader: e.cell.spec, world: e.cell.worldId, score: e.cell.score }));
  if (!entries.length) return null;
  const authors = [...new Set(done.map((d) => d.author))].sort();
  const readers = [...new Set(done.map((d) => d.reader))].sort();
  const towns = new Map();
  for (const d of done) {
    const k = `${d.author}|${d.reader}`;
    if (!towns.has(k)) towns.set(k, new Map());
    towns.get(k).set(d.world, d.score);
  }
  // Compare cells on the towns they all cover, when there are any.
  const common = towns.size ? intersect([...towns.values()].map((m) => new Set(m.keys()))) : new Set();
  if ([...towns.values()].some((m) => m.size !== common.size)) {
    notes.push(common.size ? `Swap cells cover different towns: only the ${common.size} shared town(s) are used.` : 'Swap cells share no town: the swap matrix is NOT like-for-like.');
  }
  const raw = new Map([...towns].map(([k, m]) => {
    const scores = [...m].filter(([w]) => !common.size || common.has(w)).map(([, s]) => s);
    return [k, { score: mean(scores), n: scores.length }];
  }));
  if (raw.size < authors.length * readers.length) notes.push('The swap matrix has holes, so writer and reader effects are confounded with which pairs were run.');
  const grand = mean([...raw.values()].map((c) => c.score));
  const effect = (names, side) => Object.fromEntries(names.map((name) => [name, dp(mean([...raw].filter(([k]) => k.split('|')[side] === name).map(([, c]) => c.score)) - grand)]));
  return {
    authors, readers,
    cells: Object.fromEntries([...raw].map(([k, c]) => [k, { score: dp(c.score), n: c.n }])),
    writer: effect(authors, 0),
    reader: effect(readers, 1),
  };
}
