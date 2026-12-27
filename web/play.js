// A person plays by the models' rules: same commands, same turns, same notebook, same forgetting.
import { Day, hhmm } from '../src/engine/engine.js';
import { morningMessage, nightMessage, parseReply, turnMessage, PROTOCOL_VERSION } from '../src/run/protocol.js';
import { bareName, clamp, el, shortNames } from './lib/util.js';
import { Stage } from './lib/stage.js';
import { Print } from './lib/print.js';
import { layout } from './lib/layout.js';
import { css, inks, mix } from './lib/ink.js';

const main = document.getElementById('main'), Q = new URLSearchParams(location.search), root = new URL('../', import.meta.url), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, isLocal = /^(?:127\.0\.0\.1|localhost)$/.test(location.hostname);
const get = async (p) => { const r = await fetch(new URL(p.replace(/^\/+/, ''), root), { cache: 'no-store' }); if (!r.ok) throw new Error(`${p} answered ${r.status}`); return r.json(); };
const getIndex = () => (isLocal ? get('api/index').catch(() => get('runs/index.json')) : get('runs/index.json')).catch(() => null);
const getReport = (id) => (isLocal ? get(`api/report?campaign=${encodeURIComponent(id)}`).catch(() => get(`runs/${encodeURIComponent(id)}/report.json`)) : get(`runs/${encodeURIComponent(id)}/report.json`)).catch(() => null);
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: play on without a save */ } } };
const FREE = { in: 0, cached: 0, out: 0, reasoning: 0, usd: 0 };

/** The day plus a memory of what the player has actually laid eyes on. Nothing else reaches the screen. */
class SeenDay extends Day {
  constructor(w) { super(w); this.been = new Set(); this.heardOf = new Set(); this.roadsSeen = new Set(); this.met = new Map(); this.opened = new Set(); this.topicsHeard = new Map(); this.observe(); }
  tick() { super.tick(); if (this.been) this.observe(); }
  observe() {
    const at = this.p.at; if (!at || this.playerDead || this.asleep) return; this.been.add(at);
    for (const r of this.w.roads) if (r.a === at || r.b === at) { const key = `${r.a}|${r.b}`; if (this.test(r.if)) { this.roadsSeen.add(key); this.heardOf.add(r.a === at ? r.b : r.a); } else this.roadsSeen.delete(key); }
    for (const [id, m] of this.met) if (m.place === at && this.npc.get(id).at !== at) this.met.set(id, { ...m, place: null });
    for (const n of this.people()) this.met.set(n.id, { place: at, t: this.now, alive: n.alive });
  }
  /** Remember what an answer printed: topics on offer, and which containers were looked into. */
  note(step) {
    for (const m of step.text.matchAll(/^\((\S+) could say more about: (.+)\)$/gm)) { const n = [...this.npc.values()].filter((x) => x.at === this.p.at && x.name.split(' ')[0] === m[1])[0]; if (n) this.topicsHeard.set(n.id, m[2].split('; ')); }
    if (/^(examine|x|inspect|read|search|open)\b/i.test(step.cmd) && step.ok) for (const f of this.fixtures()) if (step.text.toLowerCase().startsWith(f.name.toLowerCase())) this.opened.add(f.id);
  }
}

