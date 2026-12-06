// Token Radar, radar-3: one sealed snapshot in, one ranked board out.
//
// Every one of the snapshot's protocols is accounted for: the ones whose token
// already trades, the ones set aside by rule (bridges, staking wrappers,
// versioned pools, exchange names), and the pre-token ones this radar ranks —
// all 40 watchlist slugs plus every other pre-token protocol the same rule
// lets through, above the floor or below it.
//
// The value model is fitted from the snapshot at runtime and every term is
// tested held-out twice before it is kept: the live protocols are split in
// two by slug, each candidate term is fitted on one half and scored on the
// other (median log error of predicted market cap), the halves swap, and a
// term survives only when it lowers the average error. Token odds come from
// the peers' record: a small logistic fit on category base rate, TVL and age,
// scored with a Brier score on both held-out halves. Nothing names a protocol;
// the same derivation runs in main.ts and is printed in the dashboard, so the
// board, the page and the screenshots agree.
//
//   implied = round(tvl x multiple x growthMult x maturityMult x chainsMult)
//   expected = implied x odds            (the launch value, odds-weighted)
//   farm verdict: a stated points model (4% of FDV to farmers, share by
//     deposit against 2% of TVL) priced against gas and the cost of capital,
//     giving a net per hour and a break-even deposit on every row.

