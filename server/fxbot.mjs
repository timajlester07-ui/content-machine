// Forex Bot: the 7 major currency pairs on an OANDA PRACTICE account (paper money, real prices).
//
// Two strategies run side by side and are scored separately (owner's choices, Dec 7):
//   Trend:  1-hour chart. Trade only with the trend (price and the 50 EMA on the same side of the
//           200 EMA). Wait for a pullback to the 50 EMA, then a candle that closes back in the trend's
//           direction and past the candle before. Stop past the pullback's swing, target 2x the risk.
//   London: The Asian session's range (midnight-7 AM London) on 15-minute candles. Trade the first
//           15-minute close outside it between 7 and 10 AM London; stop at the other side of the
//           range, target 1.5x the risk; close anything still open at 4 PM London. One per pair a day.
//
// Every trade risks 1% of the account, and its stop and target are placed on OANDA's own servers
// with the order, so they hold even if Jarvis is down. At most 4 trades open, one per pair, no new
// trades after a 3% down day. PRACTICE ONLY: it refuses to talk to OANDA's live (real-money) API.

const env = (k, d) => (process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);
const numEnv = (k, d) => Number(env(k, d));

export const PAIRS = ['EUR_USD', 'USD_JPY', 'GBP_USD', 'AUD_USD', 'USD_CAD', 'USD_CHF', 'NZD_USD'];

export function fxConfig() {
  return {
    token: env('OANDA_API_KEY', ''),
    account: env('OANDA_ACCOUNT_ID', ''),
    base: env('OANDA_BASE_URL', 'https://api-fxpractice.oanda.com').replace(/\/$/, ''),
    pairs: env('FX_PAIRS', PAIRS.join(',')).split(',').map((x) => x.trim().toUpperCase().replace('/', '_')).filter(Boolean),
    riskPct: numEnv('FX_RISK_PCT', 0.01),
    maxOpen: numEnv('FX_MAX_OPEN', 4),
    dailyLossPct: numEnv('FX_DAILY_LOSS_PCT', 0.03),
    maxSpreadOfR: 0.2, // skip if the bid/ask spread is more than 20% of the stop distance
    trend: { rr: 2, emaFast: 50, emaSlow: 200, touchAtr: 0.15, lookback: 4, stopAtr: 0.25, minRAtr: 0.5, maxRAtr: 3 },
    london: { rr: 1.5, rangeStart: 0, rangeEnd: 7 * 60, entryEnd: 10 * 60, flatAt: 16 * 60, minRangeAdr: 0.15, maxRangeAdr: 0.8 },
  };
}

/* ---------- time (London) ---------- */
const LDN = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
const ldnCache = new Map();
export function london(ms = Date.now()) {
  const key = Math.floor(ms / 60000);
  const hit = ldnCache.get(key);
  if (hit) return hit;
  const p = Object.fromEntries(LDN.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const out = { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute), weekday: p.weekday };
  if (ldnCache.size > 200000) ldnCache.clear();
  ldnCache.set(key, out);
  return out;
}

/* ---------- pure chart logic (exported for tests and the backtest) ---------- */
/** OANDA candles -> { t, end, o, h, l, c, complete } using mid prices. */
export function fromOanda(candles, minutes) {
  return (candles || []).map((k) => {
    const t = Date.parse(k.time);
    const m = k.mid || {};
    return { t, end: t + minutes * 60000, o: +m.o, h: +m.h, l: +m.l, c: +m.c, complete: k.complete !== false };
  });
}

export function emaSeries(bars, n) {
  const out = new Array(bars.length).fill(null);
  if (bars.length < n) return out;
  const k = 2 / (n + 1);
  let e = bars.slice(0, n).reduce((a, b) => a + b.c, 0) / n;
  out[n - 1] = e;
  for (let i = n; i < bars.length; i++) {
    e = bars[i].c * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

export function atrOf(bars, n = 14) {
  if (bars.length < 2) return null;
  const tr = [];
  for (let i = Math.max(1, bars.length - n); i < bars.length; i++) {
    const b = bars[i];
    const pc = bars[i - 1].c;
    tr.push(Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc)));
  }
  return tr.reduce((a, x) => a + x, 0) / tr.length;
}

