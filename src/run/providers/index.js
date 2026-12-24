import { claudeProvider } from './claude.js';
import { codexProvider } from './codex.js';
import { httpProvider } from './http.js';

export const slug = (spec) => spec.replace(/[^a-zA-Z0-9._-]/g, '_');

export function parseModelSpec(spec) {
  const match = /^(claude|codex|openai|anthropic|bot|human):([^\s,@]+)(?:@([a-z0-9_-]+))?$/i.exec(spec);
  if (!match) throw new Error(`Invalid model specification "${spec}". Use provider:model[@effort].`);
  const [, rawProvider, model, effort = null] = match;
  const provider = rawProvider.toLowerCase();
  return { spec, provider, model, effort, label: effort ? `${model}@${effort}` : model };
}

export async function makeProvider(model, world) {
  switch (model.provider) {
    case 'claude': return claudeProvider(model);
    case 'codex': return codexProvider(model);
    case 'openai':
    case 'anthropic': return httpProvider(model);
    case 'bot': {
      const { makeBot } = await import('../../bots/index.js');
      return makeBot(model.model, world);
    }
    default: throw new Error(`Use doomloop play for ${model.provider} players`);
  }
}
