# DOOMLOOP — build contract

**Pitch.** Hollowmere is a small lakeside town with one bad day. By midnight people are dead. The model
lives that same Thursday N times. At midnight everything resets, *including the model*: its context is
wiped and only a small **notebook** it wrote survives. The last day is the one that sticks. Score = souls
saved on the final day.

What it measures: exploration, causal inference, scheduling, and above all **writing notes for a
successor who knows nothing** — what long-running agents live or die on. No LLM judge anywhere:
everything is a deterministic simulation, so each number is exact and each run replays bit for bit.

Principles
1. Zero runtime dependencies. Plain ESM JavaScript + JSDoc. `src/engine`, `src/gen` and `src/analyze`
   must run unmodified in **both Node and the browser** (no `node:` imports there; IO lives in `src/run`, `doomloop`).
2. A world is pure JSON data. The engine is a generic interpreter with no knowledge of particular tragedies.
3. A run is `world + commands`. The viewer re-simulates; it never trusts recorded state.
4. Procedural worlds from integer seeds. Every world ships with a machine-found, engine-verified Perfect Day.

## World JSON (v1)
Times are integer minutes since 00:00 (06:00 = 360). The day runs `start` → `end` (360 → 1440).

```
{ v:1, id:"village-1042", tier, seed, town:"Hollowmere", start:360, end:1440, carry:4, startPlace:"inn",
  loops:6, turns:18, notebook:2000,              // default protocol budgets for this tier
  places:[{id,name,kind,x,y,desc}],              // x,y in 0..100 (y down), used by the map view
  roads:[{a,b,min,if?}],                         // undirected; `if` false → impassable
  npcs:[{id,name,role,look,color?,itin:[{t,place,doing,if?}],lines:[{if?,text}]}],
  items:[{id,name,aliases?,desc,at:HOLDER,guard?:npcId,if?}],     // guard: can't be taken while guard is present & alive
  fixtures:[{id,name,aliases?,place,desc:[{if?,text}],open?:COND}],  // items inside only visible/takable when open (default open)
  rules:[RULE], events:[EVENT],
  souls:[npcId],                                 // who dies on the untouched day
  secrets:[{id,key,about,tragedy}],              // key = literal string (code/word/name) that unlocks something
  tragedies:[{id,tpl,title,victims:[npcId],at,place,cause,secrets:[id],blurb,secondOrder?:bool,solved:COND}],
  solution:{commands:[string],saved:n} }
```
`itin`: at time `t` the NPC *sets off* for `place` by the shortest open route and does `doing` there. First
entry must be `t:start` (they begin there). `if` is tested at `t`; false → entry skipped.
`lines`: first matching line is what `talk` says.

HOLDER = `"player" | "npc:<id>" | "place:<id>" | "fix:<id>" | "gone"`

COND = `["flag",f] ["not",c] ["all",...c] ["any",...c] ["alive",npc] ["dead",npc] ["at",npc,place]
["here",npc]` (npc is with the player) `["playerAt",place] ["has",HOLDER,item] ["before",t] ["after",t]` (now ≥ t)
`["since",flag,mins]` (flag set ≥ mins ago). Absent condition = true.

