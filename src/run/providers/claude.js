import { cliEnv, flagTool, jsonProcess, normalizeUsage, providerError, ProviderError, requireDeliveredText, resetTime } from './common.js';

export function claudeProvider({ model, effort }) {
  return {
    async start({ system, cwd }) {
      let pending;
      let failure;
      let previousCost = 0;
      let limit;

      function reject(error) {
        failure = error;
        if (pending) {
          error.flags = [...new Set([...(error.flags ?? []), ...pending.flags])];
          pending.reject(error);
          pending = null;
        }
      }

      const process = jsonProcess('claude', ['-p', '--model', model, ...(effort ? ['--effort', effort] : []),
        '--tools', '', '--safe-mode', '--no-chrome', '--disable-slash-commands', '--strict-mcp-config',
        '--no-session-persistence', '--system-prompt', system, '--input-format', 'stream-json',
        '--output-format', 'stream-json', '--verbose'], {
        cwd, env: cliEnv(), onFailure: reject,
        onEvent(event) {
          if (event.type === 'system' && event.subtype === 'init') {
            const tools = event.tools ?? [];
            const mcp = event.mcp_servers ?? [];
            if (tools.length || mcp.length) {
              reject(new ProviderError('Claude initialized with tools or MCP servers enabled', {
                flags: [...tools.map(flagTool), ...mcp.map((server) => flagTool(server.name))],
              }));
              void process.close();
            } else if (event.model && !event.model.startsWith(model)) {
              reject(new ProviderError(`Claude started ${event.model} instead of ${model}`, { flags: ['model:rerouted'] }));
              void process.close();
            }
            return;
          }
          if (event.type === 'rate_limit_event') {
            const info = event.rate_limit_info ?? event.rateLimitInfo ?? {};
            if (info.status === 'rejected' || info.status === 'blocked') {
              limit = providerError('Claude', 'usage limit', { reset: resetTime(info.resetsAt ?? info.resets_at) });
            }
            return;
          }
          if (!pending) return;
          if (event.type === 'assistant') {
            for (const block of event.message?.content ?? []) {
              if (block.type.endsWith('tool_use')) pending.flags.add(flagTool(block.name));
              if (block.type === 'text') pending.text.push(block.text);
            }
            return;
          }
          if (event.type !== 'result') return;
          if (limit || event.is_error || event.subtype !== 'success') {
            reject(limit ?? providerError('Claude', [event.result, ...(event.errors ?? [])].join(' ')));
            return;
          }
          const request = pending;
          const counts = event.usage ?? {};
          const cost = event.total_cost_usd ?? previousCost;
          const text = event.result?.trim() ? event.result : request.text.join('\n');
          const usage = normalizeUsage({
            in: (counts.input_tokens ?? 0) + (counts.cache_creation_input_tokens ?? 0) + (counts.cache_read_input_tokens ?? 0),
            cached: counts.cache_read_input_tokens, out: counts.output_tokens,
            reasoning: counts.reasoning_output_tokens ?? counts.output_tokens_details?.thinking_tokens,
            usd: cost - previousCost,
          });
          requireDeliveredText('Claude', text, usage);
          pending = null;
          request.resolve({
            text, usage,
            ms: Date.now() - request.started,
            flags: [...request.flags],
          });
          previousCost = cost;
        },
      });

      return {
        get flags() { return [...(pending?.flags ?? failure?.flags ?? [])]; },
        async send(text) {
          if (failure || limit) throw failure ?? limit;
          return new Promise((resolve, rejectSend) => {
            pending = { resolve, reject: rejectSend, started: Date.now(), flags: new Set(), text: [] };
            try {
              process.write({ type: 'user', message: { role: 'user', content: text } });
            } catch (error) {
              reject(error);
            }
          });
        },
        async close() {
          if (pending) reject(new ProviderError('Claude session closed', { transient: true }));
          await process.close();
        },
      };
    },
  };
}
