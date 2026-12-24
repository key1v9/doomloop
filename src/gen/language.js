import { flag, not, all } from './build.js';

// Vocabulary on the signs and in the dialogue is also game vocabulary. The parser takes an exact alias
// first, then a word inside one, then an alias inside what was typed. So one plain noun is enough for
// “the red handle”, and a tool keeps its own noun even where a machine mentions it.
const nouns = {
  flue: 'grate bolts chimney nest oven twigs straw feather nuts paper smoke',
  hinge: 'span deck plate hole socket nut washer tag',
  stop: 'tooth teeth pawl screw nut cage guides cable tag',
  meter: 'gauge coupling union pipe nut cupboard leak hiss smell',
  window: 'paint sash vent curtains bead',
  governor: 'post winding_post winding_nut spring spindle lever release handkerchief rollers sluice',
  notice: 'roster hive hives queen note initials list margin requisition honey',
  winch: 'drum spindle ratchet adjuster grip line rope hose nut propeller boots tag',
  tray: 'tonic bottle blue_bottle seal stamp label indent felt ring circular',
  pistols: 'letter challenge pistols signature stationery tracing ink blot',
  tube: 'mouthpiece keys terrier rim tail',
  latch: 'door catch plate kennel',
  card: 'slit receipt request signature pencil',
  rack: 'clip lock cable dials wheels',
  wagon: 'cart brake shaft spindle socket wheels chocks pin mail',
  phone: 'phone switchboard lamp slip dial summons booking bicycle',
  rope: 'yoke beam loops grips bronze dust crack sand',
  overflow: 'gate socket shaft winding_hole spindle tabs catches',
  upper: 'dial dials wheels tab upper_seal_number',
  lower: 'dial dials wheels tab lower_seal_number',
  plug: 'earth earth_wire pin pins strand screw connection projector wires',
  capstan: 'guide drum rope glove line nut',
  blinkers: 'mare horse cups strap buckle harness bridle',
  bonnet: 'mare horse ears sleeves felt ties lining harness',
  alarm: 'red_handle cord glass licence notice tongue bell',
  vault: 'heater film cans shutoff door shelves',
  lamp: 'lantern lens strip keys gangway bulb alphabet dial',
  driver: 'tool council_tools council_kit', misfit: 'tool council_tools council_kit',
  bolt: 'spare', wrongbolt: 'spare', knife: 'blade parcel ticket programme wrapping',
  ampoule: 'kit needle injection vial', sedative: 'kit needle injection vial',
  veil: 'hood mesh netting', wire: 'wire pass berth', handle: 'brass_grip grip lever bar brass_handle',
  crank: 'gate_crank arm shank', sluicecrank: 'gate_crank arm shank', saline: 'brine bottle salt_water',
  tools: 'sheet ledger', rota: 'roster',
};
/** Scenery: worth a glance and a short answer, never a “You see no…”. */
const decor = {
  inn: 'rail hooks coats hats', square: 'screen stalls potatoes', pier: 'plank boat lake', bakery: 'loaves rye caraway coal',
  lift: 'oats sacks', tonic: 'blue_bottles bottles water', duel: 'elk medal eyes', dog: 'ice barrow track', gas: 'trousers landlady',
  mill: 'paper water news', bee: 'trees wall bees', dive: 'helmet peg', murder: 'mirror bandstand tables', heart: 'bookshelves books',
  livery: 'horses pump', bell: 'stairs steps', dam: 'line ladder water rung', post: 'trumpet telegrams', laundry: 'sheets socks',
  school: 'wickets crowd wall', chapel: 'roof slot collection_box', market: 'chairs', station: 'timetable cat glass',
};
const shrugs = [
  'It is exactly what it looks like.',
  'Nothing there for you.',
  'It was here before you and it isn’t curious.',
  'You look it over. It has nothing to add.',
  'Part of the furniture.',
];
/** What people do with the rest of a day they were not going to have. */
const reprieve = {
  bakery: 'dusting off the oven', bridge: 'leaning on the new bolt', lift: 'marking sacks without looking up',
  gas: 'sleeping with the window open', mill: 'counting fingers', tonic: 'sucking a peppermint', duel: 'oiling a foil',
  dog: 'drying a terrier', murder: 'tuning a banjo', cart: 'loading the mail', heart: 'waiting for the doctor',
  bell: 'sitting on a sandbag', dam: 'watching the water fall', cinema: 'testing a bulb', ferry: 'admiring a straight rope',
  dive: 'drying off', bee: 'breathing easily', brigade: 'leading a quiet mare', packet: 'playing patience on a trunk', nitrate: 'fanning a can of film',
};

