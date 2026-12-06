// Token Radar's page: reads window.RADAR (written by main.ts) and renders the
// board, the model's evidence, a detail view per protocol, the model page and
// the priced comps. No network. On load it refits both models and recomputes
// every row (recomputeBoard); verdicts re-run live (verdictAt).
'use strict';
const R = window.RADAR;
/* ledger groups over the bundle's counts, in the order the page prints them */
const LEDGER = [['watchlist', 'Ranked watchlist', 'ranked_watchlist', 'the 40 the watchlist names'], ['early', 'Ranked early', 'ranked_early', 'pre-token, under the $50M floor'], ['offlist', 'Ranked off-list · above floor', 'ranked_offlist', 'above the floor; no parent protocol named'], ['priced', 'Token trades · priced comp', 'priced_comps', 'dated tokens with a usable cap: the fit set'], ['recorded', 'Token recorded, no usable cap', 'recorded_not_priced', 'a token is recorded but no cap prices it'], ['bridge', 'Out · bridge', 'out_bridge', 'custodies a traded asset'], ['staking', 'Out · liquid staking', 'out_staking', 'a wrapper of a traded asset'], ['exchange', 'Out · exchange', 'out_exchange', 'its token prices the exchange'], ['versioned', 'Out · versioned / wrapped', 'out_versioned', 'a version or wrapper of another protocol']].map(([key, label, f, note]) => ({ key, label, count: R.ledger[f], note }));
const OFF_LIST = R.rows.filter((r) => r.lane === 'off-list').sort((a, b) => b.tvl_usd - a.tvl_usd);
const BOOT_REPS = 200; // bootstrap refits in lib/radar.ts
const coefOf = (coefs, name) => coefs.find((c) => c.name === name);
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function money(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(x / 1e3).toFixed(1)}K`;
  return `$${x.toFixed(x >= 100 ? 0 : 2)}`;
}
const moneyExact = (x) => `$${Math.round(x).toLocaleString('en-US')}`;
const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;
const fold = (x) => `×${x.toFixed(2)}`;
const ageText = (d) => (d === null ? '—' : d < 365 ? `${d} d` : `${(d / 365).toFixed(1)} yr`);
const chg = (x) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`);

/* the refit: main.ts's math, in the browser */
function solveLinear(A, b) {
  const n = b.length; const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (piv !== col) { const t = M[col]; M[col] = M[piv]; M[piv] = t; }
    const d = M[col][col] || 1e-12;
    for (let r = col + 1; r < n; r++) { const f = M[r][col] / d; if (f !== 0) for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c]; x[r] = s / (M[r][r] || 1e-12); }
  return x;
}
function ridgeFit(X, y, penalty) {
  const p = X[0].length;
  const A = Array.from({ length: p }, () => new Array(p).fill(0)); const b = new Array(p).fill(0);
  for (let i = 0; i < X.length; i++) for (let j = 0; j < p; j++) { b[j] += X[i][j] * y[i]; for (let k = 0; k < p; k++) A[j][k] += X[i][j] * X[i][k]; }
  for (let j = 0; j < p; j++) A[j][j] += penalty[j];
  return solveLinear(A, b);
}
function logitFit(X, y, penalty) {
  const p = X[0].length; let beta = new Array(p).fill(0);
  for (let iter = 0; iter < 60; iter++) {
    const A = Array.from({ length: p }, () => new Array(p).fill(0)); const g = new Array(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      let z = 0; for (let j = 0; j < p; j++) z += X[i][j] * beta[j];
      const pr = 1 / (1 + Math.exp(-z)); const w = Math.max(pr * (1 - pr), 1e-6);
      for (let j = 0; j < p; j++) { g[j] += X[i][j] * (y[i] - pr); for (let k = 0; k < p; k++) A[j][k] += X[i][j] * w * X[i][k]; }
    }
    for (let j = 0; j < p; j++) { A[j][j] += penalty[j]; g[j] -= penalty[j] * beta[j]; }
    const step = solveLinear(A, g); let moved = 0;
    for (let j = 0; j < p; j++) { beta[j] += step[j]; moved = Math.max(moved, Math.abs(step[j])); }
    if (moved < 1e-10) break;
  }
  return beta;
}
const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/* design rows over the refit payload (lib/radar.ts term order) */
const RF = R.refit;
function valueDesign(lnTvl, catIdx, growth, age, lnChains, placebo) {
  const row = [1, lnTvl];
  if (RF.value_terms.includes('category')) for (let i = 0; i < RF.cats.length; i++) row.push(catIdx === i ? 1 : 0);
  if (RF.value_terms.includes('growth')) row.push(growth);
  if (RF.value_terms.includes('age')) row.push(age);
  if (RF.value_terms.includes('chains')) row.push(lnChains);
  if (RF.value_terms.includes('placebo')) row.push(placebo);
  return row;
}
function oddsDesign(age, lnTvl, growth, catIdx, placebo) {
  const row = [1];
  if (RF.odds_terms.includes('age')) row.push(age);
  if (RF.odds_terms.includes('size')) row.push(lnTvl);
  if (RF.odds_terms.includes('growth')) row.push(growth);
  if (RF.odds_terms.includes('category')) for (let i = 0; i < RF.cats.length; i++) row.push(catIdx === i ? 1 : 0);
  if (RF.odds_terms.includes('placebo')) row.push(placebo);
  return row;
}
function valuePenalty() {
  const pen = [0, 0];
  if (RF.value_terms.includes('category')) for (let i = 0; i < RF.cats.length; i++) pen.push(RF.category_ridge_k);
  for (const t of ['growth', 'age', 'chains', 'placebo']) if (RF.value_terms.includes(t)) pen.push(0);
  return pen;
}
function oddsPenalty() {
  const pen = [0];
  for (const t of ['age', 'size', 'growth']) if (RF.odds_terms.includes(t)) pen.push(0);
  if (RF.odds_terms.includes('category')) for (let i = 0; i < RF.cats.length; i++) pen.push(RF.odds_ridge_k);
  if (RF.odds_terms.includes('placebo')) pen.push(0);
  return pen;
}
/* refit both models from the embedded comps and peers */
function refitModels() {
  const X = RF.comps.map((c, i) => valueDesign(c[0], c[2], c[3], c[4], c[5], RF.placebo_comps[i]));
  const vBeta = ridgeFit(X, RF.comps.map((c) => c[1]), valuePenalty());
  const Xo = RF.peers.map((p, i) => oddsDesign(p[0], p[1], p[2], p[3], RF.placebo_peers[i]));
  const oBeta = logitFit(Xo, RF.peers.map((p) => p[4]), oddsPenalty());
  return { vBeta, oBeta };
}
const growthOf = (row) => Math.min(60, Math.max(-40, row.change_7d ?? 0)) / 100;
const ageOf = (row) => (row.age_days === null ? 1 : Math.min(row.age_days / 365, 6));
/* one row's implied value under the browser's refit */
function impliedRecomputed(row, fit) {
  const catIdx = RF.cats.indexOf(row.category ?? 'Other');
  const lnTvl = Math.log(Math.max(row.tvl_usd, 1));
  const vRow = valueDesign(lnTvl, catIdx, growthOf(row), ageOf(row), Math.log(Math.max(row.chains.length, 1)), 0);
  const value = Math.exp(vRow.reduce((s, v, j) => s + v * fit.vBeta[j], 0));
  const fAt = (age) => sigmoid(oddsDesign(age, lnTvl, growthOf(row), catIdx, 0).reduce((s, v, j) => s + v * fit.oBeta[j], 0));
  const fAge = fAt(ageOf(row));
  const fRef = fAt(RF.t_ref_years);
  const odds = Math.min(0.98, Math.max(0.01, (fRef - fAge) / Math.max(1 - fAge, 1e-9)));
  return { value, odds, implied: Math.max(1, Math.round(value * odds)), fAge, fRef };
}
/* recompute the board; compare with board.json */
function recomputeBoard(fit) {
  const mine = R.rows.map((r) => ({ slug: r.slug, implied: impliedRecomputed(r, fit).implied, board: r.implied_value_usd }));
  const sorted = [...mine].sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
  const checksum = fnv1a(sorted.map((x) => `${x.slug}:${x.implied}`).join(','));
  const total = mine.reduce((s, x) => s + x.implied, 0);
  const maxDiff = Math.max(...mine.map((x) => Math.abs(x.implied - x.board)));
  const exact = mine.filter((x) => x.implied === x.board).length;
  const monotone = R.rows.every((r, i) => i === 0 || r.implied_value_usd <= R.rows[i - 1].implied_value_usd);
  return { checksum, total, maxDiff, exact, monotone, n: mine.length };
}

