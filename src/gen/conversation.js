// Local landmarks double as return addresses on council dockets. Each can
// be recognised in the room description, without knowing the street map.
const landmarks = {
  inn: 'by the brass rail',
  square: 'among the potato stalls',
  pier: 'by the mail boat',
  bakery: 'where they bake the rye',
  bridge: 'at the penny crossing',
  lift: 'under six floors of oats',
  tonic: 'behind the blue bottles',
  duel: 'beneath the stuffed elk',
  dog: 'by the ice barrows',
  gas: 'at the railway men’s lodgings',
  mill: 'where they pulp the papers',
  bee: 'among the apple trees',
  dive: 'by the brass diving helmet',
  murder: 'behind the bandstand',
  heart: 'between the bookshelves',
  livery: 'among the horses',
  bell: 'at the foot of the bell stairs',
  dam: 'by the high water ladder',
  post: 'under the tin trumpet',
  laundry: 'where they hang the sheets',
  station: 'by the station cat',
  school: 'beside the chalk wickets',
  chapel: 'under the iron chapel roof',
  market: 'in the hall of chairs',
};

export const mark = (p) => landmarks[p];
export const around = (t) =>
  [
    'midnight',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'noon',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
  ][Math.round(t / 60)];

// Conversation answers give a different piece of evidence from the scene.
export const topics = {
  bakery: [
    'the grate',
    'The sweep goes in by hand once the bolts are loose. Dirty pay.',
    'There’s a rookery in the chimney. A man could reach it through the grate.',
    'My father swept it barehanded. I’ve never seen such nails.',
  ],
  bridge: [
    'the missing bolt',
    'Pass me a spare and I can hold the head from underneath.',
    'It takes two. I’d have to hold the new bolt while someone turns the nut.',
    'I’ll take the bolt if you’ve got one. I can reach both sides.',
  ],
  lift: [
    'the cage',
    'It takes the best part of an hour to set that stop.',
    'There’s a good forty minutes’ work in that pawl.',
    'The last fellow spent most of an hour on his back under there.',
  ],
  gas: [
    'the back room',
    'I can’t get that sash up. Even with the gas off it hangs about.',
    'It’ll take more than shutting it off. The room’s full of the stuff.',
    'I wake with a headache. I’d like a little air once that leak’s stopped.',
  ],
  mill: [
    'the release',
    'A set spring’s no good without somebody here to catch it.',
    'The lever jumps at the first whistle. Someone has to be here to grab it.',
    'It takes two of us. I’m at the rollers when the lever kicks.',
  ],
  bee: [
    'the queen cell',
    'I open the queen cell near lunchtime. The old queen never likes it.',
    'I lift the lid after lunch. They’re bad-tempered just then.',
    'I leave the queen till lunch. Best to eat first.',
  ],
  dive: [
    'the signal',
    'Three tugs means haul me up. Two means more hose.',
    'Three pulls for trouble. Remember, I can’t shout through brass.',
    'If I pull three times I want to come up. Quickly.',
  ],
  tonic: [
    'the blue bottle',
    'The labels steam off. My mother once substituted salt water for the whole course.',
    'That blue glass hides a multitude of sins. Plain saline would look the same.',
    'My brother used to swap in salt water. Never did taste the difference.',
  ],
  duel: [
    'the boat',
    'I’d drop the whole business for a berth. They send a wire when check-in opens.',
    'A telegram about my berth would settle it. I can’t sail with a hole in me.',
    'Seven years waiting for a berth. A wire in time for boarding would change my plans.',
  ],
  dog: [
    'the kennel',
    'He’ll bolt again unless that catch holds.',
    'He came back once. Straight out again through the broken latch.',
    'That door swings both ways since he chewed the latch.',
  ],
  murder: [
    'the parcel',
    'The constable wants the actual blade, wrapping and all.',
    'The police won’t even open a file without the knife.',
    'I sent a drawing of the knife to the police. They sent it back.',
  ],
  heart: [
    'the false call',
    'He leaves on his evening round. When the switchboard lamp comes on I can ring for him.',
    'A bicycle for the whole district. If he goes on that call he’ll miss the evening surgery.',
    'The line’s for cancellations till the evening light comes on. Then they put calls through.',
  ],
  cart: [
    'the brake',
    'The handle comes off. They keep it with the harness now.',
    'The harness clerk clips the handle up like a prize fish.',
    'There’s a rack for harness. They think the handle belongs on it.',
  ],
  bell: [
    'the yoke',
    'It’d take two of us to lower it. Most of an hour, too.',
    'I can help lower it when I’m off duty. It’s heavy work.',
    'Two people could lower it by that rope. I can’t leave my post yet.',
  ],
  dam: [
    'the overflow',
    'The gate needs the full head of water. It’ll be dark by then.',
    'The high mark’s the thing. We won’t reach it till well after supper.',
    'A turn too early and the spindle strips. It has to reach that red line.',
  ],
  cinema: [
    'the plug',
    'The last time I touched it I could taste pennies.',
    'I’ve taken to wearing rubber shoes. In this heat.',
    'I touched the casing and my hair stood up. Saved me a comb.',
  ],
  ferry: [
    'the drum',
    'The rope rides up. It’s taken two gloves already.',
    'I can’t get at the guide unless the night boat’s booked.',
    'They only unlock the drum for a crossing. The guide’s off true.',
  ],
  brigade: [
    'the mare',
    'She’ll stand for anything if she can’t see the flags.',
    'Those leather cups keep her from seeing the flags. Stupid, really.',
    'It’s the flutter of the flags. She’s quiet as a mouse in blinkers.',
  ],
};

