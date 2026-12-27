import { lstat, mkdir, rm, symlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { cliEnv, flagTool, jsonProcess, normalizeUsage, providerError, ProviderError, requireDeliveredText, resetTime } from './common.js';

const DISABLED_FEATURES = [
  'apply_patch_streaming_events', 'apps', 'browser_use', 'browser_use_external',
  'computer_use', 'code_mode', 'goals', 'hooks', 'image_generation', 'in_app_browser', 'js_repl',
  'memories', 'multi_agent', 'multi_agent_v2', 'plugins', 'shell_snapshot', 'shell_tool',
  'standalone_web_search', 'tool_search', 'unified_exec',
];

// Same service and sign-in, but a connection that goes silent is retried after 90 seconds instead of 5 minutes.
const TRANSPORT = 'model_providers.doomloop={name="OpenAI",requires_openai_auth=true,wire_api="responses",' +
  'stream_idle_timeout_ms=90000,stream_max_retries=6}';

const ITEM_TOOLS = {
  collabAgentToolCall: (item) => item.tool,
  commandExecution: () => 'shell',
  dynamicToolCall: (item) => item.tool,
  fileChange: () => 'apply_patch',
  functionCallOutput: (item) => item.name,
  imageGeneration: () => 'image_generation',
  imageView: () => 'view_image',
  mcpToolCall: (item) => `mcp:${item.server}/${item.tool}`,
  sleep: () => 'sleep',
  webSearch: () => 'web_search',
};

async function isolatedHome(cwd) {
  const home = join(cwd, '..', 'codex-home');
  await mkdir(home, { mode: 0o700 });
  // This borrows the existing auth file by reference. User config, rules, and
  // other files in that directory are never installed into the isolated home.
  const authFile = resolve(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'auth.json');
  const auth = await lstat(authFile).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (auth) await symlink(authFile, join(home, 'auth.json'));
  return home;
}

const RUNAWAY = 1_000; // in 5,310 recorded replies, real answers never paused between blocks for more than 398

const STARTED = /^[ \t]*(?:`{3,}|~{3,})|<notebook>/m;

/** Where the last finished part of a reply (closed commands or notebook) ends, or -1. */
function finishedAt(text) {
  const block = [...text.matchAll(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*/gm)].at(-1);
  const book = text.lastIndexOf('</notebook>');
  return Math.max(block ? block.index + block[0].length : -1, book);
}

/** True once a finished reply is trailed by far more text than any real answer has. */
export function runsOn(text, end = finishedAt(text)) {
  return end >= 0 && text.length - end > RUNAWAY;
}

/**
 * `patience`: how long a finished reply may trail on, in ms. The filler can be too slow to ever reach RUNAWAY.
 * `quiet`: how long a reply may send nothing at all before the same question is asked again. The service holds some replies
 * back until they end, so one that runs on is only silence here, for many minutes. Real ones took at most 67 s at medium effort.
 */
export function codexProvider({ model, effort, patience = 30_000, quiet = /high|max/.test(effort) ? 300_000 : 90_000 }) {
  return {
    async start({ system, cwd }) {
      const home = await isolatedHome(cwd);
      let failure;
      let pending;
      let id = 0;
      let threadId;
      let priorUsage = normalizeUsage();
      let reset = null;
      let history = []; // the conversation as the model sees it, without the instructions
      const calls = new Map();

      function reject(error) {
        failure = error;
        if (pending) {
          clearInterval(pending.timer);
          clearTimeout(pending.silence);
          error.flags = [...new Set([...(error.flags ?? []), ...pending.flags])];
          pending.reject(error);
          pending = null;
        }
        for (const call of calls.values()) call.reject(error);
        calls.clear();
      }

      function cut(turnId) {
        if (pending.cut) return;
        clearInterval(pending.timer);
        clearTimeout(pending.silence);
        pending.cut = true;
        pending.flags.add('reply:cut');
        void rpc('turn/interrupt', { threadId, turnId }).catch(() => {}); // it may have just ended by itself
      }

      function listen() {
        clearTimeout(pending.silence);
        if (!pending.cut) pending.silence = setTimeout(() => { askAgain().catch(reject); }, quiet);
      }

      /** Drop a silent turn and put the same question to a new thread that holds the same conversation. */
      async function askAgain() {
        const request = pending;
        clearInterval(request.timer);
        void rpc('turn/interrupt', { threadId, turnId: request.turnId }).catch(() => {});
        request.flags.add('reply:asked-again');
        request.messages.clear();
        request.total = null;
        threadId = undefined;
        history = history.slice(0, request.from);
        await openThread();
        if (history.length) await rpc('thread/inject_items', { threadId, items: history });
        priorUsage = normalizeUsage();
        if (pending === request) await ask(request);
      }

      async function ask(request) {
        request.from = history.length;
        request.turnId = null; // a reloaded thread repeats its old items as events, some of them late: wait for the new turn
        const started = rpc('turn/start', {
          threadId, input: [{ type: 'text', text: request.text, text_elements: [] }], environments: [],
          ...(effort ? { effort } : {}),
        });
        listen();
        await started;
      }

      function message(id) {
        if (!pending.messages.has(id)) pending.messages.set(id, { delta: '' });
        return pending.messages.get(id);
      }

      function itemEvent(item, complete) {
        const name = ITEM_TOOLS[item.type]?.(item);
        if (name) pending.flags.add(flagTool(name));
        if (item.type === 'agentMessage') {
          const visible = message(item.id);
          if (complete && item.text?.trim()) visible.text = item.text;
        }
      }

      const process = jsonProcess('codex', ['app-server', '--listen', 'stdio://',
        '--log-dir', join(home, 'logs'), '-c', 'web_search="disabled"', '-c', 'mcp_servers={}',
        '-c', TRANSPORT, '-c', 'model_provider="doomloop"',
        ...DISABLED_FEATURES.flatMap((feature) => ['--disable', feature])], {
        cwd, env: cliEnv({ CODEX_HOME: home }), onFailure: reject,
        onEvent(event) {
          if ('id' in event && !event.method) {
            const call = calls.get(event.id);
            if (!call) return;
            calls.delete(event.id);
            if (event.error) {
              const error = providerError('Codex', JSON.stringify(event.error), { reset });
              if (call.method === 'thread/start' && !error.limited && !error.transient) {
                error.message = 'Codex could not create an isolated thread. A CLI supporting isolatedDynamicTools is required.';
              }
              call.reject(error);
            } else call.resolve(event.result);
            return;
          }
          const params = event.params ?? {};
          if ('id' in event) {
            pending?.flags.add(flagTool(event.method));
            process.write({ jsonrpc: '2.0', id: event.id, error: { code: -32601, message: 'Disabled for text-only play' } });
            return;
          }
          if (event.method === 'account/rateLimits/updated') {
            const limits = params.rateLimits ?? {};
            const resets = [limits.primary, limits.secondary]
              .filter((window) => window?.usedPercent >= 100 && window.resetsAt > Date.now() / 1_000)
              .map((window) => window.resetsAt);
            if (resets.length) reset = resetTime(Math.max(...resets));
            return;
          }
          if (!pending || params.threadId !== threadId) return;
          if (event.method === 'turn/started') pending.turnId = params.turn.id;
          if (!pending.turnId || (params.turnId ?? params.turn?.id ?? pending.turnId) !== pending.turnId) return;
          if (/^(item|rawResponseItem|error)/.test(event.method) && params.item?.type !== 'userMessage') listen();
          if (event.method === 'item/started' || event.method === 'item/completed') {
            itemEvent(params.item, event.method === 'item/completed');
          } else if (event.method === 'item/agentMessage/delta') {
            const item = message(params.itemId);
            item.delta += params.delta;
            // Some models miss their stop signal and trail filler for minutes after a complete answer.
            if (pending.cut) return;
            item.end ??= -1;
            const end = /[`~>]/.test(params.delta) || item.delta.length < 200 ? finishedAt(item.delta) : item.end;
            if (end > item.end) {
              item.end = end;
              clearInterval(pending.timer);
              pending.timer = setInterval(() => {
                if (!STARTED.test(item.delta.slice(item.end))) cut(params.turnId); // else a further part is on its way
              }, patience);
            }
            if (runsOn(item.delta, item.end)) cut(params.turnId);
          } else if (event.method === 'rawResponseItem/completed') {
            const item = params.item;
            if (item.role !== 'developer') history.push(item);
            if (/(?:_call|_tool_call)$/.test(item.type)) pending.flags.add(flagTool(item.name ?? item.type));
            if (item.type === 'message' && item.role === 'assistant') {
              const text = item.content.filter((block) => block.type === 'output_text').map((block) => block.text).join('\n');
              if (text.trim()) message(item.id).raw = text;
            }
          } else if (event.method === 'error' && params.willRetry && !pending.cut) {
            clearInterval(pending.timer);
            pending.messages.clear(); // the dropped attempt's half-written text is not part of the reply
          } else if (event.method === 'model/rerouted') {
            reject(new ProviderError('Codex rerouted the requested model', { flags: ['model:rerouted'] }));
          } else if (event.method === 'thread/tokenUsage/updated') {
            const usage = params.tokenUsage.total;
            pending.total = normalizeUsage({
              in: usage.inputTokens, cached: usage.cachedInputTokens,
              out: usage.outputTokens, reasoning: usage.reasoningOutputTokens,
            });
          } else if (event.method === 'turn/completed') {
            const { turn } = params;
            for (const item of turn.items ?? []) itemEvent(item, true);
            if (turn.status !== 'completed' && !pending.cut) { // a cut reply was already complete, however its stream ended
              reject(providerError('Codex', JSON.stringify(turn.error ?? turn.status), { reset }));
              return;
            }
            const request = pending;
            clearInterval(request.timer);
            clearTimeout(request.silence);
            const total = request.total ?? priorUsage;
            const usage = request.cut && !request.total ? normalizeUsage() : normalizeUsage(Object.fromEntries(Object.entries(total).map(([key, value]) => [key, value == null ? null : value - (priorUsage[key] ?? 0)])));
            // Luna can put its whole reply in commentary and finish with an empty final item.
            const text = [...request.messages.values()].map((item) => item.text ?? item.raw ?? item.delta)
              .filter((part) => part.trim()).join('\n');
            requireDeliveredText('Codex', text, usage);
            if (!history.slice(request.from).some((item) => item.role === 'assistant')) { // a cut turn may not report its own text
              history.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
            }
            pending = null;
            priorUsage = total;
            request.resolve({
              text, usage,
              ms: Date.now() - request.started,
              flags: [...request.flags],
            });
          }
        },
      });

      async function rpc(method, params) {
        if (failure) throw failure;
        const requestId = ++id;
        return new Promise((resolve, rejectCall) => {
          calls.set(requestId, { method, resolve, reject: rejectCall });
          try {
            process.write({ jsonrpc: '2.0', id: requestId, method, params });
          } catch (error) {
            reject(error);
          }
        });
      }

      async function initialize() {
        await rpc('initialize', {
          clientInfo: { name: 'doomloop', title: 'DOOMLOOP', version: '1.0.0' },
          capabilities: { experimentalApi: true, requestAttestation: false },
        });
        process.write({ jsonrpc: '2.0', method: 'initialized' });
        await openThread();
      }

      async function openThread() {
        const start = await rpc('thread/start', {
          cwd, model, allowProviderModelFallback: false, sandbox: 'read-only', approvalPolicy: 'never',
          baseInstructions: system, developerInstructions: '', ephemeral: true,
          isolatedDynamicTools: true, dynamicTools: [], environments: [], experimentalRawEvents: true,
        });
        if (!start.isolatedDynamicTools || start.instructionSources?.length) {
          throw new ProviderError('Codex did not confirm a tool-free thread without inherited instruction files');
        }
        if (start.model !== model) throw new ProviderError('Codex changed the requested model', { flags: ['model:rerouted'] });
        threadId = start.thread.id;
      }

      return {
        get flags() { return [...(pending?.flags ?? failure?.flags ?? [])]; },
        async send(text) {
          if (!threadId) await initialize();
          if (failure) throw failure;
          const result = new Promise((resolve, rejectTurn) => {
            pending = { text, resolve, reject: rejectTurn, started: Date.now(), flags: new Set(), messages: new Map() };
          });
          ask(pending).catch(reject);
          return result;
        },
        async close() {
          reject(new ProviderError('Codex session closed', { transient: true }));
          try {
            await process.close();
          } finally {
            await rm(home, { recursive: true, force: true });
          }
        },
      };
    },
  };
}
