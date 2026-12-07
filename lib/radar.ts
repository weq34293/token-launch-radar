// Token Radar, radar-5: one sealed snapshot in, one ranked board out.
//
// The board ranks every pre-token protocol the house rule lets through — all
// 40 watchlist slugs, the early protocols below the $50M floor, and the
// off-list ones above it — by implied value: what a launch would be worth,
// weighted by the odds a token is ever recorded.
//
//   implied value = value if a token launches x token odds
//   value if a token launches = exp(a + b ln TVL + category effect),
//     fitted by Huber IRLS on every priced comp (a recorded market cap,
//     bridges, staking wrappers and exchanges set aside)
//   token odds = (F(oldest cohort) - F(age)) / (1 - F(age)),
//     F a logit on years listed, ln TVL, 7-day growth, category, family
//     and whether the family already records a token, fitted on every
//     dated peer that could rank or already records a token. The odds are
//     the peers' record, not a forecast.
//
// Every term of both models is fitted on this snapshot at runtime. Value
// terms must lower the held-out miss in three tests (two-fold,
// leave-one-out and walk-forward); odds terms must lower the Brier score
// in ten-fold and walk-forward, with AUC printed beside it. A placebo
// term is tested too and must not help. The terms that fail are printed
// on the page, not used. All three snapshot signals — TVL, 7-day growth
// and no-token age — drive every row: growth and age enter through the
// odds when the value tests leave them out. Nothing names a protocol.
//
// Uncertainty is printed, not hidden: value bands from walk-forward
// residuals with coverage measured on later walk-forward residuals, rank
// ranges and coefficient errors from 200 bootstrap refits. Farm verdicts
// price a stated pro-rata scenario — the drop pool is shared across the
// protocol's whole TVL plus an assumed crowd of competing farming
// deposits — net of fees and a T-bill carry,
// with break-evens and an exit rule read off the snapshot's own 7-day
// moves. The dashboard refits both models in the browser from the same
// data and checks its table against board.json, so the board, the page
// and the screenshots agree.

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

/** One model term's held-out record: errors with and without it, and whether it stayed. */
export interface TermTest {
  term: string;
  test_a: number; // held-out error with the term (value: two-fold miss; odds: ten-fold Brier)
  test_b: number; // value: leave-one-out miss; odds: walk-forward Brier
  test_c: number | null; // value: walk-forward miss; odds: unused
  base_a: number; // held-out error without it
  base_b: number;
  base_c: number | null;
  acc_a: number | null; // share called right, odds terms only
  acc_b: number | null;
  auc_a: number | null; // odds terms only: ten-fold AUC with the term
  auc_b: number | null; // odds terms only: walk-forward AUC with the term
  kept: boolean;
  control: boolean; // a placebo: kept must stay false
}

/** A fitted coefficient with its bootstrap standard error. */
export interface Coef { name: string; value: number; se: number }

/** The value model: a Huber size curve with shrunk category effects, terms chosen held-out. */
export interface ValueModel {
  comps: number;
  comps_dated: number;
  huber_c: number; // the Huber constant the three held-out tests chose
  coefs: Coef[];
  category_effects: { category: string; effect: number; comps: number }[];
  terms: TermTest[];
  flat_miss: [number, number, number]; // two-fold, leave-one-out, walk-forward
  model_miss: [number, number, number];
  flat_rmse: [number, number, number]; // RMSE of log10 cap, same three tests
  model_rmse: [number, number, number];
  kept_terms: string[];
  base_multiple_at_100m: number;
  size_slope: number;
  size_slope_se: number;
}

/** The odds model: a logit on the peers' record, hazard-read as ever-odds. */
export interface OddsModel {
  peers: number;
  peers_token: number;
  coefs: Coef[];
  category_offsets: { category: string; offset: number; peers: number }[];
  family_offsets: { family: string; offset: number; peers: number }[];
  parent_effect: number | null; // exp(beta) of the family-records-a-token term, when kept
  parent_peers: number; // peers whose family records a token
  parent_peer_rate: number; // share of them recording a token
  other_peer_rate: number; // share of the other peers recording a token
  terms: TermTest[];
  base_brier: [number, number]; // ten-fold, walk-forward
  model_brier: [number, number];
  base_auc: [number, number];
  model_auc: [number, number];
  base_acc: [number, number];
  model_acc: [number, number];
  kept_terms: string[];
  t_ref_years: number;
}

/** How honest the printed bands are: fitted on earlier walk-forward residuals, measured on later ones. */
export interface Calibration {
  within_3x: [number, number]; // share within x3: band-fit residuals, later measured residuals
  in_p25_p75: [number, number]; // stated 50%
  in_p10_p90: [number, number]; // stated 80%
  band_q: [number, number, number, number]; // walk-forward residual quantiles q10 q25 q75 q90 (log)
  band_residuals: number; // residuals the bands were fitted on
  measured_residuals: number; // later residuals the coverage was measured on
}

/** The farm scenario every verdict is priced under. */
export interface FarmScenario {
  deposit_usd: number; // the plan-size cap; a plan deposits 0.02% of TVL up to it
  plan_share: number; // deposit as a share of TVL before the cap
  deposit_floor_usd: number;
  tiers: number[];
  drop_share: number;
  horizon_weeks: number;
  tbill_rate: number;
  farm_net_per_hour: number;
  crowd_share: number; // competing farming deposits as a share of TVL
  crowd_cap_usd: number; // the crowd assumption's cap
  setup_minutes: number; // hands-on setup plus exit
  weekly_minutes: number; // hands-on minutes per week
  exit_drop_pct: number; // snapshot 5th percentile of 7-day moves, as a positive %
}

/** One farm step: when, what, what it costs, how long, how many transactions. */
export interface FarmStep { when: string; text: string; cost_usd: number; cost_fixed_usd: number; cost_pct: number; minutes: number; tx: number }

/** The farm verdict priced on one row under the default scenario. */
export interface FarmVerdict {
  verdict: 'farm' | 'marginal' | 'skip';
  deposit_usd: number;
  crowd_usd: number; // the competing farming deposits assumed beside the protocol's TVL
  drop_usd: number;
  fees_usd: number;
  carry_usd: number;
  net_usd: number; // drop less fees
  net_after_carry_usd: number; // drop less fees and the T-bill carry
  hours: number;
  net_per_hour_usd: number;
  break_even_drop_share: number | null; // drop share where fees are covered
  farm_drop_share: number | null; // drop share where the FARM bar clears
  break_even_implied_usd: number | null; // implied value where the FARM bar clears
  break_even_deposit_usd: number | null; // smallest ladder deposit that clears the FARM bar
  exit_tvl_usd: number;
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
  lane: 'watchlist' | 'early' | 'off-list';
  age_days: number | null;
  implied_value_usd: number;
  value_if_launches_usd: number;
  token_odds: number;
  expected_value_usd: number;
  implied_p25_usd: number;
  implied_p75_usd: number;
  implied_p10_usd: number;
  implied_p90_usd: number;
  rank_low: number;
  rank_high: number;
  model: {
    multiple: number;
    size_factor: number;
    category_effect: number;
    odds_f_age: number;
    odds_f_ref: number;
    parent_token: boolean; // another protocol in its family records a token
    parent_odds_ratio: number | null; // odds with the parent term over odds without it
  };
  farm: FarmVerdict;
  farm_steps: string[];
  steps: FarmStep[];
}

/** One priced comp for the Token trades view and the detail peers table. */
export interface CompEntry {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  cap_tvl: number;
  model_heldout_usd: number;
  miss: number; // model / actual
  listed_at: string | null;
}

/** The coverage ledger: every protocol in the snapshot, classified once. */
export interface Ledger {
  total: number;
  ranked_watchlist: number;
  ranked_early: number;
  ranked_offlist: number;
  priced_comps: number;
  recorded_not_priced: number;
  out_bridge: number;
  out_staking: number;
  out_exchange: number;
  out_versioned: number;
  set_aside_named: { name: string; tvl_usd: number; why: string }[];
}

/** Live checks the page recomputes and prints. */
export interface Checks {
  total_implied_usd: number;
  total_tvl_usd: number;
  checksum: string;
  watchlist_covered: number;
  farm_count: number;
  marginal_count: number;
  skip_count: number;
}

/** Everything the dashboard renders, plus the refit payload. */
export interface Bundle {
  as_of: string;
  source: string;
  floor_usd: number;
  version: string;
  value: ValueModel;
  odds: OddsModel;
  calibration: Calibration;
  scenario: FarmScenario;
  ledger: Ledger;
  checks: Checks;
  watchlist_size: number;
  board_size: number;
  rows: BoardEntry[];
  comps: CompEntry[];
  gas_usd: Record<string, number>;
  refit: {
    cats: string[];
    fams: string[]; // families with a shrunk offset in the odds model
    comps: number[][]; // lnTVL, lnCap, catIdx, growthFrac, ageYears, lnChains, listedOrd
    peers: number[][]; // ageYears, lnTVL, growthFrac, catIdx, y, listedOrd, parentToken, lnChains, famIdx
    placebo_comps: number[]; // another row's growth, aligned with comps
    placebo_peers: number[];
    value_terms: string[];
    odds_terms: string[];
    category_ridge_k: number;
    odds_ridge_k: number;
    huber_c: number;
    huber_iters: number;
    t_ref_years: number;
  };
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

/** Days since the epoch for a date string, for walk-forward splits. */
export function dateOrd(d: string | null): number {
  if (d === null) return 0;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / DAY_MS) : 0;
}

