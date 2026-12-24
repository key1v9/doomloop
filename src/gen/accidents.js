import { hhmm } from '../engine/engine.js';
import { flag, set, first, all, not, gone, windowOf } from './build.js';
import { around } from './conversation.js';

// The same square tool fits several otherwise unrelated jobs.
export function accident(c, kind, n, at, early) {
  const { r, v, w, incident, site, fixture, item, decoy, rule, local, hazard, jobs, use, op, signal } = c;
  const p = kind,
    who = first(n),
    hour = around(at),
    tool = 'driver';
  const starts = early ? 0 : 490 + r.int(9) * 10;
  const from = early ? 0 : at - 185;
  const make = (title, cause, blurb) => incident(kind, [n], p, at, title, cause, blurb);
  let t;
  if (!early && kind !== 'gas' && kind !== 'mill') {
    signal('workshop', p, from, '“Dinner whistle!” “Leave the tools out. The repair gang’s due.”');
    c.ask(n, 'the repair gang', '“They won’t let anyone work on it till the men break for lunch.”');
  }
  if (kind === 'bakery') {
    t = make(
      'The blocked flue',
      'Suffocated when the oven smoked back.',
      'A winter’s worth of nests over the rye oven.',
    );
    local(
      t,
      n,
      'baker',
      'scoring loaves',
      'First hot batch around ' + hour + '. That black line is new.',
      'That’s the first time I’ve seen the ceiling in weeks.',
      starts,
    );
    const f = fixture(
      p,
      'flue',
      'oven flue',
      v(
        'A feather sticks out of the grate. Two square nuts hold it shut.',
        'Smoke curls back under the grate. Square heads on both bolts.',
        'The grate is packed with straw. Its square bolts have rusted fast.',
      ),
      flag(kind),
      'A clean draw. The oven ticks.',
    );
    f.desc.splice(1, 0, { if: flag('loose'), text: 'The grate swings out. The nest is within reach.' });
    rule('use', 'flue', 'The grate swings free. A nest of twigs and receipt paper is just within reach.', {
      with: tool,
      if: windowOf(from, at),
      mins: 16,
      then: [set('loose')],
      once: true,
      deny: 'The oven crew have the grate barred for firing.',
    });
    const sweep = use(t, 'flue', 'oven flue', 22, 'A nest drops out intact. No eggs.', {
      from,
      check: flag('loose'),
      deny: 'The grate won’t lift against those bolts.',
    });
    jobs.push([[op(kind, p, at, 38, ['use spanner on oven flue', ...sweep.commands], { from, with: tool })]]);
    hazard(
      t,
      'Smoke rolls over the counter. ' + who + ' sinks out of sight.',
      null,
      'Someone is shouting for a ladder.',
    );
  } else if (kind === 'bridge') {
    t = make(
      'The last rivet',
      'Fell through the hinged span of the bridge.',
      'The iron deck has a loose hinge and a missing bolt.',
    );
    local(
      t,
      n,
      'toll keeper',
      'counting pennies',
      'I swing the bridge about ' + hour + '. Watch your feet.',
      'No daylight through that hinge now.',
      starts,
    );
    // Two spares in town. The keeper can only hold the one that bites.
    const [thread, other] = r.shuffle(['fine', 'coarse']);
    const cut = { fine: 'Threads as close as a comb.', coarse: 'A thread you could run a fingernail along.' };
    const source = item(
      site(p),
      'bolt',
      thread + '-threaded bolt',
      cut[thread] +
        v(' Bright steel with a loose square nut.', ' There’s a square nut on the end.', ' The square nut still turns.'),
    );
    decoy(site(p, source), 'wrongbolt', other + '-threaded bolt', cut[other] + ' Otherwise a perfectly good bolt.');
    c.trace(n, 'the spare', source);
    fixture(
      p,
      'hinge',
      'span hinge',
      v(
        'An empty bolt hole. The square nut would have to be tightened from this side.',
        'One pin short. The other hinge bolts have square nuts facing out.',
        'The span shivers. One bolt missing, a square socket in the plate.',
      ),
      flag(kind),
      'One bright bolt, tight against its washer.',
    ).desc.at(-1).text += ' The hole has a ' + thread + ' thread.';
    rule('give', n.id, '“Wrong thread. It’d hold until somebody stood on it.” The bolt comes straight back.', {
      with: 'wrongbolt',
      if: not(flag('held')),
      then: [['move', 'wrongbolt', 'player']],
    });
    rule('give', n.id, '“I’ve got the head. You’ll have to tighten the nut on the hinge.”', {
      with: 'bolt',
      then: [set('held')],
    });
    const fit = use(t, 'hinge', 'span hinge', 28, 'You try the deck. It gives half an inch and stops.', {
      tool,
      from,
      check: flag('held'),
      needs: ['held'],
      deny: 'No purchase unless the keeper has a bolt to hold underneath.',
    });
    const give = op('held', p, at - 28, 1, ['give ' + thread + '-threaded bolt to ' + who], { from, with: 'bolt', spend: 'bolt' });
    jobs.push([[give, fit]]);
    hazard(t, 'The deck tips. A cap comes up downstream.');
  } else if (kind === 'lift') {
    t = make('The goods cage', 'Crushed by a falling grain lift.', 'A cage with six tons of oats and no stop.');
    local(
      t,
      n,
      'weigher',
      'marking sacks',
      'I oil the guides around ' + hour + '. One day I’ll ask for danger money.',
      'Six tons overhead and I hardly mind now.',
      starts,
    );
    fixture(
      p,
      'stop',
      'lift stop',
      v(
        'The pawl barely catches. Someone has worried the square nut with pliers.',
        'A finger’s breadth of iron holds up six tons. The adjusting screw has a square head.',
        'The safety tooth slips. A square nut turns on its own with every jolt.',
      ),
      flag(kind),
      'The teeth mesh all the way down.',
    );
    jobs.push([
      [
        use(t, 'stop', 'lift stop', 42, 'You file down three teeth and reset the stop. The cage holds.', {
          tool,
          from,
          early: 'The crew won’t leave the guides till their lunch break.',
          deny: 'The cage bell rings with the filing unfinished.',
        }),
      ],
    ]);
    hazard(
      t,
      'The cable jumps. Six floors of iron come down at once.',
      null,
      'Somewhere a great weight hits the ground.',
    );
  } else if (kind === 'gas') {
    t = make('The penny meter', 'Coal gas leaked into the back bedroom.', 'A cracked union on a coin meter.');
    const cut = at - 45;
    local(
      t,
      n,
      'night porter',
      'yawning',
      'Gas comes on midmorning. I go up to bed about noon and bolt the meter cupboard.',
      'No more headaches, I hope.',
      starts,
    );
    n.itin.push({ t: cut, place: p, doing: 'asleep in the back room' });
    signal('pressure', p, from, '“Gas is on.” “Yes, I can smell it from here.”');
    fixture(
      p,
      'meter',
      'gas meter',
      v(
        'The pressure gauge rattles against a loose square coupling.',
        'The square union is split. Only line pressure will show where it leaks.',
        'A square nut sits crooked on the feed pipe. The room smells sweet.',
      ),
      flag('sealed'),
      'No hiss. The room still smells sweet.',
    );
    fixture(
      p,
      'window',
      'sash window',
      v(
        'Painted shut. The room has no other vent.',
        'A thick bead of paint seals the sash. Stale air presses on the glass.',
        'The only window sticks. No draught to speak of.',
      ),
      flag(kind),
      'Curtains swell in the draught.',
    );
    const seal = use(t, 'meter', 'gas meter', 32, 'The hiss stops. The smell in the room does not.', {
      tool,
      from,
      by: cut,
      id: 'sealed',
      early: 'The gauge reads zero. There’s no pressure to show the leak.',
      deny: 'A key turns in the cupboard lock. The porter has retired.',
    });
    const air = use(t, 'window', 'sash window', 14, 'A strip of paint tears away. The room fills with lake air.', {
      needs: ['sealed'],
      check: flag('sealed'),
      deny: 'No draught could keep up with the leak.',
    });
    jobs.push([[seal, air]]);
    hazard(t, 'The snoring stops. A coin drops in the meter.');
  } else {
    t = make(
      'The mill race',
      'Caught between the rollers when the sluice opened.',
      'A governor that sticks on the first run.',
    );
    const pull = at - 16;
    local(
      t,
      n,
      'mill hand',
      'threading paper',
      'Water comes on midmorning. First whistle just past noon.',
      'All ten fingers. I counted twice.',
      starts,
    );
    fixture(
      p,
      'governor',
      'sluice governor',
      v(
        'The governor spring hangs slack on a square spindle. A lever sticks out at shoulder height.',
        'The spring unwinds as fast as the water rises. The winding post is square.',
        'Slack spring, square winding nut. Somebody’s tied a handkerchief to the release.',
      ),
      flag('primed'),
      'The spring is taut. The release jumps under your palm.',
    );
    signal('millwater', p, from, '“Water’s up.” “We can wind the spring now.”');
    const prime = use(t, 'governor', 'sluice governor', 26, 'Spring set. The release will kick once, at the whistle.', {
      tool,
      from,
      by: pull,
      id: 'primed',
      early: 'Without the head of water the spring runs loose.',
      deny: 'The lever has already jumped.',
    });
    w.events.push({
      id: 'catch',
      place: p,
      from: pull,
      if: all(flag('primed'), ['playerAt', p]),
      then: [set(kind)],
      say: 'You catch the lever on the jump. The rollers ease.',
      miss: { say: 'A whistle. The release flies out of reach.' },
    });
    jobs.push([
      [prime, op(kind, p, pull + 2, 2, ['wait until ' + hhmm(pull + 2)], { stay: pull + 2, needs: ['primed'] })],
    ]);
    hazard(t, 'One sleeve runs straight into the rollers. Nobody can find the release.');
  }
  return t;
}

