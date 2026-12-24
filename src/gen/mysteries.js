import { flag, set, first, not, all, windowOf } from './build.js';
import { around, mark } from './conversation.js';

export function warning(c, kind, n, at, early) {
  const { r, v, incident, hazard, rule, local, jobs, site, item, fixture, secret, op, use, ask } = c;
  const who = first(n),
    p = kind,
    hour = around(at) + (early ? ' this morning' : ' this evening'),
    from = early ? 0 : 720;
  const make = (title, cause, blurb) => incident(kind, [n], p, at, title, cause, blurb);
  function proof(t, label, result, deny, type) {
    const s = secret(t, label, type);
    ask(n, label, '“' + s.lead + '”');
    if (from) rule('tell', n.id, '“I’ve other business till lunch.”', { say: [[s.key]], if: ['before', from], deny });
    rule('tell', n.id, result, { say: [[s.key]], if: windowOf(from, at), deny, then: [set(kind)], once: true });
    return op(kind, p, at, 2, ['tell ' + who + ' ' + s.key], { from });
  }
  if (kind === 'tonic') {
    const t = make('The blue dose', 'Drank liniment from a bottle marked tonic.', 'Only the label is right.');
    const act = proof(
      t,
      'recalled maker’s name',
      '“That’s the name on mine.” The cork goes back in.',
      '“Anybody can shout poison. Whose name is on the recall?”',
    );
    const alternate = r.int(5) === 0;
    const store = alternate && item(
      site(p),
      'saline',
      'saline flask',
      v(
        'Plain salt water in blue glass.',
        'A blue bottle of harmless brine. The label peels.',
        'Corked blue flask. Sterile salt water.',
      ),
    );
    local(
      t,
      n,
      'tailor',
      'measuring a dose',
      'I take the blue one about ' + hour + '. If I knew whose bottles they recalled I might think twice.',
      'I’ll stick to the cough.',
      early ? 0 : 620,
    );
    if(!alternate){
      const bottle=c.w.rules.find(x=>x.on===n.id && x.hint==='the blue bottle');
      bottle.text='“It’s sealed. Only a recall notice would stop me.”';
      fixture(p,'tray','tonic tray',v('A paper seal holds the bottle in place. The maker’s stamp is smudged.', 'Recall circular under the sealed bottle. Someone tore off the maker’s name.', 'A blue bottle sealed to the tray. Recalled by maker, not by colour.'),flag(kind),'The bottle is set aside for return.');
      jobs.push([[act]]);
      hazard(t, who + ' reaches for the counter and misses.');
      return;
    }
    c.trace(n, 'the saline', store);
    fixture(
      p,
      'tray',
      'tonic tray',
      v(
        'Oil seeps through a paper label. A second ring in the dust fits another blue flask.',
        'Two matching spaces in blue felt. One empty, one full of something that smells of camphor.',
        'A blue bottle reeks of horse rub. The indent beside it is the same size.',
      ),
      flag(kind),
      'Nothing harmful within reach.',
    );
    const swap = use(
      t,
      'tray',
      'tonic tray',
      133,
      'You steam the label loose and put it on the saline. Same blue glass.',
      { tool: 'saline', consume: true, deny: 'The glass is already empty.' },
    );
    jobs.push(r.shuffle([[act], [swap]]));
    hazard(t, who + ' reaches for the counter and misses.');
  } else if (kind === 'duel') {
    const t = make(
      'A point of honour',
      'Shot in a duel over a forged challenge.',
      'A letter with the wrong signature.',
    );
    const act = proof(
      t,
      'forger’s alias',
      '“That swine again.” The challenge goes into the stove.',
      '“Forged? Then tell me the name the forger goes by.”',
    );
    local(
      t,
      n,
      'fencing master',
      'folding a challenge',
      'Pistols about ' + hour + '. I’d recognise that forger’s name if I heard it.',
      'I preferred swords anyway.',
      early ? 0 : 625,
    );
    const late = at - 80;
    const alternate = r.int(5) === 0;
    const office = alternate && item(
      site(p),
      'wire',
      'urgent telegram',
      v(
        'A packet berth, seven years on the waiting list.',
        'BOARDING PASS. Seven years late, marked urgent.',
        'A berth on the packet boat. Valid at check-in only.',
      ),
    );
    if(!alternate) {
      const boat=c.w.rules.find(x=>x.on===n.id && x.hint==='the boat');
      boat.text='“My berth went to another man. I’m free to settle the challenge.”';
      boat.hint='the challenge';boat.topic=['challenge','boat'];
      fixture(p,'pistols','pistol case',v('A letter in two inks. The first signature is scraped away.', 'A challenge on stolen stationery. The real author signs under an alias.', 'The signature is a tracing. The ink is still wet.'),flag(kind),'An empty case.');
      jobs.push([[act]]);
      hazard(t,'Two shots. Only one apology.');
      return;
    }
    c.trace(n, 'the shipping wire', office);
    fixture(
      p,
      'pistols',
      'pistol case',
      v(
        'A challenge in two different inks. The signature is traced.',
        'An unsigned carbon below a very grand signature. The stroke goes over a fold.',
        'The signature’s in pencil under the ink. Even the blot is traced.',
      ),
      flag(kind),
      'Two pistols, neither a threat.',
    );
    c.signal('boarding', p, late, '“Packet’s taking passengers!” “Any wires for me?”', not(flag(kind)));
    rule('give', n.id, '“I’ve waited seven years for a berth. Honour can wait till next Thursday.”', {
      with: 'wire',
      if: windowOf(late, at),
      deny: '“Boarding hasn’t started. Wait for the call.”',
      then: [set(kind), ['route', n.id, [{ t: 360, place: 'pier', doing: 'waiting for the packet boat' }]]],
    });
    const delay = op(kind, p, at, 1, ['give urgent telegram to ' + who], { from: late, with: 'wire', spend: 'wire' });
    jobs.push(r.shuffle([[act], [delay]]));
    hazard(t, 'Two shots. Only one apology.');
  } else {
    const t = make(
      'A small black dog',
      'Followed a terrier through the shore ice.',
      'A dog that answers to a single word.',
    );
    const s = secret(t, 'terrier’s call word');
    local(
      t,
      n,
      'schoolchild',
      'peering over the ice',
      'Dad calls him down the tube. If he’s not in by ' + hour + ' I’m going out there.',
      'He smells dreadful. You can pat him.',
      early ? 0 : 630,
    );
    ask(n, 'the call word', '“' + s.lead + '”', { topic: ['word', 'terrier', 'dog'] });
    fixture(
      p,
      'tube',
      'speaking tube',
      v(
        'A row of letter keys. “One word to call the dog.”',
        'A word can be entered on the mouthpiece. A terrier pricks up one ear.',
        'Letters round the rim, brass keys worn by a single familiar call.',
      ),
      flag('called'),
      'A small black tail protrudes from the kennel.',
    );
    fixture(
      p,
      'latch',
      'kennel latch',
      v(
        'Bent upwards. The door won’t stay shut.',
        'The catch misses the plate by an inch.',
        'An open door. The latch has teeth marks.',
      ),
      flag(kind),
      'Dog in. Child out.',
    );
    rule('enter', 'tube', 'Four paws come rattling up the boards. The kennel door swings loose.', {
      code: s.key,
      then: [set('called')],
    });
    const close = use(
      t,
      'latch',
      'kennel latch',
      18,
      'You straighten the bent catch. The dog settles down to eat the door.',
      { check: flag('called'), deny: 'No sense locking an empty kennel.' },
    );
    jobs.push([[op(kind, p, at, 20, ['enter ' + s.key + ' on speaking tube', ...close.commands])]]);
    hazard(t, 'The dog gets back on the ice. ' + who + ' does not.');
  }
}