/** The middle value of a sorted list; the average of the middle two when even. */
export function medianOf(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A quantile of a sorted list by linear interpolation. */
export function quantileOf(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Round to 4 decimals, the precision the board prints. */
function r4(x: number): number {
  return Math.round(x * 1e4) / 1e4;
}

/** Round to 2 decimals (money). */
function r2(x: number): number {
  return Math.round(x * 1e2) / 1e2;
}

/** FNV-1a 32-bit hash of a string, as 8 hex digits: the board's checksum. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** mulberry32: a small seeded generator, so bootstrap refits are the same bytes every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

/** Why a set-aside protocol is never ranked, in the ledger's words. */
function setAsideWhy(p: Proto): string {
  if (p.category === 'CEX') return 'an exchange: its token prices the exchange';
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge') return 'a bridge: it custodies a traded asset';
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') return 'a staking wrapper of a traded asset';
  return 'a versioned or wrapped form of a traded token';
}

/** The coverage ledger over the whole snapshot, in the groups the page prints. */
export function buildLedger(snapshot: Snap, pricedComps: number): Ledger {
  const wl = new Set(snapshot.watchlist);
  const led: Ledger = {
    total: snapshot.protocols.length, ranked_watchlist: 0, ranked_early: 0, ranked_offlist: 0,
    priced_comps: pricedComps, recorded_not_priced: 0,
    out_bridge: 0, out_staking: 0, out_exchange: 0, out_versioned: 0, set_aside_named: [],
  };
  const setAside: Proto[] = [];
  for (const p of snapshot.protocols) {
    const cls = classify(p);
    if (cls === 'traded') continue;
    if (cls === 'rankable' || wl.has(p.slug)) {
      if (wl.has(p.slug)) led.ranked_watchlist++;
      else if (p.tvl_usd >= snapshot.floor_usd) led.ranked_offlist++;
      else led.ranked_early++;
      continue;
    }
    setAside.push(p);
    if (p.category === 'Bridge' || p.category === 'Canonical Bridge') led.out_bridge++;
    else if (p.category === 'CEX') led.out_exchange++;
    else if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') led.out_staking++;
    else led.out_versioned++;
  }
  const traded = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  led.recorded_not_priced = traded - pricedComps;
  led.set_aside_named = setAside
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 6)
    .map((p) => ({ name: p.name, tvl_usd: p.tvl_usd, why: setAsideWhy(p) }));
  return led;
}

// ---- small dense linear algebra: ridge solves by Gaussian elimination ----

/** Solve A x = b for a small dense A, by Gaussian elimination with partial pivoting. */
// Linear algebra on flat row-major arrays. The accumulation order is the
// plain nested-loop order (row, then j, then k), so results are identical
// to the naive form bit for bit; the browser refit repeats the same loops.

/** Solve A x = b by Gaussian elimination with partial pivoting. */
function solveLinear(A: Float64Array, b: ArrayLike<number>, n: number): Float64Array {
  const M = new Float64Array(n * (n + 1));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) M[i * (n + 1) + j] = A[i * n + j]!;
    M[i * (n + 1) + n] = b[i]!;
  }
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r * (n + 1) + col]!) > Math.abs(M[piv * (n + 1) + col]!)) piv = r;
    if (piv !== col) {
      for (let c = 0; c <= n; c++) { const t = M[col * (n + 1) + c]!; M[col * (n + 1) + c] = M[piv * (n + 1) + c]!; M[piv * (n + 1) + c] = t; }
    }
    const d = M[col * (n + 1) + col]! || 1e-12;
    for (let r = col + 1; r < n; r++) {
      const f = M[r * (n + 1) + col]! / d;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r * (n + 1) + c]! -= f * M[col * (n + 1) + c]!;
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r * (n + 1) + n]!;
    for (let c = r + 1; c < n; c++) s -= M[r * (n + 1) + c]! * x[c]!;
    x[r] = s / (M[r * (n + 1) + r]! || 1e-12);
  }
  return x;
}

function toFlat(X: number[][]): { Xf: Float64Array; n: number; p: number } {
  const n = X.length;
  const p = X[0]!.length;
  const Xf = new Float64Array(n * p);
  for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) Xf[i * p + j] = X[i]![j]!;
  return { Xf, n, p };
}

function ridgeFitFlat(Xf: Float64Array, n: number, p: number, y: ArrayLike<number>, penalty: ArrayLike<number>): Float64Array {
  const A = new Float64Array(p * p);
  const b = new Float64Array(p);
  for (let i = 0; i < n; i++) {
    const io = i * p;
    const yi = y[i]!;
    for (let j = 0; j < p; j++) {
      const xij = Xf[io + j]!;
      b[j]! += xij * yi;
      for (let k = 0; k < p; k++) A[j * p + k]! += xij * Xf[io + k]!;
    }
  }
  for (let j = 0; j < p; j++) A[j * p + j]! += penalty[j]!;
  return solveLinear(A, b, p);
}

/** Ridge fit: minimize |y - Xb|^2 + sum(penalty_j * b_j^2). */
export function ridgeFit(X: number[][], y: number[], penalty: number[]): number[] {
  const { Xf, n, p } = toFlat(X);
  return Array.from(ridgeFitFlat(Xf, n, p, y, penalty));
}

/** Huber tuning grid and iteration cap: one definition for the fit and the browser refit. */
const HUBER_GRID = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.2, 1.345, 1.7, 2.0];
const HUBER_ITERS = 50;

/**
 * Huber IRLS fit: ridge-penalized least squares reweighted so a comp whose
 * cap sits far from the size curve cannot drag the curve. The scale is
 * 1.4826 x the median absolute residual, refreshed each iteration; the
 * fit is deterministic and the browser refit repeats it step for step. A
 * warm start (the full-data fit) reaches the same optimum in fewer
 * iterations and is used only for held-out test fits, never for the
 * printed model.
 */
export function huberFit(X: number[][], y: number[], penalty: number[], c: number, start?: ArrayLike<number>): number[] {
  const { Xf, n, p } = toFlat(X);
  let beta = start ? Float64Array.from(start) : ridgeFitFlat(Xf, n, p, y, penalty);
  const resid = new Float64Array(n);
  const w = new Float64Array(n);
  for (let iter = 0; iter < HUBER_ITERS; iter++) {
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < p; j++) s += Xf[i * p + j]! * beta[j]!;
      resid[i] = y[i]! - s;
    }
    const scale = 1.4826 * medianOf(Array.from(resid, (r) => Math.abs(r)).sort((a, b) => a - b));
    for (let i = 0; i < n; i++) w[i] = resid[i] === 0 || scale === 0 ? 1 : Math.min(1, (c * scale) / Math.abs(resid[i]!));
    const A = new Float64Array(p * p);
    const b = new Float64Array(p);
    for (let i = 0; i < n; i++) {
      const io = i * p;
      const wi = w[i]!;
      const yi = y[i]!;
      for (let j = 0; j < p; j++) {
        const xij = Xf[io + j]!;
        b[j]! += wi * xij * yi;
        for (let k = 0; k < p; k++) A[j * p + k]! += wi * xij * Xf[io + k]!;
      }
    }
    for (let j = 0; j < p; j++) A[j * p + j]! += penalty[j]!;
    const next = solveLinear(A, b, p);
    let moved = 0;
    for (let j = 0; j < p; j++) moved = Math.max(moved, Math.abs(next[j]! - beta[j]!));
    beta = next;
    if (moved < 1e-10) break;
  }
  return Array.from(beta);
}

/** Logistic fit by IRLS with a ridge penalty: deterministic on every run. */
export function logitFit(X: number[][], y: number[], penalty: number[], start?: ArrayLike<number>): number[] {
  const { Xf, n, p } = toFlat(X);
  const beta = start ? Float64Array.from(start) : new Float64Array(p);
  for (let iter = 0; iter < 60; iter++) {
    const A = new Float64Array(p * p);
    const g = new Float64Array(p);
    for (let i = 0; i < n; i++) {
      const io = i * p;
      let z = 0;
      for (let j = 0; j < p; j++) z += Xf[io + j]! * beta[j]!;
      const pr = 1 / (1 + Math.exp(-z));
      const w = Math.max(pr * (1 - pr), 1e-6);
      const yi = y[i]!;
      for (let j = 0; j < p; j++) {
        const xij = Xf[io + j]!;
        g[j]! += xij * (yi - pr);
        for (let k = 0; k < p; k++) A[j * p + k]! += xij * w * Xf[io + k]!;
      }
    }
    for (let j = 0; j < p; j++) { A[j * p + j]! += penalty[j]!; g[j]! -= penalty[j]! * beta[j]!; }
    const step = solveLinear(A, g, p);
    let moved = 0;
    for (let j = 0; j < p; j++) { beta[j]! += step[j]!; moved = Math.max(moved, Math.abs(step[j]!)); }
    if (moved < 1e-10) break;
  }
  return Array.from(beta);
}

/** sigmoid(z), kept inside (0, 1). */
function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

// ---- the value model: a size curve with shrunk category effects ----

