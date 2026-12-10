// Forex "morning" strategy (owner's design, Dec 8): trade with the trend, buy oversold pullbacks to
// support (sell overbought rallies to resistance), New York morning only.
//
//   Hours:   entries 8 AM - 2 PM New York time; anything still open closes at 2 PM.
//   Trend:   price above the 200 EMA = buys only; below = sells only.
//   S/R:     zigzag swing lows are support, swing highs are resistance (a swing counts once price has
//            reversed by 3x the average candle range). Price must be at a support level (buys) or
//            resistance level (sells) in the last few candles.
//   Trigger: stochastic (14,3,3) under 20 and %K crossing up through %D (buys) / over 80 crossing down
//            (sells), AND the MACD (12,26,9) below zero and crossing up through its signal line (buys) /
//            above zero crossing down (sells). Both within the last 3 candles; it fires once, when the
//            second one happens.
//   Stop:    just past the support (resistance) level or the pullback's low (high), whichever is further.
//   Target:  the next resistance (support) level. Skipped if that's under 1.5x the risk. If there is
//            no level beyond price (new highs/lows), 2x the risk.
//
// Everything here is pure and works on any candle size, so the backtest and the bot share it.

export const SR_RULES = {
  startMin: 8 * 60, endMin: 14 * 60, tz: 'America/New_York',
  emaLen: 200, stochK: 14, stochSmooth: 3, stochD: 3, oversold: 20, overbought: 80,
  macdFast: 12, macdSlow: 26, macdSignal: 9, crossWithin: 3,
  zigAtr: 3, atrLen: 14, touchBars: 6, touchAtr: 0.5, stopAtr: 0.25, minRAtr: 0.5, maxRAtr: 5,
  minTargetR: 1.5, fallbackR: 2, levels: 30,
};
// Calls and puts with a fixed expiry (owner, Dec 8): a call wins if price is higher at expiry, a put if
// lower. No stop or target, so the stop-distance and room-to-target checks don't apply.
// Hours (owner, Dec 10): whenever the currency market is open, see inSession(). Earlier windows were
// 8 AM - 2 PM (backtests), then 8 AM - 4 PM and 6 AM - 4 PM New York.
export const BINARY_RULES = { ...SR_RULES, session: 'fx24', rolloverFrom: 16 * 60 + 45, rolloverTo: 17 * 60 + 15, fridayEnd: 16 * 60, binary: true, expiries: [2, 5, 15, 30, 60], volLow: 0.75, volHigh: 1.75, volLookback: 500 };
// The PO Bot's live rules (owner, Dec 8, after the backtests): MACD dropped. Trend (200 EMA) + price at
// zigzag support/resistance + stochastic turning from oversold/overbought. BINARY_RULES (with MACD)
// stays as a rule test.
export const PO_RULES = { ...BINARY_RULES, useMacd: false };

/*
 * Extra checks (owner approved, Dec 8), each tested as its own rule set next to the owner's rules:
 *   htf:       the bigger chart agrees: 1-hour chart above/below its 200 EMA for 5, 15 and 30-minute
 *              signals; the 4-hour chart for 1-hour signals.
 *   rejection: one of the last 3 candles shows rejection at the level: a long wick (half the candle or
 *              more) through the level with the close back in the trade's half, or an engulfing candle.
 *   vol:       the pair is moving normally: average candle size between 0.75x and 1.75x its usual
 *              (median of the last 500 candles).
 */
export function rejectionAt(bars, i, side) {
  for (let j = Math.max(1, i - 2); j <= i; j++) {
    const b = bars[j];
    const p = bars[j - 1];
    const range = b.h - b.l;
    if (!(range > 0)) continue;
    if (side === 'call') {
      if (Math.min(b.o, b.c) - b.l >= 0.5 * range && b.c >= b.l + 0.5 * range) return 'long lower wick';
      if (b.c > b.o && p.c < p.o && b.c >= p.o && b.o <= p.c) return 'bullish engulfing';
    } else {
      if (b.h - Math.max(b.o, b.c) >= 0.5 * range && b.c <= b.h - 0.5 * range) return 'long upper wick';
      if (b.c < b.o && p.c > p.o && b.c <= p.o && b.o >= p.c) return 'bearish engulfing';
    }
  }
  return null;
}

