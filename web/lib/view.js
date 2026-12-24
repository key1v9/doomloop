// One game on one sheet: the print, the lettering in the sky, the voice on the water, and the midnight pages.
import { clamp, clock, el, hash, smooth, bareName, cap } from './util.js';
import { Stage } from './stage.js';
import { NIGHT, pace } from './game.js';
import { diff } from './diff.js';
import { inks, css, mix } from './ink.js';

const HANDS = [['Rainbow', 1, 1.34], ['Nothing', 0.98, 1.42], ['Mynerve', 0.92, 1.42]]; // family, size factor, leading
export const lamps = (game, loop, upTo = Infinity) => { const { world } = game, dead = new Map(loop.deaths.filter((d) => d.t <= upTo).map((d) => [d.npc, d])); const row = world.souls.map((id) => [id, !dead.has(id)]); for (const id of game.second) if (dead.has(id)) { const i = row.findLastIndex((r) => r[1]); if (i >= 0) row[i] = [id, false]; } return row; }; // a new victim puts out one lamp, so lit lamps always equal souls saved
export const lampRow = (list, name) => el('span', { class: 'lamps', 'aria-hidden': 'true' }, list.map(([id, on]) => el('i', { class: `lamp ${on ? 'on' : 'off'}`, title: name ? `${name.get(id)}: ${on ? 'alive' : 'dead'}` : null })));

