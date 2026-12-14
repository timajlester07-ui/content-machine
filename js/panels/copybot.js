/*
 * Copy Bot: paper copy-trading of Solana wallets under the owner's written rules.
 * Runs on the Jarvis server; this panel shows what it's doing and lets the owner approve things.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const SERVER = !!(CM.server && CM.server.copy);
  const esc = CM.esc;
  let root = null;
  let st = null;
  let err = '';

  // Wallet search only finds wallets to test, so a slow Solana network there never stops copies.
  const SEARCH_FEED = 'Solana RPC (wallet search)';
  const blockingFeeds = (s) => Object.entries((s && s.feedDown) || {}).filter(([k]) => k !== SEARCH_FEED);
  const searchSlowed = (s) => {
    if (!s) return '';
    const tip = s.ownRpc ? '' : ' A free Helius key (SOLANA_RPC_URL) would make it faster.';
    if (s.searchRestUntil) return `the free Solana network is limiting requests, so it rests until ${new Date(s.searchRestUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.${tip}`;
    const down = (s.feedDown || {})[SEARCH_FEED];
    return down ? `Solana network ${down}.${tip}` : '';
  };

  async function pull() {
    try {
      const r = await fetch('/api/copy', { cache: 'no-store' });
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
    setInterval(() => (root ? pull() : null), 8000);
    setInterval(() => (!root ? pull() : null), 120000);
  }

  const $ = (id) => root.querySelector('#' + id);
  const pct = (x) => (x == null ? '—' : Math.round(x * 100) + '%');
  const money = (x) => (x == null ? '—' : f.signed(x));
  const when = (t) => new Date(t).toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const link = (txt, url) => (url && /^https:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(txt)}</a>` : esc(txt));

  function render() {
    if (!root) return;
    if (!SERVER) {
      $('cbSrc').textContent = 'Needs the Jarvis server';
      $('cbSrc').className = 'pill is-warn';
      $('cbNote').textContent = 'The copy bot runs on the Jarvis server on your Mac. Start it with start-jarvis.command and open Jarvis from there.';
      return;
    }
    if (!st || st.error) {
      $('cbSrc').textContent = 'Connecting';
      $('cbSrc').className = 'pill is-warn';
      $('cbNote').textContent = err || 'Starting…';
      return;
    }
    if (!$('cbGrid')) build();
    const feeds = blockingFeeds(st);
    const slow = searchSlowed(st);
    $('cbSrc').textContent = feeds.length ? 'Data problem' : 'Paper · real data';
    $('cbSrc').className = 'pill ' + (feeds.length ? 'is-warn' : 'is-on');
    $('cbNote').textContent = feeds.length
      ? `Not trading while a data feed is down: ${feeds.map(([k, v]) => `${k} (${v})`).join(', ')}.`
      : 'Watches wallets that passed the copier replay test, copies only when every check passes, and manages exits itself. Paper money, no real orders.' +
        (slow ? ` Wallet search is slowed: ${slow}` : '');

    // Banners: rule break, alerts, proposals.
    const banners = [];
    if (st.entriesBlocked) banners.push(`<div class="banner stop"><b>New entries stopped.</b> ${esc(st.entriesBlocked)} <button class="btn small" type="button" data-act="resume">I've reviewed it, resume</button></div>`);
    for (const a of st.alerts.filter((x) => x.level !== 'info').slice(0, 3)) banners.push(`<div class="banner ${a.level === 'stop' ? 'stop' : 'warn'}">${esc(a.msg)} <span class="fine">${when(a.t)}</span></div>`);
    for (const p of st.proposals) banners.push(`<div class="banner info"><b>Proposal:</b> ${esc(p.what)}. ${esc(p.evidence)} ${esc(p.effect || '')} <span class="fine">(${p.trades} signals)</span> <button class="btn small" type="button" data-act="approve" data-id="${esc(p.id)}">Approve</button> <button class="btn small" type="button" data-act="reject" data-id="${esc(p.id)}">Reject</button></div>`);
    for (const w of st.wallets.needsOwner) banners.push(`<div class="banner info"><b>Wallet needs you:</b> ${esc(w.short)}: ${esc(w.reasons.join('; '))} <button class="btn small" type="button" data-act="wallet" data-addr="${esc(w.addr)}">Approve it</button></div>`);
    $('cbBanners').innerHTML = banners.join('');

    const a = st.account;
    $('cbState').textContent = st.running ? 'On' : 'Paused';
    $('cbState').className = 'pill ' + (st.running ? 'is-on' : '');
    $('cbToggle').textContent = st.running ? 'Pause new copies' : 'Resume';
    $('cbEquity').textContent = f.usd(a.equity);
    const chg = $('cbChange');
    chg.textContent = `${f.signed(a.equity - a.start)} (${f.pct((a.equity - a.start) / a.start)}) since ${f.usd0(a.start)} start · today ${f.signed(a.equity - a.dayStart)}`;
    chg.className = 'fine num ' + (a.equity >= a.start ? 'up' : 'down');

    const o = st.owner;
    $('cbLimits').innerHTML = [
      ['Risk per trade', `${o.riskPct * 100}% (SMALL ${o.riskPct * o.smallRiskFactor * 100}%)`],
      ['Open positions', `${st.open.length} of ${o.maxOpen}`],
      ['In SMALL tokens', `max ${o.maxSmallPct * 100}%`],
      ['Daily loss limit', `${o.dailyLossPct * 100}%`],
      ['Stops', `LARGE ${pct(st.adaptive.stop.LARGE)} · MID ${pct(st.adaptive.stop.MID)} · SMALL ${pct(st.adaptive.stop.SMALL)}`],
    ].map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join('');

    const W = st.wallets;
    $('cbWallets').innerHTML = `
      <div class="mini-row">
        <div class="mini"><span class="eyebrow">Approved</span><b class="num">${W.approved.length}</b><span class="fine">passed the copier replay</span></div>
        <div class="mini"><span class="eyebrow">Rejected</span><b class="num">${W.rejected}</b><span class="fine">failed a test</span></div>
        <div class="mini"><span class="eyebrow">Waiting</span><b class="num">${W.candidates}</b><span class="fine">candidates to test${W.retrying ? ` · ${W.retrying} retrying (network gaps)` : ''}</span></div>
        <div class="mini"><span class="eyebrow">Needs you</span><b class="num">${W.needsOwner.length}</b><span class="fine">win rate over 80%</span></div>
      </div>
      ${W.approved.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Wallet</th><th>Tiers</th><th class="r">Copier replay</th><th>Status</th></tr></thead><tbody>${W.approved.map((w) => `<tr><td class="num">${esc(w.short)}</td><td>${w.tiers.join(', ')}</td><td class="r num">${w.tiers.map((t) => `${t}: ${money(w.replay[t].net)} / ${w.replay[t].n}`).join(' · ')}</td><td>${w.paused ? `<span class="tag down">paused: ${esc(w.paused)}</span>` : '<span class="tag up">watching</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No wallet has passed the replay test yet. Most fail: that is the point of the test.</p>'}
      ${W.rejectedReasons.length ? `<p class="fine">Most common reasons wallets fail: ${W.rejectedReasons.map(([r, n]) => `${esc(r)} (${n})`).join(' · ')}</p>` : ''}`;

const soloTag = (x) => (x.solo ? ' <span class="tag">1 wallet · half size</span>' : '');
    $('cbOpen').innerHTML = st.open.length
      ? `<table class="tbl"><thead><tr><th>Token</th><th>Tier</th><th class="r">Size</th><th class="r">Entry → now</th><th class="r">Stop</th><th class="r">P/L</th><th>Wallets sold</th></tr></thead><tbody>${st.open
          .map((p) => `<tr><td>${link(p.sym, p.url)}</td><td>${p.tier}${soloTag(p)}</td><td class="r num">${f.usd(p.size)}</td><td class="r num">${p.entry.toPrecision(3)} → ${p.mark.toPrecision(3)}</td><td class="r num">${p.stop.toPrecision(3)}${p.half ? ' (half sold)' : ''}</td><td class="r num ${p.pnl >= 0 ? 'up' : 'down'}">${money(p.pnl)}</td><td class="num">${p.walletsSold} of ${p.wallets}</td></tr>`)
          .join('')}</tbody></table>`
      : '<p class="empty">Nothing open. The default answer to every trade is no.</p>';

    $('cbTiers').innerHTML = `<table class="tbl"><thead><tr><th>Tier</th><th class="r">Trades</th><th class="r">Win rate</th><th class="r">Avg win</th><th class="r">Avg loss</th><th class="r">Per trade</th><th>Going live</th></tr></thead><tbody>${['LARGE', 'MID', 'SMALL']
      .map((t) => {
        const x = st.tierStats[t];
        return `<tr><td>${t}${st.paused.tiers[t] ? ' <span class="tag down">stopped</span>' : ''}</td><td class="r num">${x.n}</td><td class="r num">${pct(x.winRate)}</td><td class="r num">${money(x.avgWin)}</td><td class="r num">${money(x.avgLoss)}</td><td class="r num ${(x.perTrade || 0) >= 0 ? 'up' : 'down'}">${money(x.perTrade)}</td><td class="fine">${esc(st.golive[t])}</td></tr>`;
      })
      .join('')}</tbody></table>`;

    $('cbSignals').innerHTML = `<thead><tr><th>Time</th><th>Token</th><th>Tier</th><th>Wallet</th><th>Decision</th></tr></thead><tbody>${
      st.signals
        .slice(0, 20)
        .map((g) => `<tr><td class="num">${when(g.t)}</td><td>${link(g.sym || '?', g.url)}</td><td>${g.tier || ''}</td><td class="num">${esc(g.wallet)}</td><td>${g.decision === 'copy' ? `<span class="tag up">copied</span>${soloTag(g)}` : `${g.ghost ? '<span class="tag">would have traded</span> ' : ''}<span class="fine">${esc(g.failed || 'skipped')}</span>`}</td></tr>`)
        .join('') || '<tr><td colspan="5" class="empty">Every buy from an approved wallet lands here, copied or skipped, with the reason.</td></tr>'
    }</tbody>`;

    $('cbClosed').innerHTML = `<thead><tr><th>Closed</th><th>Token</th><th>Tier</th><th>Exit</th><th class="r">P/L after fees</th></tr></thead><tbody>${
      st.closed
        .slice()
        .reverse()
        .slice(0, 15)
        .map((c) => `<tr><td class="num">${when(c.closedAt)}</td><td>${link(c.sym, c.url)}</td><td>${c.tier}${soloTag(c)}</td><td>${esc(c.why)}</td><td class="r num ${c.pnl >= 0 ? 'up' : 'down'}">${money(c.pnl)} <small>${f.pct(c.pct)}</small></td></tr>`)
        .join('') || '<tr><td colspan="5" class="empty">No closed copies yet.</td></tr>'
    }</tbody>`;

    const G = st.ghosts || { open: [], closed: [], byRule: [], overall: { n: 0 } };
    const so = st.soloStats || { solo: { n: 0 }, multi: { n: 0 } };
    const statLine = (x) => (x.n ? `${x.n} trades · ${pct(x.winRate)} wins · <span class="${x.net >= 0 ? 'up' : 'down'}">${money(x.net)}</span> after fees` : 'no trades yet');
    $('cbGhosts').innerHTML = `
      <div class="mini-row">
        <div class="mini"><span class="eyebrow">One-wallet copies</span><b class="num">${so.solo.n}</b><span class="fine">${statLine(so.solo)}</span></div>
        <div class="mini"><span class="eyebrow">Two+ wallet copies (SMALL)</span><b class="num">${so.multi.n}</b><span class="fine">${statLine(so.multi)}</span></div>
        <div class="mini"><span class="eyebrow">Would have traded</span><b class="num">${G.overall.n}</b><span class="fine">${G.overall.n ? statLine(G.overall) : 'finished near misses'}${G.open.length ? ` · ${G.open.length} still running` : ''}</span></div>
      </div>
      <p class="fine">Signals that passed every check but one. They're followed with the same exits and fees, with no money, to show what each rule costs or saves.</p>
      ${G.byRule.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Blocked only by</th><th class="r">Signals</th><th class="r">Would have won</th><th class="r">Net if taken</th></tr></thead><tbody>${G.byRule.map((r) => `<tr><td>${esc(r.rule)}</td><td class="r num">${r.n}</td><td class="r num">${r.wins} (${pct(r.winRate)})</td><td class="r num ${r.net >= 0 ? 'up' : 'down'}">${money(r.net)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${G.open.length || G.closed.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Token</th><th>Tier</th><th>Blocked by</th><th>Result</th><th class="r">P/L if taken</th></tr></thead><tbody>${[
        ...G.open.map((g) => `<tr><td>${link(g.sym, g.url)}</td><td>${g.tier}</td><td class="fine">${esc(g.detail)}</td><td><span class="tag">running</span></td><td class="r num ${g.pnl >= 0 ? 'up' : 'down'}">${money(g.pnl)}</td></tr>`),
        ...G.closed.slice(0, 15).map((g) => `<tr><td>${link(g.sym, g.url)}</td><td>${g.tier}</td><td class="fine">${esc(g.detail)}</td><td>${esc(g.why)}</td><td class="r num ${g.pnl >= 0 ? 'up' : 'down'}">${money(g.pnl)} <small>${f.pct(g.pct)}</small></td></tr>`),
      ].join('')}</tbody></table></div>` : '<p class="empty">None yet. They start once wallets are approved and buying.</p>'}`;

    $('cbReviews').innerHTML = st.reviews.length
      ? st.reviews.map((r) => `<li><span class="tag ${r.kind === 'rule break' ? 'down' : ''}">${esc(r.kind)}</span> <b>${esc(r.sym)}</b> ${money(r.pnl)}: weakest check ${esc(r.weakest)}; ${r.lateEntry ? 'late entry; ' : ''}exit ${esc(r.exit)}${r.breaks.length ? '; ' + esc(r.breaks.join('; ')) : ''}</li>`).join('')
      : '<li class="empty">Each losing trade gets a short review here.</li>';
    $('cbChanges').innerHTML = st.changes.length
      ? st.changes.map((c) => `<li><time class="num">${esc(c.date)}</time><span><b>${esc(c.what)}</b>. ${esc(c.evidence)} (${c.trades} trades)</span></li>`).join('')
      : '<li class="empty">Every change the bot makes to itself is logged here with its evidence. Nothing changes before 30 trades.</li>';

    const wk = st.weekly;
    $('cbWeekly').innerHTML = !wk
      ? '<p class="empty">The first weekly review runs a week after the bot starts.</p>'
      : `<p class="fine">${when(wk.t)} · ${wk.trades} trades${wk.enough ? '' : ' (under 30: patterns are noise, no changes made)'}</p>${
          wk.enough
            ? `<ul class="cardlist">${(wk.weakInLosers || []).map((x) => `<li>${esc(x.check)}: weaker in losers (${pct(x.losers)} room) than winners (${pct(x.winners)})</li>`).join('')}<li>Winners that ran 1 stop-distance higher after the exit: ${wk.cutEarly}</li><li>Losers that closed well past their stop: ${wk.heldTooLong}</li>${Object.entries(wk.rules || {}).map(([k, b]) => `<li>${esc(k)}: blocked ${b.blocked}; would have won ${b.blockedWinners} (${f.usd(b.missedProfit)}), saved ${f.usd(b.savedLosses)}</li>`).join('')}</ul>`
            : ''
        }`;

    $('cbThoughts').innerHTML = st.thoughts
      .slice(-14)
      .reverse()
      .map((t) => `<li><time class="num">${when(t.t)}</time><span>${esc(t.msg)}</span></li>`)
      .join('');
    CM.lineChart($('cbChart'), st.equityCurve, { color: '#ffb347', yFmt: (y) => f.usd0(y), xFmt: f.hm, ref: st.account.start, refColor: '#8b8a85', refLabel: 'start', empty: 'The equity curve starts with the first copy.' });
  }

  function build() {
    $('cbBody').innerHTML = `
      <div id="cbBanners" class="banners"></div>
      <div class="grid" id="cbGrid">
        <article class="card s4"><header class="card-h"><h3>Paper account</h3><span class="pills"><span class="pill" id="cbState"></span><span class="pill">Paper</span></span></header>
          <p class="big num" id="cbEquity"></p><p class="fine num" id="cbChange"></p>
          <div class="row"><button class="btn primary" id="cbToggle" type="button"></button><button class="btn" type="button" data-act="review">Run review now</button></div></article>
        <article class="card s4"><header class="card-h"><h3>Your limits</h3><span class="fine">fixed: the bot can't change these</span></header><dl class="kv" id="cbLimits"></dl></article>
        <article class="card s4"><header class="card-h"><h3>Equity</h3></header><canvas class="chart" id="cbChart" style="height:150px"></canvas></article>
        <article class="card s12"><header class="card-h"><h3>Wallets</h3><span class="fine">ranked only by what a copier would have made</span></header><div id="cbWallets"></div></article>
        <article class="card s12"><header class="card-h"><h3>Open copies</h3></header><div class="tbl-wrap" id="cbOpen"></div></article>
        <article class="card s12"><header class="card-h"><h3>Results by tier</h3><span class="fine">100 paper trades per tier before going live is even considered</span></header><div class="tbl-wrap" id="cbTiers"></div></article>
        <article class="card s7"><header class="card-h"><h3>Signals</h3><span class="fine">every buy from an approved wallet</span></header><div class="tbl-wrap"><table class="tbl" id="cbSignals"></table></div></article>
        <article class="card s5"><header class="card-h"><h3>Closed copies</h3></header><div class="tbl-wrap"><table class="tbl" id="cbClosed"></table></div></article>
        <article class="card s12"><header class="card-h"><h3>One-wallet copies and "would have traded"</h3><span class="fine">your Dec 1 changes: is one wallet enough, and which rules cost money?</span></header><div id="cbGhosts"></div></article>
        <article class="card s6"><header class="card-h"><h3>Loss reviews</h3></header><ul class="cardlist" id="cbReviews"></ul></article>
        <article class="card s6"><header class="card-h"><h3>Changes it made to itself</h3></header><ol class="thoughts" id="cbChanges"></ol></article>
        <article class="card s6"><header class="card-h"><h3>Weekly review</h3></header><div id="cbWeekly"></div></article>
        <article class="card s6"><header class="card-h"><h3>What it's thinking</h3></header><ol class="thoughts" id="cbThoughts"></ol></article>
      </div>`;
    $('cbToggle').addEventListener('click', () => post('/api/copy/running', { running: !(st && st.running) }));
    $('cbBody').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'resume') post('/api/copy/resume');
      if (act === 'approve' || act === 'reject') post('/api/copy/proposal', { id: b.dataset.id, approve: act === 'approve' });
      if (act === 'wallet') post('/api/copy/approve-wallet', { addr: b.dataset.addr });
      if (act === 'review') post('/api/copy/review');
    });
  }

  CM.panels['copy-bot'] = {
    eyebrow: 'Dashboard · copy trading, paper',
    sub: 'Copies buys from wallets that passed a copier replay test, only when every check passes. Your rules, your limits. Paper money.',
    status: () => {
      if (!SERVER) return 'needs server';
      if (!st || st.error) return 'starting';
      return `${st.wallets.approved.length} wallets · ${f.usd0(st.account.equity)}`;
    },
    summary: () => {
      if (!SERVER || !st || st.error) return 'The copy bot runs on the Jarvis server.';
      const o = st.overall;
      return `Copy bot: ${st.wallets.approved.length} wallets approved out of ${st.wallets.approved.length + st.wallets.rejected} tested, ${st.wallets.candidates} waiting. ${st.open.length} open, ${o.n} closed, net ${f.signed(o.net)} after fees. Paper account ${f.usd(st.account.equity)}.${st.entriesBlocked ? ' New entries are stopped: ' + st.entriesBlocked : ''}`;
    },
    waiting: () => {
      if (!SERVER || !st || st.error) return [];
      const out = [];
      if (st.entriesBlocked) out.push({ key: 'cb-stop', title: 'New copies are stopped', sub: st.entriesBlocked, acts: [{ label: "I've reviewed it, resume", primary: true, run: () => post('/api/copy/resume') }] });
      for (const p of st.proposals) {
        out.push({
          key: 'cb' + p.id,
          title: p.what,
          sub: [p.evidence, p.effect, p.trades ? `(${p.trades} signals)` : ''].filter(Boolean).join(' '),
          acts: [{ label: 'Approve', primary: true, run: () => post('/api/copy/proposal', { id: p.id, approve: true }) }, { label: 'Reject', run: () => post('/api/copy/proposal', { id: p.id, approve: false }) }],
        });
      }
      for (const w of st.wallets.needsOwner) out.push({ key: 'cbw' + w.addr, title: `Wallet ${w.short} needs your OK`, sub: w.reasons.join('; '), acts: [{ label: 'Approve it', primary: true, run: () => post('/api/copy/approve-wallet', { addr: w.addr }) }] });
      return out;
    },
    health: () => {
      if (!SERVER) return { ok: false, text: 'Needs the Jarvis server' };
      if (!st) return err ? { ok: false, text: err } : { ok: null, text: 'Connecting' };
      if (st.error) return { ok: false, text: st.error };
      const feeds = blockingFeeds(st).map(([k]) => k);
      if (feeds.length) return { ok: false, running: !!st.running, text: `Data feed down: ${feeds.join(', ')}` };
      if (st.entriesBlocked) return { ok: false, running: !!st.running, text: 'New copies stopped until you review' };
      if (!st.running) return { ok: true, running: false, text: 'Paused by you' };
      return { ok: true, running: true, text: searchSlowed(st) ? 'Running · wallet search slowed by the free Solana network' : 'Running' };
    },
    mount(el) {
      root = el;
      el.innerHTML = `<div class="src-row"><span class="pill" id="cbSrc"></span><span class="fine" id="cbNote"></span></div><div id="cbBody"></div>`;
      render();
      if (SERVER) pull();
    },
    unmount() {
      root = null;
    },
    resize: render,
  };
})();
