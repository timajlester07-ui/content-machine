/*
 * BTC 15m Recorder: watches 15-minute BTC up/down rounds. Each round's target is the
 * price when it opens; it closes UP if BTC finishes at or above the target.
 * Live mode reads public tickers from Coinbase, Kraken and Bitstamp and uses the median.
 * If none can be reached (offline, or a sandbox that blocks them) it runs a simulated feed
 * and says so on screen.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const ROUND = 15 * 60 * 1000;
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const FEEDS = [
    { name: 'Coinbase', url: 'https://api.coinbase.com/v2/prices/BTC-USD/spot', parse: (j) => +j.data.amount },
    { name: 'Kraken', url: 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD', parse: (j) => +Object.values(j.result)[0].c[0] },
    { name: 'Bitstamp', url: 'https://www.bitstamp.net/api/v2/ticker/btcusd/', parse: (j) => +j.last },
  ];
  const B = (CM.btc = { mode: 'sim', speed: 1, feeds: 3, ticks: [], rounds: [], cur: null, log: [], vt: Date.now(), price: null, prev: null, sigma: 6, lastLog: 0, acc: 0 });
  let simP = 64600 + Math.random() * 800;
  let root = null;
  let raf = 0;
  let lastText = 0;
  // Server side (24/7): Kalshi's real prices, paper trades and accuracy vs the market.
  const SRV = !!(CM.server && CM.server.btc15);
  let srv = null;
  async function pullSrv() {
    try {
      const j = await (await fetch('/api/btc15', { cache: 'no-store' })).json();
      if (!j.error) srv = j;
    } catch (e) {
      /* keep the last good copy */
    }
  }
  if (SRV) {
    pullSrv();
    setInterval(() => (root ? pullSrv() : null), 3000);
    setInterval(() => (!root ? pullSrv() : null), 60000);
  }

  function ticker(start) {
    const d = new Date(start + ROUND);
    return `BTC15M-${String(d.getFullYear()).slice(2)}${MONTHS[d.getMonth()]}${f.pad(d.getDate())}${f.pad(d.getHours())}${f.pad(d.getMinutes())}`;
  }

  function estSigma() {
    const t = B.ticks;
    const n = Math.min(240, t.length - 1);
    if (n < 20) return B.sigma;
    let s = 0;
    for (let i = t.length - n; i < t.length; i++) {
      const dp = t[i].p - t[i - 1].p;
      const dt = Math.max(1, (t[i].t - t[i - 1].t) / 1000);
      s += (dp * dp) / dt;
    }
    return Math.max(0.5, Math.sqrt(s / n));
  }

  function pUp(price, strike, leftS) {
    if (leftS <= 0) return price >= strike ? 1 : 0;
    return CM.normCdf((price - strike) / (B.sigma * Math.sqrt(leftS)));
  }

  function addLog(t, msg) {
    B.log.push(`${f.hms(t)}  ${msg}`);
    if (B.log.length > 250) B.log.splice(0, B.log.length - 200);
  }

  function onTick(t, p) {
    B.vt = t;
    B.price = p;
    B.ticks.push({ t, p });
    if (B.ticks.length > 4200) B.ticks.splice(0, B.ticks.length - 3600);
    const rs = Math.floor(t / ROUND) * ROUND;
    if (!B.cur || B.cur.start !== rs) {
      if (B.cur && B.cur.start < rs) {
        const c = B.cur;
        c.close = B.prev != null ? B.prev : p;
        c.result = c.close >= c.strike ? 'UP' : 'DOWN';
        if (c.call === 'UP' || c.call === 'DOWN') c.hit = c.call === c.result;
        B.rounds.push(c);
        if (B.rounds.length > 96) B.rounds.shift();
        const callNote = c.hit === undefined ? '' : c.hit ? '  call hit' : '  call missed';
        addLog(t, `closed ${c.ticker}  ${c.result}  ${f.usd(c.strike)} → ${f.usd(c.close)}${callNote}`);
        if (B.mode === 'live') CM.store.set('btc-live', B.rounds.slice(-96));
      }
      B.cur = { start: rs, strike: p, ticker: ticker(rs), call: null };
      addLog(t, `opened ${B.cur.ticker}  target ${f.usd(p)}`);
    }
    B.prev = p;
    const left = (rs + ROUND - t) / 1000;
    if (!B.cur.call && left <= 600) {
      B.sigma = estSigma();
      const P = pUp(p, B.cur.strike, left);
      B.cur.pCall = P;
      B.cur.call = P >= 0.62 ? 'UP' : P <= 0.38 ? 'DOWN' : 'SKIP';
      addLog(t, `call ${B.cur.call} at ${Math.round(P * 100)}% with ${f.mmss(left)} left`);
    }
    if (t - B.lastLog >= 30000) {
      B.lastLog = t;
      B.sigma = estSigma();
      const P = pUp(p, B.cur.strike, left);
      const bid = Math.max(1, Math.min(98, Math.floor(P * 100)));
      addLog(t, `BTC ${f.usd(p)} (${B.mode === 'live' ? B.feeds + '/3 feeds' : 'sim feed'})  |  ${B.cur.ticker}  Yes ${bid}c/${bid + 1}c  target ${f.usd(B.cur.strike)}  ${f.mmss(left)} left`);
    }
  }

  function simStep() {
    simP += CM.gauss() * 6.2 + (Math.random() < 0.002 ? CM.gauss() * 60 : 0);
    return simP;
  }

  function prewarm() {
    const now = Date.now();
    let t = Math.floor((now - 12 * 3600 * 1000) / 1000) * 1000;
    while (t < now) {
      onTick(t, simStep());
      t += 1000;
    }
  }

  function resetForLive() {
    B.mode = 'live';
    B.ticks = [];
    B.log = [];
    B.cur = null;
    B.prev = null;
    B.lastLog = 0;
    B.rounds = CM.store.get('btc-live', []) || [];
    addLog(Date.now(), 'live feeds connected: Coinbase, Kraken, Bitstamp (median)');
  }

  async function fetchFeeds() {
    const results = await Promise.allSettled(
      FEEDS.map(async (fd) => {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 3500);
        try {
          const r = await fetch(fd.url, { signal: ctl.signal, cache: 'no-store' });
          const v = fd.parse(await r.json());
          if (!isFinite(v) || v <= 0) throw new Error('bad price');
          return v;
        } finally {
          clearTimeout(timer);
        }
      })
    );
    return results.filter((r) => r.status === 'fulfilled').map((r) => r.value).sort((a, b) => a - b);
  }

  const median = (v) => (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2);

  async function liveLoop() {
    const vals = await fetchFeeds().catch(() => []);
    B.feeds = vals.length;
    if (vals.length) onTick(Date.now(), median(vals));
    setTimeout(liveLoop, 5000);
  }

  // Start on the simulator so the screen is never empty, then switch to live if a feed answers.
  prewarm();
  const simTimer = setInterval(() => {
    if (B.mode !== 'sim') return;
    B.acc += 250 * B.speed;
    while (B.acc >= 1000) {
      B.acc -= 1000;
      onTick(B.vt + 1000, simStep());
    }
  }, 250);
  fetchFeeds()
    .then((vals) => {
      if (!vals.length) return;
      clearInterval(simTimer);
      resetForLive();
      B.feeds = vals.length;
      onTick(Date.now(), median(vals));
      setTimeout(liveLoop, 5000);
      if (root) mountInner(root);
    })
    .catch(() => {});

  /* ---------- drawing ---------- */

  function drawGauge(cv, P) {
    const { ctx, w, h } = CM.canvas(cv);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h - 22;
    const R = Math.max(20, Math.min(w / 2 - 22, h - 40));
    const segs = 24;
    ctx.lineWidth = 11;
    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI + (i / segs) * Math.PI + 0.014;
      const a1 = Math.PI + ((i + 1) / segs) * Math.PI - 0.014;
      const mid = (i + 0.5) / segs;
      const on = mid <= P;
      ctx.strokeStyle = on ? (mid < 0.5 ? CM.hexA('#ff6161', 0.35 + (0.5 - mid)) : CM.hexA('#43d99a', 0.35 + (mid - 0.5))) : 'rgba(236,232,223,0.07)';
      ctx.beginPath();
      ctx.arc(cx, cy, R, a0, a1);
      ctx.stroke();
    }
    const a = Math.PI + P * Math.PI;
    ctx.strokeStyle = '#ece8df';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * (R - 18), cy + Math.sin(a) * (R - 18));
    ctx.stroke();
    ctx.fillStyle = '#ece8df';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.font = '600 24px ' + CM.FONTS.MONO;
    ctx.fillStyle = P >= 0.5 ? '#43d99a' : '#ff6161';
    ctx.fillText(Math.round(P * 100) + '%', cx, cy - R * 0.38);
    ctx.font = '10px ' + CM.FONTS.MONO;
    ctx.fillStyle = '#8b8a85';
    ctx.fillText('DOWN', cx - R, cy + 16);
    ctx.fillText('UP', cx + R, cy + 16);
  }

  const parts = [];
  for (let i = 0; i < 1400; i++) parts.push({ u: Math.random() * 6.283, v: Math.random() * 6.283, s: 0.4 + Math.random() * 0.9, r: Math.random() });

  function drawVortex(cv, P, dt) {
    const { ctx, w, h } = CM.canvas(cv);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const cx = w / 2;
    const cy = h / 2;
    const S = Math.min(w * 0.42, h) * 2.3;
    const tilt = 1.12;
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    const speed = 0.25 + Math.min(1.5, Math.abs(P - 0.5) * 3);
    for (const p of parts) {
      p.u += dt * p.s * speed;
      p.v += dt * p.s * 0.6;
      const rr = 1 + 0.42 * Math.cos(p.v);
      const x = rr * Math.cos(p.u);
      const y0 = rr * Math.sin(p.u);
      const z0 = 0.42 * Math.sin(p.v);
      const y = y0 * ct - z0 * st;
      const z = y0 * st + z0 * ct;
      const k = S / (4.2 - z);
      const a = 0.25 + 0.55 * ((z + 1.5) / 3);
      ctx.fillStyle = p.r < P ? CM.hexA('#43d99a', a) : CM.hexA('#ff6161', a);
      ctx.fillRect(cx + x * k, cy + y * k, 1.6, 1.6);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ---------- panel ---------- */

  const $ = (id) => root.querySelector('#' + id);

  function renderText() {
    const c = B.cur;
    if (!c || B.price == null) return;
    const left = (c.start + ROUND - B.vt) / 1000;
    const P = pUp(B.price, c.strike, left);
    const live = B.mode === 'live';
    const src = $('bxSrc');
    src.textContent = live ? `Live · ${B.feeds}/3 feeds` : 'Simulated feed';
    src.className = 'pill ' + (live ? (B.feeds ? 'is-on' : 'is-warn') : 'is-warn');
    $('bxSrcNote').textContent = live
      ? 'Median of Coinbase, Kraken and Bitstamp, polled every 5 seconds.'
      : 'Public price feeds could not be reached here, so prices come from a random walk. Open the page with network access for live data.';
    $('bxSpeedWrap').hidden = live;
    $('bxPrice').textContent = f.usd(B.price);
    const d = B.price - c.strike;
    const pd = $('bxDist');
    pd.textContent = `${d >= 0 ? '+' : '-'}${f.usd(Math.abs(d)).slice(1)} from target`;
    pd.className = 'fine num ' + (d >= 0 ? 'up' : 'down');
    $('bxFeeds').textContent = `${live ? B.feeds + '/3 feeds' : 'simulated'} · ${f.hms(B.vt)}`;
    const K = srv && srv.market;
    if (K && K.target) {
      const kl = Math.max(0, (K.closeT - Date.now()) / 1000);
      const kp = K.live && K.live.P != null ? K.live.P : null;
      $('bxTicker').textContent = K.ticker.replace(/-\d+$/, '');
      $('bxLeft').textContent = `${f.mmss(kl)} left · Kalshi Yes ${K.yesBid != null ? Math.round(K.yesBid * 100) : '—'}¢ / ${K.yesAsk != null ? Math.round(K.yesAsk * 100) : '—'}¢${kp != null ? ` · model ${Math.round(kp * 100)}%` : ''}`;
      $('bxBar').style.width = (100 * (1 - kl / 900)).toFixed(1) + '%';
      $('bxStrike').textContent = f.usd(K.target);
      const kpx = K.live && K.live.price ? K.live.price : B.price;
      $('bxPrice').textContent = f.usd(kpx);
      $('bxFeeds').textContent = `server · median of ${srv.feedsUp}/3 exchanges · every 2 s`;
      const kd = kpx - K.target;
      pd.textContent = `${kd >= 0 ? '+' : '-'}${f.usd(Math.abs(kd)).slice(1)} from Kalshi's target`;
      pd.className = 'fine num ' + (kd >= 0 ? 'up' : 'down');
      $('bxCall').textContent = K.traded ? 'Paper trade placed this round' : 'Trades only with 4¢+ edge after fees';
    } else {
      $('bxTicker').textContent = c.ticker;
      $('bxLeft').textContent = `${f.mmss(left)} left · model Yes ${Math.max(1, Math.min(98, Math.floor(P * 100)))}c`;
      $('bxBar').style.width = (100 * (1 - left / 900)).toFixed(1) + '%';
      $('bxStrike').textContent = f.usd(c.strike);
      $('bxCall').textContent = c.call ? (c.call === 'SKIP' ? 'Skipped this round' : `Called ${c.call} at ${Math.round(c.pCall * 100)}%`) : `Calls at 10:00 left`;
    }

    const R = srv && srv.report;
    const calls = R ? null : B.rounds.filter((r) => r.hit !== undefined);
    const hits = R ? R.hits : calls.filter((r) => r.hit).length;
    const nCalls = R ? R.calls : calls.length;
    $('bxRec').textContent = nCalls ? `${hits}–${nCalls - hits}` : '—';
    $('bxRecNote').textContent = nCalls ? `${Math.round((hits / nCalls) * 100)}% hit rate over ${nCalls} calls${R ? ' (server, 24/7)' : ''}` : 'No finished calls yet';
    renderServer();

    // Rounds: the server's 24/7 record (Kalshi's results) when there is one, else this browser's.
    const roundsView = srv && srv.rounds.some((r) => r.result)
      ? srv.rounds.filter((r) => r.result).map((r) => ({ start: r.closeT - ROUND, strike: r.target, close: r.settle ?? r.price, result: r.result === 'yes' ? 'UP' : 'DOWN', hit: r.call === 'SKIP' ? undefined : r.hit, ticker: r.ticker }))
      : B.rounds;
    const recent = roundsView.slice(-10).reverse();
    $('bxStrip').innerHTML =
      recent
        .map(
          (r) =>
            `<span class="chip ${r.result === 'UP' ? 'up' : 'down'}"><b class="num">${f.hm(r.start + ROUND)}</b> ${r.result === 'UP' ? '▲' : '▼'} ${r.result} <span class="num">${f.usd0(r.strike)} → ${f.usd0(r.close)}</span></span>`
        )
        .join('') || '<span class="fine">Finished rounds show up here.</span>';

    const last = roundsView.slice(-48);
    const ups = last.filter((r) => r.result === 'UP').length;
    $('bxUpShare').textContent = last.length ? `${ups} up · ${last.length - ups} down` : '';
    $('bxHeat').innerHTML =
      last
        .map((r) => {
          const ch = (r.close - r.strike) / r.strike;
          const k = Math.min(1, Math.abs(ch) / 0.003);
          const col = r.result === 'UP' ? '67,217,154' : '255,97,97';
          const mark = r.hit === undefined ? '' : r.hit ? '✓' : '✗';
          return `<div class="cell" style="background:rgba(${col},${(0.18 + 0.6 * k).toFixed(2)})" title="${r.ticker}: ${r.result}, ${f.usd(r.strike)} → ${f.usd(r.close)}"><span class="num">${f.hm(r.start)}</span><b class="num">${f.pct(ch, 2)}</b><i>${mark}</i></div>`;
        })
        .join('') || '<p class="empty">Rounds fill this grid as they finish.</p>';

    const log = $('bxLog');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
    log.textContent = B.log.slice(-120).join('\n');
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  function renderServer() {
    const box = $('bxSrv');
    if (!box) return;
    if (!SRV) {
      box.innerHTML = '';
      return;
    }
    if (!srv) {
      box.innerHTML = '<article class="card s12"><p class="fine">Connecting to the server recorder…</p></article>';
      return;
    }
    const R = srv.report;
    const pc = (x) => (x == null ? '—' : Math.round(x * 100) + '%');
    const better = R.brierModel != null && R.brierMarket != null ? (R.brierModel < R.brierMarket ? 'model' : 'market') : null;
    const net = srv.equity - srv.start;
    box.innerHTML = `
      <article class="card s4"><header class="card-h"><h3>Kalshi paper account</h3><span class="pill">Paper</span></header>
        <p class="big num">${f.usd(srv.equity)}</p>
        <p class="fine num ${net >= 0 ? 'up' : 'down'}">${f.signed(net)} since ${new Date(srv.startedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · ${R.trades} trades, ${R.wins} won · ${f.usd(R.fees)} in Kalshi fees</p>
        <p class="fine">${srv.rules.trading ? `Buys Yes or No only when the model's odds beat Kalshi's ask by ${Math.round(srv.rules.minEdge * 100)}¢+ after fees, between ${srv.rules.tradeFromLeft / 60} and ${srv.rules.tradeToLeft / 60} minutes left. $${srv.rules.size} a trade, one per round.` : '<b>Paper trading is off.</b> It lost the $250 account on its first afternoon, and Kalshi\'s odds proved more accurate than the model\'s. Recording and scoring continue.'}${srv.lastError ? ` <span class="down">Feed problem: ${CM.esc(srv.lastError)}</span>` : ''}</p></article>
      <article class="card s8"><header class="card-h"><h3>Accurate, or just agreeing with the market?</h3><span class="fine">${R.rounds} rounds scored at 10 minutes left</span></header>
        <div class="mini-row">
          <div class="mini"><span class="eyebrow">Model's error</span><b class="num">${R.brierModel == null ? '—' : R.brierModel.toFixed(3)}</b><span class="fine">Brier score, lower is better</span></div>
          <div class="mini"><span class="eyebrow">Kalshi's error</span><b class="num">${R.brierMarket == null ? '—' : R.brierMarket.toFixed(3)}</b><span class="fine">same rounds, Kalshi's mid price</span></div>
          <div class="mini"><span class="eyebrow">Verdict</span><b>${better == null ? 'Waiting' : R.rounds < 30 ? 'Too early' : better === 'model' ? 'Model ahead' : 'Kalshi ahead'}</b><span class="fine">${R.rounds < 100 ? `needs ~100 rounds (${R.rounds} so far) to mean much` : better === 'model' ? 'a real edge may exist: watch the paper P/L' : 'no edge: the market already knows what the model knows'}</span></div>
        </div>
        <table class="tbl"><thead><tr><th>Model said</th><th class="r">Rounds</th><th class="r">Model avg</th><th class="r">Kalshi avg</th><th class="r">Actually up</th></tr></thead><tbody>${R.buckets
          .map((b) => `<tr><td>${Math.round(b.from * 100)}–${Math.round(b.to * 100)}%</td><td class="r num">${b.n}</td><td class="r num">${pc(b.model)}</td><td class="r num">${pc(b.market)}</td><td class="r num">${pc(b.actual)}</td></tr>`)
          .join('')}</tbody></table></article>
      <article class="card s12"><header class="card-h"><h3>Paper trades on Kalshi prices</h3><span class="fine">settled on Kalshi's real result</span></header>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Round</th><th>Bought</th><th class="r">Model</th><th class="r">Edge</th><th style="padding-left:18px">BTC vs target</th><th>Result</th><th class="r">P/L</th></tr></thead><tbody>${
          [...srv.open.map((t) => ({ ...t, open: true })), ...srv.trades]
            .slice(0, 15)
            .map((t) => `<tr><td class="num">${CM.esc(t.ticker.replace(/^KXBTC15M-/, '').replace(/-\d+$/, ''))}</td><td>${t.contracts} ${t.side.toUpperCase()} @ ${Math.round(t.price * 100)}¢</td><td class="r num">${pc(t.model)}</td><td class="r num">${Math.round(t.edge * 100)}¢</td><td class="num" style="padding-left:18px">${f.usd0(t.btc)} vs ${f.usd0(t.target)} · ${Math.round(t.left / 60)}m left</td><td>${t.open ? '<span class="tag">open</span>' : `<span class="tag ${t.pnl > 0 ? 'up' : 'down'}">${t.result.toUpperCase()}</span>`}</td><td class="r num ${t.open ? '' : t.pnl >= 0 ? 'up' : 'down'}">${t.open ? '—' : f.signed(t.pnl)}</td></tr>`)
            .join('') || '<tr><td colspan="7" class="empty">No trades yet. If Kalshi prices the rounds fairly, it will rarely find 4¢ of edge, and that is the honest answer.</td></tr>'
        }</tbody></table></div></article>`;
  }

  function renderChart() {
    const c = B.cur;
    if (!c) return;
    const from = B.vt - 45 * 60 * 1000;
    const src = B.ticks.filter((t) => t.t >= from);
    const stepN = Math.max(1, Math.floor(src.length / 600));
    const pts = [];
    for (let i = 0; i < src.length; i += stepN) pts.push({ x: src[i].t, y: src[i].p });
    if (src.length) pts.push({ x: src[src.length - 1].t, y: src[src.length - 1].p });
    CM.lineChart($('bxChart'), pts, {
      color: '#5fe0c8',
      xMin: from,
      xMax: c.start + ROUND,
      xFmt: f.hm,
      yFmt: (v) => f.usd0(v),
      ref: c.strike,
      refFrom: c.start,
      refLabel: 'target',
      shade: [c.start, c.start + ROUND],
      empty: 'Waiting for prices…',
    });
  }

  let lastFrame = 0;
  function loop(ts) {
    if (!root) return;
    const dt = lastFrame ? Math.min(0.05, (ts - lastFrame) / 1000) : 0.016;
    lastFrame = ts;
    const c = B.cur;
    const SP = srv && srv.market && srv.market.live && srv.market.live.P;
    const P = SP != null ? SP : c && B.price != null ? pUp(B.price, c.strike, (c.start + ROUND - B.vt) / 1000) : 0.5;
    drawVortex($('bxVortex'), P, dt);
    if (ts - lastText > 250) {
      lastText = ts;
      renderText();
      renderChart();
      drawGauge($('bxGauge'), P);
    }
    raf = requestAnimationFrame(loop);
  }

  function mountInner(el) {
    el.innerHTML = `
    <div class="src-row">
      <span class="pill" id="bxSrc"></span>
      <span class="fine" id="bxSrcNote"></span>
      <span class="seg" id="bxSpeedWrap" role="group" aria-label="Simulation speed">
        ${[1, 10, 60].map((s) => `<button type="button" data-speed="${s}" aria-pressed="${B.speed === s}">${s}×</button>`).join('')}
      </span>
    </div>
    <div class="grid">
      <article class="card s3"><h3>BTC · ${B.mode === 'live' ? 'median of 3' : 'simulated'}</h3><p class="big num" id="bxPrice"></p><p class="fine num" id="bxFeeds"></p></article>
      <article class="card s3"><h3>Round</h3><p class="mid num" id="bxTicker"></p><div class="bar" aria-hidden="true"><i id="bxBar"></i></div><p class="fine num" id="bxLeft"></p></article>
      <article class="card s3"><h3>Target</h3><p class="big num" id="bxStrike"></p><p class="fine num" id="bxDist"></p></article>
      <article class="card s3"><h3>Bot calls</h3><p class="big num" id="bxRec"></p><p class="fine num" id="bxRecNote"></p><p class="fine" id="bxCall"></p></article>
      <div class="s12 strip" id="bxStrip" aria-label="Recent rounds"></div>
      <div class="s12 grid" id="bxSrv" style="padding:0"></div>
      <article class="card s8"><header class="card-h"><h3>Price · last 45 minutes</h3>
        <span class="legend"><i class="sw" style="--c:#5fe0c8"></i>BTC <i class="sw dash" style="--c:#ffb03b"></i>Target, current round</span></header>
        <canvas class="chart" id="bxChart" style="height:280px"></canvas></article>
      <article class="card s4"><header class="card-h"><h3>Chance it closes up</h3></header>
        <canvas id="bxGauge" style="height:150px;width:100%"></canvas>
        <canvas id="bxVortex" style="height:160px;width:100%" aria-hidden="true"></canvas>
        <p class="fine">Green particles are the share of outcomes that finish above target.</p></article>
      <article class="card s5"><header class="card-h"><h3>Last 48 rounds</h3><span class="fine num" id="bxUpShare"></span></header>
        <div class="heat" id="bxHeat"></div>
        <p class="fine">Green closed up, red closed down. Brighter means a bigger move. ✓ and ✗ mark the bot's calls.</p></article>
      <article class="card s7"><header class="card-h"><h3>Recorder</h3><span class="fine">A line every 30 seconds</span></header>
        <pre class="log" id="bxLog" tabindex="0"></pre></article>
      <article class="card s12"><header class="card-h"><h3>How it works</h3></header>
        <p class="prose">Each round is one of Kalshi's 15-minute "BTC price up?" markets. The target is the previous round's settlement, and a round settles on the 60-second average of the CF Benchmarks index before the close.
        Every 2 seconds the server reads BTC from three exchanges and Kalshi's prices. The model turns distance-to-target and recent volatility into odds. With 10 minutes left it records its odds next to Kalshi's, so you can see which was more accurate.
        It paper-trades only when its odds beat Kalshi's ask by 4¢ or more after Kalshi's fee, never on contracts under 10¢ or over 90¢, and only once it has 20 minutes of prices to judge volatility. If Kalshi already prices rounds well, it will rarely trade. That would mean there's no easy edge here.</p></article>
    </div>`;
    el.querySelectorAll('[data-speed]').forEach((b) =>
      b.addEventListener('click', () => {
        B.speed = +b.dataset.speed;
        el.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      })
    );
    lastText = 0;
  }

  CM.panels['btc-15m'] = {
    eyebrow: 'Recorder · BTC 15-minute rounds',
    sub: 'Every 15-minute BTC up/down round: the median price across three exchanges, the target, the implied Yes price, the bot’s call and the result.',
    status: () => (B.price ? `${f.usd0(B.price)} · ${B.mode === 'live' ? 'live' : 'sim'}` : 'connecting'),
    summary: () => {
      const calls = B.rounds.filter((r) => r.hit !== undefined);
      const hits = calls.filter((r) => r.hit).length;
      const left = B.cur ? (B.cur.start + ROUND - B.vt) / 1000 : 0;
      return `BTC ${B.price ? f.usd(B.price) : '—'} (${B.mode === 'live' ? `live, ${B.feeds}/3 feeds` : 'simulated feed'}). Round ${B.cur ? B.cur.ticker : '—'} has ${f.mmss(left)} left. Calls ${hits}–${calls.length - hits}.`;
    },
    mount(el) {
      root = el;
      mountInner(el);
      lastFrame = 0;
      raf = requestAnimationFrame(loop);
    },
    unmount() {
      root = null;
      cancelAnimationFrame(raf);
    },
  };
})();
