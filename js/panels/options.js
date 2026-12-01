/*
 * Options Bot: put credit spreads on SPY and QQQ, on an Alpaca paper account.
 * The bot runs on the Jarvis server. This panel shows its account, spreads, record, and how its
 * real win rate compares with the odds the market priced in when each spread was opened.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const SERVER = !!(CM.server && CM.server.options);
  const GATE = { trades: 30, pf: 1.3, calib: 0.1 };
  let root = null;
  let st = null;
  let err = '';

  async function pull() {
    try {
      const r = await fetch('/api/options', { cache: 'no-store' });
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
  const pctOf = (x) => (x == null ? '—' : Math.round(x * 100) + '%');
  const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  const short = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  function gate(s) {
    const pf = s.gl > 0 ? s.gw / s.gl : s.gw > 0 ? Infinity : 0;
    const gap = s.expectedWinRate != null && s.actualWinRate != null ? s.actualWinRate - s.expectedWinRate : null;
    return [
      { label: `${GATE.trades} closed spreads`, pass: s.n >= GATE.trades, val: `${Math.min(s.n, GATE.trades)} / ${GATE.trades}` },
      { label: 'Profitable overall', pass: s.net > 0, val: f.signed(s.net) },
      { label: `Profit factor at least ${GATE.pf}`, pass: pf >= GATE.pf, val: pf === Infinity ? '∞' : pf.toFixed(2) },
      { label: 'Win rate within 10 points of the odds', pass: gap != null && gap >= -GATE.calib, val: gap == null ? '—' : `${gap >= 0 ? '+' : ''}${Math.round(gap * 100)} pts` },
    ];
  }

  function setupView(message) {
    $('opBody').innerHTML = `
      <article class="card setup">
        <header class="card-h"><h3>Connect an Alpaca paper account</h3></header>
        ${message ? `<p class="callout">${CM.esc(message)}</p>` : ''}
        <ol class="steps-list">
          <li>Make a free account at <a href="https://alpaca.markets" target="_blank" rel="noopener">alpaca.markets</a>. Switch to the <b>Paper</b> account in the dashboard.</li>
          <li>In the paper account, make sure options trading is on at <b>level 3</b> (needed for spreads). Set the paper balance you want to test with, for example $5,000.</li>
          <li>Generate paper API keys and add them to the <code>.env</code> file next to Jarvis:
            <pre class="code">ALPACA_API_KEY_ID=your-paper-key-id
ALPACA_API_SECRET_KEY=your-paper-secret</pre></li>
          <li>Restart Jarvis (<code>npm start</code>). The bot starts trading at the next market open.</li>
        </ol>
        <p class="fine">Jarvis refuses to run this bot against a live account: it only talks to <code>paper-api.alpaca.markets</code>.</p>
      </article>
      ${rulesCard(null)}`;
  }

  function rulesCard(r) {
    r = r || { symbols: ['SPY', 'QQQ'], qty: 1, maxOpen: 4, dteMin: 30, dteMax: 45, delta: 0.2, width: 5, minCreditPct: 0.2, takeProfit: 0.5, stopMult: 2, exitDte: 21, maxLegSpread: 0.15 };
    const rows = [
      ['Trade', `Put credit spreads on ${r.symbols.join(', ')}`],
      ['Expiration', `${r.dteMin}–${r.dteMax} days out`],
      ['Short put', `nearest ${r.delta.toFixed(2)} delta`],
      ['Long put', `$${r.width} lower`],
      ['Minimum credit', `${Math.round(r.minCreditPct * 100)}% of width ($${(r.width * r.minCreditPct).toFixed(2)})`],
      ['Liquidity', `each leg's bid/ask within $${r.maxLegSpread.toFixed(2)}`],
      ['Take profit', `at ${Math.round(r.takeProfit * 100)}% of the credit`, 'up'],
      ['Stop', `when closing costs ${r.stopMult}× the credit`, 'down'],
      ['Time exit', `${r.exitDte} days to expiration`],
      ['Size', `${r.qty} contract, up to ${r.maxOpen} open, one new per symbol per day`],
      ['Entry hours', '10:00–3:30 ET'],
    ];
    return `<article class="card"><header class="card-h"><h3>Rules it follows</h3></header><dl class="kv">${rows
      .map(([k, v, c]) => `<div><dt>${k}</dt><dd class="num ${c || ''}">${CM.esc(v)}</dd></div>`)
      .join('')}</dl></article>`;
  }

  function render() {
    if (!root) return;
    const src = $('opSrc');
    const note = $('opSrcNote');
    if (!SERVER) {
      src.textContent = 'Needs the Jarvis server';
      src.className = 'pill is-warn';
      note.textContent = 'This bot places paper orders through Alpaca, so it runs on the Jarvis server on your computer. Start it with npm start and open Jarvis from there.';
      if (!$('opBody').dataset.setup) {
        setupView('');
        $('opBody').dataset.setup = '1';
      }
      return;
    }
    if (!st) {
      src.textContent = 'Connecting';
      src.className = 'pill is-warn';
      note.textContent = err || 'Waiting for the options bot…';
      return;
    }
    if (!st.configured) {
      src.textContent = 'Not connected';
      src.className = 'pill is-warn';
      note.textContent = 'Add your Alpaca paper keys to start.';
      if (!$('opBody').dataset.setup) {
        setupView(st.error || '');
        $('opBody').dataset.setup = '1';
      }
      return;
    }
    if (st.error) {
      src.textContent = 'Starting';
      src.className = 'pill is-warn';
      note.textContent = 'The options bot is starting up…';
      return;
    }
    if (!$('opGrid')) build();

    const m = st.market;
    src.textContent = 'Alpaca paper · real quotes';
    src.className = 'pill ' + (st.lastError ? 'is-warn' : 'is-on');
    note.textContent = st.lastError
      ? `Alpaca problem: ${st.lastError}. Retrying every minute.`
      : `${m ? (m.isOpen ? `Market open until ${when(m.nextClose)}.` : `Market closed. Opens ${when(m.nextOpen)}.`) : ''} Orders fill against real quotes on Alpaca's paper account (${st.feed === 'opra' ? 'OPRA data' : 'free indicative data'}). No real money.`;

    const a = st.account || {};
    const state = $('opState');
    state.textContent = st.running ? 'On' : 'Paused';
    state.className = 'pill ' + (st.running ? 'is-on' : '');
    $('opToggle').textContent = st.running ? 'Pause new spreads' : 'Resume';
    $('opEquity').textContent = a.equity ? f.usd(a.equity) : '—';
    const day = a.equity && a.lastEquity ? a.equity - a.lastEquity : null;
    const dc = $('opDay');
    dc.textContent = day == null ? 'Paper account equity' : `${f.signed(day)} today · options buying power ${f.usd0(a.optionsBuyingPower || 0)}`;
    dc.className = 'fine num ' + (day == null ? '' : day >= 0 ? 'up' : 'down');
    $('opLevel').textContent = a.optionsLevel != null ? `Options level ${a.optionsLevel}` : '';

    const s = st.stats;
    const pf = s.gl > 0 ? (s.gw / s.gl).toFixed(2) : s.gw > 0 ? '∞' : '—';
    const losses = s.n - s.wins;
    $('opRecord').innerHTML = [
      ['Closed spreads', s.n],
      ['Win rate', pctOf(s.actualWinRate)],
      ['Average win', s.wins ? f.signed(s.gw / s.wins) : '—'],
      ['Average loss', losses ? f.signed(-s.gl / losses) : '—'],
      ['Profit factor', pf],
      ['Net P/L', f.signed(s.net)],
      ['Worst drawdown', s.n ? f.usd(s.maxDrawdown) : '—'],
    ]
      .map(([k, x]) => `<div><dt>${k}</dt><dd class="num">${x}</dd></div>`)
      .join('');

    const g = gate(s);
    const passed = g.every((x) => x.pass);
    const gp = $('opGatePill');
    gp.textContent = passed ? 'Ready' : `${g.filter((x) => x.pass).length} of ${g.length} met`;
    gp.className = 'pill ' + (passed ? 'is-on' : 'is-warn');
    $('opGate').innerHTML = g.map((x) => `<li class="${x.pass ? 'pass' : ''}"><span class="tick" aria-hidden="true">${x.pass ? '✓' : '○'}</span><span>${x.label}</span><span class="num">${x.val}</span></li>`).join('');

    // Accuracy: the market's odds at entry vs what happened.
    $('opAcc').innerHTML = [
      ['Odds at entry', pctOf(s.expectedWinRate), 'average chance the short put expires worthless'],
      ['Actual win rate', pctOf(s.actualWinRate), `${s.wins} of ${s.n} closed for a profit`],
      ['Average credit', s.avgCredit == null ? '—' : f.usd(s.avgCredit), 'collected per spread'],
      ['Average result', s.avgPnl == null ? '—' : f.signed(s.avgPnl), 'per closed spread'],
    ]
      .map(([k, x, n]) => `<div class="mini"><span class="eyebrow">${k}</span><b class="num">${x}</b><span class="fine">${n}</span></div>`)
      .join('');
    $('opAccNote').textContent = s.n
      ? 'Taking profit at 50% usually makes the actual win rate beat the odds. If it falls well below, the entries or stops need work.'
      : 'Fills in as spreads close. Each spread lasts days to weeks, so this builds slowly.';

    CM.lineChart($('opChart'), st.equity, {
      color: '#b48cff', yFmt: (y) => f.usd0(y), xFmt: (x) => new Date(x).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      empty: 'Account equity is recorded every 15 minutes once the bot connects.',
    });

    $('opOpenN').textContent = `${st.open.length} of ${st.rules.maxOpen}`;
    $('opOpen').innerHTML = st.open.length
      ? `<table class="tbl"><thead><tr><th>Spread</th><th>Exp</th><th class="r">Credit</th><th class="r">To close</th><th class="r">P/L</th><th class="r">Short Δ</th><th>Status</th></tr></thead><tbody>${st.open
          .map(
            (x) => `<tr><td><b>${x.underlying}</b> ${x.shortK}/${x.longK}P</td><td class="num">${short(x.exp)} · ${x.dte}d</td><td class="r num">$${(x.credit || 0).toFixed(2)}</td>
            <td class="r num">${x.mark == null ? '—' : '$' + x.mark.toFixed(2)}</td><td class="r num ${x.pnl == null ? '' : x.pnl >= 0 ? 'up' : 'down'}">${x.pnl == null ? '—' : f.signed(x.pnl)}</td>
            <td class="r num">${x.deltaNow != null ? x.deltaNow.toFixed(2) : x.deltaAtEntry != null ? x.deltaAtEntry.toFixed(2) : '—'}</td><td><span class="tag ${x.status === 'open' ? '' : 'up'}">${x.status}</span></td></tr>`
          )
          .join('')}</tbody></table>`
      : `<p class="empty">No spreads open. It looks for entries between 10:00 and 3:30 ET on market days.</p>`;

    $('opClosed').innerHTML = `<thead><tr><th>Closed</th><th>Spread</th><th>Exit</th><th class="r">Odds at entry</th><th class="r">P/L</th></tr></thead><tbody>${
      st.closed
        .slice()
        .reverse()
        .slice(0, 15)
        .map(
          (x) =>
            `<tr><td class="num">${x.closedAt ? new Date(x.closedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}</td><td><b>${x.underlying}</b> ${x.shortK}/${x.longK}P · ${short(x.exp)}</td>
            <td><span class="tag ${x.why === 'take profit' ? 'up' : x.why === 'stop loss' ? 'down' : ''}">${CM.esc(x.why || '')}</span></td><td class="r num">${pctOf(x.pop)}</td>
            <td class="r num ${x.pnl >= 0 ? 'up' : 'down'}">${f.signed(x.pnl)}</td></tr>`
        )
        .join('') || '<tr><td colspan="5" class="empty">Closed spreads land here.</td></tr>'
    }</tbody>`;

    $('opThoughts').innerHTML = st.thoughts
      .slice(-10)
      .reverse()
      .map((t) => `<li><time class="num">${new Date(t.t).toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time><span>${CM.esc(t.msg)}</span></li>`)
      .join('');
    $('opRules').innerHTML = rulesCard(st.rules);
  }

  function build() {
    $('opBody').dataset.setup = '';
    $('opBody').innerHTML = `
      <div class="grid" id="opGrid">
        <article class="card s4">
          <header class="card-h"><h3>Paper account</h3><span class="pills"><span class="pill" id="opState"></span><span class="pill">Paper</span></span></header>
          <p class="big num" id="opEquity"></p>
          <p class="fine num" id="opDay"></p>
          <p class="fine" id="opLevel"></p>
          <div class="row">
            <button class="btn primary" id="opToggle" type="button"></button>
            <button class="btn" id="opReset" type="button">Reset record</button>
          </div>
          <p class="confirm" id="opConfirm" hidden>This clears Jarvis's record of spreads. Positions already open in Alpaca stay open.
            <button class="link danger" id="opYes" type="button">Reset record</button>
            <button class="link" id="opNo" type="button">Keep it</button></p>
        </article>
        <article class="card s4"><header class="card-h"><h3>Record</h3></header><dl class="kv" id="opRecord"></dl></article>
        <article class="card s4"><header class="card-h"><h3>Live trading gate</h3><span class="pill" id="opGatePill"></span></header>
          <ul class="gate" id="opGate"></ul><p class="fine">Real money stays off until every check passes.</p></article>
        <article class="card s12"><header class="card-h"><h3>How accurate is it?</h3><span class="fine">The market's odds at entry vs what actually happened</span></header>
          <div class="mini-row" id="opAcc"></div><p class="fine" id="opAccNote"></p></article>
        <article class="card s12"><header class="card-h"><h3>Spreads</h3><span class="fine num" id="opOpenN"></span></header><div class="tbl-wrap" id="opOpen"></div></article>
        <article class="card s8"><header class="card-h"><h3>Paper account equity</h3><span class="fine">Every 15 minutes</span></header>
          <canvas class="chart" id="opChart" style="height:200px"></canvas></article>
        <div class="s4" id="opRules"></div>
        <article class="card s7"><header class="card-h"><h3>Closed spreads</h3></header><div class="tbl-wrap"><table class="tbl" id="opClosed"></table></div></article>
        <article class="card s5"><header class="card-h"><h3>What it's thinking</h3></header><ol class="thoughts" id="opThoughts"></ol></article>
      </div>`;
    $('opToggle').addEventListener('click', () => post('/api/options/running', { running: !(st && st.running) }));
    $('opReset').addEventListener('click', () => ($('opConfirm').hidden = false));
    $('opNo').addEventListener('click', () => ($('opConfirm').hidden = true));
    $('opYes').addEventListener('click', () => {
      $('opConfirm').hidden = true;
      post('/api/options/reset');
    });
  }

  CM.panels['options-bot'] = {
    eyebrow: 'Dashboard · Alpaca paper account',
    sub: 'Put credit spreads on SPY and QQQ with paper money, filled against real option quotes. Separate from the coin bot.',
    status: () => {
      if (!SERVER) return 'needs server';
      if (!st) return 'connecting';
      if (!st.configured) return 'not connected';
      return `${st.open ? st.open.length : 0} open · ${st.account && st.account.equity ? f.usd0(st.account.equity) : 'paper'}`;
    },
    summary: () => {
      if (!SERVER || !st) return 'The options bot runs on the Jarvis server with an Alpaca paper account.';
      if (!st.configured) return 'The options bot is not connected yet. Add Alpaca paper keys to the .env file.';
      const s = st.stats;
      return `Options bot ${st.running ? 'is running' : 'is paused'} with ${st.open.length} spreads open. ${s.n} closed, net ${f.signed(s.net)}${s.n ? `, win rate ${pctOf(s.actualWinRate)} against ${pctOf(s.expectedWinRate)} odds at entry` : ''}. Paper account ${st.account && st.account.equity ? f.usd0(st.account.equity) : 'not loaded'}.`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `<div class="src-row"><span class="pill" id="opSrc"></span><span class="fine" id="opSrcNote"></span></div><div id="opBody"></div>`;
      render();
      if (SERVER) pull();
    },
    unmount() {
      root = null;
    },
    resize: render,
  };
})();
