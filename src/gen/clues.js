import { mark, around } from './conversation.js';
import { hhmm } from '../engine/engine.js';

const boxes = [
  ['dispatch box', 'A carbon copy between two sheets of blotting paper.'],
  ['pension safe', 'On the reverse of an unclaimed cheque.'],
  ['steel drawer', 'A telegram, folded so the address doesn’t show.'],
  ['cash tin', 'A private entry in the public accounts.'],
  ['letter case', 'Somebody saved the envelope and burned the letter.'],
  ['deed chest', 'The last page of the register is in pencil.'],
  ['pay locker', 'A note pinned to an empty pay packet.'],
  ['map cabinet', 'On the back of a plan of the drains.'],
  ['filing trunk', 'A postcard from the night porter.'],
];
const scraps = [
  'A receipt in the lining',
  'A damp slip of paper in one sock',
  'A ticket stub in a fist',
  'A linen label inside the collar',
  'A cuff covered in shorthand',
  'A folded note under the watch strap',
];
const debris = ['incident book', 'police docket', 'claims register', 'inquest file', 'duty log'];
// Large enough that reading a list of names to somebody all afternoon is not a plan.
export const words = [
  'Nim Vek Tar Oss Vel Kel Ber Fin Zor Kes Hel Nor Ar Ves Brin Fen Dor Vun Wex Ald Bar Cor Dal Eck Gam Gor Hal Il Jor Kor Lam Lor Mal Mer Nar Pel Quen Rad Sel Tor Ul Var Wol Zan',
  'sa di ra li so ve en an er un ar ik ol um or al be da el fa ga in ka lo me na on pe ri ta',
  'vik mund feld roth bach heim witz wald beck mann sen stein lund burg holt berg dorf gard haus kamp mark nau rup stad thal voort wick zell',
];
const letters = (s) => s.split(' ');

