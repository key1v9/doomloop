import { flag, set, first, all, not } from './build.js';
import { mark, around } from './conversation.js';

// Which tragedy a tool answers for. The driver serves the first repair of the day.
const uses = {
  veil: 'bee', bolt: 'bridge', knife: 'murder', ampoule: 'bee', wire: 'duel', saline: 'tonic', crank: 'dam', handle: 'cart',
};
const boxes = ['strongbox', 'locker', 'tool chest', 'meat safe', 'gun cabinet'];
const an = (name) => (/^[aeiou]/.test(name) ? 'an ' : 'a ') + name;
const pledges = [
  ['reading glasses', 'the glasses', 'One arm mended with fuse wire.', 'my reading glasses back on my nose', 'I had them on'],
  ['left glove', 'the glove', 'Grey wool. A darn on the thumb.', 'my left glove back', 'I had it on'],
  ['tin whistle', 'the whistle', 'Six holes and a dent. Somebody has bitten the end.', 'my tin whistle back', 'I last played it'],
  ['brass token', 'the token', 'One deposit against a council loan. No cash value.', 'a brass token in my hand', 'The last one I issued turned up'],
];

/**
 * Give every needed tool a keeper, a lock, a price or a delivery time. Returns item id → how the planner
 * gets it: commands to run first, minutes, and the hours in which it can be had.
 */
export function custody(c, staff, attendant) {
  const { w, r, v, rule, fixture, person, ask, site, secret } = c;
  const tools = w.items.filter((i) => !i.custody);
  const pickup = new Map();
  const modes = r.shuffle(['guarded', 'delivery', 'locked', r.pick(['loan', 'trade']), ...(tools.length >= 4 ? ['open'] : [])]);
  const tags = r.shuffle(['navy', 'green', 'white', 'yellow', 'striped', 'red', 'black', 'orange', 'purple']);
  const cases = r.shuffle(boxes);
  let posted = false;
  for (const i of r.shuffle(tools)) {
    const mode = modes.pop() || 'locked',
      p = i.at.slice(6);
    const slot = { place: p, commands: [], mins: 0 };
    const t = w.tragedies.find((x) => x.tpl === (uses[i.id] ?? w.tragedies[0].tpl));
    pickup.set(i.id, slot);
    i.custody = mode;
    if (mode === 'open') continue;
    const label = tags.pop(),
      lock = 'keep' + pickup.size; // ids can be typed, so this one names nothing
    if (mode === 'guarded') {
      const n = staff.find((x) => x.itin[1].place !== p && x.role !== 'clerk');
      // Whoever watches a thing wanted late keeps at it past lunch.
      const depart = t.at < 780 ? 385 + r.int(6) * 10 : Math.min(1050, t.at - 210 + r.int(8) * 10);
      const counter = n.itin.at(-1);
      n.itin = [
        { t: w.start, place: p, doing: 'watching the ' + i.name },
        { ...counter, t: depart },
        { t: 1390, place: p, doing: 'checking the stock' },
      ];
      i.guard = n.id;
      ask(n, 'the stock', '“I’m paid to look at it till they want me at the wire desk, around ' + around(depart) + '. Then nobody looks at it.”');
      fixture(p, lock, 'inspection chit', v(
        'The ' + i.name + ' is not to leave my sight. Signed ' + first(n) + '.',
        'One ' + i.name + ', under observation. Signed ' + first(n) + '.',
        'Counted this morning. One ' + i.name + '. Will be counted again. Signed ' + first(n) + '.',
      ));
      slot.from = depart;
      slot.by = 1390;
    } else if (mode === 'delivery') {
      const at = t.at < 780 ? 395 + r.int(5) * 10 : Math.min(1080, t.at - 230 + r.int(8) * 10);
      i.if = flag(lock);
      fixture(p, lock, label + ' waybill', 'Due on the ' + (at < 720 ? 'morning' : 'afternoon') + ' van around ' + around(at) + '. One ' + i.name + '.', flag(lock), 'Signed for in violet ink.');
      w.events.push({ id: 'van' + i.id, place: p, from: at, say: v('A van backs up. The driver leaves ' + an(i.name) + '.', 'A van stops without quite stopping. One ' + i.name + ', on the step.'), then: [set(lock)] });
      slot.from = at;
    } else if (mode === 'locked') {
      const name = label + ' ' + cases.pop();
      const s = secret(t, name + ' combination', 'number', null, true);
      fixture(p, lock, name, v(
        'Four wheels. Contents listed as ' + i.name + '. ',
        'Four dials and a docket for one ' + i.name + '. ',
        'Four wheels on the hasp. The tag says ' + i.name + '. ',
      ) + s.lead, flag(lock), 'The lid stands open.').open = flag(lock);
      i.at = 'fix:' + lock;
      rule('enter', lock, v('The lock snaps open. ', 'The hasp drops. ', 'The last wheel clicks. ') + 'Inside lies ' + an(i.name) + '.', { code: s.key, then: [set(lock)] });
      slot.commands = ['enter ' + s.key + ' on ' + name];
      slot.mins = 2;
    } else {
      posted = true;
      const n = attendant,
        who = first(n);
      person(n, 'stores keeper', p, 'sorting loan slips', 'All loans go in my book. Even mine.');
      const lend = '“The ' + i.name + ' stays here till I have ';
      i.if = flag(lock);
      fixture(p, lock, label + ' counter', 'On deposit with ' + who + ' — one ' + i.name + '.', flag(lock), 'A single cancelled loan slip.');
      if (mode === 'loan') {
        const s = secret(t, 'guarantor’s surname', 'word', null, true);
        ask(n, 'the loan', lend + 'the guarantor’s surname.”');
        ask(n, 'the guarantor', '“Somebody respectable has to stand for it. ' + s.lead + '”');
        rule('tell', n.id, '“Good for ten pounds, that name.” The ' + i.name + ' lands on the counter.', {
          say: [[s.key]], deny: lend + 'a guarantor’s name.”', then: [set(lock)], once: true,
        });
        slot.commands = ['tell ' + who + ' ' + s.key];
        slot.mins = 2;
      } else {
        const coin = site(p);
        const [thing, topic, desc, want, last] = r.pick(pledges);
        c.item(coin, 'chit', thing, desc);
        w.items.at(-1).custody = 'deposit';
        ask(n, 'the loan', lend + want + '.”');
        ask(n, topic, '“' + last + ' ' + mark(coin) + '. It’s a small town.”');
        rule('give', n.id, '“We’re square.” The ' + i.name + ' slides across the counter.', { with: 'chit', then: [set(lock)] });
        slot.deposit = coin;
        slot.commands = ['give ' + thing + ' to ' + who];
        slot.mins = 1;
      }
    }
  }
  if (!posted) {
    person(attendant, 'stores keeper', 'inn', 'checking returns', 'The loan sheet’s right there. Most of it’s even true.', 510);
    ask(attendant, 'the fittings', '“The head has to match. Try the wrong jaw and you’ll be there half the morning.”');
  }
  return pickup;
}