/** Trend pullback on finished 1-hour bars. Returns { side, entry, stop, target, r, why } or { none }. */
export function trendSignal(bars, price, rules) {
  if (bars.length < rules.emaSlow + 10) return { none: 'not enough 1-hour history for the 200 EMA' };
  const slow = emaSeries(bars, rules.emaSlow);
  const fast = emaSeries(bars, rules.emaFast);
  const i = bars.length - 1;
  const b = bars[i];
  const prev = bars[i - 1];
  const a = atrOf(bars);
  const up = b.c > slow[i] && fast[i] > slow[i];
  const down = b.c < slow[i] && fast[i] < slow[i];
  if (!up && !down) return { none: 'no clear trend (price and the 50 EMA on different sides of the 200 EMA)' };
  const recent = bars.slice(i - rules.lookback + 1, i + 1);
  const touched = recent.some((x, j) => {
    const e = fast[i - rules.lookback + 1 + j];
    return up ? x.l <= e + rules.touchAtr * a : x.h >= e - rules.touchAtr * a;
  });
  if (!touched) return { none: `${up ? 'uptrend' : 'downtrend'}: waiting for a pullback to the 50 EMA`, trend: up ? 'up' : 'down' };
  const confirmed = up ? b.c > b.o && b.c > prev.h && b.c > fast[i] : b.c < b.o && b.c < prev.l && b.c < fast[i];
  if (!confirmed) return { none: `${up ? 'uptrend' : 'downtrend'}, pulled back to the 50 EMA: waiting for a candle to close back ${up ? 'up' : 'down'}`, trend: up ? 'up' : 'down' };
  const entry = price || b.c;
  const swing = up ? Math.min(...recent.map((x) => x.l)) : Math.max(...recent.map((x) => x.h));
  const stop = up ? swing - rules.stopAtr * a : swing + rules.stopAtr * a;
  const r = Math.abs(entry - stop);
  if (up ? entry <= stop : entry >= stop) return { none: 'price already past the stop', trend: up ? 'up' : 'down' };
  if (r < rules.minRAtr * a) return { none: 'stop too close for this pair\'s normal movement', trend: up ? 'up' : 'down' };
  if (r > rules.maxRAtr * a) return { none: 'stop too far (pullback too deep)', trend: up ? 'up' : 'down' };
  return { side: up ? 'buy' : 'sell', entry, stop, target: up ? entry + rules.rr * r : entry - rules.rr * r, r, trend: up ? 'up' : 'down', why: `${up ? 'uptrend' : 'downtrend'} on the 1-hour chart, pulled back to the 50 EMA and closed back ${up ? 'up' : 'down'}`, barT: b.t };
}

/** London breakout on finished 15-minute bars. `adr` is the average daily range in price units. */
export function londonSignal(bars, now, price, adr, rules) {
  const L = london(now);
  const today = bars.filter((b) => london(b.t).date === L.date);
  const asia = today.filter((b) => london(b.t).minutes >= rules.rangeStart && london(b.t).minutes < rules.rangeEnd);
  if (asia.length < 20) return { none: 'building the Asian range (midnight to 7 AM London)' };
  const hi = Math.max(...asia.map((b) => b.h));
  const lo = Math.min(...asia.map((b) => b.l));
  const range = { low: lo, high: hi };
  const height = hi - lo;
  if (adr && height < rules.minRangeAdr * adr) return { none: 'Asian range too narrow to trade', range, done: true };
  if (adr && height > rules.maxRangeAdr * adr) return { none: 'Asian range too wide: the day\'s move may be used up', range, done: true };
  const after = today.filter((b) => london(b.t).minutes >= rules.rangeEnd);
  const bi = after.findIndex((b) => b.c > hi || b.c < lo);
  if (bi < 0) return { none: `range ${lo}-${hi}: waiting for a 15-minute close outside it (7-10 AM London)`, range };
  const b = after[bi];
  if (b !== after[after.length - 1]) return { none: 'the breakout already happened earlier today', range, done: true };
  if (london(b.t).minutes + 15 > rules.entryEnd) return { none: 'breakout came after 10 AM London', range, done: true };
  const side = b.c > hi ? 'buy' : 'sell';
  const entry = price || b.c;
  const stop = side === 'buy' ? lo : hi;
  const r = Math.abs(entry - stop);
  if (side === 'buy' ? entry <= stop : entry >= stop) return { none: 'price already past the stop', range, done: true };
  return { side, entry, stop, target: side === 'buy' ? entry + rules.rr * r : entry - rules.rr * r, r, range, why: `broke ${side === 'buy' ? 'above' : 'below'} the Asian range ${lo}-${hi} at the London open`, barT: b.t };
}