/** The map as remembered: drawn where you have been, pencilled where you have only heard. */
class MemoryStage extends Stage {
  draw(day) {
    const { c } = this; if (!this.L) return; this.print.known = day.been; this.print.knownRoads = day.roadsSeen; const t = clamp(day.now, 360, 1440), live = new Set(day.p.at ? [day.p.at] : []);
    const b = this.bank.getContext('2d'); b.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); b.clearRect(0, 0, this.W, this.H); this.print.paint(b, t, { live, boil: false }); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.cv.width, this.cv.height); c.drawImage(this.bank, 0, 0); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.I = inks(t); this.dark = this.I.night > 0.45; this.souls = new Set(); const { L, I } = this, s = L.s, size = Math.max(10.5, 14.5 * s);
    for (const a of L.A) if (day.heardOf.has(a.id) && !day.been.has(a.id)) { const nm = bareName(a.p.name); c.font = `400 ${size}px 'Caesar Dressing', sans-serif`; const w = c.measureText(nm).width + size * 1.1, x = clamp(a.x, w / 2 + 4, this.W - w / 2 - 4); c.fillStyle = css(mix(I.land, I.wall, 0.75), 0.94); c.fillRect(x - w / 2, a.y - size * 0.85, w, size * 1.6); c.setLineDash([5, 4]); c.strokeStyle = css([18, 35, 44]); c.lineWidth = 1.6; c.strokeRect(x - w / 2, a.y - size * 0.85, w, size * 1.6); c.setLineDash([]); c.fillStyle = css([18, 35, 44]); c.textAlign = 'center'; c.fillText(nm, x, a.y + size * 0.3); }
    this.signs(day.been); const slots = {}, crowd = [];
    for (const [id, m] of day.met) { if (!m.place) continue; const i = (slots[m.place] = (slots[m.place] ?? 0) + 1), a = L.P.get(m.place), o = L.slot(m.place, i), here = m.place === day.p.at; crowd.push({ kind: 'npc', n: day.npc.get(id), x: a.fx + o[0], y: a.fy + o[1], walk: null, dir: i % 2 ? -1 : 1, death: m.alive ? null : { t: 0 }, here, t: m.t }); }
    crowd.sort((a, z) => a.y - z.y); for (const q of crowd) { c.globalAlpha = q.here ? 1 : 0.5; if (q.here || q.death) this.person(q, 999); else this.faded(q); c.globalAlpha = 1; }
    const at = L.P.get(day.p.at ?? this.lastAt ?? day.w.startPlace); if (day.p.at) this.lastAt = day.p.at; const o = L.slot(at.id, 0); this.person({ kind: 'me', x: at.fx + o[0], y: at.fy + o[1], walk: null, dir: 1, fallen: day.playerDead });
    const ts = Math.max(10.5, 12.8 * s); for (const q of crowd) if (s > 0.5 || q.here) this.text(this.names.get(q.n.id) + (q.here || q.death ? '' : ` ${hhmm(q.t)}`), q.x, q.y + ts, ts, { alpha: q.here ? 1 : 0.85 }); this.crowd = crowd;
  }
  faded(q) { this.figure(q.x, q.y, 35 * this.L.s, { coat: this.I.wall2, skin: this.I.wall, key: mix(this.I.key, this.I.land, 0.45), hat: 0, alpha: 0.6 }); }
}

// ---------- title page ----------
async function title() {
  const idx = await getIndex(); let worlds = idx?.worlds ?? []; if (!worlds.length) worlds = (await Promise.all(['demo-0', 'hamlet-2612', 'village-2612', 'village-2613', 'town-2612', 'city-2612'].map((id) => get(`worlds/${id}.json`).then((w) => ({ id, tier: w.tier, loops: w.loops, turns: w.turns })).catch(() => null)))).filter(Boolean);
  if (Q.has('world') && !worlds.some((w) => w.id === Q.get('world'))) worlds.unshift({ id: Q.get('world'), tier: '' }); if (!worlds.length) worlds = [{ id: 'demo-0', tier: 'demo' }];
  const order = ['demo', 'hamlet', 'village', 'town', 'city']; worlds.sort((a, b) => order.indexOf(a.tier) - order.indexOf(b.tier) || (a.id < b.id ? -1 : 1)); const pick = Q.get('world') ?? worlds.find((w) => w.tier === 'hamlet')?.id ?? worlds[0].id, SAY = { demo: 'a tiny one, to learn the ropes', hamlet: 'a gentle start', village: 'what the models are scored on', town: 'big and cruel', city: 'fourteen souls, little margin' };
  const saves = worlds.map((w) => [w.id, store.get(`doomloop-play-${w.id}`)]).filter(([, s]) => s?.records?.length > 1 && !s.records.some((r) => r.type === 'end'));
  const form = el('form', { onsubmit: async (e) => { e.preventDefault(); const d = new FormData(form); await begin(d.get('world'), String(d.get('name')).trim() || 'stranger'); } }, el('fieldset', {}, el('legend', { text: 'Which town?' }), el('div', { class: 'towns' }, worlds.map((w) => el('label', {}, el('input', { type: 'radio', name: 'world', value: w.id, checked: w.id === pick }), el('b', { text: w.id }), el('span', { text: SAY[w.tier] ?? w.tier }))))), el('div', {}, el('label', { class: 'lbl', for: 'nm', text: 'Your name, for the record' }), el('input', { type: 'text', id: 'nm', name: 'name', maxlength: 32, value: store.get('doomloop-name') ?? '', autocomplete: 'nickname' })), el('button', { class: 'key', type: 'submit', text: 'Wake up' }), saves.map(([id, s]) => el('p', { class: 'saved' }, el('button', { type: 'button', class: 'key', text: `Carry on in ${id}, day ${s.records.filter((r) => r.type === 'night').length + 1}`, onclick: () => resume(id, s) }))));
  main.replaceChildren(el('div', { class: 'start' }, el('div', {}, el('h2', { class: 'cut', text: 'It is Thursday. It was Thursday yesterday.' }), el('p', { class: 'lede', text: 'You are a stranger in a lakeside town on the day it goes wrong. By midnight people are dead. Then it is six in the morning again and nobody remembers, including you.' }), el('p', { class: 'lede', text: 'Everything you see is taken away at midnight except one small notebook. Whoever wakes tomorrow has your face and your notes and nothing else. Only the last day counts.' }), el('p', { class: 'lede', text: 'These are the rules the models play by. No more turns, no bigger page.' })), form), scenery());
}

