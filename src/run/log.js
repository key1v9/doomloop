import { createHash, randomUUID } from 'node:crypto';
import { appendFile, link, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const WORLD_DIR = join(ROOT, 'worlds');
export const RUN_DIR = join(ROOT, 'runs');

export function safeId(value, kind = 'identifier') {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,199}$/.test(value)) {
    throw new Error(`Invalid ${kind}`);
  }
  return value;
}

export const hashWorld = (world) => createHash('sha256').update(JSON.stringify(world)).digest('hex');
export const encodeLog = (records) => records.map((record) => JSON.stringify(record) + '\n').join('');

export function readRecords(text, { live = false } = {}) {
  const lines = text.split('\n');
  if (live) lines.pop(); // Ignore any bytes beyond the last committed newline.
  while (lines.at(-1) === '') lines.pop();
  return lines.map((line, index) => {
    try {
      const record = JSON.parse(line);
      if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error();
      return record;
    } catch {
      throw new Error(`Invalid log record on line ${index + 1}`);
    }
  });
}

export async function appendRecord(path, record) {
  await appendFile(path, encodeLog([record]), { encoding: 'utf8', flush: true });
}

export async function writeAtomic(path, text, { exclusive = false } = {}) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, text, { flag: 'wx', flush: true });
    if (exclusive) await link(temp, path);
    else await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function readIfExists(path) {
  return readFile(path, 'utf8').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
}

export async function entries(path) {
  return readdir(path, { withFileTypes: true }).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
}

export function checkBudgets(config) {
  for (const [name, maximum] of Object.entries({ loops: 100, turns: 1_000, notebook: 100_000 })) {
    if (!Number.isSafeInteger(config?.[name]) || config[name] < (name === 'notebook' ? 0 : 1) || config[name] > maximum) {
      throw new Error(`Invalid ${name} budget`);
    }
  }
  return config;
}

export async function loadWorld(id, { generateMissing = false, save = false } = {}) {
  safeId(id, 'world ID');
  const path = join(WORLD_DIR, `${id}.json`);
  const stored = await readIfExists(path);
  if (stored != null) {
    const world = JSON.parse(stored);
    if (world.id !== id) throw new Error(`Stored world ID differs from ${id}`);
    return world;
  }
  if (id === 'demo-0' && generateMissing) {
    const { demo } = await import('../../test/demo-world.js');
    if (save) await saveWorld(demo);
    return demo;
  }
  const match = /^([a-z][a-z0-9_]*)-(-?\d+)$/.exec(id);
  if (!generateMissing || !match) throw new Error(`World ${id} is unavailable`);
  const { generate } = await import('../gen/index.js');
  const world = await generate(match[1], Number(match[2]));
  if (world.id !== id) throw new Error(`Generated world ID differs from ${id}`);
  if (save) await saveWorld(world);
  return world;
}

/**
 * The world a campaign was played on. The first run stores a copy beside its logs, so changing the generator
 * later never breaks an old replay or a resumed game.
 */
export async function campaignWorld(campaign, id, { snapshot = false, ...options } = {}) {
  const folder = join(RUN_DIR, safeId(campaign, 'campaign'), 'worlds');
  const stored = await readIfExists(join(folder, `${safeId(id, 'world ID')}.json`));
  if (stored != null) return JSON.parse(stored);
  const world = await loadWorld(id, options);
  if (snapshot) await saveWorld(world, folder);
  return world;
}

export async function saveWorld(world, folder = WORLD_DIR) {
  const path = join(folder, `${safeId(world.id, 'world ID')}.json`);
  try {
    await writeAtomic(path, JSON.stringify(world, null, 2) + '\n', { exclusive: true });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (hashWorld(JSON.parse(await readFile(path, 'utf8'))) !== hashWorld(world)) {
      throw new Error(`Stored world ${world.id} differs from the generated world`);
    }
  }
}

export async function lockLog(path) {
  const lock = `${path}.lock`;
  const token = `${process.pid}\n${randomUUID()}\n`;
  for (;;) {
    try {
      await writeAtomic(lock, token, { exclusive: true });
      return async () => {
        if (await readIfExists(lock) === token) await rm(lock, { force: true });
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = await readIfExists(lock);
      if (owner == null) continue;
      const pid = Number(owner.split('\n', 1)[0]);
      if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error(`Invalid game lock at ${lock}`);
      try {
        process.kill(pid, 0);
        throw new Error(`Game already running in process ${pid}`);
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
      // Let one contender reclaim this particular dead owner's lock.
      const reclaim = `${lock}.${owner.trim().split('\n').at(-1)}.tmp`;
      try {
        await writeFile(reclaim, token, { flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const stamp = await stat(reclaim).catch(() => null);
        if (stamp && Date.now() - stamp.mtimeMs > 30_000) await rm(reclaim, { force: true });
        throw new Error('Another process is recovering this game lock. Retry shortly.');
      }
      try {
        if (await readIfExists(lock) === owner) await rm(lock, { force: true });
        // Claim the game before giving up the reclamation marker.
        await writeAtomic(lock, token, { exclusive: true });
        return async () => {
          if (await readIfExists(lock) === token) await rm(lock, { force: true });
        };
      } finally {
        await rm(reclaim, { force: true });
      }
    }
  }
}
