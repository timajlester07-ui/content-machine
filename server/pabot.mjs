// Price Action Bot: buys calls and puts on chart structure (trend, break of structure, supply and
// demand zones), on its own Alpaca PAPER account. Two strategies run side by side and are scored
// separately:
//
//   Swing: trend on the daily chart, zones on the 4-hour chart, entry on the 1-hour chart.
//          Options about 2-4 weeks out. Holds up to 5 trading days. Never holds through earnings.
//   Day:   trend on the 1-hour chart, zones on the 15-minute chart, entry on the 5-minute chart.
//          Options 1-9 days out. Everything is closed by 3:30 PM ET.
//
// The rules (owner's choices, Dec 1, 2026):
//   - Trend: the last two swing highs and lows both rising (up) or both falling (down).
//   - Zone: when price closes past the last swing (a break of structure), the candle at the
//     bottom (or top) of that move is the demand (or supply) zone. A zone dies when price
//     closes through it. Only its first return counts.
//   - Entry: price comes back into the zone, then an entry-chart candle closes back out of it in
//     the trend's direction and past the previous candle. Calls in uptrends, puts in downtrends.
//   - Stop just past the zone, target 2x the risk, both measured on the STOCK's price.
//     Backup stop if the option itself loses half its value.
//   - Contract: delta about 0.60 (slightly in the money). Risk 1% of the account per trade,
//     4 trades open at most, one per symbol, no new trades after a 3% down day.
//
// PAPER ONLY: it refuses to run against a live Alpaca account.

const env = (k, d) => (process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);
const numEnv = (k, d) => Number(env(k, d));

export function config() {
  const c = cfg();
  if (!c.orb.symbols.length) c.orb.symbols = c.symbols.slice(); // owner, Dec 2: all symbols, stocks included
  c.all = [...new Set([...c.symbols, ...c.orb.symbols])]; // every symbol that needs prices and candles
  return c;
}
function cfg() {
  return {
    key: env('PA_ALPACA_API_KEY_ID', ''),
    secret: env('PA_ALPACA_API_SECRET_KEY', ''),
    trading: env('PA_ALPACA_BASE_URL', 'https://paper-api.alpaca.markets').replace(/\/$/, ''),
    data: 'https://data.alpaca.markets',
    optionFeed: env('ALPACA_OPTIONS_FEED', 'indicative'),
    symbols: env('PA_SYMBOLS', 'SPY,QQQ,AAPL,NVDA,TSLA,MSFT,AMZN,META,GOOGL,AMD,NFLX,JPM').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean),
    funds: new Set(['SPY', 'QQQ', 'IWM', 'DIA']), // no earnings
    riskPct: numEnv('PA_RISK_PCT', 0.01),
    maxOpen: numEnv('PA_MAX_OPEN', 4),
    dailyLossPct: numEnv('PA_DAILY_LOSS_PCT', 0.03),
    delta: 0.6,
    deltaMin: 0.5,
    deltaMax: 0.72,
    maxSpreadPct: 0.08, // widest bid/ask allowed, as a share of the mid
    maxPremiumPct: 0.25, // never put more than this share of the account into one trade
    rr: 2,
    optionStop: 0.5, // backup: exit if the option loses half its value
    earningsDays: 5, // trading days
    swing: { dteMin: 14, dteMax: 30, dteTarget: 21, maxHoldDays: 5, minR: 0.003, maxR: 0.04 },
    day: { dteMin: 1, dteMax: 9, dteTarget: 1, entryStart: 9 * 60 + 45, entryEnd: 15 * 60, flatAt: 15 * 60 + 30, minR: 0.0015, maxR: 0.012 },
    // Opening range ("Caveman" strategy, owner's video, Dec 2): range = first 15 minutes; a 5-minute
    // close outside it; wait for price to come back to the broken edge and hold; stop just past the
    // edge; target 3x the risk (as drawn in the video). One trade per symbol per day.
    orb: {
      // Paused by the owner on Dec 9 after 18 paper trades (4 wins, -$1,593): most stops hit within
      // minutes of entry. Set PA_ORB_ON=1 to turn it back on. Open trades are still managed either way.
      on: env('PA_ORB_ON', '0') === '1',
      symbols: env('PA_ORB_SYMBOLS', '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean), // empty = every symbol
      dteMin: 1, dteMax: 9, dteTarget: 1, entryStart: 9 * 60 + 45, entryEnd: 12 * 60, flatAt: 15 * 60 + 30, rr: numEnv('PA_ORB_RR', 3), minR: 0.0004, maxR: 0.01,
      // From the owner's second video (Dec 2): only trade with the 200 EMA on the 5-minute chart,
      // and take profit at the next obvious level (a swing high/low at least 1R away, at most 4R).
      // 'calls' (owner, Dec 2): the filter only gates calls; puts trade on either side of the EMA.
      ema: { 0: false, 1: true, both: true, calls: 'calls' }[env('PA_ORB_EMA', 'calls')] ?? 'calls', emaLen: 200,
      target: env('PA_ORB_TARGET', 'level'), minTargetR: 1, maxTargetR: 4,
    },
  };
}

/* ======================================================================================
 * Time helpers (US Eastern)
 * ==================================================================================== */
const ETF = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
export function et(ms = Date.now()) {
  const p = Object.fromEntries(ETF.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute), weekday: p.weekday };
}
const toUTC = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const addDays = (iso, n) => new Date(toUTC(iso) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);
const money = (n) => (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OPEN = 9 * 60 + 30;
const CLOSE = 16 * 60;

/* ======================================================================================
 * Pure chart logic (exported for tests and the backtest)
 * Bars: { t: ms start, o, h, l, c, end: ms end }
 * ==================================================================================== */

/** Regular-session bars (9:30-16:00 ET) from Alpaca bars of `minutes` length. */
export function sessionBars(raw, minutes) {
  const out = [];
  for (const b of raw || []) {
    const t = Date.parse(b.t);
    const e = et(t);
    if (e.minutes < OPEN || e.minutes + minutes > CLOSE) continue;
    out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, end: t + minutes * 60000, date: e.date, m: e.minutes });
  }
  return out;
}

