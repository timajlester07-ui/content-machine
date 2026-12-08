// Backtest the morning call/put signals (owner's rules, Dec 8) on OANDA's past prices.
//
// Rules: server/fxsr.mjs (200 EMA trend, zigzag support/resistance, stochastic + MACD oversold or
// overbought and turning). Signals only between 8 AM and 2 PM New York time, Monday-Friday.
// A call wins if the price is higher at expiry than at the signal, a put if lower; equal is a push.
// The signal price is the close of the candle that triggered it (mid price); the expiry price is the
// close of the 5-minute candle ending at expiry. It runs the same rules on 5, 15, 30 and 60-minute
// charts and scores 5, 15, 30 and 60-minute expiries for each.
//
// Baseline: "every candle in the window, call above the 200 EMA, put below". If the signals don't
// beat that, the stochastic/MACD/S/R part isn't adding anything.
//
// Break-even win rate at payout p (profit per $1 on a win, losing $1 on a loss) is 1 / (1 + p):
// 80% payout -> 55.6%, 85% -> 54.1%, 90% -> 52.6%.
//
// Run: node --env-file=.env scripts/fx-binary-backtest.mjs [days=365]

import { fxConfig, fromOanda } from '../server/fxbot.mjs';
import { BINARY_RULES as R, indicators, srSignal, zoned } from '../server/fxsr.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const CHARTS = [['5-minute', 'M5', 5], ['15-minute', 'M15', 15], ['30-minute', 'M30', 30], ['1-hour', 'H1', 60]];

async function candles(pair, gran, mins, fromMs) {
  const out = [];
  let from = fromMs;
  for (;;) {
    const q = new URLSearchParams({ granularity: gran, price: 'M', count: '5000', from: new Date(from).toISOString() });
    const r = await fetch(`${C.base}/v3/instruments/${pair}/candles?${q}`, { headers: { authorization: `Bearer ${C.token}`, 'accept-datetime-format': 'RFC3339' } });
    const j = await r.json();
    if (!r.ok) throw new Error(`OANDA ${r.status}: ${j.errorMessage || ''}`);
    const list = j.candles || [];
    out.push(...fromOanda(list, mins).filter((b) => b.complete));
    if (list.length < 5000) break;
    from = Date.parse(list[list.length - 1].time) + 1000;
  }
  return out;
}

const now = Date.now();
const from = now - DAYS * 864e5;
const mid = from + (now - from) / 2;
const inWindow = (T) => {
  const z = zoned(T, R.tz);
  return z.weekday !== 'Sat' && z.weekday !== 'Sun' && z.minutes >= R.startMin && z.minutes < R.endMin;
};

console.log(`Call/put signals on ${C.pairs.join(', ')}, last ${DAYS} days, 8 AM-2 PM New York, OANDA practice prices...`);
const sig = {}; // chart -> list of { pair, side, t, out: {exp: 1|0|-1} }
const base = {}; // chart -> exp -> [wins, losses]
for (const [name] of CHARTS) {
  sig[name] = [];
  base[name] = Object.fromEntries(R.expiries.map((e) => [e, [0, 0]]));
}
for (const pair of C.pairs) {
  process.stderr.write(`${pair} `);
  const m5 = await candles(pair, 'M5', 5, from - 5 * 864e5);
  const closeAt = new Map(m5.map((b) => [b.end, b.c]));
  for (const [name, gran, mins] of CHARTS) {
    const bars = gran === 'M5' ? m5 : await candles(pair, gran, mins, from - mins * 300 * 60000 * 1.6 - 5 * 864e5);
    const I = indicators(bars, R);
    for (let i = 1; i < bars.length; i++) {
      const T = bars[i].end;
      if (T < from || !inWindow(T)) continue;
      const entry = bars[i].c;
      const outcome = (side) => {
        const o = {};
        for (const e of R.expiries) {
          const x = closeAt.get(T + e * 60000);
          if (x == null) continue;
          o[e] = x === entry ? 0 : (x > entry) === (side === 'call') ? 1 : -1;
        }
        return o;
      };
      // baseline: follow the 200 EMA on every candle
      if (I.e200[i] != null) {
        const o = outcome(bars[i].c > I.e200[i] ? 'call' : 'put');
        for (const e of R.expiries) if (o[e]) base[name][e][o[e] > 0 ? 0 : 1]++;
      }
      const s = srSignal(bars, I, i, R);
      if (s.none) continue;
      sig[name].push({ pair, side: s.side, t: T, out: outcome(s.side) });
    }
  }
}
process.stderr.write('\n');

const pctS = (w, l) => (w + l ? ((100 * w) / (w + l)).toFixed(1) + '%' : '—');
const tally = (list, e) => {
  let w = 0;
  let l = 0;
  let p = 0;
  for (const x of list) {
    const o = x.out[e];
    if (o === 1) w++;
    else if (o === -1) l++;
    else if (o === 0) p++;
  }
  return { w, l, p };
};
const money = (t, payout) => t.w * payout * 100 - t.l * 100;
const sgn = (x) => (x >= 0 ? '+$' : '-$') + Math.abs(x).toFixed(0);
const days = DAYS * (5 / 7);
let best = null;
for (const [name] of CHARTS) {
  const list = sig[name];
  console.log(`\n${name.toUpperCase()} CHART: ${list.length} signals (${(list.length / days).toFixed(1)} a weekday across 7 pairs) · ${list.filter((x) => x.side === 'call').length} calls, ${list.filter((x) => x.side === 'put').length} puts`);
  console.log('  expiry   win rate   wins/losses/ties   1st half   2nd half   baseline   $100 a trade at 80% payout · 85% · 90%');
  for (const e of R.expiries) {
    const t = tally(list, e);
    const h1 = tally(list.filter((x) => x.t < mid), e);
    const h2 = tally(list.filter((x) => x.t >= mid), e);
    const [bw, bl] = base[name][e];
    console.log(`  ${String(e).padStart(2)} min   ${pctS(t.w, t.l).padStart(8)}   ${`${t.w}/${t.l}/${t.p}`.padStart(16)}   ${pctS(h1.w, h1.l).padStart(8)}   ${pctS(h2.w, h2.l).padStart(8)}   ${pctS(bw, bl).padStart(8)}   ${sgn(money(t, 0.8))} · ${sgn(money(t, 0.85))} · ${sgn(money(t, 0.9))}`);
    const wr = t.w + t.l ? t.w / (t.w + t.l) : 0;
    if (t.w + t.l >= 100 && (!best || wr > best.wr)) best = { name, e, wr, list };
  }
}
if (best) {
  console.log(`\nBest combination: ${best.name} chart, ${best.e}-minute expiry (${(best.wr * 100).toFixed(1)}%). By pair and side:`);
  const by = (f) => Object.entries(best.list.reduce((a, x) => ((a[f(x)] = a[f(x)] || []).push(x), a), {})).map(([k, arr]) => {
    const t = tally(arr, best.e);
    return `${k.replace('_', '/')} ${pctS(t.w, t.l)} (${t.w + t.l})`;
  });
  console.log(`  ${by((x) => x.pair).join(' · ')}`);
  console.log(`  ${by((x) => x.side).join(' · ')}`);
  const months = by((x) => new Date(x.t).toISOString().slice(0, 7));
  console.log(`  by month: ${months.join(' · ')}`);
}
console.log('\nBreak-even win rate: 55.6% at an 80% payout, 54.1% at 85%, 52.6% at 90%.');
