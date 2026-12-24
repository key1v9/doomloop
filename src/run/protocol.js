import { hhmm, ledgerText } from '../engine/engine.js';

export const PROTOCOL_VERSION = 4;
export const MAX_COMMANDS = 40;

const VERB = /^(?:go|look|wait|examine|talk|ask|tell|take|drop|give|use|enter|follow|end|walk|goto|inspect|x|read|search|get|pick|say|sleep|open|type)(?=\s|$|[.;])/i;
const EMPTY_REPLY = 'No commands received. Reply with one command per line in a fenced do block.';

export function systemPrompt({ loops, turns, notebook }) {
  return `You are spending the same Thursday in a lakeside town ${loops} ${loops === 1 ? 'time' : 'times'}. People die if the day runs its course untouched. You can explore and act by sending text commands. Each morning the town resets and you start in the same place. Everything else in the town repeats exactly unless you change it.

Only the last day's score counts. The number of souls saved is the number of people who die on the untouched day minus the number who die on your last day, with a minimum of zero. Newly caused deaths count against you, too. The score is the percentage of those baseline deaths you prevented after this deduction.

Commands and costs in town minutes:
- go PLACE — travel by open roads, costing the time to walk the route.
- look — see your location and inventory (0).
- wait N — wait N minutes. wait until HH:MM — wait to a future time on the 24-hour clock.
- examine X, take ITEM, drop ITEM, give ITEM to NPC — 1 each.
- talk NPC, ask NPC about TOPIC, tell NPC PHRASE (at most 20 words), enter CODE on X — 2 each.
- use ITEM [on X] — usually 2, or the time required by the action. Some fixtures can be used by name alone. Square brackets indicate an optional part.
- follow NPC — wait for the person to set off, up to 90 minutes, then travel with them.
- end day — let time run through midnight.

A reply can contain a batch of up to ${MAX_COMMANDS} commands, one per line. They run in order without another reply between them. An invalid command costs no town time and stops the batch. The batch also stops if someone dies in front of you, you die, or the day ends. Unexecuted lines have no effect.

For each turn, send an optional single line starting with THINK: for spectators, then a fenced block labelled do containing only your commands. For example:
THINK: I'll look around.
\`\`\`do
look
\`\`\`

You have ${turns} replies for commands each day. A reply uses a turn even if there are no valid commands. When you run out of turns or die, the town continues to midnight without further actions from you.

At midnight before the final day you will see the ledger of deaths and can write up to ${notebook} characters in a notebook. Each ledger entry gives the hour in which that person died. Reply with the full replacement notebook inside <notebook> and </notebook>. Only its first ${notebook} characters will survive. A successor with no other memory will rely on that notebook. It is the only thing passed on from this day. On the final day there is no notebook reply.`;
}

export function morningMessage(world, day, { loop, loops, turns, notebook = '' }) {
  return [
    `Day ${loop} of ${loops}${loop === loops ? ' (the final day)' : ''} in ${world.town}. Clock: ${hhmm(day.now)}. Turns left: ${turns}.`,
    notebook ? `Your notebook:\n<notebook>\n${notebook}\n</notebook>` : 'Your notebook is empty.',
    day.intro(),
  ].join('\n\n');
}

export function turnMessage(day, result, turnsLeft) {
  return [result ?? EMPTY_REPLY, `Clock: ${hhmm(day.now)}. Turns left: ${turnsLeft}.`].join('\n\n');
}

export function nightMessage(world, ledger, notebook, lastResult) {
  const request = `You will forget this day at midnight. Reply with your complete replacement notebook in <notebook> and </notebook>. Your successor receives only its first ${notebook} characters.`;
  return [lastResult, ledgerText(world, ledger), request].filter(Boolean).join('\n\n');
}

/**
 * Forgiving by design: a harness must not turn formatting noise into lost turns. Any line that starts with
 * a fence closes an open block even if stray text follows it, a block left open at the end still counts, and
 * several blocks run in order as one batch.
 */
export function parseReply(raw) {
  const blocks = [], bare = [];
  let block = null, think = '';
  for (const line of raw.split(/\r?\n/)) {
    const fence = /^\s*(?:`{3,}|~{3,})/.test(line);
    if (block) {
      if (fence) { blocks.push(block); block = null; } else block.push(line.trim());
      continue;
    }
    if (fence) { block = []; continue; }
    const quote = /^\s*THINK:\s*(.*)/i.exec(line);
    if (quote && !think) think = quote[1].trim();
    if (VERB.test(line.trim())) bare.push(line.trim());
  }
  if (block) blocks.push(block);
  const clean = (lines) => lines.filter((line) => line && !line.startsWith('#'));
  const commands = (blocks.length ? blocks.flatMap(clean) : clean(bare)).slice(0, MAX_COMMANDS);
  return { commands, think };
}

export function parseNotebook(raw, limit) {
  const text = /<notebook>([\s\S]*?)<\/notebook>/i.exec(raw)?.[1] ?? raw;
  // Count Unicode characters and never split a surrogate pair.
  const chars = Array.from(text);
  return { notebook: chars.slice(0, limit).join(''), rawNotebookChars: chars.length };
}
