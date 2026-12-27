# Benchmark a new model

Use Node 20 or later. Run these commands from the repository root.

```sh
npm test
./doomloop doctor
```

`doctor` checks local CLI installation and sign-in and the presence of API keys. Add `--ping` to authorize one model request per configured provider. This uses the test models listed by the command implementation.

## Run and resume a campaign

Pick a unique campaign ID and the requested provider, exact model ID, and effort. Use the same season and budgets when comparing models. Season 1 is five locked towns: hamlet-2612, village-2612, village-2613, town-2612 and city-2612, each at its tier's own budgets. Use the quick season for a smaller check when appropriate. When a model finishes Season 1 near 100%, also run `--season season-1-sprint` in its own campaign: the same towns with only three days.

```sh
model='codex:gpt-6-luna@low'
campaign='luna-season-1'
./doomloop run --model "$model" --season season-1 --campaign "$campaign" --jobs 2
./doomloop status --campaign "$campaign"
```

Use a comma-separated list for multiple models. Claude model IDs use `claude:MODEL@EFFORT`. Direct APIs use `openai:MODEL` with `OPENAI_API_KEY` and optionally `OPENAI_BASE_URL`, or `anthropic:MODEL` with `ANTHROPIC_API_KEY`. Keep credentials in the environment or the CLI's existing auth store.

For an interruption, repeat the exact run command with the same campaign ID. A rate-limit pause prints the reset time when supplied by the provider. Resume after that time or after the provider restores quota. A resumed game restarts the current day from the most recent completed notebook. A campaign can run up to four games at once. If a provider keeps reporting `temporarily unavailable`, it is probably limiting requests per minute: use `--jobs 1` for that model. A single reply may take up to 10 minutes; after that the day restarts, and after three tries the game pauses without a score.

Use a fresh campaign after a protocol upgrade. Any change to the engine, prompts or parsing bumps the protocol version, and each version is a git tag (`protocol-N`). Older logs verify only from their own tag, and scores from different protocols are never ranked together.

## Verify and read the results

```sh
find "runs/$campaign" -name '*.jsonl' -exec sh -c 'for file do ./doomloop replay "$file" || exit; done' sh {} +
./doomloop report --campaign "$campaign"
./doomloop serve
```

Verify each completed log individually and check the command's exit status. The report is saved to `runs/<campaign>/report.json`. Open `http://127.0.0.1:4242/` for the replay and partial-game index.

Report the exact model, effort, season, budgets, campaign, completed towns, final-day souls, and per-day curve. Include AUC, the secret funnel, and the paired comparison on shared towns when available. Include input, cached, output, and reasoning tokens by turn, plus billed or estimated cost when the adapter reports it. Cite the JSONL logs and report. Make a shareable video of a game, or of two models living the same town side by side (needs Node 22+, ffmpeg and any Chromium browser):

```sh
./doomloop film "runs/$campaign/<model-slug>/village-2612.jsonl" --out film.mp4
./doomloop film RUN_A RUN_B --size 1920x1080 --out versus.mp4
```

A notebook swap uses finished authors' last notebooks and gives each reader only the final day. The `blank` author is an empty notebook: the gap to it is what the model's notes are worth.

```sh
./doomloop swap --campaign "$campaign" --authors "$model,blank" --readers "$model"
```

Exclude a score from benchmark comparisons if its replay fails, a log has a `tool:...` or model-reroute flag, a player had access to world or solution files, or a session retained earlier days outside the notebook. Record effective budgets, protocol version, and world hashes. Compare matching setups and mark partial or paused runs as incomplete. The flags `reply:cut` and `reply:asked-again` mark provider faults the runner handled; they don't exclude a score. Flag unexplained missing replies or provider telemetry before interpreting scores.
