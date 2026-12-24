// Mulberry32. All draws, including retries, come from the same stream.
export function random(seed) {
  // Hash the complete world ID so the sign and high digits of the seed matter.
  let x = 2166136261;
  for (const ch of seed) x = Math.imul(x ^ ch.charCodeAt(0), 16777619);
  function int(n) {
    let z = (x = (x + 0x6d2b79f5) >>> 0);
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return Math.floor((((z ^ (z >>> 14)) >>> 0) / 4294967296) * n);
  }
  function shuffle(a) {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
      const j = int(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  return { int, shuffle, pick: (a) => a[int(a.length)] };
}

export const locations = {
  inn: ['Anchor Inn', 'Six hooks for coats. Seven for hats. A brass rail for habitual guests.'],
  square: ['Market Square', 'A canvas cinema screen billows over the potato stalls.'],
  pier: ['Packet Pier', 'A plank walks up and down with the lake. Mail boat twice a week, weather permitting.'],
  bakery: ['Steam Bakery', 'Rye, caraway and a little soft coal. Half the loaves are spoken for.'],
  bridge: ['Toll Bridge', 'Two pennies across the cut. The return fare has just gone up.'],
  lift: ['Grain Exchange', 'A goods cage runs up six floors through a smell of warm oats.'],
  tonic: ['Apothecary', 'The blue bottles in the window hold tap water, for show. They sell the others.'],
  duel: ['Rifle Club', 'A stuffed elk wears last year’s medal. The eyes cost extra.'],
  dog: ['Ice House', 'A barrow track leads out onto the last of the shore ice.'],
  gas: ['Boarding House', 'The landlady takes in railway men and lets out trousers.'],
  mill: ['Paper Mill', 'Bits of yesterday’s news go round and round in grey water.'],
  bee: ['Orchard', 'Hives under bare apple trees. One sunny wall is alive with bees.'],
  dive: ['Boat Works', 'A brass diving helmet on a peg. The dry dock has never been dry.'],
  murder: ['Dance Hall', 'Tables for two. A mirror over the bandstand makes the band a sextet.'],
  heart: ['Reading Room', 'A warm room lined with bookshelves. Nobody expects you to buy a drink.'],
  livery: ['Livery', 'Four stalls and a new petrol pump. Nobody mentions it to the horses.'],
  bell: ['Clock Tower', 'Bell stairs polished hollow by three generations of late men.'],
  dam: ['East Dam', 'A high concrete lip. The water has reached the bottom rung of the ladder.'],
  post: ['Post Office', 'A tin trumpet takes telegrams upstairs. Replies come down on foot.'],
  laundry: ['Wash House', 'A tunnel of sheets snapping on the line. Socks cost extra in pairs.'],
  station: ['Railway Station', 'The timetable is behind glass. So is the station cat.'],
  school: ['School Yard', 'Chalk wickets on the wall. Somebody has drawn in a decent crowd.'],
  chapel: ['Tin Chapel', 'An iron roof and a collection box with a very narrow slot.'],
  market: ['Auction Rooms', 'A hall of other people’s chairs. The best ones face the door.'],
};

export const localNames = {
  bakery: ['Steam Bakery', 'Co-op Bakery', 'Railway Bakery'],
  bridge: ['Toll Bridge', 'Swing Bridge', 'Canal Bridge'],
  lift: ['Grain Exchange', 'Malt Warehouse', 'Oat Silo'],
  tonic: ['Apothecary', 'Dispensary', 'Mineral Pharmacy'],
  duel: ['Rifle Club', 'Shooting Lodge', 'Officers Club'],
  dog: ['Ice House', 'Ice Depot', 'Ice Sheds'],
  gas: ['Boarding House', 'Railway Lodgings', 'Temperance Hotel'],
  mill: ['Paper Mill', 'Pulp Works', 'Newsprint Mill'],
  bee: ['Orchard', 'Apiary', 'Apple Farm'],
  dive: ['Boat Works', 'Dry Dock', 'Repair Yard'],
  heart: ['Reading Room', 'Lending Library', 'Book Society'],
  livery: ['Livery', 'Coach House', 'Mail Stables'],
  bell: ['Clock Tower', 'Belfry', 'Abbey Tower'],
};

const names = [
  'Agnes Anton Ada',
  'Bruno Beata Bertil',
  'Clara Conrad Cyril',
  'Dora Dieter Dagmar',
  'Edith Emil Elsa',
  'Frida Felix Franz',
  'Gustav Greta Georg',
  'Hugo Hilda Hedwig',
  'Ida Ivan Irma',
  'Julius Johanna Jakob',
  'Klara Kurt Katja',
  'Lotte Ludwig Leon',
  'Marta Maxine Magnus',
  'Nils Nina Nikolai',
  'Otto Olga Oskar',
  'Petra Pavel Pieter',
  'Rosa Rudolf Renata',
  'Sven Selma Sigrid',
  'Tilda Theo Tobias',
  'Ursula Udo Ulrich',
  'Vera Viktor Verena',
  'Wilma Wilhelm Walther',
  'Yuri Yvette Yvonne',
  'Zita Zoltan Zofia',
];
const surnames = (
  'Ahlberg Arndt Asplund Behrens Bork Blom Dahl Dietrich Enger Eckert Falken Fehr ' +
  'Giese Gruber Havel Holm Jansen Jorgens Koenig Krall Lind Lund Malm Meier Nordin ' +
  'Olsen Ostby Petersen Pohl Ritter Rehn Sahl Schmidt Strand Thiel Ulmer Voss Vogt Weber ' +
  'Wolff Zell Zimmer Bauer Kovacs Rubin Kraus Nyberg Weiss Dvorak Berg Lundgren'
).split(' ');
const looks = [
  'A straw hat with a mourning band.', 'A fountain pen leaking into a top pocket.',
  'Carbolic soap and a hint of rum.', 'A new collar on an old coat.', 'A scar in the shape of a comma.',
  'A kerchief printed with flags.',
  'A gold tooth. A habit of checking it.',
  'Boots blacked right up to the split.',
  'A red thread tied round one finger.',
  'A wedding ring on a watch chain.',
  'A stiff collar gone limp on one side.',
  'Writes left-handed, in violet ink.',
  'Always looks a little surprised at the end of a cigarette.',
  'Two coats, both good.',
  'A railway timetable for a bookmark.',
  'Smells faintly of cloves.',
  'A tram ticket folded into eighths.',
  'Has darned the cuffs in quite the wrong green.',
  'Wears spectacles on a bootlace.',
  'A little silver fish for a tiepin.',
  'The elastic has gone in one sock.',
  'A sprig of dried lavender in a buttonhole.',
  'Half a pencil behind one ear.',
  'A creased photograph tucked into a cuff.',
];
const morning = [
  'The news is in. Nothing about us, thank goodness.', 'Kept a place in the queue for my sister. She’s still in bed.',
  'The kettle’s gone through the bottom again.', 'I get the crusts. A privilege of rank.', 'I miss working nights.',
  'A lovely day if it holds.',
  'Slept right through the milk train. First time in years.',
  'It was light at five. I looked twice.',
  'Have a mint. They’re stuck together, take two.',
  'You’re early. Or I am, which seems unlikely.',
  'Coffee? It’s mostly chicory this far up the line.',
  'Don’t lean on that. I’ve just had it painted.',
  'My youngest writes from the city. Sent a picture of a lift.',
  'Did you hear the geese come in last night?',
  'The barber’s put a penny on the price of a shave. I’m considering my position.',
  'My lodger plays the horn. That’s why I’m up.',
  'Paid off my bicycle today. Both wheels are mine.',
  'Wind’s off the lake. Hang your washing indoors.',
  'I brought two left gloves again.',
  'The paper’s a day late. I rather like yesterday.',
  'If you see a terrier in a red bow, the bow’s mine.',
  'That new bus has proper curtains. We’re becoming a city.',
  'Can you smell toast? I’ve been thinking about toast.',
  'My mother would have been eighty today. We’d have gone fishing.',
];
const evening = [
  'Eight hours on my feet. My boots will walk home alone.', 'The moon ought to be up by now.',
  'I’ll be lucky to catch the last boat.', 'I’ve missed the soup again.', 'I keep thinking it’s Friday.',
  'Still light in the windows. That’s something.',
  'I promised I’d be home before dark. Never said which dark.',
  'There’s a chair by the stove with my shape in it.',
  'I’ll walk back slowly. The house is awfully quiet.',
  'Only one light on across the water now.',
  'Last tram’s gone. There’s a saving.',
  'When the lake goes flat you can hear them laughing on the far bank.',
  'I still put out two cups at supper.',
  'No moon. Mind the kerbs.',
  'They’ve lit the lamps too early again.',
  'My little boy waits up. Pretends he hasn’t.',
  'I put a pie by. I’ll be lucky if it’s still there.',
  'Thursday used to be our night for cards.',
  'We get the wireless after nine, if the neighbours go to bed.',
  'It’s been a very long time since breakfast.',
  'There goes the last of the light.',
  'I keep meaning to buy a better lock.',
  'Tomorrow I’ll write that letter.',
  'Another day off the rent.',
];

export function cast(r, count) {
  const initials = r.shuffle(names),
    last = r.shuffle(surnames);
  const faces = r.shuffle(looks),
    early = r.shuffle(morning),
    late = r.shuffle(evening);
  return initials.slice(0, count).map((group) => {
    const first = r.pick(group.split(' '));
    return {
      id: first.toLowerCase(),
      name: first + ' ' + last.pop(),
      role: '',
      look: faces.pop(),
      itin: [],
      lines: [
        { if: ['before', 440], text: '“' + early.pop() + '”' },
        { if: ['after', 1120], text: '“' + late.pop() + '”' },
      ],
    };
  });
}

export function map(r, size, sites) {
  const cols = Math.ceil(size / 3);
  const ids = [...new Set(['inn', 'square', 'pier', ...sites])];
  const extra = r.shuffle(['post', 'laundry', 'station', 'school', 'chapel', 'market']);
  while (ids.length < size) ids.push(extra.pop());
  const shore = r.shuffle(ids.filter((id) => ['pier', 'dog', 'dive', 'dam'].includes(id)));
  const land = r.shuffle(ids.filter((id) => !shore.includes(id)));
  while (shore.length < cols) shore.push(land.pop());
  const slots = r.shuffle(Array.from({ length: cols * 2 }, (_, i) => i));
  const places = [...land, ...shore].map((id, i) => {
    const k = i < land.length ? slots.pop() : cols * 2 + i - land.length;
    const x = Math.round(9 + ((k % cols) * 82) / (cols - 1)) + r.int(7) - 3;
    const y = 13 + Math.floor(k / cols) * 34 + r.int(13) - 6;
    return {
      id,
      name: localNames[id] ? r.pick(localNames[id]) : locations[id][0],
      kind: id,
      x,
      y,
      desc: locations[id][1],
    };
  });
  // Gabriel graph: the empty diameter disk test keeps the spanning tree and avoids crossings.
  const dist = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  const roads = [];
  for (const a of places)
    for (const b of places) {
      if (a.id >= b.id || places.some((c) => c !== a && c !== b && dist(a, c) + dist(b, c) <= dist(a, b))) continue;
      roads.push({ a: a.id, b: b.id, min: Math.min(18, Math.round(Math.sqrt(dist(a, b)) * 0.39)) });
    }
  return {
    places,
    roads,
    town:
      r.pick(['Linden', 'Rosen', 'Elder', 'Wolfs', 'Birk', 'Alder', 'Hohen', 'Lang']) +
      r.pick(
        size === 9
          ? ['holt', 'ham', 'bank', 'ford', 'brook']
          : ['mere', 'wick', 'haven', 'feld', 'see', 'bruck', 'beck'],
      ),
  };
}
