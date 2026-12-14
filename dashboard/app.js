'use strict';
/* Token Launch Radar v2 dashboard. Data: window.RADAR from ../data.js, written by
   main.ts from the same board.json rows -- screenshots and code cannot disagree. */
const R = window.RADAR, $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd = (n) => n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M'
  : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'k' : '$' + Math.round(n);
const pct = (n) => n === null || n === undefined ? '—' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
const ageTxt = (d) => d === null ? 'unknown' : d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd';

const V = R.validation, L = R.lanes, P = R.prevalence;
$('ver').textContent = R.model_version;
$('snap').innerHTML = 'Snapshot ' + esc(R.as_of) + '<br>watchlist floor ' + usd(R.floor_usd) + ' TVL';
$('evidence').innerHTML = [
  [L.total + ' accounted', L.ranked + ' ranked pre-token · ' + L.records_token + ' record a token · ' + L.excluded + ' excluded products', ''],
  [V.median_ratio_error + '× median error', 'held-out 5-fold, fitted on ' + V.train_n + ' live tokens (old 0.25×TVL rule: ' + V.baseline_median_ratio_error + '×)', 'amber'],
  [Math.round(V.within_3x_share * 100) + '% within 3×', 'held-out predictions; mean |log10 error| ' + V.mae_log10 + ', 80th pct ' + V.p80_ratio_error + '×', ''],
  ['AUC ' + P.auc + ' · Brier ' + P.brier, 'peer token prevalence, leave-one-out on ' + P.n + ' protocols (not a launch forecast)', 'blue'],
  [L.watchlist + ' / ' + L.watchlist + ' watchlist', 'plus ' + L.early + ' early pre-token rows below the floor — floor is not the ceiling', 'amber'],
].map(([n, l, c]) => '<div class="ev ' + c + '"><div class="num">' + n + '</div><div class="lab">' + l + '</div></div>').join('');

const laneSeg = [
  [L.ranked, '#2dd4bf', 'ranked pre-token'], [L.records_token, '#60a5fa', 'already record a token'],
  [L.excluded, '#475569', 'excluded wrapped/staked/bridge/CEX/versioned']];
$('lanes').innerHTML = '<b>Every protocol in the snapshot, one lane each (' + L.total + '):</b>' +
  '<div class="lane-bar">' + laneSeg.map(([n, c]) =>
    '<div style="width:' + (100 * n / L.total) + '%;background:' + c + '"></div>').join('') + '</div>' +
  laneSeg.map(([n, c, l]) => '<span class="sw" style="background:' + c + '"></span><b>' + n + '</b> ' + l).join('') +
  '<br><span class="muted">Excluded reasons: ' +
  L.excluded_reasons.map((r) => esc(r.reason) + ' ×' + r.count).join(' · ') +
  '. Training used ' + L.training_used + ' of ' + L.records_token_positive_mcap +
  ' positive-mcap protocols; ' + L.training_excluded_live + ' set aside (cap belongs to a parent/exchange).</span>';
$('formula').textContent = 'Fitted model:  ' + R.formula + '   (Huber + ridge, category offset shrunk n/(n+15); band = held-out 10–90% error)';

/* ---------------- board state ---------------- */
let view = 'board', sortKey = 'rank', sortDir = 1, selected = R.rows[0].slug;
const COLS = [
  ['rank', '#', 0], ['name', 'Protocol', 0], ['category', 'Category', 0], ['tvl_usd', 'TVL', 1],
  ['change_7d', '7d', 1], ['age_days', 'Age', 1], ['implied_value_usd', 'Implied value (80% band)', 1],
  ['peer_token_prevalence', 'Peer prev.', 1], ['farm_cost_usd', 'Farm cost', 1]];
$('head-row').innerHTML = COLS.map(([k, label, num]) =>
  '<th' + (num ? ' style="text-align:right"' : '') + '><button type="button" data-sort="' + k + '">' +
  label + ' <span data-arrow="' + k + '"></span></button></th>').join('');
document.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.sort;
  if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = k === 'name' || k === 'category' ? 1 : -1; if (k === 'rank') sortDir = 1; }
  render();
}));
const cats = [...new Set(R.rows.map((r) => r.category || '(none)'))].sort();
$('category').innerHTML = '<option value="all">All categories</option>' +
  cats.map((c) => '<option>' + esc(c) + '</option>').join('');
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
$('chain').innerHTML = '<option value="all">All chains</option>' +
  chains.map((c) => '<option>' + esc(c) + '</option>').join('');
['q', 'category', 'chain', 'verdict'].forEach((id) =>
  $(id).addEventListener('input', render));