export function emergency(c, kind, n, at) {
  const { w, r, v, site, item, decoy, rule, local, incident, hazard, jobs, use, fixture } = c;
  const who = first(n),
    from = at - 72;
  if (kind === 'bee') {
    const t = incident(
      kind,
      [n],
      kind,
      at,
      'The first sting',
      'Throat closed after a bee sting.',
      'A second spring among the hives.',
    );
    if (c.r.int(2)){
      const source=item(site(kind),'veil','wire veil',v('Fine mesh. The drawstring still works.','A stiff brim and a curtain of black gauze.','A net hood with a patch under one ear.'));
      local(t,n,'beekeeper','sewing torn mesh','My last hood tore. I open the queen cell after lunch.','A bee walked right across my nose. On the outside.',580);
      c.trace(n,'the spare hood',source);
      fixture(kind,'notice','hive roster',v('The old hood is crossed off the list. The mesh is torn.','A smear of honey on a requisition for protective netting.','No spare mesh in stock. All hoods out for repair.'),flag(kind),'The new hood is signed for.');
      c.rule('give',n.id,'The drawstring pulls tight. The keeper tests it with one finger.',{with:'veil',if:['before',from],deny:'The hive is already open.',then:[set(kind),['doing',n.id,'working under mesh']]});
      c.signal('sting',kind,from,'A bee lands on exposed skin. '+who+' draws a thin breath.',['not',flag(kind)]);
      jobs.push([[c.op(kind,kind,from,1,['give wire veil to '+who],{with:'veil',spend:'veil',from:660})]]);
      hazard(t,'The bees go on working.');
      return;
    }
    // Two ampoules from one field kit. Only the doctor's note tells them apart.
    const [band, other] = r.shuffle(['red', 'green', 'white', 'blue']);
    const source = item(
      site(kind),
      'ampoule',
      band + '-banded ampoule',
      v(
        'Brown glass and a needle. The small print has rubbed off.',
        'Half of a doctor’s field kit. The stopper is intact.',
        'The glass snaps at the neck. The label went through the wash.',
      ),
    );
    decoy(site(kind, source), 'sedative', other + '-banded ampoule', 'Brown glass and a needle. Half of a doctor’s field kit.');
    rule('use', n.id, who + ' stops worrying and starts to nod off. The throat is no better.', {
      with: 'sedative',
      mins: 12,
      then: [gone('sedative')],
      deny: 'There’s no pulse.',
      if: ['before', at],
    });
    local(
      t,
      n,
      'beekeeper',
      'lifting hive lids',
      'Last spring one sting put me in bed for a week.',
      'That was my last spring in this trade.',
      610,
    );
    c.trace(n, 'the emergency kit', source);
    fixture(
      kind,
      'notice',
      'hive roster',
      v(
        'A doctor’s note in the margin. “At the first swelling, the ' + band + ' band. The other’s for nerves.”',
        'Beside the keeper’s initials someone has drawn a swollen neck and a ' + band + ' band.',
        'One entry in pencil. “Sting reaction. Injection, ' + band + ' band, once the throat swells.”',
      ),
      flag(kind),
      'The queen cell is shut again.',
    );
    w.events.push({
      id: 'sting',
      from,
      place: kind,
      say: who + ' puts a hand to a swelling throat.',
      then: [['doing', n.id, 'gasping after a sting']],
    });
    jobs.push([
      [
        use(t, n.id, who, 12, 'The wheeze thins, then stops. A full breath.', {
          tool: 'ampoule',
          consume: true,
          from,
          effects: [['doing', n.id, 'breathing easily']],
          early: 'There’s no swelling to treat.',
          deny: 'There’s no pulse.',
        }),
      ],
    ]);
    hazard(t, 'A little rattle of breath. The bees keep working.');
  } else {
    const t = incident(
      kind,
      [n],
      kind,
      at,
      'Three tugs',
      'Air line pinched on a submerged propeller.',
      'The diver’s rope and a line of bubbles.',
    );
    local(
      t,
      n,
      'hard-hat diver',
      'polishing the glass',
      'I go under after lunch. Better keep an eye on the line.',
      'The lake looks fine from this side of the glass.',
      570,
    );
    fixture(
      kind,
      'winch',
      'diving winch',
      v(
        'A loose ratchet on a square spindle. Half an hour’s hauling by hand, at least.',
        'The drum slips under load. Its square-headed adjuster has worked loose.',
        'A square nut wobbles on the ratchet. Once set, the drum turns by hand.',
      ),
      flag(kind),
      'A pair of lead boots drips on the boards.',
    );
    const prime = use(t, 'winch', 'diving winch', 18, 'The ratchet engages. The hand grip is steady now.', {
      tool: 'driver',
      id: 'ratchet',
      by: at - 36,
      deny: 'No time left to set the ratchet and haul a diver up.',
    });
    w.events.push({
      id: 'tugs',
      from,
      place: kind,
      say: 'The rope jerks once, twice, three times.',
      then: [['doing', n.id, 'underwater, pulling the line']],
    });
    const haul = use(t, 'winch', 'diving winch', 36, 'A brass dome breaks the water. Someone inside is singing.', {
      from,
      check: flag('ratchet'),
      needs: ['ratchet'],
      effects: [['doing', n.id, 'drying off']],
      deny: 'The ratchet needs to hold and the diver must signal first.',
    });
    jobs.push([[prime, haul]]);
    hazard(t, 'The last bubble bursts under the steps.');
  }
}
