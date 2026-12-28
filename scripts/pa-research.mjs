// Which changes would make the Price Action Bot's day trades better, after what options really cost?
//
// Replays the live rules (findSignal, the same limits on open trades and size) on two years of prices, and prices every
// trade as the OPTION the bot buys: delta about 0.60, the first expiry at least a day out, Black-Scholes at the
// stock's own recent volatility, bought at the ask, sold at the bid. Each idea was picked before looking at
// results and has to help in BOTH years, or it doesn't count. Prices only: it never places an order.
//
// Run: node --env-file=.env scripts/pa-research.mjs [days=730]
import { sessionBars, groupBars, dailyBars, hourBucket, hourEnd, fourHourBucket, fourHourEnd, findSignal, trendOf, emaOf, config, et } from '../server/pabot.mjs';

const C = config();
const KEY = process.env.PA_ALPACA_API_KEY_ID || process.env.ALPACA_API_KEY_ID;
const SECRET = process.env.PA_ALPACA_API_SECRET_KEY || process.env.ALPACA_API_SECRET_KEY;
if (!KEY || !SECRET) throw new Error('Needs Alpaca keys in .env');
const DAYS = Number(process.argv[2]) || 730;
const ACCOUNT = 23000;
const RISK = ACCOUNT * C.riskPct;
const now = Date.now();
const END = new Date(now - 20 * 60000).toISOString();
const from = now - DAYS * 864e5;
const mid = now - (DAYS / 2) * 864e5;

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
const all = [];
let tooBig = 0;
for (const sym of syms) {
  const D = data[sym];
  const spyH = data.SPY.hours;
  const used = new Set();
  const byDate = {};
  for (const b of D.m5) (byDate[b.date] = byDate[b.date] || []).push(b);
  for (const b5 of D.m5) {
    const T = b5.end;
    if (T < from) continue;
    const m = b5.m + 5;
    if (m < C.day.entryStart || m > C.day.entryEnd) continue;
    const entryBars = upto(D.m5, T, 300);
    const hours = upto(D.hours, T, 300);
    const sig = findSignal({ trendBars: hours, zoneBars: upto(D.m15, T, 300), entryBars, price: b5.c, rules: C.day });
    if (sig.none) continue;
    const id = sig.zone.baseT + sig.zone.kind;
    if (used.has(id)) continue;
    used.add(id);
    const days = upto(D.day, T, 30);
    const rets = days.slice(-21).map((x, i, q) => (i ? Math.log(x.c / q[i - 1].c) : null)).filter((x) => x != null);
    const vol = Math.max(0.1, Math.sqrt(rets.reduce((s, x) => s + x * x, 0) / rets.length) * Math.sqrt(252)) * 1.1;
    const wd = new Date(b5.date + 'T12:00:00Z').getUTCDay();
    const dte = ['SPY', 'QQQ'].includes(sym) ? (wd === 5 ? 3 : 1) : wd === 5 ? 7 : 5 - wd; // funds: next day; stocks: that Friday
    const years = (dte + (960 - m) / 1440) / 365;
    pick.sym = sym;
    const o = pick(sig.side, b5.c, years, vol);
    if (!o) continue;
    const hs = halfSpread(sym);
    const ask = o.px * (1 + hs);
    const per = sig.r * o.delta * 100 + 2 * hs * o.px * 100;
    const qty = Math.min(Math.floor(RISK / per), Math.floor((ACCOUNT * C.maxPremiumPct) / (ask * 100)));
    if (qty < 1) { tooBig++; continue; }
    const long = sig.side === 'call';
    const path = byDate[b5.date].filter((b) => b.t >= T);
    const sell = (S, at) => bs(sig.side, S, o.K, years - (at - T) / 864e5 / 365, vol).px * (1 - hs);
    const usd = (S, at) => ((sell(S, at) - ask) * 100 * qty) / RISK;
    // One trade under each way of getting out. Stop first when a candle holds both.
    const exit = ({ rr = 2, flat = C.day.flatAt, beAt = 0, half = true, quit = 0 } = {}) => {
      const tgt = long ? sig.entry + rr * sig.r : sig.entry - rr * sig.r;
      let stop = sig.stop;
      for (const b of path) {
        if (long ? b.l <= stop : b.h >= stop) return { r: usd(stop, b.end), why: 'stop', at: b.end };
        if (long ? b.h >= tgt : b.l <= tgt) return { r: usd(tgt, b.end), why: 'target', at: b.end };
        if (half && sell(long ? b.l : b.h, b.end) <= ask * (1 - C.optionStop)) return { r: (-C.optionStop * ask * 100 * qty) / RISK, why: 'half', at: b.end };
        if (b.m + 5 >= flat || (quit && b.end - T >= quit * 60000 && (long ? b.c < sig.entry : b.c > sig.entry))) return { r: usd(b.c, b.end), why: 'time', at: b.end };
        if (beAt && (long ? b.h >= sig.entry + beAt * sig.r : b.l <= sig.entry - beAt * sig.r)) stop = sig.entry;
      }
      const z = path[path.length - 1];
      return z ? { r: usd(z.c, z.end), why: 'time', at: z.end } : null;
    };
    const base = exit();
    if (!base) continue;
    const today = byDate[b5.date].filter((b) => b.end <= T);
    let [pv, vv] = [0, 0];
    for (const b of today) pv += ((b.h + b.l + b.c) / 3), vv++;
    const avg = pv / vv; // the day's average price so far
    const e200 = emaOf(entryBars.slice(-300), 200);
    const dTrend = trendOf(upto(D.day, T, 250)).dir;
    const spy = trendOf(upto(spyH, T, 300)).dir;
    const want = long ? 'up' : 'down';
    all.push({
      sym, side: sig.side, t: T, m, rPct: (sig.r / sig.entry) * 100, base, exits: exit,
      spyOk: sym === 'SPY' || spy === want, spyAgainst: sym !== 'SPY' && spy !== 'none' && spy !== want, dailyOk: dTrend === want, dailyAgainst: dTrend !== 'none' && dTrend !== want,
      avgOk: long ? b5.c > avg : b5.c < avg, emaOk: e200 != null && (long ? b5.c > e200 : b5.c < e200),
    });
  }
}
all.sort((a, b) => a.t - b.t);

