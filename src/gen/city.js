import { flag, set } from './build.js';

// Only the city has these. The last packet is cleared from shore, and a stale clearance sends its
// deck crew into the empty lock. The film store is an independent case that wants the council tool.
export function city(c, sailors, usher) {
  const { v, incident, person, secret, fixture, rule, ask, op, jobs, hazard, use, signal, r } = c;
  const at = 1300 + r.int(5) * 5;
  const packet = incident('packet', sailors, 'pier', at, 'The last packet', 'Lost overboard as the packet entered the empty lock.', 'An outdated sailing order.');
  person(sailors[0], 'deck hand', 'pier', 'scrubbing the gangway', 'We sail late. Unless the company signals a recall.', 740);
  person(sailors[1], 'purser', 'pier', 'punching tickets', 'The recall goes through the shore lamp. Never trust a flag in fog.', 690);
  for (const n of sailors) n.lines.unshift({ if: flag('packet'), text: '“We’re staying in tonight. The captain has found the cribbage board.”' });
  const recall = secret(packet, 'packet recall word', 'word', null, true);
  ask(sailors[1], 'the recall', '“' + recall.lead + '”');
  fixture(
    'pier',
    'lamp',
    'shore lamp',
    v(
      'Letter keys light a green lens. The recall strip is torn.',
      'A word dial behind green glass. The recall bulb looks sound.',
      'A brass alphabet round a green lantern. Company recalls only.',
    ),
    flag('packet'),
    'Three green flashes. The gangway stays down.',
  );
  rule('enter', 'lamp', 'The captain folds the sailing order and pockets it.', { code: recall.key, then: [set('packet')] });
  jobs.push([[op('packet', 'pier', at, 2, ['enter ' + recall.key + ' on shore lamp'])]]);
  hazard(packet, 'A rope snaps tight. Two empty caps float past the landing.');

  const fire = incident('nitrate', [usher], 'square', 1190 + r.int(6) * 5, 'Film stock', 'Burned in the film store when a heater lit a reel.', 'Nitrate film beside a heater.');
  person(usher, 'cinema usher', 'square', 'stacking film cans', 'The heater comes on with the street lamps. We can smell the film from outside.', 780);
  usher.lines.unshift({ if: flag('nitrate'), text: '“I put my hand on every can. All cold. I did it twice for the pleasure.”' });
  const code = secret(fire, 'film vault combination', 'number', null, true);
  ask(usher, 'the film vault', '“I only carry the cans. ' + code.lead + '”');
  fixture('square', 'vault', 'film vault', 'Four digits on the door. A heater glows under the cans.', flag('nitrate'), 'Empty shelves. A cold heater.');
  rule('enter', 'vault', 'The door opens. The cans are too hot to hold. The heater has a square shutoff.', { code: code.key, then: [set('door')] });
  signal('heat', 'square', 980, 'A heater starts to hum behind the vault door.');
  const turn = use(fire, 'vault', 'film vault', 24, 'You turn the heater off. The cans cool slowly.', {
    tool: 'driver',
    from: 980,
    check: flag('door'),
    deny: 'The heater has to be live and the door open.',
  });
  turn.mins += 2;
  turn.commands.unshift('enter ' + code.key + ' on film vault');
  jobs.push([[turn]]);
  hazard(fire, 'A flash behind the screen. The film burns in a single breath.');
}