/** Categories whose recorded cap prices infrastructure or a wrapper, never a launch. */
const COMP_EXCLUDED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Priced comps: every protocol with an observed market cap, infrastructure set aside. */
export function valueComps(snapshot: Snap): Proto[] {
  return snapshot.protocols.filter(
    (p) => (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0 && !(p.category !== null && COMP_EXCLUDED.has(p.category)),
  );
}

/** 7-day growth as a clamped fraction: a spike is not a trend. */
export function growthFrac(p: Proto): number {
  return Math.min(60, Math.max(-40, num(p.change_7d, 0))) / 100;
}

/** Age in years at the snapshot, capped at 6; 1 when unlisted in the record. */
export function ageYears(asOf: string, p: Proto): number {
  const d = ageDays(asOf, p.listed_at);
  return d === null ? 1 : Math.min(d / 365, 6);
}

/** The design row of one protocol for a term set, over the category list. */
export function valueRow(p: Proto, asOf: string, cats: string[], terms: string[], placeboGrowth: number): number[] {
  const row = [1, Math.log(Math.max(p.tvl_usd, 1))];
  if (terms.includes('category')) for (const c of cats) row.push((p.category ?? 'Other') === c ? 1 : 0);
  if (terms.includes('growth')) row.push(growthFrac(p));
  if (terms.includes('age')) row.push(ageYears(asOf, p));
  if (terms.includes('chains')) row.push(Math.log(Math.max(p.chains.length, 1)));
  if (terms.includes('placebo')) row.push(placeboGrowth);
  return row;
}

/** Ridge penalties for a term set: category effects shrunk by k pseudo-observations. */
export function valuePenalty(cats: string[], terms: string[], k: number): number[] {
  const pen = [0, 0];
  if (terms.includes('category')) for (let i = 0; i < cats.length; i++) pen.push(k);
  if (terms.includes('growth')) pen.push(0);
  if (terms.includes('age')) pen.push(0);
  if (terms.includes('chains')) pen.push(0);
  if (terms.includes('placebo')) pen.push(0);
  return pen;
}

/** Median fold error of log-cap predictions: x2.53 means the typical miss is 2.53x. */
export function foldMiss(predLog: number[], actLog: number[]): number {
  const errs = predLog.map((v, i) => Math.abs(v - actLog[i]!)).sort((a, b) => a - b);
  return Math.exp(medianOf(errs));
}

/** RMSE of log10 cap: the spread of the miss, beside its median. */
export function rmseLog10(predLog: number[], actLog: number[]): number {
  let s = 0;
  for (let i = 0; i < actLog.length; i++) s += (predLog[i]! - actLog[i]!) ** 2;
  return Math.sqrt(s / actLog.length) / Math.LN10;
}

/** Fit a value term set on comps (Huber) and predict log caps for `rows`. */
export function valuePredict(
  train: Proto[], rows: Proto[], asOf: string, cats: string[], terms: string[], k: number, c: number,
  placeboOf: (p: Proto) => number, start?: ArrayLike<number>,
): { beta: number[]; pred: number[] } {
  const X = train.map((p) => valueRow(p, asOf, cats, terms, placeboOf(p)));
  const y = train.map((p) => Math.log(p.mcap_usd!));
  const beta = huberFit(X, y, valuePenalty(cats, terms, k), c, start);
  const pred = rows.map((p) => valueRow(p, asOf, cats, terms, placeboOf(p)).reduce((s, v, j) => s + v * beta[j]!, 0));
  return { beta, pred };
}

/** The walk-forward split: train on comps listed before the median date (undated comps train, never test). */
export function wfSplit(comps: Proto[]): { train: Proto[]; test: Proto[] } {
  const ords = comps.filter((p) => p.listed_at !== null).map((p) => dateOrd(p.listed_at)).sort((a, b) => a - b);
  const cut = ords[Math.floor(ords.length / 2)]!;
  return {
    train: comps.filter((p) => p.listed_at === null || dateOrd(p.listed_at) < cut),
    test: comps.filter((p) => p.listed_at !== null && dateOrd(p.listed_at) >= cut),
  };
}

/** Two-fold, leave-one-out and walk-forward miss and RMSE of a value term set. */
export function valueTests(
  comps: Proto[], asOf: string, cats: string[], terms: string[], k: number, c: number,
  placeboOf: (p: Proto) => number,
): { miss: [number, number, number]; rmse: [number, number, number]; looPred: number[]; tfPred: number[] } {
  const act = comps.map((p) => Math.log(p.mcap_usd!));
  const X = comps.map((p) => valueRow(p, asOf, cats, terms, placeboOf(p)));
  const pen = valuePenalty(cats, terms, k);
  const full = huberFit(X, act, pen, c);
  const fitOn = (idxs: number[]): number[] => huberFit(idxs.map((i) => X[i]!), idxs.map((i) => act[i]!), pen, c, full);
  const predOf = (beta: number[], i: number): number => X[i]!.reduce((s, v, j) => s + v * beta[j]!, 0);
  const foldOf = (slug: string): number => Number.parseInt(fnv1a(slug), 16) % 2;
  const tfPred = new Array<number>(comps.length).fill(0);
  for (let f = 0; f < 2; f++) {
    const beta = fitOn(comps.flatMap((p, i) => (foldOf(p.slug) !== f ? [i] : [])));
    comps.forEach((p, i) => { if (foldOf(p.slug) === f) tfPred[i] = predOf(beta, i); });
  }
  const looPred = comps.map((_, i) => predOf(fitOn(comps.flatMap((_, j) => (j !== i ? [j] : []))), i));
  const idxOf = new Map(comps.map((p, i) => [p.slug, i]));
  const { train, test } = wfSplit(comps);
  const wfBeta = fitOn(train.map((p) => idxOf.get(p.slug)!));
  const wfPred = test.map((p) => predOf(wfBeta, idxOf.get(p.slug)!));
  const testAct = test.map((p) => Math.log(p.mcap_usd!));
  return {
    miss: [foldMiss(tfPred, act), foldMiss(looPred, act), foldMiss(wfPred, testAct)],
    rmse: [rmseLog10(tfPred, act), rmseLog10(looPred, act), rmseLog10(wfPred, testAct)],
    looPred, tfPred,
  };
}

/** The flat baseline: one median cap/TVL multiple for every comp, on the same three tests. */
function flatTests(comps: Proto[]): { miss: [number, number, number]; rmse: [number, number, number] } {
  const act = comps.map((p) => Math.log(p.mcap_usd!));
  const medOf = (rows: Proto[]): number => medianOf(rows.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b));
  const foldOf = (slug: string): number => Number.parseInt(fnv1a(slug), 16) % 2;
  const tfPred = comps.map((p) => Math.log(p.tvl_usd * medOf(comps.filter((q) => foldOf(q.slug) !== foldOf(p.slug)))));
  const looPred = comps.map((p, i) => Math.log(p.tvl_usd * medOf(comps.filter((_, j) => j !== i))));
  const { train, test } = wfSplit(comps);
  const wfPred = test.map((p) => Math.log(p.tvl_usd * medOf(train)));
  const testAct = test.map((p) => Math.log(p.mcap_usd!));
  return {
    miss: [foldMiss(tfPred, act), foldMiss(looPred, act), foldMiss(wfPred, testAct)],
    rmse: [rmseLog10(tfPred, act), rmseLog10(looPred, act), rmseLog10(wfPred, testAct)],
  };
}

// ---- the odds model: the peers' record as a logit ----

/** Peers: dated protocols that could rank or already record a token. */
export function oddsPeers(snapshot: Snap): Proto[] {
  return snapshot.protocols.filter((p) => p.listed_at !== null && (isRankable(p) || !isPreToken(p)));
}

/** A protocol's family: the first word of its name, lowercased — Aave V3 and Aave Horizon share one. */
export function familyKey(p: Proto): string {
  return (p.name.split(/\s+/)[0] ?? p.slug).toLowerCase();
}

/** Whether another protocol in the family records a token: the family's token already exists. */
export function parentTokenOf(snapshot: Snap): Map<string, boolean> {
  const famHasToken = new Map<string, string[]>(); // family -> slugs recording a token
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    const k = familyKey(p);
    const list = famHasToken.get(k) ?? [];
    list.push(p.slug);
    famHasToken.set(k, list);
  }
  const out = new Map<string, boolean>();
  for (const p of snapshot.protocols) {
    const list = famHasToken.get(familyKey(p)) ?? [];
    out.set(p.slug, list.some((s) => s !== p.slug));
  }
  return out;
}

/** Families with at least three peers earn a shrunk offset; the rest share the baseline. */
export function familyList(peers: Proto[]): string[] {
  const counts = new Map<string, number>();
  for (const p of peers) counts.set(familyKey(p), (counts.get(familyKey(p)) ?? 0) + 1);
  return [...counts.entries()].filter(([, n]) => n >= 3).map(([k]) => k).sort();
}

/** The design row of one peer for an odds term set. */
export function oddsRow(
  p: Proto, asOf: string, cats: string[], fams: string[], terms: string[],
  placeboGrowth: number, parentToken: boolean,
): number[] {
  const row = [1];
  if (terms.includes('age')) row.push(ageYears(asOf, p));
  if (terms.includes('size')) row.push(Math.log(Math.max(p.tvl_usd, 1)));
  if (terms.includes('growth')) row.push(growthFrac(p));
  if (terms.includes('category')) for (const c of cats) row.push((p.category ?? 'Other') === c ? 1 : 0);
  if (terms.includes('family')) for (const f of fams) row.push(familyKey(p) === f ? 1 : 0);
  if (terms.includes('parent')) row.push(parentToken ? 1 : 0);
  if (terms.includes('chains')) row.push(Math.log(Math.max(p.chains.length, 1)));
  if (terms.includes('placebo')) row.push(placeboGrowth);
  return row;
}