export function volRatio(I, i, n = 500) {
  const xs = [];
  for (let j = Math.max(0, i - n + 1); j <= i; j++) if (I.atr[j] != null) xs.push(I.atr[j]);
  if (xs.length < 50 || I.atr[i] == null) return null;
  xs.sort((a, b) => a - b);
  const med = xs[xs.length >> 1];
  return med > 0 ? Math.round((I.atr[i] / med) * 100) / 100 : null;
}

/** Adds the extra checks to a call/put signal. `htf` is the bigger chart's trend: 'up', 'down' or null. */
export function enrich(sig, bars, I, i, htf, R = BINARY_RULES) {
  const rej = rejectionAt(bars, i, sig.side);
  const vr = volRatio(I, i, R.volLookback);
  sig.checks = {
    htf: htf == null ? null : htf === (sig.side === 'call' ? 'up' : 'down'),
    rejection: !!rej,
    vol: vr == null ? null : vr >= R.volLow && vr <= R.volHigh,
  };
  sig.features = { ...(sig.features || {}), htf: sig.checks.htf, rejection: rej, volRatio: vr };
  return sig;
}

/** Trend of a finished bigger-chart candle series at time T: 'up' if its last close is above the 200 EMA. */
export function trendAt(bars, e200, T) {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (bars[m].end <= T) lo = m + 1;
    else hi = m;
  }
  const i = lo - 1;
  if (i < 0 || e200[i] == null) return null;
  return bars[i].c > e200[i] ? 'up' : 'down';
}

/* ---------- clock ---------- */
const fmtCache = new Map();
/**
 * Is the PO Bot taking new signals at time ms? With session 'fx24': whenever the currency market is
 * open, Sunday 5 PM to Friday 5 PM New York, except around the daily 5 PM rollover (rolloverFrom to
 * rolloverTo: spreads widen and prices jump; this also skips the first 15 minutes after the Sunday open)
 * and after fridayEnd on Friday, so every expiry is scored before the weekend close.
 * Otherwise: Monday-Friday, startMin to endMin.
 */
export function inSession(ms, R = BINARY_RULES) {
  const z = zoned(ms, R.tz);
  const m = z.minutes;
  if (R.session !== 'fx24') return z.weekday !== 'Sat' && z.weekday !== 'Sun' && m >= R.startMin && m < R.endMin;
  if (z.weekday === 'Sat') return false;
  if (z.weekday === 'Sun') return m >= R.rolloverTo;
  if (z.weekday === 'Fri') return m < R.fridayEnd;
  return m < R.rolloverFrom || m >= R.rolloverTo;
}

export function zoned(ms, tz) {
  const key = tz + Math.floor(ms / 60000);
  const hit = fmtCache.get(key);
  if (hit) return hit;
  let f = fmtCache.get('fmt:' + tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
    fmtCache.set('fmt:' + tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const out = { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute), weekday: p.weekday };
  if (fmtCache.size > 400000) fmtCache.clear();
  fmtCache.set(key, out);
  return out;
}

/* ---------- indicators (index i only uses candles 0..i) ---------- */
export function ema(values, n) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let start = values.findIndex((v) => v != null);
  if (start < 0 || values.length - start < n) return out;
  let e = 0;
  for (let i = start; i < start + n; i++) e += values[i];
  e /= n;
  out[start + n - 1] = e;
  for (let i = start + n; i < values.length; i++) {
    e = values[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}
const sma = (values, n) => {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] == null) {
      sum = 0;
      cnt = 0;
      continue;
    }
    sum += values[i];
    cnt++;
    if (cnt > n) sum -= values[i - n];
    if (cnt >= n) out[i] = sum / n;
  }
  return out;
};

export function indicators(bars, R = SR_RULES) {
  const c = bars.map((b) => b.c);
  const e200 = ema(c, R.emaLen);
  const fast = ema(c, R.macdFast);
  const slow = ema(c, R.macdSlow);
  const macd = c.map((_, i) => (fast[i] == null || slow[i] == null ? null : fast[i] - slow[i]));
  const signal = ema(macd, R.macdSignal);
  const raw = bars.map((b, i) => {
    if (i < R.stochK - 1) return null;
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - R.stochK + 1; j <= i; j++) {
      hh = Math.max(hh, bars[j].h);
      ll = Math.min(ll, bars[j].l);
    }
    return hh > ll ? ((b.c - ll) / (hh - ll)) * 100 : 50;
  });
  const k = sma(raw, R.stochSmooth);
  const d = sma(k, R.stochD);
  const tr = bars.map((b, i) => (i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l));
  const atr = sma(tr, R.atrLen);
  const pivots = zigzag(bars, atr, R.zigAtr);
  return { e200, macd, signal, k, d, atr, pivots };
}

