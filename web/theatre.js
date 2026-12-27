import { clamp, clock, el, bareName } from './lib/util.js';
import { NIGHT, minuteAt, parseLog, relive, lastAt } from './lib/game.js';
import { View, lampRow, lamps } from './lib/view.js';
import { inks, css } from './lib/ink.js';

const $ = (id) => document.getElementById(id), Q = new URLSearchParams(location.search), app = $('app');
const capture = Q.has('capture') && Q.get('capture') !== '0', calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPEEDS = [0.5, 1, 2, 4], S = { k: 1, m: 360, play: false, speed: clamp(Number(Q.get('speed')) || 1, 0.25, 16), ghosts: Q.get('ghosts') !== '0', sound: false, live: Q.get('live') === '1' };
let views = [], raf = 0, prev = 0, logs = [], shownLog = 0;
if (capture) document.documentElement.classList.add('capture');

// ---------- loading ----------
const root = new URL('../', import.meta.url), isLocal = /^(?:127\.0\.0\.1|localhost)$/.test(location.hostname);
const get = async (path, as = 'text') => { const r = await fetch(new URL(String(path).replace(/^\/+/, ''), root), { cache: 'no-store' }); if (!r.ok) throw new Error(`${path} answered ${r.status}`); return r[as](); };
async function worldOf(id, path = '') { const camp = /^\/?(runs\/[^/]+)\//.exec(path)?.[1]; if (camp) { const own = await get(`${camp}/worlds/${encodeURIComponent(id)}.json`, 'json').catch(() => null); if (own) return own; } try { return await get(`worlds/${encodeURIComponent(id)}.json`, 'json'); } catch (e) { if (id === 'demo-0') return (await import('../test/demo-world.js')).demo; throw new Error(`The town "${id}" is missing from worlds/. ${e.message}`); } }
async function load(path) { const text = await get(path), log = parseLog(text); if (!log.header) throw new Error(`${path} has no header line, so it is not a run log.`); const world = await worldOf(log.header.worldId, path); return { ...relive(world, log), path, size: text.length }; }
async function index() { return (isLocal ? get('api/index', 'json').catch(() => get('runs/index.json', 'json')) : get('runs/index.json', 'json')).catch(() => null); }
async function mock(who) { const { mockLog } = await import('./lib/mock.js'), world = await worldOf('demo-0'); return relive(world, parseLog(mockLog(world, who))); }
async function choose() {
  if (Q.has('mock')) return Q.get('mock') === '2' ? [await mock('a'), await mock('b')] : [await mock(Q.get('mock') === 'b' ? 'b' : 'a')];
  if (Q.has('a') && Q.has('b')) return Promise.all([load(Q.get('a')), load(Q.get('b'))]);
  if (Q.has('run')) return [await load(Q.get('run'))];
  const idx = await index(), games = idx?.campaigns.flatMap((c) => c.games) ?? [];
  const best = games.filter((g) => g.status === 'done' && !g.swap && !g.spec.startsWith('bot:')).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (b.tier === 'village') - (a.tier === 'village'))[0] ?? games[0];
  if (!best) { S.demo = true; return [await mock('a')]; }
  S.featured = true; return [await load(best.path)];
}