/** Ridge penalties for an odds term set: category and family offsets shrunk, the rest free. */
export function oddsPenalty(cats: string[], fams: string[], terms: string[], k: number): number[] {
  const pen = [0];
  if (terms.includes('age')) pen.push(0);
  if (terms.includes('size')) pen.push(0);
  if (terms.includes('growth')) pen.push(0);
  if (terms.includes('category')) for (let i = 0; i < cats.length; i++) pen.push(k);
  if (terms.includes('family')) for (let i = 0; i < fams.length; i++) pen.push(k);
  if (terms.includes('parent')) pen.push(0);
  if (terms.includes('chains')) pen.push(0);
  if (terms.includes('placebo')) pen.push(0);
  return pen;
}

/** Brier score and share called right of probabilities against 0/1 outcomes. */
export function brierAcc(probs: number[], y: number[]): [number, number] {
  let b = 0;
  let right = 0;
  for (let i = 0; i < y.length; i++) {
    b += (probs[i]! - y[i]!) ** 2;
    if ((probs[i]! >= 0.5 ? 1 : 0) === y[i]) right++;
  }
  return [b / y.length, right / y.length];
}

/** AUC by the rank statistic: the chance a token peer outranks a no-token peer. */
export function aucOf(probs: number[], y: number[]): number {
  const order = probs.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(probs.length).fill(0);
  let t = 0;
  while (t < order.length) {
    let u = t;
    while (u + 1 < order.length && order[u + 1]!.v === order[t]!.v) u++;
    const avg = (t + u) / 2 + 1;
    for (let s = t; s <= u; s++) ranks[order[s]!.i] = avg;
    t = u + 1;
  }
  let sumPos = 0;
  let nPos = 0;
  for (let i = 0; i < y.length; i++) if (y[i] === 1) { sumPos += ranks[i]!; nPos++; }
  const nNeg = y.length - nPos;
  return nPos === 0 || nNeg === 0 ? 0.5 : (sumPos - (nPos * (nPos + 1)) / 2) / (nPos * nNeg);
}

/** Ten-fold and walk-forward Brier, accuracy and AUC of an odds term set. */
export function oddsTests(
  peers: Proto[], asOf: string, cats: string[], fams: string[], terms: string[], k: number,
  placeboOf: (p: Proto) => number, parentOf: (p: Proto) => boolean,
): { brier: [number, number]; acc: [number, number]; auc: [number, number] } {
  const y = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const X = peers.map((p) => oddsRow(p, asOf, cats, fams, terms, placeboOf(p), parentOf(p)));
  const pen = oddsPenalty(cats, fams, terms, k);
  const full = logitFit(X, y, pen);
  const fitOn = (idxs: number[]): number[] => logitFit(idxs.map((i) => X[i]!), idxs.map((i) => y[i]!), pen, full);
  const probOf = (beta: number[], i: number): number => sigmoid(X[i]!.reduce((s, v, j) => s + v * beta[j]!, 0));
  const foldOf = (slug: string): number => Number.parseInt(fnv1a(slug), 16) % 10;
  const probs = new Array<number>(peers.length).fill(0);
  for (let f = 0; f < 10; f++) {
    const beta = fitOn(peers.flatMap((p, i) => (foldOf(p.slug) !== f ? [i] : [])));
    peers.forEach((p, i) => { if (foldOf(p.slug) === f) probs[i] = probOf(beta, i); });
  }
  const [b10, a10] = brierAcc(probs, y);
  const ords = peers.map((p) => dateOrd(p.listed_at)).sort((a, b) => a - b);
  const cut = ords[Math.floor(ords.length / 2)]!;
  const trainIdx = peers.flatMap((p, i) => (dateOrd(p.listed_at) < cut ? [i] : []));
  const testIdx = peers.flatMap((p, i) => (dateOrd(p.listed_at) >= cut ? [i] : []));
  const wfBeta = fitOn(trainIdx);
  const wfProbs = testIdx.map((i) => probOf(wfBeta, i));
  const testY = testIdx.map((i) => y[i]!);
  const [bwf, awf] = brierAcc(wfProbs, testY);
  return { brier: [b10, bwf], acc: [a10, awf], auc: [aucOf(probs, y), aucOf(wfProbs, testY)] };
}

// ---- fitting both models, term by term ----

