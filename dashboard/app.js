// Token Launch Radar — dashboard logic.
// Reads window.RADAR (written by data.js, loaded before this file) and renders
// the ranked board, the live-token table, filters, sorting and the per-protocol
// detail view. No network: every value on screen comes from window.RADAR.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var body = document.body;

  function fail(msg) {
    var p = document.getElementById('snapshot-line');
    if (p) p.textContent = msg;
  }
  if (!DATA || !Array.isArray(DATA.rows)) { fail('No radar data found. data.js must load before app.js.'); return; }

  var state = { q: '', category: 'all', chain: 'all', tab: 'pre', sort: 'implied', dir: -1, selected: null };
  var model = DATA.model || {};
  var rows = DATA.rows;
  var live = Array.isArray(DATA.live) ? DATA.live : [];

  /* ---------- formatting ---------- */
  var usdFull = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFull.format(n);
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
  function catOf(r) { return r.category || 'Other'; }
  function chainsOf(r) { return (r.chains && r.chains.length) ? r.chains : ['—']; }
  function esc(s) { return String(s); }

  /* ---------- the model, recomputed in-page ---------- */
  // Same arithmetic the board was built with, so the page can check each row
  // against the number board.json carries instead of trusting it blindly.
  function diversityMultOf(row) {
    var min = (model.diversity_min_chains === undefined ? 3 : model.diversity_min_chains);
    var bonus = (model.diversity_bonus === undefined ? 0.05 : model.diversity_bonus);
    return (row.chains && row.chains.length >= min) ? 1 + bonus : 1;
  }
  function impliedOf(row) {
    var m = model;
    var raw = (row.change_7d === null || row.change_7d === undefined) ? 0 : row.change_7d;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, raw));
    var growthMult = 1 + (growth / 100) * m.growth_weight;
    var age = (row.age_days === null || row.age_days === undefined) ? m.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * m.base_multiple * growthMult * maturity * diversityMultOf(row)));
  }
  function growthMultOf(row) {
    var raw = (row.change_7d === null || row.change_7d === undefined) ? 0 : row.change_7d;
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, raw));
    return 1 + (growth / 100) * model.growth_weight;
  }
  function maturityMultOf(row) {
    var age = (row.age_days === null || row.age_days === undefined) ? model.unknown_age_days : row.age_days;
    return model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  }

  /* ---------- farm plan, generated in-page from the row ---------- */
  // The plan is derived from this row's own category, chains, TVL and age —
  // no protocol name is special-cased. It is a generic plan for this row;
  // the full per-protocol plan lives in board.json.
  function capitalFor(row) {
    if (row.tvl_usd >= 5e9) return 250;
    if (row.tvl_usd >= 1e9) return 150;
    if (row.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdFor(row) {
    var age = row.age_days;
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function mainChain(row) { return (row.chains && row.chains.length) ? row.chains[0] : 'its main chain'; }
  function actionFor(row, capital, chain) {
    var c = (row.category || '').toLowerCase();
    var name = row.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
      return 'Lend $' + capital + ' of USDC on ' + name + ' (' + chain + ') and leave the supply position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0)
      return 'Add $' + capital + ' of liquidity to the main pool of ' + name + ' on ' + chain + ' and keep the LP position.';
    if (c.indexOf('bridge') >= 0)
      return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ', then use the bridged funds inside its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0)
      return 'Stake $' + capital + ' of the chain staking asset through ' + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0)
      return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
    if (c.indexOf('prediction') >= 0)
      return 'Fund $' + capital + ' on ' + name + ' and place one position in an active market.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0)
      return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares.';
    if (c.indexOf('stable') >= 0)
      return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0)
      return 'Mint $' + capital + ' of the yield-bearing asset from ' + name + ' on ' + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0)
      return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function farmPlan(row) {
    var chain = mainChain(row);
    var capital = capitalFor(row);
    var hold = holdFor(row);
    var gas = capital >= 150 ? 8 : 4;
    return [
      { action: 'Set up a fresh wallet that holds only the funds you plan to farm, and store its seed phrase offline.', cost: 'under $3 of gas', time: '5 minutes' },
      { action: actionFor(row, capital, chain), cost: '$' + capital + ' of capital + about $' + gas + ' of gas', time: '15 minutes to set up' },
      { action: 'Do one qualifying action each week — a deposit, a borrow, a swap or a vote — so the wallet stays active.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { action: 'Hold the position for at least ' + hold + ' days, so the activity spans more than one snapshot.', cost: '$' + capital + ' stays locked in the position', time: hold + ' days' },
      { action: 'Before withdrawing, open the protocol\u2019s own points or rewards page and claim only from a link it publishes.', cost: 'free to check; never pay to claim', time: '10 minutes' },
      { action: 'Log the wallet, the dates and every transaction, so the position can be repeated or unwound cleanly.', cost: 'nothing but the log', time: '5 minutes' }
    ];
  }

  /* ---------- DOM helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function tdNum(v, extraCls) { var t = el('td', 'num' + (extraCls ? ' ' + extraCls : ''), v); return t; }

  /* ---------- header, stats, model ---------- */
  document.getElementById('snapshot-line').textContent =
    'Snapshot ' + DATA.as_of + '  ·  ' + DATA.board_size + ' protocols ranked  ·  floor $' + Math.round(DATA.floor_usd / 1e6) + 'M TVL';
  document.getElementById('stat-watchlist').textContent = String(DATA.watchlist_size);
  document.getElementById('stat-board').textContent = String(DATA.board_size);
  document.getElementById('stat-early').textContent = String(DATA.early_size);
  document.getElementById('stat-live').textContent = String(DATA.live_size);
  document.getElementById('stat-floor').textContent = fmtUsd(DATA.floor_usd);
  document.getElementById('foot-source').textContent =
    'Snapshot ' + DATA.as_of + ' · DefiLlama protocol index · model ' + (DATA.model_version || '—') + ' · board of ' + DATA.board_size + ' rows.';

  var formulaEl = document.getElementById('formula');
  if (typeof DATA.formula === 'string' && DATA.formula) {
    formulaEl.textContent = DATA.formula;
  } else {
    formulaEl.textContent =
      'implied = round( tvl_usd × ' + model.base_multiple +
      ' × (1 + clamp(change_7d, ' + model.growth_floor + ', ' + model.growth_cap + ') / 100 × ' + model.growth_weight + ')' +
      ' × (' + model.maturity_floor + ' + min(age_days, ' + model.maturity_days + ') / ' + model.maturity_days + ' × ' + model.maturity_range + ')' +
      ' × ' + (1 + model.diversity_bonus) + ' when on ' + model.diversity_min_chains + ' or more chains, else 1 )';
  }
  document.getElementById('model-note').textContent =
    'Unlisted age counts as ' + model.unknown_age_days + ' days. Growth is clamped to ' + model.growth_floor +
    '% … ' + model.growth_cap + '%, so one wild week cannot dominate the board.';

  /* ---------- filter dropdowns ---------- */
  function fillSelect(id, values) {
    var sel = document.getElementById(id);
    values.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v; o.textContent = v;
      sel.appendChild(o);
    });
  }
  var categories = Array.from(new Set(rows.map(catOf))).sort();
  var chains = Array.from(new Set(rows.concat(live).reduce(function (acc, r) {
    return acc.concat(r.chains || []);
  }, []))).sort();
  fillSelect('category', categories);
  fillSelect('chain', chains);

  /* ---------- filtering + sorting ---------- */
  function matches(row, q) {
    if (state.category !== 'all' && catOf(row) !== state.category) return false;
    if (state.chain !== 'all' && !(row.chains || []).includes(state.chain)) return false;
    if (!q) return true;
    var hay = [row.name, row.slug, row.category, (row.chains || []).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (r) { return matches(r, q); });
  }
  function filteredLive() {
    var q = state.q.trim().toLowerCase();
    return live.filter(function (r) { return matches(r, q); });
  }
  function sortVal(row, key) {
    if (key === 'name') return row.name.toLowerCase();
    if (key === 'category') return catOf(row).toLowerCase();
    if (key === 'tvl') return row.tvl_usd;
    if (key === 'growth') return (row.change_7d === null || row.change_7d === undefined) ? -Infinity : row.change_7d;
    if (key === 'age') return (row.age_days === null || row.age_days === undefined) ? Infinity : row.age_days;
    if (key === 'implied') return row.implied_value_usd;
    return row.rank;
  }
  function sorted(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av = sortVal(a, key), bv = sortVal(b, key);
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  /* ---------- board table ---------- */
  var boardBody = document.getElementById('board-body');
  var boardEmpty = document.getElementById('board-empty');
  function renderBoard() {
    var list = sorted(filteredRows());
    boardBody.textContent = '';
    boardEmpty.hidden = list.length > 0;
    var max = rows.length ? rows[0].implied_value_usd : 1;
    list.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.tabIndex = 0;
      if (state.selected === r.slug) tr.setAttribute('data-selected', 'true');
      var growthCls = (r.change_7d === null || r.change_7d === undefined) ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');

      tr.appendChild(tdNum(String(r.rank)));
      var nameTd = el('td');
      var nameDiv = el('div', 'name');
      nameDiv.appendChild(el('b', null, r.name));
      nameDiv.appendChild(el('span', 'sub', r.slug));
      nameTd.appendChild(nameDiv);
      tr.appendChild(nameTd);
      tr.appendChild(el('td', null, catOf(r)));
      tr.appendChild(el('td', 'num', chainsOf(r).slice(0, 2).join(', ')));
      tr.appendChild(tdNum(fmtUsd(r.tvl_usd)));
      tr.appendChild(tdNum(fmtPct(r.change_7d), growthCls));
      tr.appendChild(tdNum(fmtAge(r.age_days)));
      var impTd = el('td');
      var impDiv = el('div', 'implied');
      var bar = el('div', 'bar'); bar.setAttribute('aria-hidden', 'true');
      var fill = el('i'); fill.style.width = Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%';
      bar.appendChild(fill);
      impDiv.appendChild(bar);
      impDiv.appendChild(el('span', 'num', fmtUsd(r.implied_value_usd)));
      impTd.appendChild(impDiv);
      tr.appendChild(impTd);

      tr.addEventListener('click', function () { openDetail(r.slug); });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); }
      });
      boardBody.appendChild(tr);
    });
    return list.length;
  }

  /* ---------- live table ---------- */
  var liveBody = document.getElementById('live-body');
  var liveEmpty = document.getElementById('live-empty');
  function renderLive() {
    var list = filteredLive().slice().sort(function (a, b) {
      return (b.mcap_usd || 0) - (a.mcap_usd || 0) || b.tvl_usd - a.tvl_usd;
    });
    liveBody.textContent = '';
    liveEmpty.hidden = list.length > 0;
    list.forEach(function (r) {
      var tr = document.createElement('tr');
      var nameTd = el('td');
      var nameDiv = el('div', 'name');
      nameDiv.appendChild(el('b', null, r.name));
      nameDiv.appendChild(el('span', 'sub', r.slug));
      nameTd.appendChild(nameDiv);
      tr.appendChild(nameTd);
      tr.appendChild(el('td', null, catOf(r)));
      tr.appendChild(el('td', 'num', chainsOf(r).slice(0, 2).join(', ')));
      tr.appendChild(tdNum(fmtUsd(r.tvl_usd)));
      var gCls = (r.change_7d === null || r.change_7d === undefined) ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      tr.appendChild(tdNum(fmtPct(r.change_7d), gCls));
      tr.appendChild(tdNum(fmtUsd(r.mcap_usd)));
      var stTd = el('td');
      stTd.appendChild(el('span', 'badge live', 'already trades'));
      tr.appendChild(stTd);
      liveBody.appendChild(tr);
    });
    return list.length;
  }

  /* ---------- detail panel ---------- */
  var detailEmpty = document.getElementById('detail-empty');
  var detailBody = document.getElementById('detail-body');
  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) { row = rows[i]; break; }
    if (!row) return;
    state.selected = slug;
    detailEmpty.hidden = true;
    detailBody.hidden = false;
    detailBody.textContent = '';

    var head = el('div');
    head.appendChild(el('span', 'badge pre', 'PRE-TOKEN · RANK ' + row.rank + ' OF ' + DATA.board_size));
    head.appendChild(el('h2', null, row.name));
    head.appendChild(el('p', 'sub', catOf(row) + ' on ' + chainsOf(row).join(', ') + ' · listed ' + (row.listed_at || 'unknown')));
    detailBody.appendChild(head);

    var sec1 = el('section', 'detail-section');
    sec1.appendChild(el('h3', null, 'Implied value'));
    var kv = el('div', 'kv');
    var pairs = [
      ['TVL', fmtUsd(row.tvl_usd)],
      ['Seven-day growth', fmtPct(row.change_7d)],
      ['Age with no token', fmtAge(row.age_days)],
      ['Growth multiplier', (row.growth_multiplier !== undefined ? row.growth_multiplier : growthMultOf(row)).toFixed(4)],
      ['Maturity multiplier', (row.maturity_multiplier !== undefined ? row.maturity_multiplier : maturityMultOf(row)).toFixed(4)],
      ['Diversity multiplier', (row.diversity_multiplier !== undefined ? row.diversity_multiplier : diversityMultOf(row)).toFixed(4)],
      ['Implied value', fmtUsd(row.implied_value_usd)]
    ];
    pairs.forEach(function (p) {
      var d = el('div');
      d.appendChild(el('span', null, p[0]));
      d.appendChild(el('b', null, p[1]));
      kv.appendChild(d);
    });
    sec1.appendChild(kv);
    var recomputed = impliedOf(row);
    var check = el('p', 'check ' + (recomputed === row.implied_value_usd ? 'ok' : 'warn'),
      recomputed === row.implied_value_usd
        ? 'Recomputed in this page from the same formula: ' + fmtUsd(recomputed) + ' — matches the board.'
        : 'Recomputed in this page: ' + fmtUsd(recomputed) + ' — differs from the board value ' + fmtUsd(row.implied_value_usd) + '.');
    sec1.appendChild(check);
    sec1.appendChild(el('p', 'sub', 'Implied value is a model claim, not a prediction and not a price.'));
    detailBody.appendChild(sec1);

    var sec2 = el('section', 'detail-section');
    sec2.appendChild(el('h3', null, 'Farm plan — ' + row.name));
    var ol = el('ol', 'steps');
    farmPlan(row).forEach(function (s) {
      var li = document.createElement('li');
      li.appendChild(el('b', null, s.action));
      li.appendChild(el('span', 'cost', 'Cost: ' + s.cost + ' · Time: ' + s.time));
      ol.appendChild(li);
    });
    sec2.appendChild(ol);
    sec2.appendChild(el('p', 'footnote',
      'Generated in-page from this row\u2019s data (category, chains, TVL, age). The full per-protocol plan is in board.json.'));
    detailBody.appendChild(sec2);

    // Re-highlight the selected row without rebuilding the whole table.
    var trs = boardBody.querySelectorAll('tr');
    for (var j = 0; j < trs.length; j++) trs[j].removeAttribute('data-selected');
    renderBoard();
    detailBody.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- counts, tabs, sort arrows ---------- */
  var countEl = document.getElementById('count');
  var boardSection = document.getElementById('board-section');
  var liveSection = document.getElementById('live-section');
  function renderAll() {
    var nBoard = 0, nLive = 0;
    if (state.tab !== 'live') nBoard = renderBoard();
    if (state.tab !== 'pre') nLive = renderLive();
    boardSection.hidden = state.tab === 'live';
    liveSection.hidden = state.tab === 'pre';
    if (state.tab === 'pre') countEl.textContent = 'Menampilkan ' + nBoard + ' dari ' + DATA.board_size + ' baris board';
    else if (state.tab === 'live') countEl.textContent = 'Menampilkan ' + nLive + ' dari ' + DATA.live_size + ' token live';
    else countEl.textContent = 'Menampilkan ' + nBoard + ' dari ' + DATA.board_size + ' baris board · ' + nLive + ' token live';
    document.querySelectorAll('[data-arrow]').forEach(function (a) {
      a.textContent = a.getAttribute('data-arrow') === state.sort ? (state.dir < 0 ? ' ↓' : ' ↑') : '';
    });
    document.getElementById('tab-pre').setAttribute('aria-pressed', state.tab === 'pre' ? 'true' : 'false');
    document.getElementById('tab-all').setAttribute('aria-pressed', state.tab === 'all' ? 'true' : 'false');
    document.getElementById('tab-live').setAttribute('aria-pressed', state.tab === 'live' ? 'true' : 'false');
  }

  /* ---------- events ---------- */
  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; renderAll(); });
  document.getElementById('category').addEventListener('change', function (e) { state.category = e.target.value; renderAll(); });
  document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; renderAll(); });
  document.getElementById('tab-pre').addEventListener('click', function () { state.tab = 'pre'; renderAll(); });
  document.getElementById('tab-all').addEventListener('click', function () { state.tab = 'all'; renderAll(); });
  document.getElementById('tab-live').addEventListener('click', function () { state.tab = 'live'; renderAll(); });
  document.querySelectorAll('#board-table th button[data-sort]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = (key === 'name' || key === 'category') ? 1 : -1; }
      renderAll();
    });
  });

  renderAll();
})();
