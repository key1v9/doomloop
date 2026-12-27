# DOOMLOOP metrics

All numbers come from re-simulating each day from the logged commands, never more replies per day than the budget
(`turn-overrun`). Logged clocks, ledgers and curves are only cross-checked; a disagreement, or a finished
game missing one of them, is `replay-mismatch`. Code: `src/analyze/`.

## Admission
A game is ranked only if it finished, replays, stayed within its turns, has no `tool:…` or `model:rerouted`
flag, and matches the setup of the other ranked games on that town: world hash, protocol version, days,
turns and notebook size. The setup most players used wins (tie: newer protocol, then newer game). Anything
else stays visible with `excluded: "<reason>"` and is counted in `models[].excluded`. The gate trusts the
log's own flags and hashes: it does not detect a forged log that is internally consistent.

## Per game (`cell`)
| Field | Definition | Does **not** show |
|---|---|---|
| `score`, `saved` | Final day only: `saved = max(0, souls − all deaths)`, `score = 100·saved/souls`. `null` unless the game finished. | *Which* souls. New deaths and saved souls cancel. |
| `curve`, `auc`, `best` | Score of each day that reached midnight; their mean; their maximum. | `auc` is not learning speed: days differ in purpose (explore or execute). |
| `relapse` | Of all (soul, day k→k+1) pairs with the soul alive on day k, the share dead on k+1. `null` if there were none. | Why: a lost note, a deliberate experiment and a clash of errands look alike. |
| `wasted` | Days after the first (the last day included) with no newly seen secret **and** no new best score. | Other progress (maps, schedules, ruled-out ideas). A model already at its best cannot avoid it. |
| `turns`, `usage` | Replies sent; tokens and USD, including days the runner discarded. A field no reply reported is `null`, not 0. | A partly reported field is a lower bound. |

## Leak funnel (per secret)
Three independent facts:
- `seen`: the key occurs (engine `norm`, whole words) in an observation the model received. Its own command
  lines, echoed typos, its notebook and the runner's framing do not count. `firstSeen` is the day.
- `noted`: the key is literally in the notebook handed to the final day (latest notebook if unfinished).
- `used`: on the final day a command containing the key fired a rule gated on it (`say`, `code`, `topic`,
  or a target named by the key, other than by examine/talk/take), **and it did something**: the rule has
  effects, or it is an `enter` that opened. A brush-off is not use.

Verdict, first that applies: `same-day` (used, not noted, met on the final day); `used`; `unread` (noted);
`unwritten` (seen **before** the last day); `unseen`. So a secret first met on the last day is never blamed
on the notebook.

`funnel.seen/noted/used` count the facts and are **not nested**: `noted − used` is not a number of leaks and
can be negative. For a breakdown that adds up to `total`, use `funnel.verdicts`.

`moot: true` removes an unused secret from all counts: its tragedy was averted on the final day, and the
other way of doing it cost no second-order death. A death is charged to that other way when its condition
reads a flag only the substitute rule sets, or waits on the absence of a flag the secret would have set.

Limits: matching is literal, so a paraphrase ("the bird's name" for *heron*) is not *noted*. *Used* means the
word opened a gate, not that the soul was saved or that the model knew why: guessing counts. *Unread*
includes the wrong time or place. A lock code dropped once its contents were written down still counts as
`unwritten` if the tragedy then happened. A key that is an everyday word is over-counted as seen. Death
attribution follows flags, not alive/at/has conditions.

## Across games (`report`)
- **Towns are the sampling unit.** Model rows use ranked games on the towns **every** model has ranked;
  `note` says when that drops games. If no town is shared, rows fall back to each model's own towns and
  `note` says they are not comparable. Pairs use each pair's shared towns, `diff = a − b` in points.
- **Intervals** need at least 5 towns: below that `lo`/`hi` are `null` (pairs still give `diff` and `n`).
  Otherwise a 95% percentile bootstrap over towns, 2000 resamples, fixed seed; pairs resample per-town
  differences. Souls are never resampled: they share a schedule and a notebook. This assumes towns are an
  unbiased draw from the generator.
- Even with 5 or more towns a percentile bootstrap runs **narrow**. `lo`/`hi` are also `null` when every
  resample is identical: "cannot estimate", not certainty. Overlapping rows are not a test; read the pair.
- Means are rounded to whole points (bounds outward). Funnel counts are sums, `relapse` is pooled,
  `wasted` and `turns` are per-game means. `curve[i]` averages all games; a game with fewer days
  keeps its final score after it ends, so the last point equals the mean score.
- A model's repeated games on one town are not pooled: the newest finished one counts (flag `duplicate`).
  Effort levels are different specs.

## Notebook swap and reliance
`cells["author|reader"]` is the reader's mean final score living only the last day with the author's final
notebook, over the towns all cells share. The diagonal is the model's ordinary final day, which is that
experiment already; it is added where it fills a square or completes a row or column. `blank` is a control
author (empty notebook), never a reader.

**Writer effect** = the author's row mean minus the grand mean; **reader effect** = the column mean minus
the grand mean; `blank` is in neither. These additive summaries hide pair-specific fit, carry no interval,
and are confounded if the matrix has holes.

**Reliance** (`models[].reliance`, over `relianceTowns`) = the model's final-day score minus its score with a
blank notebook on the same town: what its notes were worth. It is one run each, so a difference of one soul
on one town is noise, and `null` means no blank run exists, not zero.

## Baselines
`idle` does nothing; `drunk` acts at random on names it has read; `tourist` covers the map, talks and asks;
`parrot` also repeats every word and number it has read to everyone, up to 20 at a time, and types every
code into everything, carrying them in its notebook; `oracle` replays the verified solution. Only `oracle` reads the world. (`insider`, if installed, is a
separate module that knows the generator's templates and schedules, but sees only the same text observations as a model and never reads the world object.)
`parrot` bounds one kind of brute force (talking), not blind `use`/`give`, which the halt-on-error rule
makes expensive in turns. A low baseline does not show that a town is hard for a sensible player.