/** Dawn over a valley with no town in it yet. */
function scenery() {
  const cv = el('canvas', { class: 'valley', 'aria-hidden': 'true' }); requestAnimationFrame(() => { const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return; cv.width = W * 2; cv.height = H * 2; const c = cv.getContext('2d'); c.scale(2, 2); const p = new Print(layout({ id: 'nowhere', roads: [], places: [[12, 40], [50, 44], [88, 40]].map(([x, y], i) => ({ id: `p${i}`, name: '', kind: '', x, y })) }, W, H), { known: new Set() }); p.knownRoads = new Set(); p.paint(c, 392, { boil: false }); }); return cv;
}

// ---------- a game ----------
const G = {};
async function openWorld(id) { try { return await get(`worlds/${id}.json`); } catch (e) { if (id === 'demo-0') return (await import('../test/demo-world.js')).demo; throw e; } }
const sha = async (s) => (crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('') : null);
async function begin(id, name) {
  const w = await openWorld(id), slug = name.replace(/[\s,@]+/g, '-'); store.set('doomloop-name', name);
  Object.assign(G, { w, name, records: [{ type: 'header', v: 1, protocolVersion: PROTOCOL_VERSION, state: 'MORNING', worldId: w.id, worldHash: await sha(JSON.stringify(w)), tier: w.tier, seed: w.seed, model: { spec: `human:${slug}`, provider: 'human', model: slug, effort: null, label: slug }, config: { loops: w.loops, turns: w.turns, notebook: w.notebook }, startedAt: new Date().toISOString() }], draft: '', book: '' }); desk(); morning(1); }