// A mechanic recognises a fitting by its cross-section. A second tool looks
// plausible until the player checks the machine or tries it under load.
export function fittings(c) {
  const { w, r, rule } = c;
  const [correct, wrong] = r.shuffle([
    ['square', 'square spanner', 'Four flat jaws. A small brick hangs from the handle.'],
    ['hexagonal', 'hexagonal wrench', 'Six flats inside a deep steel socket.'],
    ['splined', 'splined key', 'A ring of teeth for a fluted shaft.'],
  ]);
  const tool = w.items.find((i) => i.id === 'driver'),
    old = tool.name;
  const refit = (s) => s
    .replace(/square spanner|iron spanner|council spanner/g, correct[1])
    .replace(/\bsquare\b/g, correct[0])
    .replace(/\bSquare\b/g, correct[0][0].toUpperCase() + correct[0].slice(1));
  tool.name = correct[1];
  tool.desc = correct[2];
  w.items.push({ id: 'misfit', name: wrong[1], desc: wrong[2], at: tool.at, custody: 'decoy' });
  for (const f of w.fixtures)
    if (['tools', 'flue', 'hinge', 'stop', 'governor', 'winch', 'meter', 'capstan'].includes(f.id))
      for (const line of f.desc) line.text = refit(line.text);
  for (const x of w.rules) if (x.on === 'vault') x.text = refit(x.text);
  for (const i of w.items) if (/bolt$/.test(i.id)) i.desc = refit(i.desc);
  for (const x of w.rules)
    if (x.hint === 'the council spanner') {
      x.hint = 'the council tools';
      x.topic = ['tools', 'spanner', 'key', 'wrench', 'fittings'];
    }
  for (const job of c.jobs)
    for (const route of job)
      for (const op of route)
        if (op.with === 'driver')
          op.commands = op.commands.map((cmd) => cmd.replace(old, tool.name).replace('use spanner on', 'use ' + tool.name + ' on'));
  for (const on of new Set(w.rules.filter((x) => x.with === 'driver').map((x) => x.on)))
    rule('use', on, 'The jaws slip. By the time you work them loose you’ve lost half an hour. The fitting is ' + correct[0] + '.', { with: 'misfit', mins: 30 });
}

