// Which changes would make the Price Action Bot better, after what trading really costs?
//
// Replays the live rules (findSignal, the same limits on open trades and size) on past prices, three ways:
//   options: the contract the bot buys (delta about 0.60, Black-Scholes at the stock's own recent volatility),
//            bought at the ask, sold at the bid
//   shares:  the same setup bought or shorted as stock, with a small slip on each side
//   free:    the same setup with no costs at all, to see whether the entry itself is worth anything
// Each idea was picked before looking at results and has to help in EVERY year, or it doesn't count.
// Not included: the earnings rule (no free history of report dates). Prices only: it never places an order.
//
// Run: node --env-file=.env scripts/pa-research.mjs [days=1460]
import { sessionBars, groupBars, dailyBars, hourBucket, hourEnd, fourHourBucket, fourHourEnd, findSignal, trendOf, emaOf, config, et } from '../server/pabot.mjs';

const C = config();
const KEY = process.env.PA_ALPACA_API_KEY_ID || process.env.ALPACA_API_KEY_ID;
const SECRET = process.env.PA_ALPACA_API_SECRET_KEY || process.env.ALPACA_API_SECRET_KEY;
if (!KEY || !SECRET) throw new Error('Needs Alpaca keys in .env');
const DAYS = Number(process.argv[2]) || 1460;
const ACCOUNT = 23000;
const RISK = ACCOUNT * C.riskPct;
const now = Date.now();
const END = new Date(now - 20 * 60000).toISOString();
const from = now - DAYS * 864e5;
const YEARS = Math.max(1, Math.round(DAYS / 365));
const yearOf = (t) => Math.min(YEARS - 1, Math.floor(((t - from) / (now - from)) * YEARS));

async function bars(timeframe, startMs, symbol) {
  const out = [];
  let token = null;
  do {
    const q = new URLSearchParams({ symbols: symbol, timeframe, start: new Date(startMs).toISOString(), end: END, feed: 'sip', limit: '10000', adjustment: 'split' });
    if (token) q.set('page_token', token);
    let r;
    for (let i = 0; i < 6; i++) {
      r = await fetch(`https://data.alpaca.markets/v2/stocks/bars?${q}`, { headers: { 'APCA-API-KEY-ID': KEY, 'APCA-API-SECRET-KEY': SECRET } });
      if (r.status !== 429) break;
      await new Promise((w) => setTimeout(w, 4000 * (i + 1)));
    }
    const j = await r.json();
    if (!r.ok) throw new Error(j.message || r.status);
    out.push(...((j.bars || {})[symbol] || []));
    token = j.next_page_token;
  } while (token);
  return out;
}
const upto = (arr, end, n) => {
  let [lo, hi] = [0, arr.length];
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (arr[m].end <= end) lo = m + 1;
    else hi = m;
  }
  return arr.slice(Math.max(0, lo - n), lo);
};

/* ---------- options ---------- */
const N = (x) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const p = Math.exp((-x * x) / 2) * 0.3989422804 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - p : p;
};
const bs = (side, S, K, years, v) => {
  const t = Math.max(years, 1e-6);
  const d1 = (Math.log(S / K) + (v * v * t) / 2) / (v * Math.sqrt(t));
  const d2 = d1 - v * Math.sqrt(t);
  return side === 'call' ? { px: S * N(d1) - K * N(d2), delta: N(d1) } : { px: K * N(-d2) - S * N(-d1), delta: N(-d1) };
};
const step = (S) => (S < 100 ? 1 : S < 250 ? 2.5 : S < 500 ? 2.5 : 5);
function pick(side, S, years, v) {
  let best = null;
  const st = ['SPY', 'QQQ'].includes(pick.sym) ? 1 : step(S);
  for (let K = Math.floor((S * 0.9) / st) * st; K <= S * 1.1; K += st) {
    const o = bs(side, S, K, years, v);
    if (o.delta < C.deltaMin || o.delta > C.deltaMax) continue;
    if (!best || Math.abs(o.delta - 0.6) < Math.abs(best.delta - 0.6)) best = { K, ...o };
  }
  return best;
}
// Half the gap between bid and ask, as a share of the option's price.
const halfSpread = (sym) => (['SPY', 'QQQ'].includes(sym) ? 0.006 : 0.018);

/* ---------- replay ---------- */
const syms = C.symbols;
const data = {};
let next = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < syms.length) {
    const sym = syms[next++];
    const [d, a, b] = await Promise.all([bars('1Day', from - 400 * 864e5, sym), bars('15Min', from - 80 * 864e5, sym), bars('5Min', from - 8 * 864e5, sym)]);
    const m15 = sessionBars(a, 15);
    data[sym] = { day: dailyBars(d), m15, m5: sessionBars(b, 5), hours: groupBars(m15, hourBucket, hourEnd), four: groupBars(m15, fourHourBucket, fourHourEnd) };
  }
}));
const slip = (sym) => (['SPY', 'QQQ'].includes(sym) ? 0.0001 : 0.0002); // shares: each side
const volOf = (days) => {
  const r = days.slice(-21).map((x, i, q) => (i ? Math.log(x.c / q[i - 1].c) : null)).filter((x) => x != null);
  return Math.max(0.1, Math.sqrt(r.reduce((s, x) => s + x * x, 0) / r.length) * Math.sqrt(252)) * 1.1;
};

