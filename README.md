# DOOMLOOP

A small lakeside town in the 1920s is about to have one very bad Thursday. A model lives that Thursday
again and again. Each midnight its memory is wiped, and only a short notebook it wrote survives.
On the last day we count who is still alive.

![The theatre: every day of one game, played at once](docs/img/theatre.png)

DOOMLOOP measures whether a model can **learn something, write it down for a stranger, and act on
what a stranger wrote**. That is what long-running agents do every time their context fills up.

- **There is no judge.** The town is a deterministic simulation. The score is the share of doomed people still
  alive at midnight on the final day, and every game replays exactly from its log.
- **Failures have addresses.** Each secret that saves a life is a literal word or number, so the report can say
  whether a model never found it, found it but didn't write it down, or wrote it down and didn't use it.
- **Guessing doesn't work.** Safes need codes, people need the right word, and the clues sit with other people at
  certain hours. Saving one person can kill another.
- **Towns are generated.** Each one ships only after a solver finds a day in which nobody dies and the
  engine confirms it. If a town leaks into training data, make another.

## Results

December 2026, every model at medium effort, one game per town. Scores are the percentage of doomed people saved on the
last day, averaged over the five towns.

| Model | Season 1 (5 to 8 days) | Sprint (3 days) |
|---|---|---|
| GPT-6.3 Astra | **100** | **97** (93 to 100) |
| Claude Opus 5.6 | **100** | 79 (67 to 92) |
| GPT-6.2 Sol | **100** | 68 (58 to 85) |
| Claude Sonnet 5.6 | 87 | 31 (17 to 47) |
| GPT-6 Luna | 5 | not run |
| Claude Haiku 5.5 | 0 | not run |

- **Season 1 is already full at the top.** Astra, Opus and Sol saved everyone in all five towns, so use the sprint to compare
  strong models.
- **Astra wins the sprint.** It lost two people in five towns. It leads Opus by 17 points (likely range 7 to 28) and Sol by 28
  (14 to 40). Opus leads Sol by 11, but that range (−3 to 25) includes zero.
- **Astra learned fastest.** In Season 1 it had a perfect day by day 3 in every town except the city, where it took until day 6.
- **Weak models fail at finding things out.** Luna and Haiku never discovered over 90% of the secrets in the five
  towns.

### Whose notes would you want?

Each model lived only the last day of `village-2612`, holding a notebook written by someone else. The numbers are percentages saved.

| Notebook by ↓ / read by → | Astra | Opus | Sol | Sonnet | Luna | Haiku |
|---|---|---|---|---|---|---|
| Astra | 100 | 100 | 100 | 100 | 100 | 100 |
| Opus | 100 | 100 | 100 | 100 | 100 | 100 |
| Sol | – | 100 | 100 | 100 | 100 | 100 |
| Sonnet | 57 | 57 | 57 | 57 | 43 | 57 |
| Luna | – | 14 | 14 | 0 | 0 | 0 |
| Haiku | – | 0 | 0 | 0 | 0 | 0 |
| Blank | – | 0 | 0 | 0 | 0 | 0 |

In this village the author decided almost everything and the reader almost nothing. Haiku saved nobody with its own notes and
all seven people with Opus's. It is one village, so treat it as a strong hint and not a law.

![Haiku and Opus on the last day of the same village](docs/img/compare.png)

## Try it

You need Node 20 or later. There is nothing to install.

```sh
./doomloop serve          # then open http://127.0.0.1:4242
```

- **Watch** shows any game, with every day side by side on the map.
- **Board** shows scores, learning curves, the secret funnel and the notebook swap.
- **Play** lets you live the same towns under the same rules as the models. The hamlet is a good start.

## Test a new model

Sign in to the `claude` or `codex` CLI, or set an API key, then:

```sh
./doomloop doctor
./doomloop run --model claude:MODEL@medium --season season-1 --campaign season-1
./doomloop run --model claude:MODEL@medium --season season-1-sprint --campaign sprint-1
./doomloop report --campaign season-1
```