/** Group session bars into bigger ones. `bucket(m)` maps minutes-of-day to a bucket start. */
export function groupBars(bars, bucket, bucketEnd) {
  const out = [];
  let cur = null;
  for (const b of bars) {
    const m = bucket(b.m);
    const k = b.date + '|' + m;
    if (!cur || cur.k !== k) {
      if (cur) out.push(cur);
      const start = b.t - (b.m - m) * 60000;
      // A grouped candle ends at its scheduled end, so a half-built one never counts as finished.
      cur = { k, t: start, o: b.o, h: b.h, l: b.l, c: b.c, end: start + (bucketEnd(m) - m) * 60000, date: b.date, m };
    } else {
      cur.h = Math.max(cur.h, b.h);
      cur.l = Math.min(cur.l, b.l);
      cur.c = b.c;
    }
  }
  if (cur) out.push(cur);
  return out;
}
export const hourBucket = (m) => OPEN + Math.floor((m - OPEN) / 60) * 60; // 9:30, 10:30, ... 15:30
export const hourEnd = (m) => Math.min(CLOSE, m + 60);
export const fourHourBucket = (m) => (m < 13 * 60 + 30 ? OPEN : 13 * 60 + 30); // 9:30-13:30, 13:30-16:00
export const fourHourEnd = (m) => (m === OPEN ? 13 * 60 + 30 : CLOSE);

export function dailyBars(raw) {
  return (raw || []).map((b) => {
    const t = Date.parse(b.t);
    return { t, o: b.o, h: b.h, l: b.l, c: b.c, end: t + 864e5, date: et(t + 12 * 3600e3).date };
  });
}

export function atr(bars, n = 14) {
  if (bars.length < 2) return bars[0] ? bars[0].h - bars[0].l : 0;
  const tr = [];
  for (let i = Math.max(1, bars.length - n); i < bars.length; i++) {
    const b = bars[i];
    const pc = bars[i - 1].c;
    tr.push(Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc)));
  }
  return tr.reduce((a, x) => a + x, 0) / tr.length;
}

/** Confirmed swing points: a bar whose high (low) beats `k` bars on each side. */
export function pivots(bars, k = 2) {
  const highs = [];
  const lows = [];
  for (let i = k; i < bars.length - k; i++) {
    let hi = true;
    let lo = true;
    for (let j = 1; j <= k; j++) {
      if (!(bars[i].h > bars[i - j].h && bars[i].h >= bars[i + j].h)) hi = false;
      if (!(bars[i].l < bars[i - j].l && bars[i].l <= bars[i + j].l)) lo = false;
    }
    if (hi) highs.push({ i, price: bars[i].h, confirmedAt: i + k });
    if (lo) lows.push({ i, price: bars[i].l, confirmedAt: i + k });
  }
  return { highs, lows };
}

/** 'up' when the last two swing highs and lows both rise, 'down' when both fall, else 'none'. */
export function trendOf(bars, k = 2) {
  const { highs, lows } = pivots(bars, k);
  if (highs.length < 2 || lows.length < 2) return { dir: 'none', why: 'not enough swings yet' };
  const [h1, h2] = highs.slice(-2);
  const [l1, l2] = lows.slice(-2);
  const last = bars[bars.length - 1].c;
  if (h2.price > h1.price && l2.price > l1.price && last > l2.price) return { dir: 'up', why: 'higher highs and higher lows', lastLow: l2.price, lastHigh: h2.price };
  if (h2.price < h1.price && l2.price < l1.price && last < h2.price) return { dir: 'down', why: 'lower highs and lower lows', lastLow: l2.price, lastHigh: h2.price };
  return { dir: 'none', why: 'no clear trend (mixed swings)', lastLow: l2.price, lastHigh: h2.price };
}

/**
 * Supply and demand zones from breaks of structure.
 * Demand: a close above the last swing high; the zone is the lowest candle of the move that broke
 * it, from its low to the top of its body (capped at one ATR tall). Supply mirrors it.
 * A zone dies when a later candle closes through it.
 */
export function zonesOf(bars, k = 2) {
  const { highs, lows } = pivots(bars, k);
  const a = atr(bars);
  const zones = [];
  let hi = null;
  let lo = null;
  let hp = 0;
  let lp = 0;
  for (let i = 0; i < bars.length; i++) {
    while (hp < highs.length && highs[hp].confirmedAt <= i) hi = { ...highs[hp++], broken: false };
    while (lp < lows.length && lows[lp].confirmedAt <= i) lo = { ...lows[lp++], broken: false };
    const b = bars[i];
    if (hi && !hi.broken && b.c > hi.price) {
      hi.broken = true;
      let j = hi.i;
      for (let x = hi.i; x <= i; x++) if (bars[x].l < bars[j].l) j = x;
      const low = bars[j].l;
      const top = Math.min(Math.max(bars[j].o, bars[j].c), low + a);
      zones.push({ kind: 'demand', low, top: Math.max(top, low + a * 0.1), formedAt: b.end, formedIdx: i, baseT: bars[j].t, alive: true });
    }
    if (lo && !lo.broken && b.c < lo.price) {
      lo.broken = true;
      let j = lo.i;
      for (let x = lo.i; x <= i; x++) if (bars[x].h > bars[j].h) j = x;
      const high = bars[j].h;
      const bottom = Math.max(Math.min(bars[j].o, bars[j].c), high - a);
      zones.push({ kind: 'supply', low: Math.min(bottom, high - a * 0.1), top: high, formedAt: b.end, formedIdx: i, baseT: bars[j].t, alive: true });
    }
    for (const z of zones) {
      if (!z.alive || z.formedIdx >= i) continue;
      if (z.kind === 'demand' && b.c < z.low) z.alive = false;
      if (z.kind === 'supply' && b.c > z.top) z.alive = false;
    }
  }
  return zones;
}

/**
 * Look for an entry on the last COMPLETE entry bar.
 * Returns { side, zone, entry, stop, target, why } or { none: reason }.
 */