/**
 * Zigzag swings without hindsight: a swing high is only known once price has fallen `mult` x ATR
 * from it (and the reverse for lows). Each pivot records `conf`, the candle where it became known.
 */
export function zigzag(bars, atr, mult) {
  const piv = [];
  let dir = 0;
  let hi = -Infinity;
  let hiI = -1;
  let lo = Infinity;
  let loI = -1;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const a = atr[i];
    if (b.h > hi) {
      hi = b.h;
      hiI = i;
    }
    if (b.l < lo) {
      lo = b.l;
      loI = i;
    }
    if (a == null) continue;
    const need = mult * a;
    if (dir >= 0 && hi - b.l >= need && hiI < i) {
      if (dir === 0 || dir === 1) piv.push({ type: 'H', price: hi, idx: hiI, conf: i });
      dir = -1;
      lo = b.l;
      loI = i;
      hi = -Infinity;
    } else if (dir <= 0 && b.h - lo >= need && loI < i) {
      piv.push({ type: 'L', price: lo, idx: loI, conf: i });
      dir = 1;
      hi = b.h;
      hiI = i;
      lo = Infinity;
    }
  }
  return piv;
}

const crossUp = (a, b, j) => a[j - 1] != null && b[j - 1] != null && a[j - 1] <= b[j - 1] && a[j] > b[j];
const crossDown = (a, b, j) => a[j - 1] != null && b[j - 1] != null && a[j - 1] >= b[j - 1] && a[j] < b[j];

function triggers(I, i, R) {
  const w = R.crossWithin;
  let stochUp = false;
  let stochDn = false;
  let macdUp = false;
  let macdDn = false;
  for (let j = Math.max(1, i - w + 1); j <= i; j++) {
    if (R.useStoch === false) {
      stochUp = stochDn = true;
    } else if (crossUp(I.k, I.d, j) && Math.min(I.k[j - 1], I.k[j]) < R.oversold) stochUp = true;
    else if (crossDown(I.k, I.d, j) && Math.max(I.k[j - 1], I.k[j]) > R.overbought) stochDn = true;
    if (R.useMacd === false) {
      macdUp = macdDn = true;
    } else if (crossUp(I.macd, I.signal, j) && I.macd[j] < 0) macdUp = true;
    else if (crossDown(I.macd, I.signal, j) && I.macd[j] > 0) macdDn = true;
  }
  const kUp = R.useStoch === false || I.k[i] > I.d[i];
  const kDn = R.useStoch === false || I.k[i] < I.d[i];
  const mUp = R.useMacd === false || I.macd[i] > I.signal[i];
  const mDn = R.useMacd === false || I.macd[i] < I.signal[i];
  return { buy: stochUp && macdUp && kUp && mUp, sell: stochDn && macdDn && kDn && mDn };
}

/** What the chart looked like at the signal, for learning what wins. */
export function featuresAt(bars, I, i) {
  const a = I.atr[i] || 1e-9;
  let kExt = I.k[i];
  for (let j = Math.max(0, i - 3); j <= i; j++) kExt = bars[i].c > I.e200[i] ? Math.min(kExt, I.k[j]) : Math.max(kExt, I.k[j]);
  return {
    stochExtreme: Math.round(kExt),
    emaDistAtr: Math.round((Math.abs(bars[i].c - I.e200[i]) / a) * 10) / 10,
    macdAtr: Math.round((Math.abs(I.macd[i]) / a) * 100) / 100,
    atrPct: Math.round((a / bars[i].c) * 1e5) / 1e3,
  };
}

/** Pivots known by candle i (pivots sorted by conf). */
function knownPivots(piv, i, n) {
  let lo = 0;
  let hi = piv.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (piv[m].conf <= i) lo = m + 1;
    else hi = m;
  }
  return piv.slice(Math.max(0, lo - n), lo);
}

/**
 * Setup on the finished candle i. Returns { side, entry, stop, target, r, why, level } or { none }.
 * `price` (optional) is the live price to enter at; defaults to the candle's close.
 */