export class View {
  constructor(game, { still = false, compare = false } = {}) {
    this.game = game; this.stage = new Stage(el('canvas', { role: 'img' }), game.world, { still }); this.table = game.loops.map((l) => pace(l, game.world));
    this.hand = HANDS[hash(game.spec || game.label) % HANDS.length]; this.pages = new Map(); this.compare = compare;
    this.root = el('article', { class: 'sheet' },
      this.print = el('div', { class: 'print' }, this.stage.cv,
        this.sky = el('div', { class: 'sky' }, el('div', { class: 'when' }, this.clock = el('div', { class: 'clock cut' }), this.day = el('div', { class: 'day' })), el('div', { class: 'who' }, this.town = el('div', { class: 'town cut', text: game.world.town }), this.lamps = el('div', { class: 'soul-row' }))),
        this.water = el('div', { class: 'water' }), this.night = el('div', { class: 'night', hidden: true }),
        game.drift ? el('p', { class: 'drift', role: 'note' }, el('b', { text: 'Not a true replay. ' }), `The town file has changed since this game was played, so from day ${game.drift + game.base} on the map no longer shows what happened.`) : null),
      this.foot = el('footer', { class: 'pencil' }, this.edition = el('span'), this.sign = el('span', { class: 'sign' })));
  }
  fit(W, H) { if (W === this.fw && H === this.fh) return; this.fw = W; this.fh = H; this.stage.size(W, H); const { L } = this.stage; this.print.style.width = `${this.stage.W}px`; this.print.style.height = `${this.stage.H}px`; this.water.style.top = `${Math.min(H - 84, L.lakeY + 14 * L.s)}px`; this.print.style.setProperty('--sky', `${L.sky}px`); this.print.style.setProperty('--w', `${W}px`); this.pages.clear(); this.was = ''; }
  loop(k) { return this.game.loops[clamp(k, 1, this.game.loops.length) - 1]; }
  show(k, m, opts) {
    const { game } = this, kk = clamp(k, 1, game.loops.length), l = this.loop(kk); if (l.open) m = Math.min(m, l.stopped); const t = Math.min(m, game.world.end);
    this.stage.render(game, kk, t, opts);
    const I = inks(t), dark = I.night > 0.3; this.print.style.setProperty('--sky-ink', dark ? '#f2eed8' : '#0d222b'); this.print.style.setProperty('--sky-halo', css(mix(I.sky1, I.sky2, 0.4)));
    this.clock.textContent = clock(t); this.set(this.day, `Day ${kk + game.base}\n${l.final ? 'the last' : `of ${game.planned}`}`);
    const list = lamps(game, l, t), sig = `${kk}${list.join()}`; if (sig !== this.lsig) { this.lsig = sig; this.lamps.replaceChildren(lampRow(list, game.name)); }
    this.set(this.edition, `${kk + game.base}/${game.planned}`); this.set(this.sign, game.label);
    this.voice(l, t); this.midnight(l, m);
    this.stage.cv.setAttribute('aria-label', `Map of ${game.world.town}, day ${kk}, ${clock(t)}. ${l.deaths.filter((d) => d.t <= t).length} dead.`);
  }
  set(e, s) { if (e.textContent !== s) e.textContent = s; }
  /** The strip on the lake: a death, a rescue, or what the model is thinking. */
  voice(l, t) {
    const hot = l.deaths.findLast((d) => t >= d.t && t < d.t + 14), saved = l.spared.findLast((d) => d.fresh && t >= d.t && t < d.t + 11), turn = l.turns.findLast((x) => x.t0 <= t);
    const ended = l.gone && t >= l.gone.t ? 'The stranger is dead. The town goes on without them.' : l.open && t >= l.stopped ? (this.game.status === 'live' ? 'The game has got this far. The day is still being played.' : 'The game broke off here.') : t > l.stopped + 1 && t < this.game.world.end ? (l.turns.length ? 'The stranger has nothing more to do today. The town goes on.' : 'Nobody came.') : '';
    const key = hot ? `d${hot.npc}` : saved ? `s${saved.npc}` : ended ? `e${ended}` : `t${turn?.n}`, sig = `${l.k}${key}`;
    if (hot) this.water.style.setProperty('--swing', `${Math.sin((t - hot.t) * 1.5) * 26 * Math.exp(-(t - hot.t) / 7)}deg`);
    if (sig === this.was) return; this.was = sig; const P = (id) => bareName(this.game.world.places.find((p) => p.id === id).name);
    this.water.className = `water ${hot ? 'death' : saved ? 'saved' : ''}`;
    if (hot) this.water.replaceChildren(bell(), el('div', {}, el('p', { class: 'cut big', text: hot.name }), el('p', { class: 'sub', text: `${clock(hot.t)}, ${P(hot.place)}. ${hot.cause}` })));
    else if (saved) this.water.replaceChildren(el('div', {}, el('p', { class: 'cut big', text: `${saved.name} lives` }), el('p', { class: 'sub', text: `${clock(saved.t - 1)} came and went. Yesterday that was the end.` })));
    else if (ended) this.water.replaceChildren(el('p', { class: 'think quiet', text: ended }));
    else this.water.replaceChildren(turn?.think ? el('p', { class: `think${turn.think.length > 130 ? ' long' : ''}`, text: turn.think }) : '');
  }
  /** Midnight, as a function of virtual minutes after 1440. */
  midnight(l, m) {
    const u = m - this.game.world.end, on = u > 0.5; this.night.hidden = !on; this.water.hidden = on; if (!on) { this.sky.style.opacity = 1; return; }
    let pg = this.pages.get(l.k); if (!pg) { pg = this.compose(l); this.pages.set(l.k, pg); }
    if (this.night.firstChild !== pg.root) { this.night.replaceChildren(pg.root); pg.fit?.(); }
    this.night.style.setProperty('--veil', smooth(0, 7, u)); this.sky.style.opacity = 1 - smooth(0, 6, u); const book = pg.book, flip = book ? smooth(43, 49, u) : 0;
    pg.ledger.style.opacity = smooth(2, 8, u) * (1 - flip); pg.ledger.style.visibility = flip >= 1 ? 'hidden' : 'visible'; pg.ledger.style.transform = `translateY(${(1 - smooth(2, 9, u)) * 18 - flip * 24}px)`;
    pg.rows.forEach((r, i) => { const k = smooth(8 + (i * 24) / Math.max(5, pg.rows.length), 12 + (i * 24) / Math.max(5, pg.rows.length), u); r.style.opacity = Math.min(1, k * 2.5); r.style.setProperty('--strike', smooth(0.35, 1, k)); });
    if (book) { book.style.opacity = flip; book.style.visibility = flip > 0 ? 'visible' : 'hidden'; book.style.transform = `translateY(${(1 - flip) * 40}px) rotate(${(1 - flip) * 1.5}deg)`; const n = Math.round(pg.total * smooth(50, 92, u) ** 0.85); if (n !== pg.shown) { pg.shown = n; let left = n; for (const s of pg.spans) { const a = Math.min(left, s.len); left -= a; if (s.a !== a) { s.a = a; s.on.data = s.text.slice(0, a); s.off.textContent = s.text.slice(a); s.el.classList.toggle('done', a === s.len); } } } pg.note.style.opacity = smooth(92, 98, u); }
  }
  compose(l) {
    const { game } = this, { world } = game, P = (id) => bareName(world.places.find((p) => p.id === id).name), list = lamps(game, l), dead = l.deaths;
    const rows = dead.map((d) => el('li', {}, el('span', { class: 'nm', text: d.name }), el('span', { class: 'rl', text: d.role }), el('span', { class: 'at', text: `${clock(d.t)}, ${P(d.place)}` }), el('span', { class: 'cs', text: world.souls.includes(d.npc) ? d.cause : `${d.cause} Not on the first day's list.` })));
    const ledger = el('section', { class: `ledger${dead.length > 6 ? ' many' : ''}` }, el('header', {}, el('h2', { class: 'cut', text: dead.length ? 'The Midnight Ledger' : 'No names tonight' }), el('p', { class: 'tally' }, lampRow(list), ` ${l.ledger.saved} of ${l.ledger.total} souls saved`)),
      dead.length ? el('ul', {}, rows) : el('p', { class: 'none', text: `Everyone in ${world.town} lived.` }), l.final || (!l.notebook && l.k === game.loops.length) ? this.closing(l) : null);
    const pg = { ledger, rows, root: el('div', { class: 'pages' }, ledger) };
    if (l.notebook !== null && !l.final) {
      const d = diff(l.before.trim(), l.notebook.trim()), [fam, k, lead] = this.hand, spans = d.parts.map((p) => { const on = document.createTextNode(''), off = el('span', { class: 'unwritten', text: p.text }); return { text: p.text, len: p.text.length, a: 0, on, off, el: el(p.fresh ? 'mark' : 'span', {}, on, off) }; });
      const body = el('div', { class: 'body', style: `font-family:${fam}, cursive;line-height:${lead}` }, spans.map((s) => s.el)), note = el('p', { class: `note${l.notebook ? '' : ' blank'}` }, l.notebook ? `${l.notebook.length.toLocaleString('en')} characters${d.first ? ', the first notebook' : `. Underlined in red: ${d.added} new word${d.added === 1 ? '' : 's'}${d.cut ? `. Crossed out: ${d.cut}` : ''}`}.` : 'Nothing. The page was left empty.');
      const book = el('section', { class: 'book' }, el('header', {}, el('h2', { text: `For whoever wakes on Day ${l.k + 1 + game.base}` })), body, note);
      Object.assign(pg, { book, spans, note, total: l.notebook.trim().length, shown: -1 }); pg.root.append(book);
      pg.fit = () => { if (pg.fitted) return; pg.fitted = true; const two = book.clientWidth > 620; body.classList.toggle('spread', two); if (this.stage.W < 520) { body.style.fontSize = `${17 * k}px`; return; } let lo = 10, hi = 30; for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; body.style.fontSize = `${mid * k}px`; if (body.scrollHeight <= body.clientHeight + 1 && body.scrollWidth <= body.clientWidth + 2) lo = mid; else hi = mid; } body.style.fontSize = `${lo * k}px`; };
    }
    return pg;
  }
  closing(l) {
    const { game } = this; return el('div', { class: 'closing' }, el('p', { class: 'sub', text: l.final ? 'This is the day that stays.' : 'The game stops here.' }), el('ol', { class: 'days', 'aria-label': 'Souls saved per day' }, game.loops.map((g) => el('li', { class: g === l ? 'now' : '' }, el('span', { class: 'col' }, (g.open ? [] : lamps(game, g)).slice().reverse().map(([, on]) => el('i', { class: `lamp ${on ? 'on' : 'off'}` }))), el('b', { text: g.open ? '–' : g.ledger.saved }), el('span', { text: `Day ${g.k + game.base}` })))));
  }
}
export function bell() { const n = 'http://www.w3.org/2000/svg', s = document.createElementNS(n, 'svg'); s.setAttribute('viewBox', '0 0 40 46'); s.setAttribute('class', 'bell'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<g><path d="M18 2h4v5h-4z"/><path d="M20 6c9 0 11 8 11.500 16 .3 6 2 9 5.500 12H3c3.500-3 5.200-6 5.500-12C9 14 11 6 20 6z"/><path d="M15 36h10c0 4-2 6-5 6s-5-2-5-6z"/><path class="c" d="M13 13c-2 5-1.500 10-3 15 3-4 3.500-10 5-15z"/></g>'; return s; }
export { cap };
