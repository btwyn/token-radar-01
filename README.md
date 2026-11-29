# Aurum Radar — Comps-Calibrated Token Launch Board

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/btwyn/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/btwyn/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Aurum Radar ranks the pre-token protocols in DefiLlama's sealed snapshot by
what their token would be worth if it launched at the valuation the market
already pays protocols like them — and shows a reader how to farm each one.

## The model (radar-2, comps-calibrated)

No flat multiple, no list of names. For every category, the multiple is the
**median market-cap-to-TVL of the tokenized protocols in that same category**,
computed from the snapshot's own figures (fewer than three peers falls back
to the global median; multiples are clamped to 0.05–1.2):

```
implied = TVL × category comp × growth × maturity
growth   = 1 + clamp(change_7d, −60%, +120%) × 0.5
maturity = 0.6 + min(age_days, 1095) / 1095 × 0.4
```

The board ranks **200 pre-token protocols**: all 40 on the $50M watchlist,
plus the 160 highest-TVL pre-token protocols below the floor. Live-token
protocols sit apart, priced by the market itself — they are the comps the
board is priced off. Every farm plan is six concrete steps with a cost and a
time, derived from the protocol's own category, chains, TVL and age.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
# open out/dashboard/index.html (data.js sits beside dashboard/)
```

`main.ts` (Node 22, standard library only) reads the sealed snapshot,
writes `board.json` and `data.js`, copies `dashboard/` and `screenshots/`
to `/output`, and writes `dossier.json` with the vendored make.fun library
(`vendor/makefun-board.ts`).

## Dashboard

A static page, no network, no framework: the board (sortable, searchable,
filterable by category, chain and watchlist), a detail view for every
protocol with the model's inputs, the implied-value maths and the six-step
farm plan, and the live-token market for comparison. Dark obsidian and gold.

## License

MIT — see [LICENSE](LICENSE).
