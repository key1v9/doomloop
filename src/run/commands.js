import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { campaignReport, catalog, listCampaigns, listGames, summarizeGame } from './catalog.js';
import { playerDirectory, runGame, withDeadline } from './game.js';
import { campaignWorld, loadWorld, readRecords, RUN_DIR, safeId, writeAtomic } from './log.js';
import { cliEnv, ProviderError } from './providers/common.js';
import { makeProvider, parseModelSpec, slug } from './providers/index.js';
import { verifyReplay } from './replay.js';
import { startServer } from './server.js';
import { BLANK, swapJobs } from './swap.js';

const exec = promisify(execFile);

async function status({ campaign }) {
  const ids = campaign ? [safeId(campaign, 'campaign')] : await listCampaigns();
  const all = await Promise.all(ids.map(async (id) => ({ id, games: await listGames(id) })));
  if (!all.some(({ games }) => games.length)) {
    console.log('No games found.');
    return;
  }
  for (const { id, games } of all) {
    if (!games.length) continue;
    console.log(id);
    for (const game of games) {
      const row = summarizeGame(game);
      const save = row.score == null ? '' : `  ${row.score.toFixed(1)}%`;
      const resume = row.resumeAt ? `  resumes ${row.resumeAt}` : '';
      console.log(`  ${row.spec}  ${row.worldId}  ${row.status}  day ${row.loop}${save}${resume}`);
    }
  }
}

const display = (n) => n == null ? '—' : String(n);

async function report({ campaign }) {
  const { id, report: result } = await campaignReport(campaign);
  const file = join(RUN_DIR, id, 'report.json');
  await writeAtomic(file, JSON.stringify(result, null, 2) + '\n');
  await writeAtomic(join(RUN_DIR, 'index.json'), JSON.stringify(await catalog(), null, 2) + '\n');
  if (result.models.length) console.table(result.models.map((row) => ({
    model: row.spec, towns: row.games, 'souls %': display(row.souls.mean),
    '95% interval': row.souls.lo == null ? '—' : `${row.souls.lo}–${row.souls.hi}`,
    AUC: display(row.auc), curve: row.curve.join(', '),
    'seen/noted/used': `${row.funnel.seen}/${row.funnel.noted}/${row.funnel.used}`,
    flags: row.flags.join(', '),
  })));
  if (result.swap) {
    console.table(result.swap.authors.map((author) => ({
      author, ...Object.fromEntries(result.swap.readers.map((reader) => {
        const cell = result.swap.cells[`${author}|${reader}`];
        return [reader, cell ? `${cell.score}% (n=${cell.n})` : '—'];
      })),
    })));
  }
  if (result.note) console.log(result.note);
  console.log(file);
}

async function swap(values, _, signal, { models, number, campaignJobs }) {
  const campaign = safeId(values.campaign, 'campaign');
  const names = (values.authors ?? '').split(',').map((name) => name.trim());
  const real = names.filter((name) => name !== BLANK);
  const authors = [...(real.length ? models(real.join(','), 'authors').map(({ spec }) => spec) : []), ...(names.includes(BLANK) ? [BLANK] : [])];
  if (values.world) safeId(values.world, 'world ID');
  const jobs = await swapJobs({ campaign, authors, readers: models(values.readers, 'readers'), world: values.world });
  const count = values.jobs == null ? 2 : number(values.jobs, 'jobs');
  if (count < 1 || count > 4) throw new Error('--jobs must be between 1 and 4');
  return campaignJobs(jobs, count, signal);
}

function terminalProvider(lines) {
  return {
    async start() {
      async function line() {
        const { value, done } = await lines.next();
        if (done) throw new ProviderError('Terminal input closed', { transient: true });
        return value;
      }
      return {
        async send(text) {
          console.log(`\n${text}\n`);
          let reply;
          if (/^THE MIDNIGHT LEDGER$/m.test(text)) {
            console.log('Write your notebook. Enter a single period on its own line to finish.');
            const page = [];
            for (let input = await line(); input !== '.'; input = await line()) page.push(input);
            reply = `<notebook>${page.join('\n')}</notebook>`;
          } else {
            console.log('Enter a command, or start a fenced block for a batch.');
            reply = await line();
            if (/^`{3,}/.test(reply.trim())) {
              const batch = [reply];
              for (;;) {
                const input = await line();
                batch.push(input);
                if (/^\s*`{3,}\s*$/.test(input)) break;
              }
              reply = batch.join('\n');
            }
          }
          return { text: reply, ms: 0, flags: [] };
        },
        async close() {},
      };
    },
  };
}

async function play(values, _, signal, { budgets }) {
  const world = await loadWorld(values.world ?? 'hamlet-2612', { generateMissing: true, save: true });
  const model = parseModelSpec(`human:${values.name ?? 'local'}`);
  const path = join(RUN_DIR, 'humans', safeId(slug(model.spec), 'human player'), `${world.id}-${randomUUID()}.jsonl`);
  const input = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  const ctrlC = new AbortController();
  const abort = AbortSignal.any([signal, ctrlC.signal]);
  input.on('SIGINT', () => ctrlC.abort(new Error('Interrupted')));
  abort.addEventListener('abort', () => input.close(), { once: true });
  try {
    const result = await runGame({
      path, world, model, provider: terminalProvider(input[Symbol.asyncIterator]()), config: budgets(world, values),
      signal: abort, timeout: null, retries: 0,
    });
    if (result.final) console.log(`\nFinal day: ${result.final.saved}/${result.final.total} souls saved.`);
    else console.log(`\nGame ${result.status}. ${result.reason}`);
    console.log(path);
    return ctrlC.signal.aborted ? 130 : result.status === 'done' ? 0 : 1;
  } finally {
    input.close();
  }
}

