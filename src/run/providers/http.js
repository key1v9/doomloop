import { flagTool, normalizeUsage, providerError, ProviderError, resetTime } from './common.js';

function openAI(model, effort, system) {
  const base = (process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
  return {
    url: base.endsWith('/chat/completions') ? base : `${base}/chat/completions`,
    key: process.env.OPENAI_API_KEY,
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    body: (messages) => ({
      model, messages: [{ role: 'system', content: system }, ...messages],
      ...(effort ? { reasoning_effort: effort } : {}),
    }),
    result(data) {
      const message = data.choices?.[0]?.message;
      if (!message) throw new ProviderError('OpenAI-compatible endpoint returned no message');
      const usage = data.usage ?? {};
      return {
        text: typeof message.content === 'string' ? message.content : (message.content ?? [])
          .filter((block) => block.type === 'text').map((block) => block.text).join('\n'),
        usage: normalizeUsage({
          in: usage.prompt_tokens, cached: usage.prompt_tokens_details?.cached_tokens, out: usage.completion_tokens,
          reasoning: usage.completion_tokens_details?.reasoning_tokens,
        }),
        flags: [...(message.tool_calls ?? []).map((call) => flagTool(call.function?.name ?? call.type)),
          ...(message.function_call ? [flagTool(message.function_call.name)] : [])],
      };
    },
  };
}

function anthropic(model, effort, system) {
  const base = (process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com').replace(/\/+$/, '');
  const url = base.endsWith('/messages') ? base : base.endsWith('/v1') ? `${base}/messages` : `${base}/v1/messages`;
  const cache = { type: 'ephemeral' };
  return {
    url,
    key: process.env.ANTHROPIC_API_KEY,
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
    body: (messages) => ({
      model, max_tokens: 8_192,
      system: [{ type: 'text', text: system, cache_control: cache }],
      messages: messages.map((message, i) => i === messages.length - 1 ?
        { ...message, content: [{ type: 'text', text: message.content, cache_control: cache }] } : message),
      ...(effort ? { thinking: { type: 'adaptive' }, output_config: { effort } } : {}),
    }),
    result(data) {
      if (!Array.isArray(data.content)) throw new ProviderError('Anthropic returned no message');
      const usage = data.usage ?? {};
      return {
        text: data.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n'),
        usage: normalizeUsage({
          in: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
          cached: usage.cache_read_input_tokens, out: usage.output_tokens,
        }),
        flags: data.content.filter((block) => block.type.endsWith('tool_use')).map((block) => flagTool(block.name)),
      };
    },
  };
}

export function httpProvider({ provider, model, effort }) {
  return {
    async start({ system }) {
      const adapter = (provider === 'openai' ? openAI : anthropic)(model, effort, system);
      if (!adapter.key) throw new ProviderError(`Set ${provider.toUpperCase()}_API_KEY for ${provider}`);
      const history = [];
      const lifetime = new AbortController();
      return {
        async send(text, { signal } = {}) {
          const started = Date.now();
          const abort = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
          const messages = [...history, { role: 'user', content: text }];
          let response;
          let data;
          try {
            response = await fetch(adapter.url, {
              method: 'POST', headers: { 'content-type': 'application/json', ...adapter.headers(adapter.key) },
              body: JSON.stringify(adapter.body(messages)), signal: abort, redirect: 'error',
            });
            data = await response.json().catch(() => null);
          } catch {
            abort.throwIfAborted();
            throw new ProviderError(`${provider} endpoint could not be reached`, { transient: true });
          }
          abort.throwIfAborted();
          if (!response.ok || data?.error) {
            const retry = response.headers.get('retry-after');
            const reset = resetTime(retry, { relative: true }) ??
              resetTime(response.headers.get('anthropic-ratelimit-requests-reset')) ??
              resetTime(response.headers.get('anthropic-ratelimit-tokens-reset'));
            throw providerError(provider, JSON.stringify(data?.error ?? ''), { status: response.ok ? undefined : response.status, reset });
          }
          if (!data) throw new ProviderError(`${provider} returned malformed JSON`, { transient: true });
          const result = adapter.result(data);
          history.push(...messages.slice(-1), { role: 'assistant', content: result.text });
          return { ...result, ms: Date.now() - started };
        },
        async close() { lifetime.abort(); },
      };
    },
  };
}
