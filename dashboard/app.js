// Token Radar's page: reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the coverage ledger, the fitted model with its held-out record,
// the ranked board with token odds and a costed farm verdict on every row, a
// per-protocol detail view (breakdown, Compare-3, What-If, ten costed steps),
// and the live-token set aside. No network: every byte shown is in data.js.
// State lives in the hash, so a screenshot can open the board, one protocol,
// or one filter by URL alone.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('app');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', selected: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtMoney2(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function pctClass(n) { return n === null || n === undefined ? '' : n >= 0 ? 'pos' : 'neg'; }

  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  var M = DATA.model;
  var L = DATA.ledger;
  var maxImplied = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { seen[r.category || 'Other'] = true; });
    return Object.keys(seen).sort();
  }

  function ledgerStrip() {
    var setAside = L.excluded_category + L.versioned + L.wrapped_name + L.exchange_name;
    return '<div class="strip" aria-label="Coverage ledger">' +
      '<div class="cell"><span class="k">Protocols accounted for</span><span class="v"><span class="y">' + L.total + '</span> <small>every one</small></span></div>' +
      '<div class="cell"><span class="k">Already trade</span><span class="v">' + L.traded + '</span></div>' +
      '<div class="cell"><span class="k">Set aside by rule</span><span class="v">' + setAside + ' <small>(' + L.excluded_category + ' bridge/staking/CEX · ' + L.versioned + ' versioned · ' + L.wrapped_name + ' wrapped)</small></span></div>' +
      '<div class="cell"><span class="k">Ranked pre-token</span><span class="v"><span class="y">' + L.ranked + '</span> <small>rows</small></span></div>' +
      '<div class="cell"><span class="k">Watchlist covered</span><span class="v">' + L.watchlist + ' / ' + DATA.watchlist_size + '</span></div>' +
      '<div class="cell"><span class="k">Early radar</span><span class="v">' + (L.early_below_floor + L.early_above_floor) + ' <small>(' + L.early_above_floor + ' above the $50M floor)</small></span></div>' +
      '</div>';
  }

  function integrityStrip() {
    var t = {};
    M.tests.forEach(function (x) { t[x.term] = x; });
    var g = t['seven-day growth'] || {};
    var a = t['age with no token'] || {};
    var ch = t['chain breadth'] || {};
    return '<div class="integrity"><b>Model integrity.</b> Every value term was fitted on this snapshot and tested held-out twice ' +
      '(fit on half the live protocols, scored on the other half, then swapped; median log error of predicted market cap). ' +
      'Multiples: category medians shrunk k=' + M.shrink_k + ' toward the global ' + M.global_median + 'x. ' +
      'Growth <span class="mono">weight ' + M.growth_weight + '</span> (err ' + g.err_a + '/' + g.err_b + ' vs ' + g.baseline_a + '/' + g.baseline_b + ' without it). ' +
      'Age <span class="mono">' + esc(a.choice || '') + '</span> (err ' + a.err_a + '/' + a.err_b + '). ' +
      'Chain breadth tested, ' + (ch.kept ? 'kept at +' + M.chains_weight : 'dropped') + '. ' +
      'Token odds from the peers\u2019 record: Brier <span class="mono">' + M.odds_brier_a + '/' + M.odds_brier_b + '</span> held-out vs ' + M.odds_base_a + '/' + M.odds_base_b + ' for the base rate. ' +
      'Implied value is a model, not a price.</div>';
  }

  function controls(count) {
    var cats = categories().map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var sorts = [['implied', 'Implied value'], ['expected', 'Expected value'], ['odds', 'Token odds'], ['net', 'Farm net / hour'], ['tvl', 'TVL'], ['growth', '7-day growth']]
      .map(function (s) { return '<option value="' + s[0] + '"' + (state.sort === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('');
    return '<div class="controls">' +
      '<div><label for="q">Search</label><input id="q" type="search" placeholder="Name, category or chain" value="' + esc(state.q) + '"></div>' +
      '<div><label for="cat">Category</label><select id="cat"><option value="all">All categories</option>' + cats + '</select></div>' +
      '<div><label for="sort">Sort by</label><select id="sort">' + sorts + '</select></div>' +
      '<div><label>Token status</label><span class="seg"><button data-tab="pre-token" class="' + (state.tab === 'pre-token' ? 'on' : '') + '">Pre-token</button><button data-tab="live" class="' + (state.tab === 'live' ? 'on' : '') + '">Live token</button></span></div>' +
      '<span class="count">' + count + ' rows shown</span></div>';
  }

  function visibleRows() {
    var rows = DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.q) {
        var hay = (r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(state.q.toLowerCase()) < 0) return false;
      }
      return true;
    });
    var key = { implied: 'implied_value_usd', expected: 'expected_value_usd', odds: 'token_odds', tvl: 'tvl_usd', growth: 'change_7d' }[state.sort];
    rows.sort(function (a, b) {
      var va = state.sort === 'net' ? a.farm.net_per_hour_usd : a[key];
      var vb = state.sort === 'net' ? b.farm.net_per_hour_usd : b[key];
      return (vb || 0) - (va || 0) || a.rank - b.rank;
    });
    return rows;
  }

  function verdictCell(f) {
    var be = f.break_even_usd === null ? 'no break-even \u2264 $5,000' : 'break-even ' + fmtUsd(f.break_even_usd);
    return '<span class="chip ' + f.verdict + '">' + f.verdict + '</span> <span class="num">' + fmtMoney2(f.net_per_hour_usd) + '/h</span><span class="be">' + be + '</span>';
  }

  function boardTable(rows) {
    var head = '<table class="board" id="board"><thead><tr>' +
      '<th class="l">Rank</th><th class="l">Protocol</th><th>TVL</th><th>7D</th><th>Age</th><th>\u00D7 Mult</th><th>Implied value</th><th>Token odds</th><th>Expected</th><th class="l">Farm verdict</th></tr></thead><tbody>';
    var body = rows.map(function (r) {
      var w = Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100));
      var ow = Math.round(r.token_odds * 100);
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td class="rank n">' + r.rank + '</td>' +
        '<td class="l"><span class="pname">' + esc(r.name) + '</span>' + (r.on_watchlist ? '<span class="wl">watchlist</span>' : '') + '<br><span class="psub">' + esc(r.category || 'Other') + ' \u00B7 ' + esc(r.chains.slice(0, 3).join(', ')) + '</span></td>' +
        '<td class="n">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="n ' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="n">' + fmtAge(r.age_days) + '</td>' +
        '<td class="n">' + r.model.multiple.toFixed(3) + 'x</td>' +
        '<td class="n"><span class="bar"><i style="width:' + w + '%"></i></span>' + fmtUsd(r.implied_value_usd) + '</td>' +
        '<td class="n"><span class="bar oddsbar"><i style="width:' + ow + '%"></i></span>' + ow + '%</td>' +
        '<td class="n">' + fmtUsd(r.expected_value_usd) + '</td>' +
        '<td class="l">' + verdictCell(r.farm) + '</td></tr>';
    }).join('');
    return head + body + '</tbody></table>';
  }

  function liveTable() {
    var head = '<table class="board" id="board"><thead><tr><th class="l">Protocol</th><th>Market cap</th><th>TVL</th><th>MC/TVL</th><th>7D</th></tr></thead><tbody>';
    var body = DATA.live.map(function (r) {
      return '<tr><td class="l"><span class="pname">' + esc(r.name) + '</span><br><span class="psub">' + esc(r.category || 'Other') + ' \u00B7 ' + esc(r.chains.slice(0, 3).join(', ')) + '</span></td>' +
        '<td class="n">' + fmtUsd(r.mcap_usd) + '</td><td class="n">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="n">' + (r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(3) + 'x' : 'n/a') + '</td>' +
        '<td class="n ' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</td></tr>';
    }).join('');
    return '<p class="lede">These protocols\u2019 tokens already trade. They are the pricing comps the model is fitted from, shown with the market\u2019s own values and never mixed into the ranking.</p>' + head + body + '</tbody></table>';
  }

  function maturityMult(shape, age) {
    var a = age === null || age === undefined ? 365 : age;
    if (shape === 'steep') return 0.5 + (Math.min(Math.max(a, 0), 730) / 730) * 0.5;
    if (shape === 'none') return 1;
    return 0.6 + (Math.min(Math.max(a, 0), 1095) / 1095) * 0.4;
  }
  function growthMult(g) {
    return 1 + (Math.min(60, Math.max(-40, g || 0)) / 100) * M.growth_weight;
  }
  function catP75(category) {
    for (var i = 0; i < M.multiples.length; i++) if (M.multiples[i].category === category) return M.multiples[i].p75;
    return null;
  }

  function compare3(r) {
    var start = Math.max(1, Math.min(r.rank - 1, DATA.rows.length - 2));
    var peers = DATA.rows.filter(function (x) { return x.rank >= start && x.rank <= start + 2; })
      .sort(function (a, b) { return a.rank - b.rank; });
    var rows = peers.map(function (x) {
      return '<tr' + (x.slug === r.slug ? ' class="me"' : '') + '><td class="l">#' + x.rank + ' ' + esc(x.name) + '</td>' +
        '<td class="n">' + fmtUsd(x.implied_value_usd) + '</td><td class="n">' + Math.round(x.token_odds * 100) + '%</td>' +
        '<td class="n">' + fmtUsd(x.expected_value_usd) + '</td><td class="l"><span class="chip ' + x.farm.verdict + '">' + x.farm.verdict + '</span></td></tr>';
    }).join('');
    return '<h3>Compare-3: nearest by implied value</h3><table class="mini"><thead><tr><th class="l">Protocol</th><th>Implied</th><th>Odds</th><th>Expected</th><th class="l">Farm</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function whatIf(r) {
    var base = r.implied_value_usd;
    var g2 = Math.round(r.tvl_usd * r.model.multiple * growthMult((r.change_7d || 0) + 20) * r.model.maturity_multiplier * r.model.chains_multiplier);
    var p75 = catP75(r.category || 'Other');
    var m2 = p75 === null ? null : Math.round(r.tvl_usd * p75 * r.model.growth_multiplier * r.model.maturity_multiplier * r.model.chains_multiplier);
    var a2 = Math.round(r.tvl_usd * r.model.multiple * r.model.growth_multiplier * maturityMult(M.maturity, (r.age_days || 365) + 365) * r.model.chains_multiplier);
    function row(label, v) {
      if (v === null) return '<tr><td class="l">' + label + '</td><td class="n">n/a</td><td class="n">n/a</td></tr>';
      var d = ((v - base) / base) * 100;
      return '<tr><td class="l">' + label + '</td><td class="n">' + fmtUsd(v) + '</td><td class="n ' + pctClass(d) + '">' + fmtPct(d) + '</td></tr>';
    }
    return '<h3>What-If: one input moved, the rest held</h3><table class="mini"><thead><tr><th class="l">Scenario</th><th>Implied</th><th>Change</th></tr></thead><tbody>' +
      row('7-day growth +20 points', g2) +
      row('Multiple at category 75th percentile' + (p75 === null ? '' : ' (' + p75.toFixed(3) + 'x)'), m2) +
      row('One more year with no token', a2) +
      '</tbody></table>';
  }

  function detail(r) {
    var f = r.farm;
    var steps = r.farm_steps.map(function (s) {
      var parts = s.split(' Cost: ');
      var cost = parts.length > 1 ? 'Cost: ' + parts.slice(1).join(' Cost: ') : '';
      return '<li><b>' + esc(parts[0]) + '</b><span class="ct">' + esc(cost) + '</span></li>';
    }).join('');
    return '<section class="detail" aria-label="Protocol detail">' +
      '<div class="dhead"><span class="rankof">Rank ' + r.rank + ' of ' + DATA.rows.length + '</span><h2>' + esc(r.name) + '</h2>' +
      '<button class="close" data-close="1">Back to board</button></div>' +
      '<div class="dsub">' + esc(r.category || 'Other') + ' \u00B7 ' + esc(r.chains.join(', ')) + ' \u00B7 records no token' + (r.on_watchlist ? ' \u00B7 on the watchlist' : ' \u00B7 early radar') + '</div>' +
      '<div class="dgrid"><div class="dcol">' +
      '<h3>Implied value, term by term</h3><div class="kv">' +
      '<div><span class="k">TVL</span><span class="v num">' + fmtUsd(r.tvl_usd) + '</span></div>' +
      '<div><span class="k">Category multiple</span><span class="v num">' + r.model.multiple.toFixed(4) + 'x</span></div>' +
      '<div><span class="k">7-day growth</span><span class="v num ' + pctClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</span></div>' +
      '<div><span class="k">Growth multiplier</span><span class="v num">' + r.model.growth_multiplier.toFixed(3) + '</span></div>' +
      '<div><span class="k">Age multiplier</span><span class="v num">' + r.model.maturity_multiplier.toFixed(3) + '</span></div>' +
      '<div><span class="k">Age, no token</span><span class="v num">' + fmtAge(r.age_days) + '</span></div>' +
      '<div><span class="k">Implied value</span><span class="v big num">' + fmtUsd(r.implied_value_usd) + '</span></div>' +
      '<div><span class="k">Token odds</span><span class="v num">' + Math.round(r.token_odds * 100) + '%</span></div>' +
      '<div><span class="k">Expected value</span><span class="v num">' + fmtUsd(r.expected_value_usd) + '</span></div></div>' +
      '<div class="formula"><span class="mono">TVL \u00D7 ' + r.model.multiple.toFixed(4) + ' \u00D7 ' + r.model.growth_multiplier.toFixed(3) + ' \u00D7 ' + r.model.maturity_multiplier.toFixed(3) + ' = ' + fmtUsd(r.implied_value_usd) + '</span> \u2014 the same number board.json carries. Expected value weights it by the token odds. This is an estimate, not a price.</div>' +
      '<h3>Farm verdict, costed</h3><div class="verdictbox">' +
      '<div class="row"><span>Verdict</span><span><span class="chip ' + f.verdict + '">' + f.verdict + '</span></span></div>' +
      '<div class="row"><span>Recommended deposit</span><b class="num">' + fmtUsd(f.deposit_usd) + '</b></div>' +
      '<div class="row"><span>Break-even deposit</span><b class="num">' + (f.break_even_usd === null ? 'none \u2264 $5,000' : fmtUsd(f.break_even_usd)) + '</b></div>' +
      '<div class="row"><span>Expected reward</span><b class="num">' + fmtMoney2(f.expected_reward_usd) + '</b></div>' +
      '<div class="row"><span>Costs (gas + capital)</span><b class="num">' + fmtMoney2(f.cost_usd) + '</b></div>' +
      '<div class="row"><span>Net over ' + f.hold_days + ' days</span><b class="num">' + fmtMoney2(f.net_usd) + '</b></div>' +
      '<div class="row"><span>Hands-on time</span><b class="num">' + f.hours.toFixed(2) + ' h</b></div>' +
      '<div class="row"><span>Net per hour</span><b class="num">' + fmtMoney2(f.net_per_hour_usd) + '/h</b></div></div>' +
      compare3(r) + whatIf(r) +
      '</div><div class="dcol"><h3>Farm plan: ten costed steps</h3><ol class="steps">' + steps + '</ol>' +
      '<p class="ct" style="color:var(--muted);font-size:11.5px">Points live in the team\u2019s database, not on-chain: rules can change, top wallets get locked, KYC can appear at the finish line. The plan is sustained weekly activity, never a burst.</p>' +
      '</div></div></section>';
  }

  function modelSection() {
    var tests = M.tests.map(function (t) {
      return '<tr><td class="l">' + esc(t.term) + '</td><td class="l">' + esc(t.choice) + '</td><td class="n">' + t.err_a + ' / ' + t.err_b + '</td><td class="n">' + t.baseline_a + ' / ' + t.baseline_b + '</td><td class="l">' + (t.kept ? 'kept' : 'dropped') + '</td></tr>';
    }).join('');
    var mults = M.multiples.slice(0, 10).map(function (m) {
      return '<tr><td class="l">' + esc(m.category) + '</td><td class="n">' + m.multiple.toFixed(3) + 'x</td><td class="n">' + m.p75.toFixed(3) + 'x</td><td class="n">' + m.comps + '</td></tr>';
    }).join('');
    return '<section class="model"><h2>How the model is fitted, and how it was tested</h2>' +
      '<p>Implied value is <b>TVL \u00D7 category multiple \u00D7 growth multiplier \u00D7 age multiplier</b>. The multiple is the median market-cap-to-TVL of the snapshot\u2019s own live protocols in the category (ratios winsorized, shrunk toward the global median ' + M.global_median + 'x with k=' + M.shrink_k + ', capped 0.05\u20130.6x). Growth enters clamped to \u221240%/+60% at weight ' + M.growth_weight + '; age enters as ' + esc((M.tests.filter(function (t) { return t.term === 'age with no token'; })[0] || {}).choice || '') + '. Every term was fitted on one half of the live protocols and scored on the other half, then the halves swapped: the errors below are median log errors of predicted market cap, both folds shown, nothing cherry-picked. Token odds are a logistic fit on the category\u2019s token base rate, log TVL and age, Brier ' + M.odds_brier_a + '/' + M.odds_brier_b + ' held-out against ' + M.odds_base_a + '/' + M.odds_base_b + ' for the base rate alone. Live-token protocols are never ranked; they are the comps.</p>' +
      '<div class="cols"><div><h3 style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:var(--muted)">Held-out tests (fold A / fold B)</h3>' +
      '<table class="mini"><thead><tr><th class="l">Term</th><th class="l">Choice</th><th>Error</th><th>Without it</th><th class="l">Kept</th></tr></thead><tbody>' + tests + '</tbody></table></div>' +
      '<div><h3 style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:var(--muted)">Category multiples (top 10)</h3>' +
      '<table class="mini"><thead><tr><th class="l">Category</th><th>Multiple</th><th>75th pct</th><th>Comps</th></tr></thead><tbody>' + mults + '</tbody></table></div></div>' +
      '<p><b>Farm verdicts</b> price a stated points model: farmers share 4% of the launch value, one farmer\u2019s share is their deposit against a cohort holding 2% of TVL, costs are chain gas for the plan\u2019s transactions plus capital at 5% a year. The break-even deposit is the smallest deposit whose expected reward covers those costs. <b>Farm</b> means net \u2265 $15 per hands-on hour, <b>marginal</b> a positive net below that, <b>skip</b> a negative net at the recommended deposit. Every figure is an estimate under those assumptions, printed so a reader can disagree with them.</p></section>';
  }

  function render() {
    var rows = state.tab === 'live' ? DATA.live : visibleRows();
    var selected = null;
    if (state.selected) {
      for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === state.selected) selected = DATA.rows[i];
    }
    var html = '<header class="top"><div><span class="logo"></span><h1 style="display:inline">Token Radar</h1></div>' +
      '<div class="meta">Snapshot ' + esc(DATA.as_of) + ' \u00B7 DefiLlama protocol index \u00B7 radar-3 model<br>Every one of ' + L.total + ' protocols accounted for</div></header>';
    if (selected) {
      html += detail(selected);
    } else {
      html += '<p class="lede"><b>' + L.ranked + ' pre-token protocols, ranked by implied launch value.</b> All ' + DATA.watchlist_size + ' watchlist protocols covered, plus ' + (L.early_below_floor + L.early_above_floor) + ' early ones. Every row carries token odds and a costed farm verdict with its break-even deposit.</p>' +
        ledgerStrip() + integrityStrip() + controls(rows.length) +
        (state.tab === 'live' ? liveTable() : boardTable(rows));
    }
    html += modelSection() +
      '<footer class="foot">Token Radar \u00B7 snapshot ' + esc(DATA.as_of) + ' \u00B7 ' + esc(DATA.source) + ' \u00B7 A protocol records no token when the snapshot carries no market cap, no CoinGecko id and no symbol for it; that record is not proof. Farming is speculative: points rules change, and most farms return less than their costs.</footer>';
    app.innerHTML = html;
    app.setAttribute('aria-busy', 'false');
    bind();
  }

  function bind() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; writeHash(); render(); var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); });
    var cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var sort = document.getElementById('sort');
    if (sort) sort.addEventListener('change', function () { state.sort = sort.value; writeHash(); render(); });
    app.querySelectorAll('[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { state.tab = b.getAttribute('data-tab'); state.selected = null; writeHash(); render(); });
    });
    app.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { state.selected = tr.getAttribute('data-slug'); writeHash(); render(); window.scrollTo(0, 0); });
    });
    app.querySelectorAll('[data-close]').forEach(function (b) {
      b.addEventListener('click', function () { state.selected = null; writeHash(); render(); });
    });
  }

  readHash();
  render();
})();