// What stands between the right tool and the machine: a numbered pin, or a
// person with instructions. Drawn per machine.
const pins = {
  lift: ['stop', 'cage limit'], mill: ['governor', 'sluice setting'], gas: ['meter', 'meter release'],
  bridge: ['hinge', 'span index'], bakery: ['flue', 'oven service'], dive: ['winch', 'depth setting'],
};
const permits = {
  bakery: ['sweep', 'Nobody touches my oven but the sweep they booked.', 'A card on the grate says to see the baker first.'],
  bridge: ['inspector', 'The county’s sending an inspector. Nobody else goes near that hinge.', 'A tag on the plate says to see the toll keeper first.'],
  lift: ['rigger', 'The insurers name one rigger. Nobody else goes under six tons on my shift.', 'A tag on the pawl says to see the weigher first.'],
  gas: ['fitter', 'The company names its fitter. The last man who offered to help stole the pennies.', 'A company seal says to see the porter first.'],
  mill: ['millwright', 'They’re sending a millwright. I don’t let strangers near my rollers.', 'A tag on the spring says to see the mill hand first.'],
};

export function interlocks(c) {
  const { w, r, rule, fixture, ask, secret, deck } = c;
  const turned = deck(...[
    'The dial ticks over. A retaining pin withdraws.', 'Four clicks and a clunk. The pin is out.', 'The pin slides back as if it had never meant any harm.',
    'Something heavy lets go behind the dial. The pin is clear.',
  ].map((s) => () => s));
  let person = r.int(2) === 0; // people and pins take turns
  const restricted = ['locked', 'loan'].includes(w.items.find((i) => i.id === 'driver').custody);
  for (const t of w.tragedies.filter((x) => pins[x.tpl])) {
    if (restricted && !['gas', 'mill'].includes(t.tpl) && r.int(4) !== 0) continue;
    const [on, label] = pins[t.tpl],
      id = 'pin_' + w.fixtures.length;
    const f = w.fixtures.find((x) => x.id === on);
    // Once the pin or the person is out of the way the scene stops mentioning them.
    f.desc.splice(-1, 0, { if: flag(id), text: f.desc.at(-1).text });
    let command, blocked, since;
    person = !person;
    if (permits[t.tpl] && person) {
      const [trade, reason, tag] = permits[t.tpl];
      const n = w.npcs.find((x) => x.id === t.victims[0]),
        who = first(n);
      const s = secret(t, trade + '’s surname', 'word', null, true);
      f.desc.at(-1).text += ' ' + tag;
      ask(n, 'the ' + trade, '“' + reason + ' They wrote the name down. ' + s.lead + '”', { if: not(flag(id)), topic: [trade, trade + 's', trade + 's surname'] });
      rule('tell', n.id, '“So you’re expected. Mind your fingers.” ' + who + ' steps aside.', {
        say: [[s.key]], deny: '“They told me the ' + trade + '’s name. That isn’t it.”', then: [set(id)], once: true,
      });
      command = 'tell ' + who + ' ' + s.key;
      blocked = who + ' puts a hand on your arm. “Only the ' + trade + '. What’s the name?”';
      const shift = n.itin.find((e) => e.place === t.place);
      if (shift.t > w.start) since = shift.t + 40;
    } else {
      const s = secret(t, label + ' number', 'number', null, true);
      const name = label + ' dial';
      f.desc.at(-1).text += ' A pin from the ' + name + ' blocks the thread.';
      fixture(t.place, id, name, 'Four figures to withdraw the pin. ' + s.lead, flag(id), 'The pin has drawn back.');
      rule('enter', id, turned(), { code: s.key, then: [set(id)] });
      command = 'enter ' + s.key + ' on ' + name;
      blocked = 'The ' + name + ' must release the pin first.';
    }
    for (const x of w.rules.filter((y) => y.on === on && y.with === 'driver' && y.then)) {
      // Say which of the two is wrong: the pin, or the hour.
      rule('use', on, blocked, { with: 'driver', mins: 1, if: all(x.if, not(flag(id))) });
      x.if = all(flag(id), x.if);
    }
    for (const op of c.jobs.flat(2))
      if (op.place === t.place && op.with === 'driver') {
        op.commands.unshift(command);
        op.mins += 2;
        if (since) op.from = Math.max(op.from ?? 0, since);
      }
  }
}