function setView(v) {
  view = v;
  ['board', 'watch', 'live'].forEach((x) => $('tab-' + x).setAttribute('aria-pressed', String(x === v)));
  $('board-title').textContent = v === 'live' ? 'Live tokens — already trading (real mcap, not ranked)'
    : v === 'watch' ? 'Watchlist — the 40 above the floor' : 'Ranked board — pre-token only';
  render();
}
['board', 'watch', 'live'].forEach((x) => $('tab-' + x).addEventListener('click', () => setView(x)));

function filtered() {
  const q = $('q').value.trim().toLowerCase(), cat = $('category').value,
    chain = $('chain').value, verdict = $('verdict').value;
  let rows = view === 'watch' ? R.rows.filter((r) => r.watchlist) : [...R.rows];
  rows = rows.filter((r) =>
    (cat === 'all' || (r.category || '(none)') === cat) &&
    (chain === 'all' || r.chains.includes(chain)) &&
    (verdict === 'all' || r.verdict === verdict) &&
    (!q || (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().includes(q)));
  rows.sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    const c = typeof x === 'string' || typeof y === 'string'
      ? String(x ?? '').localeCompare(String(y ?? '')) : (x ?? -Infinity) - (y ?? -Infinity);
    return c * sortDir || a.rank - b.rank;
  });
  return rows;
}
function render() {
  document.querySelectorAll('[data-arrow]').forEach((s) =>
    s.textContent = s.dataset.arrow === sortKey ? (sortDir === 1 ? '▲' : '▼') : '');
  if (view === 'live') return renderLive();
  const rows = filtered();
  $('count').textContent = rows.length + ' of ' + R.rows.length + ' ranked';
  $('empty').hidden = rows.length > 0;
  $('board-body').innerHTML = rows.map((r) =>
    '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === selected ? ' class="sel"' : '') + '>' +
    '<td class="rank">' + r.rank + '</td>' +
    '<td><span class="pname">' + esc(r.name) + '</span>' +
      (r.watchlist ? '<span class="badge b-watch">WATCHLIST</span>' : '') +
      '<span class="badge b-' + r.verdict + '">' + r.verdict.toUpperCase() + '</span>' +
      '<br><span class="pslug">' + esc(r.slug) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) +
      (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</span></td>' +
    '<td>' + esc(r.category || '—') + '</td>' +
    '<td class="num-cell">' + usd(r.tvl_usd) + '</td>' +
    '<td class="num-cell ' + ((r.change_7d ?? 0) >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
    '<td class="num-cell">' + ageTxt(r.age_days) + '</td>' +
    '<td class="num-cell"><b>' + usd(r.implied_value_usd) + '</b><span class="band">' +
      usd(r.implied_low_usd) + ' – ' + usd(r.implied_high_usd) + '</span></td>' +
    '<td class="num-cell">' + Math.round(r.peer_token_prevalence * 100) + '%</td>' +
    '<td class="num-cell">$' + r.farm_cost_usd.toFixed(2) + '</td></tr>').join('');
  document.querySelectorAll('#board-body tr').forEach((tr) =>
    tr.addEventListener('click', () => { selected = tr.dataset.slug; render(); }));
  renderDetail(rows.find((r) => r.slug === selected) || rows[0] || R.rows[0]);
}
function renderLive() {
  $('count').textContent = R.live.length + ' largest live tokens shown';
  $('empty').hidden = true;
  $('board-body').innerHTML = R.live.map((r, i) =>
    '<tr><td class="rank">' + (i + 1) + '</td><td><span class="pname">' + esc(r.name) +
    '</span><br><span class="pslug">' + esc(r.slug) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) + '</span></td>' +
    '<td>' + esc(r.category || '—') + '</td><td class="num-cell">' + usd(r.tvl_usd) + '</td>' +
    '<td class="num-cell ' + ((r.change_7d ?? 0) >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
    '<td class="num-cell">—</td><td class="num-cell"><b>' + usd(r.mcap_usd) +
    '</b><span class="band">real market cap</span></td><td class="num-cell">100%</td>' +
    '<td class="num-cell">—</td></tr>').join('');
}
function renderDetail(r) {
  if (!r) return;
  selected = r.slug;
  $('detail').innerHTML =
    '<p class="muted" style="margin:0">Rank #' + r.rank + ' of ' + R.rows.length +
      (r.watchlist ? ' · watchlist' : ' · early (below floor)') + '</p>' +
    '<h2>' + esc(r.name) + ' <span class="badge b-' + r.verdict + '">' + r.verdict.toUpperCase() + '</span></h2>' +
    '<p class="muted" style="margin:0">' + esc(r.slug) + ' · ' + esc(r.category || 'no category') +
      ' · ' + esc(r.chains.join(', ') || 'no chain listed') + '</p>' +
    '<p class="big-implied">' + usd(r.implied_value_usd) + '</p>' +
    '<p class="muted" style="margin:0">implied value · 80% held-out band ' + usd(r.implied_low_usd) +
      ' – ' + usd(r.implied_high_usd) + '</p>' +
    '<dl class="kv">' +
    '<dt>TVL</dt><dd>' + usd(r.tvl_usd) + '</dd>' +
    '<dt>7-day change</dt><dd>' + pct(r.change_7d) + '</dd>' +
    '<dt>Age tracked</dt><dd>' + ageTxt(r.age_days) + (r.listed_at ? ' (since ' + esc(r.listed_at) + ')' : '') + '</dd>' +
    '<dt>Category offset</dt><dd>' + (r.category_offset_log10 >= 0 ? '+' : '') + r.category_offset_log10 + ' log10</dd>' +
    '<dt>Peer token prevalence</dt><dd>' + Math.round(r.peer_token_prevalence * 100) + '% of similar protocols</dd>' +
    '<dt>Farm capital at risk</dt><dd>$' + r.farm_capital_usd + '</dd>' +
    '<dt>All-in farm cost</dt><dd>$' + r.farm_cost_usd.toFixed(2) + ' over ' + r.farm_hold_days + ' days</dd>' +
    '<dt>Prev.-weighted implied / $1 cost</dt><dd>' + Math.round(r.implied_value_usd * r.peer_token_prevalence / r.farm_cost_usd).toLocaleString('en-US') + '×</dd></dl>' +
    '<h3>Farm plan — concrete steps, cost &amp; time</h3><ol class="steps">' +
    r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<p class="muted">Verdict rule: FARM ≥ 1,000,000× prevalence-weighted implied per $1 of farm cost, WAIT ≥ 250,000×, else SKIP. ' +
    'Prevalence peers: same age band, same category weighted ×3 (LOO AUC ' + P.auc + ').</p>';
}
$('method').innerHTML = '<h2>How this radar works — and how well</h2>' +
  '<p><b>Value model.</b> ' + esc(R.formula) + '. Coefficients are fitted at runtime by Huber regression ' +
  '(outliers downweighted, never deleted) with ridge shrinkage, on the ' + V.train_n + ' live-token protocols ' +
  'whose market cap is their own — bridge/CEX/liquid-staking/versioned caps belong to a parent or exchange and are set aside.</p>' +
  '<p><b>Held-out validation.</b> Deterministic 5-fold split by slug; each fold refits everything, then predicts ' +
  'protocols it never saw: median ratio error <b>' + V.median_ratio_error + '×</b> vs <b>' +
  V.baseline_median_ratio_error + '×</b> for the old fixed 0.25×TVL rule, ' +
  Math.round(V.within_3x_share * 100) + '% of predictions within 3×, mean |log10 error| ' + V.mae_log10 +
  '. The band on every row is the 10–90% range of those held-out errors — wide, because token values are.</p>' +
  '<p><b>What the fit says.</b> TVL dominates (slope ' + R.beta[1] + ' in log-log); 7-day growth, age and chain ' +
  'count earn only small fitted weights (' + R.beta[3] + ', ' + R.beta[2] + ', ' + R.beta[4] +
  ') — the data, not a prior, set them. No protocol name is special-cased anywhere.</p>' +
  '<p><b>Coverage.</b> All ' + L.total + ' snapshot protocols are accounted: ' + L.ranked + ' ranked (' +
  L.watchlist + ' watchlist + ' + L.early + ' early), ' + L.records_token + ' already record a token (' +
  L.records_token_positive_mcap + ' with positive mcap, ' + L.records_token_no_mcap + ' without), ' +
  L.excluded + ' excluded as products of tokens that already trade, reasons counted in the header.</p>';
$('foot-source').textContent = 'Source: ' + R.source + ' · as of ' + R.as_of + ' · model ' + R.model_version;

/* Screenshot / deep-link presets: #detail, #filtered, #live */
const hash = location.hash.replace('#', '');
if (hash === 'detail') { selected = R.rows[2].slug; }
if (hash === 'filtered') { $('verdict').value = 'farm'; $('q').value = ''; }
render();
if (hash === 'detail') document.body.classList.add('detail-mode');
if (hash === 'live') setView('live');