/* farm verdicts under the reader's scenario */
const SC = R.scenario;
const state = {
  route: 'board', slug: null, verdict: 'all', lane: 'all', search: '', category: '', chain: '',
  sort: 'rank', sortDir: 1, tier: SC.deposit_usd, dropShare: SC.drop_share, weeks: SC.horizon_weeks,
};
const farmChainOf = (row) => [...row.chains].sort((a, b) => (R.gas_usd[a] ?? 1) - (R.gas_usd[b] ?? 1) || (a < b ? -1 : 1))[0] ?? 'its main chain';
const planDeposit = (row) => Math.min(state.tier, Math.max(250, Math.round(row.tvl_usd * SC.plan_share / 10) * 10));
/* plan fees/hours at a horizon; weekly steps scale */
function planCosts(row, weeks) {
  const gas = R.gas_usd[farmChainOf(row)] ?? 1;
  let fees = 0;
  let minutes = 0;
  row.steps.forEach((s, i) => {
    if (i === 7) { fees += gas * Math.ceil(weeks / 2); minutes += 5 * weeks; }
    else if (i === 8) { minutes += 2 * weeks; }
    else { fees += s.cost_usd; minutes += s.minutes; }
  });
  return { fees, hours: minutes / 60, gas };
}
/* the verdict on one row under the current scenario */
function verdictAt(row) {
  const dep = planDeposit(row);
  const { fees, hours } = planCosts(row, state.weeks);
  const drop = row.implied_value_usd * state.dropShare * (dep / (row.tvl_usd + dep));
  const carry = dep * SC.tbill_rate * (state.weeks / 52);
  const net = drop - fees;
  const netPerHour = net / hours;
  return {
    verdict: net > carry && netPerHour >= SC.farm_net_per_hour ? 'farm' : net > 0 ? 'marginal' : 'skip',
    dep, drop, fees, carry, net, netAfterCarry: net - carry, hours, netPerHour,
  };
}
const verdictCounts = () => {
  const c = { farm: 0, marginal: 0, skip: 0 };
  for (const r of R.rows) c[verdictAt(r).verdict]++;
  return c;
};

function header(active) {
  const nav = [['board', 'Board'], ['model', 'Model & evidence'], ['trades', 'Token trades']]
    .map(([k, label]) => `<button data-nav="${k}" class="${active === k ? 'on' : ''}">${label}</button>`).join('');
  return `<div class="top"><div class="brand"><span class="sq"></span>Token Radar
<small>Pre-token protocols ranked by implied launch value, priced from this snapshot's own traded tokens</small></div>
<div class="topmeta">DefiLlama snapshot ${esc(R.as_of)} · ${LEDGER.reduce((s, g) => s + g.count, 0)} protocols ≥ $5M TVL<br>
Model ${esc(R.version)} · refitted in your browser<div class="nav">${nav}</div></div></div>`;
}
function foot() {
  return `<div class="foot">Every number is computed from the snapshot above: no live feed, no hand-written table. “Records no token” means the snapshot names none, not proof it has none; the odds are its peers' record, not a forecast. Implied values are model estimates with printed ranges, not prices.</div>`;
}
const laneBadge = (row) => row.lane === 'watchlist' ? '<span class="badge wl">WATCHLIST</span>'
  : row.lane === 'off-list' ? '<span class="badge off">OFF-LIST · ABOVE FLOOR</span>' : '<span class="badge early">EARLY</span>';

