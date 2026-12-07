/*
 * Forex Bot: the 7 major currency pairs on an OANDA practice account (paper money, real prices).
 * Two strategies (Trend pullback and London breakout) run side by side and are scored separately.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const SERVER = !!(CM.server && CM.server.fx);
  const GOAL = 30; // trades per strategy before judging it
  let root = null;
  let st = null;
  let err = '';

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
  const pct = (x) => (x == null ? '—' : Math.round(x * 100) + '%');
  const when = (t) => (t ? new Date(t).toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const nice = (p) => String(p || '').replace('_', '/');
  const px = (pair, x) => (x == null ? '—' : Number(x).toFixed(String(pair).includes('JPY') ? 3 : 5));
  const NAME = { trend: 'Trend', london: 'London' };

  function setupView(message) {
    $('fxBody').innerHTML = `
      <article class="card setup">
        <header class="card-h"><h3>Connect a free OANDA practice account</h3></header>
        ${message ? `<p class="callout">${esc(message)}</p>` : ''}
        <ol class="steps-list">
          <li>Open a free practice (demo) account at <a href="https://www.oanda.com/us-en/trading/demo-account/" target="_blank" rel="noopener">oanda.com</a>. It comes with paper money.</li>
          <li>Sign in, open <b>Manage API Access</b> in your account settings, and generate a personal access token for the practice account.</li>
          <li>Copy the practice account's ID (it looks like <code>101-001-1234567-001</code>). Add both to the server's settings:
            <pre class="code">OANDA_API_KEY=your-practice-token
OANDA_ACCOUNT_ID=101-001-1234567-001</pre></li>
          <li>Restart Jarvis. It starts trading when the market is open (Sunday 5 PM to Friday 5 PM New York time).</li>
        </ol>
        <p class="fine">It only talks to <code>api-fxpractice.oanda.com</code> and refuses a live account.</p>
      </article>
      ${rulesCard(null)}`;
  }

  function rulesCard(r) {
    r = r || { pairs: ['EUR_USD', 'USD_JPY', 'GBP_USD', 'AUD_USD', 'USD_CAD', 'USD_CHF', 'NZD_USD'], riskPct: 0.01, maxOpen: 4, dailyLossPct: 0.03, trend: { rr: 2 }, london: { rr: 1.5 } };
    const rows = [
      ['Pairs', r.pairs.map(nice).join(', ')],
      ['Trend', 'on the 1-hour chart, price and the 50 EMA on the same side of the 200 EMA; buy pullbacks to the 50 EMA in an uptrend, sell them in a downtrend'],
      ['Trend entry', 'a candle closes back in the trend’s direction and past the candle before'],
      ['Trend stop / target', `just past the pullback’s low (or high) · ${r.trend.rr}× the risk`],
      ['London', 'the Asian range (midnight to 7 AM London); trade the first 15-minute close outside it, 7–10 AM London'],
      ['London stop / target', `the other side of the range · ${r.london.rr}× the risk · anything still open closes at 4 PM London · one per pair a day`],
      ['Skips', 'Asian ranges that are unusually narrow or wide for the pair; spreads over 20% of the stop distance'],
      ['Size', `${Math.round(r.riskPct * 100)}% of the account at risk per trade, ${r.maxOpen} open at most, one per pair`],
      ['Daily limit', `no new trades after a ${Math.round(r.dailyLossPct * 100)}% down day`],
      ['Safety', 'stop and target sit on OANDA’s servers with each order, so they hold even if Jarvis is down'],
    ];
    return `<article class="card"><header class="card-h"><h3>Rules it follows</h3></header><dl class="kv">${rows
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`)
      .join('')}</dl></article>`;
  }

  function scoreCard(name, s, open) {
    const pf = s.pf == null ? (s.n ? '∞' : '—') : s.pf.toFixed(2);
    const verdict = s.n < GOAL ? `${s.n} of ${GOAL} trades before judging it` : s.net > 0 && (s.pf == null || s.pf >= 1.3) ? 'working so far' : 'not working';
    return `<div class="mini"><span class="eyebrow">${name}</span><b class="num ${s.net >= 0 ? 'up' : 'down'}">${s.n ? f.signed(s.net) : '$0'}</b>
      <span class="fine">${s.n} trades · ${pct(s.winRate)} wins · avg ${s.avgR == null ? '—' : s.avgR.toFixed(2) + 'R'} · profit factor ${pf} · ${open} open</span>
      <span class="fine">${esc(verdict)}</span></div>`;
  }

  function render() {
    if (!root) return;
    const src = $('fxSrc');
    const note = $('fxSrcNote');
    if (!SERVER) {
      src.textContent = 'Needs the Jarvis server';
      src.className = 'pill is-warn';
      note.textContent = 'This bot places practice orders through OANDA, so it runs on the Jarvis server.';
      if (!$('fxBody').dataset.setup) {
        setupView('');
        $('fxBody').dataset.setup = '1';
      }
      return;
    }
    if (!st) {
      src.textContent = 'Connecting';
      src.className = 'pill is-warn';
      note.textContent = err || 'Waiting for the bot…';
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

    src.textContent = 'OANDA practice · real prices';
    src.className = 'pill ' + (st.lastError ? 'is-warn' : 'is-on');
    const L = st.london || {};
    const hm = L.minutes != null ? `${String(Math.floor(L.minutes / 60)).padStart(2, '0')}:${String(L.minutes % 60).padStart(2, '0')}` : '';
    note.textContent = st.lastError ? `OANDA problem: ${st.lastError}. Retrying every minute.` : `London time ${hm}. Orders fill at OANDA's real prices on a practice account. No real money.`;

    const a = st.account || {};
    $('fxState').textContent = st.running ? 'On' : 'Paused';
    $('fxState').className = 'pill ' + (st.running ? 'is-on' : '');
    $('fxToggle').textContent = st.running ? 'Pause new trades' : 'Resume';
    $('fxNav').textContent = a.nav ? f.usd(a.nav) : '—';
    const day = a.nav && a.dayStart ? a.nav - a.dayStart : null;
    $('fxDay').textContent = day == null ? 'Practice account value' : `${f.signed(day)} today (London day)${day / a.dayStart <= -st.rules.dailyLossPct ? ' · daily limit hit, no new trades today' : ''}`;
    $('fxDay').className = 'fine num ' + (day == null ? '' : day >= 0 ? 'up' : 'down');

    const S = st.stats;
    const openBy = (k) => st.open.filter((p) => p.strat === k).length;
    $('fxScore').innerHTML = scoreCard('Trend pullback', S.trend, openBy('trend')) + scoreCard('London breakout', S.london, openBy('london')) + scoreCard('All', S.all, st.open.length);

    CM.lineChart($('fxChart'), st.equity, {
      color: '#7ee787', yFmt: (y) => f.usd0(y), xFmt: (x) => new Date(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      empty: 'Account value is recorded every 15 minutes once the bot connects.',
    });

    $('fxOpenN').textContent = `${st.open.length} of ${st.rules.maxOpen}`;
    $('fxOpen').innerHTML = st.open.length
      ? `<table class="tbl"><thead><tr><th>Trade</th><th class="r">Units</th><th class="r">Entry</th><th class="r">Stop / target</th><th class="r">At risk</th><th class="r">P/L</th></tr></thead><tbody>${st.open
          .map((p) => `<tr><td><b>${esc(nice(p.pair))}</b> ${p.side} <span class="tag">${NAME[p.strat]}</span></td><td class="r num">${Number(p.units).toLocaleString('en-US')}</td>
            <td class="r num">${px(p.pair, p.entry)}</td><td class="r num">${px(p.pair, p.stop)} / ${px(p.pair, p.target)}</td><td class="r num">${f.usd0(p.riskUsd)}</td>
            <td class="r num ${p.unrealized == null ? '' : p.unrealized >= 0 ? 'up' : 'down'}">${p.unrealized == null ? '—' : f.signed(p.unrealized)}</td></tr>`)
          .join('')}</tbody></table>`
      : '<p class="empty">No trades open. It checks every pair each time a candle finishes while the market is open.</p>';

    $('fxSignals').innerHTML = `<thead><tr><th>Time</th><th>Pair</th><th>Strategy</th><th>Decision</th></tr></thead><tbody>${
      st.signals
        .filter((g) => g.decision !== 'wait' || $('fxShowWait').checked)
        .slice(0, 25)
        .map((g) => `<tr><td class="num">${when(g.t)}</td><td><b>${esc(nice(g.pair))}</b></td><td>${NAME[g.strat]}</td><td>${g.decision === 'trade' ? `<span class="tag up">${g.side === 'buy' ? 'bought' : 'sold'}</span> ` : g.decision === 'skip' ? '<span class="tag down">skipped</span> ' : ''}<span class="fine">${esc(g.reason || '')}</span></td></tr>`)
        .join('') || '<tr><td colspan="4" class="empty">Setups land here: trades taken, setups skipped and why.</td></tr>'
    }</tbody>`;

    $('fxClosed').innerHTML = `<thead><tr><th>Closed</th><th>Trade</th><th>Exit</th><th class="r">R</th><th class="r">P/L</th></tr></thead><tbody>${
      st.closed
        .slice(0, 20)
        .map((p) => `<tr><td class="num">${when(p.closedAt)}</td><td><b>${esc(nice(p.pair))}</b> ${p.side} <span class="tag">${NAME[p.strat]}</span></td><td><span class="fine">${esc(p.exitWhy || '')}</span></td>
          <td class="r num">${p.rMult == null ? '—' : p.rMult.toFixed(2)}</td><td class="r num ${p.pnl >= 0 ? 'up' : 'down'}">${f.signed(p.pnl)}</td></tr>`)
        .join('') || '<tr><td colspan="5" class="empty">Closed trades land here.</td></tr>'
    }</tbody>`;

    $('fxThoughts').innerHTML = st.thoughts
      .slice(-12)
      .reverse()
      .map((t) => `<li><time class="num">${when(t.t)}</time><span>${esc(t.msg)}</span></li>`)
      .join('');
    $('fxRules').innerHTML = rulesCard(st.rules);
  }

  function build() {
    $('fxBody').dataset.setup = '';
    $('fxBody').innerHTML = `
      <div class="grid" id="fxGrid">
        <article class="card s4">
          <header class="card-h"><h3>Practice account</h3><span class="pills"><span class="pill" id="fxState"></span><span class="pill">Paper</span></span></header>
          <p class="big num" id="fxNav"></p>
          <p class="fine num" id="fxDay"></p>
          <div class="row">
            <button class="btn primary" id="fxToggle" type="button"></button>
            <button class="btn" id="fxReset" type="button">Reset record</button>
          </div>
          <p class="confirm" id="fxConfirm" hidden>This clears Jarvis's record of trades. Trades already open on OANDA keep their stops and targets.
            <button class="link danger" id="fxYes" type="button">Reset record</button>
            <button class="link" id="fxNo" type="button">Keep it</button></p>
        </article>
        <article class="card s8"><header class="card-h"><h3>Strategies</h3><span class="fine">${GOAL} trades each before judging any</span></header><div class="mini-row" id="fxScore"></div></article>
        <article class="card s12"><header class="card-h"><h3>Open trades</h3><span class="fine num" id="fxOpenN"></span></header><div class="tbl-wrap" id="fxOpen"></div></article>
        <article class="card s7"><header class="card-h"><h3>Setups</h3><label class="fine"><input type="checkbox" id="fxShowWait"> show waiting</label></header><div class="tbl-wrap"><table class="tbl" id="fxSignals"></table></div></article>
        <article class="card s5"><header class="card-h"><h3>Closed trades</h3></header><div class="tbl-wrap"><table class="tbl" id="fxClosed"></table></div></article>
        <article class="card s8"><header class="card-h"><h3>Practice account value</h3></header><canvas class="chart" id="fxChart" style="height:180px"></canvas></article>
        <article class="card s4"><header class="card-h"><h3>What it's thinking</h3></header><ol class="thoughts" id="fxThoughts"></ol></article>
        <div class="s12" id="fxRules"></div>
      </div>`;
    $('fxToggle').addEventListener('click', () => post('/api/fx/running', { running: !(st && st.running) }));
    $('fxShowWait').addEventListener('change', render);
    $('fxReset').addEventListener('click', () => ($('fxConfirm').hidden = false));
    $('fxNo').addEventListener('click', () => ($('fxConfirm').hidden = true));
    $('fxYes').addEventListener('click', () => {
      $('fxConfirm').hidden = true;
      post('/api/fx/reset');
    });
  }

  CM.panels['fx-bot'] = {
    eyebrow: 'Dashboard · OANDA practice account',
    sub: 'The 7 major currency pairs. Trend pullbacks on the 1-hour chart and London breakouts of the Asian range, scored separately.',
    status: () => {
      if (!SERVER) return 'needs server';
      if (!st) return 'connecting';
      if (!st.configured) return 'not connected';
      return `${st.open ? st.open.length : 0} open · ${st.account && st.account.nav ? f.usd0(st.account.nav) : 'paper'}`;
    },
    summary: () => {
      if (!SERVER || !st) return 'The forex bot runs on the Jarvis server with an OANDA practice account.';
      if (!st.configured) return 'The forex bot is not connected yet. It needs an OANDA practice token and account ID.';
      const S = st.stats;
      const line = (n, s) => `${n}: ${s.n} trades, net ${f.signed(s.net)}${s.n ? `, ${pct(s.winRate)} wins` : ''}`;
      return `Forex bot ${st.running ? 'is running' : 'is paused'} with ${st.open.length} trades open. ${line('Trend pullback', S.trend)}. ${line('London breakout', S.london)}.`;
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