// ---------- drawing ----------
const end = () => views[0].game.world.end, K = () => Math.max(...views.map((v) => v.game.loops.length));
function render() {
  S.k = clamp(Math.round(S.k), 1, K()); S.m = clamp(S.m, views[0].game.world.start, Math.max(...views.map((v) => { const l = v.loop(S.k); return l.open ? l.stopped : end() + NIGHT; })));
  for (const v of views) v.show(S.k, S.m, { ghosts: S.ghosts });
  if (capture || views.length === 1) syncLog();
  if (capture) return;
  const sc = $('scrub'); sc.value = Math.floor(S.m); sc.setAttribute('aria-valuetext', S.m > end() ? 'midnight' : clock(S.m)); drawHead();
  for (const [i, li] of [...$('days').children].entries()) { const b = li.firstChild; if ((i + 1 === S.k) !== b.hasAttribute('aria-current')) { b.toggleAttribute('aria-current'); if (i + 1 === S.k) { drawTrack(); $('days').scrollLeft = li.offsetLeft - 40; } } }
}
function fit() {
  if (!views.length) return; const box = $('stages'), n = views.length, st = getComputedStyle(box), narrow = innerWidth <= 900 && !capture, gap = parseFloat(st.columnGap) || 22, w = narrow ? box.clientWidth : (box.clientWidth - gap * (n - 1)) / n;
  const h = narrow ? Math.min(w * 1.34, innerHeight * 0.74) : box.clientHeight - 36; for (const v of views) { const W = narrow ? w : Math.min(w, h * 1.72); v.fit(W, narrow ? h : n > 1 ? Math.min(h, W * 1.12) : h); } render(); drawTrack();
}
const X = (m) => ((m - 360) / (1080 + NIGHT)) * 1000;
function drawTrack() {
  if (capture || !views.length) return; const svg = $('ticks'); svg.setAttribute('viewBox', '0 0 1000 34'); let h = '<defs><linearGradient id="dayg">';
  for (let i = 0; i <= 24; i++) { const I = inks(360 + i * 45); h += `<stop offset="${i / 24}" stop-color="${css(I.sky2)}"/>`; } h += `</linearGradient></defs><rect x="0" y="9" width="${X(end())}" height="16" fill="url(#dayg)"/><rect x="${X(end()) + 2}" y="9" width="1000" height="16" fill="#0c1c24"/>`;
  views.forEach((v, i) => { const l = v.loop(S.k), y = i ? 25 : 9, hh = views.length > 1 ? 7 : 16; for (const e of l.events) h += `<rect x="${X(e.t) - 0.7}" y="${i ? 26 : 4}" width="1.6" height="4" fill="#3a505a"/>`; for (const t of l.turns) for (const s of t.steps) h += `<rect x="${X(s.t0) - 0.6}" y="${i ? y - 7 : 9}" width="1.3" height="${hh}" fill="#d62839" opacity="${s.ok ? 0.95 : 0.4}"/>`; for (const d of l.spared) h += `<rect x="${X(d.t) - 1.6}" y="${i ? 27 : 1}" width="3.4" height="6" fill="#d89a10"/>`; for (const d of l.deaths) h += `<path d="M${X(d.t) - 2.700} 0h5.400v34h-5.400z" fill="#0c1c24" stroke="#cfd9d8" stroke-width=".8" vector-effect="non-scaling-stroke"/>`; });
  svg.innerHTML = `${h}<rect id="head" y="0" width="3" height="34" fill="#d62839" stroke="#fff" stroke-width="1" vector-effect="non-scaling-stroke"/>`; drawHead();
}
function drawHead() { document.getElementById('head')?.setAttribute('x', X(S.m) - 1.5); }

