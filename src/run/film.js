// Film a finished game: drive the viewer's deterministic capture mode over the DevTools protocol, pipe frames to ffmpeg.
// Needs Node 22+ (built-in WebSocket), ffmpeg, and any Chromium browser. Nothing is installed.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ROOT } from './log.js';
import { startServer } from './server.js';

const FPS = 24;
// Seconds per part. Early days are a montage; the last day gets room to breathe.
const PACE = { day: 4, night: 2.6, lastDay: 15, lastNight: 3.5 };

async function findBrowser() {
  const caches = [
    [join(homedir(), 'Library/Caches/ms-playwright'), ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell']],
    [join(homedir(), '.cache/ms-playwright'), ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']],
  ];
  const shells = (await Promise.all(caches.map(async ([dir, rels]) =>
    (await readdir(dir).catch(() => [])).filter((name) => name.startsWith('chromium_headless_shell')).sort().reverse()
      .flatMap((name) => rels.map((rel) => join(dir, name, rel)))))).flat();
  const apps = ['Google Chrome', 'Chromium', 'Brave Browser', 'Microsoft Edge'].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);
  const linux = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const win = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((base) => [
    join(base, 'Google/Chrome/Application/chrome.exe'),
    join(base, 'Microsoft/Edge/Application/msedge.exe'),
  ]);
  const found = [process.env.CHROME_PATH, ...shells, ...apps, ...linux, ...win].find((path) => path && existsSync(path));
  if (!found) throw new Error('No Chromium browser found. Set CHROME_PATH.');
  return found;
}

function shotList(loops, [dawn, midnight], [, over]) {
  const shots = [];
  const span = (loop, from, to, seconds) => {
    const n = Math.round(seconds * FPS);
    for (let i = 0; i < n; i++) shots.push([loop, from + ((to - from) * i) / (n - 1)]);
  };
  for (let loop = 1; loop <= loops; loop++) {
    const last = loop === loops;
    span(loop, dawn, midnight, last ? PACE.lastDay : PACE.day);
    span(loop, midnight, over - 1, last ? PACE.lastNight : PACE.night);
  }
  return shots;
}

export async function film({ runs, out, size = '1080x1080', signal, onProgress = () => {} }) {
  if (typeof WebSocket === 'undefined') throw new Error('Filming needs Node 22 or later');
  const [width, height] = size.split('x').map(Number);
  if (!(width >= 320 && height >= 320 && width <= 3840 && height <= 3840)) throw new Error('--size must look like 1080x1080');
  const paths = runs.map((run) => relative(ROOT, resolve(run)).split(sep).join('/'));
  if (paths.some((path) => !path.startsWith('runs/'))) throw new Error('Runs must be logs under runs/');
  const query = paths.length === 2 ? `a=${encodeURIComponent(paths[0])}&b=${encodeURIComponent(paths[1])}` : `run=${encodeURIComponent(paths[0])}`;
  const browserPath = await findBrowser();
  const profile = await mkdtemp(join(tmpdir(), 'doomloop-film-'));
  const server = await startServer({ port: 0, signal });
  let browser, socket, encoder;
  try {
    browser = spawn(browserPath, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run',
      '--force-device-scale-factor=1', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0];
      if (!port) await delay(100);
    }
    if (!port) throw new Error('The browser did not start');
    const [page] = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((target) => target.type === 'page');
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await once(socket, 'open');
    let id = 0;
    const waiting = new Map();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (!waiting.has(message.id)) return;
      const { done, fail } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) fail(new Error(message.error.message)); else done(message.result);
    };
    const send = (method, params = {}) => new Promise((done, fail) => { waiting.set(++id, { done, fail }); socket.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/web/?${query}&capture=1` });
    for (let i = 0; !(await evaluate('!!window.doomloop?.ready').catch(() => false)); i++) {
      if (i > 150) throw new Error('The viewer did not load this run');
      await delay(100);
    }
    const { loops, day, night } = await evaluate('({ loops: doomloop.loops, day: doomloop.day, night: doomloop.night })');
    const shots = shotList(loops, day, night);
    await mkdir(dirname(resolve(out)), { recursive: true });
    encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', resolve(out)], { stdio: ['pipe', 'ignore', 'inherit'] });
    const encoded = once(encoder, 'close');
    for (const [index, [loop, minute]] of shots.entries()) {
      signal?.throwIfAborted();
      await evaluate(`doomloop.seek(${loop}, ${minute}); new Promise((r) => requestAnimationFrame(() => r(1)))`);
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 93 });
      if (!encoder.stdin.write(Buffer.from(data, 'base64'))) await once(encoder.stdin, 'drain');
      if (index % FPS === 0) onProgress(index, shots.length);
    }
    encoder.stdin.end();
    const [code] = await encoded;
    if (code !== 0) throw new Error(`ffmpeg failed with code ${code}`);
    return { out: resolve(out), seconds: shots.length / FPS };
  } finally {
    socket?.close();
    if (browser && browser.exitCode === null) { browser.kill(); await once(browser, 'exit'); }
    encoder?.kill();
    server.close();
    server.closeAllConnections?.();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