export function findSignal({ trendBars, zoneBars, entryBars, price, rules }) {
  const tr = trendOf(trendBars);
  if (tr.dir === 'none') return { none: `trend: ${tr.why}`, trend: tr.dir };
  const want = tr.dir === 'up' ? 'demand' : 'supply';
  const zones = zonesOf(zoneBars).filter((z) => z.kind === want && z.alive);
  if (!zones.length) return { none: `no live ${want} zone`, trend: tr.dir };
  const z = zones[zones.length - 1];
  const after = entryBars.filter((b) => b.t >= z.formedAt);
  if (after.length < 2) return { none: `waiting for price to come back to the ${want} zone`, trend: tr.dir, zone: z };
  const inZone = (b) => (want === 'demand' ? b.l <= z.top && b.h >= z.low : b.h >= z.low && b.l <= z.top);
  const touch = after.findIndex(inZone);
  if (touch < 0) return { none: `waiting for price to come back to the ${want} zone (${z.low.toFixed(2)}-${z.top.toFixed(2)})`, trend: tr.dir, zone: z };
  const last = after.length - 1;
  if (last - touch > 6) return { none: 'zone was touched but no reaction within 6 candles', trend: tr.dir, zone: z, stale: true };
  const since = after.slice(touch);
  if (want === 'demand' && since.some((b) => b.c < z.low)) return { none: 'price closed through the zone', trend: tr.dir, zone: z, stale: true };
  if (want === 'supply' && since.some((b) => b.c > z.top)) return { none: 'price closed through the zone', trend: tr.dir, zone: z, stale: true };
  const b = after[last];
  const prev = after[last - 1];
  const confirmed = want === 'demand' ? b.c > z.top && b.c > b.o && b.c > prev.h : b.c < z.low && b.c < b.o && b.c < prev.l;
  if (!confirmed) return { none: `in the ${want} zone, waiting for a candle to close back ${want === 'demand' ? 'up' : 'down'} out of it`, trend: tr.dir, zone: z };
  const entry = price || b.c;
  const buffer = entry * 0.001;
  const stop = want === 'demand' ? z.low - buffer : z.top + buffer;
  const r = Math.abs(entry - stop);
  if (want === 'demand' ? entry <= stop : entry >= stop) return { none: 'price already past the stop level', trend: tr.dir, zone: z };
  if (r / entry < rules.minR) return { none: `stop too close (${((r / entry) * 100).toFixed(2)}% away): noise would hit it`, trend: tr.dir, zone: z };
  if (r / entry > rules.maxR) return { none: `stop too far (${((r / entry) * 100).toFixed(2)}% away)`, trend: tr.dir, zone: z };
  const target = want === 'demand' ? entry + 2 * r : entry - 2 * r;
  return { side: want === 'demand' ? 'call' : 'put', zone: z, entry, stop, target, r, trend: tr.dir, why: `${tr.dir}trend, ${want} zone ${z.low.toFixed(2)}-${z.top.toFixed(2)} held and price closed back out of it` };
}

/** Exponential moving average of closes; null until there are `n` bars. */
export function emaOf(bars, n) {
  if (bars.length < n) return null;
  const k = 2 / (n + 1);
  let e = bars.slice(0, n).reduce((a, b) => a + b.c, 0) / n;
  for (let i = n; i < bars.length; i++) e = bars[i].c * k + e * (1 - k);
  return e;
}

/** The next obvious level past `entry` in the trade's direction: the nearest swing high (calls) or swing
 * low (puts) on recent 5-minute bars that is at least minTargetR x risk away; capped at maxTargetR. */
export function nextLevel(bars, side, entry, r, rules) {
  const recent = bars.slice(-160); // about two sessions
  const { highs, lows } = pivots(recent, 3);
  const dayHi = Math.max(...recent.slice(-78).map((b) => b.h));
  const dayLo = Math.min(...recent.slice(-78).map((b) => b.l));
  const lv = side === 'call' ? [...highs.map((x) => x.price), dayHi].filter((x) => x >= entry + rules.minTargetR * r).sort((a, b) => a - b) : [...lows.map((x) => x.price), dayLo].filter((x) => x <= entry - rules.minTargetR * r).sort((a, b) => b - a);
  if (!lv.length) return null;
  const capped = side === 'call' ? Math.min(lv[0], entry + rules.maxTargetR * r) : Math.max(lv[0], entry - rules.maxTargetR * r);
  return capped;
}

/**
 * Opening range breakout and retest, on finished 5-minute session bars (several days, for the EMA).
 * Returns { side, entry, stop, target, r, range, why } on the bar that completes the retest, or { none }.
 */