function buildLog(v, k) {
  const l = v.loop(k), P = (id) => bareName(v.game.world.places.find((p) => p.id === id)?.name ?? ''), rows = [], go = (t) => () => { S.play = false; S.m = t; render(); buttons(); };
  const seenAt = (t, place) => { const at = lastAt(l.day.track.get('player'), t); return at?.at === place; };
  for (const t of l.turns) {
    rows.push({ t: t.t0, o: 0, e: el('li', {}, t.think ? el('p', { class: 'say', text: t.think }) : t.empty ? el('p', { class: 'say', text: '(No commands. A turn gone.)' }) : null), turn: t });
    const li = rows.at(-1).e; rows.at(-1).steps = t.steps.map((s) => { const e = el('div', { class: 'cmd' }, el('time', { text: clock(s.t0) }), el('button', { class: `jump do${s.ok ? '' : ' bad'}`, type: 'button', text: s.cmd.length > 180 ? `${s.cmd.slice(0, 180)}… (${s.cmd.length} characters)` : s.cmd, onclick: go(s.t0) }), el('div', { class: 're' }, s.text.split('\n').map((line) => { const at = line.match(/^(\d\d):(\d\d) /), x = el('div', { text: line }); x.at = at ? at[1] * 60 + Number(at[2]) : s.t1 - s.t0 > 2 ? s.t1 : s.t0; return x; }))); li.append(e); return { t: s.t0, e, lines: [...e.lastChild.children] }; });
  }
  for (const d of l.deaths) rows.push({ t: d.t, o: 1, e: el('li', { class: 'aside toll' }, el('time', { text: clock(d.t) }), el('div', {}, el('b', { text: `${d.name} dies` }), ` at ${P(d.place)}. ${d.cause}`)) });
  for (const d of l.spared) rows.push({ t: d.t, o: 1, e: el('li', { class: 'aside lives' }, el('time', { text: clock(d.t - 1) }), el('div', {}, el('b', { text: `${d.name} is still alive.` }), d.fresh ? ' Yesterday this was the end.' : ` Died at this hour on day ${d.since}.`)) });
  for (const e of l.events) if (e.place && !seenAt(e.t, e.place)) rows.push({ t: e.t, o: 2, e: el('li', { class: 'aside' }, el('time', { text: clock(e.t) }), el('div', { text: `Unseen, at ${P(e.place)}: ${e.text}` })) });
  rows.sort((a, b) => a.t - b.t || a.o - b.o); const box = $('log'); box.replaceChildren(el('ol', {}, rows.map((r) => r.e))); logs = rows; shownLog = k; box.scrollTop = 0; logs.sig = '';
}
/** The log is a function of the clock too: future lines are hidden, the newest sits at the foot. */
function syncLog() {
  const v = views[0]; if (shownLog !== S.k || logs.v !== v) { buildLog(v, S.k); logs.v = v; } const t = Math.min(S.m, end()), box = $('log'); let sig = '';
  for (const r of logs) { r.on = r.t <= t; sig += r.on ? 1 : 0; if (r.steps) for (const s of r.steps) { s.on = s.t <= t; sig += s.on ? 1 + s.lines.filter((x) => x.at <= t).length : 0; } } if (sig === logs.sig) return; logs.sig = sig;
  for (const r of logs) { r.e.classList.toggle('later', !r.on); if (r.steps) for (const s of r.steps) { s.e.classList.toggle('later', !s.on); for (const x of s.lines) x.classList.toggle('later', x.at > t); } } box.scrollTop = box.scrollHeight;
}

// ---------- time ----------
const secs = (k, m) => { const i = Math.floor(m - 360), f = m - 360 - i, at = (T) => (T ? T[Math.min(i, T.length - 1)] * (1 - f) + T[Math.min(i + 1, T.length - 1)] * f : 0); return Math.max(...views.map((v) => at(v.table[Math.min(k, v.table.length) - 1]))); };
const tables = () => (S.tables ??= Array.from({ length: K() }, (_, i) => Array.from({ length: 1080 + NIGHT + 1 }, (_, j) => secs(i + 1, 360 + j))));
/** The newest moment of an unfinished game: its last day, and the minute its last move ended. */
const edge = () => { const v = views.length === 1 && !views[0].game.done ? views[0] : null, l = v?.game.loops.at(-1); return l ? { k: v.game.loops.length, m: l.open ? l.stopped : end() + NIGHT, from: l.open ? l.turns.at(-1)?.t0 ?? 360 : end() } : null; };
function follow(on) { S.live = on && !!edge(); $('live').checked = S.live; seen = S.live ? seen : 0; if (S.live) { const e = edge(); if (calm) seek(e.k, e.m); else { if (S.k !== e.k || S.m > e.m || S.m < e.from) seek(e.k, e.from); play(true); } } waiting(); }
let seen = 0; function waiting() { const e = edge(), min = seen ? Math.floor((Date.now() - seen) / 60_000) : 0; $('wait').textContent = !S.live || !e ? '' : `Waiting for the next move${min ? `, ${min} min so far` : ''}.`; }
function advance(sec, speed) { const T = tables(); let s = T[S.k - 1][0] + secs(S.k, S.m) + sec * speed; if (s >= T[S.k - 1].at(-1)) { if (S.k < K()) { S.k++; S.m = 360; } else { S.m = end() + NIGHT; S.play = false; buttons(); } } else S.m = minuteAt(T[S.k - 1], s, 360); const e = S.live && edge(); if (e && (S.k > e.k || (S.k === e.k && S.m >= e.m))) { S.k = e.k; S.m = e.m; S.play = false; buttons(); address(); } }
function frame(now) { raf = 0; if (!S.play) return; const dt = Math.min(0.1, (now - prev) / 1000), k0 = S.k, m0 = S.m; prev = now; advance(dt, S.speed); render(); if (S.sound) for (const v of views) { const l = v.loop(S.k); if (k0 === S.k) { if (l.deaths.some((d) => d.t > m0 && d.t <= S.m)) ring(196, 4.5, 0.5); if (l.spared.some((d) => d.fresh && d.t > m0 && d.t <= S.m)) ring(784, 1.6, 0.16); if (m0 < end() && S.m >= end()) ring(131, 5, 0.5); } } raf = requestAnimationFrame(frame); }
function play(on) { S.play = on; if (on && S.k === K() && S.m >= end() + NIGHT - 1) { S.k = 1; S.m = 360; } buttons(); if (on && !raf) { prev = performance.now(); raf = requestAnimationFrame(frame); } if (!on) address(); }
function address() { if (capture || !views.length) return; const q = new URLSearchParams(location.search); if (S.live) { q.set('live', 1); q.delete('loop'); q.delete('t'); } else { q.delete('live'); q.set('loop', S.k); q.set('t', S.m > end() ? Math.round(S.m) : clock(S.m)); } q.delete('play'); history.replaceState(null, '', `?${q.toString().replaceAll('%2F', '/').replaceAll('%3A', ':')}`); }
let audio; function ring(f, len, vol) { audio ??= new AudioContext(); const t = audio.currentTime; for (const [r, a, d] of [[0.5, 0.5, 1], [1, 0.8, 0.9], [1.19, 0.5, 0.7], [1.5, 0.3, 0.55], [2, 0.45, 0.4], [2.74, 0.22, 0.25], [3.76, 0.12, 0.16]]) { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = f * r * 1.5; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * a * 0.35, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len * d); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len * d + 0.05); } }

