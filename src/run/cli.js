import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { hhmm } from '../engine/engine.js';
import { runGame } from './game.js';
import { campaignWorld, checkBudgets, ROOT, RUN_DIR, safeId } from './log.js';
import { makeProvider, parseModelSpec, slug } from './providers/index.js';

const STRING = { type: 'string' };
const BOOL = { type: 'boolean' };
const BUDGET = { loops: STRING, turns: STRING, notebook: STRING };
const WORLD = { world: STRING, tier: STRING, seeds: STRING, season: STRING };
const USAGE = {
  run: 'run --model SPEC[,SPEC] [--world ID | --tier T --seeds 1,2 | --season NAME] [--campaign ID] [--jobs 2] [--loops N --turns N --notebook N]',
  status: 'status [--campaign ID]',
  report: 'report [--campaign ID]',
  swap: 'swap --campaign ID --authors SPEC[,SPEC][,blank] --readers SPEC[,SPEC] [--world ID] [--jobs 2]',
  play: 'play [--world ID] [--name NAME] [--loops N --turns N --notebook N]',
  gen: 'gen --tier T --seed N',
  replay: 'replay FILE',
  film: 'film RUN [RUN_B] [--out film.mp4] [--size 1080x1080]',
  doctor: 'doctor [--ping]',
  serve: 'serve [--port 4242]',
};

function usage(command) {
  if (command) console.log(`./doomloop ${USAGE[command]}`);
  else console.log(['DOOMLOOP', ...Object.values(USAGE).map((line) => `  ./doomloop ${line}`)].join('\n'));
}

function number(value, name) {
  const n = Number(value);
  if (!/^-?\d+$/.test(value ?? '') || !Number.isSafeInteger(n)) throw new Error(`--${name} must be an integer`);
  return n;
}

function split(values, name) {
  if (!values) throw new Error(`--${name} is required`);
  const items = values.split(',').map((item) => item.trim());
  if (items.some((item) => !item) || new Set(items).size !== items.length) throw new Error(`Invalid --${name} list`);
  return items;
}

function models(values, name) {
  const result = split(values, name).map(parseModelSpec);
  if (new Set(result.map((model) => slug(model.spec))).size !== result.length) {
    throw new Error(`Two specifications in --${name} map to the same log directory`);
  }
  if (result.some((model) => model.provider === 'human')) throw new Error('Use doomloop play for human players');
  for (const model of result) safeId(slug(model.spec), 'model slug');
  return result;
}

function budgets(world, overrides, season = {}) {
  return checkBudgets(Object.fromEntries(Object.keys(BUDGET).map((flag) => [
    flag, overrides[flag] != null ? number(overrides[flag], flag) : season[flag] ?? world[flag],
  ])));
}

function newCampaign() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

async function selectedWorlds(values, campaign) {
  if (values.world && (values.tier || values.seeds)) throw new Error('Choose either --world or --tier with --seeds');
  if (!!values.tier !== !!values.seeds) throw new Error('--tier and --seeds must be supplied together');
  const name = values.season ?? (!values.world && !values.tier ? 'season-1' : null);
  const season = name ? JSON.parse(await readFile(join(ROOT, 'src', 'run', 'seasons', `${safeId(name, 'season')}.json`), 'utf8')) : {};
  const ids = values.world ? [values.world] : values.tier ?
    split(values.seeds, 'seeds').map((seed) => `${safeId(values.tier, 'tier')}-${number(seed, 'seeds')}`) : season.worlds;
  return Promise.all([...new Set(ids)].map(async (id) => {
    const world = await campaignWorld(campaign, id, { generateMissing: true, save: true, snapshot: true });
    return { world, config: budgets(world, values, season.budgets) };
  }));
}

function progress({ model, world, loop, loops, turn, now, saved, usage }) {
  const cost = usage.usd == null ? '—' : `$${usage.usd.toFixed(4)}`;
  console.error(`${model.label}  ${world.town}/${world.id}  day ${loop}/${loops}  ${hhmm(now)}  turn ${turn}  souls ${saved}/${world.souls.length}  ${cost}`);
}

async function campaignJobs(jobs, jobsCount, signal) {
  const campaign = new AbortController();
  const active = AbortSignal.any([signal, campaign.signal]);
  let next = 0;
  let exitCode = 0;
  const run = async () => {
    while (next < jobs.length && !active.aborted) {
      const job = jobs[next++];
      try {
        const provider = await makeProvider(job.model, job.world);
        const result = await runGame({ ...job, provider, signal: active, onProgress: progress });
        const who = `${job.model.spec} / ${job.world.id}`;
        if (result.status === 'done') {
          console.log(`${who}  ${result.final.saved}/${result.final.total} saved  ${job.path}`);
        } else {
          console.error(`${who}  ${result.status}  ${result.reason ?? ''}`.trimEnd());
          exitCode = 1;
          if (result.status === 'limited') {
            campaign.abort(new Error('Campaign paused by provider limits'));
            console.error(result.resumeAt ? `Resume at ${result.resumeAt} using the same command.` :
              'Resume with the same command once the provider quota resets or is restored.');
            exitCode = 75;
          }
        }
      } catch (error) {
        console.error(error.message);
        if (exitCode !== 75) exitCode = 1;
      }
    }
  };
  await Promise.all(Array.from({ length: jobsCount }, run));
  return campaign.signal.aborted ? 75 : exitCode;
}

async function run(values, signal) {
  const list = models(values.model, 'model');
  const jobsCount = values.jobs == null ? 2 : number(values.jobs, 'jobs');
  if (jobsCount < 1 || jobsCount > 4) throw new Error('--jobs must be between 1 and 4');
  const campaign = safeId(values.campaign ?? newCampaign(), 'campaign');
  const worlds = await selectedWorlds(values, campaign);
  const jobs = worlds.flatMap(({ world, config }) => list.map((model) => ({
    model, world, config, path: join(RUN_DIR, campaign, slug(model.spec), `${world.id}.jsonl`),
  })));
  console.log(`Campaign ${campaign}`);
  return campaignJobs(jobs, jobsCount, signal);
}

const options = {
  run: { model: STRING, ...WORLD, ...BUDGET, campaign: STRING, jobs: STRING },
  status: { campaign: STRING },
  report: { campaign: STRING },
  swap: { campaign: STRING, authors: STRING, readers: STRING, world: STRING, jobs: STRING },
  play: { world: STRING, name: STRING, ...BUDGET },
  gen: { tier: STRING, seed: STRING },
  replay: {},
  film: { out: STRING, size: STRING },
  doctor: { ping: BOOL },
  serve: { port: STRING },
};

export async function main(args, signal) {
  const [command, ...argv] = args;
  if (!command || command === '--help' || command === '-h') return usage();
  if (!Object.hasOwn(USAGE, command)) throw new Error(`Unknown command "${command}". See ./doomloop --help.`);
  const { values, positionals } = parseArgs({
    args: argv, options: { ...options[command], help: { ...BOOL, short: 'h' } }, allowPositionals: command === 'replay' || command === 'film',
  });
  if (values.help) return usage(command);
  if (command === 'run') return run(values, signal);
  const { commands } = await import('./commands.js');
  return commands[command](values, positionals, signal, { newCampaign, number, models, budgets, campaignJobs });
}