/**
 * Units so that hitting the stop loses about `riskUsd`. For XXX_USD pairs a move of 1.0 is $1 per unit;
 * for USD_XXX pairs P/L is in the other currency, so divide by the price to get dollars.
 */
export function unitsFor(pair, riskUsd, entry, stop) {
  const dist = Math.abs(entry - stop);
  if (!(dist > 0)) return 0;
  const usdPerUnitMove = pair.endsWith('_USD') ? dist : dist / entry;
  return Math.max(0, Math.floor(riskUsd / usdPerUnitMove + 1e-6));
}
export const decimalsOf = (pair) => (pair.includes('JPY') ? 3 : 5);
export const fmtPx = (pair, x) => Number(x).toFixed(decimalsOf(pair));

export function statsOf(trades) {
  const pnl = trades.map((t) => t.pnl);
  const wins = pnl.filter((x) => x > 0);
  const gw = wins.reduce((a, x) => a + x, 0);
  const gl = -pnl.filter((x) => x <= 0).reduce((a, x) => a + x, 0);
  const rs = trades.map((t) => t.rMult).filter((x) => x != null);
  return { n: trades.length, wins: wins.length, winRate: trades.length ? wins.length / trades.length : null, net: gw - gl, pf: gl > 0 ? gw / gl : gw > 0 ? null : 0, avgR: rs.length ? rs.reduce((a, x) => a + x, 0) / rs.length : null };
}

/* ======================================================================================
 * The bot
 * ==================================================================================== */
