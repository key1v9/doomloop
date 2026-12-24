import { basename, join, relative, sep } from 'node:path';
import { campaignWorld, entries, loadWorld, readIfExists, readRecords, ROOT, RUN_DIR, safeId, WORLD_DIR } from './log.js';

async function gamePaths(folder, depth) {
  const list = await entries(folder);
  return (await Promise.all(list.map((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory() && depth > 0) return gamePaths(path, depth - 1);
    return entry.isFile() && entry.name.endsWith('.jsonl') ? [path] : [];
  }))).flat().sort();
}

export const webPath = (path) => '/' + relative(ROOT, path).split(sep).map(encodeURIComponent).join('/');

export async function listGames(campaign) {
  const folder = join(RUN_DIR, safeId(campaign, 'campaign'));
  const paths = await gamePaths(folder, 2);
  return (await Promise.all(paths.map(async (file) => {
    const text = await readIfExists(file);
    if (text == null) return null;
    let records;
    try { records = readRecords(text, { live: true }); } catch { return null; }
    if (records[0]?.type !== 'header') return null;
    return { file, text, records, header: records[0], path: webPath(file) };
  }))).filter(Boolean);
}

export async function listCampaigns() {
  return (await entries(RUN_DIR)).filter((entry) => entry.isDirectory() &&
    /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,199}$/.test(entry.name)).map((entry) => entry.name).sort();
}

export function summarizeGame({ records, header, path }) {
  const last = records.at(-1);
  const night = records.findLast((record) => record.type === 'night');
  const turn = records.findLast((record) => record.type === 'turn');
  const status = last.type === 'end' ? last.status : last.type === 'pause' ? 'paused' : 'running';
  const loop = last.loop ?? (status === 'done' ? header.config.loops : turn?.loop ?? header.startLoop ?? 1);
  return {
    path, label: header.model.label, spec: header.model.spec, worldId: header.worldId, tier: header.tier,
    status, loop, score: last.type === 'end' ? last.final?.score ?? null : night?.ledger.score ?? null,
    ...(turn?.loop === loop ? { turn: turn.turn, clock: turn.t1 } : {}),
    ...(last.resumeAt ? { resumeAt: last.resumeAt } : {}),
    ...(header.swap ? { swap: header.swap } : {}),
  };
}

export async function catalog() {
  const [ids, worldEntries] = await Promise.all([listCampaigns(), entries(WORLD_DIR)]);
  const [campaigns, worlds] = await Promise.all([
    Promise.all(ids.map(async (id) => ({ id, games: (await listGames(id)).map(summarizeGame) }))),
    Promise.all(worldEntries.filter((entry) => entry.isFile() && entry.name.endsWith('.json')).map(async (entry) => {
      const id = basename(entry.name, '.json');
      try {
        const world = await loadWorld(id);
        return { id, tier: world.tier, seed: world.seed, souls: world.souls.length };
      } catch { return null; }
    })),
  ]);
  return { campaigns: campaigns.filter((c) => c.games.length), worlds: worlds.filter(Boolean).sort((a, b) => a.id.localeCompare(b.id)) };
}

export async function campaignReport(requested) {
  let id = requested;
  let logs;
  if (id != null) {
    logs = await listGames(id);
  } else {
    const campaigns = await Promise.all((await listCampaigns()).map(async (name) => ({ id: name, logs: await listGames(name) })));
    const latest = campaigns.flatMap((campaign) => campaign.logs.map(({ header }) => ({ campaign, startedAt: header.startedAt })))
      .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0]?.campaign;
    ({ id, logs } = latest ?? {});
  }
  if (!logs?.length) {
    const error = new Error(id ? `No game logs in campaign ${id}` : 'No campaigns with game logs');
    error.status = 404;
    throw error;
  }
  const { parseLog, buildReport } = await import('../analyze/index.js');
  const games = logs.map(({ text, path }) => parseLog(text, path));
  const worlds = new Map();
  await Promise.all([...new Set(logs.map(({ header }) => header.worldId))].map(async (worldId) => {
    // The analyzer reports unavailable worlds in the report's notes.
    try { worlds.set(worldId, await campaignWorld(id, worldId)); } catch { /* unavailable */ }
  }));
  return { id, report: buildReport(games, worlds) };
}
