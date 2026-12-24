// Reads the same plain text a model gets. No access to the world object.

const HEADER = /^\[(\d\d):(\d\d)\] ([^a-z]+)\. /;
const split = (s) => s.split('; ').map((x) => x.trim()).filter(Boolean);

/**
 * A message as an ordered list of events, plus the things that are true of the whole message.
 * Events: {type:'cmd'|'scene'|'arrive'|'leave'|'hints'|'inside'|'clock'|'text', ...}
 */
export function parseMessage(message) {
  const night = /MIDNIGHT LEDGER/.test(message);
  const notebook = night ? '' : /<notebook>\n?([\s\S]*?)\n?<\/notebook>/.exec(message)?.[1] ?? '';
  const body = night ? message : message.replace(/<notebook>[\s\S]*?<\/notebook>/g, '');
  const events = [], out = {
    night, notebook, events,
    loop: Number(/^Day (\d+) of \d+/.exec(message)?.[1] ?? 0),
    final: /^Day \d+ of \d+ \(the final day\)/.test(message),
    limit: Number(/first (\d+) characters/.exec(message)?.[1] ?? 0),
    clock: null, turnsLeft: 0,
  };
  const footer = /Clock: (\d\d):(\d\d)\. Turns left: (\d+)\./.exec(body);
  if (footer) { out.clock = 60 * footer[1] + Number(footer[2]); out.turnsLeft = Number(footer[3]); }
  let scene = null;
  for (const line of body.split('\n')) {
    let m;
    if ((m = /^> (.*)$/.exec(line))) events.push({ type: 'cmd', cmd: m[1] });
    else if ((m = HEADER.exec(line))) {
      scene = { type: 'scene', place: m[3].toLowerCase(), people: [], fixtures: [], items: [], roads: [], desc: line.slice(m[0].length) };
      events.push(scene);
    } else if (scene && line.startsWith('People: ')) {
      for (const p of split(line.slice(8))) {
        const who = /^(the body of )?([A-Z][^,;()]*), /.exec(p);
        if (who) scene.people.push({ name: who[2], dead: !!who[1] });
      }
    } else if (scene && line.startsWith('You notice: ')) scene.fixtures = split(line.slice(12));
    else if (scene && line.startsWith('Items: ')) scene.items = split(line.slice(7));
    else if (scene && line.startsWith('Roads: ')) {
      for (const r of line.slice(7).matchAll(/(?:^|, )(.+?) \((\d+) min\)/g)) scene.roads.push({ name: r[1], min: Number(r[2]) });
      scene = null;
    } else if ((m = /^\d\d:\d\d (.+?) arrives \(/.exec(line))) events.push({ type: 'arrive', name: m[1], text: line });
    else if ((m = /^\d\d:\d\d (.+?) leaves toward /.exec(line))) events.push({ type: 'leave', name: m[1], text: line });
    else if ((m = /^\(\S+ could say more about: (.*)\)$/.exec(line))) events.push({ type: 'hints', topics: split(m[1]) });
    else if ((m = /^Inside or on it: (.*)$/.exec(line))) events.push({ type: 'inside', items: split(m[1]) });
    else if ((m = /^\[It is now (\d\d:\d\d)\. You carry: (.*)\.\]$/.exec(line))) events.push({ type: 'clock', pack: m[2] === 'nothing' ? [] : split(m[2]) });
    else if (line) events.push({ type: 'text', text: line });
  }
  return out;
}