export function srSignal(bars, I, i, R = SR_RULES, price = null) {
  const b = bars[i];
  const a = I.atr[i];
  if (I.e200[i] == null || a == null || I.signal[i] == null || I.d[i] == null) return { none: 'not enough history for the 200 EMA' };
  const up = b.c > I.e200[i];
  const trend = up ? 'up' : 'down';
  const t = triggers(I, i, R);
  const t1 = i > 0 ? triggers(I, i - 1, R) : { buy: false, sell: false };
  const fired = up ? t.buy && !t1.buy : t.sell && !t1.sell;
  if (!fired) {
    const st = I.k[i] < R.oversold ? 'oversold' : I.k[i] > R.overbought ? 'overbought' : 'neutral';
    return { none: `${up ? 'above' : 'below'} the 200 EMA, stochastic ${Math.round(I.k[i])} (${st}), MACD ${I.macd[i] < 0 ? 'below' : 'above'} zero: no ${up ? 'buy' : 'sell'} trigger`, trend };
  }
  const piv = knownPivots(I.pivots, i, R.levels);
  const from = Math.max(0, i - R.touchBars + 1);
  let ext = up ? Infinity : -Infinity;
  for (let j = from; j <= i; j++) ext = up ? Math.min(ext, bars[j].l) : Math.max(ext, bars[j].h);
  const entry = price || b.c;
  const tol = R.touchAtr * a;
  // The level it bounced from: a swing low near the pullback's low (buys), below the entry.
  const levels = piv.filter((p) => p.type === (up ? 'L' : 'H') && (up ? p.price < entry : p.price > entry) && Math.abs(ext - p.price) <= tol);
  if (!levels.length && R.binary && R.requireLevel === false) {
    return { side: up ? 'call' : 'put', entry, trend, level: null, features: featuresAt(bars, I, i), why: `${up ? 'above' : 'below'} the 200 EMA, ${R.useStoch === false ? '' : `stochastic ${up ? 'oversold and turning up' : 'overbought and turning down'}`}${R.useStoch === false || R.useMacd === false ? '' : ', '}${R.useMacd === false ? '' : `MACD ${up ? 'below zero crossing up' : 'above zero crossing down'}`} (not at a level)` };
  }
  if (!levels.length) return { none: `${up ? 'buy' : 'sell'} trigger, but price isn't at a ${up ? 'support' : 'resistance'} level`, trend };
  const level = levels.reduce((x, p) => (up ? (p.price > x.price ? p : x) : p.price < x.price ? p : x));
  const stop = up ? Math.min(level.price, ext) - R.stopAtr * a : Math.max(level.price, ext) + R.stopAtr * a;
  const r = Math.abs(entry - stop);
  if (R.binary) {
    return {
      side: up ? 'call' : 'put', entry, trend, level: level.price, features: featuresAt(bars, I, i),
      why: [
        `${up ? 'above' : 'below'} the 200 EMA`,
        `at ${up ? 'support' : 'resistance'} ${Number(level.price.toPrecision(6))}`,
        R.useStoch === false ? '' : `stochastic ${up ? 'oversold and turning up' : 'overbought and turning down'}`,
        R.useMacd === false ? '' : `MACD ${up ? 'below zero crossing up' : 'above zero crossing down'}`,
      ].filter(Boolean).join(', '),
    };
  }
  if (r < R.minRAtr * a) return { none: 'stop too close', trend };
  if (r > R.maxRAtr * a) return { none: 'stop too far', trend };
  // Target: the next opposite level beyond the entry.
  const beyond = piv.filter((p) => p.type === (up ? 'H' : 'L') && (up ? p.price > entry : p.price < entry));
  let target;
  let tWhy;
  if (beyond.length) {
    const next = beyond.reduce((x, p) => (up ? (p.price < x.price ? p : x) : p.price > x.price ? p : x));
    if (Math.abs(next.price - entry) < R.minTargetR * r) return { none: `next ${up ? 'resistance' : 'support'} is under ${R.minTargetR}x the risk away`, trend };
    target = next.price;
    tWhy = `next ${up ? 'resistance' : 'support'}`;
  } else {
    target = up ? entry + R.fallbackR * r : entry - R.fallbackR * r;
    tWhy = `${R.fallbackR}x the risk (no ${up ? 'resistance above' : 'support below'})`;
  }
  return {
    side: up ? 'buy' : 'sell', entry, stop, target, r, trend, level: level.price,
    why: `${up ? 'above' : 'below'} the 200 EMA, at ${up ? 'support' : 'resistance'} ${Number(level.price.toPrecision(6))}, stochastic ${up ? 'oversold and turning up' : 'overbought and turning down'}, MACD ${up ? 'below zero crossing up' : 'above zero crossing down'}; target ${tWhy}`,
  };
}