// ---------- controls ----------
function buttons() { $('play').textContent = S.play ? 'Pause' : 'Play'; for (const b of $('speeds').children) b.setAttribute('aria-pressed', String(Number(b.value) === S.speed)); }
function seek(k, m) { S.k = k; S.m = m; render(); }
function deck() {
  $('deck').hidden = false; app.classList.toggle('two', views.length > 1);
  $('days').replaceChildren(...Array.from({ length: K() }, (_, i) => el('li', {}, el('button', { type: 'button', onclick: () => { follow(false); seek(i + 1, 360); address(); } }, el('span', { text: `Day ${i + 1 + views[0].game.base}` }), ...views.map((v) => { const l = v.game.loops[i]; return l?.open ? el('span', { class: 'open', text: v.game.status === 'live' ? 'playing' : 'broke off' }) : l ? el('span', { title: `${l.ledger.saved} of ${l.ledger.total} saved` }, lampRow(lamps(v.game, l)), el('span', { class: 'sr', text: `${l.ledger.saved} of ${l.ledger.total} souls saved` })) : null; })))));
  $('speeds').replaceChildren(...SPEEDS.map((s) => el('button', { type: 'button', value: s, 'aria-pressed': 'false', text: `${s === 0.5 ? '½' : s}×`, onclick: () => { S.speed = s; buttons(); } })));
  $('hours').replaceChildren(...[6, 9, 12, 15, 18, 21, 24].map((h) => el('span', { style: `left:${X(h * 60) / 10}%`, text: h === 24 ? 'midnight' : `${h}:00` })));
  $('scrub').max = end() + NIGHT; $('scrub').oninput = (e) => { if (S.live) follow(false); S.m = Number(e.target.value); if (S.play) prev = performance.now(); render(); }; $('scrub').onchange = address;
  $('play').onclick = () => { if (S.live) follow(false); play(!S.play); }; $('follow').hidden = !edge(); $('live').checked = S.live; $('live').onchange = (e) => { follow(e.target.checked); address(); }; $('ghosts').checked = S.ghosts; $('ghosts').onchange = (e) => { S.ghosts = e.target.checked; render(); }; $('sound').onchange = (e) => { S.sound = e.target.checked; if (S.sound) ring(784, 1.2, 0.1); };
  if (!$('deck').querySelector('.hint')) $('deck').querySelector('.keys').append(el('span', { class: 'hint', text: 'Space plays. Arrows move time and days. N for midnight.' })); buttons();
}
addEventListener('keydown', (e) => {
  if (!views.length || e.metaKey || e.ctrlKey || e.altKey || $('bill').open || /^(TEXTAREA|SELECT)$/.test(e.target.tagName)) return; const step = e.shiftKey ? 30 : 5, onButton = e.target.tagName === 'BUTTON' || e.target.type === 'checkbox', act = {
    ' ': () => !onButton && (S.live && follow(false), play(!S.play), true), ArrowLeft: () => (seek(S.k, S.m - step), true), ArrowRight: () => (seek(S.k, S.m + step), true), ArrowUp: () => (seek(S.k - 1, S.m), true), ArrowDown: () => (seek(S.k + 1, S.m), true), Home: () => (seek(S.k, 360), true), n: () => (seek(S.k, end() + 1), true), g: () => { S.ghosts = !S.ghosts; $('ghosts').checked = S.ghosts; render(); return true; }, f: () => (document.fullscreenElement ? document.exitFullscreen() : views[0].print.requestFullscreen?.(), true),
    '[': () => (S.speed = SPEEDS[Math.max(0, SPEEDS.indexOf(S.speed) - 1)], buttons(), true), ']': () => (S.speed = SPEEDS[Math.min(3, SPEEDS.indexOf(S.speed) + 1)], buttons(), true) }[e.key]; if (act && /^(Arrow|Home|n$)/.test(e.key) && S.live) follow(false); if (act?.()) e.preventDefault();
});
const CAMP_ORDER = { 'sprint-1': 0, 'season-1': 1, baselines: 9 };
const CAMP_NAME = { 'sprint-1': 'Sprint (3 days)', 'season-1': 'Season 1 (5–8 days)', baselines: 'Baselines' };
const authorName = (a) => a === 'blank' ? 'Blank' : a.replace(/^[^:]+:/, '');
async function playbill(idx) {
  idx ??= await index(); const d = $('bill');
  const camps = (idx?.campaigns.filter((c) => c.games.length) ?? []).sort((a, b) => (CAMP_ORDER[a.id] ?? 2) - (CAMP_ORDER[b.id] ?? 2) || a.id.localeCompare(b.id));
  const all = camps.flatMap((c) => c.games), has = (p) => all.some((g) => g.path.replace(/^\//, '') === p);
  const compares = [
    ['Opus vs. Haiku · village-2612', 'runs/season-1/claude_claude-opus-5-6_medium/village-2612.jsonl', 'runs/season-1/claude_claude-haiku-5-5_medium/village-2612.jsonl', 6],
    ['Astra vs. Opus · town-2612 (Sprint)', 'runs/sprint-1/codex_gpt-6.3-astra_medium/town-2612.jsonl', 'runs/sprint-1/claude_claude-opus-5-6_medium/town-2612.jsonl', 3],
    ['Astra vs. Sol · city-2612 (Sprint)', 'runs/sprint-1/codex_gpt-6.3-astra_medium/city-2612.jsonl', 'runs/sprint-1/codex_gpt-6.2-sol_medium/city-2612.jsonl', 3],
  ].filter(([, a, b]) => has(a) && has(b));
  const rows = (list, swap = false) => el('table', {}, list.map((g) => el('tr', {}, el('td', {}, el('a', { href: `?run=${g.path.replace(/^\//, '')}&${['done', 'failed'].includes(g.status) ? 'play' : 'live'}=1`, text: swap ? `${authorName(g.swap.author)} notes → ${g.label}` : g.label })), el('td', { text: g.worldId }), el('td', { text: g.status === 'done' ? `${Math.round(g.score)}% saved` : g.status === 'failed' ? 'failed' : `playing, day ${g.loop ?? 1}` }))));
  const sections = camps.flatMap((c) => {
    const mainGames = c.games.filter((g) => !g.swap), swapGames = c.games.filter((g) => g.swap), title = CAMP_NAME[c.id] ?? c.id;
    if (c.id === 'baselines') return [el('details', {}, el('summary', { text: `${title} (${c.games.length} bot runs)` }), mainGames.length ? rows(mainGames) : null, swapGames.length ? rows(swapGames, true) : null)];
    return [el('h3', { text: title }), mainGames.length ? rows(mainGames) : null, swapGames.length ? el('details', {}, el('summary', { text: `Notebook swaps (${swapGames.length})` }), rows(swapGames, true)) : null];
  });
  d.replaceChildren(...[
    el('div', { class: 'top' }, el('h2', { class: 'cut', id: 'bill-h', text: 'Now showing' }), el('button', { class: 'key', type: 'button', text: 'Close', onclick: () => d.close() })),
    ...(compares.length ? [el('h3', { text: 'Compare side by side' }), el('div', { class: 'vs' }, compares.map(([text, a, b, loop]) => el('a', { href: `?a=${a}&b=${b}&loop=${loop}&play=1`, text })))] : []),
    ...(sections.length ? sections : [el('p', { text: 'No games on file yet. Run one with ./doomloop, or watch the rehearsal.' })]),
    el('p', { style: 'margin-top:18px' }, el('a', { href: '?mock=1&play=1', text: 'Watch the rehearsal' }), ' (invented models, demo town)'),
  ].filter(Boolean));
  d.onclick = (e) => { if (e.target === d) d.close(); };
  if (!d.open) d.showModal();
}
$('pick').onclick = () => playbill();

// ---------- curtain ----------
const parseT = (s) => (/^\d+:\d\d$/.test(s ?? '') ? Number(s.split(':')[0]) * 60 + Number(s.split(':')[1]) : Number(s) || 360);
const api = window.doomloop = { ready: false, seek: (k, m) => { S.play = false; seek(k, m); }, get state() { return { loop: S.k, minute: S.m }; }, get loops() { return views.length ? K() : 0; }, day: [360, 1440], night: [1440, 1440 + NIGHT],
  duration: (speed = 1) => tables().reduce((a, t) => a + t.at(-1), 0) / speed, at: (sec, speed = 1) => { let s = sec * speed; const T = tables(); for (let i = 0; i < T.length; i++) { if (s < T[i].at(-1) || i === T.length - 1) return { loop: i + 1, minute: minuteAt(T[i], s, 360) }; s -= T[i].at(-1); } }, seekTime: (sec, speed = 1) => { const a = api.at(sec, speed); api.seek(a.loop, a.minute); return a; } };
async function start() {
  try {
    await Promise.all(["20px 'Caesar Dressing'", '20px Federo', '400 20px Overlock', '700 20px Overlock', '20px Cedarville', '20px Nothing', '20px Mynerve', '20px Rainbow'].map((f) => document.fonts.load(f, 'Aa08')));
    const games = await choose(); if (games.some((g) => !g.loops.length)) throw new Error('This game has a header but no turns yet. Give it a minute, then reload.');
    views = games.map((g) => new View(g, { still: calm, compare: games.length > 1 })); S.tables = null; $('stages').replaceChildren(...views.map((v) => v.root)); if (!capture) deck(); else app.classList.toggle('two', views.length > 1);
    document.title = `${games.map((g) => g.label).join(' and ')} in ${games[0].world.town}. DOOMLOOP`; S.k = Number(Q.get('loop')) || (S.featured ? K() : 1); S.m = parseT(Q.get('t') ?? Q.get('minute')); fit(); new ResizeObserver(fit).observe($('stages')); addEventListener('resize', fit);
    api.ready = true; document.documentElement.dataset.ready = '1'; if (S.live) follow(true); else if ((Q.get('play') === '1' || S.featured) && !calm && !capture) play(true); poll();
  } catch (e) { console.warn(e); $('stages').replaceChildren(el('div', { class: 'oops' }, el('p', { text: `This game could not be staged. ${e.message}` }), el('p', {}, el('a', { href: '?mock=1&play=1', text: 'Watch the rehearsal instead' })))); }
}
/** A game still being played grows its log; pick up new days without losing our place. */
function poll() { if (capture || !views.some((v) => v.game.path && !v.game.done)) return; setTimeout(async () => { for (const [i, v] of views.entries()) if (v.game.path && !v.game.done) try { const g = await load(v.game.path); if (g.size !== v.game.size) { views[i] = new View(g, { still: calm, compare: views.length > 1 }); v.root.replaceWith(views[i].root); S.tables = null; seen = Date.now(); deck(); fit(); if (S.live && !edge()) { follow(false); seek(K(), end() + NIGHT); address(); } else if (S.live) follow(true); else render(); } } catch { /* try again next round */ } waiting(); poll(); }, 6000); }
start();