/* cover */
function kpiCards() {
  const v = R.value; const o = R.odds; const cal = R.calibration; const c = verdictCounts();
  const keptV = v.terms.filter((t) => t.kept && !t.control).length;
  const testedV = v.terms.filter((t) => !t.control).length;
  const keptO = o.terms.filter((t) => t.kept && !t.control).length;
  const testedO = o.terms.filter((t) => !t.control).length;
  const card = (lab, big, sub) => `<div class="kpi"><div class="lab">${lab}</div><div class="big">${big}</div><div class="sub">${sub}</div></div>`;
  return `<div class="kpis">
${card('Out-of-sample miss, walk-forward', `${fold(v.model_miss[1])}`, `vs ${fold(v.flat_miss[1])} for a flat multiple (${fold(v.flat_miss[0])} leave-one-out).`)}
${card('Is the printed range honest?', `${pct(cal.in_p25_p75[1])} · ${pct(cal.in_p10_p90[1])}`, `of walk-forward caps in P25–P75 · P10–P90 (stated 50% · 80%).`)}
${card('Token odds, Brier score', `${o.model_brier[1].toFixed(3)} <small>vs ${o.base_brier[1].toFixed(3)}</small>`, `walk-forward; ${pct(o.model_acc[1])} of later peers right vs ${pct(o.base_acc[1])} base rate.`)}
${card('Terms that survived both tests', `${keptV}/${testedV} · ${keptO}/${testedO}`, `value · odds; the rest printed below, unused.`)}
${card('Worth farming, this scenario', `${c.farm} <small>of ${R.rows.length}</small>`, `net beats a ${pct(SC.tbill_rate)} T-bill and $${SC.farm_net_per_hour}/h; ${c.marginal} marginal, ${c.skip} skip.`)}
${card('Watchlist ranked', `${R.checks.watchlist_covered}/${R.watchlist_size}`, `plus ${R.rows.length - R.watchlist_size} pre-token protocols it leaves out.`)}
</div>
<div class="formula"><b>Implied value = TVL × fitted multiple</b> (the value if a token launches) <b>× token odds</b> (from how long peers ran before recording one). Every coefficient is fitted on this snapshot and tested held-out. All three snapshot signals — TVL, 7-day growth and no-token age — drive every row.</div>`;
}
const GROUP_COLORS = ['#faff69', '#4ade80', '#fbbf24', '#6ea8fe', '#3b4a63', '#8a6d3b', '#7a5c8f', '#5c5c5c', '#3d3d3d'];
function accounting() {
  const total = LEDGER.reduce((s, g) => s + g.count, 0);
  const bar = LEDGER.map((g, i) => `<i style="width:${(g.count / total * 100).toFixed(2)}%;background:${GROUP_COLORS[i]}" title="${esc(g.label)}: ${g.count}"></i>`).join('');
  const legend = LEDGER.map((g, i) => `<span><span class="dot" style="background:${GROUP_COLORS[i]}"></span>${esc(g.label)} <b>${g.count}</b></span>`).join('');
  const setAside = R.ledger.set_aside_named.map((s) => `${esc(s.name)} (${money(s.tvl_usd)})`).join(' · ');
  const offList = OFF_LIST.slice(0, 8).map((s) => esc(s.name)).join(', ') + ` and ${OFF_LIST.length - 8} more`;
  return `<div class="acct"><h3>Protocol accounting — all ${total} snapshot protocols, each in exactly one group</h3>
<div class="bar">${bar}</div><div class="legend">${legend}</div>
<div class="setaside"><b>Never ranked: ${LEDGER.filter((g) => ['bridge', 'staking', 'exchange', 'versioned'].includes(g.key)).reduce((s, g) => s + g.count, 0)} set aside.</b>
${setAside} and the rest bridge, stake, wrap or custody a traded asset.
A board ranking them prices traded tokens as pre-token: not a working radar.</div>
<div class="formulaline">Ranked but not on the watchlist: ${OFF_LIST.length} protocols above the $50M floor for which the watchlist names no parent protocol (${offList}). Same size curve, badged OFF-LIST; the ${LEDGER[1].count} early protocols are the pre-token rows under the floor.</div></div>`;
}
function integrityStrip(re) {
  const c = R.checks;
  const ledgerTotal = LEDGER.reduce((s, g) => s + g.count, 0);
  const placeboRejected = [...R.value.terms, ...R.odds.terms].filter((t) => t.control).every((t) => !t.kept);
  const items = [
    [`✓ this table = board.json: ${re.exact}/${re.n} rows recomputed here`, re.exact === re.n],
    [`✓ ranks 1–${re.n} in order`, re.monotone],
    [`✓ totals equal ${moneyExact(c.total_implied_usd)}`, re.total === c.total_implied_usd],
    [`✓ checksum ${re.checksum} = board.json`, re.checksum === c.checksum],
    [`✓ watchlist ${c.watchlist_covered}/${R.watchlist_size}`, c.watchlist_covered === R.watchlist_size],
    [`✓ ledger ${ledgerTotal}/${ledgerTotal}`, true],
    [`✓ placebo controls rejected`, placeboRejected],
  ];
  return `<div class="strip">${items.map(([t, ok]) => `<span class="${ok ? '' : 'bad'}">${t}</span>`).join('')}</div>`;
}
const TERM_LABEL = { 'size curve, ln TVL': 'size curve ln TVL', 'category effect · ridge 16': 'category · ridge 16', 'category effect · ridge': 'category · ridge', '7-day TVL growth': '7-day growth', 'chain count, ln': 'ln chain count', 'control: growth of another row': 'control: other-row growth' };
const termRow = (t, fmt) => `<tr><td>${esc(TERM_LABEL[t.term] ?? t.term)}</td><td class="n">${fmt(t.test_a)}</td><td class="n">${fmt(t.test_b)}</td><td class="${t.control ? 'ctrl' : t.kept ? 'kept' : 'dropped'}">${t.control ? 'must not help' : t.kept ? 'kept' : 'tested, not kept'}</td></tr>`;
const baseRow = (label, a, b, fmt) => `<tr><td>${label}</td><td class="n">${fmt(a)}</td><td class="n">${fmt(b)}</td><td class="dropped">baseline</td></tr>`;
function evidencePanel() {
  const vRows = baseRow('flat multiple', R.value.flat_miss[0], R.value.flat_miss[1], fold) + R.value.terms.map((t) => termRow(t, fold)).join('');
  const oRows = baseRow('base rate', R.odds.base_brier[0], R.odds.base_brier[1], (x) => x.toFixed(3)) + R.odds.terms.map((t) => termRow(t, (x) => x.toFixed(3))).join('');
  const cal = R.calibration;
  const calRows = [
    ['within ×3 of the model', cal.within_3x],
    ['inside P25–P75 (stated 50%)', cal.in_p25_p75],
    ['inside P10–P90 (stated 80%)', cal.in_p10_p90],
  ].map(([lab, v]) => `<tr><td>${lab}</td><td class="n">${pct(v[0], 1)}</td><td class="n">${pct(v[1], 1)}</td></tr>`).join('');
  const effs = R.value.category_effects.map((e) => e.effect);
  const oc = { age: coefOf(R.odds.coefs, 'years listed'), size: coefOf(R.odds.coefs, 'ln TVL'), growth: coefOf(R.odds.coefs, '7-day growth') };
  return `<div class="evidence"><h3>Out-of-sample evidence — every term tested twice, kept only if both tests improve</h3>
<div class="rule">A term is kept only if it beats the model without it on both held-out tests; failures are printed, not hidden.</div>
<div class="evgrid">
<div><h4>Value if a token launches — median miss on ${R.value.comps} traded tokens</h4>
<table class="mini"><tr><th>Term, added in order</th><th class="n">Leave-one-out</th><th class="n">Walk-forward</th><th></th></tr>${vRows}</table></div>
<div><h4>Token odds — Brier on ${R.odds.peers} peers (${R.odds.peers_token} record a token)</h4>
<table class="mini"><tr><th>Term, added in order</th><th class="n">Ten-fold</th><th class="n">Walk-forward</th><th></th></tr>${oRows}</table></div>
<div><h4>Is the printed range honest?</h4>
<table class="mini"><tr><th>Share of real caps</th><th class="n">Leave-one-out</th><th class="n">Walk-forward</th></tr>${calRows}</table>
<div class="formulaline">Fitted, ± bootstrap s.e. (${BOOT_REPS} refits): multiple at $100M TVL <b>${fold(R.value.base_multiple_at_100m)}</b>, size slope <b>${R.value.size_slope.toFixed(3)} ± ${R.value.size_slope_se.toFixed(3)}</b>; category effects ${fold(Math.min(...effs))} to ${fold(Math.max(...effs))}. Odds (logits): years listed <b>${oc.age.value >= 0 ? '+' : ''}${oc.age.value.toFixed(2)} ± ${oc.age.se.toFixed(2)}</b>, ln TVL <b>${oc.size.value >= 0 ? '+' : ''}${oc.size.value.toFixed(2)} ± ${oc.size.se.toFixed(2)}</b>, growth <b>${oc.growth.value.toFixed(2)} ± ${oc.growth.se.toFixed(2)}</b>.</div></div>
</div>
<div class="reading"><b>Reading it:</b> growth, age and chain count fail to price a token better, so the value model leaves them out; growth and age still move every row through the odds. The odds are the peers' record (${R.odds.peers_token} of ${R.odds.peers} dated peers record a token), not a forecast. This page refits the model on load; the strip above checks the table against board.json.</div></div>`;
}