async function resume(id, save) {
  const w = await openWorld(id); Object.assign(G, { w, name: save.name, records: save.records, draft: save.draft ?? '', book: save.records.findLast((r) => r.type === 'night')?.notebook ?? '' }); const loop = save.records.filter((r) => r.type === 'night').length + 1, turns = save.records.slice(save.records.findLastIndex((r) => r.type === 'night') + 1).filter((r) => r.type === 'turn'); desk(); morning(loop, turns);
}
const save = () => store.set(`doomloop-play-${G.w.id}`, { name: G.name, records: G.records, draft: G.ui.book.value });
function desk() {
  const w = G.w, ui = G.ui = {}; G.stage = new MemoryStage(el('canvas', { role: 'img', 'aria-label': 'Map of what you have seen today' }), w, { still: calm }); G.names = shortNames(w.npcs);
  main.replaceChildren(ui.game = el('div', { class: 'game' }, el('div', { class: 'left' }, ui.map = el('div', { class: 'map' }, G.stage.cv, ui.spots = el('div'), el('div', { class: 'sky' }, ui.clock = el('div', { class: 'clock cut' }), ui.day = el('div', { class: 'day' }))), el('section', { class: 'notebook', 'aria-labelledby': 'nb-h' }, el('header', {}, el('h2', { id: 'nb-h', text: 'Your notebook. The only thing that survives.' }), ui.count = el('output')), ui.book = el('textarea', { 'aria-labelledby': 'nb-h', spellcheck: 'false', placeholder: 'Names, hours, words that open things. Write for someone who knows nothing.', oninput: () => { count(); save(); } }))), ui.log = el('div', { class: 'log', role: 'log', 'aria-label': 'Today', tabindex: '0' }), ui.plan = el('form', { class: 'plan', onsubmit: (e) => { e.preventDefault(); G.night ? sleep() : turn(); } })));
  ui.book.value = G.draft || G.book; new ResizeObserver(() => paint()).observe(ui.map); count();
}
function count() { const n = Array.from(G.ui.book.value).length, max = G.w.notebook; G.ui.count.textContent = n > max ? `${n - max} characters too long, the end will be torn off` : `${n} of ${max} characters`; G.ui.count.className = n > max ? 'over' : ''; }
function morning(loop, replay = []) {
  const w = G.w; Object.assign(G, { loop, used: 0, night: false, open: null, last: null }); G.day = new SeenDay(w); G.obs = morningMessage(w, G.day, { loop, loops: w.loops, turns: w.turns, notebook: G.book }); G.ui.game.classList.remove('night');
  const fresh = new Day(w).intro(); G.ui.log.replaceChildren(el('div', { class: 'turn' }, el('div', { class: 're', text: fresh }))); for (const r of replay) step(r.commands, true); if (!G.night) controls(); paint();
}
function step(commands, silent) {
  const { w, day, ui } = G, t0 = day.now, r = day.run(commands), reply = `\`\`\`do\n${commands.join('\n')}\n\`\`\``; for (const s of r.steps) day.note(s); G.used++;
  if (!silent) G.records.push({ type: 'turn', loop: G.loop, turn: G.used, obs: G.obs, reply, think: '', commands, t0, t1: day.now, usage: FREE, ms: Math.round(performance.now() - (G.since ?? performance.now())), flags: [] }); G.since = performance.now(); G.last = r.text; G.obs = turnMessage(day, r.text, w.turns - G.used);
  ui.log.append(el('div', { class: 'turn' }, r.steps.map((s) => [el('div', { class: `do${s.ok ? '' : ' bad'}`, text: s.cmd }), el('div', { class: 're', text: s.text })]).flat(), r.halted ? el('p', { class: 'halt', text: r.halted }) : null));
  if (day.over || day.playerDead || G.used >= w.turns) midnight();
  if (!silent) save();
}
function turn() { const raw = G.ui.input.value.split('\n').map((l) => l.trim()).filter((l) => l && !/^(#|```|~~~)/.test(l)); const { commands } = parseReply(`\`\`\`do\n${raw.join('\n')}\n\`\`\``); if (!commands.length) { G.ui.input.focus(); return; } G.open = null; const from = G.ui.log.lastChild; step(commands); if (!G.night) controls(); G.ui.log.scrollTop = from.nextSibling.offsetTop - G.ui.log.offsetTop - 8; paint(); (G.night ? G.ui.book : G.ui.input)?.focus(); }
function midnight() {
  const { day, w, ui } = G, why = day.playerDead ? 'You are dead. The town goes on to midnight without you.' : !day.over ? 'That was your last turn. The town goes on to midnight without you.' : null; day.asleep = true; G.ledger = day.finish(); G.night = true; ui.game.classList.add('night');
  const place = (id) => bareName(w.places.find((p) => p.id === id).name), dead = G.ledger.dead; if (why) ui.log.append(el('p', { class: 'halt turn', text: why }));
  ui.log.append(el('div', { class: 'names' }, el('h3', { text: dead.length ? 'The Midnight Ledger' : 'No names tonight' }), dead.length ? el('ul', {}, dead.map((d) => el('li', {}, el('b', { text: d.name }), `${d.role[0].toUpperCase()}${d.role.slice(1)}. ${place(d.place)}, between ${hhmm(d.t - (d.t % 60))} and ${hhmm(d.t - (d.t % 60) + 60)}. ${d.cause}`))) : el('p', { text: `Everyone in ${w.town} lived.` })));
  const last = G.loop === w.loops; ui.plan.replaceChildren(el('div', { class: 'row' }, el('button', { class: 'key', type: 'submit', text: last ? 'See how it ends' : `Close your eyes. Day ${G.loop + 1}.` }), el('span', { class: 'left-t', text: last ? 'There is no notebook tonight. This is the day that stays.' : 'When you do, everything on this page is gone except the notebook.' }))); ui.input = null;
}
function sleep() {
  const { w } = G; if (G.loop === w.loops) return finale();
  const notebook = Array.from(G.ui.book.value.trim()).slice(0, w.notebook).join(''), raw = Array.from(G.ui.book.value.trim()).length; G.records.push({ type: 'night', loop: G.loop, ledger: G.ledger, obs: nightMessage(w, G.ledger, w.notebook, G.last), notebook, rawNotebookChars: raw, usage: FREE, ms: 0 }); G.book = notebook; G.ui.book.value = notebook; count(); save(); G.since = performance.now(); morning(G.loop + 1); G.ui.log.scrollTop = 0; G.ui.input.focus();
}

// ---------- composing a turn ----------
function add(line, caret = false) { const i = G.ui.input, v = i.value.replace(/\s+$/, ''); i.value = v ? `${v}\n${line}` : line; grow(); if (caret || matchMedia('(pointer: fine)').matches) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
function grow() { const i = G.ui.input; i.rows = clamp(i.value.split('\n').length, 2, 9); }
function controls() {
  const { ui, w } = G; ui.input = el('textarea', { rows: 2, 'aria-label': 'Your commands, one per line', placeholder: 'One command per line. Try: look', spellcheck: 'false', autocapitalize: 'none', oninput: grow, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); turn(); } } });
  ui.chips = el('div', { class: 'chips' }); ui.plan.replaceChildren(ui.chips, ui.input, el('div', { class: 'row' }, el('button', { class: 'key', type: 'submit', text: 'Do it' }), el('span', { class: 'left-t', text: `${w.turns - G.used} turn${w.turns - G.used === 1 ? '' : 's'} left today. One turn can hold many lines.` }), el('button', { type: 'button', class: 'link', text: 'All commands', onclick: help }), el('button', { type: 'button', class: 'link', text: 'Change town', onclick: title }))); chips();
}
function chips() {
  const { ui, day } = G, chip = (text, on, cls = '', extra = {}) => el('button', { type: 'button', class: `chip ${cls}`, text, onclick: on, ...extra }), people = day.people(), fx = day.fixtures(), items = [...day.itemsAt(`place:${day.p.at}`), ...fx.filter((f) => day.opened.has(f.id) && day.test(f.open)).flatMap((f) => day.itemsAt(`fix:${f.id}`))], pack = day.pack(), out = [];
  const toggle = (id) => () => { G.open = G.open === id ? null : id; chips(); }, menu = (id, list) => (G.open === id ? list : []), exp = (id) => ({ 'aria-expanded': String(G.open === id) });
  if (people.length || fx.length || items.length) out.push(el('span', { class: 'sort', text: 'Here' }));
  for (const n of people) { out.push(chip(n.alive ? n.name : `${n.name} (dead)`, toggle(n.id), '', exp(n.id))); out.push(...menu(n.id, n.alive ? [chip('talk', () => add(`talk ${n.name}`), 'verb'), ...(day.topicsHeard.get(n.id) ?? []).map((t) => chip(`ask about ${t}`, () => add(`ask ${n.name} about ${t}`), 'verb')), chip('ask about…', () => add(`ask ${n.name} about `, true), 'verb'), chip('tell…', () => add(`tell ${n.name} `, true), 'verb'), chip('examine', () => add(`examine ${n.name}`), 'verb'), chip('follow', () => add(`follow ${n.name}`), 'verb'), ...pack.map((i) => chip(`give ${i.name}`, () => add(`give ${i.name} to ${n.name}`), 'verb'))] : [chip('examine', () => add(`examine ${n.name}`), 'verb')])); }
  for (const f of fx) { out.push(chip(f.name, toggle(f.id), '', exp(f.id))); out.push(...menu(f.id, [chip('examine', () => add(`examine ${f.name}`), 'verb'), chip('use', () => add(`use ${f.name}`), 'verb'), chip('enter code…', () => { add(`enter  on ${f.name}`, true); const i = ui.input, p = i.value.length - ` on ${f.name}`.length; i.setSelectionRange(p, p); }, 'verb'), ...pack.map((i) => chip(`use ${i.name} on it`, () => add(`use ${i.name} on ${f.name}`), 'verb'))])); }
  for (const i of items) out.push(chip(`take ${i.name}`, () => add(`take ${i.name}`)));
  if (pack.length) { out.push(el('span', { class: 'sort', text: 'You carry' })); for (const i of pack) { out.push(chip(i.name, toggle(i.id), '', exp(i.id))); out.push(...menu(i.id, [chip('examine', () => add(`examine ${i.name}`), 'verb'), chip('use', () => add(`use ${i.name}`), 'verb'), chip('drop', () => add(`drop ${i.name}`), 'verb')])); } }
  out.push(el('span', { class: 'sort', text: 'Any time' }), chip('look', () => add('look')), chip('wait 30', () => add('wait 30')), chip('wait until…', () => add('wait until ', true)), chip('end day', () => add('end day'))); const tall = ui.log.clientHeight; ui.chips.replaceChildren(...out); ui.log.scrollTop += tall - ui.log.clientHeight;
}
function help() { const d = el('dialog', {}, el('h2', { class: 'cut', text: 'What you can type' }), el('p', { text: 'A line that fails costs no time but stops the rest of that turn. So does a death in front of you.' }), el('dl', {}, [['go PLACE', 'walk there, however long it takes'], ['look', 'free'], ['wait 30, wait until 14:20', 'let time pass and watch'], ['examine X', '1 minute'], ['talk NAME', '2 minutes'], ['ask NAME about TOPIC', '2 minutes'], ['tell NAME WORDS', '2 minutes; the right word can change a mind'], ['take, drop, give X to NAME', '1 minute'], ['use X on Y', '2 minutes or more'], ['enter CODE on X', '2 minutes'], ['follow NAME', 'wait up to 90 minutes, then walk with them'], ['end day', 'straight to midnight']].map(([a, b]) => [el('dt', { text: a }), el('dd', { text: b })]).flat()), el('button', { class: 'key', type: 'button', text: 'Close', onclick: () => d.close() })); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); }
function paint() {
  const { ui, day, stage, w } = G; if (!ui?.map?.isConnected || !day) return; const W = ui.map.clientWidth, H = innerWidth <= 900 ? Math.min(W * 1.02, 460) : ui.map.clientHeight; if (W < 50 || H < 50) return; stage.size(W, H); stage.draw(day); const I = inks(day.now), dark = I.night > 0.3; ui.map.style.setProperty('--sky-ink', dark ? '#f2eed8' : '#0d222b'); ui.map.style.setProperty('--sky-halo', css(mix(I.sky1, I.sky2, 0.4))); ui.clock.textContent = hhmm(day.now); ui.day.textContent = `${w.town}, day ${G.loop} of ${w.loops}`;
  const spots = []; if (!G.night) { const s = stage.L.s; for (const a of stage.L.A) if ((day.been.has(a.id) || day.heardOf.has(a.id)) && a.id !== day.p.at) spots.push(el('button', { type: 'button', class: 'spot', 'aria-label': `Go to ${a.p.name}`, title: `go ${bareName(a.p.name)}`, style: `left:${a.x}px;top:${a.y - 26 * s}px;width:${112 * s}px;height:${100 * s}px`, onclick: () => add(`go ${bareName(a.p.name)}`) })); for (const q of stage.crowd) if (q.here) spots.push(el('button', { type: 'button', class: 'spot', 'aria-label': q.n.name, title: q.n.name, style: `left:${q.x}px;top:${q.y - 14 * s}px;width:${36 * s}px;height:${48 * s}px`, onclick: () => { G.open = q.n.id; chips(); ui.chips.querySelector('[aria-expanded=true]')?.focus(); } })); } ui.spots.replaceChildren(...spots);
}

