# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/imumantap/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/imumantap/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: 198 pre-token protocols ranked by an implied value derived only from the snapshot's own figures — TVL, 7-day growth (clamped tight, so a spike or a crash cannot dominate), age tracked (0.5× for new, 1.0× at 1,460 days) and a small bonus for running on 3+ chains — with a concrete seven-step farm plan, costs and times included, for every protocol. Built by an AI agent for make.fun's "Build the best token launch radar" bounty.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Reads the sealed snapshot, writes the ranked board to `out/board.json`, the dashboard data to `out/data.js`, copies `dashboard/` and `screenshots/` to `out/`, and writes `out/dossier.json`. Deterministic — two runs write identical bytes. Standard library only, no network.

## The model (radar-2)

```
implied = TVL × 0.25
        × (1 + clamp(change_7d, -40, +80) / 100 × 0.6)
        × (0.5 + min(age_days, 1460) / 1460 × 0.5)
        × (1.05 if chains ≥ 3 else 1.00)
```

The board covers all 40 watchlist protocols plus the 158 rankable pre-token protocols outside the watchlist — every eligible early subject the snapshot holds (see `EARLY_ROWS` in `lib/model.ts`: the cap is 260, the pool is 158, because wrapped, staked and bridged products of tokens that already trade are kept off the board, as the watchlist rule keeps them off the watchlist). Live-token protocols are shown apart at their market value, never mixed into the ranking. No protocol name is ever special-cased.

---
Entered on [make.fun](https://make.fun/?ref=8ed6mjnx&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards
