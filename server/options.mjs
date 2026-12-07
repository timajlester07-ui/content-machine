// Options bot: put credit spreads on SPY and QQQ, traded on an Alpaca PAPER account.
//
// Orders go to Alpaca's paper trading API, which fills them against real market quotes, so
// prices, spreads and fills are real while the money is not. The bot refuses to run against a
// live (real-money) Alpaca account.
//
// Strategy, all set in .env (see .env.example):
//   Entry: about 30-45 days to expiration, sell the put nearest 0.20 delta, buy the put $5 below,
//          only if the credit is at least 20% of the width and both legs have tight quotes.
//   Exit:  take profit at 50% of the credit, stop when the spread costs 2x the credit to close,
//          or close at 21 days to expiration so it never sits through expiration week.
// Accuracy: every spread records its odds at entry (from the short put's delta), so the
// dashboard can compare the win rate the market priced in with the one the bot actually got.

const env = (k, d) => (process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);
const numEnv = (k, d) => Number(env(k, d));

function config() {
  return {
    key: env('ALPACA_API_KEY_ID', env('APCA_API_KEY_ID', '')),
    secret: env('ALPACA_API_SECRET_KEY', env('APCA_API_SECRET_KEY', '')),
    trading: env('ALPACA_BASE_URL', 'https://paper-api.alpaca.markets').replace(/\/$/, ''),
    data: 'https://data.alpaca.markets',
    feed: env('ALPACA_OPTIONS_FEED', 'indicative'), // free feed; set to opra if you pay for it
    symbols: env('OPTIONS_SYMBOLS', 'SPY,QQQ').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean),
    qty: numEnv('OPTIONS_QTY', 1),
    maxOpen: numEnv('OPTIONS_MAX_OPEN', 4),
    dteMin: numEnv('OPTIONS_DTE_MIN', 30),
    dteMax: numEnv('OPTIONS_DTE_MAX', 45),
    delta: numEnv('OPTIONS_SHORT_DELTA', 0.25), // owner, Dec 7 (was 0.20): at 0.20 the credit never reached 20% of the width in a calm market
    deltaBand: 0.06, // accept 0.19-0.31 when 0.25 itself isn't listed
    width: numEnv('OPTIONS_WIDTH', 5),
    minCreditPct: numEnv('OPTIONS_MIN_CREDIT_PCT', 0.2),
    maxLegSpread: numEnv('OPTIONS_MAX_LEG_SPREAD', 0.5), // widest bid/ask allowed on a leg. The free 'indicative' feed
    // shows SPY/QQQ options far wider than they trade, so $0.15 blocked every entry (owner raised it to $0.50, Dec 1).
    takeProfit: numEnv('OPTIONS_TAKE_PROFIT', 0.5),
    stopMult: numEnv('OPTIONS_STOP_MULT', 2),
    exitDte: numEnv('OPTIONS_EXIT_DTE', 21),
    entryStart: 10 * 60, // 10:00 ET, after the opening rush
    entryEnd: 15 * 60 + 30, // 15:30 ET
    entryFillMin: 10, // cancel an unfilled entry after this many minutes
    closeFillMin: 5,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ETF = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
function etNow() {
  const p = Object.fromEntries(ETF.formatToParts(new Date(Date.now())).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
const toUTC = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const addDays = (iso, n) => new Date(toUTC(iso) + n * 864e5).toISOString().slice(0, 10);
const dte = (exp) => Math.round((toUTC(exp) - toUTC(etNow().date)) / 864e5);
const money = (n) => (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);

/** OCC symbol, e.g. SPY260116P00580000 → { root, exp, type, strike }. */
export function parseOCC(sym) {
  const m = /^([A-Z.]{1,6})(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(sym);
  if (!m) return null;
  return { root: m[1], exp: `20${m[2]}-${m[3]}-${m[4]}`, type: m[5], strike: Number(m[6]) / 1000 };
}

// Black-Scholes put delta, used only when the feed has no Greeks for a contract.
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
function putDelta(S, K, years, iv, r = 0.04) {
  if (!(S > 0 && K > 0 && years > 0 && iv > 0)) return null;
  const d1 = (Math.log(S / K) + (r + (iv * iv) / 2) * years) / (iv * Math.sqrt(years));
  return normCdf(d1) - 1;
}

export function createOptionsBot({ readJSON, writeJSON }) {
  const C = config();
  const configured = !!(C.key && C.secret);
  const paperOnly = /paper-api\.alpaca\.markets/.test(C.trading);
  let s = null;
  let busy = false;
  let clock = null;
  let clockAt = 0;
  let account = null;
  let accountAt = 0;
  let lastError = '';
  let lastReconcile = 0;
  const lastAttempt = {};

  const fresh = () => ({ v: 1, running: true, startedAt: Date.now(), spreads: [], thoughts: [], equity: [], entries: {} });
  const save = () => writeJSON('options.json', s).catch(() => {});
  const think = (msg) => {
    s.thoughts.push({ t: Date.now(), msg });
    if (s.thoughts.length > 80) s.thoughts.splice(0, s.thoughts.length - 80);
  };

  async function api(base, path, opts = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    try {
      const r = await fetch(base + path, {
        method: opts.method || 'GET',
        signal: ctl.signal,
        headers: { 'APCA-API-KEY-ID': C.key, 'APCA-API-SECRET-KEY': C.secret, accept: 'application/json', ...(opts.body ? { 'content-type': 'application/json' } : {}) },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
      const text = await r.text();
      let j = null;
      try {
        j = text ? JSON.parse(text) : null;
      } catch {
        /* not JSON */
      }
      if (!r.ok) throw new Error(`Alpaca ${r.status}: ${(j && (j.message || j.msg)) || text.slice(0, 140)}`);
      return j;
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'Alpaca timed out' : e.message === 'fetch failed' ? "couldn't reach Alpaca" : e.message);
    } finally {
      clearTimeout(timer);
    }
  }

  const quote = (snap) => {
    const q = (snap && snap.latestQuote) || {};
    const bid = Number(q.bp) || 0;
    const ask = Number(q.ap) || 0;
    return { bid, ask, mid: ask > 0 ? (bid + ask) / 2 : null };
  };

  async function underlyingPrice(sym) {
    const j = await api(C.data, `/v2/stocks/${encodeURIComponent(sym)}/snapshot?feed=iex`);
    const p = Number(j?.latestTrade?.p) || Number(j?.minuteBar?.c) || Number(j?.dailyBar?.c);
    if (!p) throw new Error(`no price for ${sym}`);
    return p;
  }

  async function chain(sym, params) {
    const out = {};
    let token = null;
    do {
      const q = new URLSearchParams({ feed: C.feed, type: 'put', limit: '1000', ...params });
      if (token) q.set('page_token', token);
      const j = await api(C.data, `/v1beta1/options/snapshots/${encodeURIComponent(sym)}?${q}`);
      Object.assign(out, (j && j.snapshots) || {});
      token = j && j.next_page_token;
    } while (token && Object.keys(out).length < 6000);
    return out;
  }

  async function snapshots(symbols) {
    const out = {};
    for (let i = 0; i < symbols.length; i += 100) {
      const q = new URLSearchParams({ symbols: symbols.slice(i, i + 100).join(','), feed: C.feed });
      const j = await api(C.data, `/v1beta1/options/snapshots?${q}`);
      Object.assign(out, (j && j.snapshots) || {});
    }
    return out;
  }

  const active = () => s.spreads.filter((x) => ['opening', 'open', 'closing'].includes(x.status));
  const closed = () => s.spreads.filter((x) => x.status === 'closed');

  /* ---------- entries ---------- */
  async function tryEntry(sym, today) {
    lastAttempt[sym] = Date.now();
    const px = await underlyingPrice(sym);
    const snaps = await chain(sym, {
      expiration_date_gte: addDays(today, C.dteMin),
      expiration_date_lte: addDays(today, C.dteMax),
      strike_price_gte: String(Math.floor(px * 0.75)),
      strike_price_lte: String(Math.ceil(px)),
    });
    const rows = [];
    for (const [osym, snap] of Object.entries(snaps)) {
      const o = parseOCC(osym);
      if (!o || o.type !== 'P') continue;
      const q = quote(snap);
      const iv = Number(snap.impliedVolatility) || null;
      let delta = snap.greeks && snap.greeks.delta != null ? Number(snap.greeks.delta) : null;
      if (delta == null && iv) delta = putDelta(px, o.strike, Math.max(dte(o.exp), 1) / 365, iv);
      rows.push({ sym: osym, ...o, ...q, delta, iv });
    }
    const target = (C.dteMin + C.dteMax) / 2;
    const exps = [...new Set(rows.map((r) => r.exp))].filter((e) => !active().some((x) => x.underlying === sym && x.exp === e));
    if (!exps.length) return think(`${sym}: no new expiration ${C.dteMin}–${C.dteMax} days out (or already holding each one).`);
    const exp = exps.sort((a, b) => Math.abs(dte(a) - target) - Math.abs(dte(b) - target))[0];
    const puts = rows.filter((r) => r.exp === exp);
    const short = puts
      .filter((r) => r.delta != null && Math.abs(-r.delta - C.delta) <= C.deltaBand && r.bid > 0)
      .sort((a, b) => Math.abs(-a.delta - C.delta) - Math.abs(-b.delta - C.delta))[0];
    if (!short) return think(`${sym} ${exp}: no put near ${C.delta.toFixed(2)} delta with a bid.`);
    const long = puts.find((r) => Math.abs(r.strike - (short.strike - C.width)) < 1e-6);
    if (!long || !(long.ask > 0)) return think(`${sym} ${exp}: no quoted $${short.strike - C.width} put to buy.`);
    const legSpread = Math.max(short.ask - short.bid, long.ask - long.bid);
    if (legSpread > C.maxLegSpread) return think(`${sym} ${exp} ${short.strike}/${long.strike}: quotes too wide ($${legSpread.toFixed(2)}), skipped.`);
    const credit = Math.floor((short.mid - long.mid) * 100) / 100;
    if (credit < C.minCreditPct * C.width) {
      return think(`${sym} ${exp} ${short.strike}/${long.strike}: credit $${credit.toFixed(2)} is under ${Math.round(C.minCreditPct * 100)}% of the $${C.width} width, skipped.`);
    }
    const order = await api(C.trading, '/v2/orders', {
      method: 'POST',
      body: {
        order_class: 'mleg',
        qty: String(C.qty),
        type: 'limit',
        limit_price: (-credit).toFixed(2), // negative = credit received
        time_in_force: 'day',
        legs: [
          { symbol: short.sym, ratio_qty: '1', side: 'sell', position_intent: 'sell_to_open' },
          { symbol: long.sym, ratio_qty: '1', side: 'buy', position_intent: 'buy_to_open' },
        ],
      },
    });
    const pop = 1 - Math.abs(short.delta);
    s.spreads.push({
      id: order.id, status: 'opening', underlying: sym, exp, shortSym: short.sym, longSym: long.sym, shortK: short.strike, longK: long.strike,
      width: C.width, qty: C.qty, limitCredit: credit, placedAt: Date.now(), pop, deltaAtEntry: short.delta, ivAtEntry: short.iv, priceAtEntry: px,
    });
    s.entries[sym] = today;
    think(`Placed ${sym} ${exp} ${short.strike}/${long.strike} put spread for a $${credit.toFixed(2)} credit (${Math.round(pop * 100)}% odds the short put expires worthless, max loss ${money((C.width - credit) * 100 * C.qty)}). ${sym} at $${px.toFixed(2)}.`);
  }

  /* ---------- orders in flight ---------- */
  async function checkOrders() {
    for (const x of s.spreads) {
      if (x.status === 'opening') {
        const o = await api(C.trading, `/v2/orders/${x.id}`);
        if (o.status === 'filled') {
          x.status = 'open';
          x.credit = Math.abs(Number(o.filled_avg_price)) || x.limitCredit;
          x.openedAt = Date.parse(o.filled_at) || Date.now();
          think(`Filled: ${x.underlying} ${x.shortK}/${x.longK} for $${x.credit.toFixed(2)} credit.`);
        } else if (['canceled', 'expired', 'rejected'].includes(o.status)) {
          x.status = 'void';
          think(`${x.underlying} ${x.shortK}/${x.longK} entry ${o.status}${o.status === 'rejected' && o.reject_reason ? ': ' + o.reject_reason : ''}.`);
        } else if (Date.now() - x.placedAt > C.entryFillMin * 60000) {
          await api(C.trading, `/v2/orders/${x.id}`, { method: 'DELETE' }).catch(() => {});
          x.status = 'void';
          think(`${x.underlying} ${x.shortK}/${x.longK} didn't fill at $${x.limitCredit.toFixed(2)} in ${C.entryFillMin} min, canceled.`);
        }
      } else if (x.status === 'closing') {
        const o = await api(C.trading, `/v2/orders/${x.closeId}`);
        if (o.status === 'filled') {
          const debit = Math.abs(Number(o.filled_avg_price)) || x.closeLimit;
          finish(x, debit, x.closeWhy);
        } else if (['canceled', 'expired', 'rejected'].includes(o.status) || Date.now() - x.closePlacedAt > C.closeFillMin * 60000) {
          if (!['canceled', 'expired', 'rejected'].includes(o.status)) await api(C.trading, `/v2/orders/${x.closeId}`, { method: 'DELETE' }).catch(() => {});
          x.status = 'open';
          x.closeTries = (x.closeTries || 0) + 1;
          think(`Close order for ${x.underlying} ${x.shortK}/${x.longK} didn't fill; trying again at a more aggressive price.`);
        }
      }
    }
    s.spreads = s.spreads.filter((x) => x.status !== 'void' || Date.now() - x.placedAt < 864e5);
  }

  function finish(x, debit, why) {
    x.status = 'closed';
    x.debit = debit;
    x.closedAt = Date.now();
    x.why = why;
    x.pnl = (x.credit - debit) * 100 * x.qty;
    const maxLoss = (x.width - x.credit) * 100 * x.qty;
    const detail = x.pnl >= 0 ? `kept ${Math.round(((x.credit - debit) / x.credit) * 100)}% of the credit` : `${Math.round((-x.pnl / maxLoss) * 100)}% of the max loss`;
    think(`Closed ${x.underlying} ${x.shortK}/${x.longK} on ${why}: ${x.pnl >= 0 ? '+' : ''}${money(x.pnl)} (${detail}).`);
  }

  /* ---------- marking and exits ---------- */
  async function manageOpen(marketOpen) {
    const open = s.spreads.filter((x) => x.status === 'open');
    if (!open.length) return;
    const snaps = await snapshots(open.flatMap((x) => [x.shortSym, x.longSym]));
    for (const x of open) {
      const sh = quote(snaps[x.shortSym]);
      const lg = quote(snaps[x.longSym]);
      if (sh.mid == null || lg.mid == null) continue;
      x.mark = Math.max(0, sh.mid - lg.mid);
      x.markAt = Date.now();
      const g = snaps[x.shortSym] && snaps[x.shortSym].greeks;
      if (g && g.delta != null) x.deltaNow = Number(g.delta);
      x.dteNow = dte(x.exp);
      if (!marketOpen) continue;
      const why =
        x.mark <= x.credit * (1 - C.takeProfit) ? 'take profit' : x.mark >= x.credit * C.stopMult ? 'stop loss' : x.dteNow <= C.exitDte ? `${C.exitDte} days to expiration` : null;
      if (!why) continue;
      // Take profits patiently at the mid; get out of stops and time exits at the natural price.
      const natural = Math.max(0.01, sh.ask - lg.bid);
      const aggressive = why !== 'take profit' || (x.closeTries || 0) >= 2;
      const limit = Math.ceil((aggressive ? natural : x.mark) * 100) / 100;
      const order = await api(C.trading, '/v2/orders', {
        method: 'POST',
        body: {
          order_class: 'mleg', qty: String(x.qty), type: 'limit', limit_price: Math.max(0.01, limit).toFixed(2), time_in_force: 'day',
          legs: [
            { symbol: x.shortSym, ratio_qty: '1', side: 'buy', position_intent: 'buy_to_close' },
            { symbol: x.longSym, ratio_qty: '1', side: 'sell', position_intent: 'sell_to_close' },
          ],
        },
      });
      x.status = 'closing';
      x.closeId = order.id;
      x.closeLimit = limit;
      x.closePlacedAt = Date.now();
      x.closeWhy = why;
      think(`Closing ${x.underlying} ${x.shortK}/${x.longK} on ${why}: it costs $${x.mark.toFixed(2)} to close against the $${x.credit.toFixed(2)} credit. Limit $${limit.toFixed(2)}.`);
    }
  }

  // If a spread was closed by hand in the Alpaca dashboard, stop tracking it as open.
  async function reconcile() {
    lastReconcile = Date.now();
    const open = s.spreads.filter((x) => x.status === 'open');
    if (!open.length) return;
    const positions = (await api(C.trading, '/v2/positions')) || [];
    const held = new Set(positions.map((p) => p.symbol));
    for (const x of open) {
      if (!held.has(x.shortSym) && !held.has(x.longSym)) finish(x, x.mark != null ? x.mark : x.credit, 'closed outside Jarvis');
    }
  }

  async function tick() {
    if (busy || !s || !configured || !paperOnly) return;
    busy = true;
    try {
      if (!clock || Date.now() - clockAt > 5 * 60000) {
        clock = await api(C.trading, '/v2/clock');
        clockAt = Date.now();
      }
      const isOpen = !!clock.is_open;
      if (!account || isOpen || Date.now() - accountAt > 30 * 60000) {
        account = await api(C.trading, '/v2/account');
        accountAt = Date.now();
      }
      await checkOrders();
      if (isOpen || s.spreads.some((x) => x.status === 'open' && x.mark == null)) await manageOpen(isOpen);
      if (isOpen && Date.now() - lastReconcile > 10 * 60000) await reconcile();

      const et = etNow();
      const level = account && account.options_trading_level != null ? Number(account.options_trading_level) : null;
      if (isOpen && s.running && et.minutes >= C.entryStart && et.minutes <= C.entryEnd) {
        if (level != null && level < 3) {
          if (!s.thoughts.length || !s.thoughts[s.thoughts.length - 1].msg.includes('level 3')) think(`Your Alpaca paper account is at options level ${level}. Spreads need level 3: turn it on in the Alpaca dashboard under the paper account's settings.`);
        } else {
          for (const sym of C.symbols) {
            if (active().length >= C.maxOpen) break;
            if (s.entries[sym] === et.date) continue; // one new spread per symbol per day
            if (Date.now() - (lastAttempt[sym] || 0) < 5 * 60000) continue;
            try {
              await tryEntry(sym, et.date);
            } catch (e) {
              think(`${sym}: couldn't place an entry (${e.message}).`);
            }
            await sleep(300);
          }
        }
      }
      lastError = '';
    } catch (e) {
      lastError = e.message;
      const last = s.thoughts[s.thoughts.length - 1];
      if (!last || !last.msg.startsWith('Alpaca problem')) think(`Alpaca problem: ${e.message}. Retrying every minute.`);
    }
    if (account) {
      const eq = Number(account.equity);
      const last = s.equity[s.equity.length - 1];
      if (eq > 0 && (!last || Date.now() - last.x >= 15 * 60000)) {
        s.equity.push({ x: Date.now(), y: eq });
        if (s.equity.length > 3000) s.equity.splice(0, s.equity.length - 3000);
      }
    }
    busy = false;
    save();
  }

  function stats() {
    const c = closed();
    const wins = c.filter((x) => x.pnl > 0);
    const gw = wins.reduce((a, x) => a + x.pnl, 0);
    const gl = c.filter((x) => x.pnl <= 0).reduce((a, x) => a - x.pnl, 0);
    let peak = 0;
    let run = 0;
    let maxDD = 0;
    for (const x of c.slice().sort((a, b) => a.closedAt - b.closedAt)) {
      run += x.pnl;
      peak = Math.max(peak, run);
      maxDD = Math.max(maxDD, peak - run);
    }
    const expected = c.length ? c.reduce((a, x) => a + x.pop, 0) / c.length : null;
    return {
      n: c.length, wins: wins.length, gw, gl, net: gw - gl, maxDrawdown: maxDD,
      expectedWinRate: expected, actualWinRate: c.length ? wins.length / c.length : null,
      avgCredit: c.length ? c.reduce((a, x) => a + x.credit * 100 * x.qty, 0) / c.length : null,
      avgPnl: c.length ? (gw - gl) / c.length : null,
    };
  }

  return {
    async start() {
      s = (await readJSON('options.json', null)) || fresh();
      if (s.v !== 1) s = fresh();
      if (configured && paperOnly && !s.thoughts.length) think(`Options bot started on your Alpaca paper account: put credit spreads on ${C.symbols.join(' and ')}.`);
      if (configured && paperOnly) {
        setInterval(tick, 60_000);
        tick();
      }
    },
    tick, // exposed for tests
    state() {
      if (!configured) return { configured: false };
      if (!paperOnly) return { configured: false, error: 'ALPACA_BASE_URL points at a live account. Jarvis only runs the options bot on paper-api.alpaca.markets.' };
      if (!s) return { configured: true, error: 'starting' };
      const view = (x) => ({
        underlying: x.underlying, exp: x.exp, dte: dte(x.exp), shortK: x.shortK, longK: x.longK, width: x.width, qty: x.qty, status: x.status,
        credit: x.credit ?? x.limitCredit, mark: x.mark ?? null, pop: x.pop, deltaAtEntry: x.deltaAtEntry, deltaNow: x.deltaNow ?? null,
        pnl: x.status === 'closed' ? x.pnl : x.mark != null && x.credit != null ? Math.round((x.credit - x.mark) * 100 * x.qty * 100) / 100 + 0 : null,
        maxLoss: ((x.width - (x.credit ?? x.limitCredit)) * 100 * x.qty), why: x.why || null, closedAt: x.closedAt || null, openedAt: x.openedAt || x.placedAt,
      });
      return {
        configured: true, running: s.running, startedAt: s.startedAt, lastError, feed: C.feed,
        market: clock ? { isOpen: !!clock.is_open, nextOpen: clock.next_open, nextClose: clock.next_close } : null,
        account: account ? { equity: Number(account.equity), cash: Number(account.cash), optionsBuyingPower: Number(account.options_buying_power ?? account.buying_power), optionsLevel: account.options_trading_level ?? null, lastEquity: Number(account.last_equity) || null } : null,
        open: active().map(view), closed: closed().slice(-60).map(view), thoughts: s.thoughts.slice(-30), equity: s.equity.slice(-1000), stats: stats(),
        rules: { symbols: C.symbols, qty: C.qty, maxOpen: C.maxOpen, dteMin: C.dteMin, dteMax: C.dteMax, delta: C.delta, width: C.width, minCreditPct: C.minCreditPct, takeProfit: C.takeProfit, stopMult: C.stopMult, exitDte: C.exitDte, maxLegSpread: C.maxLegSpread },
      };
    },
    setRunning(v) {
      if (!s) return;
      s.running = !!v;
      think(v ? 'Resumed. New spreads allowed again.' : 'Paused new entries. Open spreads are still managed.');
      save();
    },
    reset() {
      s = fresh();
      think('Reset the record. Positions already open in Alpaca are not touched; close them in the Alpaca dashboard if you want a clean slate.');
      save();
    },
  };
}