const words = (s = '') => s.split(' ').filter(Boolean).map((x) => x.replace(/_/g, ' '));

export function language(c) {
  const { w, r } = c;
  for (const o of [...w.items, ...w.fixtures]) {
    const names = [...words(nouns[o.id]), o.name.split(' ').at(-1)];
    if (o.id.startsWith('pin_')) names.push('pin', 'wheels', 'figures', o.name.replace(' dial', ' number'));
    if (o.open) names.push(o.name + ' lock', o.name + ' combination', 'lock', 'dials', 'wheels', 'lid');
    if (o.id.startsWith('lock')) names.push('paper', 'note');
    if (o.id.startsWith('report')) names.push('carbon', 'pages', 'book');
    o.aliases = [...new Set([...(o.aliases ?? []), ...names])];
  }
  for (const p of w.places) {
    p.aliases = words(decor[p.id]);
    c.rule('examine', p.id, r.pick(shrugs));
  }

  // The scene keeps up with what has been done to it.
  const status = (id, cond, text, priority = false) => {
    const f = w.fixtures.find((x) => x.id === id);
    if (f) f.desc.splice(priority ? 0 : 1, 0, { if: typeof cond === 'string' ? flag(cond) : cond, text });
  };
  status('winch', 'ratchet', 'The ratchet is firm. The drum is ready to turn by hand.');
  status('governor', 'mill', 'The release is back in its notch. The rollers keep an even pace.', true);
  status('phone', 'cancelled', 'The false call is crossed out. A lamp marks the evening surgery.');
  status('meter', 'gas', 'The gauge is steady. Clean air comes through the window.', true);
  status('card', 'arrest', 'A constable’s initials stand beside the bandleader’s name.', true);
  status('vault', 'door', 'The door stands open. A shutoff sits under the hot cans.');
  status('hinge', 'held', 'The keeper holds the new bolt from below. The nut still needs tightening.');
  status('tube', 'dog', 'The dog is safe inside the kennel.', true);
  status('rope', 'relief', 'The ringer has one end. The other hangs loose.');
  const gate = w.fixtures.find((f) => f.id === 'overflow');
  if (gate) status('overflow', all(flag('upper'), flag('lower')), 'Both tabs stand clear of a ' + /triangular|five-sided|slotted/.exec(gate.desc.at(-1).text)[0] + ' socket.');

  for (const t of w.tragedies)
    for (const x of [...w.rules, ...w.events])
      if (x.then?.some(([k, f]) => k === 'set' && f === t.id) && !x.then.some(([k]) => k === 'doing' || k === 'route'))
        x.then.push(...t.victims.map((id) => ['doing', id, reprieve[t.tpl]]));
  // Somebody saved before they clock in turns up already relieved, or notices once they have sat down.
  for (const t of w.tragedies)
    for (const id of t.victims) {
      const n = w.npcs.find((x) => x.id === id);
      const relieved = { place: t.place, doing: reprieve[t.tpl], if: flag(t.id) };
      n.itin = n.itin
        .flatMap((e, i) => (i && e.place === t.place ? [{ ...relieved, t: e.t }, { ...e, if: not(flag(t.id)) }, { ...relieved, t: e.t + 60 }] : [e]))
        .sort((a, b) => a.t - b.t);
    }
  const mare = w.events.find((e) => e.id === 'flags');
  if (mare) mare.if = all(mare.if, not(flag('brigade')));
}
