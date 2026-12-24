import { first, flag, set, all, not, windowOf } from './build.js';
import { bellShy } from './conversation.js';

export function cinema(c, helper, n, at) {
  const { incident, hazard, local, fixture, ask, jobs, op, w, v } = c;
  const maker = w.npcs.find((x) => x.id === helper.victims[0]),
    who = first(maker);
  const t = incident(
    'cinema',
    [n],
    'square',
    at,
    'The second reel',
    'Electrocuted at the outdoor cinema.',
    'If ' + who + ' lives to lend the projector, the show goes on.',
    true,
  );
  const from = helper.at + 15,
    by = 960;
  local(
    t,
    n,
    'projectionist',
    'patching a screen',
    'We only get a picture if ' + who + ' lends the machine. I hope it’s a comedy.',
    'No more sparks. The film’s bad enough.',
    565,
  );
  fixture(
    'square',
    'plug',
    'cinema plug',
    v(
      'A stray copper strand curls away from the earth pin.',
      'Two wires firmly screwed down. The earth hangs by a thread.',
      'Three pins. Two connections. The earth screw is black.',
    ),
    flag('cinema'),
    'New copper, firmly screwed down.',
  );
  const topic = ['cinema', 'projector', 'earthing', 'earth', 'plug', 'wire'];
  ask(maker, 'the projector', '“The earth? I’ll put a new wire on it before I lend it out.”', {
    topic,
    if: all(flag(helper.id), windowOf(from, by)),
    then: [set('cinema')],
    deny: '“Too late. The machine’s gone out for the show.”',
    once: true,
  });
  ask(
    maker,
    'the projector',
    v(
      '“My machine. I look it over after the morning rush. No time now.”',
      '“It goes out at tea. I have the middle of the day to put it in order.”',
      '“I’ll fetch it down after breakfast. It’s on loan from teatime.”',
    ),
    { topic, if: ['before', from] },
  );
  c.signal('machine', helper.place, from, who + ' opens a leather case. “Now where’s my screwdriver?”', [
    'alive',
    maker.id,
  ]);
  w.events.push({
    id: 'show',
    place: 'square',
    from: at - 50,
    if: ['alive', maker.id],
    say: 'A projector starts up behind the fruit stalls.',
    heard: 'The outdoor cinema is playing tonight.',
  });
  jobs.push([
    [op('cinema', helper.place, by, 2, ['ask ' + who + ' about earthing the projector'], { from, needs: [helper.id] })],
  ]);
  hazard(t, 'A spark at the plug. On the screen a man keeps dancing.', ['alive', maker.id]);
}

export function ferry(c, helper, n, at) {
  const { incident, hazard, local, fixture, jobs, use, w, v } = c;
  const maker = w.npcs.find((x) => x.id === helper.victims[0]);
  const who = first(maker),
    from = helper.at + 15;
  const t = incident(
    'ferry',
    [n],
    'pier',
    at,
    'The extra crossing',
    'Caught in the night ferry’s capstan.',
    'A private crossing for ' + who + ' if the shift ends safely.',
    true,
  );
  local(
    t,
    n,
    'ferry pilot',
    'coiling a line',
    'One more crossing if ' + who + ' gets off work. I’d hoped for an early night.',
    'The line’s running true now.',
    645,
  );
  fixture(
    'pier',
    'capstan',
    'ferry capstan',
    v(
      'The rope runs over the lip. The guide has a loose square nut.',
      'A square nut holds the guide at a dangerous angle.',
      'The guide rattles on a square bolt. A shred of glove turns in the drum.',
    ),
    flag('ferry'),
    'The line runs clear of the drum.',
  );
  w.events.push({
    id: 'booking',
    place: 'pier',
    from,
    if: ['alive', maker.id],
    say: who + ' has booked the night crossing. A padlock comes off the capstan.',
    then: [set('booked')],
  });
  jobs.push([
    [
      use(t, 'capstan', 'ferry capstan', 37, 'You reset the guide. The rope clears the drum by an inch.', {
        tool: 'driver',
        from,
        needs: [helper.id],
        check: flag('booked'),
        deny: 'The night drum stays locked between bookings.',
      }),
    ],
  ]);
  hazard(t, 'The drum takes a turn of rope and a hand with it.', flag('booked'));
}

