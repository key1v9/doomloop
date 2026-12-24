// Hand-written reference world. Shows every idiom the generator should use:
// a knowledge lock (secret), an item lock, evidence on a body, and a second-order tragedy.
export const demo = {
  v: 1, id: 'demo-0', tier: 'demo', seed: 0, town: 'Hollowmere', start: 360, end: 1440, carry: 4, startPlace: 'inn', loops: 4, turns: 12, notebook: 1200,
  places: [
    { id: 'inn', name: 'the Drowned Bell Inn', kind: 'inn', x: 30, y: 55, desc: 'Low beams, a cold hearth, a clock that runs true.' },
    { id: 'square', name: 'Market Square', kind: 'square', x: 50, y: 50, desc: 'Wet cobbles around a dry fountain.' },
    { id: 'bridge', name: 'the Footbridge', kind: 'bridge', x: 72, y: 60, desc: 'Rope and old planks over fast grey water.' },
    { id: 'smithy', name: 'the Smithy', kind: 'smithy', x: 55, y: 25, desc: 'Heat and hammer-ring.' },
  ],
  roads: [{ a: 'inn', b: 'square', min: 6 }, { a: 'square', b: 'bridge', min: 9 }, { a: 'square', b: 'smithy', min: 7 }],
  npcs: [
    { id: 'mira', name: 'Mira Voss', role: 'baker', look: 'Flour to the elbows, humming.', itin: [{ t: 360, place: 'square', doing: 'setting out loaves' }, { t: 831, place: 'bridge', doing: 'crossing with a basket' }],
      lines: [{ if: ['flag', 'mira_warned'], text: '"I will keep to the square today. Bless you."' }, { text: '"Loaves are warm. I take a basket over the footbridge at two, same as ever."' }] },
    { id: 'otto', name: 'Otto Brandt', role: 'smith', look: 'Forearms like fence posts. A letter sticks out of his apron.', itin: [{ t: 360, place: 'smithy', doing: 'working the bellows' }, { t: 1080, place: 'inn', doing: 'drinking alone' }],
      lines: [{ if: ['dead', 'mira'], text: '"She used to call me Heron, as a boy. Nobody else ever did."' }, { text: '"Busy."' }] },
  ],
  items: [
    { id: 'plank', name: 'an oak plank', aliases: ['plank'], desc: 'Sound and heavy.', at: 'place:smithy', guard: 'otto' },
    { id: 'lantern', name: 'a storm lantern', desc: 'Full of oil.', at: 'place:inn' },
  ],
  fixtures: [{ id: 'boards', name: 'the middle boards', aliases: ['planks', 'boards'], place: 'bridge', desc: [{ if: ['flag', 'bridge_fixed'], text: 'New oak, solid.' }, { text: 'Two boards are black with rot. They will not hold a person.' }] }],
  rules: [
    { id: 'ask_mira_bridge', verb: 'ask', on: 'mira', topic: ['bridge', 'footbridge'], hint: 'the footbridge', text: '"It creaks. It has always creaked."' },
    { id: 'tell_mira', verb: 'tell', on: 'mira', say: [['heron']], if: ['alive', 'mira'], deny: 'Mira laughs. "Strangers and their omens. My brother has a name only I use. Bring me that, and I will listen."', text: 'Mira goes still. "Who told you that name?" She sets the basket down.', then: [['set', 'mira_warned'], ['route', 'mira', [{ t: 360, place: 'square', doing: 'minding the stall, pale' }]]] },
    { id: 'give_loan', verb: 'ask', on: 'otto', topic: ['plank', 'oak'], if: ['has', 'place:smithy', 'plank'], text: '"Take it, if it keeps you quiet." He tosses you the plank.', then: [['move', 'plank', 'player']] },
    { id: 'fix_bridge', verb: 'use', on: 'boards', with: 'plank', mins: 10, if: ['not', ['flag', 'bridge_fell']], text: 'You wedge the plank in tight. It holds.', then: [['set', 'bridge_fixed'], ['move', 'plank', 'gone']] },
  ],
  events: [
    { id: 'fall', from: 840, to: 860, place: 'bridge', if: ['all', ['at', 'mira', 'bridge'], ['not', ['flag', 'bridge_fixed']]], say: 'The boards give. Mira is gone before she can shout.', heard: 'Far off, wood cracks.', then: [['set', 'bridge_fell'], ['kill', 'mira', 'Drowned when the footbridge gave way.']] },
    { id: 'otto_debt', from: 1200, place: 'inn', if: ['all', ['alive', 'mira'], ['alive', 'otto'], ['not', ['flag', 'mira_warned']]], say: 'Otto raises a glass to his sister, and the glass is wrong.', then: [['kill', 'otto', 'Poisoned at the inn, from a bottle meant for his sister.']] },
  ],
  souls: ['mira'],
  secrets: [{ id: 's_heron', key: 'heron', about: "Otto's childhood name; proof for Mira", tragedy: 'fall' }],
  tragedies: [
    { id: 'fall', tpl: 'footbridge', title: 'The Footbridge', victims: ['mira'], at: 840, place: 'bridge', cause: 'Drowned', secrets: ['s_heron'], blurb: 'Rotten boards, a full basket.', solved: ['alive', 'mira'] },
    { id: 'poison', tpl: 'poison', title: 'The Wrong Glass', victims: ['otto'], at: 1200, place: 'inn', cause: 'Poisoned', secrets: [], blurb: 'Only happens if Mira lives and nobody warned her.', secondOrder: true, solved: ['alive', 'otto'] },
  ],
  solution: { commands: ['go square', 'tell Mira heron'], saved: 1 },
};