export function orbSignal({ bars, date, price, rules }) {
  const day = bars.filter((b) => b.date === date);
  const first = day.filter((b) => b.m >= OPEN && b.m < OPEN + 15);
  if (first.length < 3) return { none: 'waiting for the first 15-minute candle (9:30-9:45) to finish' };
  const hi = Math.max(...first.map((b) => b.h));
  const lo = Math.min(...first.map((b) => b.l));
  const height = hi - lo;
  const range = { low: lo, high: hi };
  if (!(height > 0)) return { none: 'no opening range (flat first 15 minutes)', range };
  const after = day.filter((b) => b.m >= OPEN + 15);
  const bi = after.findIndex((b) => b.c > hi || b.c < lo);
  if (bi < 0) return { none: `range ${lo.toFixed(2)}-${hi.toFixed(2)}: waiting for a 5-minute candle to close outside it`, range };
  const side = after[bi].c > hi ? 'call' : 'put';
  const edge = side === 'call' ? hi : lo;
  const tol = Math.max(height * 0.1, edge * 0.0003); // "came back to the zone": within a tenth of the range
  const last = after[after.length - 1];
  for (let i = bi + 1; i < after.length; i++) {
    const b = after[i];
    // A close back past the middle of the range means the breakout failed.
    if (side === 'call' ? b.c < hi - height / 2 : b.c > lo + height / 2) return { none: `the ${side === 'call' ? 'upside' : 'downside'} breakout failed (closed back inside the range)`, range, done: true };
    const touched = side === 'call' ? b.l <= edge + tol : b.h >= edge - tol;
    const held = side === 'call' ? b.c >= edge : b.c <= edge;
    if (!touched || !held) continue;
    if (b !== last) return { none: 'the retest already happened earlier today', range, done: true };
    if (b.m + 5 > rules.entryEnd) return { none: 'retest came after the entry window (12:00 ET)', range, done: true };
    const entry = price || b.c;
    const buffer = Math.max(height * 0.05, entry * 0.0002);
    const stop = side === 'call' ? Math.min(b.l, edge) - buffer : Math.max(b.h, edge) + buffer;
    const r = Math.abs(entry - stop);
    if (side === 'call' ? entry <= stop : entry >= stop) return { none: 'price already past the stop', range, done: true };
    if (r / entry < rules.minR) return { none: `stop too close (${((r / entry) * 100).toFixed(3)}%)`, range, done: true };
    if (r / entry > rules.maxR) return { none: `stop too far (${((r / entry) * 100).toFixed(2)}%)`, range, done: true };
    // Trend filter: buys only above the 200 EMA, sells only below it.
    const upTo = bars.filter((x) => x.t <= b.t);
    const useEma = rules.ema === 'calls' ? side === 'call' : !!rules.ema;
    const ema = useEma ? emaOf(upTo, rules.emaLen || 200) : null;
    if (useEma) {
      if (ema == null) return { none: 'not enough 5-minute history for the 200 EMA', range, done: true };
      if (side === 'call' ? entry < ema : entry > ema) return { none: `${side === 'call' ? 'upside' : 'downside'} setup but price is ${side === 'call' ? 'below' : 'above'} the 200 EMA (${ema.toFixed(2)}): not with the trend`, range, done: true };
    }
    let target = side === 'call' ? entry + rules.rr * r : entry - rules.rr * r;
    let tgtWhy = `${rules.rr}x the risk`;
    if (rules.target === 'level') {
      const lvl = nextLevel(upTo, side, entry, r, rules);
      if (lvl != null) {
        target = lvl;
        tgtWhy = `next level ${lvl.toFixed(2)} (${(Math.abs(lvl - entry) / r).toFixed(1)}R)`;
      } else tgtWhy = `no level found, ${rules.rr}x the risk`;
    }
    return { side, entry, stop, target, r, range, ema, trend: side === 'call' ? 'up' : 'down', why: `opening range ${lo.toFixed(2)}-${hi.toFixed(2)} broke ${side === 'call' ? 'up' : 'down'}, price came back to ${edge.toFixed(2)} and held${ema != null ? `, ${side === 'call' ? 'above' : 'below'} the 200 EMA` : ''}; target ${tgtWhy}` };
  }
  return { none: `broke ${side === 'call' ? 'above' : 'below'} the range: waiting for price to come back to ${edge.toFixed(2)} (no chasing)`, range };
}

/** Contracts so a stop-out loses about `riskUsd`: the stock move times delta, plus the bid/ask. */
export function contractsFor({ riskUsd, r, delta, bid, ask, equity, maxPremiumPct }) {
  const perContract = r * Math.abs(delta) * 100 + Math.max(0, ask - bid) * 100;
  if (!(perContract > 0)) return 0;
  let n = Math.floor(riskUsd / perContract);
  const cap = Math.floor((equity * maxPremiumPct) / (ask * 100));
  return Math.max(0, Math.min(n, cap));
}

/** Option limit prices: buys a quarter of the way from mid to ask, sells at the bid. */
export function optTick(price, underlying, side) {
  const penny = ['SPY', 'QQQ', 'IWM'].includes(underlying) || price < 3;
  const step = penny ? 0.01 : 0.05;
  const n = side === 'buy' ? Math.ceil(price / step - 1e-9) : Math.floor(price / step + 1e-9);
  return Math.max(step, Math.round(n * step * 100) / 100);
}

export function statsOf(trades) {
  const pnl = trades.map((t) => t.pnl);
  const wins = pnl.filter((x) => x > 0);
  const gw = wins.reduce((a, x) => a + x, 0);
  const gl = -pnl.filter((x) => x <= 0).reduce((a, x) => a + x, 0);
  let peak = 0;
  let run = 0;
  let dd = 0;
  for (const x of pnl) {
    run += x;
    peak = Math.max(peak, run);
    dd = Math.max(dd, peak - run);
  }
  const rs = trades.map((t) => t.rMult).filter((x) => x != null);
  return {
    n: trades.length, wins: wins.length, winRate: trades.length ? wins.length / trades.length : null, net: gw - gl, gw, gl,
    pf: gl > 0 ? gw / gl : gw > 0 ? Infinity : 0, avgWin: wins.length ? gw / wins.length : null,
    avgLoss: trades.length - wins.length ? -gl / (trades.length - wins.length) : null, maxDrawdown: dd,
    avgR: rs.length ? rs.reduce((a, x) => a + x, 0) / rs.length : null,
  };
}

/* ======================================================================================
 * The bot
 * ==================================================================================== */
