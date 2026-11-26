/* Token Launch Radar — board rendering, filters, sorting and detail view.
   Reads window.RADAR from ../data.js (written by main.ts from the same board).
   No network: every row, filter option and farm step comes from that one object. */
(function () {
  'use strict';
  var D = window.RADAR || { rows: [], live: [] };
  var rows = D.rows || [];
  var live = D.live || [];
  var state = { q: '', category: '', chain: '', status: 'all', sort: 'value', dir: -1, tab: 'board', detail: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function pct(v) {
    if (v == null) return '—';
    var s = (v > 0 ? '+' : '') + v.toFixed(2) + '%';
    return '<span class="' + (v > 0 ? 'pos' : v < 0 ? 'neg' : '') + '">' + s + '</span>';
  }
  function age(v) {
    if (v == null) return '—';
    if (v >= 365) return (v / 365).toFixed(1) + 'y';
    return v + 'd';
  }

  /* Fill the filter dropdowns from the data itself. */
  function fillSelect(el, values) {
    var keep = el.value;
    el.innerHTML = '<option value="">' + (el.id === 'fCategory' ? 'All categories' : 'All chains') + '</option>' +
      values.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; }).join('');
    el.value = keep;
  }
  fillSelect($('fCategory'), Array.from(new Set(rows.map(function (r) { return r.category || 'Uncategorised'; }))).sort());
  fillSelect($('fChain'), Array.from(new Set(rows.flatMap(function (r) { return r.chains; })) ).sort());

  $('asOf').textContent = D.as_of || '';
  $('chips').innerHTML =
    '<span class="chip"><b>' + rows.length + '</b> ranked pre-token</span>' +
    '<span class="chip"><b>' + (D.watchlist_size || 0) + '</b> watchlist</span>' +
    '<span class="chip"><b>' + (D.early_size || 0) + '</b> early finds</span>' +
    '<span class="chip"><b>' + (D.live_size || 0) + '</b> live tokens set aside</span>' +
    '<span class="chip">model <b>' + esc(D.model_version || '') + '</b></span>';

  var SORTS = {
    rank: function (a, b) { return a.rank - b.rank; },
    name: function (a, b) { return a.name.localeCompare(b.name); },
    category: function (a, b) { return String(a.category || '').localeCompare(String(b.category || '')); },
    tvl: function (a, b) { return a.tvl_usd - b.tvl_usd; },
    growth: function (a, b) { return (a.change_7d || 0) - (b.change_7d || 0); },
    age: function (a, b) { return (a.age_days || 0) - (b.age_days || 0); },
    value: function (a, b) { return a.implied_value_usd - b.implied_value_usd; }
  };

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.status === 'watchlist' && !r.watchlist) return false;
      if (state.status === 'early' && r.watchlist) return false;
      if (state.category && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var fn = SORTS[state.sort] || SORTS.value;
    out.sort(function (a, b) { return fn(a, b) * state.dir; });
    return out;
  }

  function renderBoard() {
    var list = filtered();
    $('countLine').textContent = list.length + ' of ' + rows.length + ' ranked protocols shown' +
      (state.status === 'watchlist' ? ' · watchlist only' : state.status === 'early' ? ' · early finds below the floor' : '');
    $('rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '" class="' + (r.watchlist ? 'watch' : '') + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' +
        (r.watchlist ? '<span class="badge">Watchlist</span>' : '') +
        '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + age(r.age_days) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td></tr>';
    }).join('') || '<tr><td colspan="8">No protocols match these filters.</td></tr>';
  }

  function renderLive() {
    $('liveRows').innerHTML = live.map(function (r, i) {
      var ratio = r.tvl_usd > 0 && r.mcap_usd ? (r.mcap_usd / r.tvl_usd) : null;
      return '<tr><td class="num">' + (i + 1) + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.symbol ? ' <span class="slug">' + esc(r.symbol) + '</span>' : '') + '</td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 3).join(', ')) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num"><b>' + money(r.mcap_usd || 0) + '</b></td>' +
        '<td class="num">' + (ratio == null ? '—' : ratio.toFixed(2) + '×') + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td></tr>';
    }).join('');
  }

  /* Detail view: stats, the model's own breakdown, and the farm plan. */
  function showDetail(slug) {
    var r = rows.find(function (x) { return x.slug === slug; });
    var box = $('detail');
    if (!r) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    var m = r.model || {};
    var base = r.tvl_usd * (m.category_multiple || 0);
    box.innerHTML =
      '<h2>' + esc(r.name) + (r.watchlist ? ' <span class="badge">Watchlist</span>' : '') + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) +
      ' · records no token — not proof it has none.</p>' +
      '<div class="stats">' +
      '<div class="stat"><div class="k">Implied value</div><div class="v">' + money(r.implied_value_usd) + '</div></div>' +
      '<div class="stat"><div class="k">TVL</div><div class="v">' + money(r.tvl_usd) + '</div></div>' +
      '<div class="stat"><div class="k">7-day change</div><div class="v">' + (r.change_7d == null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') + '</div></div>' +
      '<div class="stat"><div class="k">Age with no token</div><div class="v">' + age(r.age_days) + '</div></div></div>' +
      '<h3>Why this value — model ' + esc(D.model_version || '') + '</h3>' +
      '<table class="breakdown"><tbody>' +
      '<tr><td>Base — TVL &times; category multiple (' + (m.category_multiple || 0).toFixed(3) + '×)</td><td>' + money(base) + '</td></tr>' +
      '<tr><td>Growth — 7-day change ' + (r.change_7d == null ? 'unreported (0%)' : r.change_7d.toFixed(2) + '%') + ' &times; ' + (m.growth_multiplier || 0).toFixed(3) + '</td><td>' + (m.growth_multiplier || 0).toFixed(3) + '×</td></tr>' +
      '<tr><td>No-token time — ' + (r.age_days == null ? 'listing date unknown' : r.age_days + ' days') + ' &times; ' + (m.no_token_multiplier || 0).toFixed(3) + '</td><td>' + (m.no_token_multiplier || 0).toFixed(3) + '×</td></tr>' +
      '<tr><td>Chains — ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ' &times; ' + (m.chain_multiplier || 0).toFixed(3) + '</td><td>' + (m.chain_multiplier || 0).toFixed(3) + '×</td></tr>' +
      '<tr><td><b>Implied value</b></td><td><b>' + money(r.implied_value_usd) + '</b></td></tr>' +
      '</tbody></table>' +
      '<h3>How to farm it — 6 steps</h3>' +
      '<ol class="steps">' + (r.farm_steps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Costs and times are estimates for ' + esc(r.chains[0] || 'its main chain') + '. ' +
      'Farming carries smart-contract risk; a protocol may never issue a token, and past activity is no promise of any reward.</p>';
    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function setTab(tab) {
    state.tab = tab;
    $('tabBoard').classList.toggle('active', tab === 'board');
    $('tabLive').classList.toggle('active', tab === 'live');
    $('tabBoard').setAttribute('aria-selected', tab === 'board' ? 'true' : 'false');
    $('tabLive').setAttribute('aria-selected', tab === 'live' ? 'true' : 'false');
    $('board').classList.toggle('hidden', tab !== 'board');
    $('liveTable').classList.toggle('hidden', tab !== 'live');
    $('boardControls').classList.toggle('hidden', tab !== 'board');
    $('countLine').classList.toggle('hidden', tab !== 'board');
    if (tab === 'live') renderLive();
  }

  /* Events: search, filters, sort select, header sorting, row clicks, tabs. */
  $('q').addEventListener('input', function () { state.q = this.value; renderBoard(); });
  $('fCategory').addEventListener('change', function () { state.category = this.value; renderBoard(); });
  $('fChain').addEventListener('change', function () { state.chain = this.value; renderBoard(); });
  $('fStatus').addEventListener('change', function () { state.status = this.value; renderBoard(); });
  $('fSort').addEventListener('change', function () {
    var map = { value: 'value', tvl: 'tvl', growth: 'growth', age: 'age', name: 'name' };
    state.sort = map[this.value] || 'value';
    state.dir = state.sort === 'name' ? 1 : -1;
    renderBoard();
  });
  document.querySelectorAll('#board thead th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
      renderBoard();
    });
  });
  $('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) showDetail(tr.getAttribute('data-slug'));
  });
  $('tabBoard').addEventListener('click', function () { setTab('board'); });
  $('tabLive').addEventListener('click', function () { setTab('live'); });

  renderBoard();
})();
