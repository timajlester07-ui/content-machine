// Backtest the Forex Bot's two strategies on OANDA's own past prices.
//
// It replays the same trendSignal() and londonSignal() the bot uses, candle by candle, with only
// the candles that had finished at each moment, and follows each trade on 15-minute candles until
// the stop, the target or (London only) the 4 PM London close. Results are in R: +2R is a full
// trend win, +1.5R a full London win, -1R a full stop-out. At 1% risk, 1R is 1% of the account.
//
// Costs: each trade pays the pair's typical spread (the median bid/ask gap on its 1-hour candles),
// taken off the result in R. Left out: overnight financing (small), the 4-open and 3%-daily limits,
// and price gaps (a stop that gaps is booked at the stop price, which flatters losses a little).
// If stop and target are both inside one 15-minute candle it books the stop.
//
// Run: node --env-file=.env scripts/fx-backtest.mjs [days=365]

import { fxConfig, fromOanda, trendSignal, londonSignal, london } from '../server/fxbot.mjs';

const C = fxConfig();
if (!C.token) {
  console.error('Needs OANDA_API_KEY (practice token) in .env.');
  process.exit(1);
}
if (!/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Only runs against the practice API.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const MIN = { M15: 15, H1: 60, D: 1440 };

async function candles(pair, gran, fromMs, price = 'M') {
  const out = [];
  let from = fromMs;
  for (;;) {
    const q = new URLSearchParams({ granularity: gran, price, count: '5000', from: new Date(from).toISOString() });
    const r = await fetch(`${C.base}/v3/instruments/${pair}/candles?${q}`, { headers: { authorization: `Bearer ${C.token}`, 'accept-datetime-format': 'RFC3339' } });
    const j = await r.json();
    if (!r.ok) throw new Error(`OANDA ${r.status}: ${j.errorMessage || ''}`);
    const list = j.candles || [];
    if (price === 'M') out.push(...fromOanda(list, MIN[gran]).filter((b) => b.complete));
    else out.push(...list.filter((k) => k.complete));
    if (list.length < 5000) break;
    from = Date.parse(list[list.length - 1].time) + 1000;
  }
  return out;
}

const finished = (arr, T, n) => {
  // Candles finished by time T (arr sorted by time), last n.
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].end <= T) lo = mid + 1;
    else hi = mid;
  }
  return arr.slice(Math.max(0, lo - n), lo);
};
const firstAfter = (arr, T) => {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].t < T) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

function follow(sig, m15, T, rr, flat) {
  const long = sig.side === 'buy';
  for (let i = firstAfter(m15, T); i < m15.length; i++) {
    const b = m15[i];
    if (long ? b.l <= sig.stop : b.h >= sig.stop) return { r: -1, why: 'stop', at: b.end };
    if (long ? b.h >= sig.target : b.l <= sig.target) return { r: rr, why: 'target', at: b.end };
    if (flat && flat(b)) return { r: ((long ? 1 : -1) * (b.c - sig.entry)) / sig.r, why: '4 PM close', at: b.end };
  }
  return null;
}