// The same mare in a town where the brigade rings instead of waving.
export const bellShy = [
  'She’ll stand for anything if she can’t hear the bell.',
  'It’s the clang that does it. You could wave a circus at her.',
  'It’s all in the ears with her. She’s quiet as a mouse till it rings.',
];

export function neighbourhood(c, witnesses, cop) {
  const { w, r, ask, v, fixture } = c;
  // Wire staff meet for breakfast and leave for three different counters.
  // Their late locations (including the scripted interviews) do not change.
  const staff = witnesses.map((n) => n.itin[0].place);
  const start = r.pick(w.places.map((p) => p.id).filter((p) => !staff.includes(p)));
  const shifts = r.shuffle([
    (p) => '“I take the evening slips ' + p + '. They still pay me by the word.”',
    (p) => '“The late dispatch finds me ' + p + '. They send a boy on a bicycle.”',
    (p) => '“The afternoon desk is ' + p + '. Desk’s a generous word for it.”',
  ]);
  for (const [i, n] of witnesses.entries()) {
    const work = n.itin[0];
    const depart = 406 + i * 15;
    work.t = depart;
    n.itin.unshift({
      t: w.start,
      place: start,
      doing: ['buttering toast', 'paying for breakfast', 'folding a paper'][i],
    });
    ask(n, 'the late wire', shifts[i](mark(work.place)));
  }
  fixture(
    'inn',
    'rota',
    'wire rota',
    witnesses.map((n, i) => n.name.split(' ')[0] + ', ' + n.role + ' — ' + mark(staff[i])).join('. ') + '.',
  );
  const reporter = witnesses.find((n) => n.role === 'reporter');
  const clerk = witnesses.find((n) => n.role === 'clerk');
  ask(clerk, 'the missing passenger', '“In on the morning boat. The paper still lists him missing.”');
  ask(
    reporter,
    'the night watch',
    '“The constable takes statements ' + mark(cop.itin[0].place) + '. I take notes outside.”',
  );
  const before = [
    v(
      '“Who’s paying?” “The council, if you write ‘meeting’ on the bill.”',
      '“Another cup?” “The council only pays for one meeting.”',
      '“Three breakfasts?” “Put it down as a conference.”',
    ),
    '“Where’s the constable today?” “Taking statements ' + mark(cop.itin[0].place) + '.”',
    v(
      '“Late wires again?” “Never a secret till after tea.”',
      '“We get the confidential wires with supper.” “Lucky us.”',
      '“Afternoon dispatches, as usual?” “If the line stays up.”',
    ),
  ];
  before.forEach((say, i) => w.events.push({ id: 'briefing' + i, place: start, from: 379 + i * 10, say }));
  // A second exchange, further down the street, rewards following a clerk.
  w.events.push({
    id: 'arrival',
    place: clerk.itin.at(-1).place,
    from: 516,
    say: '“Any word on the night passenger?” “He’s on the morning list. Cross him off.”',
  });
  w.events.push({
    id: 'afternoon',
    place: clerk.itin.at(-1).place,
    from: 850 + r.int(45),
    say: '“You found the missing man?” “He found us. He wants his photograph back.”',
  });
}