export function createPaBot({ readJSON, writeJSON }) {
  const C = config();
  const configured = !!(C.key && C.secret);
  const paperOnly = /paper-api\.alpaca\.markets/.test(C.trading);
  let s = null;
  let busy = false;
  let clock = null;
  let clockAt = 0;
  let account = null;
  let lastError = '';
  const bars = { day: {}, m15: {}, m5: {}, at: { day: 0, m15: 0, m15full: 0, m5: 0 } };
  const earnings = { at: '', bySym: {}, ok: false, error: '', tryAt: 0 };
  const lastEval = {};

  const fresh = () => ({ v: 1, running: true, startedAt: Date.now(), positions: [], closed: [], signals: [], thoughts: [], equity: [], usedZones: {} });
  const save = () => writeJSON('pabot.json', s).catch(() => {});
  const think = (msg) => {
    s.thoughts.push({ t: Date.now(), msg });
    if (s.thoughts.length > 120) s.thoughts.splice(0, s.thoughts.length - 120);
  };
  const logSignal = (x) => {
    s.signals.push({ t: Date.now(), ...x });
    if (s.signals.length > 400) s.signals.splice(0, s.signals.length - 400);
  };

  async function api(base, path, opts = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20_000);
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

  async function stockBars(timeframe, startIso) {
    const out = {};
    let token = null;
    do {
      const q = new URLSearchParams({ symbols: C.all.join(','), timeframe, start: startIso, feed: 'iex', limit: '10000', adjustment: 'split' });
      if (token) q.set('page_token', token);
      const j = await api(C.data, `/v2/stocks/bars?${q}`);
      for (const [k, v] of Object.entries((j && j.bars) || {})) (out[k] = out[k] || []).push(...v);
      token = j && j.next_page_token;
    } while (token);
    return out;
  }

  async function refreshBars(force) {
    const now = Date.now();
    if (force || now - bars.at.day > 3 * 3600e3) {
      const raw = await stockBars('1Day', new Date(now - 240 * 864e5).toISOString());
      for (const sym of C.all) bars.day[sym] = dailyBars(raw[sym]);
      bars.at.day = now;
    }
    // 15-minute history: the full 75 days hourly, the last 2 days every minute, merged.
    const full = force || now - bars.at.m15full > 3600e3;
    if (full || now - bars.at.m15 > 60_000) {
      const raw = await stockBars('15Min', new Date(now - (full ? 75 : 2) * 864e5).toISOString());
      for (const sym of C.all) {
        const fresh = sessionBars(raw[sym], 15);
        if (full) bars.m15[sym] = fresh;
        else {
          const cut = fresh.length ? fresh[0].t : Infinity;
          bars.m15[sym] = (bars.m15[sym] || []).filter((b) => b.t < cut).concat(fresh);
        }
      }
      if (full) bars.at.m15full = now;
      bars.at.m15 = now;
    }
    if (force || now - bars.at.m5 > 60_000) {
      const raw = await stockBars('5Min', new Date(now - 6 * 864e5).toISOString());
      for (const sym of C.all) bars.m5[sym] = sessionBars(raw[sym], 5);
      bars.at.m5 = now;
    }
  }

  async function prices(symbols) {
    const j = await api(C.data, `/v2/stocks/snapshots?symbols=${symbols.join(',')}&feed=iex`);
    const out = {};
    for (const sym of symbols) out[sym] = Number(j?.[sym]?.latestTrade?.p) || Number(j?.[sym]?.minuteBar?.c) || null;
    return out;
  }

  // Earnings: Nasdaq's public calendar, one request per date, refreshed daily.
  async function refreshEarnings(today) {
    if (earnings.at === today && earnings.ok) return;
    if (Date.now() - earnings.tryAt < 30 * 60000) return; // after a failure, wait 30 min
    earnings.tryAt = Date.now();
    const stocks = C.symbols.filter((x) => !C.funds.has(x));
    const by = {};
    try {
      for (let d = 0; d <= 12; d++) {
        const date = addDays(today, d);
        const r = await fetch(`https://api.nasdaq.com/api/calendar/earnings?date=${date}`, {
          headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36', accept: 'application/json' },
          signal: AbortSignal.timeout(15000),
        });
        if (!r.ok) throw new Error(`Nasdaq calendar ${r.status}`);
        const j = await r.json();
        for (const row of (j && j.data && j.data.rows) || []) if (stocks.includes(row.symbol) && !by[row.symbol]) by[row.symbol] = { date, time: row.time };
        await sleep(250);
      }
      earnings.bySym = by;
      earnings.at = today;
      earnings.ok = true;
      earnings.error = '';
    } catch (e) {
      earnings.ok = false;
      earnings.error = e.message;
    }
  }
  /** Trading days from `today` until a report date (0 = today). Weekends skipped; holidays ignored. */
  function tradingDaysUntil(today, date) {
    let n = 0;
    for (let d = today; d < date; d = addDays(d, 1)) {
      const wd = new Date(toUTC(d)).getUTCDay();
      if (wd !== 0 && wd !== 6) n++;
    }
    return n;
  }

  const open = () => s.positions.filter((p) => ['opening', 'open', 'closing'].includes(p.status));

  /* ---------- choosing a contract ---------- */
  async function pickContract(sym, side, price, plan, today) {
    const q = new URLSearchParams({
      feed: C.optionFeed, type: side, limit: '1000',
      expiration_date_gte: addDays(today, plan.dteMin), expiration_date_lte: addDays(today, plan.dteMax),
      strike_price_gte: String(Math.floor(price * 0.85)), strike_price_lte: String(Math.ceil(price * 1.15)),
    });
    const snaps = {};
    let token = null;
    do {
      if (token) q.set('page_token', token);
      const j = await api(C.data, `/v1beta1/options/snapshots/${sym}?${q}`);
      Object.assign(snaps, (j && j.snapshots) || {});
      token = j && j.next_page_token;
    } while (token && Object.keys(snaps).length < 4000);
    const rows = [];
    for (const [osym, snap] of Object.entries(snaps)) {
      const m = /^([A-Z.]{1,6})(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(osym);
      if (!m) continue;
      const exp = `20${m[2]}-${m[3]}-${m[4]}`;
      const bid = Number(snap?.latestQuote?.bp) || 0;
      const ask = Number(snap?.latestQuote?.ap) || 0;
      const delta = snap?.greeks?.delta != null ? Math.abs(Number(snap.greeks.delta)) : null;
      if (!(bid > 0 && ask > 0) || delta == null) continue;
      const mid = (bid + ask) / 2;
      rows.push({ sym: osym, exp, strike: Number(m[6]) / 1000, bid, ask, mid, delta, spreadPct: (ask - bid) / mid, dte: daysBetween(today, exp) });
    }
    if (!rows.length) return { none: 'no quoted contracts with Greeks in range' };
    const exps = [...new Set(rows.map((r) => r.exp))].sort((a, b) => Math.abs(daysBetween(today, a) - plan.dteTarget) - Math.abs(daysBetween(today, b) - plan.dteTarget));
    for (const exp of exps) {
      const ok = rows.filter((r) => r.exp === exp && r.delta >= C.deltaMin && r.delta <= C.deltaMax).sort((a, b) => Math.abs(a.delta - C.delta) - Math.abs(b.delta - C.delta));
      if (!ok.length) continue;
      const best = ok[0];
      if (best.spreadPct > C.maxSpreadPct) return { none: `the ${best.strike} ${side} (${exp}) has too wide a bid/ask (${(best.spreadPct * 100).toFixed(1)}% of its price)` };
      return { contract: best };
    }
    return { none: `no ${side} near ${C.delta} delta ${plan.dteMin}-${plan.dteMax} days out` };
  }

  /* ---------- entries ---------- */
  function chartsFor(sym, strat) {
    const m15 = bars.m15[sym] || [];
    const hours = groupBars(m15, hourBucket, hourEnd);
    if (strat === 'swing') {
      const four = groupBars(m15, fourHourBucket, fourHourEnd);
      return { trendBars: bars.day[sym] || [], zoneBars: four, entryBars: hours };
    }
    return { trendBars: hours, zoneBars: m15, entryBars: bars.m5[sym] || [] };
  }
  // Only finished candles count. A candle is finished when its end time has passed.
  const finished = (arr, now) => arr.filter((b) => b.end <= now);

  async function evaluate(sym, strat, now, today, price, dayEquityOk) {
    const plan = C[strat];
    const ch = chartsFor(sym, strat);
    const entryDone = finished(ch.entryBars, now);
    const lastBar = entryDone[entryDone.length - 1];
    if (!lastBar) return;
    const key = `${sym}|${strat}`;
    if (lastEval[key] === lastBar.t) return; // already looked at this candle
    lastEval[key] = lastBar.t;
    const sig = findSignal({ trendBars: finished(ch.trendBars, now), zoneBars: finished(ch.zoneBars, now), entryBars: entryDone, price, rules: plan });
    const base = { sym, strat, trend: sig.trend, zone: sig.zone ? { kind: sig.zone.kind, low: sig.zone.low, top: sig.zone.top } : null };
    if (sig.none) {
      // Keep the log readable: only record "waiting" states when they change.
      const prev = s.signals.slice().reverse().find((x) => x.sym === sym && x.strat === strat);
      if (!prev || prev.reason !== sig.none) logSignal({ ...base, decision: 'wait', reason: sig.none });
      return;
    }
    const zoneId = `${sym}|${strat}|${sig.zone.kind}|${sig.zone.baseT}`;
    if (s.usedZones[zoneId]) return;
    s.usedZones[zoneId] = Date.now();
    return act(sym, strat, sig, now, today, dayEquityOk);
  }

  async function evaluateOrb(sym, now, today, price, dayEquityOk) {
    const done = finished(bars.m5[sym] || [], now);
    const lastBar = done[done.length - 1];
    if (!lastBar) return;
    const key = `${sym}|orb`;
    if (lastEval[key] === lastBar.t) return;
    lastEval[key] = lastBar.t;
    const sig = orbSignal({ bars: done, date: today, price, rules: C.orb });
    const base = { sym, strat: 'orb', trend: sig.trend, zone: sig.range ? { kind: 'range', low: sig.range.low, top: sig.range.high } : null };
    if (sig.none) {
      const prev = s.signals.slice().reverse().find((x) => x.sym === sym && x.strat === 'orb');
      if (!prev || prev.reason !== sig.none) logSignal({ ...base, decision: 'wait', reason: sig.none });
      return;
    }
    const id = `${sym}|orb|${today}`;
    if (s.usedZones[id]) return; // one opening-range trade per symbol per day
    s.usedZones[id] = Date.now();
    return act(sym, 'orb', { ...sig, zone: { kind: 'range', low: sig.range.low, top: sig.range.high } }, now, today, dayEquityOk);
  }

  /** A setup was found: check the limits, pick a contract, size it and place the order. */
  async function act(sym, strat, sig, now, today, dayEquityOk) {
    const plan = C[strat];
    const base = { sym, strat, trend: sig.trend, zone: sig.zone ? { kind: sig.zone.kind, low: sig.zone.low, top: sig.zone.top } : null };
    const skip = (reason) => logSignal({ ...base, decision: 'skip', side: sig.side, entry: sig.entry, stop: sig.stop, target: sig.target, reason });
    if (!s.running) return skip('paused by you');
    if (!dayEquityOk) return skip('down 3% today: no new trades until tomorrow');
    if (open().length >= C.maxOpen) return skip(`${C.maxOpen} trades already open`);
    if (open().some((p) => p.sym === sym)) return skip(`already in a ${sym} trade`);
    if (strat === 'day' || strat === 'orb') {
      const m = et(now).minutes;
      if (m < plan.entryStart || m > plan.entryEnd) return skip(strat === 'orb' ? 'outside opening-range entry hours (9:45-12:00 ET)' : 'outside day-trade entry hours (9:45-3:00 ET)');
    }
    if (strat === 'swing' && !C.funds.has(sym)) {
      if (!earnings.ok) return skip(`couldn't check ${sym}'s earnings date (${earnings.error || 'calendar unavailable'}), so no swing trade`);
      const e = earnings.bySym[sym];
      if (e && tradingDaysUntil(today, e.date) <= C.earningsDays) return skip(`${sym} reports earnings ${e.date}: no swing trades within ${C.earningsDays} days of a report`);
    }
    const pick = await pickContract(sym, sig.side, sig.entry, plan, today);
    if (pick.none) return skip(pick.none);
    const k = pick.contract;
    const equity = Number(account.equity);
    const riskUsd = equity * C.riskPct;
    const qty = contractsFor({ riskUsd, r: sig.r, delta: k.delta, bid: k.bid, ask: k.ask, equity, maxPremiumPct: C.maxPremiumPct });
    if (qty < 1) return skip(`one contract would risk more than ${money(riskUsd)} with this stop`);
    // Pay the ask (owner's choice, Dec 1): Alpaca's free quotes are adjusted, and bids below the ask
    // missed real setups. Paying the ask fills like a market order and the cost shows in the results.
    const limit = optTick(k.ask, sym, 'buy');
    const order = await api(C.trading, '/v2/orders', { method: 'POST', body: { symbol: k.sym, qty: String(qty), side: 'buy', type: 'limit', limit_price: limit.toFixed(2), time_in_force: 'day' } });
    const pos = {
      id: order.id, status: 'opening', sym, strat, side: sig.side, contract: k.sym, strike: k.strike, exp: k.exp, qty, limit, placedAt: Date.now(),
      deltaAtEntry: k.delta, stockEntry: sig.entry, stop: sig.stop, target: sig.target, r: sig.r, zone: base.zone, riskUsd, why: sig.why, openDate: today,
    };
    s.positions.push(pos);
    logSignal({ ...base, decision: 'buy', side: sig.side, entry: sig.entry, stop: sig.stop, target: sig.target, reason: sig.why, contract: k.sym, qty });
    think(`${strat === 'swing' ? 'Swing' : 'Day'} ${sym}: ${sig.why}. Buying ${qty} ${sym} ${k.strike} ${sig.side}${qty > 1 ? 's' : ''} (${k.exp}, delta ${k.delta.toFixed(2)}) at up to $${limit.toFixed(2)}. Stop ${sig.stop.toFixed(2)}, target ${sig.target.toFixed(2)} on ${sym}, about ${money(riskUsd)} at risk.`);
  }

  /* ---------- orders and exits ---------- */
  async function checkOrders() {
    for (const p of s.positions) {
      if (p.status === 'opening') {
        const o = await api(C.trading, `/v2/orders/${p.id}`);
        if (o.status === 'filled') {
          p.status = 'open';
          p.optEntry = Number(o.filled_avg_price);
          p.qty = Number(o.filled_qty) || p.qty;
          p.openedAt = Date.parse(o.filled_at) || Date.now();
          p.cost = p.optEntry * 100 * p.qty;
          think(`Filled: ${p.qty} ${p.sym} ${p.strike} ${p.side} at $${p.optEntry.toFixed(2)} (${money(p.cost)}).`);
        } else if (['canceled', 'expired', 'rejected'].includes(o.status)) {
          p.status = 'void';
          think(`${p.sym} ${p.side} entry ${o.status}${o.reject_reason ? ': ' + o.reject_reason : ''}.`);
        } else if (Date.now() - p.placedAt > 2 * 60000) {
          await api(C.trading, `/v2/orders/${p.id}`, { method: 'DELETE' }).catch(() => {});
          const o2 = await api(C.trading, `/v2/orders/${p.id}`).catch(() => null);
          if (o2 && Number(o2.filled_qty) > 0) {
            p.status = 'open';
            p.optEntry = Number(o2.filled_avg_price);
            p.qty = Number(o2.filled_qty);
            p.openedAt = Date.now();
            p.cost = p.optEntry * 100 * p.qty;
            think(`Partly filled: ${p.qty} ${p.sym} ${p.side} at $${p.optEntry.toFixed(2)}; the rest was canceled.`);
          } else {
            p.status = 'void';
            think(`${p.sym} ${p.side} didn't fill at $${p.limit.toFixed(2)} in 2 minutes. Canceled: no chasing.`);
          }
        }
      } else if (p.status === 'closing') {
        const o = await api(C.trading, `/v2/orders/${p.closeId}`);
        if (o.status === 'filled') finish(p, Number(o.filled_avg_price));
        else if (!p.marketSent && (['canceled', 'expired', 'rejected'].includes(o.status) || Date.now() - p.closePlacedAt > 60_000)) {
          if (!['canceled', 'expired', 'rejected'].includes(o.status)) await api(C.trading, `/v2/orders/${p.closeId}`, { method: 'DELETE' }).catch(() => {});
          // Second try, once: a market order.
          const mo = await api(C.trading, '/v2/orders', { method: 'POST', body: { symbol: p.contract, qty: String(p.qty), side: 'sell', type: 'market', time_in_force: 'day' } });
          p.closeId = mo.id;
          p.marketSent = true;
          think(`${p.sym} ${p.side}: selling at the bid didn't fill in a minute, sent a market order.`);
        } else if (p.marketSent && ['canceled', 'expired', 'rejected'].includes(o.status)) {
          p.status = 'open';
          p.marketSent = false;
          think(`${p.sym} ${p.side}: the market sell was ${o.status}. Will try again next minute.`);
        }
      }
    }
    s.positions = s.positions.filter((p) => p.status !== 'void' || Date.now() - p.placedAt < 864e5);
  }

  function finish(p, exitPx) {
    p.status = 'closed';
    p.optExit = exitPx;
    p.closedAt = Date.now();
    p.pnl = (exitPx - p.optEntry) * 100 * p.qty;
    p.pct = exitPx / p.optEntry - 1;
    p.rMult = p.riskUsd ? p.pnl / p.riskUsd : null;
    s.closed.push(p);
    s.positions = s.positions.filter((x) => x !== p);
    think(`Closed ${p.strat} ${p.sym} ${p.strike} ${p.side} on ${p.exitWhy}: ${p.pnl >= 0 ? '+' : ''}${money(p.pnl)} (${(p.pct * 100).toFixed(1)}%, ${p.rMult != null ? p.rMult.toFixed(2) + 'R' : ''}).`);
  }

  async function manage(now, today, px) {
    const live = s.positions.filter((p) => p.status === 'open');
    if (!live.length) return;
    const q = new URLSearchParams({ symbols: live.map((p) => p.contract).join(','), feed: C.optionFeed });
    const j = await api(C.data, `/v1beta1/options/snapshots?${q}`);
    const m = et(now).minutes;
    for (const p of live) {
      const snap = j && j.snapshots && j.snapshots[p.contract];
      const bid = Number(snap?.latestQuote?.bp) || 0;
      const ask = Number(snap?.latestQuote?.ap) || 0;
      if (bid > 0) p.optBid = bid;
      if (ask > 0) p.optMark = (bid + ask) / 2;
      const stock = px[p.sym];
      if (stock) p.stockNow = stock;
      let why = null;
      if (stock && (p.side === 'call' ? stock <= p.stop : stock >= p.stop)) why = 'stop (stock hit the stop level)';
      else if (stock && (p.side === 'call' ? stock >= p.target : stock <= p.target)) why = 'target (2x the risk)';
      else if (p.optBid && p.optBid <= p.optEntry * (1 - C.optionStop)) why = 'backup stop (option lost half its value)';
      else if ((p.strat === 'day' || p.strat === 'orb') && m >= C.day.flatAt) why = 'day trade: closed by 3:30';
      else if (p.strat === 'swing' && m >= C.day.flatAt && tradingDaysUntil(p.openDate, today) >= C.swing.maxHoldDays) why = `held ${C.swing.maxHoldDays} trading days`;
      else if (p.strat === 'swing' && m >= C.day.flatAt && !C.funds.has(p.sym) && earnings.bySym[p.sym] && tradingDaysUntil(today, earnings.bySym[p.sym].date) <= 1) why = `earnings ${earnings.bySym[p.sym].date}: closed the day before`;
      else if (p.strat === 'swing' && daysBetween(today, p.exp) <= 2 && m >= C.day.flatAt) why = 'option close to expiring';
      if (!why) continue;
      p.exitWhy = why;
      const limit = optTick(p.optBid || 0.01, p.sym, 'sell');
      const order = await api(C.trading, '/v2/orders', { method: 'POST', body: { symbol: p.contract, qty: String(p.qty), side: 'sell', type: 'limit', limit_price: limit.toFixed(2), time_in_force: 'day' } });
      p.status = 'closing';
      p.closeId = order.id;
      p.closePlacedAt = Date.now();
      think(`Selling ${p.sym} ${p.strike} ${p.side} on ${why}. ${p.sym} at ${stock ? stock.toFixed(2) : '?'}, limit $${limit.toFixed(2)}.`);
    }
  }

  // A position closed by hand in Alpaca stops being tracked as open.
  async function reconcile() {
    const live = s.positions.filter((p) => p.status === 'open');
    if (!live.length) return;
    const held = new Set(((await api(C.trading, '/v2/positions')) || []).map((x) => x.symbol));
    for (const p of live) {
      if (!held.has(p.contract)) {
        p.exitWhy = 'closed outside Jarvis (or expired)';
        finish(p, p.optBid || p.optMark || 0);
      }
    }
  }

  async function tick() {
    if (busy || !s || !configured || !paperOnly) return;
    busy = true;
    try {
      const now = Date.now();
      if (!clock || now - clockAt > 5 * 60000) {
        clock = await api(C.trading, '/v2/clock');
        clockAt = now;
      }
      account = await api(C.trading, '/v2/account');
      const isOpen = !!clock.is_open;
      const today = et(now).date;
      await checkOrders();
      await refreshEarnings(today); // daily, market open or not, so the dashboard always shows it
      if (isOpen) {
        await refreshBars(false);
        const px = await prices(C.all);
        await manage(now, today, px);
        if (now % (10 * 60000) < 60000) await reconcile();
        const dayOk = Number(account.equity) > Number(account.last_equity) * (1 - C.dailyLossPct);
        for (const sym of C.symbols) {
          for (const strat of ['day', 'swing']) {
            try {
              await evaluate(sym, strat, now, today, px[sym], dayOk);
            } catch (e) {
              think(`${strat} ${sym}: ${e.message}`);
            }
          }
        }
        for (const sym of C.orb.on ? C.orb.symbols : []) {
          try {
            await evaluateOrb(sym, now, today, px[sym], dayOk);
          } catch (e) {
            think(`opening range ${sym}: ${e.message}`);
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

  return {
    async start() {
      s = (await readJSON('pabot.json', null)) || fresh();
      if (s.v !== 1) s = fresh();
      if (configured && paperOnly && s.thoughts.length && !s.orbOn) think(`New strategy from your video: Opening range on ${C.orb.symbols.join(' and ')}. Range = first 15 minutes; a 5-minute close outside it; buy when price comes back to the broken edge and holds; stop just past the edge; target ${C.orb.rr}x the risk; one per symbol per day, entries until 12:00 ET.`);
      s.orbOn = true;
      if (configured && paperOnly && !C.orb.on && !s.orbPaused) {
        think('Opening range paused (your call, Dec 9): 18 trades, 4 wins, -$1,593, and most stops hit within minutes. Swing and day trades keep running; open trades are still managed.');
        s.orbPaused = true;
      }
      if (C.orb.on) s.orbPaused = false;
      if (configured && paperOnly && !s.thoughts.length) think(`Price Action Bot started on its own Alpaca paper account: swing and day trades on ${C.symbols.join(', ')}.`);
      if (configured && paperOnly) {
        setInterval(tick, 60_000);
        tick();
      }
    },
    tick,
    _debug: () => ({ s, bars, earnings }),
    _test: {
      act: async (sym, strat, sig, now, today, ok = true) => {
        account = await api(C.trading, '/v2/account');
        return act(sym, strat, sig, now, today, ok);
      },
      checkOrders: () => checkOrders(),
      manage: (now, today, px) => manage(now, today, px),
      earnings: (today) => refreshEarnings(today),
    },
    state() {
      if (!configured) return { configured: false };
      if (!paperOnly) return { configured: false, error: 'PA_ALPACA_BASE_URL points at a live account. Jarvis only runs this bot on paper-api.alpaca.markets.' };
      if (!s) return { configured: true, error: 'starting' };
      const view = (p) => ({
        sym: p.sym, strat: p.strat, side: p.side, status: p.status, contract: p.contract, strike: p.strike, exp: p.exp, qty: p.qty,
        stockEntry: p.stockEntry, stop: p.stop, target: p.target, stockNow: p.stockNow ?? null, optEntry: p.optEntry ?? null, optMark: p.optMark ?? null,
        pnl: p.status === 'closed' ? p.pnl : p.optEntry && p.optMark ? (p.optMark - p.optEntry) * 100 * p.qty : null, pct: p.pct ?? null, rMult: p.rMult ?? null,
        why: p.why, exitWhy: p.exitWhy || null, openedAt: p.openedAt || p.placedAt, closedAt: p.closedAt || null, riskUsd: p.riskUsd,
      });
      const by = (strat) => s.closed.filter((p) => p.strat === strat);
      return {
        configured: true, running: s.running, startedAt: s.startedAt, lastError,
        market: clock ? { isOpen: !!clock.is_open, nextOpen: clock.next_open, nextClose: clock.next_close } : null,
        account: account ? { equity: Number(account.equity), lastEquity: Number(account.last_equity), cash: Number(account.cash), level: account.options_trading_level ?? null } : null,
        earnings: { ok: earnings.ok, error: earnings.error, dates: earnings.bySym },
        stats: { swing: statsOf(by('swing')), day: statsOf(by('day')), orb: statsOf(by('orb')), all: statsOf(s.closed) },
        open: open().map(view), closed: s.closed.slice(-60).reverse().map(view),
        signals: s.signals.slice(-60).reverse(), thoughts: s.thoughts.slice(-40), equity: s.equity.slice(-1500),
        rules: { symbols: C.symbols, riskPct: C.riskPct, maxOpen: C.maxOpen, dailyLossPct: C.dailyLossPct, delta: C.delta, rr: C.rr, swing: C.swing, day: C.day, orb: C.orb, earningsDays: C.earningsDays },
      };
    },
    setRunning(v) {
      if (!s) return;
      s.running = !!v;
      think(v ? 'Resumed. New trades allowed again.' : 'Paused new trades. Open ones are still managed.');
      save();
    },
    reset() {
      s = fresh();
      think('Reset the record. Positions already open in Alpaca are not touched.');
      save();
    },
  };
}