export function murder(c, n, cop, at) {
  const { v, incident, hazard, local, fixture, rule, ask, site, item, person, secret, op, jobs } = c;
  const p = 'murder',
    officer = first(cop);
  const t = incident(
    p,
    [n],
    p,
    at,
    'The last request',
    'Stabbed behind the bandstand.',
    'A protection racket and an unsigned dance card.',
  );
  const s = secret(t, 'knife man’s alias');
  local(
    t,
    n,
    'bandleader',
    'sorting requests',
    'Third knife in the post. I go on around ' + around(at) + '. I’d sooner play a funeral.',
    'Tonight we take requests in person.',
    595,
  );
  const station = site(p);
  person(
    cop,
    'constable',
    station,
    'taking statements',
    'I’ll need the weapon in hand. It takes me three hours to clear one suspect.',
  );
  const where = item(
    site(station, p),
    'knife',
    'parcel knife',
    v(
      'Still wrapped in a dance programme.',
      'A band ticket folded round six inches of steel.',
      'The edge has cut through the sheet music.',
    ),
  );
  c.trace(n, 'the knife', where);
  ask(
    n,
    'the police',
    '“' + officer + ' takes statements ' + mark(station) + '. I’d prefer a uniform in the front row.”',
  );
  fixture(
    p,
    'card',
    'dance card',
    v(
      'Someone has pushed a blade through the conductor’s name. A police receipt is pinned to it.',
      'The last request is a threat. A constable’s pencil has circled a knife mark.',
      'A blade slit runs through the bandleader’s name. Police have underlined the blank signature.',
    ),
    flag(p),
    'The bandleader’s name has been struck off the programme.',
  );
  const deny = '“A name without a knife is gossip. A knife without the man’s alias is cutlery.”';
  ask(cop, 'suspects', '“The drummer owes money. The pianist carries a blade. Or a hired man, under an alias.”', {
    topic: ['suspects', 'murder'],
  });
  ask(cop, 'the knife man’s alias', '“' + s.lead + '”', { topic: ['knife', 'alias', 'hired man'] });
  ask(cop, 'drummer', '“His debt’s to the dentist. The man plays with his mouth shut.”');
  ask(cop, 'pianist', '“A penknife for cutting reeds. Doubles on clarinet.”');
  rule('give', cop.id, '“Same paper as the last two. Now, what alias?”', { with: 'knife', then: [set('proof')] });
  const free = ['any', not(flag('chase')), ['since', 'chase', 180]];
  rule('tell', cop.id, '“I’m still checking your last lead.”', {
    say: [[s.key], ['drummer'], ['pianist']],
    if: not(free),
    deny,
  });
  rule('tell', cop.id, '“Waiting behind the bandstand, is he? I’ll take the first dance.”', {
    say: [[s.key]],
    if: all(flag('proof'), free, ['before', at]),
    then: [set(p), set('arrest')],
    deny,
    once: true,
  });
  rule('tell', cop.id, '“I’ll have to check that. Give me three hours.”', {
    say: [['drummer'], ['pianist']],
    if: all(free, not(flag(p))),
    then: [set('chase')],
    once: true,
  });
  rule('talk', cop.id, '“Busy with your lead. Three hours, I said.”', { if: not(free) });
  rule('talk', cop.id, '“We have our man. Go and enjoy the music.”', { if: flag('arrest') });
  rule('talk', cop.id, '“The dance is off. Whoever sent that knife is still at large.”', { if: flag(p) });
  jobs.push([
    [
      op(p, station, at, 3, ['give parcel knife to ' + officer, 'tell ' + officer + ' ' + s.key], {
        with: 'knife',
        spend: 'knife',
      }),
    ],
  ]);
  hazard(t, 'The band plays on for eight bars without a conductor.');
  return t;
}