async function gen(values, _, __, { number }) {
  const id = `${safeId(values.tier, 'tier')}-${number(values.seed, 'seed')}`;
  const world = await loadWorld(id, { generateMissing: true, save: true });
  console.log(`${world.id}  ${world.town}  ${world.souls.length} souls  ${world.solution.saved} verified\n${join('worlds', `${world.id}.json`)}`);
}

async function replay(_, positionals) {
  if (positionals.length !== 1) throw new Error('Usage: ./doomloop replay FILE');
  const path = resolve(positionals[0]);
  const records = readRecords(await readFile(path, 'utf8'));
  const campaign = relative(RUN_DIR, path).split(sep)[0];
  const id = records[0]?.worldId;
  const world = await (/^[\w.-]+$/.test(campaign) && campaign !== '..' ? campaignWorld(campaign, id) : loadWorld(id));
  const { curve, final, loop, turn } = verifyReplay(records, world, { partial: true });
  if (final) console.log(`Verified ${world.id}: ${final.saved}/${final.total} saved across ${curve.length} day(s).`);
  else console.log(`Verified recorded play for ${world.id} through day ${loop}, turn ${turn}. No final score.`);
}

async function film(values, positionals, signal) {
  if (positionals.length < 1 || positionals.length > 2) throw new Error('Usage: ./doomloop film RUN [RUN_B] [--out FILE] [--size 1080x1080]');
  const { film: shoot } = await import('./film.js');
  const { out, seconds } = await shoot({
    runs: positionals, out: values.out ?? 'film.mp4', size: values.size, signal,
    onProgress: (done, total) => process.stderr.write(`\rFilming ${Math.round((100 * done) / total)}%`),
  });
  console.log(`\n${out}  ${seconds.toFixed(0)}s`);
}

async function cliStatus(command, loginArgs, cwd) {
  const options = { cwd, env: cliEnv(), timeout: 10_000 };
  try {
    await exec(command, ['--version'], options);
  } catch (error) {
    return error.code === 'ENOENT' ? 'missing' : 'unavailable';
  }
  try {
    await exec(command, loginArgs, options);
    return 'signed in';
  } catch {
    return 'sign-in unavailable';
  }
}

async function doctor({ ping }, _, signal) {
  const directory = await playerDirectory();
  try {
    const [claude, codex] = await Promise.all([
      cliStatus('claude', ['auth', 'status'], directory.cwd),
      cliStatus('codex', ['login', 'status'], directory.cwd),
    ]);
    const providers = [
      ['claude', claude, `claude:${process.env.DOOMLOOP_CLAUDE_MODEL ?? 'claude-haiku-5-5@low'}`],
      ['codex', codex, `codex:${process.env.DOOMLOOP_CODEX_MODEL ?? 'gpt-6-luna@low'}`],
      ['openai', process.env.OPENAI_API_KEY ? 'API key present' : 'API key missing', `openai:${process.env.DOOMLOOP_OPENAI_MODEL ?? 'gpt-4o-mini'}`],
      ['anthropic', process.env.ANTHROPIC_API_KEY ? 'API key present' : 'API key missing', `anthropic:${process.env.DOOMLOOP_ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001'}`],
    ];
    let failed = false;
    for (const [provider, status, spec] of providers) {
      console.log(`${provider}  ${status}`);
      if (!ping || !['signed in', 'API key present'].includes(status)) continue;
      const pingDir = await playerDirectory();
      let session;
      try {
        const adapter = await makeProvider(parseModelSpec(spec));
        session = await adapter.start({ system: 'Reply with the single word OK.', cwd: pingDir.cwd });
        const result = await withDeadline((turnSignal) => session.send('OK?', { signal: turnSignal }), { signal, timeout: 30_000 });
        if (!result.text.trim() || result.flags?.length) throw new Error('Ping returned no text or attempted a tool');
        console.log(`  ping ok (${result.ms} ms)`);
      } catch (error) {
        console.log(`  ping failed (${error.message})`);
        failed = true;
      } finally {
        try { await session?.close(); } finally { await pingDir.close(); }
      }
    }
    return failed ? 1 : 0;
  } finally {
    await directory.close();
  }
}

async function serve({ port }, _, signal, { number }) {
  const chosen = port == null ? 4242 : number(port, 'port');
  if (chosen < 0 || chosen > 65535) throw new Error('Invalid --port');
  const server = await startServer({ port: chosen, signal });
  console.log(`DOOMLOOP at http://127.0.0.1:${server.address().port}/`);
  await once(server, 'close');
}

export const commands = { status, report, swap, play, gen, replay, film, doctor, serve };
