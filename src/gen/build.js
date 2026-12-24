import { mark, topics } from './conversation.js';
export const flag = (id) => ['flag', id];
export const set = (id) => ['set', id];
export const not = (cond) => ['not', cond];
export const all = (...conds) => ['all', ...conds];
export const windowOf = (from, by) => (from ? all(['after', from], ['before', by]) : ['before', by]);
export const first = (n) => n.name.split(' ')[0];
export const gone = (id) => ['move', id, 'gone'];

export function build(w, r) {
  const jobs = [];
  const v = (...choices) => r.pick(choices);
  const trace = (n, topic, place) => {
    const landmark = mark(place);
    const line = v(
      'Last I saw it, it was ' + landmark + '.',
      'The porter left it ' + landmark + '. Said he’d be right back.',
      'It turned up ' + landmark + '. Everything does, eventually.',
    );
    ask(n, topic, '“' + line + '”');
  };
  function signal(id, place, from, say, condition) {
    w.events.push({ id, place, from, say, ...(condition ? { if: condition } : {}) });
  }
  const placeName = (p) => w.places.find((x) => x.id === p).name;
  const site = (...except) => {
    const weight = (id) =>
      w.fixtures.filter((f) => f.place === id).length + w.items.filter((i) => i.at === 'place:' + id).length;
    const options = r.shuffle(w.places.map((p) => p.id).filter((p) => !except.includes(p)));
    return options.sort((a, b) => weight(a) - weight(b))[0];
  };
  function fixture(place, id, name, text, solved, after) {
    const desc = [{ text }];
    if (solved) desc.unshift({ if: solved, text: after });
    const f = { place, id, name, desc };
    w.fixtures.push(f);
    return f;
  }
  function item(place, id, name, desc) {
    w.items.push({ id, name, desc, at: 'place:' + place });
    return place;
  }
  function rule(verb, on, text, extra = {}) {
    const entry = { id: verb + '_' + on + '_' + w.rules.length, verb, on, text, ...extra };
    w.rules.push(entry);
    return entry;
  }
  function ask(n, hint, text, extra = {}) {
    const plain = hint.replace(/^(the|a|an) /i, '');
    const topic = [...new Set([plain, ...(extra.topic ?? [])])];
    return rule('ask', n.id, text, { hint, ...extra, topic });
  }
  function op(id, place, by, mins, commands, extra = {}) {
    return { id, place, by, mins, commands, needs: [], ...extra };
  }
  function person(n, role, place, doing, line, from = 0) {
    n.role = role;
    if (from)
      n.itin.push({
        t: w.start,
        place: site(place),
        doing: r.pick(['packing lunch', 'reading the paper', 'having a smoke', 'checking a watch']),
      });
    n.itin.push({ t: from || w.start, place, doing });
    n.lines.push({ text: '“' + line + '”' });
  }
  function incident(tpl, victims, place, at, title, cause, blurb, secondOrder = false) {
    const t = {
      id: tpl,
      tpl,
      title,
      victims: victims.map((n) => n.id),
      place,
      at,
      cause,
      blurb,
      secrets: [],
      solved: flag(tpl),
      ...(secondOrder ? { secondOrder } : {}),
    };
    w.tragedies.push(t);
    return t;
  }
  function hazard(t, say, when, heard) {
    const test = not(flag(t.id));
    w.events.push({
      id: 'death_' + t.id,
      from: t.at,
      place: t.place,
      if: when ? all(test, when) : test,
      say,
      ...(heard ? { heard } : {}),
      then: t.victims.map((id) => ['kill', id, t.cause]),
    });
    if (when) t.solved = ['any', flag(t.id), not(when)];
  }
  function local(t, n, role, doing, tip, thanks, start) {
    person(n, role, t.place, doing, tip, start);
    n.lines.unshift({ if: flag(t.id), text: '“' + thanks + '”' });
    const [topic, ...replies] = topics[t.tpl];
    ask(n, topic, '“' + r.pick(replies) + '”', { if: not(flag(t.id)) });
    if (['bridge', 'lift', 'bakery', 'ferry', 'gas', 'mill', 'dive'].includes(t.tpl)) {
      trace(n, 'the council spanner', w.items.find((i) => i.id === 'spanner').at.slice(6));
    }
  }
  function use(t, on, name, mins, text, extra = {}) {
    const { from, by = t.at, tool, consume, effects = [], check, deny, needs = [], id = t.id, place = t.place } = extra;
    const cond = windowOf(from, by);
    // Separate failures at the two ends of a shift. The interpreter otherwise
    // returns the same deny line for an early visit and a missed deadline.
    if (from && extra.early) {
      rule('use', on, extra.early, { if: ['before', from], ...(tool ? { with: tool } : {}), mins: 1 });
    }

    rule('use', on, text, {
      mins,
      if: check ? all(cond, check) : cond,
      once: true,
      ...(tool ? { with: tool } : {}),
      deny: deny || 'The work is still unfinished when the chance slips away.',
      then: [set(id), ...effects, ...(consume ? [gone(tool)] : [])],
    });
    const action = tool ? w.items.find((i) => i.id === tool).name + ' on ' : '';
    return op(id, place, by, mins, ['use ' + action + name], { from, with: tool, spend: consume ? tool : null, needs });
  }
  return {
    w,
    r,
    v,
    trace,
    signal,
    placeName,
    site,
    fixture,
    item,
    rule,
    ask,
    op,
    person,
    incident,
    hazard,
    local,
    use,
    jobs,
  };
}