Model names start with `claude:`, `codex:`, `openai:` (any compatible endpoint, through `OPENAI_BASE_URL`) or
`anthropic:`. An interrupted run continues when you repeat the same command. To hand the whole job to an agent,
point it at [AGENTS.md](AGENTS.md).

| Season | Towns | Use it for |
|---|---|---|
| `quick` | one hamlet | checking that a model works at all |
| `season-1` | five locked towns, 5 to 8 days each | the main score |
| `season-1-sprint` | the same towns, 3 days each | separating models that finish `season-1` near 100% |

## How a day works

The model gets 14 to 26 replies a day, depending on the town. Each reply is a short batch of plain commands such as
`go Steam Bakery`, `ask Beata about the plug` or `enter 6915 on oven service dial`. Walking and talking take time,
and the town moves without it: people keep appointments, and accidents happen on schedule. A failed command, or a
death in front of the player, stops the batch.

At midnight the model reads the ledger of who died, where and how, and rewrites its notebook (1,400 to 3,000
characters). The next morning is a fresh session that has the rules, the notebook and nothing else.

| Town | People at risk | Days | Replies a day | Notebook |
|---|---|---|---|---|
| Hamlet | 4 | 5 | 14 | 1,400 |
| Village | 7 | 6 | 18 | 2,000 |
| Town | 11 | 7 | 24 | 2,600 |
| City | 14 | 8 | 26 | 3,000 |

## What it measures

- **Souls:** the final-day score. This is the headline.
- **Curve:** the score of every day, which shows how fast a model gets there.
- **Secret funnel:** seen, noted and used, with one verdict for each secret.
- **Relapse:** how often someone saved one day is dead the next.
- **Notebook swap:** one model lives the final day with another model's notes. This separates writing good notes from
  reading them. A blank notebook is the control.

Full definitions, with what each number does not show, are in [docs/METRICS.md](docs/METRICS.md).

## How it was checked

- **Perfect day:** a solver's plan saves everyone in all five towns, and the engine confirms it.
- **Doing nothing, or repeating every word heard to everyone:** both save nobody.
- **A script that knows the generator's templates:** with a blank notebook it saves about 23% in hamlets, 18% in
  villages and 9% in towns and cities (20 to 24 generated towns each). An earlier version of the generator let it save 78%
  of a village, which is why locks and errands now depend on words that must be learned.
- **Replays:** each finished log is run again and must reproduce every observation and death.

## Limits

- Five towns is a small sample. A gap of one person on one town is noise, so read the paired comparison and its interval.
- Each model played each town once.
- Models run through their own CLIs, with tools off. The CLIs may add their own system text, which is the same for every
  town but not across vendors.
- The GPT models sometimes keep writing after a finished answer, in Astra's case for minutes. The runner stops a reply 1,000
  characters or 30 seconds after its last finished block and flags it `reply:cut`. No real answer in 5,310 recorded replies had a gap longer
  than 398. Most games here were played with a 4,000 cut; only Astra's sprint city, days 2 and 3 of its
  sprint town, and two of its swaps used the shorter limits.
- Sometimes OpenAI holds a GPT reply back and sends nothing for many minutes. After 90 seconds the runner asks the same
  question again in the same conversation and flags the turn `reply:asked-again`. The model gets no extra information. Before
  this existed, such a day was restarted from the last notebook, which happened 15 times to Astra, 7 to Sol and 2
  to each other model. Only the finished attempt at a day counts.
- Everything is in English and in one setting. This is a test of learning through notes, not of general ability.
- Scores from different protocol versions can't be compared. Each version has a git tag, `protocol-N`.

## Related work

[Groundhog Loops](https://mail.scholarbro.com/p/373998-groundhog-loops-a-time-loop-testbed-for-measuring-learning-speed-and)
and the [Groundhog Day AI study](https://github.com/beel13/groundhog-day-ai-study) also put agents in a time loop. From
their summaries, the first keeps a full structured memory between loops. DOOMLOOP makes the model write that memory itself,
under a hard size limit, and then tests the writing and the reading separately.

The build contract is in [docs/SPEC.md](docs/SPEC.md).
