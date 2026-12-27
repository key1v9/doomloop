import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Day } from '../src/engine/engine.js';
import { playerDirectory, runGame } from '../src/run/game.js';
import { readRecords } from '../src/run/log.js';
import { MAX_COMMANDS, parseNotebook, parseReply, PROTOCOL_VERSION } from '../src/run/protocol.js';
import { codexProvider, runsOn } from '../src/run/providers/codex.js';
import { ProviderError } from '../src/run/providers/common.js';
import { parseModelSpec } from '../src/run/providers/index.js';
import { verifyReplay } from '../src/run/replay.js';
import { demo } from './demo-world.js';

const model = parseModelSpec('bot:test');
const config = { loops: 2, turns: 2, notebook: 10 };
const options = { world: demo, model, config, backoff: 0 };
const win = '```do\ngo Market Square\ntell Mira heron\nend day\n```';

async function scratch(t) {
  const folder = await mkdtemp(join(tmpdir(), 'doomloop-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return join(folder, 'demo.jsonl');
}

function stub(reply) {
  const starts = [], closes = [];
  return {
    starts, closes,
    async start({ system, cwd }) {
      assert.deepEqual(await readdir(cwd), []);
      const session = starts.length;
      const messages = [];
      starts.push({ system, cwd, messages });
      return {
        async send(text) {
          messages.push(text);
          return { text: await reply(text, session, messages.length), usage: { in: 1 }, ms: 1, flags: [] };
        },
        async close() { closes.push(session); },
      };
    },
  };
}

const recordsFrom = async (path) => readRecords(await readFile(path, 'utf8'));

test('reply parser runs every block in order and accepts bare verbs', () => {
  const raw = 'THINK: Find the witness.\r\n```do\r\nlook\r\n```\r\n~~~text\r\n# skip this\r\nGo Square\r\nunknown command\r\n~~~';
  assert.deepEqual(parseReply(raw), { think: 'Find the witness.', commands: ['look', 'Go Square', 'unknown command'] });
  assert.deepEqual(parseReply('My plan\n  wait 7\nLOOK.\ninspect lantern\nending soon'), {
    think: '', commands: ['wait 7', 'LOOK.', 'inspect lantern'],
  });
  assert.deepEqual(parseReply('THINK: Need a minute.\nSome prose.\n```do\nlook'), { think: 'Need a minute.', commands: ['look'] });
  for (const tail of [' Time? \n', 'oai junk', ' \n```\n```', '\nThat is my plan.']) {
    assert.deepEqual(parseReply('```do\nlook\nwait 5\n```' + tail).commands, ['look', 'wait 5']);
  }
  assert.deepEqual(parseReply('look\n```do\n# blank batch\n```'), { think: '', commands: [] });
});

test('a reply is capped at MAX_COMMANDS', () => assert.equal(parseReply('```do\n' + 'look\n'.repeat(99) + '```').commands.length, MAX_COMMANDS));

test('notebook parser counts characters, cuts safely, and uses the whole untagged reply', () => {
  assert.deepEqual(parseNotebook('ignore <NOTEBOOK>a🕰bcd</NOTEBOOK> extra', 3), { notebook: 'a🕰b', rawNotebookChars: 5 });
  assert.deepEqual(parseNotebook(' abc\n', 3), { notebook: ' ab', rawNotebookChars: 5 });
  assert.deepEqual(parseNotebook('<notebook>no budget</notebook>', 0), { notebook: '', rawNotebookChars: 9 });
});

test('resume abandons a partial day, keeping its cost and the last completed notebook', async (t) => {
  const path = await scratch(t);
  const signal = new AbortController();
  const first = stub((message, session, call) => {
    if (session === 0) return call === 1 ? 'end day' : '<notebook>keep this page</notebook>';
    if (call === 1) return 'look';
    signal.abort();
    return new Promise(() => {});
  });
  const paused = await runGame({ ...options, path, provider: first, signal: signal.signal });
  assert.equal(paused.status, 'interrupted');
  assert.deepEqual(first.closes, [0, 1]);
  const partial = await recordsFrom(path);
  assert.equal(partial[0].protocolVersion, PROTOCOL_VERSION);
  assert.deepEqual(partial.filter((record) => record.type === 'night').map((record) => record.notebook), ['keep this ']);
  assert.equal(partial.filter((record) => record.loop === 2 && record.type === 'turn').length, 1);
  verifyReplay(partial, demo, { partial: true });

  const resumed = stub(() => win);
  const end = await runGame({ ...options, path, provider: resumed });
  assert.equal(end.status, 'done');
  assert.equal(end.final.saved, 1);
  assert.equal(end.usage.in, 4);
  assert.deepEqual(end.curve, [0, 100]);
  assert.equal(resumed.starts.length, 1);
  assert.notEqual(first.starts[1].cwd, resumed.starts[0].cwd);
  assert.match(resumed.starts[0].messages[0], /Day 2 of 2 \(the final day\).*06:00\. Turns left: 2\./);
  assert.match(resumed.starts[0].messages[0], /<notebook>\nkeep this \n<\/notebook>/);
  const completed = await recordsFrom(path);
  assert.deepEqual(completed.filter((record) => record.loop === 2 && record.type === 'turn').map((record) => record.reply), [win]);
  assert.equal(completed.filter((record) => record.type === 'restart').length, 1);
  assert.deepEqual(verifyReplay(completed, demo).final, end.final);

  const neverStarted = stub(() => assert.fail('A completed game must be reused'));
  assert.deepEqual(await runGame({ ...options, path, provider: neverStarted }), end);
  assert.equal(neverStarted.starts.length, 0);
});

test('a timeout closes its session and retries while empty replies spend command turns', async (t) => {
  const path = await scratch(t);
  const provider = stub((_, session, call) => session === 0 ? new Promise(() => {}) : call === 1 ? 'Some prose.' : win);
  const end = await runGame({ ...options, config: { ...config, loops: 1 }, path, provider, timeout: 50 });
  assert.equal(end.status, 'done');
  assert.deepEqual(provider.closes, [0, 1]);
  const turns = (await recordsFrom(path)).filter((record) => record.type === 'turn');
  assert.equal(turns.length, 2);
  assert.deepEqual(turns[0].commands, []);
  assert.equal(turns[0].t0, turns[0].t1);
  assert.match(turns[1].obs, /No commands received\.[\s\S]*Clock: 06:00\. Turns left: 1\./);
});

test('missing delivered output pauses after retry exhaustion without scoring the day', async (t) => {
  const path = await scratch(t);
  const provider = stub(() => {
    throw new ProviderError('Output tokens without delivered reply text', { transient: true, usage: { in: 7, out: 3 } });
  });
  const stopped = await runGame({ ...options, path, provider, retries: 1 });
  assert.equal(stopped.status, 'interrupted');
  assert.match(stopped.reason, /without delivered reply text/);
  assert.deepEqual(provider.closes, [0, 1]);
  const records = await recordsFrom(path);
  assert.equal(records.find((record) => record.type === 'restart').usage.out, 3);
  assert.equal(records.at(-1).usage.out, 3);
  assert.ok(records.every((record) => record.type !== 'turn' && record.type !== 'end'));
  verifyReplay(records, demo, { partial: true });
});

test('provider limits preserve partial state and never create a score', async (t) => {
  const path = await scratch(t);
  const resumeAt = new Date(Date.now() + 60_000).toISOString();
  const provider = stub((_, __, call) => {
    if (call === 1) return 'look';
    throw new ProviderError('quota', { limited: true, resumeAt });
  });
  const paused = await runGame({ ...options, path, provider });
  assert.equal(paused.type, 'pause');
  assert.equal(paused.resumeAt, resumeAt);
  const untouched = stub(() => assert.fail('Provider used before the reset'));
  assert.deepEqual(await runGame({ ...options, path, provider: untouched }), paused);
  assert.equal(untouched.starts.length, 0);
  const partial = await recordsFrom(path);
  assert.ok(partial.some((record) => record.type === 'turn'));
  assert.ok(partial.every((record) => record.type !== 'end'));
  assert.throws(() => verifyReplay(partial, demo), /completed game/);
});

test('midnight presents the actual last batch result before the death ledger', async (t) => {
  const path = await scratch(t);
  const commands = ['go Footbridge', 'examine middle boards', 'examine clock', 'look'];
  const lastBatch = '\`\`\`do\n' + commands.join('\n') + '\n\`\`\`';
  const provider = stub((_, session, call) => session === 0 ? call === 1 ? lastBatch : 'rot' : win);
  const end = await runGame({ ...options, config: { ...config, turns: 1 }, path, provider });
  assert.equal(end.status, 'done');
  const actual = provider.starts[0].messages[1];
  const expected = new Day(demo).run(commands).text;
  assert.match(expected, /Two boards are black with rot/);
  assert.match(expected, /remaining 1 command was not carried out/);
  assert.ok(actual.startsWith(`${expected}\n\nTHE MIDNIGHT LEDGER\n`));
  assert.equal(provider.starts[1].messages.length, 1);
  const logged = await recordsFrom(path);
  assert.equal(logged.find((record) => record.type === 'night').obs, actual);
  verifyReplay(logged, demo);
});

test('replay rejects changes to every recorded observation and ledger', async (t) => {
  const path = await scratch(t);
  const provider = stub((message) => /^THE MIDNIGHT LEDGER$/m.test(message) ? 'notebook' : win);
  await runGame({ ...options, path, provider });
  const good = await recordsFrom(path);
  assert.deepEqual(verifyReplay(good, demo).curve, [100, 100]);
  for (const [type, field, value, error] of [
    ['state', 'obs', 'forged', /morning observation/],
    ['turn', 'obs', 'forged', /observation/],
    ['turn', 'commands', ['look'], /parsed commands/],
    ['turn', 't1', 200, /ending clock/],
    ['night', 'obs', 'forged', /night observation/],
    ['night', 'ledger', { dead: [] }, /night ledger/],
    ['night', 'notebook', 'forged', /notebook truncation/],
    ['end', 'final', { dead: [] }, /final ledger/],
    ['end', 'curve', [99, 100], /score curve/],
  ]) {
    const copy = structuredClone(good);
    copy.find((record) => record.type === type)[field] = value;
    assert.throws(() => verifyReplay(copy, demo), error);
  }
});

test('Codex handles isolated raw text, delta fallback, and tool audit events without a live call', { skip: process.platform === 'win32' }, async (t) => {
  const directory = await playerDirectory();
  t.after(directory.close);
  const bin = join(directory.cwd, '..');
  const codex = join(bin, 'codex');
  const script = `#!/usr/bin/env node
const readline = require('node:readline');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const send = data => console.log(JSON.stringify(data));
let turn = 0, threads = 0;
for (const flag of ['--disable', 'shell_tool', 'web_search="disabled"']) assert(process.argv.includes(flag));
readline.createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') send({ id, result: {} });
  if (method === 'thread/start') {
    assert(params.isolatedDynamicTools && params.ephemeral);
    assert.deepEqual(params.dynamicTools, []);
    assert.deepEqual(params.environments, []);
    assert.deepEqual(fs.readdirSync(params.cwd), []);
    assert.equal(params.baseInstructions, 'Game rules');
    send({ id, result: { isolatedDynamicTools: true, instructionSources: [], model: params.model, thread: { id: 'demo' + (threads++ || '') } } });
  }
  if (method === 'thread/inject_items') {
    assert.equal(params.threadId, 'demo1');
    assert.deepEqual(params.items.filter(item => item.role).map(item => item.role + ':' + (item.content[0].text)), ['user:first', 'assistant:look']);
    for (const item of params.items) send({ method: 'rawResponseItem/completed', params: { threadId: 'demo1', item } });
    send({ id, result: {} });
  }
  if (method === 'turn/interrupt') {
    send({ id, result: {} });
    send({ method: 'turn/completed', params: { threadId: params.threadId, turn: { id: params.turnId, status: 'failed', error: { message: 'stream disconnected' }, items: [] } } });
  }
  if (method === 'turn/start') {
    const asked = params.input[0].text;
    if (asked === 'silent' && params.threadId === 'demo') return (send({ id, result: { turn: { id: 'mute' } } }), send({ method: 'turn/started', params: { threadId: 'demo', turn: { id: 'mute' } } }));
    if (asked === 'silent') turn = 0;
    turn++;
    const turnId = String(turn);
    send({ id, result: { turn: { id: turnId } } });
    const event = (method, params) => send({ method, params: { threadId: threads > 1 ? 'demo1' : 'demo', turnId, ...params } });
    if (threads > 1) event('rawResponseItem/completed', { turnId: 'old', item: { id: 'echo', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'late echo' }] } });
    send({ method: 'turn/started', params: { threadId: threads > 1 ? 'demo1' : 'demo', turn: { id: turnId } } });
    if (threads > 1) event('rawResponseItem/completed', { turnId: 'old', item: { id: 'echo', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'late echo' }] } });
    if (turn === 1) event('rawResponseItem/completed', { item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: asked }] } });
    if (turn === 1) event('rawResponseItem/completed', { item: { id: 'raw', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'look' }] } });
    if (turn === 2) {
      event('item/agentMessage/delta', { itemId: 'dropped', delta: 'end d' });
      event('error', { error: { message: 'stream disconnected' }, willRetry: true });
      event('item/agentMessage/delta', { itemId: 'delta', delta: 'end day' });
    }
    if (turn === 4) {
      event('item/agentMessage/delta', { itemId: 'long', delta: '~~~do\\nlook\\n~~~' });
      for (let i = 0; i < 6; i++) event('item/agentMessage/delta', { itemId: 'long', delta: ' \\n'.repeat(500) });
      return;
    }
    if (turn === 5) {
      event('item/agentMessage/delta', { itemId: 'slow', delta: '~~~do\\nlook\\n~~~\\nThen:\\n~~~do\\nwait' });
      setTimeout(() => event('item/agentMessage/delta', { itemId: 'slow', delta: ' 5\\n~~~\\n end' }), 250);
      return;
    }
    if (turn === 3) event('item/completed', { item: { id: 'comment', type: 'agentMessage', phase: 'commentary', text: 'look' } });
    event('rawResponseItem/completed', { item: { type: 'function_call', name: 'fake_tool' } });
    event('thread/tokenUsage/updated', { tokenUsage: { total: { inputTokens: turn * 100, outputTokens: turn * 20 } } });
    event('turn/completed', { turn: { status: 'completed', items: [{ id: 'final', type: 'agentMessage', phase: 'final_answer', text: '' }] } });
  }
});
`;
  await writeFile(codex, script, { mode: 0o700 });
  const path = process.env.PATH;
  const home = process.env.CODEX_HOME;
  t.after(() => {
    process.env.PATH = path;
    if (home === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = home;
  });
  process.env.PATH = `${bin}:${path}`;
  process.env.CODEX_HOME = join(bin, 'empty-auth-source');
  const adapter = codexProvider({ ...parseModelSpec('codex:test@low'), patience: 100, quiet: 600 });
  const session = await adapter.start({ system: 'Game rules', cwd: directory.cwd });
  try {
    const first = await session.send('first');
    assert.equal(first.text, 'look');
    assert.equal(first.usage.in, 100);
    assert.deepEqual(first.flags, ['tool:fake_tool']);
    const again = await session.send('silent'); // held back forever: same conversation, new thread, same question
    assert.equal(again.text, 'look');
    assert.equal(again.usage.in, 100);
    assert(again.flags.includes('reply:asked-again'));
    const second = await session.send('second');
    assert.equal(second.text, 'end day');
    assert.equal(second.usage.in, 100);
    assert.equal((await session.send('third')).text, 'look');
    const cut = await session.send('runs on');
    assert(cut.text.startsWith('~~~do\nlook\n~~~'));
    assert(cut.flags.includes('reply:cut'));
    assert.equal(cut.usage.out, null);
    assert(!runsOn(`${'x'.repeat(9_000)}\n~~~do\nlook\n~~~\nDone.`) && !runsOn(`~~~do\n${'look\n'.repeat(2_000)}`));
    const slow = await session.send('trails off');
    assert.deepEqual(parseReply(slow.text).commands, ['look', 'wait 5']); // waits for the second block, not for the filler
    assert(slow.flags.includes('reply:cut'));
    const block = '~~~do\nlook\n~~~\n';
    assert(runsOn(block + ' .\n'.repeat(400)) && !runsOn(block + 'why '.repeat(200) + block));
    await assert.rejects(session.send('missing'), { transient: true, message: /output tokens without delivering reply text/ });
  } finally {
    await session.close();
  }
});
