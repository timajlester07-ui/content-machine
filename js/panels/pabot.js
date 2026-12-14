/*
 * Price Action Bot: calls and puts on chart structure, on its own Alpaca paper account.
 * Two strategies (Swing and Day) run side by side and are scored separately.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const SERVER = !!(CM.server && CM.server.pa);
  const GOAL = 30; // trades per strategy before judging it
  let root = null;
  let st = null;
  let err = '';

  async function pull() {
    try {
      const r = await fetch('/api/pa', { cache: 'no-store' });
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
  const px = (x) => (x == null ? '—' : x.toFixed(2));
  const NAME = { swing: 'Swing', day: 'Day', orb: 'Opening range' };

  function setupView(message) {
    $('paBody').innerHTML = `
      <article class="card setup">
        <header class="card-h"><h3>Give it its own Alpaca paper account</h3></header>
        ${message ? `<p class="callout">${esc(message)}</p>` : ''}
        <ol class="steps-list">
          <li>Sign in at <a href="https://app.alpaca.markets" target="_blank" rel="noopener">app.alpaca.markets</a>. Open the account menu at the top left and choose <b>Open New Paper Account</b>.</li>
          <li>Set its balance to <b>$25,000</b>, so the 3-day-trades-a-week rule doesn't apply.</li>
          <li>On that new paper account's home page, generate API keys. Add them to the server's settings:
            <pre class="code">PA_ALPACA_API_KEY_ID=new-paper-key-id
PA_ALPACA_API_SECRET_KEY=new-paper-secret</pre></li>
          <li>Restart Jarvis. It starts at the next market open.</li>
        </ol>
        <p class="fine">It only talks to <code>paper-api.alpaca.markets</code> and refuses a live account.</p>
      </article>
      ${rulesCard(null)}`;
  }

  function rulesCard(r) {
    r = r || { symbols: ['SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META', 'GOOGL', 'AMD', 'NFLX', 'JPM'], riskPct: 0.01, maxOpen: 4, dailyLossPct: 0.03, delta: 0.6, rr: 2, earningsDays: 5, swing: { dteMin: 14, dteMax: 30, maxHoldDays: 5 }, day: { dteMin: 1, dteMax: 9 } };
    const rows = [
      ['Symbols', r.symbols.join(', ')],
      ['Swing', `trend: daily · zones: 4-hour · entry: 1-hour · options ${r.swing.dteMin}–${r.swing.dteMax} days out · up to ${r.swing.maxHoldDays} days`],
      ['Day', `trend: 1-hour · zones: 15-min · entry: 5-min · options ${r.day.dteMin}–${r.day.dteMax} days out · entries 9:45–3:00, out by 3:30`],
      ...(r.orb ? [['Opening range', `${r.orb.on === false ? 'PAUSED (Dec 9; set PA_ORB_ON=1 to resume). ' : ''}${r.orb.symbols.join(', ')}: range = first 15 minutes (9:30-9:45); a 5-minute candle closes outside it; wait for price to come back to the broken edge and hold (no chasing); stop just past the edge; target ${r.orb.rr}x the risk; one per symbol per day; entries 9:45-12:00, out by 3:30`]] : []),
      ['Trend', 'two rising swing highs and lows (calls), or two falling (puts)'],
      ['Zone', "the candle that started a break of the last swing; dies if price closes through it; first return only"],
      ['Entry', 'price returns to the zone, then a candle closes back out of it and past the one before'],
      ['Stop', 'just past the zone, on the stock price', 'down'],
      ['Target', `${r.rr}× the risk, on the stock price`, 'up'],
      ['Backup stop', 'option loses half its value', 'down'],
      ['Contract', `delta about ${r.delta.toFixed(2)} (slightly in the money)`],
      ['Size', `${Math.round(r.riskPct * 100)}% of the account at risk per trade, ${r.maxOpen} open at most, one per symbol`],
      ['Daily limit', `no new trades after a ${Math.round(r.dailyLossPct * 100)}% down day`],
      ['Earnings', `no swing trades within ${r.earningsDays} trading days of a report; open ones close the day before`],
    ];
    return `<article class="card"><header class="card-h"><h3>Rules it follows</h3></header><dl class="kv">${rows
      .map(([k, v, c]) => `<div><dt>${k}</dt><dd class="${c || ''}">${esc(v)}</dd></div>`)
      .join('')}</dl></article>`;
  }

  function scoreCard(name, s, open) {
    const pf = s.pf === Infinity ? '∞' : s.n ? s.pf.toFixed(2) : '—';
    const verdict = s.n < GOAL ? `${s.n} of ${GOAL} trades before judging it` : s.net > 0 && s.pf >= 1.3 ? 'working so far' : 'not working';
    return `<div class="mini"><span class="eyebrow">${name}</span><b class="num ${s.net >= 0 ? 'up' : 'down'}">${s.n ? f.signed(s.net) : '$0'}</b>
      <span class="fine">${s.n} trades · ${pct(s.winRate)} wins · avg ${s.avgR == null ? '—' : s.avgR.toFixed(2) + 'R'} · profit factor ${pf} · ${open} open</span>
      <span class="fine">${esc(verdict)}</span></div>`;
  }

  function render() {
    if (!root) return;
    const src = $('paSrc');
    const note = $('paSrcNote');
    if (!SERVER) {
      src.textContent = 'Needs the Jarvis server';
      src.className = 'pill is-warn';
      note.textContent = 'This bot places paper orders through Alpaca, so it runs on the Jarvis server.';
      if (!$('paBody').dataset.setup) {
        setupView('');
        $('paBody').dataset.setup = '1';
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
      note.textContent = 'Add the new paper account keys to start.';
      if (!$('paBody').dataset.setup) {
        setupView(st.error || '');
        $('paBody').dataset.setup = '1';
      }
      return;
    }
    if (st.error) {
      src.textContent = 'Starting';
      src.className = 'pill is-warn';
      note.textContent = 'Starting up…';
      return;
    }
    if (!$('paGrid')) build();

    const m = st.market;
    src.textContent = 'Alpaca paper · real quotes';
    src.className = 'pill ' + (st.lastError ? 'is-warn' : 'is-on');
    const nextOpen = m && m.nextOpen ? new Date(m.nextOpen).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    note.textContent = st.lastError ? `Alpaca problem: ${st.lastError}. Retrying every minute.` : `${m ? (m.isOpen ? 'Market open.' : `Market closed. Opens ${nextOpen}.`) : ''} Orders fill against real quotes on its own paper account. No real money.`;

    const a = st.account || {};
    $('paState').textContent = st.running ? 'On' : 'Paused';
    $('paState').className = 'pill ' + (st.running ? 'is-on' : '');
    $('paToggle').textContent = st.running ? 'Pause new trades' : 'Resume';
    $('paEquity').textContent = a.equity ? f.usd(a.equity) : '—';
    const day = a.equity && a.lastEquity ? a.equity - a.lastEquity : null;
    $('paDay').textContent = day == null ? 'Paper account equity' : `${f.signed(day)} today${a.lastEquity && day / a.lastEquity <= -st.rules.dailyLossPct ? ' · daily limit hit, no new trades today' : ''}`;
    $('paDay').className = 'fine num ' + (day == null ? '' : day >= 0 ? 'up' : 'down');

    const S = st.stats;
    const openBy = (k) => st.open.filter((p) => p.strat === k).length;
    $('paScore').innerHTML = scoreCard('Swing', S.swing, openBy('swing')) + scoreCard('Day', S.day, openBy('day')) + (S.orb ? scoreCard('Opening range', S.orb, openBy('orb')) : '') + scoreCard('All', S.all, st.open.length);

    CM.lineChart($('paChart'), st.equity, {
      color: '#4fc3ff', yFmt: (y) => f.usd0(y), xFmt: (x) => new Date(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      empty: 'Account equity is recorded every 15 minutes once the bot connects.',
    });

    $('paOpenN').textContent = `${st.open.length} of ${st.rules.maxOpen}`;
    $('paOpen').innerHTML = st.open.length
      ? `<table class="tbl"><thead><tr><th>Trade</th><th>Contract</th><th class="r">Stock: entry → now</th><th class="r">Stop / target</th><th class="r">Option</th><th class="r">P/L</th></tr></thead><tbody>${st.open
          .map((p) => `<tr><td><b>${esc(p.sym)}</b> ${p.side} <span class="tag">${NAME[p.strat]}</span>${p.status !== 'open' ? ` <span class="tag">${p.status}</span>` : ''}</td><td class="num">${p.qty} × ${p.strike} · ${esc(p.exp)}</td>
            <td class="r num">${px(p.stockEntry)} → ${px(p.stockNow)}</td><td class="r num">${px(p.stop)} / ${px(p.target)}</td>
            <td class="r num">${p.optEntry ? '$' + p.optEntry.toFixed(2) : '—'} → ${p.optMark ? '$' + p.optMark.toFixed(2) : '—'}</td><td class="r num ${p.pnl == null ? '' : p.pnl >= 0 ? 'up' : 'down'}">${p.pnl == null ? '—' : f.signed(p.pnl)}</td></tr>`)
          .join('')}</tbody></table>`
      : '<p class="empty">No trades open. It checks every symbol each time a candle finishes, during market hours.</p>';

    $('paSignals').innerHTML = `<thead><tr><th>Time</th><th>Symbol</th><th>Strategy</th><th>Trend</th><th>Decision</th></tr></thead><tbody>${
      st.signals
        .filter((g) => g.decision !== 'wait' || $('paShowWait').checked)
        .slice(0, 25)
        .map((g) => `<tr><td class="num">${when(g.t)}</td><td><b>${esc(g.sym)}</b></td><td>${NAME[g.strat]}</td><td>${g.trend || ''}</td><td>${g.decision === 'buy' ? `<span class="tag up">bought ${g.side}</span> ` : g.decision === 'skip' ? '<span class="tag down">skipped</span> ' : ''}<span class="fine">${esc(g.reason || '')}</span></td></tr>`)
        .join('') || '<tr><td colspan="5" class="empty">Setups land here: trades taken, setups skipped and why.</td></tr>'
    }</tbody>`;

    $('paClosed').innerHTML = `<thead><tr><th>Closed</th><th>Trade</th><th>Exit</th><th class="r">R</th><th class="r">P/L</th></tr></thead><tbody>${
      st.closed
        .slice(0, 20)
        .map((p) => `<tr><td class="num">${when(p.closedAt)}</td><td><b>${esc(p.sym)}</b> ${p.side} <span class="tag">${NAME[p.strat]}</span></td><td><span class="fine">${esc((p.exitWhy || '').replace(/ \(.*\)$/, ''))}</span></td>
          <td class="r num">${p.rMult == null ? '—' : p.rMult.toFixed(2)}</td><td class="r num ${p.pnl >= 0 ? 'up' : 'down'}">${f.signed(p.pnl)} <small>${p.pct == null ? '' : f.pct(p.pct)}</small></td></tr>`)
        .join('') || '<tr><td colspan="5" class="empty">Closed trades land here.</td></tr>'
    }</tbody>`;

    const E = st.earnings;
    $('paEarn').innerHTML = !E.ok
      ? `<p class="callout">Couldn't load earnings dates${E.error ? ` (${esc(E.error)})` : ''}. Swing trades on single stocks are blocked until it can.</p>`
      : Object.keys(E.dates).length
        ? `<dl class="kv">${Object.entries(E.dates).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="num">${esc(v.date)}${v.time === 'time-after-hours' ? ' · after close' : v.time === 'time-pre-market' ? ' · before open' : ''}</dd></div>`).join('')}</dl>`
        : '<p class="fine">No reports from its stocks in the next two weeks.</p>';

    $('paThoughts').innerHTML = st.thoughts
      .slice(-12)
      .reverse()
      .map((t) => `<li><time class="num">${when(t.t)}</time><span>${esc(t.msg)}</span></li>`)
      .join('');
    $('paRules').innerHTML = rulesCard(st.rules);
  }

  function build() {
    $('paBody').dataset.setup = '';
    $('paBody').innerHTML = `
      <div class="grid" id="paGrid">
        <article class="card s4">
          <header class="card-h"><h3>Paper account</h3><span class="pills"><span class="pill" id="paState"></span><span class="pill">Paper</span></span></header>
          <p class="big num" id="paEquity"></p>
          <p class="fine num" id="paDay"></p>
          <div class="row">
            <button class="btn primary" id="paToggle" type="button"></button>
            <button class="btn" id="paReset" type="button">Reset record</button>
          </div>
          <p class="confirm" id="paConfirm" hidden>This clears Jarvis's record of trades. Positions already open in Alpaca stay open.
            <button class="link danger" id="paYes" type="button">Reset record</button>
            <button class="link" id="paNo" type="button">Keep it</button></p>
        </article>
        <article class="card s8"><header class="card-h"><h3>Strategies</h3><span class="fine">${GOAL} trades each before judging any</span></header><div class="mini-row" id="paScore"></div></article>
        <article class="card s12"><header class="card-h"><h3>Open trades</h3><span class="fine num" id="paOpenN"></span></header><div class="tbl-wrap" id="paOpen"></div></article>
        <article class="card s7"><header class="card-h"><h3>Setups</h3><label class="fine"><input type="checkbox" id="paShowWait"> show waiting</label></header><div class="tbl-wrap"><table class="tbl" id="paSignals"></table></div></article>
        <article class="card s5"><header class="card-h"><h3>Closed trades</h3></header><div class="tbl-wrap"><table class="tbl" id="paClosed"></table></div></article>
        <article class="card s8"><header class="card-h"><h3>Paper account equity</h3></header><canvas class="chart" id="paChart" style="height:180px"></canvas></article>
        <article class="card s4"><header class="card-h"><h3>Earnings coming up</h3></header><div id="paEarn"></div></article>
        <article class="card s6"><header class="card-h"><h3>What it's thinking</h3></header><ol class="thoughts" id="paThoughts"></ol></article>
        <div class="s6" id="paRules"></div>
      </div>`;
    $('paToggle').addEventListener('click', () => post('/api/pa/running', { running: !(st && st.running) }));
    $('paShowWait').addEventListener('change', render);
    $('paReset').addEventListener('click', () => ($('paConfirm').hidden = false));
    $('paNo').addEventListener('click', () => ($('paConfirm').hidden = true));
    $('paYes').addEventListener('click', () => {
      $('paConfirm').hidden = true;
      post('/api/pa/reset');
    });
  }

  CM.panels['pa-bot'] = {
    eyebrow: 'Dashboard · Alpaca paper account',
    sub: 'Calls and puts on chart structure: trend, breaks of structure, supply and demand zones, and the opening range. Swing, day and opening-range trades scored separately.',
    status: () => {
      if (!SERVER) return 'needs server';
      if (!st) return 'connecting';
      if (!st.configured) return 'not connected';
      return `${st.open ? st.open.length : 0} open · ${st.account && st.account.equity ? f.usd0(st.account.equity) : 'paper'}`;
    },
    summary: () => {
      if (!SERVER || !st) return 'The price action bot runs on the Jarvis server with its own Alpaca paper account.';
      if (!st.configured) return 'The price action bot is not connected yet. It needs keys for its own Alpaca paper account.';
      const S = st.stats;
      const line = (n, s) => `${n}: ${s.n} trades, net ${f.signed(s.net)}${s.n ? `, ${pct(s.winRate)} wins` : ''}`;
      return `Price action bot ${st.running ? 'is running' : 'is paused'} with ${st.open.length} trades open. ${line('Swing', S.swing)}. ${line('Day', S.day)}.${S.orb ? ` ${line('Opening range', S.orb)}.` : ''}`;
    },
    waiting: () => [],
    health: () => {
      if (!SERVER) return { ok: false, text: 'Needs the Jarvis server' };
      if (!st) return err ? { ok: false, text: err } : { ok: null, text: 'Connecting' };
      if (!st.configured) return { ok: false, text: st.error || 'Not connected: needs its Alpaca paper keys' };
      return { ok: true, running: !!st.running, text: st.running ? 'Running' : 'Paused by you' };
    },
    mount(el) {
      root = el;
      el.innerHTML = `<div class="src-row"><span class="pill" id="paSrc"></span><span class="fine" id="paSrcNote"></span></div><div id="paBody"></div>`;
      render();
      if (SERVER) pull();
    },
    unmount() {
      root = null;
    },
    resize: render,
  };
})();