export function createFxBot({ readJSON, writeJSON }) {
  const C = fxConfig();
  const configured = !!(C.token && C.account);
  const practiceOnly = /fxpractice\.oanda\.com/.test(C.base);
  let s = null;
  let busy = false;
  let lastError = '';
  let account = null;
  const bars = { h1: {}, m15: {}, d: {}, at: { h1: 0, m15: 0, d: 0 } };
  const lastEval = {};

  const fresh = () => ({ v: 1, running: true, startedAt: Date.now(), open: [], closed: [], signals: [], thoughts: [], equity: [], used: {}, day: null });
  const save = () => writeJSON('fxbot.json', s).catch(() => {});
  const think = (msg) => {
    s.thoughts.push({ t: Date.now(), msg });
    if (s.thoughts.length > 120) s.thoughts.splice(0, s.thoughts.length - 120);
  };
  const logSignal = (x) => {
    s.signals.push({ t: Date.now(), ...x });
    if (s.signals.length > 400) s.signals.splice(0, s.signals.length - 400);
  };
  const nice = (p) => p.replace('_', '/');

  async function api(path, opts = {}) {
    const r = await fetch(C.base + path, {
      method: opts.method || 'GET',
      headers: { authorization: `Bearer ${C.token}`, 'content-type': 'application/json', 'accept-datetime-format': 'RFC3339' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const text = await r.text();
    let j = null;
    try {
      j = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    if (!r.ok) throw new Error(`OANDA ${r.status}: ${(j && (j.errorMessage || j.message)) || text.slice(0, 140)}`);
    return j;
  }

  async function candles(pair, gran, count) {
    const j = await api(`/v3/instruments/${pair}/candles?granularity=${gran}&count=${count}&price=M`);
    const mins = { H1: 60, M15: 15, D: 1440 }[gran];
    return fromOanda(j.candles, mins).filter((b) => b.complete);
  }

  async function refreshBars(force) {
    const now = Date.now();
    if (force || now - bars.at.d > 6 * 3600e3) {
      for (const p of C.pairs) bars.d[p] = await candles(p, 'D', 20);
      bars.at.d = now;
    }
    if (force || now - bars.at.h1 > 5 * 60000) {
      for (const p of C.pairs) bars.h1[p] = await candles(p, 'H1', 300);
      bars.at.h1 = now;
    }
    if (force || now - bars.at.m15 > 60000) {
      for (const p of C.pairs) bars.m15[p] = await candles(p, 'M15', 120);
      bars.at.m15 = now;
    }
  }
  const adrOf = (pair) => {
    const d = (bars.d[pair] || []).slice(-14);
    return d.length ? d.reduce((a, b) => a + (b.h - b.l), 0) / d.length : null;
  };

  async function prices() {
    const j = await api(`/v3/accounts/${C.account}/pricing?instruments=${C.pairs.join(',')}`);
    const out = {};
    for (const p of j.prices || []) {
      const bid = Number(p.bids?.[0]?.price);
      const ask = Number(p.asks?.[0]?.price);
      out[p.instrument] = { bid, ask, mid: (bid + ask) / 2, spread: ask - bid, tradeable: p.tradeable !== false };
    }
    return out;
  }

  /* ---------- entries ---------- */
  async function act(pair, strat, sig, px, dayOk) {
    const base = { pair, strat, side: sig.side, entry: sig.entry, stop: sig.stop, target: sig.target };
    const skip = (reason) => logSignal({ ...base, decision: 'skip', reason });
    if (!s.running) return skip('paused by you');
    if (!dayOk) return skip(`down ${Math.round(C.dailyLossPct * 100)}% today: no new trades until tomorrow`);
    if (s.open.length >= C.maxOpen) return skip(`${C.maxOpen} trades already open`);
    if (s.open.some((t) => t.pair === pair)) return skip(`already in a ${nice(pair)} trade`);
    if (!px || !px.tradeable) return skip('market closed or pair not tradeable right now');
    if (px.spread > C.maxSpreadOfR * sig.r) return skip(`spread ${(px.spread / sig.r * 100).toFixed(0)}% of the stop distance (limit ${C.maxSpreadOfR * 100}%)`);
    const entry = sig.side === 'buy' ? px.ask : px.bid;
    const nav = Number(account.NAV);
    const riskUsd = nav * C.riskPct;
    const units = unitsFor(pair, riskUsd, entry, sig.stop);
    if (units < 1) return skip('position would be under 1 unit');
    const rr = C[strat].rr;
    const target = sig.side === 'buy' ? entry + rr * (entry - sig.stop) : entry - rr * (sig.stop - entry);
    const order = {
      type: 'MARKET', instrument: pair, units: String(sig.side === 'buy' ? units : -units), timeInForce: 'FOK', positionFill: 'DEFAULT',
      stopLossOnFill: { price: fmtPx(pair, sig.stop), timeInForce: 'GTC' },
      takeProfitOnFill: { price: fmtPx(pair, target), timeInForce: 'GTC' },
      clientExtensions: { tag: `jarvis-${strat}`, comment: sig.why.slice(0, 120) },
    };
    const res = await api(`/v3/accounts/${C.account}/orders`, { method: 'POST', body: { order } });
    const fill = res.orderFillTransaction;
    if (!fill || !fill.tradeOpened) {
      const why = (res.orderCancelTransaction && res.orderCancelTransaction.reason) || 'order not filled';
      return skip(`OANDA didn't fill it (${why})`);
    }
    const t = {
      id: fill.tradeOpened.tradeID, pair, strat, side: sig.side, units, entry: Number(fill.price), stop: sig.stop, target, riskUsd,
      r: Math.abs(Number(fill.price) - sig.stop), why: sig.why, openedAt: Date.now(), openDate: london().date,
    };
    s.open.push(t);
    logSignal({ ...base, decision: 'trade', reason: sig.why, units });
    think(`${strat === 'trend' ? 'Trend' : 'London'} ${nice(pair)}: ${sig.why}. ${sig.side === 'buy' ? 'Bought' : 'Sold'} ${units.toLocaleString('en-US')} units at ${fmtPx(pair, t.entry)}. Stop ${fmtPx(pair, sig.stop)}, target ${fmtPx(pair, target)}, about $${riskUsd.toFixed(0)} at risk.`);
    save();
  }

  async function evaluate(pair, strat, now, px, dayOk) {
    const rules = C[strat];
    let sig;
    let key;
    if (strat === 'trend') {
      const h = (bars.h1[pair] || []).filter((b) => b.end <= now);
      const last = h[h.length - 1];
      if (!last) return;
      key = `${pair}|trend|${last.t}`;
      if (lastEval[`${pair}|trend`] === last.t) return;
      lastEval[`${pair}|trend`] = last.t;
      sig = trendSignal(h, px && px.mid, rules);
    } else {
      const L = london(now);
      if (L.minutes < rules.rangeEnd || L.minutes > rules.entryEnd + 15) return;
      const m = (bars.m15[pair] || []).filter((b) => b.end <= now);
      const last = m[m.length - 1];
      if (!last) return;
      if (lastEval[`${pair}|london`] === last.t) return;
      lastEval[`${pair}|london`] = last.t;
      key = `${pair}|london|${L.date}`;
      if (s.used[key]) return;
      sig = londonSignal(m, now, px && px.mid, adrOf(pair), rules);
      if (sig.done) s.used[key] = Date.now();
    }
    if (sig.none) {
      const prev = s.signals.slice().reverse().find((x) => x.pair === pair && x.strat === strat);
      if (!prev || prev.reason !== sig.none) logSignal({ pair, strat, decision: 'wait', reason: sig.none, trend: sig.trend });
      return;
    }
    if (s.used[key]) return;
    s.used[key] = Date.now();
    await act(pair, strat, sig, px, dayOk);
  }

  /* ---------- open trades: closes happen on OANDA (stop/target); time exit for London ---------- */
  async function sync(now) {
    if (!s.open.length) return;
    const j = await api(`/v3/accounts/${C.account}/openTrades`);
    const live = new Map((j.trades || []).map((t) => [t.id, t]));
    for (const t of s.open.slice()) {
      const lt = live.get(t.id);
      if (lt) {
        t.unrealized = Number(lt.unrealizedPL);
        // London trades close at 4 PM London.
        if (t.strat === 'london' && (london(now).minutes >= C.london.flatAt || london(now).date !== t.openDate)) {
          await api(`/v3/accounts/${C.account}/trades/${t.id}/close`, { method: 'PUT', body: { units: 'ALL' } }).catch((e) => think(`Couldn't close ${nice(t.pair)} at 4 PM London: ${e.message}`));
          t.timeExit = true;
        }
        continue;
      }
      // Gone from open trades: read how it closed.
      const d = await api(`/v3/accounts/${C.account}/trades/${t.id}`).catch(() => null);
      const tr = d && d.trade;
      const pnl = tr ? Number(tr.realizedPL) + Number(tr.financing || 0) : t.unrealized || 0;
      const exit = tr && tr.averageClosePrice ? Number(tr.averageClosePrice) : null;
      const why = t.timeExit ? '4 PM London close' : exit == null ? 'closed' : Math.abs(exit - t.target) <= Math.abs(exit - t.stop) ? 'target' : 'stop';
      const c = { ...t, closedAt: Date.now(), exit, pnl, rMult: t.riskUsd ? pnl / t.riskUsd : null, exitWhy: why };
      s.open = s.open.filter((x) => x !== t);
      s.closed.push(c);
      if (s.closed.length > 2000) s.closed.shift();
      think(`Closed ${t.strat} ${nice(t.pair)} on ${why}: ${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)} (${c.rMult != null ? c.rMult.toFixed(2) + 'R' : ''}).`);
    }
  }

  async function tick() {
    if (busy || !s || !configured || !practiceOnly) return;
    busy = true;
    try {
      const now = Date.now();
      const sum = await api(`/v3/accounts/${C.account}/summary`);
      account = sum.account;
      const nav = Number(account.NAV);
      const L = london(now);
      if (!s.day || s.day.date !== L.date) {
        s.day = { date: L.date, startNav: nav };
        for (const [k, v] of Object.entries(s.used)) if (now - v > 3 * 864e5) delete s.used[k];
      }
      await sync(now);
      const px = await prices();
      const marketOpen = Object.values(px).some((p) => p.tradeable);
      if (marketOpen) {
        await refreshBars(false);
        const dayOk = nav > s.day.startNav * (1 - C.dailyLossPct);
        for (const pair of C.pairs) {
          for (const strat of ['trend', 'london']) {
            try {
              await evaluate(pair, strat, now, px[pair], dayOk);
            } catch (e) {
              think(`${strat} ${nice(pair)}: ${e.message}`);
            }
          }
        }
      }
      lastError = '';
    } catch (e) {
      lastError = e.name === 'TimeoutError' ? 'OANDA timed out' : e.message;
      const last = s.thoughts[s.thoughts.length - 1];
      if (!last || !last.msg.startsWith('OANDA problem')) think(`OANDA problem: ${lastError}. Retrying every minute.`);
    }
    if (account) {
      const last = s.equity[s.equity.length - 1];
      if (!last || Date.now() - last.x >= 15 * 60000) {
        s.equity.push({ x: Date.now(), y: Number(account.NAV) });
        if (s.equity.length > 3000) s.equity.shift();
      }
    }
    busy = false;
    save();
  }

  return {
    async start() {
      s = (await readJSON('fxbot.json', null)) || fresh();
      if (s.v !== 1) s = fresh();
      if (configured && practiceOnly && !s.thoughts.length) think(`Forex Bot started on your OANDA practice account: trend pullbacks and London breakouts on ${C.pairs.map(nice).join(', ')}.`);
      if (configured && practiceOnly) {
        setInterval(tick, 60_000);
        tick();
      }
    },
    tick,
    _s: () => s,
    _forget: () => Object.keys(lastEval).forEach((k) => delete lastEval[k]),
    state() {
      if (!configured) return { configured: false };
      if (!practiceOnly) return { configured: false, error: 'OANDA_BASE_URL points at a live account. Jarvis only runs this bot on api-fxpractice.oanda.com.' };
      if (!s) return { configured: true, error: 'starting' };
      const by = (k) => s.closed.filter((t) => t.strat === k);
      return {
        configured: true, running: s.running, startedAt: s.startedAt, lastError,
        account: account ? { nav: Number(account.NAV), balance: Number(account.balance), unrealized: Number(account.unrealizedPL), currency: account.currency, dayStart: s.day ? s.day.startNav : null } : null,
        london: london(),
        stats: { trend: statsOf(by('trend')), london: statsOf(by('london')), all: statsOf(s.closed) },
        open: s.open, closed: s.closed.slice(-60).reverse(), signals: s.signals.slice(-60).reverse(), thoughts: s.thoughts.slice(-40), equity: s.equity.slice(-1500),
        rules: { pairs: C.pairs, riskPct: C.riskPct, maxOpen: C.maxOpen, dailyLossPct: C.dailyLossPct, trend: C.trend, london: C.london },
      };
    },
    setRunning(v) {
      if (!s) return;
      s.running = !!v;
      think(v ? 'Resumed. New trades allowed again.' : 'Paused new trades. Open ones keep their stops and targets on OANDA.');
      save();
    },
    reset() {
      s = fresh();
      think('Reset the record. Trades already open on OANDA keep their stops and targets.');
      save();
    },
  };
}
