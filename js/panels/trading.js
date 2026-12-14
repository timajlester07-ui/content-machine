/*
 * Trading Bots: one paper trader, gated before real money.
 * With the Jarvis server running, the bot lives on the server and trades paper money on REAL
 * Solana prices (DexScreener) with RugCheck as its safety check, and this panel shows it.
 * Without the server, a clearly labelled simulation runs here instead.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const LIVE = !!(CM.server && CM.server.trader);
  const GATE = { trades: 50, pf: 1.5, dd: 0.25 };
  let root = null;
  let live = null; // last state from the server
  let liveErr = '';
  let armed = null; // position waiting for the second tap
  let armTimer = 0;
  let sellMsg = '';
  let selling = false;

  /* ---------- simulation (only without the server) ---------- */
  const KEY = 'trading';
  const SIM = { size: 25, maxOpen: 3, tp: 0.4, sl: -0.2, maxHold: 60, fee: 0.01, tickMs: 2000 };
  const SYL = ['mo', 'th', 'za', 'pe', 'ki', 'lu', 'ra', 'bo', 'ni', 'xo', 'fu', 'gli', 'do', 'wa', 'ski', 'pu', 'mee', 'tor', 'bon', 'ka'];
  let lastSave = 0;
  const freshSim = () => ({ v: 1, running: true, start: 250, cash: 250, open: [], closed: [], stats: { n: 0, wins: 0, gw: 0, gl: 0 }, equity: [], thoughts: [], peak: 250, maxDD: 0, tick: 0 });
  const coin = () => '$' + (SYL[(Math.random() * SYL.length) | 0] + SYL[(Math.random() * SYL.length) | 0]).toUpperCase();
  const simEquity = (s) => s.cash + s.open.reduce((a, p) => a + p.size * (p.price / p.entry), 0);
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
      const why = ch >= SIM.tp ? 'take profit' : ch <= SIM.sl ? 'stop loss' : p.held >= SIM.maxHold ? 'time stop' : null;
      if (!why) return true;
      const net = p.size * (p.price / p.entry) * (1 - SIM.fee);
      const pnl = net - p.size;
      s.cash += net;
      s.stats.n++;
      if (pnl > 0) {
        s.stats.wins++;
        s.stats.gw += pnl;
      } else s.stats.gl -= pnl;
      s.closed.push({ sym: p.sym, pnl, pct: pnl / p.size, why, held: p.held * 2, t: now });
      if (s.closed.length > 60) s.closed.shift();
      think(s, now, `Sold ${p.sym} on ${why}: ${f.signed(pnl)}.`);
      return false;
    });
    if (Math.random() < 0.16) {
      const name = coin();
      if (Math.random() > 0.55) think(s, now, `Skipped ${name}. It failed the safety check.`);
      else if (s.open.length >= SIM.maxOpen) think(s, now, `${name} passed the safety check, but ${SIM.maxOpen} positions are already open.`);
      else if (s.cash < SIM.size) think(s, now, `${name} passed, but cash is under ${f.usd(SIM.size)}.`);
      else {
        const price = Math.random() * 0.002 + 0.00001;
        s.cash -= SIM.size;
        s.open.push({ sym: name, entry: price * (1 + SIM.fee), price, size: SIM.size, held: 0, t: now });
        think(s, now, `Bought ${f.usd(SIM.size)} of ${name} after it passed the safety check.`);
      }
    }
    const e = simEquity(s);
    s.peak = Math.max(s.peak, e);
    s.maxDD = Math.max(s.maxDD, (s.peak - e) / s.peak);
    s.tick++;
    if (s.tick % 5 === 0) {
      s.equity.push({ x: now, y: e });
      if (s.equity.length > 500) s.equity.shift();
    }
  }
  let sim = null;
  if (!LIVE) {
    sim = CM.store.get(KEY, null);
    if (!sim || sim.v !== 1) {
      sim = freshSim();
      const now = Date.now();
      for (let i = 900; i > 0; i--) step(sim, now - i * SIM.tickMs);
    }
    // Older saves counted hold time in ticks; the view expects seconds.
    const saveSim = () => {
      CM.store.set(KEY, sim);
      lastSave = Date.now();
    };
    setInterval(() => {
      if (!sim.running) return;
      step(sim, Date.now());
      if (Date.now() - lastSave > 10000) saveSim();
      if (root) render();
    }, SIM.tickMs);
    window.addEventListener('pagehide', saveSim);
  }

  /* ---------- live (server) ---------- */
  async function pull() {
    try {
      const r = await fetch('/api/trader', { cache: 'no-store' });
      live = await r.json();
      liveErr = '';
    } catch (e) {
      liveErr = "Can't reach the Jarvis server.";
    }
    if (root) render();
  }
  async function post(path, body) {
    try {
      const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
      live = await r.json();
    } catch (e) {
      liveErr = "Can't reach the Jarvis server.";
    }
    render();
  }
  /* ---------- selling by hand ---------- */
  async function sellLive(addr) {
    selling = true;
    render();
    try {
      const r = await fetch('/api/trader/sell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ addr }) });
      const j = await r.json();
      if (j.state) live = j.state;
      sellMsg = j.error ? j.error : `Sold ${j.trade.sym}: ${f.signed(j.trade.pnl)} (${f.pct(j.trade.pct)}) after fees and slippage.`;
    } catch (e) {
      sellMsg = "Couldn't reach the Jarvis server. Nothing was sold.";
    }
    selling = false;
    render();
  }
  function sellSim(i) {
    const p = sim.open[i];
    if (!p) return;
    const net = p.size * (p.price / p.entry) * (1 - SIM.fee);
    const pnl = net - p.size;
    sim.cash += net;
    sim.stats.n++;
    if (pnl > 0) {
      sim.stats.wins++;
      sim.stats.gw += pnl;
    } else sim.stats.gl -= pnl;
    sim.closed.push({ sym: p.sym, pnl, pct: pnl / p.size, why: 'sold by you', held: p.held * 2, t: Date.now() });
    sim.open.splice(i, 1);
    think(sim, Date.now(), `Sold ${p.sym} by hand: ${f.signed(pnl)}.`);
    CM.store.set(KEY, sim);
    sellMsg = `Sold ${p.sym}: ${f.signed(pnl)} (${f.pct(pnl / p.size)}) after fees.`;
    render();
  }

  if (LIVE) {
    pull();
    setInterval(() => (root ? pull() : null), 5000);
    setInterval(() => (!root ? pull() : null), 60000);
  }

  /* ---------- one view model for both ---------- */
  function vm() {
    if (LIVE) {
      if (!live || live.error) return null;
      const R = live.rules;
      return {
        mode: 'live', running: live.running, start: live.start, cash: live.cash, equity: live.equityNow, curve: live.equity,
        open: live.open, closed: live.closed, thoughts: live.thoughts, stats: live.stats, maxDD: live.maxDD, filters: live.filters,
        lastError: live.lastError, queue: live.queue, startedAt: live.startedAt,
        variants: live.variants || null, afterSale: live.afterSale || null, features: live.features || null, learning: live.learning || null,
        checkedLastHour: live.checkedLastHour, retrying: live.retrying,
        rules: [
          ['Size', `${f.usd0(R.size)} a trade`], ['Max open', `${R.maxOpen} positions`],
          ['Exits', live.learning ? live.learning.exit : `take profit +${Math.round(R.takeProfit * 100)}%, stop ${Math.round(R.stopLoss * 100)}%`], ['Fees', `${R.fee * 100}% each side + real slippage`],
          ['Liquidity', `at least ${f.usd0(R.minLiquidity)}`], ['Pool age', `${R.minAgeMin || 0} min to ${R.maxAgeHours}h`], ['1h volume', `at least ${f.usd0(R.minVolume1h)}`],
          ['Flow', 'more buys than sells (1h)'], ['RugCheck', 'no "danger" risks'],
          ['Copycats', `skip a coin whose name another coin used in the last ${R.copycatHours || 24}h`], ['Re-checks', 'coins that were too early: again at 5, 15, 30, 60 min'], ['Checks', `open positions every ${live.checkEverySec || 5} seconds`],
        ],
      };
    }
    return {
      mode: 'sim', running: sim.running, start: sim.start, cash: sim.cash, equity: simEquity(sim), curve: sim.equity,
      open: sim.open.map((p, i) => ({ id: 'sim' + i, sym: p.sym, size: p.size, pct: p.price / p.entry - 1, held: p.held * 2 })),
      closed: sim.closed, thoughts: sim.thoughts, stats: sim.stats, maxDD: sim.maxDD, filters: null,
      rules: [
        ['Size', `${f.usd0(SIM.size)} a trade`], ['Max open', `${SIM.maxOpen} positions`], ['Take profit', `+${SIM.tp * 100}%`, 'up'],
        ['Stop loss', `${SIM.sl * 100}%`, 'down'], ['Time stop', f.dur((SIM.maxHold * SIM.tickMs) / 1000)], ['Fees + slippage', `${SIM.fee * 100}% each side`],
      ],
    };
  }

  function gate(v) {
    const s = v.stats;
    const pf = s.gl > 0 ? s.gw / s.gl : s.gw > 0 ? Infinity : 0;
    return [
      { label: `${GATE.trades} closed paper trades`, pass: s.n >= GATE.trades, val: `${Math.min(s.n, GATE.trades)} / ${GATE.trades}` },
      { label: 'Profitable after fees and slippage', pass: v.equity > v.start, val: f.signed(v.equity - v.start) },
      { label: `Profit factor at least ${GATE.pf}`, pass: pf >= GATE.pf, val: pf === Infinity ? '∞' : pf.toFixed(2) },
      { label: `Worst drawdown under ${GATE.dd * 100}%`, pass: v.maxDD < GATE.dd, val: (v.maxDD * 100).toFixed(1) + '%' },
    ];
  }

  const $ = (id) => root.querySelector('#' + id);
  const link = (sym, url) => (url && /^https:\/\//.test(url) ? `<a href="${CM.esc(url)}" target="_blank" rel="noopener">${CM.esc(sym)}</a>` : CM.esc(sym));
  const priceFmt = (p) => (p >= 1 ? '$' + p.toFixed(4) : '$' + Number(p).toPrecision(3));

  function render() {
    if (!root) return;
    const v = vm();
    const src = $('tbSrc');
    if (!v) {
      src.textContent = 'Connecting';
      src.className = 'pill is-warn';
      $('tbSrcNote').textContent = liveErr || 'Waiting for the paper trader on the Jarvis server…';
      return;
    }
    src.textContent = v.mode === 'live' ? 'Real prices · paper money' : 'Simulated market';
    src.className = 'pill ' + (v.mode === 'live' ? (v.lastError ? 'is-warn' : 'is-on') : 'is-warn');
    $('tbSrcNote').textContent =
      v.mode === 'live'
        ? v.lastError
          ? `Market data problem: ${v.lastError}. Retrying every 20 seconds.`
          : `New Solana coins from DexScreener and GeckoTerminal, safety check by RugCheck. ${v.checkedLastHour != null ? `${v.checkedLastHour} coin checks in the last hour${v.retrying ? `, ${v.retrying} "too early" coins waiting for a re-check` : ''}` : ''}${v.queue ? ` · ${v.queue} in line` : ''}. Running on the Jarvis server since ${new Date(v.startedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}. No real orders are ever sent.`
        : 'Coins and prices here are made up. Run the Jarvis server (npm start) to paper trade on real Solana prices.';

    const state = $('tbState');
    state.textContent = v.running ? 'On' : 'Paused';
    state.className = 'pill ' + (v.running ? 'is-on' : '');
    $('tbEquity').textContent = f.usd(v.equity);
    const ch = $('tbChange');
    ch.textContent = `${f.signed(v.equity - v.start)} (${f.pct((v.equity - v.start) / v.start)}) since ${f.usd0(v.start)} start`;
    ch.className = 'fine num ' + (v.equity >= v.start ? 'up' : 'down');
    $('tbToggle').textContent = v.running ? 'Pause new buys' : 'Resume';

    const s = v.stats;
    const pf = s.gl > 0 ? (s.gw / s.gl).toFixed(2) : s.gw > 0 ? '∞' : '—';
    const losses = s.n - s.wins;
    $('tbRecord').innerHTML = [
      ['Closed trades', s.n],
      ['Win rate', s.n ? Math.round((s.wins / s.n) * 100) + '%' : '—'],
      ['Average win', s.wins ? f.signed(s.gw / s.wins) : '—'],
      ['Average loss', losses ? f.signed(-s.gl / losses) : '—'],
      ['Profit factor', pf],
      ['Worst drawdown', (v.maxDD * 100).toFixed(1) + '%'],
      ['Cash', f.usd(v.cash)],
    ]
      .map(([k, x]) => `<div><dt>${k}</dt><dd class="num">${x}</dd></div>`)
      .join('');

    const g = gate(v);
    const passed = g.every((x) => x.pass);
    const gp = $('tbGatePill');
    gp.textContent = passed ? 'Ready' : `${g.filter((x) => x.pass).length} of ${g.length} met`;
    gp.className = 'pill ' + (passed ? 'is-on' : 'is-warn');
    $('tbGate').innerHTML = g.map((x) => `<li class="${x.pass ? 'pass' : ''}"><span class="tick" aria-hidden="true">${x.pass ? '✓' : '○'}</span><span>${x.label}</span><span class="num">${x.val}</span></li>`).join('');

    CM.lineChart($('tbChart'), v.curve, {
      color: '#43d99a', yFmt: (y) => '$' + y.toFixed(0), xFmt: f.hm, ref: v.start, refColor: '#8b8a85', refLabel: 'start',
      empty: v.mode === 'live' ? 'The equity curve starts after the first minute of trading.' : 'The equity curve draws itself as the trader runs.',
    });

    $('tbSellMsg').textContent = sellMsg;
    $('tbSellMsg').hidden = !sellMsg;
    $('tbOpenN').textContent = `${v.open.length} open`;
    $('tbOpen').innerHTML = v.open.length
      ? `<table class="tbl"><thead><tr><th>Coin</th>${v.mode === 'live' ? '<th>Entry → now</th>' : ''}<th>P/L</th><th>Held</th><th class="r"></th></tr></thead><tbody>${v.open
          .map((p) => {
            const id = p.addr || p.id;
            const value = p.size * (1 + p.pct);
            const btn = armed === id
              ? `<button class="btn small primary" type="button" data-sell="${CM.esc(id)}" ${selling ? 'disabled' : ''}>${selling ? 'Selling…' : `Sell ~${f.usd(value)} (${f.pct(p.pct)}) before fees?`}</button>`
              : `<button class="btn small" type="button" data-sell="${CM.esc(id)}" ${selling ? 'disabled' : ''}>Sell</button>`;
            return `<tr><td>${link(p.sym, p.url)}</td>${v.mode === 'live' ? `<td class="num">${priceFmt(p.entry)} → ${priceFmt(p.price)}</td>` : ''}<td class="num ${p.pct >= 0 ? 'up' : 'down'}">${f.pct(p.pct)}</td><td class="num">${f.dur(p.held)}</td><td class="r">${btn}</td></tr>`;
          })
          .join('')}</tbody></table>`
      : `<p class="empty">Nothing open. It waits for a coin that passes every check.</p>`;

    $('tbThoughts').innerHTML = v.thoughts
      .slice(-10)
      .reverse()
      .map((t) => `<li><time class="num">${f.hms(t.t)}</time><span>${CM.esc(t.msg)}</span></li>`)
      .join('');

    $('tbTrades').innerHTML = `<thead><tr><th>Time</th><th>Coin</th><th>Exit</th><th>Held</th><th class="r">P/L</th></tr></thead><tbody>${
      v.closed
        .slice(-12)
        .reverse()
        .map(
          (t) =>
            `<tr><td class="num">${f.hm(t.t)}</td><td>${link(t.sym, t.url)}</td><td><span class="tag ${t.why === 'take profit' ? 'up' : t.why === 'stop loss' || t.why === 'liquidity pulled' ? 'down' : ''}">${t.why}</span></td><td class="num">${f.dur(t.held)}</td><td class="num r ${t.pnl >= 0 ? 'up' : 'down'}">${f.signed(t.pnl)} <small>${f.pct(t.pct)}</small></td></tr>`
        )
        .join('') || '<tr><td colspan="5" class="empty">Closed trades land here.</td></tr>'
    }</tbody>`;

    $('tbRules').innerHTML = v.rules.map(([k, x, c]) => `<div><dt>${k}</dt><dd class="num ${c || ''}">${CM.esc(x)}</dd></div>`).join('');

    // Learning: what it adopted, what it undid, what it's asking the owner.
    const LN = v.learning;
    $('tbLearnCard').hidden = !LN;
    if (LN) {
      const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      $('tbLearn').innerHTML = `
        ${LN.proposals.map((p) => `<div class="callout"><b>Needs your OK:</b> ${CM.esc(p.what)}<br><span class="fine">${CM.esc(p.evidence)}</span><div class="row"><button class="btn small primary" type="button" data-prop="${p.id}" data-ok="1">Approve</button><button class="btn small" type="button" data-prop="${p.id}" data-ok="0">Reject</button></div></div>`).join('')}
        ${LN.alerts.length ? `<ul class="cardlist">${LN.alerts.slice(0, 3).map((a) => `<li><span class="fine num">${when(a.t)}</span> ${CM.esc(a.msg)}</li>`).join('')}</ul>` : ''}
        <dl class="kv">
          <div><dt>Rules it learned</dt><dd>${LN.rules.length ? LN.rules.map((r) => CM.esc(r.text)).join('<br>') : 'none yet: it needs 30+ trades in a rule test first'}</dd></div>
          <div><dt>Exits</dt><dd>${CM.esc(LN.exit)}${LN.exitChanged ? ' <span class="tag">approved by you</span>' : ''}</dd></div>
          <div><dt>It may change alone</dt><dd>add a stricter entry rule that beat the current rules on 30+ trades, older and newer; undo it if 30 trades later it didn't help</dd></div>
          <div><dt>Needs your OK</dt><dd>any exit change, anything looser; never touches size or limits</dd></div>
        </dl>
        <h4 class="eyebrow">Change log</h4>
        <ol class="thoughts">${LN.changes.length ? LN.changes.map((c) => `<li><time class="num">${when(c.t)}</time><span><b>${CM.esc(c.what)}</b>. ${CM.esc(c.evidence)}</span></li>`).join('') : '<li><span class="fine">No changes yet. Every change lands here with its evidence and date.</span></li>'}</ol>`;
    }

    // Rule tests: the same coins traded under different rules with pretend money.
    const V = v.variants;
    $('tbVariantsCard').hidden = !V;
    if (V) {
      const n0 = Math.min(...V.map((x) => x.n));
      $('tbVariants').innerHTML = `<thead><tr><th>Rules</th><th class="r">Trades</th><th class="r">Win rate</th><th class="r">Avg win / loss</th><th class="r">Net</th><th class="r">Now</th></tr></thead><tbody>${V.map(
        (x) => `<tr><td><b>${CM.esc(x.name)}</b><br><span class="fine">${CM.esc(x.desc)}</span></td><td class="r num">${x.n}${x.open ? ` <small>+${x.open} open</small>` : ''}</td><td class="r num">${x.winRate == null ? '—' : Math.round(x.winRate * 100) + '%'}</td>
          <td class="r num">${x.avgWin == null ? '—' : f.signed(x.avgWin)} / ${x.avgLoss == null ? '—' : f.signed(x.avgLoss)}</td><td class="r num ${x.net >= 0 ? 'up' : 'down'}">${f.signed(x.net)}</td><td class="r num">${f.usd(x.equity)}</td></tr>`
      ).join('')}</tbody>`;
      $('tbVariantsNote').textContent = n0 < 30
        ? `Started ${new Date(V[0].startedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Under 30 trades each, differences are mostly luck. Judge at 30, trust at 100.`
        : 'Every variant has 30+ trades. A clear lead that holds up to 100 trades is worth switching to.';
    }

    // After selling: what the coin did in the 2 hours after.
    const A = v.afterSale;
    $('tbAfterCard').hidden = !A;
    if (A) {
      $('tbAfter').innerHTML = [
        ['Winning exits followed', A.takeProfits, A.tracking ? `${A.tracking} sold coins still being followed` : 'each followed for 2 hours'],
        ['Kept climbing', A.takeProfits ? `${A.kept} of ${A.takeProfits}` : '—', 'went another +50% or more after we sold'],
        ['Typical high after', A.tpMedianMore == null ? '—' : f.pct(A.tpMedianMore), 'median best price after a winning exit'],
        ['Stops that came back', A.stops ? `${A.recovered} of ${A.stops}` : '—', `back to our entry price within 2h · ${A.dead} fell another 50% or died`],
      ].map(([k, x, n]) => `<div class="mini"><span class="eyebrow">${k}</span><b class="num">${x}</b><span class="fine">${n}</span></div>`).join('');
    }

    // What winners have in common (medians at the moment of buying).
    const FT = v.features;
    $('tbFeatCard').hidden = !FT;
    if (FT) {
      const fmt = (x, kind) => (x == null ? '—' : kind === 'usd' ? f.usd0(x) : kind === 'pct' ? f.pct(x) : kind === 'share' ? Math.round(x * 100) + '%' : kind === 'min' ? (x >= 120 ? (x / 60).toFixed(1) + 'h' : Math.round(x) + 'm') : (Math.round(x * 10) / 10).toString());
      $('tbFeat').innerHTML = FT.n
        ? `<thead><tr><th>At the moment of buying</th><th class="r">Winners (${FT.wins})</th><th class="r">Losers (${FT.losses})</th></tr></thead><tbody>${FT.rows.map((r) => `<tr><td>${CM.esc(r.label)}</td><td class="r num">${fmt(r.winners, r.kind)}</td><td class="r num">${fmt(r.losers, r.kind)}</td></tr>`).join('')}</tbody>`
        : '<tbody><tr><td class="empty">Fills in from the next trade on: every buy now records what the coin looked like.</td></tr></tbody>';
      $('tbFeatNote').textContent = FT.n < 30 ? `${FT.n} trade${FT.n === 1 ? '' : 's'} recorded. Medians; under 30 trades a difference here is a hint, not a rule.` : `${FT.n} trades recorded. Medians at the moment of buying.`;
    }

    const fc = $('tbFilters');
    fc.hidden = !v.filters;
    if (v.filters) {
      const F = v.filters;
      $('tbFilterStats').innerHTML = [
        ['Skipped coins checked', F.checked, `${F.waiting} still waiting for their 1-hour check`],
        ['Rugs dodged', F.dodged, 'fell 50% or more, or vanished'],
        ['Winners missed', F.missed, `rose ${Math.round(v.mode === 'live' ? live.rules.takeProfit * 100 : 40)}% or more`],
        ['Average skipped coin', F.avgChange == null ? '—' : f.pct(F.avgChange), 'price change one hour later'],
      ]
        .map(([k, x, n]) => `<div class="mini"><span class="eyebrow">${k}</span><b class="num">${x}</b><span class="fine">${n}</span></div>`)
        .join('');
      $('tbSkipped').innerHTML = F.recent.length
        ? `<thead><tr><th>Coin</th><th>Why it was skipped</th><th class="r">1h later</th></tr></thead><tbody>${F.recent
            .map((x) => `<tr><td>${link('$' + x.sym, x.url)}</td><td>${CM.esc(x.reason)}</td><td class="num r ${x.change >= 0 ? 'up' : 'down'}">${x.after === 0 ? 'gone' : f.pct(x.change)}</td></tr>`)
            .join('')}</tbody>`
        : '<tbody><tr><td class="empty">The first skipped coins get their 1-hour check about an hour after the server starts.</td></tr></tbody>';
    }
  }

  async function decide(id, approve) {
    try {
      const r = await fetch('/api/trader/proposal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, approve }) });
      const j = await r.json();
      if (j.state) live = j.state;
    } catch (err) {
      liveErr = "Can't reach the Jarvis server.";
    }
    render();
  }

  CM.panels['trading-bots'] = {
    eyebrow: LIVE ? 'Dashboard · real prices, paper money' : 'Dashboard · simulation',
    sub: 'The coin bot: paper money on fresh Solana coins. It runs a safety check on each and trades by the rules below. Real money stays off until the gate passes.',
    status: () => {
      const v = vm();
      return v ? `${f.usd(v.equity)} paper · ${v.mode === 'live' ? 'real prices' : 'sim'}` : 'connecting';
    },
    summary: () => {
      const v = vm();
      if (!v) return 'The paper trader is starting on the server.';
      return `Paper trader on ${v.mode === 'live' ? 'real Solana prices' : 'a simulated market'} is ${v.running ? 'running' : 'paused'}. Equity ${f.usd(v.equity)} (${f.signed(v.equity - v.start)}) over ${v.stats.n} closed trades, ${v.open.length} open. Live gate: ${gate(v).filter((x) => x.pass).length} of 4 checks met.`;
    },
    /** Rule changes the bot is asking the owner to approve (Studio: Waiting on you). */
    waiting: () => {
      const L = LIVE && live && !live.error && live.learning;
      if (!L || !L.proposals) return [];
      return L.proposals.map((p) => ({
        key: 'tb' + p.id,
        title: p.what,
        sub: p.evidence,
        acts: [{ label: 'Approve', primary: true, run: () => decide(p.id, true) }, { label: 'Reject', run: () => decide(p.id, false) }],
      }));
    },
    /** For the Studio's Watchdog: ok true/false, or null while still connecting. */
    health: () => {
      if (!LIVE) return { ok: false, text: 'Simulation only: the server is not reachable' };
      const v = vm();
      if (!v) return liveErr ? { ok: false, text: liveErr } : { ok: null, text: 'Connecting' };
      if (v.lastError) return { ok: false, running: !!v.running, text: `Market data problem: ${v.lastError}` };
      return { ok: true, running: !!v.running, text: v.running ? 'Running' : 'Paused by you' };
    },
    mount(el) {
      el.innerHTML = `
      <div class="src-row"><span class="pill" id="tbSrc"></span><span class="fine" id="tbSrcNote"></span></div>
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
        <article class="card s12"><header class="card-h"><h3>Paper equity</h3><span class="fine">${LIVE ? 'One point a minute' : 'One point every 10 seconds'}</span></header>
          <canvas class="chart" id="tbChart" style="height:220px"></canvas></article>
        <article class="card s12" id="tbLearnCard" hidden><header class="card-h"><h3>What it's learning</h3><span class="fine">checks its rule tests every 10 minutes</span></header><div id="tbLearn"></div></article>
        <article class="card s12" id="tbVariantsCard" hidden><header class="card-h"><h3>Rule tests</h3><span class="fine">the same coins, at the same moment and price, each with its own pretend $250</span></header>
          <div class="tbl-wrap"><table class="tbl" id="tbVariants"></table></div><p class="fine" id="tbVariantsNote"></p></article>
        <article class="card s12" id="tbAfterCard" hidden><header class="card-h"><h3>After selling</h3><span class="fine">every sold coin is followed for 2 hours</span></header><div class="mini-row" id="tbAfter"></div></article>
        <article class="card s12" id="tbFeatCard" hidden><header class="card-h"><h3>What winners have in common</h3></header>
          <div class="tbl-wrap"><table class="tbl" id="tbFeat"></table></div><p class="fine" id="tbFeatNote"></p></article>
        <article class="card s12" id="tbFilters" hidden>
          <header class="card-h"><h3>How accurate are the filters?</h3><span class="fine">Every skipped coin is checked again an hour later</span></header>
          <div class="mini-row" id="tbFilterStats"></div>
          <div class="tbl-wrap"><table class="tbl" id="tbSkipped"></table></div>
        </article>
        <article class="card s6"><header class="card-h"><h3>Open positions</h3><span class="fine num" id="tbOpenN"></span></header><div class="tbl-wrap" id="tbOpen"></div><p class="fine" id="tbSellMsg" aria-live="polite"></p></article>
        <article class="card s6"><header class="card-h"><h3>What it's thinking</h3></header><ol class="thoughts" id="tbThoughts"></ol></article>
        <article class="card s8"><header class="card-h"><h3>Recent trades</h3></header><div class="tbl-wrap"><table class="tbl" id="tbTrades"></table></div></article>
        <article class="card s4"><header class="card-h"><h3>Rules it follows</h3></header><dl class="kv" id="tbRules"></dl></article>
      </div>`;
      root = el;
      $('tbToggle').addEventListener('click', () => {
        if (LIVE) return post('/api/trader/running', { running: !(live && live.running) });
        sim.running = !sim.running;
        CM.store.set(KEY, sim);
        render();
      });
      $('tbOpen').addEventListener('click', (e) => {
        const b = e.target.closest('[data-sell]');
        if (!b || selling) return;
        const id = b.dataset.sell;
        if (armed !== id) {
          armed = id;
          sellMsg = '';
          clearTimeout(armTimer);
          armTimer = setTimeout(() => {
            armed = null;
            render();
          }, 6000);
          return render();
        }
        armed = null;
        clearTimeout(armTimer);
        if (LIVE) sellLive(id);
        else sellSim(Number(id.slice(3)));
      });
      $('tbLearn').addEventListener('click', (e) => {
        const b = e.target.closest('[data-prop]');
        if (!b) return;
        b.disabled = true;
        decide(Number(b.dataset.prop), b.dataset.ok === '1');
      });
      $('tbReset').addEventListener('click', () => ($('tbConfirm').hidden = false));
      $('tbNo').addEventListener('click', () => ($('tbConfirm').hidden = true));
      $('tbYes').addEventListener('click', () => {
        $('tbConfirm').hidden = true;
        if (LIVE) return post('/api/trader/reset');
        sim = freshSim();
        CM.store.set(KEY, sim);
        render();
      });
      render();
      if (LIVE) pull();
    },
    unmount() {
      root = null;
      if (sim) CM.store.set(KEY, sim);
    },
    resize: render,
  };
})();
