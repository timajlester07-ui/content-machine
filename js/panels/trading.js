/* Trading Bots: one paper trader on a simulated fresh-coin feed, gated before real money. */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const KEY = 'trading';
  const RULES = { size: 25, maxOpen: 3, tp: 0.4, sl: -0.2, maxHold: 60, fee: 0.01, tickMs: 2000 };
  const GATE = { trades: 50, pf: 1.5, dd: 0.25 };
  const SYL = ['mo', 'th', 'za', 'pe', 'ki', 'lu', 'ra', 'bo', 'ni', 'xo', 'fu', 'gli', 'do', 'wa', 'ski', 'pu', 'mee', 'tor', 'bon', 'ka'];

  let root = null;
  let lastSave = 0;

  function fresh() {
    return { v: 1, running: true, start: 250, cash: 250, open: [], closed: [], stats: { n: 0, wins: 0, gw: 0, gl: 0 }, equity: [], thoughts: [], peak: 250, maxDD: 0, tick: 0 };
  }

  function load() {
    let s = CM.store.get(KEY, null);
    if (!s || s.v !== 1) {
      s = fresh();
      const now = Date.now();
      for (let i = 900; i > 0; i--) step(s, now - i * RULES.tickMs);
      CM.store.set(KEY, s);
    }
    return s;
  }

  const coin = () => '$' + (SYL[(Math.random() * SYL.length) | 0] + SYL[(Math.random() * SYL.length) | 0]).toUpperCase();
  const equityOf = (s) => s.cash + s.open.reduce((a, p) => a + p.size * (p.price / p.entry), 0);

  function think(s, t, msg) {
    s.thoughts.push({ t, msg });
    if (s.thoughts.length > 30) s.thoughts.shift();
  }

  function step(s, now) {
    for (const p of s.open) {
      let r = CM.gauss() * 0.045 + 0.0015;
      if (Math.random() < 0.025) r += Math.random() < 0.5 ? -0.22 : 0.28;
      p.price = Math.max(p.price * (1 + r), 1e-10);
      p.held++;
    }
    s.open = s.open.filter((p) => {
      const ch = p.price / p.entry - 1;
      const why = ch >= RULES.tp ? 'take profit' : ch <= RULES.sl ? 'stop loss' : p.held >= RULES.maxHold ? 'time stop' : null;
      if (!why) return true;
      const net = p.size * (p.price / p.entry) * (1 - RULES.fee);
      const pnl = net - p.size;
      s.cash += net;
      s.stats.n++;
      if (pnl > 0) {
        s.stats.wins++;
        s.stats.gw += pnl;
      } else s.stats.gl -= pnl;
      s.closed.push({ sym: p.sym, pnl, pct: pnl / p.size, why, held: p.held, t: now });
      if (s.closed.length > 60) s.closed.shift();
      think(s, now, `Sold ${p.sym} on ${why}: ${f.signed(pnl)}.`);
      return false;
    });
    if (Math.random() < 0.16) {
      const name = coin();
      if (Math.random() > 0.55) think(s, now, `Skipped ${name}. It failed the safety check.`);
      else if (s.open.length >= RULES.maxOpen) think(s, now, `${name} passed the safety check, but ${RULES.maxOpen} positions are already open.`);
      else if (s.cash < RULES.size) think(s, now, `${name} passed, but cash is under ${f.usd(RULES.size)}.`);
      else {
        const price = Math.random() * 0.002 + 0.00001;
        s.cash -= RULES.size;
        s.open.push({ sym: name, entry: price * (1 + RULES.fee), price, size: RULES.size, held: 0, t: now });
        think(s, now, `Bought ${f.usd(RULES.size)} of ${name} after it passed the safety check.`);
      }
    }
    const e = equityOf(s);
    s.peak = Math.max(s.peak, e);
    s.maxDD = Math.max(s.maxDD, (s.peak - e) / s.peak);
    s.tick++;
    if (s.tick % 5 === 0) {
      s.equity.push({ x: now, y: e });
      if (s.equity.length > 500) s.equity.shift();
    }
  }

  let st = load();

  function save() {
    CM.store.set(KEY, st);
    lastSave = Date.now();
  }

  setInterval(() => {
    if (!st.running) return;
    step(st, Date.now());
    if (Date.now() - lastSave > 10000) save();
    if (root) render();
  }, RULES.tickMs);
  window.addEventListener('pagehide', save);

  function gate() {
    const s = st.stats;
    const pf = s.gl > 0 ? s.gw / s.gl : s.gw > 0 ? Infinity : 0;
    return [
      { label: `${GATE.trades} closed paper trades`, pass: s.n >= GATE.trades, val: `${Math.min(s.n, GATE.trades)} / ${GATE.trades}` },
      { label: 'Profitable after fees and slippage', pass: equityOf(st) > st.start, val: f.signed(equityOf(st) - st.start) },
      { label: `Profit factor at least ${GATE.pf}`, pass: pf >= GATE.pf, val: pf === Infinity ? '∞' : pf.toFixed(2) },
      { label: `Worst drawdown under ${GATE.dd * 100}%`, pass: st.maxDD < GATE.dd, val: (st.maxDD * 100).toFixed(1) + '%' },
    ];
  }

  const $ = (id) => root.querySelector('#' + id);

  function render() {
    if (!root) return;
    const e = equityOf(st);
    const s = st.stats;
    const state = $('tbState');
    state.textContent = st.running ? 'On' : 'Paused';
    state.className = 'pill ' + (st.running ? 'is-on' : '');
    $('tbEquity').textContent = f.usd(e);
    const ch = $('tbChange');
    ch.textContent = `${f.signed(e - st.start)} (${f.pct((e - st.start) / st.start)}) since ${f.usd0(st.start)} start`;
    ch.className = 'fine num ' + (e >= st.start ? 'up' : 'down');
    $('tbToggle').textContent = st.running ? 'Pause paper trading' : 'Start paper trading';

    const pf = s.gl > 0 ? (s.gw / s.gl).toFixed(2) : s.gw > 0 ? '∞' : '—';
    $('tbRecord').innerHTML = [
      ['Closed trades', s.n],
      ['Win rate', s.n ? Math.round((s.wins / s.n) * 100) + '%' : '—'],
      ['Net P/L', f.signed(e - st.start)],
      ['Profit factor', pf],
      ['Worst drawdown', (st.maxDD * 100).toFixed(1) + '%'],
      ['Cash', f.usd(st.cash)],
    ]
      .map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`)
      .join('');

    const g = gate();
    const passed = g.every((x) => x.pass);
    const gp = $('tbGatePill');
    gp.textContent = passed ? 'Ready' : `${g.filter((x) => x.pass).length} of ${g.length} met`;
    gp.className = 'pill ' + (passed ? 'is-on' : 'is-warn');
    $('tbGate').innerHTML = g
      .map((x) => `<li class="${x.pass ? 'pass' : ''}"><span class="tick" aria-hidden="true">${x.pass ? '✓' : '○'}</span><span>${x.label}</span><span class="num">${x.val}</span></li>`)
      .join('');

    CM.lineChart($('tbChart'), st.equity, {
      color: '#43d99a',
      yFmt: (v) => '$' + v.toFixed(0),
      xFmt: f.hm,
      ref: st.start,
      refColor: '#8b8a85',
      refLabel: 'start',
      empty: 'The equity curve draws itself as the trader runs.',
    });

    $('tbOpenN').textContent = `${st.open.length} of ${RULES.maxOpen}`;
    $('tbOpen').innerHTML = st.open.length
      ? `<table class="tbl"><thead><tr><th>Coin</th><th>Size</th><th>P/L</th><th>Held</th></tr></thead><tbody>${st.open
          .map((p) => {
            const c = p.price / p.entry - 1;
            return `<tr><td>${CM.esc(p.sym)}</td><td class="num">${f.usd(p.size)}</td><td class="num ${c >= 0 ? 'up' : 'down'}">${f.pct(c)}</td><td class="num">${f.dur((p.held * RULES.tickMs) / 1000)}</td></tr>`;
          })
          .join('')}</tbody></table>`
      : '<p class="empty">Nothing open. It waits for a coin that passes every filter.</p>';

    $('tbThoughts').innerHTML = st.thoughts
      .slice(-8)
      .reverse()
      .map((t) => `<li><time class="num">${f.hms(t.t)}</time><span>${CM.esc(t.msg)}</span></li>`)
      .join('');

    $('tbTrades').innerHTML = `<thead><tr><th>Time</th><th>Coin</th><th>Exit</th><th>Held</th><th class="r">P/L</th></tr></thead><tbody>${
      st.closed
        .slice(-10)
        .reverse()
        .map(
          (t) =>
            `<tr><td class="num">${f.hm(t.t)}</td><td>${CM.esc(t.sym)}</td><td><span class="tag ${t.why === 'take profit' ? 'up' : t.why === 'stop loss' ? 'down' : ''}">${t.why}</span></td><td class="num">${f.dur((t.held * RULES.tickMs) / 1000)}</td><td class="num r ${t.pnl >= 0 ? 'up' : 'down'}">${f.signed(t.pnl)} <small>${f.pct(t.pct)}</small></td></tr>`
        )
        .join('') || '<tr><td colspan="5" class="empty">Closed trades land here.</td></tr>'
    }</tbody>`;
  }

  CM.panels['trading-bots'] = {
    eyebrow: 'Dashboard · paper money',
    sub: 'One trader, paper money only. It scans fresh coins, runs a safety check on each, and trades by the rules below. Market data here is simulated.',
    status: () => `${f.usd(equityOf(st))} paper · ${st.running ? 'on' : 'paused'}`,
    summary: () => {
      const e = equityOf(st);
      return `Paper trader is ${st.running ? 'running' : 'paused'}. Equity ${f.usd(e)} (${f.signed(e - st.start)}) over ${st.stats.n} closed trades, ${st.open.length} open. Live gate: ${gate().filter((x) => x.pass).length} of 4 checks met.`;
    },
    mount(el) {
      el.innerHTML = `
      <div class="grid">
        <article class="card s4">
          <header class="card-h"><h3>Paper trader</h3><span class="pills"><span class="pill" id="tbState"></span><span class="pill">Paper</span></span></header>
          <p class="big num" id="tbEquity"></p>
          <p class="fine num" id="tbChange"></p>
          <div class="row">
            <button class="btn primary" id="tbToggle" type="button"></button>
            <button class="btn" id="tbReset" type="button">Reset</button>
          </div>
          <p class="confirm" id="tbConfirm" hidden>Reset clears the paper record and starts again at $250.
            <button class="link danger" id="tbYes" type="button">Reset now</button>
            <button class="link" id="tbNo" type="button">Keep it</button></p>
        </article>
        <article class="card s4"><header class="card-h"><h3>Record</h3></header><dl class="kv" id="tbRecord"></dl></article>
        <article class="card s4"><header class="card-h"><h3>Live trading gate</h3><span class="pill" id="tbGatePill"></span></header>
          <ul class="gate" id="tbGate"></ul><p class="fine">Real money stays off until every check passes.</p></article>
        <article class="card s12"><header class="card-h"><h3>Paper equity</h3><span class="fine">One point every 10 seconds</span></header>
          <canvas class="chart" id="tbChart" style="height:220px"></canvas></article>
        <article class="card s6"><header class="card-h"><h3>Open positions</h3><span class="fine num" id="tbOpenN"></span></header><div class="tbl-wrap" id="tbOpen"></div></article>
        <article class="card s6"><header class="card-h"><h3>What it's thinking</h3></header><ol class="thoughts" id="tbThoughts"></ol></article>
        <article class="card s8"><header class="card-h"><h3>Recent trades</h3></header><div class="tbl-wrap"><table class="tbl" id="tbTrades"></table></div></article>
        <article class="card s4"><header class="card-h"><h3>Rules it follows</h3></header>
          <dl class="kv">
            <div><dt>Size</dt><dd class="num">${f.usd0(RULES.size)} a trade</dd></div>
            <div><dt>Max open</dt><dd class="num">${RULES.maxOpen} positions</dd></div>
            <div><dt>Take profit</dt><dd class="num up">+${RULES.tp * 100}%</dd></div>
            <div><dt>Stop loss</dt><dd class="num down">${RULES.sl * 100}%</dd></div>
            <div><dt>Time stop</dt><dd class="num">${f.dur((RULES.maxHold * RULES.tickMs) / 1000)}</dd></div>
            <div><dt>Fees + slippage</dt><dd class="num">${RULES.fee * 100}% each side</dd></div>
          </dl></article>
      </div>`;
      root = el;
      $('tbToggle').addEventListener('click', () => {
        st.running = !st.running;
        save();
        render();
      });
      $('tbReset').addEventListener('click', () => ($('tbConfirm').hidden = false));
      $('tbNo').addEventListener('click', () => ($('tbConfirm').hidden = true));
      $('tbYes').addEventListener('click', () => {
        st = fresh();
        save();
        $('tbConfirm').hidden = true;
        render();
      });
      render();
    },
    unmount() {
      root = null;
      save();
    },
    resize: render,
  };
})();