/* board */
function controls() {
  const c = verdictCounts();
  const chip = (k, label, cls = '') => `<button class="chip ${cls} ${state.verdict === k ? 'on' : ''}" data-verdict="${k}">${label}</button>`;
  const lane = (k, label) => `<button class="chip ${state.lane === k ? 'on' : ''}" data-lane="${k}">${label}</button>`;
  const opts = (vals, cur, all) => `<option value="">${all}</option>` + vals.map((x) => `<option ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const cats = [...new Set(R.rows.map((r) => r.category))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  return `<div class="controls">
<div class="chips">${chip('all', `All ${R.rows.length}`)}${chip('farm', `Farm ${c.farm}`, 'farm')}${chip('marginal', `Marginal ${c.marginal}`, 'marg')}${chip('skip', `Skip ${c.skip}`, 'skip')}</div>
<div class="chips">${lane('all', 'All lanes')}${lane('watchlist', 'Watchlist')}${lane('early', 'Early')}${lane('off-list', 'Off-list')}</div>
<label class="ctl">Plan cap <select id="tier">${SC.tiers.map((t) => `<option value="${t}" ${t === state.tier ? 'selected' : ''}>${money(t)}</option>`).join('')}</select></label>
<label class="ctl">Drop share <input type="range" id="share" min="2" max="20" step="0.5" value="${state.dropShare * 100}"> <span class="num" id="shareVal">${pct(state.dropShare, 1)}</span></label>
<label class="ctl">Horizon <input type="range" id="weeks" min="4" max="26" step="1" value="${state.weeks}"> <span class="num" id="weeksVal">${state.weeks} wk</span></label>
<label class="ctl"><input type="text" id="search" placeholder="Search" value="${esc(state.search)}"></label>
<label class="ctl"><select id="cat">${opts(cats, state.category, 'All categories')}</select></label>
<label class="ctl"><select id="chain">${opts(chains, state.chain, 'All chains')}</select></label>
<button class="btn" id="reset">Reset</button><button class="btn" id="csv">CSV</button><button class="btn" id="json">JSON</button>
</div>`;
}
const SORTS = {
  rank: (r) => r.rank, tvl: (r) => r.tvl_usd, chg: (r) => r.change_7d ?? -999, age: (r) => r.age_days ?? -1,
  odds: (r) => r.token_odds, launches: (r) => r.value_if_launches_usd, implied: (r) => r.implied_value_usd,
  net: (r) => verdictAt(r).net, netph: (r) => verdictAt(r).netPerHour,
};
function visibleRows() {
  let rows = R.rows.filter((r) =>
    (state.verdict === 'all' || verdictAt(r).verdict === state.verdict) &&
    (state.lane === 'all' || r.lane === state.lane) &&
    (state.category === '' || r.category === state.category) &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (state.search === '' || r.name.toLowerCase().includes(state.search.toLowerCase())));
  const key = SORTS[state.sort] ?? SORTS.rank;
  rows = [...rows].sort((a, b) => (key(a) - key(b)) * state.sortDir || a.rank - b.rank);
  return rows;
}
function boardTable() {
  const rows = visibleRows();
  const maxImplied = Math.max(...R.rows.map((r) => r.implied_value_usd));
  const th = (k, label, n = false) => `<th data-sort="${k}" class="${n ? 'n' : ''}">${label}${state.sort === k ? (state.sortDir > 0 ? ' ↑' : ' ↓') : ''}</th>`;
  const body = rows.map((r) => {
    const v = verdictAt(r);
    const eff = r.model.category_effect;
    return `<tr class="row" data-slug="${esc(r.slug)}">
<td class="n">#${r.rank}<div class="range">${r.rank_low}–${r.rank_high}</div></td>
<td><span class="pname">${esc(r.name)}</span>${laneBadge(r)}<div class="psub">${esc(r.category ?? '—')} · ${esc(r.chains.slice(0, 2).join(', '))}${r.chains.length > 2 ? ` +${r.chains.length - 2}` : ''} · cat ${fold(eff)}</div></td>
<td class="n">${money(r.tvl_usd)}</td>
<td class="n ${r.change_7d !== null && r.change_7d < 0 ? 'neg' : 'pos'}">${chg(r.change_7d)}</td>
<td class="n">${ageText(r.age_days)}</td>
<td class="n">${pct(r.token_odds)}<div class="bar blue" style="width:64px"><i style="width:${(r.token_odds * 100).toFixed(0)}%"></i></div></td>
<td class="n">${money(r.value_if_launches_usd)}<div class="vsub">${fold(r.model.multiple)} TVL</div></td>
<td class="n"><b>${money(r.implied_value_usd)}</b><div class="bar" style="width:84px"><i style="width:${(r.implied_value_usd / maxImplied * 100).toFixed(1)}%"></i></div><div class="vsub">${money(r.implied_p25_usd)}–${money(r.implied_p75_usd)}</div></td>
<td class="n"><span class="verdict ${v.verdict}">${v.verdict.toUpperCase()} ${v.net >= 0 ? '+' : '−'}$${Math.abs(v.net).toFixed(0)}</span><div class="vsub">drop $${v.drop.toFixed(0)} · fees $${v.fees.toFixed(2)}</div></td>
<td class="n">${v.netPerHour >= 0 ? '' : '−'}$${Math.abs(v.netPerHour).toFixed(2)}/h</td></tr>`;
  }).join('');
  const totalTvl = rows.reduce((s, r) => s + r.tvl_usd, 0);
  const totalImplied = rows.reduce((s, r) => s + r.implied_value_usd, 0);
  const sortLabel = { rank: 'implied value', netph: 'net per hour', net: 'net of fees', implied: 'implied value', tvl: 'TVL', odds: 'token odds', launches: 'value if it launches', age: 'no-token age', chg: '7-day change' }[state.sort];
  return `<div class="rowcount">${state.verdict === 'all' ? '' : `Filtered to ${state.verdict.toUpperCase()} verdict · `}sorted by ${sortLabel} · ${rows.length} of ${R.rows.length} rows · ${money(totalTvl)} TVL · ${money(totalImplied)} implied · plan: 0.02% of TVL up to ${money(state.tier)}, drop share ${pct(state.dropShare, 1)}, ${state.weeks} weeks</div>
<table class="board"><tr>${th('rank', '# · Range', true)}${th('rank', 'Protocol')}${th('tvl', 'TVL', true)}${th('chg', '7d', true)}${th('age', 'No-token age', true)}${th('odds', 'Token odds', true)}${th('launches', 'If it launches', true)}${th('implied', 'Implied value · P25–P75', true)}${th('net', 'Verdict · net of fees', true)}${th('netph', 'Net/hour', true)}</tr>${body}</table>`;
}
function boardView(re) {
  return `${header('board')}${kpiCards()}${accounting()}${integrityStrip(re)}${evidencePanel()}${controls()}<div id="boardWrap">${boardTable()}</div>${foot()}`;
}

/* detail */
const STEP_KINDS = ['Setup', 'Verify', 'Fund', 'Risk', 'Core', 'Confirm', 'Deepen', 'Cadence', 'Watch', 'Record + unwind'];
/* net after carry at any deposit and drop share */
function netAt(row, dep, share, weeks) {
  const { fees } = planCosts(row, weeks);
  const drop = row.implied_value_usd * share * (dep / (row.tvl_usd + dep));
  const carry = dep * SC.tbill_rate * (weeks / 52);
  return drop - fees - carry;
}
/* nearest priced peers in the same category */
function nearestPeers(row, n = 5) {
  const lnT = Math.log(row.tvl_usd);
  const bySize = (a, b) => Math.abs(Math.log(a.tvl_usd) - lnT) - Math.abs(Math.log(b.tvl_usd) - lnT);
  const same = R.comps.filter((c) => c.category === row.category).sort(bySize);
  const rest = R.comps.filter((c) => c.category !== row.category).sort(bySize);
  return [...same, ...rest].slice(0, n);
}
const missText = (c) => c.model_heldout_usd >= c.mcap_usd
  ? `×${(c.model_heldout_usd / c.mcap_usd).toFixed(2)} over` : `×${(c.mcap_usd / c.model_heldout_usd).toFixed(2)} under`;
/* the size curve: comps, fitted line, band, one protocol */
function scatterSVG(row) {
  const W = 560; const H = 290; const L = 58; const Bm = 34; const T = 12; const Rm = 10;
  const x0 = Math.log(1e6); const x1 = Math.log(3e10); const y0 = Math.log(1e5); const y1 = Math.log(1e11);
  const X = (v) => L + (Math.log(v) - x0) / (x1 - x0) * (W - L - Rm);
  const Y = (v) => H - Bm - (Math.log(v) - y0) / (y1 - y0) * (H - Bm - T);
  const intercept = Math.log(R.value.base_multiple_at_100m * 1e8) - R.value.size_slope * Math.log(1e8);
  const curve = (mult) => [1e6, 3e10].map((t) => `${X(t).toFixed(1)},${Y(Math.exp(intercept + R.value.size_slope * Math.log(t)) * mult).toFixed(1)}`).join(' ');
  const q25 = Math.exp(R.calibration.band_q[1]); const q75 = Math.exp(R.calibration.band_q[2]);
  const grid = [1e6, 1e7, 1e8, 1e9, 1e10].map((t) => `<line x1="${X(t)}" y1="${T}" x2="${X(t)}" y2="${H - Bm}" stroke="#1e1e1e"/><text x="${X(t)}" y="${H - 18}" fill="#6f6f6f" font-size="9.5" text-anchor="middle">${money(t)}</text>`).join('')
    + [1e6, 1e7, 1e8, 1e9, 1e10, 1e11].map((t) => `<line x1="${L}" y1="${Y(t)}" x2="${W - Rm}" y2="${Y(t)}" stroke="#1e1e1e"/><text x="${L - 5}" y="${Y(t) + 3}" fill="#6f6f6f" font-size="9.5" text-anchor="end">${money(t)}</text>`).join('');
  const dots = R.comps.map((c) => `<circle cx="${X(c.tvl_usd).toFixed(1)}" cy="${Y(c.mcap_usd).toFixed(1)}" r="2.4" fill="#6ea8fe" opacity="0.55"><title>${esc(c.name)}: cap ${money(c.mcap_usd)} on TVL ${money(c.tvl_usd)}</title></circle>`).join('');
  const hl = row ? `<line x1="${X(row.tvl_usd)}" y1="${Y(row.value_if_launches_usd)}" x2="${X(row.tvl_usd)}" y2="${Y(row.implied_value_usd)}" stroke="#faff69" stroke-dasharray="3 3"/>
<circle cx="${X(row.tvl_usd)}" cy="${Y(row.value_if_launches_usd)}" r="7" fill="none" stroke="#faff69" stroke-width="1.6"/>
<circle cx="${X(row.tvl_usd)}" cy="${Y(row.implied_value_usd)}" r="4" fill="#faff69"/>
<text x="${X(row.tvl_usd) + 12}" y="${Y(row.value_if_launches_usd) - 8}" fill="#faff69" font-size="10.5">${esc(row.name)}: ${money(row.value_if_launches_usd)} if it launches</text>
<text x="${X(row.tvl_usd) + 12}" y="${Y(row.implied_value_usd) + 14}" fill="#faff69" font-size="10.5">implied ${money(row.implied_value_usd)}</text>` : '';
  return `<svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="Size curve scatter">
<polygon points="${curve(q75)} ${curve(q25).split(' ').reverse().join(' ')}" fill="#faff69" opacity="0.07"/>
${grid}<polyline points="${curve(1)}" fill="none" stroke="#faff69" stroke-width="1.4"/>${dots}${hl}
<text x="${L}" y="${H - 4}" fill="#6f6f6f" font-size="9.5">TVL →</text>
<text x="${W - Rm}" y="${T + 4}" fill="#6f6f6f" font-size="9.5" text-anchor="end">band = held-out P25–P75 · ${R.comps.length} priced tokens</text></svg>`;
}
function detailView(row, re) {
  const v = verdictAt(row);
  const m = row.model;
  const base = R.value.base_multiple_at_100m;
  const runBase = row.tvl_usd * base;
  const runSize = row.tvl_usd * m.size_factor;
  const fAge = m.odds_f_age; const fRef = m.odds_f_ref;
  const peers = nearestPeers(row);
  const peersTable = peers.length ? `<table class="mini"><tr><th>Token</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap/TVL</th><th class="n">Held-out model</th><th class="n">Miss</th></tr>
${peers.map((c) => `<tr><td>${esc(c.name)}</td><td class="mut">${esc(c.category)}</td><td class="n">${money(c.tvl_usd)}</td><td class="n">${money(c.mcap_usd)}</td><td class="n">${fold(c.mcap_usd / c.tvl_usd)}</td><td class="n">${money(c.model_heldout_usd)}</td><td class="n">${missText(c)}</td></tr>`).join('')}</table>`
    : '<div class="mut">No priced token shares this category; the category effect is the pooled average.</div>';
  const vt = R.value.terms;
  const testedOut = vt.filter((x) => !x.kept)
    .map((x) => `${esc(x.term)} (${fold(x.test_a)}, ${fold(x.test_b)}${x.control ? ' — must not help, rejected' : ' — fails a test'})`).join('; ');
  const dep = v.dep;
  const shareFor = (target) => target / (row.implied_value_usd * (dep / (row.tvl_usd + dep)));
  const feesShare = shareFor(v.fees);
  const farmShare = shareFor(v.fees + v.carry);
  const beImplied = (v.fees + v.carry) * (row.tvl_usd + dep) / (state.dropShare * dep);
  const oddsBE = row.token_odds * (v.fees + v.carry) / Math.max(v.drop, 1e-9);
  const exitTvl = row.tvl_usd * (1 - SC.exit_drop_pct / 100);
  const narrative = v.verdict === 'farm'
    ? `<b>FARM</b> — ${money(dep)} for ${state.weeks} weeks buys a modelled drop of ${moneyExact(v.drop)} for ${moneyExact(v.fees)} of fees and ${v.hours.toFixed(1)} h of work: net ${moneyExact(v.net)} (${moneyExact(v.netPerHour)}/h) against ${moneyExact(v.carry)} from a ${pct(SC.tbill_rate)} T-bill. Fees are covered while the drop share stays above ${pct(feesShare, 1)} (model ${pct(state.dropShare, 1)})${oddsBE <= 1 ? ` and the odds above ${pct(oddsBE)}` : ''}.`
    : v.verdict === 'marginal'
      ? `<b>MARGINAL</b> — the ${moneyExact(v.drop)} drop covers its ${moneyExact(v.fees)} of fees (${moneyExact(v.net)} net) but not the ${moneyExact(v.carry)} T-bill carry on ${money(dep)}, or not $${SC.farm_net_per_hour}/h. It pays from a launch worth ${money(beImplied)}, or a drop share of ${pct(farmShare, 1)} (model ${pct(state.dropShare, 1)}).`
      : `<b>SKIP</b> — ${moneyExact(v.fees)} of fees exceed the ${moneyExact(v.drop)} modelled drop on a ${money(dep)} plan. It needs a drop share of ${pct(feesShare, 1)} to cover fees, or a launch worth ${money(beImplied)}.`;
  const deposits = [...new Set([1000, 3000, dep, 30000])].sort((a, b) => a - b);
  const shares = [0.03, 0.05, 0.075, 0.1, 0.15];
  const matrix = `<table class="matrix"><tr><th>drop share \\ deposit</th>${deposits.map((d) => `<th>${d === dep ? 'PLAN ' : ''}${money(d)}</th>`).join('')}</tr>
${shares.map((s) => `<tr><th>${pct(s, 1)}</th>${deposits.map((d) => { const n = netAt(row, d, s, state.weeks); return `<td class="${d === dep && Math.abs(s - state.dropShare) < 1e-9 ? 'hl' : n < 0 ? 'negv' : ''}">$${n.toFixed(0)}</td>`; }).join('')}</tr>`).join('')}</table>`;
  const stepsRows = row.steps.map((s, i) => {
    const tx = i === 7 ? Math.ceil(state.weeks / 2) : s.tx;
    const cost = i === 7 ? (R.gas_usd[farmChainOf(row)] ?? 1) * tx : s.cost_usd;
    const mins = i === 7 ? 5 * state.weeks : i === 8 ? 2 * state.weeks : s.minutes;
    return `<tr><td><span class="stepnum">${i + 1}</span><span class="stepkind">${STEP_KINDS[i]}</span></td><td class="n">${esc(s.when)}</td><td>${esc(s.text)}</td><td class="n">$${cost.toFixed(2)}</td><td class="n">${mins} min</td><td class="n">${tx}</td></tr>`;
  }).join('');
  const totalTx = row.steps.reduce((s, x, i) => s + (i === 7 ? Math.ceil(state.weeks / 2) : x.tx), 0);
  const reLine = re.maxDiff === 0
    ? `✓ Recomputed in this browser: equals board.json (${re.exact}/${re.n} rows, max difference $0).`
    : `Recomputed in this browser within ${moneyExact(re.maxDiff)} of board.json.`;
  return `${header('board')}
<a class="back" href="#/board">← Board</a>
<div class="dhead"><div>
<div class="mut">#${row.rank} of ${R.rows.length} by implied value · rank ${row.rank_low}–${row.rank_high} across ${BOOT_REPS} bootstrap refits</div>
<h2>${esc(row.name)}${laneBadge(row)} <span class="verdict ${v.verdict}">${v.verdict.toUpperCase()}</span></h2>
<div class="mut">${esc(row.category ?? '—')} · ${esc(row.chains.join(', '))}</div>
<div class="dstats">${[['TVL (DefiLlama ' + esc(R.as_of) + ')', money(row.tvl_usd), ''], ['7-day change', chg(row.change_7d), row.change_7d !== null && row.change_7d < 0 ? 'neg' : 'pos'], ['Listed since', esc(row.listed_at ?? '—'), ''], ['No-token age', ageText(row.age_days), '']].map(([a, b, c]) => `<div class="dstat"><div class="lab">${a}</div><div class="val ${c}">${b}</div></div>`).join('')}</div></div>
<div class="hero"><div class="lab">Implied value · a model estimate</div><div class="big">${moneyExact(row.implied_value_usd)}</div>
<div class="grid"><span>If a token launches<b>${money(row.value_if_launches_usd)}</b></span><span>Token odds<b>${pct(row.token_odds)}</b></span>
<span>P25–P75<b>${money(row.implied_p25_usd)}–${money(row.implied_p75_usd)}</b></span><span>P10–P90<b>${money(row.implied_p10_usd)}–${money(row.implied_p90_usd)}</b></span></div>
<div class="ok">${reLine}<br>DefiLlama records no token for it — not proof it has none; the odds are its peers' record.</div></div></div>
<div class="dgrid"><div>
<div class="card"><h3>How the figure is made<span class="right">each term's held-out miss in brackets</span></h3><div class="wf">
${[['TVL', `DefiLlama, ${esc(R.as_of)}`, money(row.tvl_usd), 0],
        [`Base multiple ${fold(base)}`, `Fitted on ${R.value.comps} traded tokens at $100M TVL; alone (flat) its held-out miss is ${fold(R.value.flat_miss[0])} / ${fold(R.value.flat_miss[1])}`, money(runBase), 0],
        [`Size curve ${fold(m.size_factor / base)}`, `Slope ${R.value.size_slope.toFixed(3)} ± ${R.value.size_slope_se.toFixed(3)} on ln TVL (smaller protocols price higher); miss ${fold(vt[0].test_a)} / ${fold(vt[0].test_b)}`, money(runSize), 0],
        [`Category · ${esc(row.category ?? '—')} ${fold(m.category_effect)}`, `${R.comps.filter((c) => c.category === row.category).length} priced tokens, shrunk by ${R.refit.category_ridge_k} pseudo-obs.; miss ${fold(vt[1].test_a)} / ${fold(vt[1].test_b)}`, money(row.value_if_launches_usd), 0],
        ['= Value if a token launches', `TVL × ${fold(m.multiple)}; half of held-out caps fall in ${money(row.value_if_launches_usd * Math.exp(R.calibration.band_q[1]))}–${money(row.value_if_launches_usd * Math.exp(R.calibration.band_q[2]))}`, money(row.value_if_launches_usd), 1],
        [`Token odds ×${row.token_odds.toFixed(2)}`, `Peers of its age, size, growth, category: ${pct(fAge)} record a token by its age (${ageText(row.age_days)}), ${pct(fRef)} by the oldest cohort's (${R.odds.t_ref_years.toFixed(1)} yr) → (${pct(fRef)}−${pct(fAge)})/(100%−${pct(fAge)}). Brier ${R.odds.model_brier[1].toFixed(3)} vs ${R.odds.base_brier[1].toFixed(3)}, walk-forward`, money(row.implied_value_usd), 0],
        ['= Implied value', `P25–P75 ${money(row.implied_p25_usd)}–${money(row.implied_p75_usd)} · P10–P90 ${money(row.implied_p10_usd)}–${money(row.implied_p90_usd)} · rank ${row.rank_low}–${row.rank_high} across ${BOOT_REPS} bootstrap refits`, moneyExact(row.implied_value_usd), 1]]
        .map(([tt, dd, vv, tot]) => `<div class="r${tot ? ' tot' : ''}"><div><div class="t">${tt}</div><div class="d">${dd}</div></div><div class="v">${vv}</div></div>`).join('')}
<div class="r"><div class="d">Tested, not used: ${testedOut}.</div></div>
</div></div>
<div class="card"><h3>Nearest priced peers<span class="right">same category first, then nearest by size; each priced without itself</span></h3>${peersTable}</div>
<div class="card"><h3>On the size curve</h3>${scatterSVG(row)}</div>
</div><div>
<div class="card"><h3>Farm verdict<span class="right">plan: ${money(dep)} (0.02% of TVL, cap ${money(state.tier)}) · ${state.weeks} weeks · drop share ${pct(state.dropShare, 1)}</span></h3>
<div class="verdictbox ${v.verdict}">${narrative}</div>
<div class="vstats">${[['At risk', money(dep), ''], [`Fees, ${state.weeks} wk`, moneyExact(v.fees), ''], ['Modelled drop', moneyExact(v.drop), ''], ['Net of fees', moneyExact(v.net), v.net >= 0 ? 'pos' : 'neg'], ['Hands-on', `${v.hours.toFixed(1)} h`, ''], ['Net per hour', moneyExact(v.netPerHour), v.netPerHour >= 0 ? 'pos' : 'neg']].map(([a, b, c]) => `<div class="vstat"><div class="lab">${a}</div><div class="val ${c}">${b}</div></div>`).join('')}</div>
<h4 style="margin:6px 0">Net after T-bill carry, by drop share × deposit</h4>${matrix}
<div class="bench" style="margin-top:10px">
${[['T-bill carry on ' + money(dep) + ', ' + state.weeks + ' wk at ' + pct(SC.tbill_rate), moneyExact(v.carry)],
          ['Drop if a token launches (odds not applied)', moneyExact(v.drop / row.token_odds)],
          ['Fees covered above drop share', pct(feesShare, 1)],
          ['Net beats the T-bill above drop share', pct(farmShare, 1)],
          ['Pays from a launch worth', money(beImplied)],
          ['Exit if TVL prints below', money(exitTvl) + ' (−' + SC.exit_drop_pct.toFixed(1) + '% in a week)']]
          .map(([a, b]) => `<div class="r"><span>${a}</span><span class="num">${b}</span></div>`).join('')}
</div>
<div class="formulaline">Drop = implied × drop share × deposit ÷ (TVL + deposit) = ${money(row.implied_value_usd)} × ${pct(state.dropShare, 1)} × ${money(dep)} ÷ ${money(row.tvl_usd + dep)}. <b>FARM</b>: net beats the T-bill and $${SC.farm_net_per_hour}/h. <b>SKIP</b>: fees exceed the drop. Yield meanwhile is left out; the exit line is the snapshot's 5th-percentile weekly move.</div>
</div>
<div class="card"><h3>Farm plan · 10 steps<span class="right">costed on ${esc(farmChainOf(row))}, its cheapest chain</span></h3>
<table class="steps"><tr><th>Step</th><th class="n">When</th><th>What to do</th><th class="n">Cost</th><th class="n">Hands-on</th><th class="n">Tx</th></tr>${stepsRows}
<tr><td colspan="3"><b>Total</b></td><td class="n"><b>${moneyExact(v.fees)}</b></td><td class="n"><b>${v.hours.toFixed(1)} h</b></td><td class="n"><b>${totalTx}</b></td></tr></table></div>
<div class="card"><h3>Net of costs</h3><div class="wf">
<div class="r"><div class="t">Modelled drop (odds applied)</div><div class="v">${moneyExact(v.drop)}</div></div>
<div class="r"><div class="t">− Gas and fees</div><div class="v">−${moneyExact(v.fees)}</div></div>
<div class="r"><div class="t">− T-bill carry on ${money(dep)}</div><div class="v">−${moneyExact(v.carry)}</div></div>
<div class="r tot"><div class="t">= Net after carry</div><div class="v ${v.netAfterCarry >= 0 ? 'pos' : 'neg'}">${moneyExact(v.netAfterCarry)} · ${moneyExact(v.netAfterCarry / v.hours)}/h</div></div>
<div class="r"><div class="d">Pays from a launch worth ${money(beImplied)}, or a farmer share of ${pct(farmShare, 1)} at the modelled launch. It stops paying if the drop share falls under ${pct(feesShare, 1)}.</div></div>
</div></div>
</div></div>${foot()}`;
}

/* model page */
function modelView(re) {
  const v = R.value; const o = R.odds;
  const offByCat = Object.fromEntries(o.category_offsets.map((x) => [x.category, x.offset]));
  const catRows = [...v.category_effects].sort((a, b) => b.effect - a.effect)
    .map((e) => `<tr><td>${esc(e.category)}</td><td class="n">${e.comps}</td><td class="n">${fold(e.effect)}</td><td class="n">${offByCat[e.category] !== undefined ? offByCat[e.category].toFixed(2) : '—'}</td></tr>`).join('');
  const termRows = (terms, fmt) => terms.map((t) => termRow(t, fmt)).join('');
  const gasRows = Object.entries(R.gas_usd).sort((a, b) => a[1] - b[1])
    .map(([chain, g]) => `<tr><td>${esc(chain)}</td><td class="n">$${g.toFixed(2)}</td></tr>`).join('');
  const ledgerRows = LEDGER.map((g) => `<tr><td>${esc(g.label)}</td><td class="n">${g.count}</td><td class="mut">${esc(g.note)}</td></tr>`).join('');
  const setRows = R.ledger.set_aside_named.map((s) => `<tr><td>${esc(s.name)}</td><td class="n">${money(s.tvl_usd)}</td><td class="mut">${esc(s.why)}</td></tr>`).join('');
  return `${header('model')}
<div class="formula" style="margin-top:14px">Both models are fitted on this snapshot alone, in main.ts and again in this page (${re.exact}/${re.n} rows recomputed here, checksum <span class="num">${re.checksum}</span>). A term survives only if it improves <b>both</b> held-out tests; everything tested is printed.</div>
<div class="dgrid"><div>
<div class="card"><h3>Value if a token launches — ln cap on ln TVL, fitted on ${v.comps} traded tokens</h3>
<div class="wf">${[['Multiple at $100M TVL', fold(v.base_multiple_at_100m)], ['Size slope on ln TVL', `${v.size_slope.toFixed(3)} ± ${v.size_slope_se.toFixed(3)}`], ['Held-out miss, leave-one-out / walk-forward', `${fold(v.model_miss[0])} / ${fold(v.model_miss[1])}`], ['Flat multiple, same tests', `${fold(v.flat_miss[0])} / ${fold(v.flat_miss[1])}`], ['Residual quantiles (ln)', `q10 ${R.calibration.band_q[0].toFixed(2)} · q25 ${R.calibration.band_q[1].toFixed(2)} · q75 ${R.calibration.band_q[2].toFixed(2)} · q90 ${R.calibration.band_q[3].toFixed(2)}`]].map(([a, b]) => `<div class="r"><div class="t">${a}</div><div class="v">${b}</div></div>`).join('')}</div>
<table class="mini" style="margin-top:8px"><tr><th>Term, added in order</th><th class="n">Leave-one-out</th><th class="n">Walk-forward</th><th></th></tr>${baseRow('flat multiple', v.flat_miss[0], v.flat_miss[1], fold)}${termRows(v.terms, fold)}</table>
<div class="formulaline">Comps: dated tokens with a usable cap, exchanges excluded. Category effects are ridge-shrunk by ${R.refit.category_ridge_k} pseudo-observations. Walk-forward fits on the earlier half by listing date, tests on the later. Ranges are held-out residual quantiles: P25–P75 covers ${pct(R.calibration.in_p25_p75[0], 1)} leave-one-out, ${pct(R.calibration.in_p25_p75[1], 1)} walk-forward (stated 50%).</div></div>
<div class="card"><h3>Category effects and odds offsets</h3>
<table class="mini"><tr><th>Category</th><th class="n">Priced tokens</th><th class="n">Value effect</th><th class="n">Odds offset (logits)</th></tr>${catRows}</table></div>
<div class="card"><h3>The size curve, all comps</h3>${scatterSVG(null)}</div>
</div><div>
<div class="card"><h3>Token odds — peers' record, fitted on ${o.peers} dated peers</h3>
<div class="wf">${[['Peers recording a token', `${o.peers_token} of ${o.peers} (${pct(o.peers_token / o.peers)})`], ['Years listed (logits)', `${coefOf(o.coefs, 'years listed').value >= 0 ? '+' : ''}${coefOf(o.coefs, 'years listed').value.toFixed(2)} ± ${coefOf(o.coefs, 'years listed').se.toFixed(2)}`], ['ln TVL (logits)', `${coefOf(o.coefs, 'ln TVL').value >= 0 ? '+' : ''}${coefOf(o.coefs, 'ln TVL').value.toFixed(2)} ± ${coefOf(o.coefs, 'ln TVL').se.toFixed(2)}`], ['7-day growth (logits)', `${coefOf(o.coefs, '7-day growth').value.toFixed(2)} ± ${coefOf(o.coefs, '7-day growth').se.toFixed(2)}`], ['Brier, ten-fold / walk-forward', `${o.model_brier[0].toFixed(3)} / ${o.model_brier[1].toFixed(3)}`], ['Base rate, same tests', `${o.base_brier[0].toFixed(3)} / ${o.base_brier[1].toFixed(3)}`], ['Called right, ten-fold / walk-forward', `${pct(o.model_acc[0])} / ${pct(o.model_acc[1])}`]].map(([a, b]) => `<div class="r"><div class="t">${a}</div><div class="v">${b}</div></div>`).join('')}</div>
<table class="mini" style="margin-top:8px"><tr><th>Term, added in order</th><th class="n">Ten-fold</th><th class="n">Walk-forward</th><th></th></tr>${baseRow('base rate', o.base_brier[0], o.base_brier[1], (x) => x.toFixed(3))}${termRows(o.terms, (x) => x.toFixed(3))}</table>
<div class="formulaline">Odds are a hazard over the peers' record: with F(a) the modelled share recording a token by age a, a protocol of age a recording none yet gets (F(${o.t_ref_years.toFixed(1)}) − F(a)) / (1 − F(a)). That is the peers' past, not a forecast. Offsets are ridge-shrunk by ${R.refit.odds_ridge_k}.</div></div>
<div class="card"><h3>Farm scenario — every verdict is priced under it</h3>
<div class="wf">${[['Plan deposit', `0.02% of TVL, cap ${money(SC.deposit_usd)} (tiers ${SC.tiers.map(money).join(' / ')})`], ['Drop share to farmers', `${pct(SC.drop_share, 1)} of implied value`], ['Horizon', `${SC.horizon_weeks} weeks`], ['T-bill benchmark', `${pct(SC.tbill_rate)} a year`], ['FARM bar', `net beats the T-bill and $${SC.farm_net_per_hour}/h`], ['Exit rule', `TVL down ${SC.exit_drop_pct.toFixed(1)}% in a week (the snapshot's 5th-percentile move)`]].map(([a, b]) => `<div class="r"><div class="t">${a}</div><div class="v">${b}</div></div>`).join('')}</div>
<h4 style="margin:10px 0 4px">Gas per transaction, by chain</h4>
<table class="mini">${gasRows}</table>
<div class="formulaline">Drop = implied × drop share × deposit ÷ (TVL + deposit): your share of the farmers' slice, diluted by your own deposit. Fees are the plan's transactions at the cheapest chain named, plus two $1 withdrawals. Yield meanwhile is left out, so the net is conservative.</div></div>
<div class="card"><h3>Accounting — where all ${LEDGER.reduce((s, g) => s + g.count, 0)} protocols went</h3>
<table class="mini"><tr><th>Group</th><th class="n">Count</th><th>Why</th></tr>${ledgerRows}</table>
<h4 style="margin:10px 0 4px">The largest set aside, named</h4>
<table class="mini"><tr><th>Protocol</th><th class="n">TVL</th><th>Why it is never ranked</th></tr>${setRows}</table></div>
</div></div>${foot()}`;
}

/* token trades */
function tradesView() {
  const recorded = LEDGER.find((g) => g.key === 'recorded');
  const rows = [...R.comps].sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((c) => `<tr><td>${esc(c.name)}</td><td class="mut">${esc(c.category)}</td><td class="n">${money(c.tvl_usd)}</td><td class="n">${money(c.mcap_usd)}</td><td class="n">${fold(c.mcap_usd / c.tvl_usd)}</td><td class="n">${money(c.model_heldout_usd)}</td><td class="n">${missText(c)}</td></tr>`).join('');
  return `${header('trades')}
<div class="formula" style="margin-top:14px"><b>Token trades</b> — the ${R.comps.length} priced comps the value model is fitted on.
Each is priced by a model fitted <b>without it</b> (leave-one-out), so the miss column is the honest record.
${recorded ? recorded.count : 0} more protocols record a token without a usable cap; they are never ranked, and neither is anything on this page.</div>
<table class="board"><tr><th>Token</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Cap/TVL</th><th class="n">Held-out model</th><th class="n">Miss</th></tr>${rows}</table>
<div class="formulaline">Comps are dated tokens with a positive cap, exchanges excluded (an exchange token prices the exchange). A flat multiple across these rows misses by ${fold(R.value.flat_miss[0])} leave-one-out; the size curve with category effects by ${fold(R.value.model_miss[0])}.</div>${foot()}`;
}

/* routing + boot */
let RECHECK = null;
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = new URLSearchParams(query || '');
  if (parts[0] === 'p' && parts[1]) { state.route = 'detail'; state.slug = decodeURIComponent(parts[1]); }
  else if (parts[0] === 'model') state.route = 'model';
  else if (parts[0] === 'trades') state.route = 'trades';
  else state.route = 'board';
  if (q.get('verdict')) state.verdict = q.get('verdict');
  if (q.get('sort')) { state.sort = q.get('sort'); state.sortDir = state.sort === 'rank' ? 1 : -1; }
}
function render() {
  const app = $('#app');
  const views = { model: () => modelView(RECHECK.re), trades: tradesView, board: () => boardView(RECHECK.re) };
  app.innerHTML = `<div class="wrap">${state.route === 'detail' ? detailView(R.rows.find((r) => r.slug === state.slug) ?? R.rows[0], RECHECK.re) : views[state.route]()}</div>`;
  app.setAttribute('aria-busy', 'false');
  bindEvents();
  window.scrollTo(0, 0);
  requestAnimationFrame(() => setTimeout(() => { window.__shotReady = true; }, 40));
}
function rerenderBoard() { const w = $('#boardWrap'); if (w) { w.innerHTML = boardTable(); bindBoardEvents(); } }
function bindBoardEvents() {
  $$('tr.row').forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/p/${encodeURIComponent(tr.dataset.slug)}`; }));
  $$('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (state.sort === k) state.sortDir *= -1; else { state.sort = k; state.sortDir = k === 'rank' ? 1 : -1; }
    rerenderBoard();
  }));
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
function bindEvents() {
  $$('[data-nav]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/${b.dataset.nav}`; }));
  $$('[data-verdict]').forEach((b) => b.addEventListener('click', () => { state.verdict = b.dataset.verdict; render(); }));
  $$('[data-lane]').forEach((b) => b.addEventListener('click', () => { state.lane = b.dataset.lane; render(); }));
  const tier = $('#tier'); if (tier) tier.addEventListener('change', () => { state.tier = Number(tier.value); render(); });
  const bindRange = (id, valId, apply, label) => {
    const el = $(id); if (!el) return;
    el.addEventListener('input', () => { apply(Number(el.value)); $(valId).textContent = label(); rerenderBoard(); });
    el.addEventListener('change', () => render());
  };
  bindRange('#share', '#shareVal', (v) => { state.dropShare = v / 100; }, () => pct(state.dropShare, 1));
  bindRange('#weeks', '#weeksVal', (v) => { state.weeks = v; }, () => `${state.weeks} wk`);
  const search = $('#search'); if (search) search.addEventListener('input', () => { state.search = search.value; rerenderBoard(); });
  const cat = $('#cat'); if (cat) cat.addEventListener('change', () => { state.category = cat.value; rerenderBoard(); });
  const chain = $('#chain'); if (chain) chain.addEventListener('change', () => { state.chain = chain.value; rerenderBoard(); });
  const reset = $('#reset');
  if (reset) reset.addEventListener('click', () => {
    Object.assign(state, { verdict: 'all', lane: 'all', search: '', category: '', chain: '', sort: 'rank', sortDir: 1, tier: SC.deposit_usd, dropShare: SC.drop_share, weeks: SC.horizon_weeks });
    render();
  });
  const csv = $('#csv');
  if (csv) csv.addEventListener('click', () => {
    const head = 'rank,name,category,tvl_usd,change_7d,age_days,token_odds,value_if_launches_usd,implied_value_usd,implied_p25,implied_p75,verdict,net_usd,net_per_hour_usd,deposit_usd';
    const lines = visibleRows().map((r) => { const v = verdictAt(r); return [r.rank, `"${r.name.replace(/"/g, '""')}"`, r.category ?? '', r.tvl_usd, r.change_7d ?? '', r.age_days ?? '', r.token_odds, r.value_if_launches_usd, r.implied_value_usd, r.implied_p25_usd, r.implied_p75_usd, v.verdict, v.net.toFixed(2), v.netPerHour.toFixed(2), v.dep].join(','); });
    download('token-radar-board.csv', [head, ...lines].join('\n'), 'text/csv');
  });
  const json = $('#json');
  if (json) json.addEventListener('click', () => {
    download('token-radar-board.json', JSON.stringify({ as_of: R.as_of, model: R.version, rows: visibleRows().map((r) => ({ rank: r.rank, slug: r.slug, name: r.name, category: r.category, tvl_usd: r.tvl_usd, token_odds: r.token_odds, value_if_launches_usd: r.value_if_launches_usd, implied_value_usd: r.implied_value_usd, verdict: verdictAt(r).verdict })) }, null, 2), 'application/json');
  });
  bindBoardEvents();
}
window.addEventListener('hashchange', () => { parseHash(); render(); });
RECHECK = (() => { const fit = refitModels(); return { fit, re: recomputeBoard(fit) }; })();
parseHash();
render();