/** The live limits: at most 4 open, one per symbol. Then the score. */
function play(name, keep = () => true, opt) {
  const open = [];
  const got = [];
  for (const x of all) {
    if (!keep(x)) continue;
    for (let i = open.length - 1; i >= 0; i--) if (open[i].at <= x.t) open.splice(i, 1);
    if (open.length >= C.maxOpen || open.some((o) => o.sym === x.sym)) continue;
    const e = opt ? x.exits(opt) : x.base;
    open.push({ sym: x.sym, at: e.at });
    got.push({ ...x, r: e.r, why: e.why });
  }
  const sc = (a) => {
    const w = a.filter((x) => x.r > 0);
    const s = a.reduce((q, x) => q + x.r, 0);
    const gl = -a.filter((x) => x.r <= 0).reduce((q, x) => q + x.r, 0);
    return { n: a.length, win: a.length ? (100 * w.length) / a.length : 0, avg: a.length ? s / a.length : 0, sum: s, pf: gl ? (s + gl) / gl : 0 };
  };
  const [A, B, Z] = [sc(got.filter((x) => x.t < mid)), sc(got.filter((x) => x.t >= mid)), sc(got)];
  let [run, peak, dd] = [0, 0, 0];
  for (const x of got) { run += x.r; peak = Math.max(peak, run); dd = Math.max(dd, peak - run); }
  const sd = Math.sqrt(got.reduce((q, x) => q + (x.r - Z.avg) ** 2, 0) / Math.max(1, Z.n - 1));
  const p = (v) => (v >= 0 ? '+' : '') + v.toFixed(3);
  console.log(`${name.padEnd(46)} ${String(Z.n).padStart(5)}  ${Z.win.toFixed(0).padStart(3)}%  ${p(Z.avg)}R  pf ${Z.pf.toFixed(2)}  | yr1 ${p(A.avg)} (${A.n})  yr2 ${p(B.avg)} (${B.n}) | total ${Z.sum.toFixed(0)}R  worst dip ${dd.toFixed(0)}R  t ${(Z.avg / (sd / Math.sqrt(Z.n || 1))).toFixed(1)}`);
  return got;
}
console.log(`Day trades, ${DAYS} days, ${syms.length} symbols, as options after the bid/ask. 1R = $${RISK}. ${tooBig} setups were too big for the account.\n`);
console.log('version'.padEnd(46), ' trades  win   average');
const b0 = play('LIVE RULES');
console.log('\n-- which setups');
play('SPY trending the same way', (x) => x.spyOk);
play('SPY not against it', (x) => !x.spyAgainst);
play('daily trend agrees', (x) => x.dailyOk);
play('daily trend not against it', (x) => !x.dailyAgainst);
play("right side of the day's average price", (x) => x.avgOk);
play('right side of the 200 EMA', (x) => x.emaOk);
play('skip the first half hour (from 10:00)', (x) => x.m >= 600);
play('from 10:30', (x) => x.m >= 630);
play('mornings only (to 12:00)', (x) => x.m <= 720);
play('afternoons only (from 12:00)', (x) => x.m > 720);
play('nothing after 2:00', (x) => x.m <= 840);
play('calls only', (x) => x.side === 'call');
play('puts only', (x) => x.side === 'put');
play('SPY and QQQ only', (x) => ['SPY', 'QQQ'].includes(x.sym));
play('stocks only', (x) => !['SPY', 'QQQ'].includes(x.sym));
play('stop at least 0.3% away', (x) => x.rPct >= 0.3);
play('stop at least 0.45% away', (x) => x.rPct >= 0.45);
console.log('\n-- how to get out');
play('target 1x', undefined, { rr: 1 });
play('target 1.5x', undefined, { rr: 1.5 });
play('target 3x', undefined, { rr: 3 });
play('no target, out at 3:30', undefined, { rr: 99 });
play('stop to break-even at 1x', undefined, { beAt: 1 });
play('no half-price backup stop', undefined, { half: false });
play('quit after 60 min if not ahead', undefined, { quit: 60 });
play('quit after 30 min if not ahead', undefined, { quit: 30 });
console.log('\n-- by symbol and by hour (live rules)');
const group = (f) => { const g = {}; for (const x of b0) (g[f(x)] = g[f(x)] || []).push(x); return Object.entries(g).map(([k, a]) => { const h = (q) => (q.length ? (q.reduce((s, x) => s + x.r, 0) / q.length).toFixed(2) : '-'); return `${k}: ${a.length} trades ${h(a)}R (yr1 ${h(a.filter((x) => x.t < mid))}, yr2 ${h(a.filter((x) => x.t >= mid))})`; }).join('\n'); };
console.log(group((x) => x.sym));
console.log(group((x) => String(Math.floor(x.m / 60)).padStart(2, '0') + ':00'));
console.log(group((x) => 'exit ' + x.why));
