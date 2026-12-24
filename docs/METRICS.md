# DOOMLOOP metrics

All numbers come from re-simulating each day from the logged commands. Logged ledgers and curves are only
cross-checked; a disagreement adds the flag `replay-mismatch`. Code: `src/analyze/`.

## Per game (`cell`)
| Field | Definition | Does **not** show |
|---|---|---|
| `score`, `saved` | Final day only: `saved = max(0, souls − all deaths)`, `score = 100·saved/souls`. `null` unless the game finished. | *Which* souls. New deaths and saved souls cancel. |
| `curve`, `auc`, `best` | Score of each day that reached midnight; their mean; their maximum. | `auc` is not learning speed: days differ in purpose (explore or execute). |
| `relapse` | Of all (soul, day k→k+1) pairs with the soul alive on day k, the share dead on k+1. `null` if there were none. | Why: a lost note, a deliberate experiment and a clash of errands look alike. |
| `wasted` | Days after the first (the last day included) with no newly seen secret **and** no new best score. | Other progress (maps, schedules, ruled-out ideas). A model already at its best cannot avoid it. |
| `turns`, `usage` | Replies sent; tokens and USD, including days the runner discarded. `usd` is `null` if never reported. | |

## Leak funnel (per secret)
- **Seen**: the key occurs (engine `norm`, whole words) in an observation the model received. Its own
  command lines, echoed typos, its notebook and the runner's framing do not count.
  `firstSeen` is the day.
- **Noted**: the key is in the notebook handed to the final day (latest notebook if unfinished).
- **Used**: on the final day a command containing the key fired a rule gated on it (`say`, `code`,
  `topic`, or a target named by the key, other than by examine/talk/take).

Verdict, first that applies: `used`; `unread` (noted); `unwritten` (seen **before** the last day);
`unseen`. So a secret first met on the last day is never blamed on the notebook.

`moot: true` marks an unused secret that did not matter, and removes it from the counts: its tragedy was
averted anyway on the final day, or it only unlocks another secret the model already held (a lock code
once the contents are written down). The counts are cumulative stages (`used` counts as seen and noted),
so `total − seen`, `seen − noted` and `noted − used` are the three kinds of leak.

Limits: matching is literal, so a paraphrase ("the bird's name" for *heron*) is not *noted*. *Used* means the
word opened a gate, not that the soul was saved or that the model knew why: guessing and word-dumping count.
*Unread* includes using it at the wrong time or place. A key that happens to be an everyday word is
over-counted as seen.

## Across games (`report`)
- **Towns are the sampling unit.** Model rows use finished games on the towns **every** model finished;
  `note` says when that drops games. If no town is shared, rows fall back to each model's own towns and
  `note` says they are not comparable. Pairs use each pair's shared towns, `diff = a − b` in points.
- **Intervals**: 95% percentile bootstrap, 2000 resamples, fixed seed. Towns are resampled with
  replacement; with fewer than 5 towns, souls are also resampled within each drawn town. Pairs resample the
  per-soul differences. This assumes towns are an unbiased draw from the generator and, at the second
  level, that souls succeed independently (they do not: errands compete for time).
- With few towns a percentile bootstrap is **too narrow**. One town says nothing about other towns.
  `lo`/`hi` are `null` when every resample is identical (for example all 0 or all 100): that is "cannot
  estimate", not certainty. Overlap or non-overlap of two rows is not a test; read the paired row.
- Means are rounded to whole points (bounds outward). Funnel counts are sums, `relapse` is pooled,
  `wasted` and `turns` are per-game means. `curve[i]` averages the games that have a day i, so tiers with
  different day counts should not be mixed when reading its tail.
- A model's repeated games on one town are not pooled: the newest finished one counts (flag `duplicate`).
  Effort levels are different specs.

## Notebook swap
`cells["author|reader"]` is the reader's mean final score living only the last day with the author's final
notebook, over the towns all cells share. **Writer effect** = the author's row mean minus the grand mean;
**reader effect** = the column mean minus the grand mean. These are additive summaries: they hide
pair-specific fit (a model reading its own style best is the diagonal), carry no interval, and are
confounded if the matrix has holes. A reader can also score without the notebook, so an effect is relative,
not the value of note-taking.

## Baselines
`idle` does nothing; `drunk` acts at random on names it has read; `tourist` covers the map, talks and asks;
`parrot` also repeats every word and number it has read to everyone and types every code into everything,
carrying them in its notebook; `oracle` replays the verified solution. Only `oracle` reads the world.
`parrot` bounds one kind of brute force (talking), not blind `use`/`give`, which the halt-on-error rule
makes expensive in turns. A low baseline does not show that a town is hard for a sensible player.