/** One setup, played out: { options, shares, free } in R, under any way of getting out. */
function player({ sym, sig, T, path, dte, vol, cap, timeUp }) {
  const long = sig.side === 'call';
  const S0 = sig.entry;
  const m = et(T - 1).minutes + 1;
  const years = (dte + (960 - m) / 1440) / 365;
  pick.sym = sym;
  const o = pick(sig.side, S0, years, vol);
  const hs = halfSpread(sym);
  const ask = o ? o.px * (1 + hs) : 0;
  const per = o ? sig.r * o.delta * 100 + 2 * hs * o.px * 100 : Infinity;
  const qty = o ? Math.min(Math.floor(RISK / per), Math.floor((ACCOUNT * C.maxPremiumPct) / (ask * 100))) : 0;
  const n = Math.floor(Math.min(RISK / sig.r, cap / S0));
  const sell = (S, at) => bs(sig.side, S, o.K, years - (at - T) / 864e5 / 365, vol).px * (1 - hs);
  return (how, { rr = 2, beAt = 0, half = true } = {}) => {
    if (how === 'options' && qty < 1) return null;
    const done = (S, at, why) => {
      const move = long ? S - S0 : S0 - S;
      if (how === 'free') return { r: move / sig.r, why, at };
      if (how === 'shares') return { r: ((move - (S + S0) * slip(sym)) * n) / RISK, why, at };
      return { r: ((sell(S, at) - ask) * 100 * qty) / RISK, why, at };
    };
    const tgt = long ? S0 + rr * sig.r : S0 - rr * sig.r;
    let stop = sig.stop;
    for (const b of path) {
      if (long ? b.l <= stop : b.h >= stop) return done(long ? Math.min(stop, b.o) : Math.max(stop, b.o), b.end, 'stop'); // a gap fills at the open
      if (long ? b.h >= tgt : b.l <= tgt) return done(tgt, b.end, 'target');
      if (how === 'options' && half && sell(long ? b.l : b.h, b.end) <= ask * (1 - C.optionStop)) return { r: (-C.optionStop * ask * 100 * qty) / RISK, why: 'half', at: b.end };
      if (timeUp(b)) return done(b.c, b.end, 'time');
      if (beAt && (long ? b.h >= S0 + beAt * sig.r : b.l <= S0 - beAt * sig.r)) stop = S0;
    }
    const z = path[path.length - 1];
    return z ? done(z.c, z.end, 'time') : null;
  };
}

const dayT = [];
const swingT = [];
for (const sym of syms) {
  const D = data[sym];
  const byDate = {};
  for (const b of D.m5) (byDate[b.date] = byDate[b.date] || []).push(b);
  let used = new Set();
  for (const b5 of D.m5) {
    const T = b5.end;
    if (T < from) continue;
    const m = b5.m + 5;
    if (m < C.day.entryStart || m > C.day.entryEnd) continue;
    const entryBars = upto(D.m5, T, 300);
    const sig = findSignal({ trendBars: upto(D.hours, T, 300), zoneBars: upto(D.m15, T, 300), entryBars, price: b5.c, rules: C.day });
    if (sig.none) continue;
    const id = sig.zone.baseT + sig.zone.kind;
    if (used.has(id)) continue;
    used.add(id);
    const wd = new Date(b5.date + 'T12:00:00Z').getUTCDay();
    const dte = ['SPY', 'QQQ'].includes(sym) ? (wd === 5 ? 3 : 1) : wd === 5 ? 7 : 5 - wd; // funds: next day; stocks: that Friday
    const want = sig.side === 'call' ? 'up' : 'down';
    const e200 = emaOf(entryBars, 200);
    dayT.push({
      sym, side: sig.side, t: T, m, rPct: (sig.r / sig.entry) * 100,
      spyOk: sym === 'SPY' || trendOf(upto(data.SPY.hours, T, 300)).dir === want,
      dailyOk: trendOf(upto(D.day, T, 250)).dir === want,
      emaOk: e200 != null && (want === 'up' ? b5.c > e200 : b5.c < e200),
      go: player({ sym, sig, T, path: byDate[b5.date].filter((b) => b.t >= T), dte, vol: volOf(upto(D.day, T, 30)), cap: ACCOUNT, timeUp: (b) => b.m + 5 >= C.day.flatAt }),
    });
  }
  used = new Set();
  for (const h of D.hours) {
    const T = h.end;
    if (T < from || et(T - 1).minutes < 625) continue;
    const sig = findSignal({ trendBars: upto(D.day, T, 250), zoneBars: upto(D.four, T, 300), entryBars: upto(D.hours, T, 300), price: h.c, rules: C.swing });
    if (sig.none) continue;
    const id = sig.zone.baseT + sig.zone.kind;
    if (used.has(id)) continue;
    used.add(id);
    const later = D.m15.filter((b) => b.t >= T && b.t < T + 12 * 864e5);
    const today = et(T - 1).date;
    const dates = [...new Set(later.map((b) => b.date))].filter((d) => d > today);
    const last = dates[C.swing.maxHoldDays - 1];
    if (!last && now - T < 12 * 864e5) continue; // still open
    const want = sig.side === 'call' ? 'up' : 'down';
    swingT.push({
      sym, side: sig.side, t: T, m: 0, rPct: (sig.r / sig.entry) * 100,
      spyOk: sym === 'SPY' || trendOf(upto(data.SPY.day, T, 250)).dir === want, dailyOk: true, emaOk: true,
      go: player({ sym, sig, T, path: later, dte: 21, vol: volOf(upto(D.day, T, 30)), cap: ACCOUNT / 2, timeUp: (b) => b.date > last || (b.date === last && b.m >= 915) }),
    });
  }
}

