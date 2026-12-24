import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

export class ProviderError extends Error {
  constructor(message, { transient = false, resumeAt = null, limited = false, flags = [], usage } = {}) {
    super(message);
    this.transient = transient;
    this.limited = limited;
    this.resumeAt = resumeAt;
    this.flags = flags;
    this.usage = usage;
  }
}

const LIMIT = /rate.?limit|usage.?limit|spend.?limit|budget.?exceeded|hit your limit|quota|too many requests/i;
const TRANSIENT = /overload|timeout|timed out|internal.server|unavailable|connection|try again|stream.disconnect/i;

export function providerError(provider, detail, { status, reset, flags } = {}) {
  if (status === 429 || LIMIT.test(detail)) {
    return new ProviderError(`${provider} usage or rate limit reached`, { limited: true, resumeAt: reset, flags });
  }
  if (status === 408 || status >= 500 || TRANSIENT.test(detail)) {
    return new ProviderError(`${provider} temporarily unavailable`, { transient: true, flags });
  }
  const reason = status ? `HTTP ${status}` :
    /unauthori[sz]ed|authentication|sign in|not logged/i.test(detail) ? 'authentication required' :
    /model.?not.?found|unsupported model|invalid model/i.test(detail) ? 'model unavailable' : 'request rejected';
  return new ProviderError(`${provider}: ${reason}`, { flags });
}

export function resetTime(value, { relative = false } = {}) {
  if (value == null || value === '') return null;
  const number = Number(value);
  const ms = Number.isFinite(number) ?
    relative ? Date.now() + number * 1_000 : number < 1e12 ? number * 1_000 : number : Date.parse(value);
  return Number.isFinite(ms) && ms > 0 && ms < 8.64e15 ? new Date(ms).toISOString() : null;
}

export function normalizeUsage(usage = {}) {
  return Object.fromEntries(['in', 'cached', 'out', 'reasoning', 'usd'].map((key) => {
    const value = usage[key];
    return [key, Number.isFinite(value) && value >= 0 ? value : null]; // null = not reported
  }));
}

export function addUsage(total, usage) {
  for (const [key, value] of Object.entries(normalizeUsage(usage))) if (value != null) total[key] = (total[key] ?? 0) + value;
  return total;
}

export function requireDeliveredText(provider, text, usage) {
  if (!text.trim() && usage.out > (usage.reasoning ?? 0)) {
    throw new ProviderError(`${provider} reported output tokens without delivering reply text`, { transient: true, usage });
  }
}

export function flagTool(name) {
  return `tool:${String(name ?? 'unknown').replace(/[^a-zA-Z0-9_:/.-]/g, '_').slice(0, 120)}`;
}

// Keep credentials in the process environment or their existing auth store.
// Drop parent-agent routing markers so the invocation is its own session.
export function cliEnv(overrides = {}) {
  const env = { ...process.env, ...overrides };
  for (const key of ['CLAUDECODE', 'CLAUDE_AGENT_SDK_VERSION', 'CLAUDE_CODE_ENTRYPOINT',
    'CODEX_INTERNAL_ORIGINATOR_OVERRIDE', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'CODEX_TOOL_CALL_ID']) delete env[key];
  return env;
}

export function jsonProcess(command, args, { cwd, env, onEvent, onFailure }) {
  const detached = process.platform !== 'win32';
  const child = spawn(command, args, { cwd, env, detached, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let stderr = '';
  let exited = false;
  let closing = false;
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-8_192); });
  let resolveExit;
  const exit = new Promise((resolve) => { resolveExit = resolve; });

  const failure = (error) => { if (!closing) onFailure(error); };
  child.on('error', (error) => failure(new ProviderError(
    error.code === 'ENOENT' ? `${command} is not installed` : `Could not launch ${command}`,
  )));
  child.stdin.on('error', () => failure(new ProviderError(`${command} closed its input`, { transient: true })));
  child.on('close', () => {
    exited = true;
    resolveExit();
    failure(stderr ? providerError(command, stderr) :
      new ProviderError(`${command} exited before replying`, { transient: true }));
  });
  lines.on('line', (line) => {
    if (closing || !line.trim()) return;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      failure(new ProviderError(`${command} returned malformed stream data`));
      return;
    }
    try {
      onEvent(event);
    } catch (error) {
      failure(error);
    }
  });

  function kill(signal) {
    if (!child.pid) return;
    try {
      if (detached) process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }

  let shutdown;
  return {
    write(value) {
      if (closing || exited) throw new ProviderError(`${command} session is closed`, { transient: true });
      child.stdin.write(`${JSON.stringify(value)}\n`);
    },
    close() {
      shutdown ??= (async () => {
        closing = true;
        lines.close();
        child.stdin.end();
        // Also stop descendants if the process exited while they still hold resources.
        kill('SIGTERM');
        await Promise.race([exit, delay(750, undefined, { ref: false })]);
        if (!exited) {
          kill('SIGKILL');
          await exit;
        }
      })();
      return shutdown;
    },
  };
}