/** Another row's growth: the placebo term, a half-rotation derangement by slug order. */
export function placeboMap(rows: Proto[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const shift = Math.floor(sorted.length / 2);
  const m = new Map<string, number>();
  sorted.forEach((p, i) => m.set(p.slug, growthFrac(sorted[(i + shift) % sorted.length]!)));
  return m;
}

/** The fitted models with their evidence, before the board is scored. */
interface Fitted {
  cats: string[];
  fams: string[];
  parentToken: Map<string, boolean>;
  valueTerms: string[];
  valueK: number;
  huberC: number;
  valueBeta: number[];
  oddsTerms: string[];
  oddsK: number;
  oddsBeta: number[];
  tRef: number;
  value: ValueModel;
  odds: OddsModel;
  calibration: Calibration;
  comps: Proto[];
  peers: Proto[];
  looPredLog: number[]; // leave-one-out log-cap predictions for comps, final terms
  placeboComps: Map<string, number>;
  placeboPeers: Map<string, number>;
}

/** Fit the value and odds models, keeping only terms that pass every held-out test. */
function fitModels(snapshot: Snap): Fitted {
  const asOf = snapshot.as_of;
  const comps = valueComps(snapshot);
  const peers = oddsPeers(snapshot);
  const cats = [...new Set([...comps, ...peers].map((p) => p.category ?? 'Other'))].sort();
  const fams = familyList(peers);
  const parentToken = parentTokenOf(snapshot);
  const placeboComps = placeboMap(comps);
  const placeboPeers = placeboMap(peers);
  const pc = (p: Proto): number => placeboComps.get(p.slug) ?? 0;
  const pp = (p: Proto): number => placeboPeers.get(p.slug) ?? 0;
  const pt = (p: Proto): boolean => parentToken.get(p.slug) ?? false;

  // Value: flat baseline, then the Huber constant, then terms in order. The
  // constant is the grid value with the lowest sum of the three held-out
  // misses on the size curve; a term then stays only if the median miss
  // falls on the two-fold, leave-one-out and walk-forward tests.
  const flat = flatTests(comps);
  let huberC = HUBER_GRID[0]!;
  let huberSum = Infinity;
  for (const c of HUBER_GRID) {
    const t = valueTests(comps, asOf, cats, ['size'], 64, c, pc);
    const sum = t.miss[0] + t.miss[1] + t.miss[2];
    if (sum < huberSum) { huberSum = sum; huberC = c; }
  }
  const vTerms: TermTest[] = [];
  let vKept: string[] = [];
  let vK = 64;
  let vCur: { miss: [number, number, number]; rmse: [number, number, number] } = flat;
  let vCurLoo: number[] = [];
  const vTry = (terms: string[], k: number) => valueTests(comps, asOf, cats, terms, k, huberC, pc);
  const vStep = (label: string, terms: string[], k: number, pre?: ReturnType<typeof vTry>): void => {
    const t = pre ?? vTry(terms, k);
    const kept = t.miss[0] < vCur.miss[0] && t.miss[1] < vCur.miss[1] && t.miss[2] < vCur.miss[2];
    vTerms.push({
      term: label, test_a: r4(t.miss[0]), test_b: r4(t.miss[1]), test_c: r4(t.miss[2]),
      base_a: r4(vCur.miss[0]), base_b: r4(vCur.miss[1]), base_c: r4(vCur.miss[2]),
      acc_a: null, acc_b: null, auc_a: null, auc_b: null, kept, control: false,
    });
    if (vCurLoo.length === 0) vCurLoo = t.looPred;
    if (kept) { vKept = terms; vK = k; vCur = t; vCurLoo = t.looPred; }
  };
  vStep('size curve, ln TVL', ['size'], 64);
  // Category shrinkage: among the ridge strengths that pass all three tests,
  // the one with the lowest walk-forward miss; if none passes, the term is
  // recorded at its best walk-forward strength and stays out.
  const catTries = [16, 64, 128].map((k) => ({ k, t: vTry([...vKept, 'category'], k) }));
  const catPass = catTries.filter(({ t }) => t.miss[0] < vCur.miss[0] && t.miss[1] < vCur.miss[1] && t.miss[2] < vCur.miss[2]);
  const catPick = (catPass.length > 0 ? catPass : catTries).sort((a, b) => a.t.miss[2] - b.t.miss[2])[0]!;
  vStep(`category effect · ridge ${catPick.k}`, [...vKept, 'category'], catPick.k, catPick.t);
  vStep('7-day TVL growth', [...vKept, 'growth'], vK);
  vStep('age, years listed', [...vKept, 'age'], vK);
  vStep('chain count, ln', [...vKept, 'chains'], vK);
  const vPlacebo = vTry([...vKept, 'placebo'], vK);
  vTerms.push({
    term: 'control: growth of another row', test_a: r4(vPlacebo.miss[0]), test_b: r4(vPlacebo.miss[1]), test_c: r4(vPlacebo.miss[2]),
    base_a: r4(vCur.miss[0]), base_b: r4(vCur.miss[1]), base_c: r4(vCur.miss[2]),
    acc_a: null, acc_b: null, auc_a: null, auc_b: null, kept: false, control: true,
  });
  const vFinal = valuePredict(comps, comps, asOf, cats, vKept, vK, huberC, pc);
  const looPredLog = vCurLoo;

  // Odds: base rate, then terms in order; a term stays only if the Brier
  // score falls on both the ten-fold and the walk-forward test.
  const oTerms: TermTest[] = [];
  let oKept: string[] = [];
  const oK = 20;
  const oBase = oddsTests(peers, asOf, cats, fams, [], oK, pp, pt);
  let oCur = oBase;
  const oStep = (label: string, terms: string[]): void => {
    const t = oddsTests(peers, asOf, cats, fams, terms, oK, pp, pt);
    const kept = t.brier[0] < oCur.brier[0] && t.brier[1] < oCur.brier[1];
    oTerms.push({
      term: label, test_a: r4(t.brier[0]), test_b: r4(t.brier[1]), test_c: null,
      base_a: r4(oCur.brier[0]), base_b: r4(oCur.brier[1]), base_c: null,
      acc_a: r4(t.acc[0]), acc_b: r4(t.acc[1]), auc_a: r4(t.auc[0]), auc_b: r4(t.auc[1]), kept, control: false,
    });
    if (kept) { oKept = terms; oCur = t; }
  };
  oStep('age, years listed', ['age']);
  oStep('size curve, ln TVL', [...oKept, 'size']);
  oStep('7-day TVL growth', [...oKept, 'growth']);
  oStep('category effect · ridge', [...oKept, 'category']);
  oStep('family effect · ridge', [...oKept, 'family']);
  oStep('family records a token', [...oKept, 'parent']);
  oStep('chain count, ln', [...oKept, 'chains']);
  const oPlacebo = oddsTests(peers, asOf, cats, fams, [...oKept, 'placebo'], oK, pp, pt);
  oTerms.push({
    term: 'control: growth of another row', test_a: r4(oPlacebo.brier[0]), test_b: r4(oPlacebo.brier[1]), test_c: null,
    base_a: r4(oCur.brier[0]), base_b: r4(oCur.brier[1]), base_c: null,
    acc_a: r4(oPlacebo.acc[0]), acc_b: r4(oPlacebo.acc[1]), auc_a: r4(oPlacebo.auc[0]), auc_b: r4(oPlacebo.auc[1]), kept: false, control: true,
  });
  const oRowOf = (p: Proto): number[] => oddsRow(p, asOf, cats, fams, oKept, pp(p), pt(p));
  const oBeta = logitFit(peers.map(oRowOf), peers.map((p) => (isPreToken(p) ? 0 : 1)), oddsPenalty(cats, fams, oKept, oK));
  const tRef = Math.max(...peers.map((p) => ageYears(asOf, p)));

  // Calibration: bands are the quantiles of two-fold held-out residuals;
  // coverage is measured on expanding-window walk-forward residuals, so the
  // printed honesty is itself held out in time.
  const dated = comps.filter((p) => p.listed_at !== null)
    .sort((a, b) => dateOrd(a.listed_at) - dateOrd(b.listed_at) || (a.slug < b.slug ? -1 : 1));
  const undated = comps.filter((p) => p.listed_at === null);
  const foldOfC = (slug: string): number => Number.parseInt(fnv1a(slug), 16) % 2;
  const bandResid: number[] = [];
  for (let f = 0; f < 2; f++) {
    const train = comps.filter((p) => foldOfC(p.slug) !== f);
    const test = comps.filter((p) => foldOfC(p.slug) === f);
    const pred = valuePredict(train, test, asOf, cats, vKept, vK, huberC, pc, vFinal.beta).pred;
    test.forEach((p, i) => bandResid.push(Math.log(p.mcap_usd!) - pred[i]!));
  }
  const BLOCKS = 5;
  const blockOf = (i: number): number => Math.min(BLOCKS - 1, Math.floor((i * BLOCKS) / dated.length));
  const measResid: number[] = [];
  for (let blk = 1; blk < BLOCKS; blk++) {
    const train = [...undated, ...dated.filter((_, i) => blockOf(i) < blk)];
    const test = dated.filter((_, i) => blockOf(i) === blk);
    const pred = valuePredict(train, test, asOf, cats, vKept, vK, huberC, pc, vFinal.beta).pred;
    test.forEach((p, i) => measResid.push(Math.log(p.mcap_usd!) - pred[i]!));
  }
  const bandSorted = [...bandResid].sort((a, b) => a - b);
  const bandQ: [number, number, number, number] = [quantileOf(bandSorted, 0.1), quantileOf(bandSorted, 0.25), quantileOf(bandSorted, 0.75), quantileOf(bandSorted, 0.9)];
  const share = (rs: number[], lo: number, hi: number): number => rs.filter((r) => r >= lo && r <= hi).length / rs.length;
  const calibration: Calibration = {
    within_3x: [r4(share(bandResid, -Math.log(3), Math.log(3))), r4(share(measResid, -Math.log(3), Math.log(3)))],
    in_p25_p75: [r4(share(bandResid, bandQ[1], bandQ[2])), r4(share(measResid, bandQ[1], bandQ[2]))],
    in_p10_p90: [r4(share(bandResid, bandQ[0], bandQ[3])), r4(share(measResid, bandQ[0], bandQ[3]))],
    band_q: [r4(bandQ[0]), r4(bandQ[1]), r4(bandQ[2]), r4(bandQ[3])],
    band_residuals: bandResid.length,
    measured_residuals: measResid.length,
  };

  const catEffects = vKept.includes('category')
    ? cats.map((c, i) => ({ category: c, effect: r4(Math.exp(vFinal.beta[2 + i]!)), comps: comps.filter((p) => (p.category ?? 'Other') === c).length }))
    : [];
  const value: ValueModel = {
    comps: comps.length,
    comps_dated: dated.length,
    huber_c: huberC,
    coefs: [],
    category_effects: catEffects.sort((a, b) => b.effect - a.effect),
    terms: vTerms,
    flat_miss: [r4(flat.miss[0]), r4(flat.miss[1]), r4(flat.miss[2])],
    model_miss: [r4(vCur.miss[0]), r4(vCur.miss[1]), r4(vCur.miss[2])],
    flat_rmse: [r4(flat.rmse[0]), r4(flat.rmse[1]), r4(flat.rmse[2])],
    model_rmse: [r4(vCur.rmse[0]), r4(vCur.rmse[1]), r4(vCur.rmse[2])],
    kept_terms: vKept,
    base_multiple_at_100m: r4(Math.exp(vFinal.beta[0]! + vFinal.beta[1]! * Math.log(1e8)) / 1e8),
    size_slope: r4(vFinal.beta[1]!),
    size_slope_se: 0,
  };
  const oCatIdx = 1 + (oKept.includes('age') ? 1 : 0) + (oKept.includes('size') ? 1 : 0) + (oKept.includes('growth') ? 1 : 0);
  const oFamIdx = oCatIdx + (oKept.includes('category') ? cats.length : 0);
  const oParentIdx = oFamIdx + (oKept.includes('family') ? fams.length : 0);
  const odds: OddsModel = {
    peers: peers.length,
    peers_token: peers.filter((p) => !isPreToken(p)).length,
    coefs: [],
    category_offsets: oKept.includes('category')
      ? cats.map((c, i) => ({ category: c, offset: r4(oBeta[oCatIdx + i]!), peers: peers.filter((p) => (p.category ?? 'Other') === c).length })).sort((a, b) => b.offset - a.offset)
      : [],
    family_offsets: oKept.includes('family')
      ? fams.map((f, i) => ({ family: f, offset: r4(oBeta[oFamIdx + i]!), peers: peers.filter((p) => familyKey(p) === f).length })).sort((a, b) => b.offset - a.offset)
      : [],
    parent_effect: oKept.includes('parent') ? r4(Math.exp(oBeta[oParentIdx]!)) : null,
    parent_peers: peers.filter((p) => pt(p)).length,
    parent_peer_rate: r4(peers.filter((p) => pt(p) && !isPreToken(p)).length / Math.max(peers.filter((p) => pt(p)).length, 1)),
    other_peer_rate: r4(peers.filter((p) => !pt(p) && !isPreToken(p)).length / Math.max(peers.filter((p) => !pt(p)).length, 1)),
    terms: oTerms,
    base_brier: [r4(oBase.brier[0]), r4(oBase.brier[1])],
    model_brier: [r4(oCur.brier[0]), r4(oCur.brier[1])],
    base_auc: [r4(oBase.auc[0]), r4(oBase.auc[1])],
    model_auc: [r4(oCur.auc[0]), r4(oCur.auc[1])],
    base_acc: [r4(oBase.acc[0]), r4(oBase.acc[1])],
    model_acc: [r4(oCur.acc[0]), r4(oCur.acc[1])],
    kept_terms: oKept,
    t_ref_years: r4(tRef),
  };
  return {
    cats, fams, parentToken, valueTerms: vKept, valueK: vK, huberC, valueBeta: vFinal.beta,
    oddsTerms: oKept, oddsK: oK, oddsBeta: oBeta, tRef,
    value, odds, calibration, comps, peers, looPredLog, placeboComps, placeboPeers,
  };
}

/** Log value if a token launches, under the fitted value model. */
function logValueIfLaunches(p: Proto, asOf: string, f: Fitted, beta: number[]): number {
  const row = valueRow(p, asOf, f.cats, f.valueTerms, f.placeboComps.get(p.slug) ?? 0);
  return row.reduce((s, v, j) => s + v * beta[j]!, 0);
}

/** F(age): the fitted share of peers recording a token by this age, other features held. */
function oddsF(p: Proto, asOf: string, f: Fitted, beta: number[], atAgeYears: number, parentOverride?: boolean): number {
  const row = oddsRow(p, asOf, f.cats, f.fams, f.oddsTerms, f.placeboPeers.get(p.slug) ?? 0, parentOverride ?? (f.parentToken.get(p.slug) ?? false));
  if (f.oddsTerms.includes('age')) row[1] = atAgeYears;
  return sigmoid(row.reduce((s, v, j) => s + v * beta[j]!, 0));
}

/** Token odds: the share of the remaining record that arrives by the oldest cohort's age. */
function tokenOdds(p: Proto, asOf: string, f: Fitted, beta: number[], parentOverride?: boolean): { odds: number; fAge: number; fRef: number } {
  const fAge = oddsF(p, asOf, f, beta, ageYears(asOf, p), parentOverride);
  const fRef = oddsF(p, asOf, f, beta, f.tRef, parentOverride);
  const odds = Math.min(0.98, Math.max(0.01, (fRef - fAge) / Math.max(1 - fAge, 1e-9)));
  return { odds, fAge, fRef };
}

/** Implied value and its parts for one protocol under given coefficients. */
function impliedOf(p: Proto, asOf: string, f: Fitted, vBeta: number[], oBeta: number[]): { value: number; odds: number; implied: number; fAge: number; fRef: number } {
  const value = Math.exp(logValueIfLaunches(p, asOf, f, vBeta));
  const { odds, fAge, fRef } = tokenOdds(p, asOf, f, oBeta);
  return { value, odds, implied: Math.max(1, Math.round(value * odds)), fAge, fRef };
}

// ---- farm economics: a stated scenario, priced net of fees and carry ----

/** Gas per transaction by chain, in dollars: a stated assumption, printed on the page. */
const GAS_USD: Record<string, number> = {
  Ethereum: 6, Base: 0.3, Arbitrum: 0.4, Optimism: 0.3, Polygon: 0.1, Solana: 0.05,
  Binance: 0.3, Avalanche: 0.4, Tron: 1.5, Starknet: 0.2, zkSync: 0.2, Linea: 0.3,
  Scroll: 0.3, Blast: 0.3, Mantle: 0.2, Sonic: 0.1, Hyperliquid: 0.1, Berachain: 0.2,
  Plasma: 0.05, Monad: 0.1, Ink: 0.2, Unichain: 0.2, Flare: 0.1, Sui: 0.05, Aptos: 0.05,
  Algorand: 0.02, 'World Chain': 0.2, Katana: 0.2, Arc: 0.2, Pharos: 0.1,
};

/** The cheapest chain a protocol names, by the gas table: a farmer farms there. */
function farmChain(p: Proto): string {
  if (p.chains.length === 0) return 'its main chain';
  return [...p.chains].sort((a, b) => (GAS_USD[a] ?? 1) - (GAS_USD[b] ?? 1) || (a < b ? -1 : 1))[0]!;
}

/** The gas one transaction costs on the protocol's cheapest chain. */
function gasFor(p: Proto): number {
  return GAS_USD[farmChain(p)] ?? 1;
}

/** The plan deposit for one protocol: 0.02% of its TVL, floored and capped by tier. */
export function planDeposit(p: Proto, scenario: FarmScenario): number {
  return Math.min(scenario.deposit_usd, Math.max(scenario.deposit_floor_usd, Math.round(p.tvl_usd * scenario.plan_share / 10) * 10));
}

/** The competing farming deposits the drop pool is shared with: a stated share of TVL, capped. */
export function crowdOf(p: Proto, scenario: FarmScenario): number {
  return Math.round(Math.min(scenario.crowd_cap_usd, scenario.crowd_share * p.tvl_usd));
}

/** The category's core action, its risk note, and its second distinct action. */
function actionsFor(p: Proto, chain: string): [string, string, string] {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return [
    `Supply USDC to ${name} on ${chain} and keep the position open; note whether supply alone earns points or a borrow is also counted.`,
    `Borrowing against the supply adds liquidation risk if the collateral price falls; keep any borrow small against the supply.`,
    `Borrow a small amount against the supply, then repay it the same week, so the account shows both sides of the market.`];
  if (c.includes('dex') || c.includes('leveraged farm')) return [
    `Provide liquidity to ${name}'s main pool on ${chain} and keep the position open.`,
    `Pool positions can lose to price moves (impermanent loss); a stable pair limits it while the record builds.`,
    `Swap a small amount through the same pool, so the wallet reads as a trader as well as a provider.`];
  if (c.includes('yield') || c.includes('curator') || c.includes('allocator')) return [
    `Deposit USDC into ${name}'s main vault on ${chain}. Note whether it auto-compounds or its receipt earns points when held or used elsewhere; start with a $100 test, then size up to the full deposit.`,
    `A vault stacks other protocols beneath it, so any of them can fail. Read the strategy page and avoid vaults whose yield is mostly paid in an unlisted points token.`,
    `Hold the receipt token, or post it where ${name} lists a points boost (a lending market or an LP), but never loop it more than once. A second deployment on another chain lets the same wallet show activity on more than one chain.`];
  if (c.includes('rwa')) return [
    `Mint the protocol's yield asset on ${chain} and hold it; note any lock-up or redemption queue before sizing up.`,
    `The yield rests on off-chain collateral and an issuer; read the redemption terms before the deposit, not after.`,
    `Use the minted asset once inside the protocol (stake it or post it as collateral) instead of leaving it idle.`];
  if (c.includes('stable')) return [
    `Mint or deposit the stable asset through ${name} on ${chain}.`,
    `A stable asset can depeg; keep the position sized so a depeg is survivable, and watch the peg weekly.`,
    `Hold the asset in the protocol's own savings or pool for a week, so the balance is counted twice.`];
  if (c.includes('perpetual') || c.includes('derivative')) return [
    `Deposit USDC as margin on ${name} and open one small hedge; keep leverage at 1x so the record is activity, not risk.`,
    `Margin positions can be liquidated in a fast move; size so a 30% adverse move cannot liquidate the account.`,
    `Close and reopen a small position once, so the account shows trading, not only a deposit.`];
  if (c.includes('prediction')) return [
    `Fund the account and place one market position on ${name}.`,
    `Prediction positions settle to zero when wrong; keep each position small against the deposit.`,
    `Place a second position in a different market, so the record is not a single bet.`];
  if (c.includes('insurance')) return [
    `Buy cover from ${name} on ${chain} and keep the policy in force.`,
    `Cover pays only on the events it names; read the exclusions before relying on it.`,
    `Extend or top up the cover once before it lapses, so the policy spans more than one snapshot.`];
  if (c.includes('staking') || c.includes('restak')) return [
    `Stake the chain's staking asset through ${name} and keep the receipt.`,
    `Staking has an unbonding wait; the exit is not instant, so the deposit should be money that can wait.`,
    `Delegate or restake the receipt once, so the position uses a second contract.`];
  return [
    `Deposit USDC into ${name} on ${chain} and keep the position open; start with a $100 test deposit and confirm it registers before sizing up.`,
    `Read the protocol's own risk page before the deposit: what can lose the principal, and what the withdrawal terms are.`,
    `Make one more, different action inside ${name} (a swap, a vote or a second deposit), so the record shows use, not parking.`];
}

/** A dollar figure as the plans print it. */
function money(x: number): string {
  return x >= 100 ? `$${Math.round(x).toLocaleString('en-US')}` : x >= 10 ? `$${Math.round(x)}` : `$${x.toFixed(2)}`;
}

/**
 * A protocol's farm plan: ten steps with when, cost, hands-on time and
 * transaction count, derived from the protocol's own record and priced with
 * the same gas table the verdict uses. Points live in the team's database,
 * not on-chain, so the plan reads as sustained human activity over weeks,
 * never as a burst or automation.
 */
export function farmSteps(p: Proto, scenario: FarmScenario, age: number | null): FarmStep[] {
  const chain = farmChain(p);
  const gas = gasFor(p);
  const dep = planDeposit(p, scenario);
  const weeks = scenario.horizon_weeks;
  const exitTvl = p.tvl_usd * (1 - scenario.exit_drop_pct / 100);
  const lastWeek = p.change_7d === null ? 'unreported' : `${p.change_7d.toFixed(1)}%`;
  const ageText = age === null ? 'an unrecorded listing date' : age < 365 ? `${age} days` : `${(age / 365).toFixed(1)} years`;
  const [core, risk, second] = actionsFor(p, chain);
  // Hands-on time is the stated assumption: 45 minutes of setup and exit,
  // then 10 minutes a week. The steps' minutes sum to exactly that. Costs
  // are gas at the table above plus the spread a step pays on the deposit:
  // funding and unwinding cross a bridge or an exchange, entering and
  // leaving a position crosses a swap.
  const step = (when: string, text: string, fixed: number, pct: number, minutes: number, tx: number): FarmStep =>
    ({ when, text, cost_usd: r2(fixed + pct * dep), cost_fixed_usd: fixed, cost_pct: pct, minutes, tx });
  return [
    step('Day 0', `Set up a fresh wallet (a hardware-backed account is best) used only for this farm, seed phrase offline, and withdraw about $5 of ${chain} gas money to it from an exchange. Size the position at no more than 5% of farming capital here; the main risk is the protocol itself.`, 1 + gas, 0, 10, 1),
    step('Day 0', `Verify: reach ${p.name} from its DefiLlama page (defillama.com/protocol/${p.slug}) or its official accounts, bookmark the app and match the contract addresses against its docs. Never sign an approval from a link sent in a DM.`, 0, 0, 5, 0),
    step('Day 0', `Fund: move ${money(dep)} of USDC to ${chain} (the cheapest of its main chains), straight from an exchange that supports it, or bridge from Ethereum with a large bridge that lists ${chain}. Budget about 0.1% of the deposit for the withdrawal or bridge spread.`, 1 + gas, 0.001, 5, 1),
    step('Day 0', `Risk first: ${risk}`, 0, 0, 5, 0),
    step('Day 0', `Core: ${core} The full deposit is ${money(dep)}, ${(dep / Math.max(p.tvl_usd, 1) * 100).toFixed(3)}% of its ${money(p.tvl_usd)} TVL. Entering costs about 0.2% of the deposit in swap spread and slippage on top of gas.`, gas * 2, 0.002, 10, 2),
    step('Day 1', `Confirm the position shows on ${p.name}'s points or rewards page and save the deposit receipt; if no program shows by day 7, exit and keep the fees spent so far.`, 0, 0, 0, 0),
    step('Day 7', `Deepen: ${second} A second swap on part of the deposit costs about 0.05% on top of gas.`, gas * 2, 0.0005, 5, 2),
    step('Weekly', `${p.name} has run ${ageText} with no token recorded. Check points and TVL once a week (${weeks} checks, 10 minutes each), and touch the position every second week (a top-up, a claim, a vote) so the wallet shows steady use rather than one deposit.`, gas * Math.ceil(weeks / 2), 0, scenario.weekly_minutes * weeks, Math.ceil(weeks / 2)),
    step('Weekly', `Watch the exit rule in the same weekly check: withdraw if TVL prints below ${money(exitTvl)}, which is -${scenario.exit_drop_pct.toFixed(1)}% from today's ${money(p.tvl_usd)} and a week worse than 95% of this snapshot's protocols (its last week was ${lastWeek}); also if withdrawals are paused or the team says a snapshot has already been taken.`, 0, 0, 0, 0),
    step(`Day ${weeks * 7}`, `Record and unwind: keep a ledger from the first transaction (date, hash, asset, amount and dollar value of the ${money(dep)} deposit and of every top-up, claim and withdrawal); a claim may ask the wallet to prove its history, and a drop is taxable income in many places at its value on the day it arrives. Withdraw, bridge back or send to an exchange, and log the cost basis for tax. Unwinding costs about 0.2% of the deposit in exit spread and bridge fees. Claim only from the link the protocol itself publishes; never pay to claim.`, gas * 2, 0.002, 5, 2),
  ];
}

/** One step as a board.json string: when, action, cost and time. */
function stepString(s: FarmStep): string {
  const cost = s.cost_usd === 0 ? 'free' : money(s.cost_usd);
  const time = s.minutes === 0 ? 'no extra hands-on time' : s.minutes >= 60 ? `${(s.minutes / 60).toFixed(1)} h hands-on` : `${s.minutes} min hands-on`;
  let out = `${s.when}: ${s.text} Cost: ${cost}. Time: ${time}.`;
  if (out.length > 600) out = `${out.slice(0, 596)}...`;
  return out;
}

/**
 * The drop one deposit buys under the stated scenario: the drop pool
 * (implied value x drop share) is shared pro-rata across every deposit
 * in the protocol — its whole TVL, the assumed crowd of competing
 * farming deposits, and yours.
 */
function dropOf(implied: number, tvl: number, crowd: number, deposit: number, dropShare: number): number {
  return implied * dropShare * (deposit / (tvl + crowd + deposit));
}

/** The plan's fees at one deposit: each step's gas plus its spread on the deposit. */
function feesAt(steps: FarmStep[], deposit: number): number {
  return r2(steps.reduce((s, x) => s + r2(x.cost_fixed_usd + x.cost_pct * deposit), 0));
}

/**
 * The farm verdict on one row under the default scenario. The board prints
 * the net of fees; FARM requires that net to also beat the T-bill carry on
 * the deposit and pay at least the scenario's rate per hands-on hour, SKIP
 * is fees exceeding the drop, and the rest is MARGINAL. Break-evens state
 * the drop share that covers fees, the share that clears the FARM bar, and
 * the implied value that would make the plan farm.
 */
function farmVerdict(p: Proto, implied: number, steps: FarmStep[], scenario: FarmScenario): FarmVerdict {
  const dep = planDeposit(p, scenario);
  const crowd = crowdOf(p, scenario);
  const fees = feesAt(steps, dep);
  const hours = r2(steps.reduce((s, x) => s + x.minutes, 0) / 60);
  const drop = dropOf(implied, p.tvl_usd, crowd, dep, scenario.drop_share);
  const carry = dep * scenario.tbill_rate * (scenario.horizon_weeks / 52);
  const net = drop - fees;
  const netPerHour = net / hours;
  const bar = carry + scenario.farm_net_per_hour * hours;
  const denom = p.tvl_usd + crowd + dep;
  const shareFor = (target: number): number => (target + fees) * denom / Math.max(implied * dep, 1);
  const beShare = shareFor(0);
  const farmShare = shareFor(bar);
  const beImplied = (fees + bar) * denom / Math.max(scenario.drop_share * dep, 1e-9);
  let beDeposit: number | null = null;
  for (const d of [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000]) {
    const netD = dropOf(implied, p.tvl_usd, crowd, d, scenario.drop_share) - feesAt(steps, d);
    const carryD = d * scenario.tbill_rate * (scenario.horizon_weeks / 52);
    if (netD > carryD && netD / hours >= scenario.farm_net_per_hour) { beDeposit = d; break; }
  }
  return {
    verdict: net > carry && netPerHour >= scenario.farm_net_per_hour ? 'farm' : net > 0 ? 'marginal' : 'skip',
    deposit_usd: dep,
    crowd_usd: crowd,
    drop_usd: r2(drop),
    fees_usd: fees,
    carry_usd: r2(carry),
    net_usd: r2(net),
    net_after_carry_usd: r2(net - carry),
    hours,
    net_per_hour_usd: r2(netPerHour),
    break_even_drop_share: beShare <= 1 ? r4(beShare) : null,
    farm_drop_share: farmShare <= 1 ? r4(farmShare) : null,
    break_even_implied_usd: beImplied <= 1e11 ? Math.round(beImplied) : null,
    break_even_deposit_usd: beDeposit,
    exit_tvl_usd: Math.round(p.tvl_usd * (1 - scenario.exit_drop_pct / 100)),
  };
}

// ---- the board ----

/** The ranked board: every rankable pre-token protocol, watchlist included, by implied value. */
export function buildBoard(snapshot: Snap, f: Fitted, scenario: FarmScenario): BoardEntry[] {
  const wl = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => isRankable(p) || wl.has(p.slug));
  const scored = chosen.map((p) => ({ p, ...impliedOf(p, snapshot.as_of, f, f.valueBeta, f.oddsBeta) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const [q10, q25, q75, q90] = f.calibration.band_q;
  return scored.map((s, i) => {
    const age = ageDays(snapshot.as_of, s.p.listed_at);
    const steps = farmSteps(s.p, scenario, age);
    const catIdx = f.cats.indexOf(s.p.category ?? 'Other');
    const catEffect = f.valueTerms.includes('category') && catIdx >= 0 ? Math.exp(f.valueBeta[2 + catIdx]!) : 1;
    const baseMult = Math.exp(f.valueBeta[0]! + f.valueBeta[1]! * Math.log(Math.max(s.p.tvl_usd, 1))) / Math.max(s.p.tvl_usd, 1);
    return {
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
      token_status: 'records no token' as const,
      on_watchlist: wl.has(s.p.slug),
      lane: wl.has(s.p.slug) ? 'watchlist' as const : s.p.tvl_usd >= snapshot.floor_usd ? 'off-list' as const : 'early' as const,
      age_days: age,
      implied_value_usd: s.implied,
      value_if_launches_usd: Math.max(1, Math.round(s.value)),
      token_odds: r4(s.odds),
      expected_value_usd: s.implied,
      implied_p25_usd: Math.max(1, Math.round(s.value * Math.exp(q25) * s.odds)),
      implied_p75_usd: Math.max(1, Math.round(s.value * Math.exp(q75) * s.odds)),
      implied_p10_usd: Math.max(1, Math.round(s.value * Math.exp(q10) * s.odds)),
      implied_p90_usd: Math.max(1, Math.round(s.value * Math.exp(q90) * s.odds)),
      rank_low: i + 1,
      rank_high: i + 1,
      model: {
        multiple: r4(s.value / Math.max(s.p.tvl_usd, 1)),
        size_factor: r4(baseMult),
        category_effect: r4(catEffect),
        odds_f_age: r4(s.fAge),
        odds_f_ref: r4(s.fRef),
        parent_token: f.parentToken.get(s.p.slug) ?? false,
        parent_odds_ratio: f.oddsTerms.includes('parent') && (f.parentToken.get(s.p.slug) ?? false)
          ? r4(tokenOdds(s.p, snapshot.as_of, f, f.oddsBeta, true).odds / tokenOdds(s.p, snapshot.as_of, f, f.oddsBeta, false).odds)
          : null,
      },
      farm: farmVerdict(s.p, s.implied, steps, scenario),
      farm_steps: steps.map(stepString),
      steps,
    };
  });
}

/** Bootstrap refits: coefficient errors and rank ranges, 200 seeded resamples. */
function bootstrap(snapshot: Snap, f: Fitted, rows: BoardEntry[]): void {
  const rand = mulberry32(20261114);
  const REPS = 200;
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const rankSamples = new Map<string, number[]>();
  const slopeSamples: number[] = [];
  const coefSamples: number[][] = f.valueBeta.map(() => []);
  const oddsSamples: number[][] = f.oddsBeta.map(() => []);
  const cRows = f.comps.map((p) => valueRow(p, snapshot.as_of, f.cats, f.valueTerms, f.placeboComps.get(p.slug) ?? 0));
  const cY = f.comps.map((p) => Math.log(p.mcap_usd!));
  const cPen = valuePenalty(f.cats, f.valueTerms, f.valueK);
  const pRows = f.peers.map((p) => oddsRow(p, snapshot.as_of, f.cats, f.fams, f.oddsTerms, f.placeboPeers.get(p.slug) ?? 0, f.parentToken.get(p.slug) ?? false));
  const pY = f.peers.map((p) => (isPreToken(p) ? 0 : 1));
  const pPen = oddsPenalty(f.cats, f.fams, f.oddsTerms, f.oddsK);
  // Board rows' design rows, built once: the value row, and the odds row at
  // the protocol's age and at the oldest cohort's age.
  const boardRows = rows.map((r) => {
    const p = bySlug.get(r.slug)!;
    const vRow = valueRow(p, snapshot.as_of, f.cats, f.valueTerms, f.placeboComps.get(p.slug) ?? 0);
    const oAge = oddsRow(p, snapshot.as_of, f.cats, f.fams, f.oddsTerms, f.placeboPeers.get(p.slug) ?? 0, f.parentToken.get(p.slug) ?? false);
    const oRef = [...oAge];
    if (f.oddsTerms.includes('age')) { oAge[1] = ageYears(snapshot.as_of, p); oRef[1] = f.tRef; }
    return { slug: r.slug, vRow, oAge, oRef };
  });
  const dot = (row: number[], beta: number[]): number => row.reduce((s, v, j) => s + v * beta[j]!, 0);
  const resampleIdx = (len: number): number[] => Array.from({ length: len }, () => Math.floor(rand() * len));
  for (let rep = 0; rep < REPS; rep++) {
    const cIdx = resampleIdx(f.comps.length);
    const pIdx = resampleIdx(f.peers.length);
    const vBeta = huberFit(cIdx.map((i) => cRows[i]!), cIdx.map((i) => cY[i]!), cPen, f.huberC, f.valueBeta);
    const oBeta = logitFit(pIdx.map((i) => pRows[i]!), pIdx.map((i) => pY[i]!), pPen, f.oddsBeta);
    slopeSamples.push(vBeta[1]!);
    vBeta.forEach((v, j) => coefSamples[j]!.push(v));
    oBeta.forEach((v, j) => oddsSamples[j]!.push(v));
    const implied = boardRows.map((br) => {
      const value = Math.exp(dot(br.vRow, vBeta));
      const fAge = sigmoid(dot(br.oAge, oBeta));
      const fRef = sigmoid(dot(br.oRef, oBeta));
      const odds = Math.min(0.98, Math.max(0.01, (fRef - fAge) / Math.max(1 - fAge, 1e-9)));
      return { slug: br.slug, v: Math.max(1, Math.round(value * odds)) };
    });
    implied.sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : 1));
    implied.forEach((x, i) => {
      const list = rankSamples.get(x.slug) ?? [];
      list.push(i + 1);
      rankSamples.set(x.slug, list);
    });
  }
  const sd = (xs: number[]): number => {
    const m = xs.reduce((s, x) => s + x, 0) / xs.length;
    return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length);
  };
  f.value.size_slope_se = r4(sd(slopeSamples));
  const vNamed: { name: string; j: number }[] = [{ name: 'intercept', j: 0 }, { name: 'size slope (ln TVL)', j: 1 }];
  let vj = 2;
  if (f.valueTerms.includes('category')) { vNamed.push({ name: 'category effects (ridge, see table)', j: -1 }); vj += f.cats.length; }
  if (f.valueTerms.includes('growth')) vNamed.push({ name: '7-day growth', j: vj++ });
  if (f.valueTerms.includes('age')) vNamed.push({ name: 'age, years listed', j: vj++ });
  if (f.valueTerms.includes('chains')) vNamed.push({ name: 'chain count, ln', j: vj++ });
  f.value.coefs = vNamed.map(({ name, j }) => ({
    name, value: j >= 0 ? r4(f.valueBeta[j]!) : 0, se: j >= 0 ? r4(sd(coefSamples[j]!)) : 0,
  }));
  const oNamed: { name: string; j: number }[] = [{ name: 'intercept', j: 0 }];
  let oj = 1;
  if (f.oddsTerms.includes('age')) oNamed.push({ name: 'years listed', j: oj++ });
  if (f.oddsTerms.includes('size')) oNamed.push({ name: 'ln TVL', j: oj++ });
  if (f.oddsTerms.includes('growth')) oNamed.push({ name: '7-day growth', j: oj++ });
  if (f.oddsTerms.includes('category')) { oNamed.push({ name: 'category offsets (ridge, see table)', j: -1 }); oj += f.cats.length; }
  if (f.oddsTerms.includes('family')) { oNamed.push({ name: 'family offsets (ridge, see table)', j: -1 }); oj += f.fams.length; }
  if (f.oddsTerms.includes('parent')) oNamed.push({ name: 'family records a token', j: oj++ });
  if (f.oddsTerms.includes('chains')) oNamed.push({ name: 'chain count, ln', j: oj++ });
  f.odds.coefs = oNamed.map(({ name, j }) => ({
    name, value: j >= 0 ? r4(f.oddsBeta[j]!) : 0, se: j >= 0 ? r4(sd(oddsSamples[j]!)) : 0,
  }));
  for (const r of rows) {
    const s = (rankSamples.get(r.slug) ?? [r.rank]).sort((a, b) => a - b);
    r.rank_low = Math.min(r.rank, Math.round(quantileOf(s, 0.05)));
    r.rank_high = Math.max(r.rank, Math.round(quantileOf(s, 0.95)));
  }
}