export function night(c, kind, n, at) {
  const { w, v, incident, hazard, local, fixture, rule, site, item, secret, op, jobs, use, ask, signal } = c;
  const p = kind === 'cart' ? 'livery' : kind,
    who = first(n),
    hour = around(at);
  const make = (title, cause, blurb) => incident(kind, [n], p, at, title, cause, blurb);
  if (kind === 'cart') {
    const t = make(
      'Downhill all the way',
      'Run over by a driverless mail cart.',
      'The brake handle is locked in the harness room.',
    );
    const s = secret(t, 'harness combination', 'number');
    const place = site(p);
    item(
      place,
      'handle',
      'brake handle',
      v(
        'A boot print on the brass grip.',
        'A detachable lever, polished by a hundred palms.',
        'A hefty bar with a notched end.',
      ),
    );
    local(
      t,
      n,
      'post carrier',
      'weighing parcels',
      'Mail goes about ' + hour + ' tonight. Our brake’s gone already.',
      'I’ll take the long way down.',
      635,
    );
    c.trace(n, 'the harness rack', place);
    const rack = fixture(
      place,
      'rack',
      'harness rack',
      v(
        'A four-wheel lock secures a brass handle. ',
        'A lever behind four numbered dials. ',
        'A brass grip under a combination lock. ',
      ) + s.lead,
      flag('rack'),
      'The handle clip hangs open.',
    );
    const chained=c.r.int(2)===0;
    if(chained){
      w.items.at(-1).if=flag('rack');
      w.items.at(-1).custody='locked';
    }else{
      rack.desc.at(-1).text='Four wheels on the brake release. '+s.lead;
      rack.desc[0].text='The brake cable is free.';
      c.trace(n,'the missing handle',place);
    }
    fixture(
      p,
      'wagon',
      'mail cart',
      v(
        'The brake spindle has no handle. The slope is slight.',
        'The shaft ends in an empty socket. Chocks hold the wheels for now.',
        'A bare pin where the brake lever ought to sit. The cart rocks.',
      ),
      flag(kind),
      'Brake on. Mail aboard.',
    );
    rule('enter', 'rack', chained?'The clip springs back. The handle drops to the floor.':'The cable lock slips free.', {
      code: s.key,
      then: [set('rack')],
    });
    const brake = use(t, 'wagon', 'mail cart', 30, 'You fit the handle and wind on the brake. The cart rocks once.', {
      tool: 'handle',
      consume: true,
      deny: 'The cable lock on the harness rack must be free.',check:flag('rack'),needs:['rack'],
    });
    jobs.push([[op('rack', place, at - 30, 2, ['enter ' + s.key + ' on harness rack']), brake]]);
  } else if (kind === 'heart') {
    const t = make(
      'House call',
      'Heart failure while the doctor answered a false summons.',
      'Two calls and only one bicycle.',
    );
    const s = secret(t, 'doctor’s cancellation word');
    const cut = at - 95;
    local(
      t,
      n,
      'librarian',
      'rubbing a left arm',
      'Just a stitch. I wish the doctor didn’t leave around ' + around(cut) + ' every evening.',
      'The doctor says the books can wait.',
      615,
    );
    ask(n, 'the cancellation word', '“' + s.lead + '”');
    fixture(
      p,
      'phone',
      'exchange telephone',
      v(
        'An evening summons to a house pulled down in March. A letter dial for cancellations.',
        'A phantom address on the call slip. Cancellation by password only.',
        'A call to an empty lot. The dial takes a word to cancel a booking.',
      ),
      flag(kind),
      'The doctor’s bicycle is propped outside.',
    );
    rule('enter', 'phone', 'The operator tears up the summons. “I can put you through when the evening lamp lights.”', {
      code: s.key,
      if: ['before', cut],
      then: [set('cancelled')],
      deny: 'The doctor has gone.',
    });
    signal('evening', p, cut, 'The switchboard lamp lights. ' + who + ' drops a book and grips the desk.');
    const call = use(
      t,
      'phone',
      'exchange telephone',
      16,
      'The operator gets through on the third try. You hear a bicycle bell.',
      {
        from: cut,
        needs: ['cancelled'],
        check: flag('cancelled'),
        deny: 'The ordinary line only opens for evening surgery, if the doctor is free.',
      },
    );
    jobs.push([[op('cancelled', p, cut, 2, ['enter ' + s.key + ' on exchange telephone']), call]]);
  } else {
    const t = make(
      'A quarter ton of bronze',
      'The bell tore loose on the first stroke.',
      'An unpaid bell ringer and a cracked yoke.',
    );
    const s = secret(t, 'relief ringer’s surname'),
      from = at - 140;
    local(
      t,
      n,
      'bell ringer',
      'splicing rope',
      'I’m due relief around ' + around(from) + ' tonight. I need the surname for my book.',
      'I can still hear it ringing in my sleep.',
      615,
    );
    ask(n, 'the relief ringer', '“' + s.lead + '”', { topic: ['relief', 'surname'] });
    fixture(
      p,
      'rope',
      'bell rope',
      v(
        'A crack runs across the yoke. Two loops for lowering.',
        'Bronze dust on the floor. The lowering rope has two grips.',
        'The beam is splitting. A man alone couldn’t lower that weight.',
      ),
      flag(kind),
      'The bell rests on a sack of sand.',
    );
    signal('relief', p, from, '“Time to sign off!” ' + who + ' opens the relief book.');
    rule('tell', n.id, '“I’ll give you a hand lowering it.” One loop of rope is free.', {
      say: [[s.key]],
      if: windowOf(from, at),
      deny: '“I need a surname when the relief book opens.”',
      then: [set('relief')],
    });
    const lower = use(t, 'rope', 'bell rope', 39, 'The yoke splits just as the bell reaches the floor.', {
      check: flag('relief'),
      deny: 'The ringer needs to sign off to help.',
    });
    jobs.push([[op(kind, p, at, 41, ['tell ' + who + ' ' + s.key, ...lower.commands], { from })]]);
  }
  hazard(
    w.tragedies.at(-1),
    {
      cart: 'A wheel clips the kerb. The mail scatters.',
      heart: 'An open book falls face down on the rug.',
      bell: 'One flat note. The stairwell fills with dust.',
    }[kind],
  );
}

