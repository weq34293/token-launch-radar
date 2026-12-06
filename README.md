# Token Radar — radar-4

A radar that accounts for every protocol in the sealed snapshot and ranks the
pre-token ones by what a launch would be worth, each with token odds, an
uncertainty range and a costed farm verdict. Every number is fitted from the
snapshot at runtime and tested held-out twice; the dashboard refits the same
models in the browser and checks its table against `board.json`.

## The ledger

All 758 protocols are classified once: 87 priced comps (dated tokens with a
usable cap) and 329 that record a token without one; 144 set aside by rule
(43 bridges, 43 liquid staking, 42 exchanges, 16 versioned/wrapped); and 198
ranked — the 40 watchlist protocols, 138 early ones under the $50M floor, and
20 off-list protocols above the floor for which the watchlist names no parent
protocol.

## The value model

`value if a token launches = exp(intercept + slope * ln TVL + category effect)`,
a ridge fit of ln market cap on ln TVL over the 87 comps (exchanges excluded:
an exchange token prices the exchange). Terms are added in order and kept only
if they improve **both** held-out tests (leave-one-out and walk-forward by
listing date):

- flat median multiple: miss x4.36 / x4.96 (baseline)
- + size curve ln TVL: x3.08 / x2.79 — kept (slope 0.359 ± 0.113)
- + category effect, ridge 16: x3.04 / x2.53 — kept
- + 7-day growth, + age, + ln chain count: tested, not kept
- + control (another row's growth): must not help, rejected

Ranges are held-out residual quantiles: P25–P75 covers 49.4% / 54.5% of real
caps (stated 50%), P10–P90 covers 79.3% / 70.5% (stated 80%). Rank ranges come
from 200 seeded bootstrap refits.

## Token odds

A ridge logit over 383 dated peers (192 record a token), terms kept by the
same two-test rule (ten-fold and walk-forward Brier): age, ln TVL, 7-day
growth and category all survive (Brier 0.197 / 0.208 against a 0.251 / 0.352
base rate). Odds are a hazard over the peers' record:
`(F(t_ref) - F(age)) / (1 - F(age))` with `t_ref` the oldest cohort's age
(5.1 years), capped to [0.01, 0.98]. It is the peers' past, not a forecast.

`implied value = round(value if it launches x token odds)`; the board sorts by
it. All three snapshot signals — TVL, 7-day growth and no-token age — drive
every row (growth and age through the odds).

## Farm verdicts

Each row is priced under one stated scenario: plan deposit 0.02% of TVL capped
by tier ($10k default), drop share 7.5%, 12 weeks, 4% T-bill benchmark.
`drop = implied x drop share x deposit / (TVL + deposit)`; fees are the plan's
transactions at the cheapest chain the protocol names plus two $1 withdrawals;
yield meanwhile is left out. FARM: net of fees beats the T-bill carry and
$25/hour. MARGINAL: net positive. SKIP: fees exceed the drop. The exit rule
(TVL down 17.0% in a week) is the snapshot's 5th-percentile weekly move. Every
row carries 10 costed steps (setup, verify, fund, risk, core, confirm, deepen,
cadence, watch, record + unwind).

## Layout

- `main.ts` — entry: reads the snapshot, writes `board.json`, `data.js`,
  `dashboard/`, `screenshots/` and `dossier.json`.
- `lib/radar.ts` — classification, both fits with their held-out tests,
  bootstrap, farm plans, the board and the refit payload.
- `dashboard/` — the page: board with live scenario controls, a detail view
  per protocol (waterfall, nearest priced peers, size-curve scatter, farm
  matrix and steps), the model page and the priced comps. It refits both
  models on load and recomputes all 198 rows (checksum `7b0c2967`).
- `screenshots/` — 1280x1280 captures of the board, a detail view, the FARM
  filter and the model page. v5 re-rendered them at JPEG q60 (board, FARM
  filter) and q65 (detail, model), restoring the small-text crispness v4's
  q40 slimming blurred; the dashboard source stays at v4's slimmed 57,541
  bytes, so the dossier text still fits the 65,536-byte cap whole. The v5
  dossier is 1,029,544 bytes (v4: 786,084; v3: 1,393,480), and `board.json`
  is byte-identical across all three.

Two runs of `main.ts` produce byte-identical `board.json`, `data.js` and
`dossier.json`.
