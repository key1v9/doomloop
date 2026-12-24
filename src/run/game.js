import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { Day } from '../engine/engine.js';
import { appendRecord, checkBudgets, encodeLog, hashWorld, lockLog, readIfExists, readRecords, ROOT, writeAtomic } from './log.js';
import { morningMessage, nightMessage, parseNotebook, parseReply, PROTOCOL_VERSION, systemPrompt, turnMessage } from './protocol.js';
import { addUsage, normalizeUsage, ProviderError } from './providers/common.js';
import { verifyReplay } from './replay.js';

export const STATES = Object.freeze({ MORNING: 'MORNING', TURN: 'TURN', NIGHT: 'NIGHT', DONE: 'DONE', FAILED: 'FAILED' });
const isoNow = () => new Date().toISOString();

export async function playerDirectory() {
  const root = await realpath(ROOT);
  let temp = await realpath(tmpdir());
  const fromRoot = relative(root, temp);
  if (!isAbsolute(fromRoot) && !fromRoot.startsWith('..')) temp = await realpath('/tmp');
  const base = await mkdtemp(join(temp, 'doomloop-'));
  const cwd = join(base, 'town');
  await mkdir(cwd);
  return { cwd, close: () => rm(base, { recursive: true, force: true }) };
}

export async function withDeadline(work, { signal, timeout } = {}) {
  signal?.throwIfAborted();
  const local = new AbortController();
  const abort = () => local.abort(signal.reason);
  signal?.addEventListener('abort', abort, { once: true });
  const timer = timeout == null ? null : setTimeout(() => local.abort(
    new ProviderError('Player turn timed out', { transient: true }),
  ), timeout);
  let rejectOnAbort;
  try {
    const aborted = new Promise((_, reject) => {
      rejectOnAbort = () => reject(local.signal.reason);
      local.signal.addEventListener('abort', rejectOnAbort, { once: true });
    });
    return await Promise.race([work(local.signal), aborted]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    local.signal.removeEventListener('abort', rejectOnAbort);
  }
}

function summarize(records) {
  const usage = normalizeUsage();
  const flags = new Set();
  for (const record of records) {
    if (record.type === 'end') {
      for (const flag of record.errorFlags ?? []) flags.add(flag);
      continue;
    }
    addUsage(usage, record.usage);
    for (const flag of record.flags ?? []) flags.add(flag);
  }
  return { usage, flags: [...flags] };
}

/** Run one logged game. The provider session belongs to exactly one day. */
export async function runGame({
  world, model, provider, path, config = { loops: world.loops, turns: world.turns, notebook: world.notebook },
  signal, timeout = 600_000, retries = 2, backoff = 1_000, onProgress = () => {},
  swap, initialNotebook = '', startLoop = 1,
}) {
  checkBudgets(config);
  const initial = {
    type: 'header', v: 1, protocolVersion: PROTOCOL_VERSION, state: STATES.MORNING,
    worldId: world.id, worldHash: hashWorld(world), tier: world.tier, seed: world.seed,
    model, config, startedAt: isoNow(),
    ...(swap ? { swap, startLoop, initialNotebook } : {}),
  };
  const unlock = await lockLog(path);
  let session;
  let directory;
  try {
    let records = [];
    let checkpoint = 1;
    let notebook = initialNotebook;
    let loop = startLoop;
    const curve = [];
    const stored = await readIfExists(path);

    async function append(record) {
      await appendRecord(path, record);
      records.push(record);
    }

    async function closeDay() {
      const closing = session;
      session = null;
      try {
        await closing?.close();
      } finally {
        const cleaning = directory;
        directory = null;
        await cleaning?.close();
      }
    }

    async function restart(reason) {
      const discarded = records.slice(checkpoint);
      if (!discarded.length) return;
      const summary = summarize(discarded);
      records = records.slice(0, checkpoint);
      records.push({ type: 'restart', state: STATES.MORNING, loop, reason, ...summary, at: isoNow() });
      await writeAtomic(path, encodeLog(records));
    }

    if (stored == null) {
      await writeAtomic(path, encodeLog([initial]), { exclusive: true });
      records.push(initial);
    } else {
      records = readRecords(stored, { live: true });
      const prior = records[0];
      const stable = ({ startedAt, ...header }) => header;
      if (!prior || !isDeepStrictEqual(stable(prior), stable(initial))) {
        throw new Error(`Resume configuration differs from the existing log at ${path}`);
      }
      const replay = verifyReplay(records, world, { partial: true });
      if (replay.end?.status === 'done') return replay.end;
      const pause = records.at(-1);
      if (pause.type === 'pause' && pause.status === 'limited' && Date.parse(pause.resumeAt) > Date.now()) return pause;
      for (const [index, record] of records.entries()) {
        if (record.type !== 'night') continue;
        checkpoint = index + 1;
        loop = record.loop + 1;
        notebook = record.notebook;
        curve.push(record.ledger.score);
      }
      await restart('resume');
      if (stored !== encodeLog(records) && records.length === checkpoint) await writeAtomic(path, encodeLog(records));
    }

    const system = systemPrompt(config);
    let state = STATES.MORNING;
    let attempt = 0;
    let turn = 0;
    let day;
    let obs;
    let lastResult;

    async function send(text) {
      const result = await withDeadline((turnSignal) => session.send(text, { signal: turnSignal }), { signal, timeout });
      if (typeof result?.text !== 'string') throw new ProviderError('Provider returned no reply text');
      return { ...result, usage: normalizeUsage(result.usage), flags: result.flags ?? [], ms: result.ms ?? 0 };
    }

    function progress() {
      onProgress({
        model, world, loop, loops: config.loops, turn, now: day.now,
        saved: Math.max(0, world.souls.length - day.dead.length),
        usage: summarize(records).usage,
      });
    }

    while (state !== STATES.DONE && state !== STATES.FAILED) {
      try {
        signal?.throwIfAborted();
        switch (state) {
          case STATES.MORNING:
            day = new Day(world);
            turn = 0;
            lastResult = null;
            obs = morningMessage(world, day, { loop, loops: config.loops, turns: config.turns, notebook });
            directory = await playerDirectory();
            session = await provider.start({ system, cwd: directory.cwd });
            state = STATES.TURN;
            await append({ type: 'state', state, loop, obs });
            progress();
            break;

          case STATES.TURN: {
            const response = await send(obs);
            const { commands, think } = parseReply(response.text);
            const t0 = day.now;
            lastResult = commands.length ? day.run(commands).text : null;
            turn++;
            state = day.over || day.playerDead || turn === config.turns ? STATES.NIGHT : STATES.TURN;
            await append({
              type: 'turn', state, loop, turn, obs, reply: response.text, think, commands,
              t0, t1: day.now, usage: response.usage, ms: response.ms, flags: response.flags,
            });
            obs = turnMessage(day, lastResult, config.turns - turn);
            progress();
            break;
          }

          case STATES.NIGHT: {
            const ledger = day.finish();
            if (loop === config.loops) {
              await closeDay();
              curve.push(ledger.score);
              state = STATES.DONE;
              const end = { type: 'end', state, status: 'done', final: ledger, curve, ...summarize(records), endedAt: isoNow() };
              await append(end);
              progress();
              return end;
            }
            obs = nightMessage(world, ledger, config.notebook, lastResult);
            const response = await send(obs);
            await closeDay();
            const next = parseNotebook(response.text, config.notebook);
            state = STATES.MORNING;
            await append({
              type: 'night', state, loop, ledger, obs, reply: response.text, ...next,
              usage: response.usage, ms: response.ms, flags: response.flags,
            });
            progress();
            curve.push(ledger.score);
            notebook = next.notebook;
            checkpoint = records.length;
            loop++;
            attempt = 0;
            break;
          }
        }
      } catch (error) {
        const flags = [...new Set([...(error.flags ?? []), ...(session?.flags ?? [])])];
        await closeDay();
        if (signal?.aborted || error.limited || error.transient) {
          if (!signal?.aborted && !error.limited && attempt < retries) {
            if (flags.length || error.usage) await append({ type: 'pause', state, loop, status: 'retrying', flags, usage: error.usage });
            await restart(error.message);
            state = STATES.MORNING;
            try {
              await delay(backoff * (2 ** attempt++), undefined, { signal });
              continue;
            } catch (waitError) {
              if (!signal?.aborted) throw waitError;
            }
          }
          const pause = {
            type: 'pause', state, loop, status: error.limited ? 'limited' : 'interrupted',
            reason: signal?.aborted ? 'Interrupted' : error.message,
            resumeAt: error.resumeAt ?? null, flags, ...(error.usage ? { usage: error.usage } : {}), at: isoNow(),
          };
          await append(pause);
          return pause;
        }
        state = STATES.FAILED;
        const summary = summarize(records);
        const end = {
          type: 'end', state, status: 'failed', final: null, curve, ...summary,
          flags: [...new Set([...summary.flags, ...flags])], errorFlags: flags, reason: error.message, endedAt: isoNow(),
        };
        await append(end);
        return end;
      }
    }
  } finally {
    try {
      await session?.close();
    } finally {
      try {
        await directory?.close();
      } finally {
        await unlock();
      }
    }
  }
}
