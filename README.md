# Token Radar — radar-3

A radar that accounts for every protocol in the sealed snapshot and ranks the
pre-token ones by what a launch would be worth, each with token odds and a
costed farm verdict.

## The ledger

All 758 protocols are classified once: 416 whose token already trades, 144 set
aside by rule (128 bridge/staking/CEX categories, 11 versioned pools, 5 wrapped
names), and 198 ranked — the 40 watchlist protocols plus 158 early ones the
same rule lets through, 20 of them above the $50M floor.

## The model (radar-3)

`implied = round(tvl x multiple x growthMult x maturityMult)`,
`expected = implied x token odds`.

Every term is fitted from the snapshot at runtime and tested held-out twice
(fit on half the live protocols, scored on the other half, then swapped;
median log error of predicted market cap):

- **multiple**: the median market-cap-to-TVL of the snapshot's live protocols
  in the category (ratios winsorized to [0.01, 1.0], at least 5 live comps or
  the global median, shrunk toward the global median with k=10, capped to
  [0.05, 0.6]). Global median on this snapshot: 0.214.
- **growthMult**: `1 + clamp(change_7d, -40, +60) / 100 x 0.75` (held-out
  error 1.61/1.65 against 1.64/1.66 without it).
- **maturityMult**: `0.5 + min(age_days, 730) / 730 x 0.5` (unknown age:
  365 days).
- **chain breadth**: tested held-out, dropped — it did not improve both folds.
- **token odds**: a logistic fit on the category's token base rate, log TVL
  and age. Brier 0.212/0.219 held-out, against 0.248/0.247 for the base rate.

No protocol name is special-cased. A protocol records no token when the
snapshot carries no market cap, no CoinGecko id and no symbol for it.

## Farm verdicts

Each row prices a stated points model: farmers share 4% of the launch value,
one farmer's share is their deposit against a cohort holding 2% of TVL, costs
are chain gas for the plan's transactions plus capital at 5% a year. The row
shows the verdict (farm at $15+/hour net, marginal above $0, skip below), the
net per hands-on hour, and the break-even deposit. The detail view gives ten
costed steps derived from the protocol's own record.

## The board

198 rows ranked by implied value, live-token protocols set aside in their own
view with the market's own values. The program runs offline under Node 22 and
writes the same bytes on every run.

## Run

`node main.ts --input <snapshot.json>` writes `board.json`, `data.js`,
`dashboard/`, `screenshots/` and `dossier.json` to `/output` (or
`MAKEFUN_OUTPUT_DIR` outside the grader's container).