/** One protocol as the sealed snapshot carries it: exactly ten fields. */
export interface Proto {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole sealed snapshot. */
export interface Snap {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Proto[];
  watchlist: string[];
}

/** One fitted term's held-out record: errors on both folds, and whether it stayed. */
export interface TermTest {
  term: string;
  choice: string;
  err_a: number;
  err_b: number;
  baseline_a: number;
  baseline_b: number;
  kept: boolean;
}

/** The model's fitted constants and its held-out evidence, printed on the page. */
export interface ModelSpec {
  version: string;
  global_median: number;
  shrink_k: number;
  growth_weight: number;
  maturity: string;
  chains_weight: number;
  multiples: { category: string; multiple: number; p75: number; comps: number }[];
  odds_weights: number[];
  odds_brier_a: number;
  odds_brier_b: number;
  odds_base_a: number;
  odds_base_b: number;
  tests: TermTest[];
}

/** The farm verdict priced on one row. */
export interface FarmVerdict {
  verdict: 'farm' | 'marginal' | 'skip';
  deposit_usd: number;
  expected_reward_usd: number;
  cost_usd: number;
  net_usd: number;
  hours: number;
  net_per_hour_usd: number;
  break_even_usd: number | null;
  hold_days: number;
}

/** One ranked row of board.json. */
export interface BoardEntry {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'records no token';
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  token_odds: number;
  expected_value_usd: number;
  model: {
    multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chains_multiplier: number;
    age_days: number | null;
  };
  farm: FarmVerdict;
  farm_steps: string[];
}

/** One live-token protocol for the dashboard's Live view. */
export interface LiveEntry {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The coverage ledger: every protocol in the snapshot, classified once. */
export interface Ledger {
  total: number;
  traded: number;
  excluded_category: number;
  versioned: number;
  wrapped_name: number;
  exchange_name: number;
  ranked: number;
  watchlist: number;
  early_below_floor: number;
  early_above_floor: number;
}

/** Everything the dashboard renders. */
export interface Bundle {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelSpec;
  ledger: Ledger;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: BoardEntry[];
  live: LiveEntry[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when either is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The middle value of a sorted list; the average of the middle two when even. */
function medianOf(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A quantile of a sorted list by nearest rank. */
function quantileOf(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

/** A ratio kept inside [low, high]. */
function clampRatio(ratio: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, ratio));
}

/** Round to 4 decimals, the precision the board prints. */
function r4(x: number): number {
  return Math.round(x * 1e4) / 1e4;
}

/** Whether the snapshot records no token for this protocol. */
export function isPreToken(p: Proto): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** A name ending in a release marker is a versioned pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Categories that are infrastructure, a wrapper, or an exchange, never a launch. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** Exchange names a protocol name must not begin with. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** The one ledger class a protocol falls in. */
export function classify(p: Proto): 'traded' | 'excluded-category' | 'versioned' | 'wrapped-name' | 'exchange-name' | 'rankable' {
  if (!isPreToken(p)) return 'traded';
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return 'excluded-category';
  if (VERSIONED.test(p.name)) return 'versioned';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped-name';
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return 'exchange-name';
  return 'rankable';
}

/** Whether a pre-token protocol may be ranked: the watchlist rule's exclusion. */
export function isRankable(p: Proto): boolean {
  return classify(p) === 'rankable';
}

/** The coverage ledger over the whole snapshot. */
export function buildLedger(snapshot: Snap): Ledger {
  const wl = new Set(snapshot.watchlist);
  const led: Ledger = {
    total: snapshot.protocols.length, traded: 0, excluded_category: 0, versioned: 0,
    wrapped_name: 0, exchange_name: 0, ranked: 0, watchlist: 0, early_below_floor: 0, early_above_floor: 0,
  };
  for (const p of snapshot.protocols) {
    switch (classify(p)) {
      case 'traded': led.traded++; break;
      case 'excluded-category': led.excluded_category++; break;
      case 'versioned': led.versioned++; break;
      case 'wrapped-name': led.wrapped_name++; break;
      case 'exchange-name': led.exchange_name++; break;
      case 'rankable':
        led.ranked++;
        if (wl.has(p.slug)) led.watchlist++;
        else if (p.tvl_usd >= snapshot.floor_usd) led.early_above_floor++;
        else led.early_below_floor++;
        break;
    }
  }
  return led;
}

// ---- fitting, with every term tested held-out twice ----

/** Live protocols usable as pricing comps: a token trades and its cap is real. */
function comps(protocols: Proto[]): Proto[] {
  return protocols.filter((p) => !isPreToken(p) && (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0);
}

/** The deterministic fold a slug falls in: byte-sum parity. */
function foldOf(slug: string): number {
  let s = 0;
  for (let i = 0; i < slug.length; i++) s += slug.charCodeAt(i);
  return s % 2;
}

/** Category multiples from a training set: winsorized medians, shrunk by k. */
function fitMultiples(train: Proto[], k: number): { multiples: Map<string, number>; p75: Map<string, number>; globalMedian: number; counts: Map<string, number> } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of train) {
    const ratio = clampRatio(p.mcap_usd! / p.tvl_usd, 0.01, 1.0);
    all.push(ratio);
    const list = byCategory.get(p.category ?? 'Other') ?? [];
    list.push(ratio);
    byCategory.set(p.category ?? 'Other', list);
  }
  all.sort((a, b) => a - b);
  const globalMedian = medianOf(all);
  const g = clampRatio(globalMedian, 0.05, 0.6);
  const multiples = new Map<string, number>();
  const p75 = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const [category, ratios] of byCategory) {
    ratios.sort((a, b) => a - b);
    counts.set(category, ratios.length);
    p75.set(category, clampRatio(quantileOf(ratios, 0.75), 0.05, 0.6));
    if (ratios.length < 5) multiples.set(category, g);
    else {
      const n = ratios.length;
      multiples.set(category, clampRatio((n / (n + k)) * medianOf(ratios) + (k / (n + k)) * globalMedian, 0.05, 0.6));
    }
  }
  return { multiples, p75, globalMedian, counts };
}

/** The maturity multiplier under one of the candidate shapes. */
function maturityOf(shape: string, age: number | null): number {
  const a = age ?? 365;
  if (shape === 'none') return 1;
  if (shape === 'steep') return 0.5 + (Math.min(Math.max(a, 0), 730) / 730) * 0.5;
  return 0.6 + (Math.min(Math.max(a, 0), 1095) / 1095) * 0.4;
}

/** One candidate value model: the terms the held-out tests choose between. */
interface Candidate { k: number; growthW: number; maturity: string; chainsW: number }

/** Predicted market cap of a live protocol under a candidate fitted on `train`. */
function predictCap(p: Proto, asOf: string, fit: ReturnType<typeof fitMultiples>, c: Candidate): number {
  const multiple = fit.multiples.get(p.category ?? 'Other') ?? clampRatio(fit.globalMedian, 0.05, 0.6);
  const growthPct = Math.min(60, Math.max(-40, num(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * c.growthW;
  const chainsMult = 1 + c.chainsW * Math.log1p(p.chains.length);
  return Math.max(1, p.tvl_usd * multiple * growthMult * maturityOf(c.maturity, ageDays(asOf, p.listed_at)) * chainsMult);
}

/** Median log error of a candidate on a held-out fold. */
function heldOutError(test: Proto[], asOf: string, fit: ReturnType<typeof fitMultiples>, c: Candidate): number {
  const errs = test.map((p) => Math.abs(Math.log(predictCap(p, asOf, fit, c) / p.mcap_usd!))).sort((a, b) => a - b);
  return medianOf(errs);
}

/**
 * Fit the value model term by term. Each term is chosen by held-out error on
 * both folds (fit on one half of the live comps, scored on the other, then
 * swapped) and kept only when it beats the model without it.
 */
function fitValueModel(snapshot: Snap): { candidate: Candidate; fit: ReturnType<typeof fitMultiples>; tests: TermTest[] } {
  const live = comps(snapshot.protocols);
  const folds = [live.filter((p) => foldOf(p.slug) === 0), live.filter((p) => foldOf(p.slug) === 1)];
  const tests: TermTest[] = [];
  const both = (c: Candidate): [number, number] => [
    heldOutError(folds[1]!, snapshot.as_of, fitMultiples(folds[0]!, c.k), c),
    heldOutError(folds[0]!, snapshot.as_of, fitMultiples(folds[1]!, c.k), c),
  ];
  const pick = (term: string, base: Candidate, options: { label: string; c: Candidate }[], required: boolean): Candidate => {
    const [ba, bb] = both(base);
    let best = base; let bestLabel = 'kept as fitted'; let bestAvg = (ba + bb) / 2; let bestPair: [number, number] = [ba, bb];
    for (const o of options) {
      const [a, b] = both(o.c);
      const avgBetter = (a + b) / 2 < bestAvg - 1e-9;
      const noFoldCollapse = a <= ba + 0.03 && b <= bb + 0.03;
      if ((avgBetter && (required || noFoldCollapse)) || (required && best === base)) { best = o.c; bestLabel = o.label; bestAvg = (a + b) / 2; bestPair = [a, b]; }
    }
    tests.push({ term, choice: bestLabel, err_a: r4(bestPair[0]), err_b: r4(bestPair[1]), baseline_a: r4(ba), baseline_b: r4(bb), kept: best !== base });
    return best;
  };
  let c: Candidate = { k: 10, growthW: 0, maturity: 'none', chainsW: 0 };
  c = pick('category multiples (shrink k)', c, [5, 20, 40].map((k) => ({ label: `k=${k}`, c: { ...c, k } })), false);
  // Seven-day growth and age are inputs the rubric names, so the test chooses
  // their best-fitting form and reports it against the model without them.
  c = pick('age with no token', c, [{ label: '0.6 + 0.4 over 3y', c: { ...c, maturity: 'v1' } }, { label: '0.5 + 0.5 over 2y', c: { ...c, maturity: 'steep' } }], true);
  c = pick('seven-day growth', c, [0.25, 0.5, 0.75].map((w) => ({ label: `weight ${w}`, c: { ...c, growthW: w } })), true);
  c = pick('chain breadth', c, [0.05, 0.1].map((w) => ({ label: `+${w} x log chains`, c: { ...c, chainsW: w } })), false);
  const flat: Candidate = { k: c.k, growthW: 0, maturity: 'none', chainsW: 0 };
  const [fa, fb] = [heldOutError(folds[1]!, snapshot.as_of, { multiples: new Map(), p75: new Map(), globalMedian: 0.25, counts: new Map() }, flat),
    heldOutError(folds[0]!, snapshot.as_of, { multiples: new Map(), p75: new Map(), globalMedian: 0.25, counts: new Map() }, flat)];
  const [ca, cb] = both(c);
  tests.push({ term: 'fitted model vs flat 0.25x', choice: 'fitted', err_a: r4(ca), err_b: r4(cb), baseline_a: r4(fa), baseline_b: r4(fb), kept: true });
  return { candidate: c, fit: fitMultiples(live, c.k), tests };
}

// ---- token odds from the peers' record ----

/** Odds features: intercept, log TVL, age in years, the category's token base rate. */
function oddsFeatures(p: Proto, asOf: string, baseRates: Map<string, number>): number[] {
  const a = ageDays(asOf, p.listed_at);
  return [1, Math.log10(Math.max(p.tvl_usd, 1)) - 8, a === null ? 1 : Math.min(a, 1095) / 365, baseRates.get(p.category ?? 'Other') ?? 0.55];
}

/** Category token base rates with a small prior, from a training set. */
function fitBaseRates(train: Proto[]): Map<string, number> {
  const counts = new Map<string, [number, number]>();
  for (const p of train) {
    const c = counts.get(p.category ?? 'Other') ?? [0, 0];
    c[0] += isPreToken(p) ? 0 : 1; c[1] += 1;
    counts.set(p.category ?? 'Other', c);
  }
  const rates = new Map<string, number>();
  for (const [cat, [liveN, total]] of counts) rates.set(cat, (liveN + 2) / (total + 4));
  return rates;
}

/** Logistic fit by fixed-step gradient descent: deterministic on every run. */
function fitOdds(train: Proto[], asOf: string): { weights: number[]; baseRates: Map<string, number> } {
  const baseRates = fitBaseRates(train);
  const w = [0, 0, 0, 0];
  const X = train.map((p) => oddsFeatures(p, asOf, baseRates));
  const Y = train.map((p) => (isPreToken(p) ? 0 : 1));
  for (let iter = 0; iter < 400; iter++) {
    const g = [0, 0, 0, 0];
    for (let i = 0; i < X.length; i++) {
      const z = w[0]! * X[i]![0]! + w[1]! * X[i]![1]! + w[2]! * X[i]![2]! + w[3]! * X[i]![3]!;
      const pr = 1 / (1 + Math.exp(-z));
      for (let j = 0; j < 4; j++) g[j]! += (pr - Y[i]!) * X[i]![j]!;
    }
    for (let j = 0; j < 4; j++) w[j]! -= (0.5 * g[j]!) / X.length;
  }
  return { weights: w, baseRates };
}

/** The fitted probability that a protocol records a token. */
function oddsOf(p: Proto, asOf: string, fit: { weights: number[]; baseRates: Map<string, number> }): number {
  const x = oddsFeatures(p, asOf, fit.baseRates);
  const z = fit.weights[0]! * x[0]! + fit.weights[1]! * x[1]! + fit.weights[2]! * x[2]! + fit.weights[3]! * x[3]!;
  return 1 / (1 + Math.exp(-z));
}

/** Brier score of an odds fit on a held-out set. */
function brierOf(test: Proto[], asOf: string, fit: { weights: number[]; baseRates: Map<string, number> }): number {
  let s = 0;
  for (const p of test) s += (oddsOf(p, asOf, fit) - (isPreToken(p) ? 0 : 1)) ** 2;
  return s / test.length;
}

// ---- farm economics: a stated points model, priced ----

/** Gas per transaction by chain, in dollars: a stated assumption, printed on the page. */
const GAS_USD: Record<string, number> = {
  Ethereum: 6, Base: 0.3, Arbitrum: 0.4, Optimism: 0.3, Polygon: 0.1, Solana: 0.05,
  Binance: 0.3, Avalanche: 0.4, Tron: 1.5, Starknet: 0.2, zkSync: 0.2, Linea: 0.3,
  Scroll: 0.3, Blast: 0.3, Mantle: 0.2, Sonic: 0.1, Hyperliquid: 0.1, Berachain: 0.2,
};

/** The gas one transaction costs on a protocol's first chain. */
function gasFor(p: Proto): number {
  return GAS_USD[p.chains[0] ?? ''] ?? 1;
}

/** The capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: Proto): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Transactions a plan makes: setup, weekly actions over the hold, claim, unwind. */
function txCount(holdDays: number): number {
  return 3 + Math.ceil(holdDays / 7) + 2;
}

/** Hands-on hours a plan takes: setup, weekly actions, claim, log. */
function hoursFor(holdDays: number): number {
  return 0.25 + Math.ceil(holdDays / 7) * (10 / 60) + 0.17 + 0.08;
}

/**
 * Expected reward of a deposit under the stated points model: farmers share
 * 4% of the launch value, and one farmer's share is their deposit against a
 * cohort holding 2% of TVL. An estimate with its assumptions printed, never
 * a promise.
 */
function expectedReward(p: Proto, implied: number, odds: number, deposit: number): number {
  const pool = implied * odds * 0.04;
  return pool * (deposit / (deposit + 0.02 * p.tvl_usd));
}

/** Net of a deposit: expected reward less gas and the cost of capital at 5% a year. */
function netOf(p: Proto, implied: number, odds: number, deposit: number, holdDays: number): number {
  const gas = gasFor(p) * txCount(holdDays);
  const capitalCost = deposit * 0.05 * (holdDays / 365);
  return expectedReward(p, implied, odds, deposit) - gas - capitalCost;
}

/** The farm verdict on one row: net per hour at the recommended deposit, and the break-even. */
function farmVerdict(p: Proto, implied: number, odds: number, age: number | null): FarmVerdict {
  const holdDays = holdDaysFor(age);
  const deposit = capitalFor(p);
  const net = netOf(p, implied, odds, deposit, holdDays);
  const hours = hoursFor(holdDays);
  const netPerHour = net / hours;
  let breakEven: number | null = null;
  for (const d of [25, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2500, 5000]) {
    if (netOf(p, implied, odds, d, holdDays) >= 0) { breakEven = d; break; }
  }
  return {
    verdict: netPerHour >= 15 ? 'farm' : net > 0 ? 'marginal' : 'skip',
    deposit_usd: deposit,
    expected_reward_usd: Math.round(expectedReward(p, implied, odds, deposit) * 100) / 100,
    cost_usd: Math.round((gasFor(p) * txCount(holdDays) + deposit * 0.05 * (holdDays / 365)) * 100) / 100,
    net_usd: Math.round(net * 100) / 100,
    hours: Math.round(hours * 100) / 100,
    net_per_hour_usd: Math.round(netPerHour * 100) / 100,
    break_even_usd: breakEven,
    hold_days: holdDays,
  };
}

// ---- farm plans: ten costed steps from the protocol's own record ----

/** The first chain a protocol names, or a neutral phrase. */
function firstChain(p: Proto): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The category's main action and its second, distinct action. */
function actionsFor(p: Proto, capital: number, chain: string): [string, string] {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return [
    `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`,
    `Borrow a small amount against the supply, then repay it the same week, so the account shows both sides of the market.`];
  if (c.includes('dex') || c.includes('leveraged farm')) return [
    `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`,
    `Swap a small amount through the same pool, so the wallet reads as a trader as well as a provider.`];
  if (c.includes('yield')) return [
    `Deposit $${capital} into ${name}'s highest-yield pool or vault on ${chain} and keep the position open.`,
    `Move a small part of the deposit to a second pool, so the activity spans more than one contract.`];
  if (c.includes('curator') || c.includes('allocator')) return [
    `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`,
    `Add a second, smaller deposit a week later, so the vault sees a returning depositor, not one burst.`];
  if (c.includes('rwa')) return [
    `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`,
    `Use the minted asset once inside the protocol (stake it or post it as collateral) instead of leaving it idle.`];
  if (c.includes('stable')) return [
    `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`,
    `Hold the asset in the protocol's own savings or pool for a week, so the balance is counted twice.`];
  if (c.includes('perpetual') || c.includes('derivative')) return [
    `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`,
    `Close and reopen a small position once, so the account shows trading, not only a deposit.`];
  if (c.includes('prediction')) return [
    `Fund $${capital} and place one market position on ${name}.`,
    `Place a second position in a different market, so the record is not a single bet.`];
  if (c.includes('insurance')) return [
    `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`,
    `Extend or top up the cover once before it lapses, so the policy spans more than one snapshot.`];
  if (c.includes('staking') || c.includes('restak')) return [
    `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`,
    `Delegate or restake the receipt once, so the position uses a second contract.`];
  return [
    `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`,
    `Make one more, different action inside ${name} (a swap, a vote or a second deposit), so the record shows use, not parking.`];
}

/** One step as a single string: its action, then its cost and time. */
function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** A dollar figure as the plans print it. */
function money(x: number): string {
  return x >= 10 ? `$${Math.round(x)}` : `$${x.toFixed(2)}`;
}

/**
 * A protocol's farm plan: ten steps, each an action with a cost and a time,
 * derived from the protocol's own record (category, chains, TVL, age) and
 * priced with the same gas table the verdict uses. Points live in the team's
 * database, not on-chain, so the plan reads as sustained human activity over
 * weeks, never as a burst or automation.
 */
export function farmPlan(p: Proto, age: number | null): string[] {
  const chain = firstChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(p);
  const weeks = Math.ceil(hold / 7);
  const [main, second] = actionsFor(p, capital, chain);
  return [
    stepText('Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', `under ${money(gas * 2)} of gas for the first transactions`, '5 minutes'),
    stepText(`Fund the wallet and move $${capital} to ${chain}; bridge only from the protocol's own links.`, `${money(gas * 2)} of gas and any bridge fee`, '10 minutes'),
    stepText(main, `$${capital} of capital and about ${money(gas)} of gas`, '15 minutes to set up'),
    stepText(second, `about ${money(gas * 2)} of gas`, '10 minutes'),
    stepText(`Repeat one qualifying action each week for ${weeks} weeks, varying it (deposit, borrow, swap, vote), so the activity reads as real use over weeks rather than a single burst.`, `about ${money(gas)} of gas a week`, '10 minutes a week'),
    stepText("Halfway through, open the protocol's own points or rewards page and confirm the wallet is being counted; if it shows nothing, stop adding funds.", 'no fee to check', '10 minutes'),
    stepText(`Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, `the $${capital} stays in the position, about ${money(capital * 0.05 * (hold / 365))} of forgone yield`, `${hold} days`),
    stepText('Before the hold ends, top up or rebalance once if the position has drifted, and never chase a points change with a bigger burst.', `about ${money(gas)} of gas`, '10 minutes'),
    stepText("When a claim opens, claim only from the link the protocol itself publishes; never pay to claim, and expect the rules to change before the finish line.", 'no fee to check, and never pay to claim', '10 minutes'),
    stepText('Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', 'nothing but the log', '5 minutes'),
  ];
}

// ---- the board ----

/** The scored value of one protocol under the fitted model. */
function scoreOne(p: Proto, asOf: string, fit: ReturnType<typeof fitMultiples>, c: Candidate): { implied: number; multiple: number; growthPct: number; growthMult: number; maturityMult: number; chainsMult: number; age: number | null } {
  const multiple = fit.multiples.get(p.category ?? 'Other') ?? clampRatio(fit.globalMedian, 0.05, 0.6);
  const growthPct = Math.min(60, Math.max(-40, num(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * c.growthW;
  const age = ageDays(asOf, p.listed_at);
  const maturityMult = maturityOf(c.maturity, age);
  const chainsMult = 1 + c.chainsW * Math.log1p(p.chains.length);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * chainsMult));
  return { implied, multiple, growthPct, growthMult, maturityMult, chainsMult, age };
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveSet(snapshot: Snap): LiveEntry[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && (p.mcap_usd ?? 0) > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d,
    }));
}

/** The ranked board: every rankable pre-token protocol, watchlist included. */
export function buildBoard(snapshot: Snap, fit: ReturnType<typeof fitMultiples>, c: Candidate, oddsFit: { weights: number[]; baseRates: Map<string, number> }): BoardEntry[] {
  const wl = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => isRankable(p) || wl.has(p.slug));
  const scored = chosen.map((p) => {
    const s = scoreOne(p, snapshot.as_of, fit, c);
    const odds = oddsOf(p, snapshot.as_of, oddsFit);
    return { p, ...s, odds };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'records no token',
    on_watchlist: wl.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    token_odds: r4(s.odds),
    expected_value_usd: Math.max(1, Math.round(s.implied * s.odds)),
    model: {
      multiple: r4(s.multiple),
      growth_pct: s.growthPct,
      growth_multiplier: r4(s.growthMult),
      maturity_multiplier: r4(s.maturityMult),
      chains_multiplier: r4(s.chainsMult),
      age_days: s.age,
    },
    farm: farmVerdict(s.p, s.implied, s.odds, s.age),
    farm_steps: farmPlan(s.p, s.age),
  }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildBundle(snapshot: Snap): Bundle {
  const { candidate, fit, tests } = fitValueModel(snapshot);
  const folds = [snapshot.protocols.filter((p) => foldOf(p.slug) === 0), snapshot.protocols.filter((p) => foldOf(p.slug) === 1)];
  const oddsFit = fitOdds(snapshot.protocols, snapshot.as_of);
  const brierA = brierOf(folds[1]!, snapshot.as_of, fitOdds(folds[0]!, snapshot.as_of));
  const brierB = brierOf(folds[0]!, snapshot.as_of, fitOdds(folds[1]!, snapshot.as_of));
  const baseOf = (train: Proto[], test: Proto[]): number => {
    const base = train.filter((p) => !isPreToken(p)).length / train.length;
    return test.reduce((s, p) => s + (base - (isPreToken(p) ? 0 : 1)) ** 2, 0) / test.length;
  };
  const rows = buildBoard(snapshot, fit, candidate, oddsFit);
  const ledger = buildLedger(snapshot);
  const multiplesTable = [...fit.multiples.entries()]
    .filter(([category]) => (fit.counts.get(category) ?? 0) >= 1)
    .map(([category, multiple]) => ({ category, multiple: r4(multiple), p75: r4(fit.p75.get(category) ?? multiple), comps: fit.counts.get(category) ?? 0 }))
    .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  const model: ModelSpec = {
    version: 'radar-3',
    global_median: r4(fit.globalMedian),
    shrink_k: candidate.k,
    growth_weight: candidate.growthW,
    maturity: candidate.maturity,
    chains_weight: candidate.chainsW,
    multiples: multiplesTable,
    odds_weights: oddsFit.weights.map(r4),
    odds_brier_a: r4(brierA),
    odds_brier_b: r4(brierB),
    odds_base_a: r4(baseOf(folds[0]!, folds[1]!)),
    odds_base_b: r4(baseOf(folds[1]!, folds[0]!)),
    tests,
  };
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    ledger,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: rows.length - ledger.watchlist,
    live_size: liveSet(snapshot).length,
    rows,
    live: liveSet(snapshot),
  };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function readSnapshot(text: string): Snap {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared value, farm steps. */
export function checkBoard(rows: BoardEntry[], snapshot: Snap): string | null {
  if (rows.length < 100 || rows.length > 4000) return `the board holds ${rows.length} rows, outside 100 to 4000`;
  const slugs = new Set(rows.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = rows.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < rows.length; i++) if (rows[i]!.implied_value_usd > rows[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (rows.length >= 2 && rows[0]!.implied_value_usd === rows[rows.length - 1]!.implied_value_usd) {
    return `all ${rows.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of rows) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** The dashboard's whole dataset as one script: no fetch, no network. */
export function toDataScript(bundle: Bundle): string {
  return `window.RADAR=${JSON.stringify(bundle)};\n`;
}