/** Everything the dashboard renders, from the snapshot. */
export function buildBundle(snapshot: Snap): Bundle {
  const f = fitModels(snapshot);
  const changes = snapshot.protocols.map((p) => p.change_7d).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const scenario: FarmScenario = {
    deposit_usd: 10000,
    plan_share: 0.0002,
    deposit_floor_usd: 250,
    tiers: [1000, 5000, 10000, 25000],
    drop_share: 0.075,
    horizon_weeks: 12,
    tbill_rate: 0.04,
    farm_net_per_hour: 25,
    crowd_share: 0.015,
    crowd_cap_usd: 2000000,
    setup_minutes: 45,
    weekly_minutes: 10,
    exit_drop_pct: r2(Math.abs(quantileOf(changes, 0.05))),
  };
  const rows = buildBoard(snapshot, f, scenario);
  bootstrap(snapshot, f, rows);
  const ledger = buildLedger(snapshot, f.comps.length);
  const totalImplied = rows.reduce((s, r) => s + r.implied_value_usd, 0);
  const checks: Checks = {
    total_implied_usd: totalImplied,
    total_tvl_usd: rows.reduce((s, r) => s + r.tvl_usd, 0),
    checksum: fnv1a(rows.map((r) => `${r.slug}:${r.implied_value_usd}`).join(',')),
    watchlist_covered: rows.filter((r) => r.on_watchlist).length,
    farm_count: rows.filter((r) => r.farm.verdict === 'farm').length,
    marginal_count: rows.filter((r) => r.farm.verdict === 'marginal').length,
    skip_count: rows.filter((r) => r.farm.verdict === 'skip').length,
  };
  const comps: CompEntry[] = f.comps.map((p, i) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd!,
    cap_tvl: r4(p.mcap_usd! / p.tvl_usd),
    model_heldout_usd: Math.round(Math.exp(f.looPredLog[i]!)),
    miss: r4(Math.exp(f.looPredLog[i]!) / p.mcap_usd!),
    listed_at: p.listed_at,
  })).sort((a, b) => b.mcap_usd - a.mcap_usd);
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    version: 'radar-5',
    value: f.value,
    odds: f.odds,
    calibration: f.calibration,
    scenario,
    ledger,
    checks,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    rows,
    comps,
    gas_usd: GAS_USD,
    refit: {
      cats: f.cats,
      fams: f.fams,
      comps: f.comps.map((p) => [Math.log(Math.max(p.tvl_usd, 1)), Math.log(p.mcap_usd!), f.cats.indexOf(p.category ?? 'Other'), growthFrac(p), ageYears(snapshot.as_of, p), Math.log(Math.max(p.chains.length, 1)), dateOrd(p.listed_at)]),
      peers: f.peers.map((p) => [ageYears(snapshot.as_of, p), Math.log(Math.max(p.tvl_usd, 1)), growthFrac(p), f.cats.indexOf(p.category ?? 'Other'), isPreToken(p) ? 0 : 1, dateOrd(p.listed_at), (f.parentToken.get(p.slug) ?? false) ? 1 : 0, Math.log(Math.max(p.chains.length, 1)), f.fams.indexOf(familyKey(p))]),
      placebo_comps: f.comps.map((p) => f.placeboComps.get(p.slug) ?? 0),
      placebo_peers: f.peers.map((p) => f.placeboPeers.get(p.slug) ?? 0),
      value_terms: f.valueTerms,
      odds_terms: f.oddsTerms,
      category_ridge_k: f.valueK,
      odds_ridge_k: f.oddsK,
      huber_c: f.huberC,
      huber_iters: HUBER_ITERS,
      t_ref_years: f.tRef,
    },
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
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** The dashboard's whole dataset as one script: no fetch, no network. */
export function toDataScript(bundle: Bundle): string {
  return `window.RADAR=${JSON.stringify(bundle)};\n`;
}
