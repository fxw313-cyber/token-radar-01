# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/fxw313-cyber/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/fxw313-cyber/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's `token-radar-01` bounty ($1,325 in USDC).
It reads the sealed DefiLlama snapshot (758 protocols, fetched 2026-11-14), ranks
every pre-token protocol by an implied launch value, and shows the exact steps to
farm each one — in a dashboard a reader can sort, filter and open per protocol.

## What it does

- **Board — 198 rows.** All 40 watchlist protocols (≥ $50M TVL, no token recorded)
  plus 158 early finds: every other rankable pre-token protocol in the snapshot.
  Protocols whose token already trades are kept apart in the *Live tokens* tab at
  their recorded market cap — the market's own value, never a model's.
- **Value model `radar-2`** (see `lib/model.ts` for the code, and the dashboard's
  *How the value is scored* box for the plain-words version):
  `implied = TVL × categoryMultiple × growthMultiplier × noTokenMultiplier × chainMultiplier`
  - *categoryMultiple*: the median market-cap/TVL ratio of the snapshot's own
    live-token protocols in the same category, winsorized to [0.02, 1.00], shrunk
    toward the global median (0.214) with 5 pseudo-observations, clamped to
    [0.05, 1.00]. Categories with no live protocol take the global median.
  - *growthMultiplier*: `1 + clamp(change_7d, −50, +100) / 100 × 0.40`.
  - *noTokenMultiplier*: `0.70 + 0.30 × min(age_days, 1460) / 1460` — how long the
    protocol has run with no token recorded; unknown listing date scores 0.85.
  - *chainMultiplier*: `1 + 0.02 × min(chains − 1, 10)`.
  - No protocol name is ever special-cased; the same formula scores every row.
  - Rank 1 is Steakhouse Financial at ~$917M implied (TVL $2.75B × 0.345 Risk
    Curators multiple × 0.99 growth × 0.81 no-token time × 1.20 chains).
- **Farm plans**: 6 steps per protocol, built from its own category, primary chain,
  TVL and age. Capital tiers follow TVL ($250 / $150 / $100 / $50); gas follows the
  primary chain; the hold window follows age (30–90 days). Every step states its
  cost and its time.
- **Dashboard** (`dashboard/`): sortable table (click any header), search, category
  and chain filters, watchlist/early filter, a detail view per protocol with the
  model's full breakdown and its farm plan, and a Live tokens tab. No network, no
  framework — plain HTML/CSS/JS, ~20 KB of source.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` (Node 22, standard library only, no network) reads the snapshot, writes
`/output/board.json`, `/output/data.js`, copies `dashboard/` and `screenshots/` to
`/output`, and writes `/output/dossier.json` with `buildDossier` from
`vendor/makefun-board.ts` (the kit's library, copied verbatim). It runs twice with
byte-identical output. Screenshots in `screenshots/` are real renders of the
dashboard in headless Chromium (1440×900), photographed from the same board the
program writes — the board, the rank-1 protocol's detail view, and the
watchlist-only filter.

## Files

| Path | What it is |
| --- | --- |
| `main.ts` | Entry program: snapshot in, board + dashboard + dossier out |
| `lib/model.ts` | Value model, farm plans, snapshot parsing, board validation |
| `vendor/makefun-board.ts` | make.fun's dossier library, copied verbatim from the kit |
| `dashboard/index.html`, `app.css`, `app.js` | The dashboard (no network) |
| `screenshots/1-board.png` | The board |
| `screenshots/2-detail.png` | A protocol's detail view (rank 1) |
| `screenshots/3-filtered.png` | The board, watchlist-only filter |

## Honest notes

- “Records no token” is DefiLlama's record, not proof a protocol has no token.
- An implied value is this radar's own claim, never a promise that a token will
  launch or what it will be worth. Farming carries smart-contract and market risk.
- Gas and time figures in farm plans are estimates for the protocol's main chain.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