export function clues(ctx, witnesses, maxDepth) {
  const { w, r, v, fixture, rule, placeName, site, ask } = ctx;
  const unused = r.shuffle(boxes),
    bodies = r.shuffle(scraps),
    reports = r.shuffle(debris);
  const crews = r.shuffle(['porters', 'carters', 'couriers', 'cabmen', 'printers', 'stewards']);
  const subjects = r.shuffle(witnesses);
  const kinds = r.shuffle(['body', 'voice', 'hearing', 'report']);
  // The first chain always reaches back across midnight.
  const late = kinds.findIndex((k) => k === 'voice' || k === 'hearing');
  [kinds[0], kinds[late]] = [kinds[late], kinds[0]];
  const wheels = ctx.deck(...[
    'Four worn number wheels. ', 'Four brass dials, zero to nine. ', 'Four digits on the lock. ', 'A four-figure lock, recently oiled. ',
    'Four little windows with a number in each. ', 'It wants four figures and some patience. ',
  ].map((s) => () => s));
  const filed = ctx.deck(
    (box) => 'A copy went into the ' + box, (box) => 'Filed in the ' + box, (box) => 'Last entry in the ' + box,
    (box) => 'It was tidied into the ' + box, (box) => 'The only copy lives in the ' + box,
  );
  const wired = ctx.deck(
    (who) => who + ' takes that wire.', (who) => 'Only ' + who + ' signs for that dispatch.', (who) => 'The late copy goes to ' + who + '.',
    (who) => 'It comes down the wire to ' + who + '.', (who) => who + ' gets it by wire, after hours.',
  );
  const early = ctx.deck(
    (hour) => '“I take that wire around ' + hour + ' on the late shift.”', (hour) => '“It’s in the late dispatch, due about ' + hour + '.”',
    (hour) => '“You’re early. That’ll be on the evening tape, about ' + hour + '.”', (hour) => '“Not down yet. The line clears about ' + hour + ' tonight.”',
    (hour) => '“Come back about ' + hour + ' tonight. Bring a biscuit.”',
  );
  const recited = ctx.deck(
    (crew) => 'The ' + crew + ' call it out over supper.', (crew) => 'The ' + crew + ' read the slips aloud when they eat.',
    (crew) => 'It’s in the roll the ' + crew + ' recite over their evening meal.', (crew) => 'The ' + crew + ' have it by heart. They can’t eat supper without it.',
  );
  const carried = ctx.deck(
    (who) => who + ' keeps a copy close. ‘Over my dead body,’ they said.', (who) => who + ' carries it. It’ll come out with the personal effects.',
    (who) => who + ' keeps it on hand for the undertaker. Nobody else gets a look.', (who) => who + ' sewed it into a coat lining and never takes the coat off.',
    (who) => who + ' won’t be parted from it in this life.',
  );
  let depth = maxDepth,
    index = 0;

  function key(type) {
    let result;
    do {
      result = type === 'number' ? String(3000 + r.int(7000)) : words.map((pool) => r.pick(letters(pool))).join('');
    } while (w.secrets.some((s) => s.key === result));
    return result;
  }

  // A witness may know earlier links from the notebook, never the value it is testing.
  function hide(t, about, type, levels, speaker) {
    const id = 's' + (w.secrets.length + 1);
    const value = key(type);
    const s = { id, key: value, about, tragedy: t.id };
    w.secrets.push(s);
    t.secrets.push(id);
    let lead;
    function carrier(kind, place, commands, source) {
      const go = place === w.startPlace ? [] : ['go ' + placeName(place)];
      // Wait at the inn for post-mortem visits. Seeing the death at the
      // destination would halt a single Day.run batch before the examination.
      const after = kind !== 'hearing' && commands[0].startsWith('wait ');
      const witness = after ? [commands[0], ...go, ...commands.slice(1)] : [...go, ...commands];
      s.carrier = { kind, place, source, witness };
    }
    const kind = speaker ? 'voice' : levels > 1 ? 'document' : kinds[index++ % kinds.length];
    const heading = about[0].toUpperCase() + about.slice(1);
    // Vary the line with the already drawn key, keeping that key verbatim.
    const message = [
      heading + ' — ' + value + '.',
      'Under “' + heading + '” it says ' + value + '.',
      'For the ' + about + ', read ' + value + '.',
    ][value.charCodeAt(value.length - 1) % 3];
    if (kind === 'document') {
      const [name, scrap] = unused.pop();
      const place = site(t.place),
        lock = 'lock' + id;
      const inner = hide(t, name + ' combination', 'number', levels - 1);
      const f = fixture(
        place,
        lock,
        name,
        wheels() + inner.lead,
        ['flag', lock],
        scrap,
      );
      f.open = ['flag', lock];
      rule(
        'enter',
        lock,
        v(
          'The catch gives. There’s a paper inside.',
          'Open. One folded sheet remains.',
          'The lid rises. Somebody left a note.',
        ),
        {
          code: inner.key,
          then: [['set', lock]],
        },
      );
      const source = rule('examine', lock, message, { if: f.open });
      carrier(kind, place, ['enter ' + inner.key + ' on ' + name, 'examine ' + name], source.id);
      lead =
        filed(name) + ' ' + mark(place) + '.';
    } else if (kind === 'voice') {
      const n = speaker || subjects.shift() || r.pick(witnesses);
      const from = 1170 + r.int(12) * 10,
        p = n.itin.at(-1).place;
      const hint = about.toLowerCase();
      // “ringer” should find “relief ringer’s surname” as surely as the whole phrase does.
      const stem = hint.replace(/ (number|word|combination|surname|alias|name)$/, '');
      const topic = [...new Set([stem, stem.replace(/’s$/, '')])];
      const source = ask(n, hint, '“' + message + '”', {
        if: ['after', from],topic,
        deny: '“No wire yet.”',
      });
      const hour = around(from);
      ask(
        n,
        hint,
        early(hour),
        { if: ['before', from],topic },
      );
      ctx.signal('tape' + id, p, from, 'The wire chatters. ' + n.name.split(' ')[0] + ' tears off a strip.');
      carrier(kind, p, ['wait until ' + hhmm(from + 15), 'ask ' + n.name + ' about ' + hint], source.id);
      const who = n.name.split(' ')[0];
      lead = wired(who);
    } else if (kind === 'hearing') {
      const p = site(t.place),
        crew = crews.pop(),
        from = 1110 + r.int(17) * 10;
      const room = w.places.find((x) => x.id === p);
      room.desc += ' The ' + crew + ' eat here around ' + around(from) + ' in the evening.';
      const event = {
        id: 'wire' + id,
        from,
        place: p,
        say: v(
          'Two ' + crew + ' stop for a smoke. “Did you get that?” “' + message + '”',
          'The ' + crew + ' check the day’s slips over soup. “' + message + '”',
          'One of the ' + crew + ' mouths a line. “Louder!” “' + message + '”',
        ),
      };
      w.events.push(event);
      carrier(kind, p, ['wait until ' + hhmm(from + 5)], event.id);
      lead = recited(crew);
    } else {
      const candidates=w.tragedies.filter((a) => !a.secondOrder && a !== t && a.at <= 1260);
      const later=candidates.filter(a=>a.at>t.at);
      const death = r.pick(later.length?later:candidates);
      const n = w.npcs.find((n) => n.id === death.victims[0]);
      const p = death.place,
        who = n.name.split(' ')[0];
      const wait = 'wait until ' + hhmm(death.at + 15);
      if (kind === 'body') {
        const source = rule('examine', n.id, bodies.pop() + '. ' + message, { if: ['dead', n.id] });
        carrier(kind, p, [wait, 'examine ' + n.name], source.id);
        lead = carried(who);
      } else {
        const name = reports.pop(),
          f = 'report' + id;
        const ready = ['all', ['dead', n.id], ['after', death.at + 5]];
        fixture(
          p,
          f,
          name,
          v(
            'Only fatal accidents go in. The clerk needs a moment.',
            'Blank until the coroner arrives.',
            'A few pages for the dead. None for the living.',
          ),
          ready,
          'The coroner reused a sheet of carbon paper. A second message shows through.',
        );
        const source = rule('examine', f, message, { if: ready });
        carrier(kind, p, [wait, 'examine ' + name], source.id);
        lead = v(
          'It’s on the carbon the coroner keeps for ' + who + '’s ' + name + '.',
          'The coroner borrowed that sheet to make a copy of ' + who + '’s ' + name + '.',
          'The carbon went in ' + who + '’s ' + name + '. No writing till there’s a death.',
        );
      }
    }
    return { key: value, lead, id };
  }
  return (t, about, type = 'word', speaker, direct=false) => {
    const levels = speaker || direct ? 1 : depth;
    if (!speaker && !direct) depth = depth === maxDepth ? 1 : depth + 1;
    return hide(t, about, type, levels, speaker);
  };
}