// ---------- the last page ----------
/** Once it is over, the whole town may be shown. */
function townAtNight(w) { const cv = el('canvas', { class: 'valley', role: 'img', 'aria-label': `${w.town} at night` }); requestAnimationFrame(() => { const W = cv.clientWidth, H = cv.clientHeight; cv.width = W * 2; cv.height = H * 2; const st = new Stage(el('canvas'), w); st.size(W, H, 2); st.c.setTransform(2, 0, 0, 2, 0, 0); st.print.paint(st.c, 1238, { live: new Set(w.places.map((p) => p.id)), boil: false }); st.I = inks(1238); st.dark = true; st.signs(); cv.getContext('2d').drawImage(st.cv, 0, 0); }); return cv; }
async function finale() {
  const { w, ledger } = G, nights = G.records.filter((r) => r.type === 'night').map((r) => r.ledger), curve = [...nights, ledger].map((l) => l.score); if (!G.records.some((r) => r.type === 'end')) G.records.push({ type: 'end', status: 'done', final: ledger, curve, usage: FREE, flags: [], endedAt: new Date().toISOString() });
  const text = `${G.records.map((r) => JSON.stringify(r)).join('\n')}\n`, posted = isLocal ? await fetch(new URL('api/human', root), { method: 'POST', headers: { 'content-type': 'application/x-ndjson' }, body: text }).then(async (r) => (r.ok ? r.json() : r.status === 404 || r.status === 405 ? null : { error: (await r.json().catch(() => ({}))).error ?? r.status })).catch(() => null) : null; store.set(`doomloop-play-${w.id}`, null);
  const lamps = (n, t) => el('span', { class: 'lamps', 'aria-hidden': 'true' }, Array.from({ length: t }, (_, i) => el('i', { class: `lamp ${i < n ? 'on' : 'off'}` }))), rows = [{ label: G.name, saved: ledger.saved, total: ledger.total, you: true }];
  const idx = await getIndex(); for (const c of idx?.campaigns ?? []) { if (c.id === 'humans' || !c.games.some((g) => g.worldId === w.id)) continue; const R = await getReport(c.id); for (const x of Object.values(R?.cells ?? {})) if (x.worldId === w.id && x.status === 'done' && !x.excluded && !/^(bot|human):/.test(x.spec) && x.curve?.length === w.loops && !rows.some((r) => r.label === x.label)) rows.push(x); } if (Q.has('mock')) rows.push({ label: 'Mock Heron 2', saved: Math.max(1, ledger.total - 1), total: ledger.total }, { label: 'Mock Mayfly', saved: 0, total: ledger.total }); rows.sort((a, b) => b.saved - a.saved || (b.you ? 1 : 0) - (a.you ? 1 : 0));
  const file = URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' })), n = ledger.saved, beat = rows.filter((r) => !r.you && r.saved < n).length, met = rows.length - 1; main.replaceChildren(el('div', { class: 'result' }, townAtNight(w), el('h2', { class: 'cut', text: n === ledger.total ? 'Everyone is alive' : n ? `You saved ${n} of ${ledger.total}` : 'Nobody was saved' }), el('p', { class: 'lede', text: `It is Friday in ${w.town}.${met ? ` You did better than ${beat} of ${met} model${met === 1 ? '' : 's'} on this town.` : ''} Your days went ${curve.map((c) => `${Math.round(c)}%`).join(', ')}.` }), met ? [el('h3', { class: 'cut', text: 'This town, last day' }), el('table', {}, el('tbody', {}, rows.map((r) => el('tr', { class: r.you ? 'you' : '' }, el('td', { text: r.you ? `${r.label} (you)` : r.label }), el('td', {}, lamps(r.saved, r.total)), el('td', { text: `${r.saved} of ${r.total}` })))))] : null, ledger.dead.length ? [el('h3', { class: 'cut', text: 'They stay dead' }), el('ul', { class: 'names' }, ledger.dead.map((d) => el('li', {}, el('b', { text: d.name }), `, ${d.role}. ${d.cause}`)))] : null, el('div', { class: 'acts' }, posted?.path ? el('a', { class: 'key', href: `./?run=${posted.path.replace(/^\//, '')}&play=1`, text: 'Watch all your lives at once' }) : null, el('a', { class: posted?.path ? '' : 'key', href: file, download: `${w.id}-${G.name}.jsonl`, text: 'Save the log' }), el('a', { href: 'play.html', text: 'Another town' })), posted?.path ? null : el('p', { class: 'left-t', style: 'margin-top:14px', text: posted?.error ? `The server did not accept the log: ${posted.error}` : 'No server to keep your result, so save the log if you want it.' })));
  window.scrollTo(0, 0); G.posted = posted;
}

Promise.all(["20px 'Caesar Dressing'", '20px Federo', '400 20px Overlock', '700 20px Overlock', '20px Mynerve'].map((f) => document.fonts.load(f, 'Aa08'))).then(title).then(() => { document.documentElement.dataset.ready = '1'; });