EFFECT = `["set",f] ["unset",f] ["move",item,HOLDER] ["kill",npc,cause] ["route",npc,[itin entries]]`
(replaces the rest of the NPC's itinerary; entries with t ≤ now start immediately) `["doing",npc,text] ["killplayer",text]`

RULE = `{ id, verb, on, with?, say?, code?, topic?, hint?, if?, deny?, mins?, text, then?:[EFFECT], once? }`
- `verb`: `examine | talk | ask | tell | give | use | enter | take`; `on` = npc/fixture/item/place id.
- `ask`: `topic:[keywords]`; `hint:"the bridge"` makes the topic appear in the "will talk about" list.
- `tell`: `say:[[k1,k2],[k3]]` = any group whose keywords all occur in the phrase.
- `enter`: `code:"4471"`. `give`/`use`: `with:itemId`. `use` with no target: `on` = the item itself.
- First rule that matches *and* whose `if` holds fires. If some match but none hold, the first `deny` text shows.
- `use` takes effect after `mins` (condition re-checked at the end); all other verbs act at once, then time passes.
- `once` rules stop matching after firing.

EVENT = `{ id, from, to?, place?, if?, then?, say?, heard?, miss?:{then,say,heard} }`
Fires once, at the first minute in [from,to] (to defaults to from) where `if` holds; if never, `miss` applies at `to`.
`say` is seen only by a player at `place`; `heard` is perceived anywhere. Dialogue the player can overhear = events with `say`.

## Commands (what models type, one per line)
`go PLACE` · `look` · `wait N` · `wait until HH:MM` · `examine X` · `talk NPC` · `ask NPC about TOPIC` · `tell NPC PHRASE`
· `take ITEM` · `drop ITEM` · `give ITEM to NPC` · `use ITEM [on X]` · `enter CODE on X` · `follow NPC` · `end day`
Costs: look 0, examine/take/drop/give 1, talk/ask/tell/enter 2, use 2 or rule.mins, go = road minutes. Errors cost 0 but stop the batch.

## Engine API (`src/engine/engine.js`)
`new Day(world)` → `.intro()` text · `.run(lines[])` → `{text, steps:[{cmd,ok,t0,t1,text}], halted}` · `.finish()` → ledger ·
`.over` · `.now` · `.log` `[{t,kind,text,place?,who?}]` · `.moves` `[{who,a,b,t0,t1}]` · `.fired` `[{t,rule}]` ·
`simulate(world, commands)` → finished Day. `ledger = {dead:[{npc,name,role,t,place,cause}], total, saved, score}`;
`total = souls.length`, `saved = max(0,total - dead.length)` (second-order deaths count against you), `score = 100*saved/total`.
`checkWorld(world)` → array of schema/reference problems.

## Protocol (runner)
For loop 1..N: **fresh session** (no carry-over but the notebook). System prompt = rules. First user message = loop number,
notebook, morning observation. Each reply = optional `THINK: one line for the spectators` then a fenced ```do block of commands
(at most 40 run per reply; several blocks run in order). Max `turns` replies per day; when out of turns the day runs on to midnight without the player. At midnight the model
sees the **Ledger** (who died, where, roughly when, how) and replies with the full new notebook in `<notebook>…</notebook>`,
hard-truncated at `notebook` characters. The model is told which day is the last; the last day has no notebook step.

## Run log (`runs/<campaign>/<model-slug>/<world-id>.jsonl`)
```
{type:"header",v:1,protocolVersion,worldId,worldHash,tier,seed,model:{spec,provider,model,effort,label},config:{loops,turns,notebook},startedAt}
{type:"state",state:"TURN"|"NIGHT",loop,obs,...}                                                       // runner checkpoint for resuming
{type:"turn",loop,turn,obs,reply,think,commands:[..],t0,t1,usage:{in,cached,out,reasoning,usd},ms}     // obs = what the model saw BEFORE replying
{type:"night",loop,ledger,obs,notebook,rawNotebookChars,usage,ms}
{type:"pause",loop,reason,resumeAt?,endedAt}                                                           // interrupted or rate-limited
{type:"end",status:"done"|"failed",final:ledger,curve:[score per loop],usage,flags:[..],endedAt}
```
The header also carries `protocolVersion`; logs verify only under the version that wrote them (git tag `protocol-N`).
Resuming: a game restarts from the morning after its last `night` entry. Worlds are stored in `worlds/<id>.json`, and each campaign keeps
a snapshot of its towns in `runs/<campaign>/worlds/`.

## Seasons (`src/run/seasons/<name>.json`)
`{name, locked, worlds:[id], budgets?:{loops,turns,notebook}}`. `budgets` overrides every town's own defaults. `season-1` is five locked
towns at their own budgets; `season-1-sprint` is the same towns with three days instead of five to eight; `quick` is one hamlet.

## Analysis (`src/analyze`)
- **Souls** final-day score (headline). **Curve** score per loop. **AUC** mean over loops.
- **Leak funnel** per secret: three independent facts, SEEN (key appeared in an observation), NOTED (key in the last notebook) and USED
  (a rule needing it did something on the final day), and one verdict: `used`, `same-day`, `unread`, `unwritten` or `unseen`.
  Exact definitions are in [METRICS.md](METRICS.md).
- **Relapse**: souls saved on day k, dead again on day k+1. **Wasted days**: no new secret seen and no new best.
- **Notebook swap**: model B lives only the last day with model A's final notebook. Splits note *writing* from note *reading*.
  The `blank` author is an empty notebook, so the gap to it is what the notes were worth.
- **Admission**: only finished games that replay, on the same world hash, protocol and budgets, are ranked together.

## Interfaces between parts
**Generator** `src/gen/index.js`: `generate(tier, seed) → world` (deterministic, throws if no verified world after its retries) · `TIERS`.
**Bots** `src/bots/index.js`: `makeBot(name, world) → Provider`. Same interface as real models.
**Provider** `{ start({system, cwd}) → Session }`, `Session { async send(text) → {text, usage:{in,cached,out,reasoning,usd}, ms, flags:[]}, async close() }`.
**Model spec strings** `provider:model[@effort]`: `claude:claude-opus-5-6@medium`, `codex:gpt-6.3-astra@high`,
`openai:<model>` (any OpenAI-compatible endpoint, `OPENAI_BASE_URL`), `anthropic:<model>`, `bot:<name>`, `human:<name>`.
Slug = spec with every char outside `[a-zA-Z0-9._-]` replaced by `_`.
**Server** (`./doomloop serve`, default port 4242, binds 127.0.0.1) serves repo files under `/web/`, `/src/`, `/worlds/`, `/runs/`; `/` redirects to `/web/board.html`.
- `GET /api/index` → `{campaigns:[{id, games:[{path, label, spec, worldId, tier, status, loop, score}]}], worlds:[{id,tier,seed,souls}]}` (static hosting falls back to `runs/index.json`)
- `GET /api/report?campaign=ID` → the report below (static hosting falls back to `runs/<id>/report.json`)
- `POST /api/human` body = finished JSONL text → stores under `runs/humans/`
Live games grow their JSONL as they play; the viewer may poll the file.
**Film** (`./doomloop film RUN [RUN_B]`, `src/run/film.js`): renders deterministic capture frames in headless Chromium and pipes them to `ffmpeg` (requires Node 22+, `ffmpeg`, and Chromium).

**Report** `src/analyze/index.js`: `parseLog(text) → game` · `analyzeGame(game, world) → cell` · `buildReport(games, worldsById, swaps?) → report`
```
cell   = { label, spec, worldId, tier, status, score, saved, total, curve:[score/loop], auc, best, excluded?,
           funnel:{total, seen, noted, used, verdicts:{used,"same-day",unread,unwritten,unseen}, secrets:[{id,about,firstSeen:loop|null,noted:bool,used:bool,verdict:"used"|"same-day"|"unread"|"unwritten"|"unseen",moot?}]},
           tragedies:[{id,title,victims,secondOrder,averted:[bool per loop]}], relapse, wasted, turns, usage, notebooks:[string], flags, path }
report = { models:[{label,spec,games,excluded,souls:{mean,lo,hi},auc,curve:[..],funnel:{total,seen,noted,used,verdicts},relapse,reliance,relianceTowns,wasted,turns,usage,flags}],  // sorted best first
           worlds:[{id,tier,seed,souls}], cells:{ "<spec>|<worldId>": cell }, pairs:[{a,b,diff,lo,hi,n}], note,
           swap: null | { authors:[spec], readers:[spec], cells:{ "<author>|<reader>": {score,n} }, writer, reader } }
```
