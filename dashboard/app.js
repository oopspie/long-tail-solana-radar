/* Long Tail Solana Radar — dashboard logic.
 *
 * The data comes from data.js (window.LONGTAIL), written by scripts/fetch.mjs
 * from real CoinGecko API data. This file only presents it: the board renders
 * with no network. The "Refresh live" button is the one exception — it pulls
 * two fresh GeckoTerminal lists straight from the browser, with a 60s
 * cooldown, and marks the board LIVE.
 *
 * Deep links, used by the screenshots:
 *   #/token=<address>  open one token's detail view on load
 *   #/rotation          narrative rotation view
 *   #/watchlist         starred tokens only
 *   #/method            data & method
 */
(function () {
  'use strict';
  var S = window.LONGTAIL || {};
  var radar = S.radar || [];
  var meta = S.meta || {};
  var liveMode = null; // { at: string } once a live refresh has replaced the board

  /* ---------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function money(v) {
    if (v == null || !isFinite(v)) return '—';
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + Math.round(v / 1e3) + 'K';
    return '$' + (v >= 100 ? Math.round(v) : v.toFixed(2));
  }
  function priceFmt(v) {
    if (v == null || !isFinite(v)) return '—';
    if (v >= 1000) return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (v >= 1) return '$' + v.toFixed(2);
    if (v >= 0.01) return '$' + v.toFixed(4);
    return '$' + v.toPrecision(3);
  }
  function pct(v) {
    if (v == null || !isFinite(v)) return '—';
    var s = (v > 0 ? '+' : '') + v.toFixed(1) + '%';
    return '<span class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + s + '</span>';
  }
  function ageFmt(h) {
    if (h == null) return '—';
    if (h < 1) return Math.max(1, Math.round(h * 60)) + 'm';
    if (h < 24) return h.toFixed(0) + 'h';
    if (h < 168) return (h / 24).toFixed(1) + 'd';
    return (h / 168).toFixed(1) + 'w';
  }
  function bandBadge(band) {
    var cls = (band || '').toLowerCase();
    return '<span class="badge ' + cls + '">' + esc(band || '—') + '</span>';
  }
  function num(v, d) { return v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d == null ? 0 : d }); }

  /* ------------------------------------------- dashboard visuals (SVG) */

  function bandColor(band) {
    return { Steady: '#34d399', Watch: '#fbbf24', Risky: '#fb923c', Extreme: '#f87171' }[band] || '#8fa0b3';
  }
  function scoreChip(t) {
    var c = bandColor(t.risk.band);
    return '<span class="score-chip"><span class="score-bar"><span class="score-fill" style="width:' + t.risk.score + '%;background:' + c + '"></span></span><b>' + t.risk.score + '</b></span>';
  }
  function sparkline(t) {
    var ch = (S.charts || {})[t.address];
    if (!ch || !ch.points || ch.points.length < 2) return '<span class="muted">—</span>';
    var closes = ch.points.map(function (p) { return p[4]; }).reverse(); // oldest -> newest
    var min = Math.min.apply(null, closes), max = Math.max.apply(null, closes);
    if (max === min) max = min + 1e-9;
    var W = 76, H = 30, P = 3;
    var pts = closes.map(function (v, i) {
      var x = P + (i / (closes.length - 1)) * (W - P * 2);
      var y = H - P - ((v - min) / (max - min)) * (H - P * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var up = closes[closes.length - 1] >= closes[0];
    var col = up ? '#38bdf8' : '#f97316';
    return '<svg class="spark" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="' + col + '" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }
  function marketMovers() {
    var rows = (S.market || []).filter(function (c) {
      return c.market_cap_usd != null && c.market_cap_usd >= 100000 && c.market_cap_usd <= 100000000 && c.change_24h_pct != null
        && c.id !== 'solana' && c.id !== 'wrapped-solana' && !STABLES.has((c.symbol || '').toUpperCase());
    });
    var g = rows.slice().sort(function (a, b) { return b.change_24h_pct - a.change_24h_pct; })[0];
    var l = rows.slice().sort(function (a, b) { return a.change_24h_pct - b.change_24h_pct; })[0];
    return { gain: g, loss: l };
  }
  function kpiHtml() {
    var scores = radar.map(function (t) { return t.risk.score; }).sort(function (a, b) { return a - b; });
    var med = scores.length ? scores[Math.floor(scores.length / 2)] : null;
    var bands = { Steady: 0, Watch: 0, Risky: 0, Extreme: 0 };
    radar.forEach(function (t) { bands[t.risk.band] = (bands[t.risk.band] || 0) + 1; });
    var solEco = (S.categories || []).find(function (c) { return c.id === 'solana-ecosystem'; });
    var ecoMcap = (S.eco && S.eco.market_cap_usd) || (solEco && solEco.market_cap_usd);
    var ecoChg = S.eco && S.eco.change_24h_pct;
    var mv = marketMovers();
    var cards = '';
    cards += '<div class="kpi-card"><div class="k">Tokens scored</div><div class="v">' + radar.length + '</div><div class="s">from <b>' + (S.newPools || []).length + '</b> new pools, <b>' + (S.trendingPools || []).length + '</b> trending</div></div>';
    cards += '<div class="kpi-card"><div class="k">Median radar score</div><div class="v">' + (med == null ? '—' : med + '<small>/100</small>') + '</div><div class="s">Steady <b>' + bands.Steady + '</b>, Watch <b>' + bands.Watch + '</b>, Risky <b>' + bands.Risky + '</b>, Extreme <b>' + bands.Extreme + '</b></div></div>';
    cards += '<div class="kpi-card"><div class="k">Solana ecosystem</div><div class="v">' + (ecoMcap ? '$' + (ecoMcap / 1e9).toFixed(1) + 'B' : '—') + '</div><div class="s">' + (ecoChg != null ? '<span class="' + (ecoChg > 0 ? 'up' : ecoChg < 0 ? 'down' : '') + '">' + (ecoChg > 0 ? '+' : '') + ecoChg.toFixed(2) + '%</span> in 24h' : 'market cap, top 100 coins') + '</div></div>';
    cards += '<div class="kpi-card"><div class="k">New pools</div><div class="v">' + (S.newPools || []).length + '</div><div class="s">pools created recently, in this snapshot</div></div>';
    var moverLine = mv.gain
      ? '<span class="up">▲ ' + esc(mv.gain.name) + ' +' + mv.gain.change_24h_pct.toFixed(1) + '%</span>'
      : '—';
    var loserLine = mv.loss
      ? '<span class="down">▼ ' + esc(mv.loss.name) + ' ' + mv.loss.change_24h_pct.toFixed(1) + '%</span>'
      : '—';
    cards += '<div class="kpi-card"><div class="k">Biggest move, 24h</div><div class="v" style="font-size:21px">' + moverLine + '</div><div class="s">worst: ' + loserLine + '</div></div>';
    return '<div class="kpi-grid">' + cards + '</div>';
  }
  function histogramHtml() {
    var buckets = [[20, 29], [30, 39], [40, 49], [50, 59], [60, 69], [70, 79], [80, 89], [90, 100]];
    var counts = buckets.map(function (b) {
      return radar.filter(function (t) { return t.risk.score >= b[0] && t.risk.score <= b[1]; }).length;
    });
    var max = Math.max.apply(null, counts.concat([1]));
    var topN = radar.filter(function (t) { return t.risk.score >= 90; }).length;
    var lowN = radar.filter(function (t) { return t.risk.score < 40; }).length;
    var bars = buckets.map(function (b, i) {
      var mid = (b[0] + b[1]) / 2;
      var band = mid >= 85 ? 'Steady' : mid >= 65 ? 'Watch' : mid >= 40 ? 'Risky' : 'Extreme';
      var h = Math.round((counts[i] / max) * 100);
      return '<div class="hist-bar"><span class="hist-count">' + (counts[i] || '') + '</span><div class="hist-track"><div class="hist-fill" style="height:' + h + '%;background:' + bandColor(band) + '"></div></div><span class="hist-label">' + b[0] + '–' + b[1] + '</span></div>';
    }).join('');
    return '<section class="panel"><h2>Score distribution</h2><p class="small muted">Most tokens cluster at the top: ' + topN + ' of ' + radar.length + ' score 90 or above, and only ' + lowN + ' fall below 40. Bars are tinted by risk band.</p><div class="hist">' + bars + '</div></section>';
  }
  function bandStripHtml() {
    var bands = ['Steady', 'Watch', 'Risky', 'Extreme'];
    var counts = bands.map(function (b) { return radar.filter(function (t) { return t.risk.band === b; }).length; });
    var total = radar.length || 1;
    var segs = counts.map(function (n, i) {
      var pc = (n / total * 100);
      return '<div class="band-seg" style="width:' + pc.toFixed(1) + '%;background:' + bandColor(bands[i]) + '" title="' + bands[i] + ': ' + n + ' tokens (' + Math.round(pc) + '%)"></div>';
    }).join('');
    var legend = bands.map(function (b, i) {
      var pc = Math.round(counts[i] / total * 100);
      return '<span><span class="dot" style="background:' + bandColor(b) + '"></span>' + b + ' <b>' + counts[i] + '</b> (' + pc + '%)</span>';
    }).join('');
    return '<section class="panel"><h2>Risk bands</h2><p class="small muted">How the ' + radar.length + ' tokens split across bands. Steady means a score of 85 or higher.</p><div class="bandbar">' + segs + '</div><div class="band-legend">' + legend + '</div></section>';
  }
  function gaugeHtml(score, band) {
    var R = 62, C = 2 * Math.PI * R;
    var frac = Math.max(0, Math.min(100, score)) / 100;
    var col = bandColor(band);
    return '<svg class="gauge" width="150" height="150" viewBox="0 0 150 150" role="img" aria-label="Radar score ' + score + ' out of 100, ' + band + '">' +
      '<circle cx="75" cy="75" r="' + R + '" fill="none" stroke="#1e2a3a" stroke-width="12"/>' +
      '<circle cx="75" cy="75" r="' + R + '" fill="none" stroke="' + col + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + (frac * C).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 75 75)"/>' +
      '</svg><div class="gauge-num"><b>' + score + '</b><span>/100</span></div><div class="gauge-band">' + bandBadge(band) + '</div>';
  }
  function holderStackHtml(h) {
    if (!h || h.top_10_pct == null || h.dist_11_20_pct == null || h.dist_21_40_pct == null || h.rest_pct == null) return '';
    var segs = [
      ['Top 10', h.top_10_pct, '#f87171'],
      ['Holders 11–20', h.dist_11_20_pct, '#fb923c'],
      ['Holders 21–40', h.dist_21_40_pct, '#fbbf24'],
      ['Rest', h.rest_pct, '#34d399'],
    ];
    return '<div class="hdist"><div class="hdist-bar">' + segs.map(function (s) {
      return '<div class="hdist-seg" style="width:' + s[1].toFixed(1) + '%;background:' + s[2] + '" title="' + s[0] + ': ' + s[1].toFixed(1) + '%"></div>';
    }).join('') + '</div><div class="hdist-legend">' + segs.map(function (s) {
      return '<span><span class="dot" style="background:' + s[2] + '"></span>' + s[0] + ' <b>' + s[1].toFixed(1) + '%</b></span>';
    }).join('') + '</div></div>';
  }
  function sectorBarsHtml(shown, ecoMcap) {
    if (!shown.length) return '';
    var logs = shown.map(function (c) { return Math.log10(c.market_cap_usd); });
    var lo = Math.min.apply(null, logs), hi = Math.max.apply(null, logs);
    var rows = shown.map(function (c) {
      var w = hi === lo ? 100 : 8 + 92 * ((Math.log10(c.market_cap_usd) - lo) / (hi - lo));
      var share = ecoMcap && c.market_cap_usd ? (c.market_cap_usd / ecoMcap * 100) : null;
      return '<div class="sector-bar sector-row"><span class="sector-name">' + esc(c.name) + '</span><div class="sector-track"><div class="sector-fill" style="width:' + w.toFixed(1) + '%"></div></div><span class="sector-val num">' + money(c.market_cap_usd) + '</span><span class="sector-chg">' + pct(c.market_cap_change_24h_pct) + '</span><span class="sector-share num">' + (share == null ? '—' : share.toFixed(1) + '%') + '</span></div>';
    }).join('');
    return '<div class="sector-bars"><div class="sector-bar sector-head"><span class="sector-name">Sector</span><span class="sector-track"></span><span class="sector-val">Market cap</span><span class="sector-chg">24h</span><span class="sector-share">Share</span></div>' + rows + '</div><p class="small muted">Bar length is log-scaled — DeFi is far larger than the rest, so a linear scale would hide everything else.</p>';
  }
  function moverBarsHtml(list, dir) {
    var max = Math.max.apply(null, list.map(function (c) { return Math.abs(c.change_24h_pct); }).concat([1]));
    return list.map(function (c, i) {
      var w = Math.max(4, Math.abs(c.change_24h_pct) / max * 100);
      var arrow = dir === 'up' ? '▲' : '▼';
      var col = dir === 'up' ? '#38bdf8' : '#f97316';
      return '<div class="mover-bar"><span class="mover-rank">' + arrow + ' ' + (i + 1) + '</span><span class="mover-name">' + esc(c.name) + ' <span class="sy">(' + esc(c.symbol.toUpperCase()) + ')</span> <span class="mc">' + money(c.market_cap_usd) + '</span></span><span class="mover-val num">' + priceFmt(c.price_usd) + '</span><span class="mover-chg num">' + pct(c.change_24h_pct) + '</span><div class="mover-track"><div class="mover-fill" style="width:' + w.toFixed(1) + '%;background:' + col + '"></div></div></div>';
    }).join('');
  }

  /* ------------------------------------------------- watchlist (local) */

  var watch = {};
  try { watch = JSON.parse(localStorage.getItem('lt-watchlist') || '{}'); } catch (e) { watch = {}; }
  function saveWatch() {
    try { localStorage.setItem('lt-watchlist', JSON.stringify(watch)); } catch (e) { /* private mode */ }
    var c = $('watch-count');
    if (c) c.textContent = Object.keys(watch).length ? '(' + Object.keys(watch).length + ')' : '';
  }
  function toggleWatch(addr, btn) {
    if (watch[addr]) delete watch[addr]; else watch[addr] = 1;
    saveWatch();
    if (btn) { btn.classList.toggle('on', !!watch[addr]); btn.textContent = watch[addr] ? '★' : '☆'; }
  }

  /* ------------------------------------------- risk model (same as lib) */

  function riskScore(t) {
    var parts = { liquidity: 0, volume: 0, activity: 0, age: 0, sanity: 0 };
    var flags = [];
    var liq = t.liquidity_usd;
    if (liq != null && liq > 0) parts.liquidity = Math.round(Math.max(0, Math.min(30, 30 * ((Math.log10(liq) - 3) / 3))));
    if (liq != null && liq < 10000) flags.push('Liquidity under $10k — thin market, big slippage');
    var vol = t.volume_24h_usd;
    if (vol != null && vol > 0) {
      parts.volume = Math.round(Math.max(0, Math.min(25, 25 * ((Math.log10(vol) - 2) / 4))));
      if (liq != null && liq > 0) {
        var turnover = vol / liq;
        if (turnover < 0.02 || turnover > 5) parts.volume = Math.round(parts.volume * 0.5);
        if (turnover > 5) flags.push('24h volume is more than 5x liquidity — possible wash trading');
      }
    }
    if (vol != null && vol < 1000) flags.push('24h volume under $1k — almost no trading');
    var tx = t.txns_24h;
    if (tx != null && tx > 0) parts.activity = Math.round(Math.max(0, Math.min(15, 15 * ((Math.log10(tx) - 1) / 2))));
    if (tx != null && tx < 10) flags.push('Fewer than 10 trades in 24h');
    var ageH = t.pool_age_hours;
    if (ageH != null) {
      parts.age = ageH < 1 ? 0 : ageH < 6 ? 5 : ageH < 24 ? 8 : ageH < 168 ? 12 : 15;
      if (ageH < 1) flags.push('Pool created less than 1 hour ago');
      else if (ageH < 24) flags.push('Pool is less than a day old');
    }
    var chg = t.change_24h_pct;
    if (chg != null) {
      var a = Math.abs(chg);
      parts.sanity = a <= 50 ? 15 : a <= 200 ? 10 : a <= 500 ? 5 : 0;
      if (a > 200) flags.push('Price moved ' + (chg > 0 ? '+' : '') + Math.round(chg) + '% in 24h — extreme move');
    } else parts.sanity = 7;
    if (t.fdv_usd != null && t.market_cap_usd != null && t.market_cap_usd > 0 && t.fdv_usd / t.market_cap_usd > 10) {
      parts.sanity = Math.max(0, parts.sanity - 5);
      flags.push('FDV is more than 10x market cap — heavy future dilution');
    }
    var total = parts.liquidity + parts.volume + parts.activity + parts.age + parts.sanity;
    var band = total >= 85 ? 'Steady' : total >= 65 ? 'Watch' : total >= 40 ? 'Risky' : 'Extreme';
    return { score: total, band: band, parts: parts, flags: flags };
  }

  /* ------------------------------------------------- live refresh (GT) */

  var GT = 'https://api.geckoterminal.com/api/v2';
  var STABLES = new Set(['USDT', 'USDC', 'DAI', 'USDE', 'PYUSD', 'USDS', 'FDUSD', 'TUSD', 'USDD', 'FRAX', 'LUSD', 'GUSD', 'BUSD', 'USD1']);
  function normPool(p, included) {
    var a = p.attributes || {};
    var byId = {};
    (included || []).forEach(function (x) { byId[x.id] = x; });
    var base = byId[(p.relationships && p.relationships.base_token && p.relationships.base_token.data || {}).id || ''] || {};
    var ba = base.attributes || {};
    var n = function (v) { var x = typeof v === 'string' ? parseFloat(v) : v; return isFinite(x) ? x : null; };
    var tx = (a.transactions || {}).h24 || {};
    return {
      pool_address: a.address || p.id.replace(/^solana_/, ''),
      base_address: ba.address || '',
      base_symbol: ba.symbol || '',
      base_name: ba.name || '',
      base_image: ba.image_url || '',
      price_usd: n(a.base_token_price_usd),
      fdv_usd: n(a.fdv_usd),
      market_cap_usd: n(a.market_cap_usd),
      liquidity_usd: n(a.reserve_in_usd),
      volume_24h_usd: n((a.volume_usd || {}).h24),
      txns_24h: (tx.buys || 0) + (tx.sells || 0),
      change_24h_pct: n((a.price_change_percentage || {}).h24),
      pool_created_at: a.pool_created_at || null,
      top_pool: { address: a.address || '', dex: '', name: a.name || '' },
    };
  }
  var liveBusyUntil = 0;
  function liveRefresh(btn) {
    var now = Date.now();
    if (now < liveBusyUntil) return;
    btn.disabled = true;
    btn.textContent = 'Refreshing…';
    Promise.all([
      fetch(GT + '/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1').then(function (r) { return r.json(); }),
      fetch(GT + '/networks/solana/new_pools?include=base_token,quote_token,dex&page=1').then(function (r) { return r.json(); }),
    ]).then(function (pages) {
      var byTok = {};
      pages.forEach(function (pg) {
        (pg.data || []).forEach(function (p) {
          var t = normPool(p, pg.included || []);
          if (!t.base_address || STABLES.has((t.base_symbol || '').toUpperCase())) return;
          var prev = byTok[t.base_address];
          if (!prev || (t.liquidity_usd || 0) > (prev.liquidity_usd || 0)) byTok[t.base_address] = t;
        });
      });
      var rows = Object.keys(byTok).map(function (k) { return byTok[k]; }).filter(function (t) {
        var size = t.fdv_usd != null ? t.fdv_usd : t.market_cap_usd;
        return size != null && size >= 10000 && size <= 100000000 && t.liquidity_usd > 0;
      }).map(function (t) {
        t.pool_age_hours = t.pool_created_at ? Math.round(((Date.now() - Date.parse(t.pool_created_at)) / 3600000) * 10) / 10 : null;
        t.risk = riskScore(t);
        t.name = t.base_name || t.top_pool.name.split(' / ')[0];
        t.symbol = t.base_symbol;
        t.image = t.base_image || '';
        return t;
      });
      rows.sort(function (a, b) { return (b.volume_24h_usd || 0) - (a.volume_24h_usd || 0); });
      radar = rows;
      liveMode = { at: new Date().toISOString() };
      render();
    }).catch(function () {
      var n = $('live-note');
      if (n) n.textContent = 'Live refresh failed (rate limit or network). The snapshot below is still the sealed one.';
    }).finally(function () {
      liveBusyUntil = Date.now() + 60000;
      setTimeout(function () { if (btn) { btn.disabled = false; btn.textContent = 'Refresh live data'; } }, 60000);
    });
  }

  /* ------------------------------------------------------------ header */

  function renderHeader() {
    $('asof').innerHTML = 'Snapshot ' + esc(meta.generated_at_cst || meta.generated_at || 'unknown') +
      ' &middot; source: ' + esc(meta.provider || 'CoinGecko API') +
      (liveMode ? '<span class="live-badge">LIVE — refreshed ' + new Date(liveMode.at).toLocaleTimeString() + '</span>' : '');
    $('foot-meta').textContent = 'Snapshot generated ' + (meta.generated_at || '') +
      ' from ' + (meta.provider || '') + '. ' +
      ((meta.notes || []).length ? 'Notes: ' + meta.notes.join(' ') : '');
    saveWatch();
  }

  /* -------------------------------------------------------------- board */

  var F = { q: '', src: 'all', minLiq: 0, band: 'all', sort: 'vol' };
  function tokenCell(t) {
    var letter = esc((t.symbol || t.name || '?').charAt(0).toUpperCase());
    var ic = '<span class="tok-ic">' + letter +
      (t.image ? '<img src="' + esc(t.image) + '" alt="" loading="lazy" onerror="this.remove()">' : '') + '</span>';
    return '<div class="tok">' + ic + '<span><span class="nm" title="' + esc(t.name) + '">' + esc(t.name) + '</span> <span class="sy">' +
      esc(t.symbol) + '</span>' + (t.sources && t.sources.length > 1 ? '<span class="src-tag">trending+new</span>' :
      t.sources && t.sources[0] === 'new' ? '<span class="src-tag">new</span>' : '') + '</span></div>';
  }
  function filteredRows() {
    var rows = radar.filter(function (t) {
      if (F.q) {
        var q = F.q.toLowerCase();
        if ((t.name + ' ' + t.symbol + ' ' + t.address).toLowerCase().indexOf(q) < 0) return false;
      }
      if (F.src !== 'all' && !(t.sources || []).includes(F.src)) return false;
      if (F.minLiq && (t.liquidity_usd || 0) < F.minLiq) return false;
      if (F.band !== 'all' && t.risk.band !== F.band) return false;
      return true;
    });
    var key = { vol: 'volume_24h_usd', liq: 'liquidity_usd', mcap: 'market_cap_usd', chg: 'change_24h_pct', risk: null, age: 'pool_age_hours', holders: 'holder_count' }[F.sort];
    rows.sort(function (a, b) {
      if (F.sort === 'risk') return b.risk.score - a.risk.score;
      if (F.sort === 'age') return (a.pool_age_hours == null ? 1e9 : a.pool_age_hours) - (b.pool_age_hours == null ? 1e9 : b.pool_age_hours);
      if (F.sort === 'holders') return (b.holder_count == null ? -1 : b.holder_count) - (a.holder_count == null ? -1 : a.holder_count);
      return (b[key] == null ? -1 : b[key]) - (a[key] == null ? -1 : a[key]);
    });
    return rows;
  }
  function renderBoard() {
    var rows = filteredRows();
    var brief = S.brief || { items: [] };
    var html = '';
    html += kpiHtml();
    html += histogramHtml() + bandStripHtml();
    html += '<section class="panel"><h2>Daily brief</h2><p class="small muted">What moved, in plain words, from this snapshot.</p>' +
      '<ul class="brief-list">' + brief.items.map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') + '</ul>' +
      '<p class="small muted">Brief generated from the snapshot data at build time — no hand-written claims.</p></section>';
    html += '<section class="panel"><h2>Radar board</h2><p class="small muted">' + rows.length + ' of ' + radar.length +
      ' tokens, sorted by ' + ({ vol: '24h volume', liq: 'liquidity', mcap: 'market cap', chg: '24h change', risk: 'radar score', age: 'newest pool', holders: 'holders' }[F.sort]) + '.</p>' +
      '<div class="filters">' +
      '<input type="search" id="f-q" placeholder="Search name, symbol or mint…" value="' + esc(F.q) + '">' +
      '<label>Source <select id="f-src"><option value="all">All</option><option value="trending">Trending</option><option value="new">New pools</option></select></label>' +
      '<label>Min liquidity <select id="f-liq"><option value="0">Any</option><option value="10000">$10k</option><option value="50000">$50k</option><option value="100000">$100k</option></select></label>' +
      '<label>Risk band <select id="f-band"><option value="all">All</option><option>Steady</option><option>Watch</option><option>Risky</option><option>Extreme</option></select></label>' +
      '<label>Sort <select id="f-sort"><option value="vol">24h volume</option><option value="liq">Liquidity</option><option value="mcap">Market cap</option><option value="chg">24h change</option><option value="risk">Radar score</option><option value="age">Newest pool</option><option value="holders">Holders</option></select></label>' +
      '<button id="live-btn">Refresh live data</button>' +
      '</div><p class="small muted" id="live-note">Snapshot data. “Refresh live” pulls the two current GeckoTerminal lists and re-scores them in your browser (60s cooldown).</p>' +
      '<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Token</th><th>Price</th><th>24h</th><th>Liquidity</th><th>Vol 24h</th><th>Txns</th><th>Holders</th><th>FDV / Mkt cap</th><th>Pool age</th><th>14d</th><th>Score</th><th></th></tr></thead><tbody>';
    if (!rows.length) {
      html += '<tr><td colspan="13"><div class="empty">No tokens match these filters.</div></td></tr>';
    } else {
      rows.forEach(function (t, i) {
        var fmc = money(t.fdv_usd), mmc = money(t.market_cap_usd);
        var fmcCell = (fmc === mmc) ? fmc : fmc + ' / ' + mmc;
        html += '<tr class="rowlink" data-addr="' + esc(t.address) + '">' +
          '<td>' + (i + 1) + '</td><td>' + tokenCell(t) + '</td>' +
          '<td class="num">' + priceFmt(t.price_usd) + '</td><td class="num">' + pct(t.change_24h_pct) + '</td>' +
          '<td class="num">' + money(t.liquidity_usd) + '</td><td class="num">' + money(t.volume_24h_usd) + '</td>' +
          '<td class="num">' + num(t.txns_24h) + '</td><td class="num">' + num(t.holder_count) + '</td><td class="num">' + fmcCell + '</td>' +
          '<td class="num">' + ageFmt(t.pool_age_hours) + '</td>' +
          '<td class="num">' + sparkline(t) + '</td>' +
          '<td class="num scorecell">' + scoreChip(t) + ' ' + bandBadge(t.risk.band) + '</td>' +
          '<td><button class="star' + (watch[t.address] ? ' on' : '') + '" data-star="' + esc(t.address) + '">' + (watch[t.address] ? '★' : '☆') + '</button></td></tr>';
      });
    }
    html += '</tbody></table></div>' +
      '<p class="small muted">Scores are computed from the columns you see — liquidity, volume, activity, pool age and price sanity. Holder counts come from CoinGecko Token Info; open a token for its holder distribution and security flags. “New” means its top pool was created recently; “trending” means it is on CoinGecko’s trending-pools list right now.</p></section>';
    $('view').innerHTML = html;
    $('f-q').addEventListener('input', function (e) { F.q = e.target.value; renderBoard(); var q = $('f-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); });
    $('f-src').value = F.src;
    $('f-liq').value = String(F.minLiq);
    $('f-band').value = F.band;
    $('f-sort').value = F.sort;
    $('f-src').addEventListener('change', function (e) { F.src = e.target.value; renderBoard(); });
    $('f-liq').addEventListener('change', function (e) { F.minLiq = +e.target.value; renderBoard(); });
    $('f-band').addEventListener('change', function (e) { F.band = e.target.value; renderBoard(); });
    $('f-sort').addEventListener('change', function (e) { F.sort = e.target.value; renderBoard(); });
    $('live-btn').addEventListener('click', function (e) { liveRefresh(e.target); });
    document.querySelectorAll('tr.rowlink').forEach(function (tr) {
      tr.addEventListener('click', function (e) {
        if (e.target.closest('button')) return;
        location.hash = '#/token=' + tr.getAttribute('data-addr');
      });
    });
    document.querySelectorAll('[data-star]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); toggleWatch(b.getAttribute('data-star'), b); });
    });
  }

  /* ------------------------------------------------------------- detail */

  function drawChart(canvas, points) {
    if (!points || points.length < 2) return false;
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    var closes = points.map(function (p) { return p[4]; });
    var min = Math.min.apply(null, closes), max = Math.max.apply(null, closes);
    if (max === min) { max = min * 1.01 + 1e-12; min = min * 0.99; }
    var pad = 14;
    function X(i) { return pad + (i / (points.length - 1)) * (w - pad * 2); }
    function Y(v) { return h - pad - ((v - min) / (max - min)) * (h - pad * 2); }
    ctx.strokeStyle = '#1e2a3a'; ctx.lineWidth = 1;
    for (var g = 0; g < 4; g++) {
      var gy = pad + (g / 3) * (h - pad * 2);
      ctx.beginPath(); ctx.moveTo(pad, gy); ctx.lineTo(w - pad, gy); ctx.stroke();
    }
    var up = closes[closes.length - 1] >= closes[0];
    ctx.strokeStyle = up ? '#38bdf8' : '#f97316'; ctx.lineWidth = 2; ctx.beginPath();
    points.forEach(function (p, i) { if (i === 0) ctx.moveTo(X(i), Y(p[4])); else ctx.lineTo(X(i), Y(p[4])); });
    ctx.stroke();
    ctx.fillStyle = '#8fa0b3'; ctx.font = '12px sans-serif';
    ctx.fillText(priceFmt(max), pad + 2, pad + 2);
    ctx.fillText(priceFmt(min), pad + 2, h - 4);
    return true;
  }
  function shortAddr(a) {
    return a && a.length > 12 ? a.slice(0, 4) + '…' + a.slice(-4) : (a || '—');
  }
  function secStatus(v, yesLabel, noLabel) {
    if (v == null || v === 'unknown') return 'unknown — not determined';
    if (v === 'yes') return yesLabel;
    return noLabel;
  }
  function holdersSecurityHtml(t) {
    var h = t.holders, s = t.security;
    if (!h && !s) {
      return '<h2 style="margin-top:18px">Holders &amp; security</h2>' +
        '<p class="notice">Holder and security data is not in this snapshot — the Token Info call failed for this token during the build.</p>';
    }
    var html = '<h2 style="margin-top:18px">Holders &amp; security</h2><div class="stat-grid">';
    html += '<div class="stat"><div class="k">Holders</div><div class="v">' + num(h ? h.count : null) + '</div></div>';
    html += '<div class="stat"><div class="k">Top 10 share</div><div class="v">' + (h && h.top_10_pct != null ? h.top_10_pct.toFixed(1) + '%' : '—') + '</div></div>';
    html += '<div class="stat"><div class="k">GT score</div><div class="v">' + (s && s.gt_score != null ? s.gt_score.toFixed(1) + ' / 100' : '—') + '</div></div>';
    html += '<div class="stat"><div class="k">GT verified</div><div class="v">' + (s && s.gt_verified === true ? 'Yes' : s && s.gt_verified === false ? 'No' : '—') + '</div></div>';
    html += '</div>' + holderStackHtml(h) + '<ul class="method-list">';
    html += '<li><b>Honeypot:</b> ' + esc(s ? secStatus(s.honeypot, 'YES — detected', 'No') : '—') + '</li>';
    html += '<li><b>Mint authority:</b> ' + esc(s ? secStatus(s.mint_authority, 'Live — supply can be increased', 'Renounced') : '—') + '</li>';
    html += '<li><b>Freeze authority:</b> ' + esc(s ? secStatus(s.freeze_authority, 'Live — transfers can be frozen', 'Renounced') : '—') + '</li>';
    html += '<li><b>Developer holding:</b> ' + (s && s.dev_holding_pct != null ? s.dev_holding_pct.toFixed(1) + '%' : '—') + '</li>';
    if (s && s.is_nsfw === true) html += '<li><b>NSFW flag:</b> yes — CoinGecko marks this token not safe for work.</li>';
    if (h && h.top_10_pct != null) {
      html += '<li><b>Holder distribution:</b> top 10 own ' + h.top_10_pct.toFixed(1) + '%, holders 11–20 own ' +
        (h.dist_11_20_pct != null ? h.dist_11_20_pct.toFixed(1) : '—') + '%, the rest own ' +
        (h.rest_pct != null ? h.rest_pct.toFixed(1) : '—') + '%.</li>';
    }
    html += '</ul>';
    if (t.top_holders && t.top_holders.length) {
      html += '<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Wallet</th><th>Label</th><th>Share</th><th>Value</th></tr></thead><tbody>' +
        t.top_holders.map(function (w) {
          return '<tr><td>' + (w.rank == null ? '—' : w.rank) + '</td><td>' + esc(shortAddr(w.address)) + '</td><td>' + esc(w.label || '—') + '</td><td class="num">' + (w.percentage != null ? w.percentage.toFixed(2) + '%' : '—') + '</td><td class="num">' + money(w.value_usd) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<p class="small muted">Top 5 holders, from CoinGecko Top Holders (Analyst plan). A “LP” label means a liquidity-pool vault, not a person.</p>';
    } else if (t.top_holders && !t.top_holders.length) {
      html += '<p class="small muted">CoinGecko returned no top holders for this token — it is too new or too thinly held for holder data yet.</p>';
    } else {
      html += '<p class="small muted">Top-holder wallet list is not in this snapshot for this token — it needs an Analyst-plan key, or the Top Holders call failed during the build.</p>';
    }
    return html;
  }
  function renderDetail(addr) {
    var t = radar.find(function (x) { return x.address === addr; });
    if (!t) { $('view').innerHTML = '<section class="panel"><h2>Token not found</h2><p>This mint is not in the current snapshot. <a href="#/">Back to the radar</a>.</p></section>'; return; }
    var ch = (S.charts || {})[addr];
    var r = t.risk;
    var html = '<section class="panel"><p><a href="#/">&larr; Back to the radar</a></p>' +
      '<div class="detail-head">' +
      '<span class="tok-ic tok-ic-lg">' + esc((t.symbol || t.name || '?').charAt(0).toUpperCase()) +
      (t.image ? '<img src="' + esc(t.image) + '" alt="" onerror="this.remove()">' : '') + '</span>' +
      '<div><h2>' + esc(t.name) + ' <span class="muted">(' + esc(t.symbol) + ')</span></h2>' +
      '<p class="addr">' + esc(t.address) + '</p>' +
      '<p class="small"><a href="https://www.geckoterminal.com/solana/pools/' + esc(t.top_pool.address) + '" target="_blank" rel="noopener">GeckoTerminal pool</a> &middot; ' +
      '<a href="https://solscan.io/token/' + esc(t.address) + '" target="_blank" rel="noopener">Solscan</a> &middot; ' +
      '<a href="https://www.coingecko.com/en/coins/' + esc(t.coingecko_coin_id || '') + '" target="_blank" rel="noopener">CoinGecko</a></p></div>' +
      '</div>' +
      '<div class="stat-grid">' +
      '<div class="stat"><div class="k">Price</div><div class="v">' + priceFmt(t.price_usd) + '</div></div>' +
      '<div class="stat"><div class="k">24h change</div><div class="v">' + pct(t.change_24h_pct) + '</div></div>' +
      '<div class="stat"><div class="k">Liquidity</div><div class="v">' + money(t.liquidity_usd) + '</div></div>' +
      '<div class="stat"><div class="k">Vol 24h</div><div class="v">' + money(t.volume_24h_usd) + '</div></div>' +
      '<div class="stat"><div class="k">Txns 24h</div><div class="v">' + num(t.txns_24h) + '</div></div>' +
      '<div class="stat"><div class="k">Holders</div><div class="v">' + num(t.holder_count) + '</div></div>' +
      '<div class="stat"><div class="k">FDV / Mkt cap</div><div class="v">' + money(t.fdv_usd) + ' / ' + money(t.market_cap_usd) + '</div></div>' +
      '<div class="stat"><div class="k">Pool age</div><div class="v">' + ageFmt(t.pool_age_hours) + '</div></div>' +
      '<div class="stat"><div class="k">Top pool</div><div class="v" style="font-size:15px">' + esc(t.top_pool.dex || '—') + '</div></div>' +
      '</div>' +
      '<h2 style="margin-top:18px">Why this score</h2>' +
      '<div class="detail-score-grid"><div class="gauge-wrap">' + gaugeHtml(r.score, r.band) + '</div><div>' +
      Object.keys(r.parts).map(function (k) {
        var max = { liquidity: 30, volume: 25, activity: 15, age: 15, sanity: 15 }[k];
        var label = { liquidity: 'Liquidity', volume: 'Volume', activity: 'Activity', age: 'Pool age', sanity: 'Price sanity' }[k];
        var w = Math.round((r.parts[k] / max) * 100);
        return '<div class="riskbar"><span>' + label + '</span><div class="track"><div class="fill" style="width:' + w + '%"></div></div><span>' + r.parts[k] + '/' + max + '</span></div>';
      }).join('') +
      (r.flags.length
        ? '<ul class="flags">' + r.flags.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>'
        : '<ul class="flags"><li class="ok">No risk flags on the fields we can see.</li></ul>') +
      '</div></div>' +
      holdersSecurityHtml(t) +
      '<h2 style="margin-top:18px">Price — last 14 days</h2>' +
      (ch && ch.points && ch.points.length > 1
        ? '<canvas class="chart" id="chart"></canvas><p class="small muted">Daily OHLCV for the top pool (' + esc(ch.pool.slice(0, 8)) + '…), from CoinGecko onchain data.</p>'
        : '<p class="notice">No 14-day chart in this snapshot for this token — OHLCV was not fetched for it (only the top 8 tokens by volume carry charts).</p>') +
      '<h2 style="margin-top:18px">Pools</h2><p>Top pool: <b>' + esc(t.top_pool.name || '') + '</b> on ' + esc(t.top_pool.dex || 'unknown DEX') +
      ' — created ' + esc(t.pool_created_at || 'unknown') + '.' +
      (t.pools_count != null ? ' This token also trades in ' + t.pools_count + ' pool(s) on the first page of results.' : '') + '</p>' +
      ((t.other_pools || []).length ? '<p class="small muted">Other pools: ' + t.other_pools.map(function (p) { return esc(p.dex || '?') + ' ' + money(p.liquidity_usd); }).join(' &middot; ') + '</p>' : '') +
      '<p><button class="star' + (watch[t.address] ? ' on' : '') + '" id="detail-star">' + (watch[t.address] ? '★ Watching' : '☆ Watch this token') + '</button></p>' +
      '</section>';
    $('view').innerHTML = html;
    if (ch && ch.points && ch.points.length > 1) drawChart($('chart'), ch.points);
    $('detail-star').addEventListener('click', function (e) {
      toggleWatch(t.address, e.target);
      e.target.textContent = watch[t.address] ? '★ Watching' : '☆ Watch this token';
    });
  }

  /* ----------------------------------------------------------- rotation */

  function renderRotation() {
    var cats = S.categories || [];
    var solEco = cats.find(function (c) { return c.id === 'solana-ecosystem'; });
    var ecoMcap = (S.eco && S.eco.market_cap_usd) || (solEco && solEco.market_cap_usd);
    var rows = (S.market || []).filter(function (c) {
      return c.market_cap_usd != null && c.market_cap_usd >= 100000 && c.market_cap_usd <= 100000000 && c.change_24h_pct != null;
    });
    var gainers = rows.slice().sort(function (a, b) { return b.change_24h_pct - a.change_24h_pct; }).slice(0, 5);
    var losers = rows.slice().sort(function (a, b) { return a.change_24h_pct - b.change_24h_pct; }).slice(0, 5);
    var html = '<section class="panel"><h2>Narrative rotation</h2><p class="small muted">Which Solana sectors are gaining share, from CoinGecko category data.</p>';
    if (!cats.length) {
      html += '<p class="notice">Category data is missing from this snapshot (the /coins/categories call failed during the build). The radar board above still works.</p>';
    } else {
      // Skip categories whose market cap is null (solana-ecosystem itself:
      // CoinGecko returns no market cap for it; it is the denominator).
      var shown = cats.filter(function (c) { return c.market_cap_usd != null; });
      html += sectorBarsHtml(shown, ecoMcap);
      html += '<div class="tbl-wrap"><table><thead><tr><th>Sector</th><th>Market cap</th><th>24h</th><th>Vol 24h</th><th>Share of Solana eco</th><th>Top coins</th></tr></thead><tbody>' +
        shown.map(function (c) {
          var share = ecoMcap && c.market_cap_usd ? (c.market_cap_usd / ecoMcap * 100) : null;
          return '<tr><td>' + esc(c.name) + '</td><td class="num">' + money(c.market_cap_usd) + '</td><td class="num">' + pct(c.market_cap_change_24h_pct) + '</td><td class="num">' + money(c.volume_24h_usd) + '</td><td class="num">' + (share == null ? '—' : share.toFixed(1) + '%') + '</td><td>' + (c.top_3_coins_id || []).map(esc).join(', ') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<p class="small muted">Share is measured against the top-100 Solana ecosystem coins in the same snapshot. One day of change is a hint, not a trend — re-run the snapshot to compare days.</p>';
    }
    html += '</section><section class="panel"><h2>Biggest movers — Solana long tail, 24h</h2>' +
      '<div class="mover-grid"><div><h3 class="mover-h up">▲ Gainers</h3>' + moverBarsHtml(gainers, 'up') + '</div>' +
      '<div><h3 class="mover-h down">▼ Losers</h3>' + moverBarsHtml(losers, 'down') + '</div></div>' +
      '<p class="small muted">Tokens with market cap $100k–$100M from the Solana ecosystem list, stablecoins excluded. 7-day change is in the snapshot data for the same coins.</p></section>';
    var ts = S.trendingSearch || {};
    if ((ts.coins || []).length) {
      html += '<section class="panel"><h2>Trending searches on CoinGecko</h2><p>' +
        ts.coins.slice(0, 7).map(function (c) { return esc(c.name) + ' (' + esc(c.symbol.toUpperCase()) + ')'; }).join(' &middot; ') + '</p></section>';
    }
    $('view').innerHTML = html;
  }

  /* ---------------------------------------------------------- watchlist */

  function renderWatchlist() {
    var rows = radar.filter(function (t) { return watch[t.address]; });
    var html = '<section class="panel"><h2>Watchlist</h2><p class="small muted">Starred on the radar, saved in this browser.</p>';
    if (!rows.length) {
      html += '<p>Nothing starred yet. Open the radar and tap the ☆ on any token.</p>';
    } else {
      html += '<div class="tbl-wrap"><table><thead><tr><th>Token</th><th>Price</th><th>24h</th><th>Liquidity</th><th>Vol 24h</th><th>Score</th><th></th></tr></thead><tbody>' +
        rows.map(function (t) {
          return '<tr class="rowlink" data-addr="' + esc(t.address) + '"><td>' + tokenCell(t) + '</td><td class="num">' + priceFmt(t.price_usd) + '</td><td class="num">' + pct(t.change_24h_pct) + '</td><td class="num">' + money(t.liquidity_usd) + '</td><td class="num">' + money(t.volume_24h_usd) + '</td><td class="num scorecell">' + scoreChip(t) + ' ' + bandBadge(t.risk.band) + '</td><td><button class="star on" data-star="' + esc(t.address) + '">★</button></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</section>';
    $('view').innerHTML = html;
    document.querySelectorAll('tr.rowlink').forEach(function (tr) {
      tr.addEventListener('click', function (e) { if (e.target.closest('button')) return; location.hash = '#/token=' + tr.getAttribute('data-addr'); });
    });
    document.querySelectorAll('[data-star]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); toggleWatch(b.getAttribute('data-star'), b); renderWatchlist(); });
    });
  }

  /* ------------------------------------------------------------- method */

  function renderMethod() {
    var html = '<section class="panel"><h2>Data &amp; method</h2>' +
      '<h3 style="margin:14px 0 4px">What this is</h3>' +
      '<p>A snapshot dashboard. The fetch script pulled real CoinGecko API data once, scored every long-tail token it found, and sealed the result into <code>data/snapshot.json</code>. The page renders from that file and needs no network. “Refresh live” re-pulls the two current pool lists in your browser.</p>' +
      '<h3 style="margin:14px 0 4px">The radar score (0–100, higher is healthier)</h3>' +
      '<p class="formula">score = liquidity (0–30) + volume (0–25) + activity (0–15) + pool age (0–15) + price sanity (0–15)</p>' +
      '<ul class="method-list">' +
      '<li><b>Liquidity 0–30</b> — log scale on pool reserves: $1k → 0, $10k → 10, $100k → 20, $1M → 30.</li>' +
      '<li><b>Volume 0–25</b> — log scale on 24h volume, halved when 24h turnover (volume ÷ liquidity) is below 0.02 or above 5 — dead or possibly washed.</li>' +
      '<li><b>Activity 0–15</b> — log scale on 24h transactions: 10 → 0, 1,000 → 15.</li>' +
      '<li><b>Pool age 0–15</b> — under 1h → 0, 1–6h → 5, 6–24h → 8, 1–7d → 12, over 7d → 15.</li>' +
      '<li><b>Price sanity 0–15</b> — |24h change| ≤50% → 15, ≤200% → 10, ≤500% → 5, beyond that → 0; minus 5 when FDV is more than 10× market cap.</li>' +
      '</ul><p>Bands: 85+ Steady, 65–84 Watch, 40–64 Risky, below 40 Extreme. The score is a vetting aid, not a buy signal. One documented exception: a token CoinGecko flags as a honeypot is forced to Extreme whatever its score, because a honeypot is untradeable. Holder counts and security findings are shown next to the score as flags — they do not change the 0–100 number.</p>' +
      '<h3 style="margin:14px 0 4px">Where the numbers come from</h3>' +
      '<ul class="method-list">' +
      '<li>Trending pools, new pools, top pools, pool OHLCV, token pools — CoinGecko onchain data (GeckoTerminal public API while keyless; official CoinGecko API once a key is set in <code>.env</code>).</li>' +
      '<li>Holder counts, holder distribution, GT Score, honeypot flag, mint/freeze authority, developer holding — CoinGecko Token Info (<code>/onchain/networks/solana/tokens/{address}/info</code>), one call per radar token.</li>' +
      '<li>Top 5 holder wallets — CoinGecko Top Holders (<code>/onchain/networks/solana/tokens/{address}/top_holders</code>), Analyst plan and above.</li>' +
      '<li>Solana ecosystem market list and category data — CoinGecko public API (<code>/coins/markets</code>, <code>/coins/categories</code>).</li>' +
      '<li>Trending searches — CoinGecko <code>/search/trending</code>.</li>' +
      '<li>Long tail here means fully diluted value (or market cap) between $10k and $100M, with positive liquidity, stablecoins excluded.</li>' +
      '</ul>' +
      '<h3 style="margin:14px 0 4px">Limits of this snapshot</h3>' +
      '<ul class="method-list">' +
      '<li>Holder counts and security flags come from Token Info, which works on both providers; the top-5 wallet list comes from Top Holders and needs an Analyst-plan key. A token whose calls failed shows “not in this snapshot” instead of a made-up number.</li>' +
      '<li>Keyless public endpoints are rate-limited hard from shared IPs; the build script spaces calls 8s apart and retries. A failed section is recorded in the snapshot notes instead of aborting the build.</li>' +
      '<li>Category figures are CoinGecko’s own. Its markets coverage excludes wrapped/staked/bridged tokens, so some categories (e.g. liquid staking) read smaller than their headline size.</li>' +
      '<li>Prices move fast. The snapshot is true as of ' + esc(meta.generated_at_cst || meta.generated_at || 'its build time') + '; use “Refresh live” or re-run the fetch for current numbers.</li>' +
      '</ul>' +
      '<p class="small muted">Market data from <a href="https://www.coingecko.com/">CoinGecko</a> API. Onchain data via <a href="https://www.geckoterminal.com/">GeckoTerminal</a> (CoinGecko). Built for the Long Tail hackathon, Analytics, Data &amp; Media track.</p>' +
      '</section>';
    $('view').innerHTML = html;
  }

  /* ------------------------------------------------------------ routing */

  function render() {
    renderHeader();
    var h = location.hash || '#/';
    document.querySelectorAll('#tabs a').forEach(function (a) { a.classList.remove('active'); });
    if (h.indexOf('#/token=') === 0) { renderDetail(h.slice(8)); return; }
    var view = h.replace('#/', '') || 'board';
    var tab = document.querySelector('#tabs a[data-view="' + view + '"]');
    if (tab) tab.classList.add('active');
    if (view === 'rotation') renderRotation();
    else if (view === 'watchlist') renderWatchlist();
    else if (view === 'method') renderMethod();
    else renderBoard();
  }
  window.addEventListener('hashchange', render);
  render();
})();
