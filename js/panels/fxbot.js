/*
 * PO Bot (forex calls & puts): paper call/put signals on the 7 major pairs whenever the currency market is open, scored at
 * 5/15/30/60-minute expiries. Prices from an OANDA practice account; no orders anywhere.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const SERVER = !!(CM.server && CM.server.fx);
  let root = null;
  let st = null;
  let err = '';
  let exp = 60;
  try {
    exp = Number(localStorage.getItem('cm:fxExp')) || 60;
  } catch (e) {
    /* storage unavailable */
  }

  async function pull() {
    try {
      const r = await fetch('/api/fx', { cache: 'no-store' });
      st = await r.json();
      err = '';
    } catch (e) {
      err = "Can't reach the Jarvis server.";
    }
    if (root) render();
  }
  async function post(path, body) {
    try {
      const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
      st = await r.json();
    } catch (e) {
      err = "Can't reach the Jarvis server.";
    }
    render();
  }
  if (SERVER) {
    pull();
    setInterval(() => (root ? pull() : null), 10000);
    setInterval(() => (!root ? pull() : null), 120000);
  }

  const $ = (id) => root.querySelector('#' + id);
  const esc = CM.esc;
  const nice = (p) => String(p || '').replace('_', '/');
  const px = (pair, x) => (x == null ? '—' : Number(x).toFixed(String(pair).includes('JPY') ? 3 : 5));
  const clock = (m) => `${Math.floor(m / 60) % 12 || 12}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''} ${m >= 720 ? 'PM' : 'AM'}`;
  const etTime = (t) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  const etDay = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'numeric', day: 'numeric' });
  const when = (t) => `${etDay(t)} ${etTime(t)}`;
  const rate = (s) => (s && s.rate != null ? (s.rate * 100).toFixed(0) + '%' : '—');
  const cls = (s) => (!s || s.rate == null ? '' : s.rate >= st.paper.breakEven ? 'up' : s.rate < 0.5 ? 'down' : '');
  const CHART = { '5m': '5-minute', '15m': '15-minute', '30m': '30-minute', '1h': '1-hour', all: 'All charts' };
  const mark = (r) => (!r ? '<span class="fine">…</span>' : r.r == null ? '<span class="fine">n/a</span>' : r.r > 0 ? '<b class="up">won</b>' : r.r < 0 ? '<b class="down">lost</b>' : '<span class="fine">tie</span>');

  function setupView(message) {
    $('fxBody').innerHTML = `
      <article class="card setup">
        <header class="card-h"><h3>Connect a free OANDA practice account</h3></header>
        ${message ? `<p class="callout">${esc(message)}</p>` : ''}
        <ol class="steps-list">
          <li>Open a free practice (demo) account at <a href="https://www.oanda.com/us-en/trading/demo-account/" target="_blank" rel="noopener">oanda.com</a>.</li>
          <li>Generate a personal access token under <b>Manage API Access</b>, and copy the practice account ID (starts with <code>101-</code>).</li>
          <li>Add both to the server's settings:
            <pre class="code">OANDA_API_KEY=your-practice-token
OANDA_ACCOUNT_ID=101-001-1234567-001</pre></li>
          <li>Restart Jarvis.</li>
        </ol>
        <p class="fine">It only reads prices. No orders are placed anywhere.</p>
      </article>`;
  }

  function rulesCard(r) {
    const hm = (m) => `${m % 720 === 0 ? 12 : Math.floor(m / 60) % 12 || 12}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''} ${m >= 720 ? 'PM' : 'AM'}`;
    const rows = [
      ['Pairs', r.pairs.map(nice).join(', ')],
      ['Hours', `around the clock while the currency market is open: Sunday ${hm(r.rolloverTo)} to Friday ${hm(r.fridayEnd)} New York time. No new signals ${hm(r.rolloverFrom)}–${hm(r.rolloverTo)} each day, when the market rolls over and spreads widen`],
      ['Charts', '5, 15, 30 and 60-minute, each scored on its own'],
      ['Trend', 'calls only above the 200 EMA, puts only below it'],
      ['Levels', 'support and resistance from zigzag swings; price must be at support (calls) or resistance (puts)'],
      ['Trigger', 'stochastic under 20 crossing up (calls), over 80 crossing down (puts). No MACD (dropped Dec 8 after the backtests)'],
      ['Entry', `not on the bounce candle: it waits for the next ${r.waitMin}-minute candle to close and enters then, on every chart (your call, Dec 10). Rule test G still enters right on the bounce, to compare`],
      ['Scoring', `call wins if price is higher at expiry, put if lower; checked at ${r.expiries.join(', ')} minutes`],
      ['Paper', `$${st.paper.stake} each at a ${Math.round(st.paper.payout * 100)}% payout: break-even is ${(st.paper.breakEven * 100).toFixed(1)}% wins`],
      ['News', `skips signals with high-impact news for either currency ${r.newsBeforeMin} minutes before to ${r.newsAfterMin} minutes after; still scores them on the side`],
      ['Rule tests', 'A: no S/R needed · B: MACD added back (the old rules) · C: MACD instead of stochastic · D: your rules + the bigger chart agrees (1-hour for 5/15/30-minute signals, 4-hour for 1-hour) · E: your rules + a rejection candle at the level (long wick or engulfing) · F: your rules + normal movement (0.75–1.75x the usual candle size) · G: your rules, entered on the bounce candle (the way it worked before Dec 10). A–F wait for the 5-minute candle like your rules'],
      ['Jump test', `separate from your rules: when a 1-minute candle is ${st.jumps.mult}x the average of the last ${st.jumps.lookback}, bet it comes back (a jump up is a put), entered a minute later. Watches all ${(st.jumps.pairs || []).length || 28} pairs of the 8 major currencies, including crosses like EUR/JPY${(st.jumps.skipPairs || []).length ? `, except ${st.jumps.skipPairs.map(nice).join(', ')} (weakest last year; still recorded in a comparison row)` : ''}. Not on the :00/:15/:30/:45 (scheduled news), one per pair per 15 minutes, never skipped for news`],
      ['Learning', st.history ? `starts from last year's backtest (${st.history.mine} of your signals); proposes a change only when it holds up in last year's history and in live signals` : 'proposes changes only when they hold up in both halves of the record'],
    ];
    return `<article class="card"><header class="card-h"><h3>Rules it follows</h3></header><dl class="kv">${rows
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`)
      .join('')}</dl></article>`;
  }

  function render() {
    if (!root) return;
    const src = $('fxSrc');
    const note = $('fxSrcNote');
    if (!SERVER) {
      src.textContent = 'Needs the Jarvis server';
      src.className = 'pill is-warn';
      note.textContent = 'This tracker reads OANDA prices from the Jarvis server.';
      if (!$('fxBody').dataset.setup) {
        setupView('');
        $('fxBody').dataset.setup = '1';
      }
      return;
    }
    if (!st) {
      src.textContent = 'Connecting';
      src.className = 'pill is-warn';
      note.textContent = err || 'Waiting for the tracker…';
      return;
    }
    if (!st.configured) {
      src.textContent = 'Not connected';
      src.className = 'pill is-warn';
      note.textContent = 'Add the OANDA practice token and account ID to start.';
      if (!$('fxBody').dataset.setup) {
        setupView(st.error || '');
        $('fxBody').dataset.setup = '1';
      }
      return;
    }
    if (st.error) {
      src.textContent = 'Starting';
      src.className = 'pill is-warn';
      note.textContent = 'Starting up…';
      return;
    }
    if (!$('fxGrid')) build();

    src.textContent = 'OANDA practice prices · paper';
    src.className = 'pill ' + (st.lastError ? 'is-warn' : 'is-on');
    const c = st.clock;
    const nowEt = `${Math.floor(c.minutes / 60) % 12 || 12}:${String(c.minutes % 60).padStart(2, '0')} ${c.minutes >= 720 ? 'PM' : 'AM'}`;
    note.textContent = st.lastError ? `OANDA problem: ${st.lastError}. Retrying.` : `New York ${nowEt} · ${c.open ? 'market open: taking signals' : c.weekday === 'Sat' || (c.weekday === 'Sun' && c.minutes < st.rules.rolloverTo) || (c.weekday === 'Fri' && c.minutes >= st.rules.fridayEnd) ? 'market closed for the weekend: no new signals' : '5 PM rollover: no new signals for a few minutes'}. No real money.`;

    $('fxState').textContent = st.running ? (c.open ? 'Watching' : 'Waiting') : 'Paused';
    $('fxState').className = 'pill ' + (st.running ? 'is-on' : '');
    $('fxToggle').textContent = st.running ? 'Pause signals' : 'Resume';
    for (const b of root.querySelectorAll('[data-exp]')) b.classList.toggle('primary', Number(b.dataset.exp) === exp);

    const all = st.grid.all[exp];
    $('fxPnl').textContent = all.n || all.ties ? f.signed(all.pnl) : '$0';
    $('fxPnl').className = 'big num ' + (all.pnl >= 0 ? 'up' : 'down');
    $('fxPnlNote').textContent = `${exp}-minute expiries · ${all.n + all.ties} signal${all.n + all.ties === 1 ? '' : 's'} · ${rate(all)} wins (needs ${(st.paper.breakEven * 100).toFixed(1)}%)`;

    $('fxScore').innerHTML = `<thead><tr><th>Chart</th>${st.rules.expiries.map((e) => `<th class="r">${e} min</th>`).join('')}</tr></thead><tbody>${['5m', '15m', '30m', '1h', 'all']
      .map((ch) => `<tr><td>${ch === 'all' ? '<b>All charts</b>' : CHART[ch]}</td>${st.rules.expiries
        .map((e) => {
          const s = st.grid[ch][e];
          return `<td class="r num ${cls(s)}">${rate(s)} <small class="fine">${s.w}/${s.l}${s.ties ? '/' + s.ties : ''}</small></td>`;
        })
        .join('')}</tr>`)
      .join('')}</tbody>`;

    const pr = st.proposals || [];
    $('fxProps').innerHTML = pr.length
      ? `<ul class="plain">${pr.map((p) => `<li class="${p.kind === 'warn' ? 'down' : ''}"><b>${p.kind === 'warn' ? 'Warning' : 'Proposal'}:</b> ${esc(p.text)}</li>`).join('')}</ul><p class="fine">Tell Jarvis in chat which ones to adopt.</p>`
      : '<p class="empty">Nothing yet. It needs about 50 signals per rule set (30 for a single pair or hour) before it suggests anything, and only things that hold up in both halves of the record.</p>';

    const N = st.news;
    $('fxNews').innerHTML = `${N.error ? `<p class="callout">Calendar problem: ${esc(N.error)}${N.at ? '. Using the copy from earlier.' : ''}</p>` : ''}${
      N.upcoming.length
        ? `<table class="tbl"><tbody>${N.upcoming.map((e) => `<tr><td class="num">${etDay(e.t)} ${etTime(e.t)}</td><td><b>${esc(e.cur)}</b></td><td>${esc(e.title)}</td></tr>`).join('')}</tbody></table>`
        : '<p class="empty">No high-impact news for these currencies in the next day and a half.</p>'
    }<p class="fine">${N.at ? `Calendar checked ${etTime(N.at)} New York. ` : ''}Signals from 30 minutes after to 60 minutes before these are skipped.</p>`;

    $('fxRecent').innerHTML = `<thead><tr><th>Signal</th><th>Trade and result at expiry</th><th class="r">Price</th></tr></thead><tbody>${
      st.recent
        .map((x) => `<tr title="${esc(x.why || '')}"><td class="num">${etDay(x.t)}<br>${etTime(x.t)}</td><td><b>${esc(nice(x.pair))}</b> <span class="tag ${x.side === 'call' ? 'up' : 'down'}">${x.side}</span> <span class="tag">${x.chart}</span>${x.skip ? ` <span class="tag down" title="${esc((x.news || []).join('; '))}">skipped: news</span>` : ''}${x.newsUnknown ? ' <span class="tag">news unknown</span>' : ''}
          <div>${x.entry == null && !x.missed ? `<span class="fine">setup found; waiting for the next 5-minute candle, enters at ${etTime(x.t)}</span>` : st.rules.expiries.map((e) => `<span style="white-space:nowrap;margin-right:.7em"><small class="fine">${e}m</small> ${mark(x.res[e])}</span>`).join(' ')}</div></td>
          <td class="r num">${x.entry == null ? `<span class="fine">${px(x.pair, x.signalPx)}<br>at bounce</span>` : px(x.pair, x.entry)}${x.entry != null && x.signalPx != null && x.features && x.features.wait != null ? `<br><small class="fine ${x.features.wait > 0 ? 'up' : x.features.wait < 0 ? 'down' : ''}">wait ${x.features.wait > 0 ? 'went your way' : x.features.wait < 0 ? 'went against' : 'flat'}</small>` : ''}</td></tr>`)
        .join('') || `<tr><td colspan="3" class="empty">Signals land here whenever the currency market is open (Sunday evening to Friday afternoon, New York time).</td></tr>`
    }</tbody>`;

    const J = st.jumps;
    const groups = J.groups || [{ id: 'all', name: 'Every 8x jump', n: J.n, byExp: J.byExp, hist: J.hist, histByExp: J.histByExp }];
    const S = st.strength;
    const DRV = { alone: 'one pair only', mostly: 'mostly one pair', both: 'market-wide' };
    const drvTag = (x) => {
      const d = x.features && x.features.driver;
      if (!d) return '';
      const [A, B] = x.pair.split('_');
      const label = DRV[d] || `${d === 'first' ? A : B} move`;
      return ` <span class="tag${d === 'both' ? ' down' : ''}" title="Currency strength in the jump minute">${esc(label)}</span>`;
    };
    const meter = S && S.list && S.list.some((c) => c.pct != null)
      ? (() => {
          const max = Math.max(0.01, ...S.list.map((c) => Math.abs(c.pct || 0)));
          return `<div style="margin:0 0 .8em"><span class="eyebrow">Currency strength, last hour</span> <small class="fine">${etTime(S.at)} New York · each currency's average move against the other 7, from all 28 pairs</small><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:.3em 1.2em;margin-top:.4em">${S.list
            .map((c) => { const up = (c.pct || 0) >= 0; return `<span class="fine num" style="display:flex;align-items:center;gap:.45em"><b style="width:2.4em">${c.cur}</b><span style="flex:1;height:.45em;background:rgba(127,127,127,.15);border-radius:3px;overflow:hidden"><span style="display:block;height:100%;width:${Math.max(3, Math.round((Math.abs(c.pct || 0) / max) * 100))}%;background:${up ? 'var(--up, #2e9e5b)' : 'var(--down, #d0453a)'}"></span></span><span class="${up ? 'up' : 'down'}" style="width:4.3em;text-align:right">${c.pct == null ? '—' : (up ? '+' : '') + c.pct.toFixed(2) + '%'}</span></span>`; })
            .join('')}</div></div>`;
        })()
      : '';
    $('fxJumps').innerHTML = `${meter}<table class="tbl"><thead><tr><th>Version</th>${st.rules.expiries.map((e) => `<th class="r">${e}m</th>`).join('')}</tr></thead><tbody>
      ${groups.map((g) => `<tr${g.id === 'skipped' ? ' style="opacity:.65"' : ''}><td${g.part ? ' style="padding-left:1.4em"' : ''}>${g.id === 'prime' ? '<b>' + esc(g.name) + '</b>' : esc(g.name)}<br><small class="fine">${g.n} alerts live${g.hist ? ` · ${g.hist} last year` : ''}${g.trial ? ' · paper test, no phone alerts' : ''}</small></td>${st.rules.expiries.map((e) => `<td class="r num"><span class="${cls(g.byExp[e])}">${rate(g.byExp[e])}</span> <small class="fine">${g.byExp[e].n}</small>${g.hist ? `<br><small class="fine ${cls(g.histByExp[e])}">${rate(g.histByExp[e])}</small>` : ''}</td>`).join('')}</tr>`).join('')}
      </tbody></table>
      <table class="tbl"><tbody>${J.recent.map((x) => `<tr title="${esc(x.why || '')}"><td class="num">${etDay(x.t)}<br>${etTime(x.t)}</td><td><b>${esc(nice(x.pair))}</b> <span class="tag ${x.side === 'call' ? 'up' : 'down'}">${x.side}</span> <small class="fine">${x.features ? x.features.jumpX + 'x jump' : ''}${x.features && x.features.pull != null ? ` · ${x.features.pull < 0 ? 'kept going' : 'gave back ' + Math.round(x.features.pull * 100) + '%'}` : ''}</small>${(st.jumps.skipPairs || []).includes(x.pair) ? ' <span class="tag down">skipped pair</span>' : ''}${(x.groups || []).includes('prime') ? ' <span class="tag up">prime</span>' : ''}${(x.groups || []).includes('evening') ? ' <span class="tag">evening test</span>' : ''}${(x.groups || []).includes('snap') ? ` <span class="tag">snapback test: ${x.side === 'put' ? 'call' : 'put'}</span>` : ''}${(st.jumps.skipPairs || []).includes(x.pair) ? '' : (x.groups || []).includes('bestOne') ? ' <span class="tag up">best + one currency</span>' : (x.groups || []).includes('best') ? ' <span class="tag up">best</span>' : (x.groups || []).includes('still') ? ' <span class="tag">still going</span>' : x.features && x.features.pull != null ? ' <span class="tag down">came back: skip</span>' : ''}${drvTag(x)}${x.news ? ` <span class="tag" title="${esc(x.news.join('; '))}">news</span>` : ''}
        <div>${st.rules.expiries.map((e) => `<span style="white-space:nowrap;margin-right:.7em"><small class="fine">${e}m</small> ${mark(x.res[e])}</span>`).join(' ')}</div></td><td class="r num">${px(x.pair, x.entry)}</td></tr>`).join('') || '<tr><td class="empty">No big jumps yet. Expect around 35 a weekday across the 28 pairs, many of them overnight.</td></tr>'}</tbody></table>
      <p class="fine">Last year in grey. Counted one per alert: pairs that jump in the same minute are one move, so they count once. Prime (still going, 12–6 PM New York, Monday to Friday) won 66.7% at 15 minutes last year (67.8% / 65.6% halves, about 2.5 alerts a weekday, most 5:15–6 PM), and about 70% when you take one trade at a time. Still going at any hour: about 60%. 6–7 PM was a coin flip (50%), mornings and nights 57–58%, Sunday's market open 58%. Wins at 15 minutes were usually several pips clear, so Pocket Option's slightly different prices shouldn't flip many; at 2 and 5 minutes they would. Check Pocket Option's payout before trading a cross: it can be lower than on EUR/USD. Break-even is ${(st.paper.breakEven * 100).toFixed(1)}%. Not proven: it has to hold up live.</p>`;

    // Prime by time of day, and the same alerts scored on a second company's prices.
    const Z = J.second;
    if (Z) {
      const wl = (x) => `<span class="${cls(x)}">${rate(x)}</span><br><small class="fine">${x.w}-${x.l}</small>`;
      const NAME = { prime: 'All of Prime', primeDay: '12–5 PM', primeRoll: '5–6 PM' };
      const line = (x, when, all, c) => `<tr><td><b>${NAME[x.id]}</b> <small class="fine">${when}</small>${c.n ? `<br><small class="fine" style="white-space:normal">same result ${c.same} of ${c.n} · jump there ${c.showed} of ${c.n}${c.n < all.n + all.ties ? ` · OANDA on these: ${rate(c.oanda)}` : ''}</small>` : ''}</td><td class="r num">${wl(all)}</td><td class="r num">${c.n ? wl(c.second) : '<small class="fine">—</small>'}</td></tr>`;
      const all = (id, k) => (groups.find((g) => g.id === id) || { byExp: {}, histByExp: {} })[k][15] || { n: 0, w: 0, l: 0, ties: 0 };
      $('fxSecond').innerHTML = `${Z.error ? `<p class="callout">${esc(Z.error)} It tries again by itself.</p>` : ''}<table class="tbl"><thead><tr><th>15 minutes</th><th class="r">OANDA</th><th class="r">Second source</th></tr></thead><tbody>${Z.rows.map((x) => line(x, 'live', all(x.id, 'byExp'), x.live) + line(x, 'last year', all(x.id, 'histByExp'), x.hist)).join('')}</tbody></table>
        <p class="fine">${Z.on
          ? 'The second column scores the same alerts on Twelve Data\'s prices. If it wins about as often, the edge is probably in the market and not only in OANDA\'s prices. "Jump there" means the jump was at least half the size the rule needs. Each alert is checked about an hour after it; last year\'s fill in over a day or so. Neither source is Pocket Option\'s own prices.'
          : 'Second source: not connected yet. Make a free account at twelvedata.com, copy the API key, and add it in Railway as <b>TWELVE_DATA_API_KEY</b>. It then checks every Prime alert by itself, last year\'s too.'}</p>`;
    }

    // Live win rate, with last year's (backtest) underneath in grey.
    $('fxBooks').innerHTML = `<thead><tr><th>Rules</th>${st.rules.expiries.map((e) => `<th class="r">${e}m</th>`).join('')}</tr></thead><tbody>${st.books
      .map((b) => `<tr><td>${b.id === 'mine' ? '<b>' + esc(b.name) + '</b>' : esc(b.name)}<br><small class="fine">${b.n} live${b.hist ? ` · ${b.hist} last year` : ''}</small></td>${st.rules.expiries
        .map((e) => `<td class="r num"><span class="${cls(b.byExp[e])}">${rate(b.byExp[e])}</span>${b.hist ? `<br><small class="fine ${cls(b.histByExp[e])}">${rate(b.histByExp[e])}</small>` : ''}</td>`)
        .join('')}</tr>`)
      .join('')}<tr><td>Your rules, skipped for news</td>${st.rules.expiries.map((e) => `<td class="r num">${rate(st.skipped[e])} <small class="fine">${st.skipped[e].n}</small></td>`).join('')}</tr></tbody>`;

    const L = st.learn[exp];
    const group = (title, rows) => `<div class="mini"><span class="eyebrow">${title}</span>${
      rows.length ? rows.map((x) => `<span class="fine num"><span class="${cls(x)}">${rate(x)}</span> ${esc(x.key)} <small>(${x.n})</small></span>`).join('') : '<span class="fine">no results yet</span>'
    }</div>`;
    $('fxLearn').innerHTML = [
      group('By chart', L.chart), group('By pair', L.pair), group('By hour (New York)', L.hour), group('Calls vs puts', L.side),
      group('How oversold / overbought', L.setup), group('Distance from the 200 EMA', L.trend), group('Bigger chart trend', L.htf),
      group('Rejection candle', L.rejection), group('Market speed', L.vol), group('The 5-minute wait candle', L.wait || []), group('Medium news nearby (live only)', L.medium),
    ].join('');
    $('fxLearnExp').textContent = `${exp}-minute expiries, your rules${st.history ? ` · last year (${st.history.mine} signals) + live` : ', live'}`;

    $('fxThoughts').innerHTML = st.thoughts
      .slice(-14)
      .reverse()
      .map((t) => `<li><time class="num">${when(t.t)}</time><span>${esc(t.msg)}</span></li>`)
      .join('');
    $('fxRules').innerHTML = rulesCard(st.rules);
    renderAlerts();
  }

  function renderAlerts() {
    const A = st.alerts;
    const card = $('fxAlerts');
    card.hidden = !A;
    if (!A) return;
    const state = $('fxAlertState');
    state.textContent = !A.ready ? 'Not set up' : A.on ? 'On' : 'Off';
    state.className = 'pill ' + (!A.ready ? 'is-warn' : A.on ? 'is-on' : '');
    const sel = $('fxAlertGroup');
    if (document.activeElement !== sel) sel.value = A.group;
    $('fxAlertOn').textContent = A.on ? 'Turn off' : 'Turn on';
    $('fxAlertOn').disabled = $('fxAlertTest').disabled = !A.ready;
    // Rebuilt only when it changes, so an opened or closed "Set up your phone" stays that way between polls.
    const setupKey = `${A.ready}|${A.topic}|${A.shareTopic}|${!!A.sent}`;
    const setup = $('fxAlertSetup');
    if (setup.dataset.key !== setupKey) {
      setup.dataset.key = setupKey;
      setup.innerHTML = A.ready
        ? `<details class="fine"${A.sent ? '' : ' open'}><summary>Set up your phone (once)</summary><ol>
          <li>Install <b>ntfy</b> from the App Store (free).</li>
          <li>In ntfy, tap <b>+</b> and paste this topic: <code id="fxTopic" style="word-break:break-all">${esc(A.topic)}</code> <button class="link" id="fxCopyTopic" type="button">Copy</button></li>
          <li>Tap <b>Send a test</b> above. In iPhone Settings, let ntfy show alerts on the lock screen with sound.</li>
        </ol><p>Keep the topic private: anyone who has it can see your alerts. Tell Jarvis in chat if you want a new one.</p></details>${
            A.shareTopic
              ? `<details class="fine"><summary>Share alerts with friends</summary><ol>
          <li>They install <b>ntfy</b> from the App Store or Play Store (free).</li>
          <li>In ntfy, they tap <b>+</b> and paste this topic: <code id="fxShareTopic" style="word-break:break-all">${esc(A.shareTopic)}</code> <button class="link" id="fxCopyShare" type="button">Copy</button></li>
        </ol><p>They get the same trade messages as you (get ready, the trade, won or lost), marked as a paper test, and nothing else from Jarvis. Anyone with this topic can read it and post to it, so only give it to people you trust. Don't charge for it.</p></details>`
              : ''
          }`
        : '<p class="fine">The server needs its alert topic first. Ask Jarvis in chat to set up phone alerts.</p>';
    }
    const log = A.log || [];
    $('fxAlertLog').innerHTML = `${A.error ? `<p class="fine down">Last alert failed: ${esc(A.error)}</p>` : ''}${
      log.length
        ? `<table class="tbl"><tbody>${log.map((x) => `<tr><td class="num">${etDay(x.t)} ${etTime(x.t)}</td><td>${esc(x.title)}${x.result != null ? ` <b class="${x.result > 0 ? 'up' : x.result < 0 ? 'down' : 'fine'}">${x.result > 0 ? 'Won' : x.result < 0 ? 'Lost' : 'Tie'}</b>` : ''}${x.n > 1 ? ` <small class="fine">+${x.n - 1} same minute</small>` : ''}${x.lag != null ? ` <small class="fine">sent ${x.lag}s after the minute closed</small>` : ''}</td></tr>`).join('')}</tbody></table>`
        : `<p class="fine">${A.sent ? '' : 'No alerts sent yet.'}</p>`
    }<p class="fine">${A.sent} alert${A.sent === 1 ? '' : 's'} sent so far. Alerts come only while the bot is running and the market is open${A.group === 'prime' ? '; Prime only sends 12–6 PM New York, Monday to Friday (about 2–3 a day, most 5:15–6 PM)' : ' (Sunday evening to Friday afternoon, New York)'}.</p>`;
  }

  function build() {
    $('fxBody').dataset.setup = '';
    $('fxBody').innerHTML = `
      <div class="grid" id="fxGrid">
        <article class="card s4">
          <header class="card-h"><h3>Paper calls &amp; puts</h3><span class="pills"><span class="pill" id="fxState"></span><span class="pill">Paper</span></span></header>
          <p class="big num" id="fxPnl"></p>
          <p class="fine num" id="fxPnlNote"></p>
          <div class="row">${st.rules.expiries.map((e) => `<button class="btn" data-exp="${e}" type="button">${e} min</button>`).join('')}</div>
          <div class="row">
            <button class="btn primary" id="fxToggle" type="button"></button>
            <button class="btn" id="fxReset" type="button">Reset record</button>
          </div>
          <p class="confirm" id="fxConfirm" hidden>This clears every signal and result.
            <button class="link danger" id="fxYes" type="button">Reset record</button>
            <button class="link" id="fxNo" type="button">Keep it</button></p>
        </article>
        <article class="card s8"><header class="card-h"><h3>Win rate by chart and expiry</h3><span class="fine">green = above break-even</span></header><div class="tbl-wrap"><table class="tbl" id="fxScore"></table></div></article>
        <article class="card s6"><header class="card-h"><h3>Proposals</h3></header><div id="fxProps"></div></article>
        <article class="card s6"><header class="card-h"><h3>High-impact news</h3></header><div class="tbl-wrap" id="fxNews"></div></article>
        <article class="card s12"><header class="card-h"><h3>Your signals</h3><span class="fine">times are New York</span></header><div class="tbl-wrap"><table class="tbl" id="fxRecent"></table></div></article>
        <article class="card s12"><header class="card-h"><h3>Test: bet against big jumps</h3><span class="fine">separate from your rules · paper</span></header><div class="tbl-wrap" id="fxJumps"></div></article>
        <article class="card s12"><header class="card-h"><h3>Prime by time of day</h3><span class="fine">and on a second price source</span></header><div class="tbl-wrap" id="fxSecond"></div></article>
        <article class="card s12" id="fxAlerts">
          <header class="card-h"><h3>Phone alerts</h3><span class="pills"><span class="pill" id="fxAlertState"></span></span></header>
          <p class="fine">You get up to three messages. <b>Get ready</b>: a big jump just happened and a trade may follow in about a minute, so don't enter yet. <b>PUT or CALL</b> with the pair and price: that's the trade, always a 15-minute expiry. Then <b>WON or LOST</b> when the 15 minutes are up, on OANDA's prices, so a close one can differ on Pocket Option. If a setup falls apart, a silent <b>No trade</b> tells you to skip it. Get in within 45 seconds (a minute late won about 66% instead of 70% last year) and skip it after 3 minutes. Skip it if you can't see the jump on Pocket Option's 1-minute chart or the payout is under 85%. Pairs that jump in the same minute are one move, so they come as one alert. Nothing is placed for you.</p>
          <div class="row">
            <label class="fine" for="fxAlertGroup">Alert me for</label>
            <select id="fxAlertGroup">
              <option value="prime">Prime: 12–6 PM weekdays (recommended)</option>
              <option value="still">Still going, all hours (most alerts)</option>
              <option value="best">Best hours only</option>
              <option value="oneCur">One currency driving it</option>
              <option value="bestOne">Pickiest: both (fewest)</option>
            </select>
            <button class="btn" id="fxAlertOn" type="button"></button>
            <button class="btn primary" id="fxAlertTest" type="button">Send a test</button>
            <span class="fine" id="fxAlertMsg" role="status"></span>
          </div>
          <div id="fxAlertSetup"></div>
          <div class="tbl-wrap" id="fxAlertLog"></div>
        </article>
        <article class="card s12"><header class="card-h"><h3>What wins</h3><span class="fine" id="fxLearnExp"></span></header><div class="mini-row" id="fxLearn"></div></article>
        <article class="card s6"><header class="card-h"><h3>Rule tests</h3><span class="fine">live · last year in grey</span></header><div class="tbl-wrap"><table class="tbl" id="fxBooks"></table></div></article>
        <article class="card s6"><header class="card-h"><h3>What it's thinking</h3></header><ol class="thoughts" id="fxThoughts"></ol></article>
        <div class="s12" id="fxRules"></div>
      </div>`;
    $('fxToggle').addEventListener('click', () => post('/api/fx/running', { running: !(st && st.running) }));
    for (const b of root.querySelectorAll('[data-exp]')) {
      b.addEventListener('click', () => {
        exp = Number(b.dataset.exp);
        try {
          localStorage.setItem('cm:fxExp', String(exp));
        } catch (e) {
          /* storage unavailable */
        }
        render();
      });
    }
    // Phone alerts. The test returns { ok, error }, not the bot's state, so it has its own fetch.
    $('fxAlertGroup').addEventListener('change', (e) => post('/api/fx/alerts', { group: e.target.value }));
    $('fxAlertOn').addEventListener('click', () => post('/api/fx/alerts', { on: !(st && st.alerts && st.alerts.on) }));
    $('fxAlertTest').addEventListener('click', async () => {
      const msg = $('fxAlertMsg');
      msg.textContent = 'Sending…';
      try {
        const r = await (await fetch('/api/fx/alerts/test', { method: 'POST' })).json();
        msg.textContent = r.ok ? 'Sent. Check your phone.' : `Didn't send: ${r.error || 'unknown error'}`;
      } catch (e) {
        msg.textContent = "Can't reach the Jarvis server.";
      }
      pull();
    });
    root.addEventListener('click', (e) => {
      const share = e.target.closest && e.target.closest('#fxCopyShare');
      if (!share && !(e.target.closest && e.target.closest('#fxCopyTopic'))) return;
      const topic = st && st.alerts && (share ? st.alerts.shareTopic : st.alerts.topic);
      if (!topic) return;
      const done = (ok) => ($('fxAlertMsg').textContent = ok ? 'Topic copied. Paste it in ntfy.' : 'Copy failed: select the topic and copy it.');
      if (navigator.clipboard) navigator.clipboard.writeText(topic).then(() => done(true), () => done(false));
      else done(false);
    });
    $('fxReset').addEventListener('click', () => ($('fxConfirm').hidden = false));
    $('fxNo').addEventListener('click', () => ($('fxConfirm').hidden = true));
    $('fxYes').addEventListener('click', () => {
      $('fxConfirm').hidden = true;
      post('/api/fx/reset');
    });
  }

  CM.panels['fx-bot'] = {
    eyebrow: 'Dashboard · paper calls & puts · OANDA prices',
    sub: 'Calls and puts on the 7 major currency pairs whenever the market is open: 200 EMA trend, support and resistance and stochastic. Scored at 2, 5, 15, 30 and 60-minute expiries.',
    status: () => {
      if (!SERVER) return 'needs server';
      if (!st) return 'connecting';
      if (!st.configured) return 'not connected';
      const a = st.grid && st.grid.all[60];
      return a && a.n ? `${rate(a)} wins at 60 min · ${a.n} signals` : st.clock && st.clock.open ? 'watching' : 'market closed';
    },
    summary: () => {
      if (!SERVER || !st) return 'The PO Bot runs on the Jarvis server.';
      if (!st.configured) return 'The PO Bot is not connected yet. It needs an OANDA practice token and account ID.';
      const parts = st.rules.expiries.map((e) => `${e} minutes ${rate(st.grid.all[e])} of ${st.grid.all[e].n}`);
      return `PO Bot ${st.running ? 'is running' : 'is paused'}. Win rates by expiry: ${parts.join(', ')}. Break-even is ${(st.paper.breakEven * 100).toFixed(1)}%.${st.proposals && st.proposals.length ? ` ${st.proposals.length} proposal${st.proposals.length > 1 ? 's' : ''} waiting.` : ''}`;
    },
    /** The bot only suggests; the owner adopts a change by telling Jarvis in chat. */
    waiting: () =>
      SERVER && st && st.proposals
        ? st.proposals.map((p) => ({ key: 'fx:' + p.text, title: p.text, sub: p.kind === 'warn' ? 'Warning. Tell Jarvis in chat if you want a change.' : 'Proposal. Tell Jarvis in chat to adopt it.' }))
        : [],
    health: () => {
      if (!SERVER) return { ok: false, text: 'Needs the Jarvis server' };
      if (!st) return err ? { ok: false, text: err } : { ok: null, text: 'Connecting' };
      if (!st.configured) return { ok: false, text: 'Not connected: needs its OANDA practice token' };
      if (!st.running) return { ok: true, running: false, text: 'Paused by you' };
      return { ok: true, running: true, text: st.clock && st.clock.open ? 'Running' : 'Running · market closed' };
    },
    mount(el) {
      root = el;
      el.innerHTML = `<div class="src-row"><span class="pill" id="fxSrc"></span><span class="fine" id="fxSrcNote"></span></div><div id="fxBody"></div>`;
      render();
      if (SERVER) pull();
    },
    unmount() {
      root = null;
    },
    resize: render,
  };
})();