function summarize(name, trades) {
  const n = trades.length;
  console.log(`\n${name}: ${n} trades`);
  if (!n) return;
  trades.sort((a, b) => a.t - b.t);
  const tot = (arr, k = 'r') => arr.reduce((a, t) => a + t[k], 0);
  const wins = trades.filter((t) => t.r > 0);
  const gw = tot(wins);
  const gl = -tot(trades.filter((t) => t.r <= 0));
  let peak = 0;
  let run = 0;
  let dd = 0;
  for (const t of trades) {
    run += t.r;
    peak = Math.max(peak, run);
    dd = Math.max(dd, peak - run);
  }
  const total = tot(trades);
  const gross = tot(trades, 'gross');
  const sgn = (x) => (x >= 0 ? '+' : '') + x.toFixed(1);
  const by = (k) => Object.entries(trades.reduce((a, t) => ((a[t[k]] = a[t[k]] || []).push(t), a), {})).map(([key, arr]) => `${key.replace('_', '/')} ${arr.length} ${sgn(tot(arr))}R`);
  console.log(`  win rate ${((wins.length / n) * 100).toFixed(0)}% · total ${sgn(total)}R after spreads (${sgn(gross)}R before) · ${(total / n).toFixed(2)}R per trade · profit factor ${gl ? (gw / gl).toFixed(2) : '∞'} · worst drawdown ${dd.toFixed(1)}R`);
  console.log(`  exits: ${by('why').join(' · ')}`);
  console.log(`  by pair: ${by('pair').join(' · ')}`);
  console.log(`  by side: ${by('side').join(' · ')}`);
  const months = {};
  for (const t of trades) {
    const m = new Date(t.t).toISOString().slice(0, 7);
    months[m] = (months[m] || 0) + t.r;
  }
  console.log(`  by month: ${Object.entries(months).map(([m, r]) => `${m} ${sgn(r)}R`).join(' · ')}`);
  console.log(`  at 1% risk per trade: about ${sgn(total)}% on the account over ${DAYS} days (simple, not compounded)`);
}

const now = Date.now();
const from = now - DAYS * 864e5;
console.log(`Backtesting ${C.pairs.join(', ')} over the last ${DAYS} days on OANDA practice prices...`);
const trend = [];
const ldn = [];
for (const pair of C.pairs) {
  process.stderr.write(`${pair} `);
  const h1 = await candles(pair, 'H1', from - 40 * 864e5);
  const m15 = await candles(pair, 'M15', from - 3 * 864e5);
  const day = await candles(pair, 'D', from - 30 * 864e5);
  const ba = await candles(pair, 'H1', now - 60 * 864e5, 'BA');
  const gaps = ba.map((k) => Number(k.ask.c) - Number(k.bid.c)).filter((x) => x > 0).sort((a, b) => a - b);
  const spread = gaps.length ? gaps[gaps.length >> 1] : 0;

  // Trend: decide at the end of every 1-hour candle; one trade at a time per pair.
  let busy = 0;
  for (let i = 0; i < h1.length; i++) {
    const T = h1[i].end;
    if (T < from || T <= busy) continue;
    const sig = trendSignal(finished(h1, T, 300), h1[i].c, C.trend);
    if (sig.none) continue;
    const res = follow(sig, m15, T, C.trend.rr, null);
    if (!res) continue;
    trend.push({ pair, side: sig.side, t: T, gross: res.r, r: res.r - spread / sig.r, why: res.why });
    busy = res.at;
  }

  // London: decide at the end of every 15-minute candle, 7-10 AM London, one per pair a day.
  const usedDays = new Set();
  busy = 0;
  for (let i = 0; i < m15.length; i++) {
    const T = m15[i].end;
    if (T < from || T <= busy) continue;
    const L = london(T);
    if (usedDays.has(L.date) || L.minutes <= C.london.rangeEnd || L.minutes > C.london.entryEnd + 15) continue;
    const dBars = finished(day, T, 14);
    const adr = dBars.length ? dBars.reduce((a, b) => a + (b.h - b.l), 0) / dBars.length : null;
    const sig = londonSignal(finished(m15, T, 140), T, m15[i].c, adr, C.london);
    if (sig.none) {
      if (sig.done) usedDays.add(L.date);
      continue;
    }
    usedDays.add(L.date);
    const res = follow(sig, m15, T, C.london.rr, (b) => london(b.t).date !== L.date || london(b.t).minutes >= C.london.flatAt - 15);
    if (!res) continue;
    ldn.push({ pair, side: sig.side, t: T, gross: res.r, r: res.r - spread / sig.r, why: res.why });
    busy = res.at;
  }
}
process.stderr.write('\n');
summarize(`TREND PULLBACK (1-hour, 2R target, last ${DAYS} days)`, trend);
summarize(`LONDON BREAKOUT (Asian range, 1.5R target, last ${DAYS} days)`, ldn);
summarize('BOTH TOGETHER', [...trend, ...ldn]);
