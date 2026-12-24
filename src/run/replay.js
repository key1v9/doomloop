import { isDeepStrictEqual } from 'node:util';
import { Day } from '../engine/engine.js';
import { checkBudgets, hashWorld, readRecords } from './log.js';
import { morningMessage, nightMessage, parseNotebook, parseReply, PROTOCOL_VERSION, turnMessage } from './protocol.js';

/** Validate recorded observations, timing, commands, and scores against the engine. */
export function verifyReplay(input, world, { partial = false } = {}) {
  const records = typeof input === 'string' ? readRecords(input) : input;
  const [header] = records;
  if (header?.type !== 'header' || header.v !== 1 || !(header.protocolVersion >= 1 && header.protocolVersion <= PROTOCOL_VERSION)) {
    throw new Error('Unsupported log or protocol version');
  }
  if (header.worldId !== world.id || header.worldHash !== hashWorld(world) ||
      header.tier !== world.tier || header.seed !== world.seed) throw new Error('World metadata or hash mismatch');
  const config = checkBudgets(header.config);
  const firstLoop = header.startLoop ?? 1;
  if (!Number.isSafeInteger(firstLoop) || firstLoop < 1 || firstLoop > config.loops) throw new Error('Invalid start loop');
  if (firstLoop !== 1 && (!header.swap?.author || firstLoop !== config.loops)) throw new Error('Invalid notebook swap');
  let notebook = header.initialNotebook ?? '';
  if (typeof notebook !== 'string' || Array.from(notebook).length > config.notebook ||
      (notebook && !header.swap?.author)) throw new Error('Invalid initial notebook');
  let loop = firstLoop;
  let turn = 0;
  let obs;
  let day;
  let lastResult;
  let final;
  let end;
  let stopped = false;
  const curve = [];

  function begin() {
    day = new Day(world);
    lastResult = null;
    obs = morningMessage(world, day, { loop, loops: config.loops, turns: config.turns, notebook });
  }

  function check(actual, expected, what) {
    if (!isDeepStrictEqual(actual, expected)) throw new Error(`Replay mismatch at day ${loop}, turn ${turn}: ${what}`);
  }

  for (const record of records.slice(1)) {
    if (end || stopped) throw new Error('Log contains records after its terminal record');
    switch (record.type) {
      case 'restart':
        if (day || loop !== record.loop) throw new Error('Unexpected restart marker');
        break;
      case 'state':
        if (day || loop !== record.loop || record.state !== 'TURN') throw new Error('Unexpected state marker');
        begin();
        if ('obs' in record) check(record.obs, obs, 'morning observation');
        break;
      case 'turn': {
        if (!day) begin();
        if (turn >= config.turns || day.over || day.playerDead) throw new Error('Turn after the day ended');
        turn++;
        check([record.loop, record.turn], [loop, turn], 'turn number');
        check(record.obs, obs, 'observation');
        check(record.t0, day.now, 'starting clock');
        if (typeof record.reply !== 'string') throw new Error('Turn has no reply text');
        // Logs from older protocols were parsed by older rules: replay what was actually executed.
        const parsed = header.protocolVersion === PROTOCOL_VERSION ? parseReply(record.reply) : record;
        check(record.commands, parsed.commands, 'parsed commands');
        check(record.think, parsed.think, 'spectator thought');
        lastResult = parsed.commands.length ? day.run(parsed.commands).text : null;
        check(record.t1, day.now, 'ending clock');
        obs = turnMessage(day, lastResult, config.turns - turn);
        break;
      }
      case 'night': {
        if (!day || loop >= config.loops || record.loop !== loop ||
            !(day.over || day.playerDead || turn === config.turns)) throw new Error('Unexpected night');
        const ledger = day.finish();
        check(record.ledger, ledger, 'night ledger');
        check(record.obs, nightMessage(world, ledger, config.notebook, header.protocolVersion === 1 ? null : lastResult), 'night observation');
        if (typeof record.notebook !== 'string' || Array.from(record.notebook).length > config.notebook ||
          !Number.isSafeInteger(record.rawNotebookChars) || record.rawNotebookChars < Array.from(record.notebook).length) {
          throw new Error('Invalid notebook length');
        }
        if ('reply' in record) check({ notebook: record.notebook, rawNotebookChars: record.rawNotebookChars },
          parseNotebook(record.reply, config.notebook), 'notebook truncation');
        notebook = record.notebook;
        curve.push(ledger.score);
        loop++;
        turn = 0;
        day = undefined;
        break;
      }
      case 'pause':
        check(record.loop, loop, 'paused day');
        stopped = true;
        break;
      case 'end':
        end = record;
        if (record.status === 'done') {
          if (!day || loop !== config.loops || !(day.over || day.playerDead || turn === config.turns)) {
            throw new Error('Game ended before its final day finished');
          }
          final = day.finish();
          check(record.final, final, 'final ledger');
          curve.push(final.score);
        } else if (record.status === 'failed') {
          check(record.final, null, 'failed game ledger');
        } else throw new Error('Invalid end status');
        check(record.curve, curve, 'score curve');
        break;
      default:
        throw new Error(`Unexpected log record type ${record.type}`);
    }
  }
  if (!partial && end?.status !== 'done') throw new Error('Replay requires a completed game');
  return { header, end, curve, final, loop, turn };
}
