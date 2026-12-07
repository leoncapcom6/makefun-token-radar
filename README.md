# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/leoncapcom6/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/leoncapcom6/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Launch Radar** — an entry for make.fun's [Build the best token launch radar](https://make.fun/bounty/token-radar-01) bounty ($1,325).

The program reads the sealed DefiLlama snapshot (758 protocols), sets aside every protocol whose token already trades plus every wrapped, staked, bridged or versioned product of a traded token, and ranks the rest by implied launch value:

- **Multiple** — MCAP/TVL of the 129 tokenised comparables, per category, shrunk toward the pooled median (0.205×) with phantom weight k = 6, so thin categories (Risk Curators: 1 tokenised of 39) borrow strength instead of inventing precision. Quartiles are shrunk the same way and give each row a value interval.
- **Launch odds** — a category base rate moved by TVL tier, years run with no token recorded, chain spread, and 7-day growth.
- **Implied value** — TVL × shrunk multiple × growth adjustment × tokenless-age premium × (0.30 + 0.70 × launch odds), with the interval recomputed on the quartile band.

The board covers all 40 watchlist protocols plus every other eligible pre-token protocol in the snapshot, each with a concrete farm plan (amounts, cadence, chains, costs). The dashboard is a static page — board, per-protocol detail view, category/chain filters and five sort orders — rendered from the same `data.js` the program writes, so the screenshots and the code always agree.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# writes out/board.json, out/data.js, out/dashboard/, out/screenshots/, out/dossier.json
```

Node 22.18+, standard library only.

---

<sub>Entered on [make.fun](https://make.fun/?ref=v8prcc99&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
