import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { campaignReport, catalog, webPath } from './catalog.js';
import { encodeLog, loadWorld, readRecords, ROOT, RUN_DIR, safeId, writeAtomic } from './log.js';
import { parseModelSpec, slug } from './providers/index.js';
import { verifyReplay } from './replay.js';

const BODY_LIMIT = 2 * 1024 * 1024;
const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

class HTTPError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function body(req) {
  if (Number(req.headers['content-length']) > BODY_LIMIT) {
    req.resume();
    throw new HTTPError(413, 'Log exceeds the 2 MiB limit');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > BODY_LIMIT) {
      req.resume();
      throw new HTTPError(413, 'Log exceeds the 2 MiB limit');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function saveHuman(req) {
  const text = await body(req);
  let model;
  let world;
  let records;
  try {
    records = readRecords(text);
    const header = records[0];
    if (header?.model?.provider !== 'human' || header.swap || header.startLoop != null) {
      throw new Error('A finished human game is required');
    }
    model = parseModelSpec(header.model.spec);
    if (model.provider !== 'human' || model.model !== header.model.model || model.effort !== (header.model.effort ?? null)) {
      throw new Error('Invalid human model metadata');
    }
    world = await loadWorld(header.worldId);
    verifyReplay(records, world);
  } catch (error) {
    throw new HTTPError(400, error.message);
  }
  const modelDir = safeId(slug(model.spec), 'human player');
  const file = join(RUN_DIR, 'humans', modelDir, `${world.id}-${randomUUID()}.jsonl`);
  await writeAtomic(file, encodeLog(records), { exclusive: true });
  return { path: webPath(file) };
}

async function staticFile(req, res, root, pathname) {
  const [top] = pathname.slice(1).split('/');
  if (!['web', 'src', 'worlds', 'runs'].includes(top)) throw new HTTPError(404, 'File not found');
  if (pathname === '/web') {
    res.writeHead(302, { location: '/web/' }).end();
    return;
  }
  const candidate = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
  const file = await realpath(join(root, candidate.slice(1))).catch((error) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  const local = file == null ? '..' : relative(join(root, top), file);
  if (!local || isAbsolute(local) || local === '..' || local.startsWith(`..${sep}`)) throw new HTTPError(404, 'File not found');
  const info = await stat(file);
  if (!info.isFile()) throw new HTTPError(404, 'File not found');
  const extension = /\.[^.\/]+$/.exec(file)?.[0];
  if (!Object.hasOwn(MIME, extension)) throw new HTTPError(404, 'File not found');
  res.writeHead(200, { 'content-type': MIME[extension], 'content-length': info.size });
  if (req.method === 'HEAD' || !info.size) res.end();
  else await pipeline(createReadStream(file, { end: info.size - 1 }), res);
}

export async function startServer({ port = 4242, signal } = {}) {
  const root = await realpath(ROOT);
  const server = createServer(async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    try {
      const authority = req.headers.host;
      if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(authority ?? '')) throw new HTTPError(403, 'Local requests only');
      const [path, query] = (req.url ?? '/').split(/\?(.*)/s, 2);
      let pathname;
      try { pathname = decodeURIComponent(path); } catch { throw new HTTPError(400, 'Invalid path encoding'); }
      if (!pathname.startsWith('/') || pathname.includes('\\') || /[\x00-\x1f\x7f]/.test(pathname) ||
          pathname.split('/').some((segment) => segment === '..' || segment === '.')) throw new HTTPError(400, 'Invalid path');

      if (req.method === 'POST' && pathname === '/api/human') {
        if (req.headers.origin && req.headers.origin !== `http://${authority}`) throw new HTTPError(403, 'Local requests only');
        const stored = await saveHuman(req);
        return json(res, 201, stored);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HTTPError(405, 'Method not allowed');
      if (pathname === '/') {
        res.writeHead(302, { location: '/web/board.html' }).end();
        return;
      }
      if (pathname === '/api/index') return json(res, 200, await catalog());
      if (pathname === '/api/report') {
        const id = new URLSearchParams(query).get('campaign');
        if (id != null) {
          try { safeId(id, 'campaign'); } catch { throw new HTTPError(400, 'Invalid campaign'); }
        }
        return json(res, 200, (await campaignReport(id)).report);
      }
      await staticFile(req, res, root, pathname);
    } catch (error) {
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      const status = error.status ?? (error.code === 'ENOENT' ? 404 : 500);
      json(res, status, { error: status === 500 ? 'Server could not complete the request' : error.message });
    }
  });
  server.requestTimeout = 30_000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port, host: '127.0.0.1', signal }, () => {
      server.off('error', reject);
      resolve();
    });
    if (signal?.aborted) reject(signal.reason);
  });
  return server;
}
