# Token Radar — radar-2

A radar that ranks pre-token DeFi protocols by what a launch would be worth,
priced from the snapshot's own live protocols, each with the steps to farm it.

## The model (radar-2)

`implied = round(tvl x categoryMultiple x growthMult x maturityMult)`

- **categoryMultiple**: the median market-cap-to-TVL of the snapshot's live
  protocols in the category (ratios winsorized to [0.01, 1.0], at least 5 live
  comps or the global median, shrunk toward the global median, capped to
  [0.05, 0.6]). Global median on this snapshot: 0.169.
- **growthMult**: `1 + clamp(change_7d, -40, +60) / 100 x 0.5`.
- **maturityMult**: `0.6 + min(age_days, 1095) / 1095 x 0.4` (unknown age: 365 days).

No protocol name is special-cased. A protocol records no token when the
snapshot carries no market cap, no CoinGecko id and no symbol for it.

## The board

178 rows: all 40 watchlist slugs, plus every rankable pre-token protocol below
the $50M floor (same exclusion as the watchlist rule: no bridge, canonical
bridge, liquid staking/restaking, restaked BTC or CEX; no versioned, wrapped,
staked or exchange-led name). Live-token protocols are set aside in their own
view with the market's own values. Each row carries a 6-step farm plan with
costs and times, derived from the protocol's own record.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node 22, standard library only. The program runs twice with byte-identical
output. `dashboard/` is a static page with no network; `screenshots/` holds
three real captures of it (board, detail, filtered).
