// Aurum Radar's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, a filterable table, a per-protocol
// detail drawer with the model's own inputs and the protocol's farm plan, and
// the live-token market for comparison. No network: every byte it shows is
// in data.js. The farm plan is the same derivation main.ts writes to
// board.json: category, chains, TVL and age decide the action, the capital,
// the hold and every cost and time. No name is special-cased.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  // data.js carries rows as compact arrays; expand them once, in the order
  // lib/model.ts documents, so the rest of the page reads named fields.
  DATA.rows = DATA.rows.map(function (a) {
    return { rank: a[0], slug: a[1], name: a[2], category: a[3], chains: a[4], tvl_usd: a[5], change_7d: a[6], age_days: a[7], implied_value_usd: a[8], comp_multiple: a[9], growth_multiplier: a[10], maturity_multiplier: a[11] };
  });
  var app = document.getElementById('app');
  var state = { q: '', category: 'all', chain: 'all', wl: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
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
  /** Chains, shortened: the first three, then how many more. */
  function shortChains(chains, limit) {
    var list = chains || [];
    var n = limit || 3;
    if (list.length <= n) return list.join(' · ');
    return list.slice(0, n).join(' · ') + ' · +' + (list.length - n) + ' more';
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // The model in one function: the page recomputes a row from the snapshot
  // figures and checks the number board.json carries, so the page's code and
  // the board's data are visibly the same arithmetic.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * row.comp_multiple * growthMult * maturity));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('yield') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    if (c.indexOf('indexes') >= 0 || c.indexOf('index') >= 0) return 'Buy $' + capital + ' of the ' + name + ' index token on ' + chain + ' and hold it.';
    if (c.indexOf('privacy') >= 0) return 'Deposit $' + capital + ' through ' + name + "'s shielded pool on " + chain + ' and keep the note.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondActionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    var half = Math.max(20, Math.round(capital / 2));
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Borrow $' + half + ' against your supply on ' + name + ', then redeposit it so the position counts twice.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Swap $' + half + ' through ' + name + "'s router on " + chain + ' so the wallet also records trading volume.';
    if (c.indexOf('yield') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Move $' + half + ' into a second ' + name + ' vault with a different strategy so both vaults see activity.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + half + ' back the other way through ' + name + ' a week later so both directions are on record.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Restake the receipt token once more through ' + name + ' to compound the position.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Close the hedge and open a fresh one on ' + name + ' after a week so the account shows repeat volume.';
    if (c.indexOf('prediction') >= 0) return 'Settle the first position on ' + name + ' and place a second one on a different market.';
    if (c.indexOf('stable') >= 0) return 'Use the minted stable asset in one ' + name + ' pool on ' + chain + ' instead of leaving it idle.';
    if (c.indexOf('rwa') >= 0) return "Check " + name + "'s redemption window on " + chain + ' and confirm the asset is still earning before you add more.';
    if (c.indexOf('insurance') >= 0) return 'File one test claim check on ' + name + ' so the policy is verified active, without filing a real claim.';
    return 'Do one more on-chain action on ' + name + ' each week, such as a swap, a vote or a small top-up of $' + half + '.';
  }
  function weeklyFor(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('dex') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Make one trade a week on ' + p.name + ', alternating buys and sells so the volume looks like a real user.';
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0) return 'Adjust the ' + p.name + ' position once a week, topping up or repaying a little so the account stays active.';
    if (c.indexOf('bridge') >= 0) return 'Bridge a small amount through ' + p.name + ' every two weeks so the route stays warm.';
    if (c.indexOf('prediction') >= 0) return 'Place one new market position a week on ' + p.name + ' and let the old ones settle.';
    return 'Make one qualifying action each week on ' + p.name + ', such as a deposit, a borrow, a swap or a vote.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: secondActionFor(p, capital, chain), cost: 'about $' + (capital >= 150 ? 6 : 3) + ' of gas', time: '10 minutes' },
      { text: weeklyFor(p), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open " + p.name + "'s own points or rewards page and claim only from the link it publishes, then write the wallet, the dates and every transaction in a farm log.", cost: 'no fee to check, and never pay to claim', time: '15 minutes' }
    ].map(stepText);
  }

  var FLOOR = DATA.floor_usd;
  // The mark is exact: every watchlist row sits at or above the floor, and
  // every early row sits below it by construction.
  function onWatchlist(r) { return r.tvl_usd >= FLOOR; }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.wl && !onWatchlist(r)) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var d = 0;
      if (key === 'implied') d = a.implied_value_usd - b.implied_value_usd;
      else if (key === 'tvl') d = a.tvl_usd - b.tvl_usd;
      else if (key === 'change') d = (a.change_7d || 0) - (b.change_7d || 0);
      else if (key === 'age') d = (a.age_days || 0) - (b.age_days || 0);
      else if (key === 'comp') d = a.comp_multiple - b.comp_multiple;
      return d * state.dir;
    });
    return rows;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('wl')) state.wl = params.get('wl') === '1';
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.selected) params.set('p', state.selected);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.wl) params.set('wl', '1');
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    var h = params.toString();
    if (window.location.hash.replace(/^#/, '') !== h) {
      history.replaceState(null, '', h ? '#' + h : '#');
    }
  }

  function render() {
    writeHash();
    app.setAttribute('aria-busy', 'false');
    app.innerHTML = '';
    var model = DATA.model;
    var maxImplied = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;

    var header = el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('h1', {}, 'Aurum ', el('span', {}, 'Radar')),
        el('span', { class: 'tag', text: 'Pre-token protocols, ranked by what their launch would be worth' })),
      el('p', { class: 'meta' },
        'Snapshot ', el('b', {}, DATA.as_of), ' · DefiLlama protocols at or above $5M TVL · ',
        'Model ', el('b', {}, DATA.model_version),
        ' · Comps-calibrated: each category priced off its own tokenized peers'));
    app.appendChild(header);

    var stats = el('section', { class: 'stats' });
    var totalTop10 = DATA.rows.slice(0, 10).reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var cats = {};
    DATA.rows.forEach(function (r) { cats[r.category || 'Uncategorized'] = true; });
    [
      { label: 'Watchlist', value: String(DATA.watchlist_size), sub: 'pre-token, $50M+ TVL', gold: true },
      { label: 'Board rows', value: String(DATA.board_size), sub: DATA.early_size + ' early finds below the floor' },
      { label: 'Total implied value', value: fmtUsd(DATA.total_implied_usd), sub: 'top 10 worth ' + fmtUsd(totalTop10), gold: true },
      { label: 'Top launch', value: DATA.rows.length ? DATA.rows[0].name : 'n/a', sub: DATA.rows.length ? fmtUsd(DATA.rows[0].implied_value_usd) + ' implied' : '' },
      { label: 'Categories', value: String(Object.keys(cats).length), sub: 'median comp ×' + DATA.global_comp.toFixed(2) + ' global' },
    ].forEach(function (s) {
      stats.appendChild(el('div', { class: 'stat' },
        el('div', { class: 'label', text: s.label }),
        el('div', { class: 'value' + (s.gold ? ' gold' : ''), text: s.value }),
        el('div', { class: 'sub', text: s.sub })));
    });
    app.appendChild(stats);

    var tabs = el('div', { class: 'tabs' },
      el('button', { class: 'tab', 'aria-selected': state.tab === 'pre-token' ? 'true' : 'false', onclick: function () { state.tab = 'pre-token'; render(); } }, 'Pre-token board'),
      el('button', { class: 'tab', 'aria-selected': state.tab === 'live' ? 'true' : 'false', onclick: function () { state.tab = 'live'; render(); } }, 'Live tokens · ' + DATA.live_size));
    app.appendChild(tabs);

    if (state.tab === 'pre-token') {
      var categories = ['all'];
      DATA.rows.forEach(function (r) { var c = r.category || 'Uncategorized'; if (categories.indexOf(c) < 0) categories.push(c); });
      categories.sort();
      var chains = ['all'];
      DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); }); });
      chains.sort();

      var toolbar = el('div', { class: 'toolbar' });
      var search = el('input', { type: 'search', placeholder: 'Search protocol or slug…', value: state.q, 'aria-label': 'Search protocols' });
      search.addEventListener('input', function () { state.q = search.value; renderTable(); });
      toolbar.appendChild(search);
      var catSel = el('select', { 'aria-label': 'Category' });
      categories.forEach(function (c) {
        var o = el('option', { value: c, text: c === 'all' ? 'All categories' : c });
        if (c === state.category) o.selected = true;
        catSel.appendChild(o);
      });
      catSel.addEventListener('change', function () { state.category = catSel.value; render(); });
      toolbar.appendChild(catSel);
      var chainSel = el('select', { 'aria-label': 'Chain' });
      chains.forEach(function (c) {
        var o = el('option', { value: c, text: c === 'all' ? 'All chains' : c });
        if (c === state.chain) o.selected = true;
        chainSel.appendChild(o);
      });
      chainSel.addEventListener('change', function () { state.chain = chainSel.value; render(); });
      toolbar.appendChild(chainSel);
      var wlLabel = el('label', {},
        el('input', { type: 'checkbox', checked: state.wl ? true : null, onchange: function (e) { state.wl = e.target.checked; render(); } }),
        'Watchlist only');
      toolbar.appendChild(wlLabel);
      var sortSel = el('select', { 'aria-label': 'Sort by' });
      [['implied', 'Sort: implied value'], ['tvl', 'Sort: TVL'], ['change', 'Sort: 7d change'], ['age', 'Sort: age'], ['comp', 'Sort: comp multiple']].forEach(function (pair) {
        var o = el('option', { value: pair[0], text: pair[1] });
        if (pair[0] === state.sort) o.selected = true;
        sortSel.appendChild(o);
      });
      sortSel.addEventListener('change', function () { state.sort = sortSel.value; render(); });
      toolbar.appendChild(sortSel);
      var count = el('span', { class: 'count', id: 'rowcount' });
      toolbar.appendChild(count);
      app.appendChild(toolbar);

      var wrap = el('div', { class: 'board-wrap', id: 'board' });
      app.appendChild(wrap);
      renderTable();

      var method = el('section', { class: 'method' },
        el('h2', {}, 'How the value is worked out'),
        el('p', {}, 'Implied value = TVL × category comp × growth × maturity. The comp is the median market-cap-to-TVL of the tokenized protocols in the same category, computed from this snapshot — never a name on a list, never a flat multiple. Growth is the 7-day TVL change, clamped to −60%…+120% and weighted 0.5. Maturity rises from 0.6 to 1.0 over three years tracked with no token. A protocol records no token; the snapshot never proves it has none.'),
        el('p', {}, 'The board ranks ', el('b', {}, String(DATA.board_size)), ' pre-token protocols: all ', el('b', {}, String(DATA.watchlist_size)), ' on the $50M watchlist, plus the ', el('b', {}, String(DATA.early_size)), ' highest-TVL pre-token protocols below the floor. Live-token protocols sit apart, priced by the market itself.'),
        el('h2', {}, 'Comps by category'),
        compTable(),
        el('p', {}, 'Source: ', el('code', {}, DATA.source), '. Snapshot ', el('code', {}, DATA.as_of), '. Farm plans are a reader\u2019s starting point, not advice; every step names its cost and its time.'));
      app.appendChild(method);
    } else {
      var liveWrap = el('div', { class: 'board-wrap' });
      liveWrap.appendChild(el('p', { class: 'live-note', text: 'Already trading — priced by the market, not by this model. They set the comps the pre-token board is priced off: a category\u2019s median market-cap-to-TVL across these names and their peers.' }));
      var lt = el('table', { class: 'board' });
      var lh = el('tr', {},
        el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'TVL' }),
        el('th', { text: 'Market cap' }), el('th', { text: 'MCap / TVL' }), el('th', { text: '7d' }));
      lt.appendChild(el('thead', {}, lh));
      var lb = el('tbody', {});
      DATA.live.forEach(function (r) {
        var ratio = r.tvl_usd > 0 && r.mcap_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : 'n/a';
        lb.appendChild(el('tr', {},
          el('td', { class: 'name', text: r.name }),
          el('td', { text: r.category || '—' }),
          el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
          el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
          el('td', { class: 'num', text: ratio }),
          el('td', { class: 'num ' + (r.change_7d > 0 ? 'up' : r.change_7d < 0 ? 'down' : 'flat'), text: fmtPct(r.change_7d) })));
      });
      lt.appendChild(lb);
      liveWrap.appendChild(lt);
      app.appendChild(liveWrap);
    }

    app.appendChild(el('footer', {},
      el('b', {}, 'Aurum Radar · model ' + DATA.model_version + ' · '),
      'Implied values are this entry\u2019s own claim from the sealed snapshot, never make.fun\u2019s. ',
      'A protocol that records no token may still have one its DefiLlama record does not carry. ',
      'Farm at your own risk; verify every step on the protocol\u2019s own page.'));

    if (state.selected) showDetail(state.selected);
    window.__shotReady = true;
  }

  function compTable() {
    var entries = Object.keys(DATA.comps).map(function (k) { return [k, DATA.comps[k]]; });
    entries.sort(function (a, b) { return b[1].multiple - a[1].multiple; });
    var t = el('table', {});
    t.appendChild(el('tr', {}, el('th', { text: 'Category' }), el('th', { text: 'Comp ×' }), el('th', { text: 'Peers' })));
    entries.slice(0, 12).forEach(function (e) {
      t.appendChild(el('tr', {},
        el('td', { text: e[0] }),
        el('td', { text: e[1].multiple.toFixed(2) + '×' }),
        el('td', { text: String(e[1].peers) })));
    });
    return t;
  }

  function renderTable() {
    var wrap = document.getElementById('board');
    if (!wrap) return;
    var rows = filteredRows();
    var count = document.getElementById('rowcount');
    if (count) count.textContent = rows.length + ' of ' + DATA.rows.length + ' protocols';
    wrap.innerHTML = '';
    var maxImplied = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;
    var table = el('table', { class: 'board' });
    var head = el('tr', {},
      el('th', { text: '#' }),
      el('th', { text: 'Protocol' }),
      el('th', { text: 'Category' }),
      el('th', { text: 'TVL' }),
      el('th', { text: '7d' }),
      el('th', { text: 'Comp' }),
      el('th', { text: 'Implied value' }),
      el('th', { text: '' }));
    table.appendChild(el('thead', {}, head));
    var body = el('tbody', {});
    rows.forEach(function (r) {
      var chg = r.change_7d === null || r.change_7d === undefined ? 'n/a' : fmtPct(r.change_7d);
      var chgClass = r.change_7d > 0 ? 'up' : r.change_7d < 0 ? 'down' : 'flat';
      var tr = el('tr', { 'data-slug': r.slug, onclick: function () { state.selected = r.slug; writeHash(); showDetail(r.slug); } });
      if (state.selected === r.slug) tr.className = 'selected';
      tr.appendChild(el('td', { class: 'rank num', text: String(r.rank) }));
      var nameCell = el('td', { class: 'name' });
      nameCell.appendChild(document.createTextNode(r.name));
      if (onWatchlist(r)) nameCell.appendChild(el('span', { class: 'watch', text: 'WATCHLIST' }));
      nameCell.appendChild(el('small', {}, shortChains(r.chains) + ' · ' + fmtAge(r.age_days) + ' tracked'));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { text: r.category || '—' }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
      tr.appendChild(el('td', { class: 'num ' + chgClass, text: chg }));
      tr.appendChild(el('td', { class: 'num', text: r.comp_multiple.toFixed(2) + '×' }));
      tr.appendChild(el('td', { class: 'num', html: '<b>' + fmtUsd(r.implied_value_usd) + '</b>' }));
      var barCell = el('td', {});
      var bar = el('div', { class: 'bar' });
      bar.appendChild(el('i', { style: 'width:' + Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100)) + '%' }));
      barCell.appendChild(bar);
      tr.appendChild(barCell);
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    wrap.appendChild(el('p', { class: 'note', text: 'Click any row for the detail view: the model\u2019s inputs, the implied-value maths and the six-step farm plan. Implied values are this entry\u2019s claim from the sealed snapshot.' }));
    window.__shotReady = true;
  }

  function showDetail(slug) {
    var old = document.querySelector('.drawer');
    if (old) old.remove();
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) { state.selected = null; return; }
    var model = DATA.model;
    var recomputed = impliedOf(row, model);
    var steps = farmSteps(row);
    var drawer = el('aside', { class: 'drawer', 'aria-label': 'Protocol detail' });
    drawer.appendChild(el('button', { class: 'close', onclick: function () { state.selected = null; writeHash(); drawer.remove(); var sel = document.querySelector('tr.selected'); if (sel) sel.classList.remove('selected'); } }, 'Close ×'));
    drawer.appendChild(el('h2', {}, '#' + row.rank + ' ' + row.name));
    drawer.appendChild(el('p', { class: 'sub', text: (row.category || 'Uncategorized') + ' · ' + shortChains(row.chains, 4) + (onWatchlist(row) ? ' · on the $50M watchlist' : ' · early find below the floor') }));
    var kv = el('div', { class: 'kv' });
    [
      ['Implied value', fmtUsd(row.implied_value_usd), true],
      ['TVL', fmtUsd(row.tvl_usd), false],
      ['7d change', fmtPct(row.change_7d), false],
      ['Comp multiple', row.comp_multiple.toFixed(2) + '×', true],
      ['Tracked', fmtAge(row.age_days), false],
      ['Growth ×', row.growth_multiplier.toFixed(2), false],
      ['Maturity ×', row.maturity_multiplier.toFixed(2), false],
      ['Recomputed', fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ' ✓' : ' ✗'), false],
    ].forEach(function (pair) {
      kv.appendChild(el('div', {},
        el('div', { class: 'label', text: pair[0] }),
        el('div', { class: 'value' + (pair[2] ? ' gold' : ''), text: pair[1] })));
    });
    drawer.appendChild(kv);
    drawer.appendChild(el('h3', {}, 'The maths'));
    var compEntry = DATA.comps[row.category || 'Uncategorized'];
    var compNote = compEntry && compEntry.peers >= model.comp_min_peers
      ? '(median mcap/TVL of ' + compEntry.peers + ' tokenized ' + esc(row.category || 'Uncategorized') + ' peers)'
      : '(global median: fewer than ' + model.comp_min_peers + ' tokenized ' + esc(row.category || 'Uncategorized') + ' peers in the snapshot)';
    drawer.appendChild(el('p', { class: 'math', html:
      'TVL <b>' + fmtUsd(row.tvl_usd) + '</b> × comp <code>' + row.comp_multiple.toFixed(2) + '×</code> ' + compNote +
      ' × growth <code>' + row.growth_multiplier.toFixed(2) + '</code>' +
      ' × maturity <code>' + row.maturity_multiplier.toFixed(2) + '</code>' +
      ' = <b>' + fmtUsd(row.implied_value_usd) + '</b>. ' +
      'The page recomputes this from the snapshot figures and checks the board\u2019s number.' }));
    drawer.appendChild(el('h3', {}, 'Farm plan · 6 steps'));
    var ol = el('ol', { class: 'farm' });
    steps.forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    drawer.appendChild(ol);
    drawer.appendChild(el('h3', {}, 'Watch out'));
    drawer.appendChild(el('p', { class: 'risk', text: 'This protocol records no token in the snapshot, which is not proof it has none. Verify on its own page before you farm, never pay to claim an airdrop, and never farm with funds you cannot afford to lose.' }));
    document.body.appendChild(drawer);
    window.__shotReady = true;
  }

  readHash();
  render();
})();