export function dam(c, pair, speakers, at) {
  const { r, v, incident, hazard, local, fixture, rule, site, item, decoy, secret, op, jobs, use, ask } = c;
  const [shape, wrong] = r.shuffle(['triangular', 'five-sided', 'slotted']);
  const [arm, spare] = r.shuffle(['long', 'short']);
  const t = incident(
    'dam',
    pair,
    'dam',
    at,
    'High water',
    'Drowned when the dam gave way.',
    'Two seals on one overflow gate.',
  );
  const from = at - 180;
  local(
    t,
    pair[0],
    'lock keeper',
    'measuring the rise',
    'Two seals. Different numbers. That was my idea, I’m sorry to say.',
    'It’s falling. Look at the ladder.',
    660,
  );
  local(
    t,
    pair[1],
    'surveyor',
    'checking a plumb line',
    'High mark around ' + around(from) + ' tonight. An hour’s winding, easily.',
    'I’d better revise the flood line.',
    620,
  );
  const where = item(
    site('dam'),
    'crank',
    arm + ' crank',
    v('A heavy arm with a ', 'Polished steel on an iron arm. A ', 'It takes both hands to turn. A ') + shape + ' shank.',
  );
  decoy(site('dam', where), 'sluicecrank', spare + ' crank', 'An iron arm with a ' + wrong + ' shank. Somebody’s initials on the grip.');
  rule('use', 'overflow', 'The ' + wrong + ' shank turns and the gate doesn’t. Half an hour, and some skin.', {
    with: 'sluicecrank',
    mins: 30,
    if: not(flag('dam')),
    deny: 'The gate’s already up.',
  });
  c.trace(pair[1], 'the crank', where);
  const codes = ['upper', 'lower'].map((side, i) => {
    const s = secret(t, side + ' seal number', 'number', speakers[i]);
    ask(pair[i], 'the ' + side + ' seal', '“' + s.lead + '”');
    fixture(
      'dam',
      side,
      side + ' seal',
      v(
        'Four numbered wheels hold down a tab.',
        'A brass catch behind four digits.',
        'Four little dials under a glass cover.',
      ),
      flag(side),
      'The brass tab stands clear.',
    );
    rule('enter', side, 'A brass tab pops out.', { code: s.key, then: [set(side)] });
    return 'enter ' + s.key + ' on ' + side + ' seal';
  });
  fixture(
    'dam',
    'overflow',
    'overflow gate',
    v(
      'A ' + shape + ' socket behind two brass tabs.',
      'Two seals block the ' + shape + ' winding shaft.',
      'The winding hole is ' + shape + '. Two catches cross it.',
    ),
    flag('dam'),
    'The lake falls an inch at a time.',
  );
  c.signal('highmark', 'dam', from, 'Water laps over the red line. The spindle floats free.');
  const gate = use(t, 'overflow', 'overflow gate', 58, 'The gate crawls up. A white river pours down the spillway.', {
    from,
    tool: 'crank',
    check: all(flag('upper'), flag('lower')),
    deny: 'Both tabs must stand clear and the spindle float free.',
  });
  jobs.push([[op('dam', 'dam', at, 62, [...codes, ...gate.commands], { from, with: 'crank' })]]);
  hazard(t, 'The concrete bows. For one moment the lake stands upright.', null, 'A low roar rises from the dam.');
}