export function alarm(c, murder, n, at) {
  const { incident, hazard, local, fixture, rule, use, jobs, v } = c;
  // The mare minds one thing, and the driver says which.
  const flags = c.r.int(2) === 0,
    tack = flags ? ['blinkers', 'horse blinkers'] : ['bonnet', 'felt ear bonnet'];
  const t = incident(
    'brigade',
    [n],
    'inn',
    at,
    'The volunteer',
    'Thrown by a bolting fire horse.',
    'A false alarm sends a half-trained horse into the street.',
    true,
  );
  local(
    t,
    n,
    'brigade driver',
    'brushing a mare',
    'She stood through a whole fire once. Then they ' + (flags ? 'waved the all-clear.' : 'rang the all-clear.'),
    flags ? 'She doesn’t mind a thing in those blinkers.' : 'She doesn’t mind a thing in that bonnet.',
    0,
    flags ? undefined : bellShy,
  );
  fixture(
    'inn',
    'blinkers',
    'horse blinkers',
    v(
      'Leather cups with a buckle missing. The brigade colours have faded.',
      'Eye cups on a cracked strap. A buckle has come loose.',
      'Brigade issue. She could see round that torn strap.',
    ),
    flag('brigade'),
    flags ? 'The mare chews the bit.' : 'Back on their nail.',
  );
  fixture(
    'inn',
    'bonnet',
    'felt ear bonnet',
    v(
      'Two felt sleeves for a horse’s ears. The ties are in a knot.',
      'Quilted like a teapot cosy. Holes for a forelock, none for the ears.',
      'Red felt, thickly stuffed. The moths have been at the lining.',
    ),
    flag('brigade'),
    flags ? 'Back on its nail.' : 'The mare chews the bit.',
  );
  fixture(
    murder.place,
    'alarm',
    'fire alarm',
    v(
      'A pull cord under glass. By order of the brigade, all performances cease on alarm.',
      'The hall licence hangs by the cord. One alarm voids it for the day.',
      'A red handle and a yellowed notice. “No readmission following evacuation.”',
    ),
    flag('alarm'),
    'A loose tongue swings in the bell.',
  );
  c.w.npcs.find((x) => x.id === murder.victims[0]).lines.unshift({ if: flag('alarm'), text: '“They’ve shut the hall. Best booking I never played.”' });
  const wired = c.r.int(3)!==0;
  let release;
  if(wired){
    const s=c.secret(murder,'alarm release number','number',null,true);
    const box=c.w.fixtures.find(f=>f.id==='alarm');
    box.desc.at(-1).text+=' The cord is sealed behind four dials.';
    box.desc.splice(1,0,{if:flag('unsealed'),text:'The cord hangs free. The brigade will close the hall on a single pull.'});
    c.ask(n,'the alarm release','“'+s.lead+'”',{topic:['alarm','release']});
    c.rule('enter','alarm','The brass seal drops away.',{code:s.key,then:[set('unsealed')]});
    release='enter '+s.key+' on fire alarm';
  }
  const ring = use(
    murder,
    'alarm',
    'fire alarm',
    6,
    'The hall closes for the day. A groom runs for the brigade mare.',
    { effects: [set('alarm')], check:wired?flag('unsealed'):undefined,deny: wired?'The brigade driver has the combination on file.':'The ushers have barred the doors.' },
  );
  if(release){ring.mins+=2;ring.commands.unshift(release);}
  c.signal(
    'flags',
    'inn',
    at - 65,
    flags ? '“Flags up at dusk for the all-clear.” The mare rolls an eye.' : '“They’ll ring the all-clear at dusk.” The mare’s ears go flat.',
    flag('alarm'),
  );
  rule('use', flags ? 'bonnet' : 'blinkers', flags ? 'It fits. A groom shakes out a towel and she takes the stall door off.' : 'It fits. A groom drops a pail and she takes the stall door off.', {
    mins: 35,
    if: all(flag('alarm'), not(flag('brigade'))),
    deny: 'The driver keeps the harness locked away between alarms.',
  });
  const calm = use(t, ...tack, 35, 'The mare settles. The brigade goes out on foot.', {
    needs: ['murder'],
    check: flag('alarm'),
    deny: 'The driver keeps the harness locked away between alarms.',
  });
  jobs.at(-1).push([ring, calm]);
  hazard(t, 'The horse takes the corner on two legs. The driver goes over the rail.', flag('alarm'));
}