/** The live limits: at most 4 open, one per symbol. Then the score. */
function play(list, how, name, keep = () => true, opt) {
  const open = [];
  const got = [];
  for (const x of list) {
    if (!keep(x)) continue;
    for (let i = open.length - 1; i >= 0; i--) if (open[i].at <= x.t) open.splice(i, 1);
    if (open.length >= C.maxOpen || open.some((o) => o.sym === x.sym)) continue;
    const e = x.go(how, opt);
    if (!e) continue;
    open.push({ sym: x.sym, at: e.at });
    got.push({ ...x, r: e.r, why: e.why });
  }
  const avg = (a) => (a.length ? a.reduce((q, x) => q + x.r, 0) / a.length : 0);
  const p = (v) => (v >= 0 ? '+' : '') + v.toFixed(2);
  const Z = avg(got);
  const sum = Z * got.length;
  const gl = -got.filter((x) => x.r <= 0).reduce((q, x) => q + x.r, 0);
  let [run, peak, dd] = [0, 0, 0];
  for (const x of got) { run += x.r; peak = Math.max(peak, run); dd = Math.max(dd, peak - run); }
  const sd = Math.sqrt(got.reduce((q, x) => q + (x.r - Z) ** 2, 0) / Math.max(1, got.length - 1));
  const yrs = Array.from({ length: YEARS }, (_, y) => got.filter((x) => yearOf(x.t) === y));
  console.log(`  ${name.padEnd(36)} ${String(got.length).padStart(5)} ${((100 * got.filter((x) => x.r > 0).length) / (got.length || 1)).toFixed(0).padStart(4)}%  ${(Z >= 0 ? '+' : '') + Z.toFixed(3)}R  pf ${(gl ? (sum + gl) / gl : 0).toFixed(2)}  | ${yrs.map((a) => `${p(avg(a))} (${a.length})`).join('  ')} | ${p(sum).replace(/\.\d+/, '')}R  dip ${dd.toFixed(0)}R  t ${(Z / (sd / Math.sqrt(got.length || 1))).toFixed(1)}`);
  return got;
}
const by = (got, f) => { const g = {}; for (const x of got) (g[f(x)] = g[f(x)] || []).push(x.r); return Object.entries(g).sort().map(([k, a]) => `${k} ${a.length}: ${(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2)}R`).join(' · '); };

for (const [label, list] of [['DAY TRADES', dayT], ['SWING TRADES', swingT]]) {
  list.sort((a, b) => a.t - b.t);
  console.log(`\n${label}: ${list.length} setups in ${DAYS} days, ${syms.length} symbols. 1R = $${RISK}. Average per trade, then each year oldest first.`);
  for (const how of ['free', 'shares', 'options']) {
    console.log(`\n ${how.toUpperCase()}${' '.repeat(33 - how.length)} trades  win  average`);
    const g = play(list, how, 'LIVE RULES');
    play(list, how, 'SPY trending the same way', (x) => x.spyOk);
    if (label[0] === 'D') {
      play(list, how, 'daily trend agrees', (x) => x.dailyOk);
      play(list, how, 'right side of the 200 EMA', (x) => x.emaOk);
      play(list, how, 'mornings only (to 12:00)', (x) => x.m <= 720);
    }
    play(list, how, 'calls / buys only', (x) => x.side === 'call');
    play(list, how, 'puts / shorts only', (x) => x.side === 'put');
    play(list, how, 'SPY and QQQ only', (x) => ['SPY', 'QQQ'].includes(x.sym));
    play(list, how, 'target 1x', undefined, { rr: 1 });
    play(list, how, 'target 3x', undefined, { rr: 3 });
    play(list, how, 'no target, time exit', undefined, { rr: 99 });
    play(list, how, 'stop to break-even at 1x', undefined, { beAt: 1 });
    if (how !== 'options') console.log('   ' + by(g, (x) => x.sym));
  }
}
// What simply holding the same names did, for scale.
console.log('\nJust holding, over the same days: ' + syms.map((s) => { const d = data[s].day.filter((x) => x.end >= from); return `${s} ${(100 * (d[d.length - 1].c / d[0].c - 1)).toFixed(0)}%`; }).join(' · '));
