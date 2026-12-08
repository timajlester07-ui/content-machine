// Backtest the PO Bot with everything lining up at once (owner's request, Dec 8).
//
// Starts from the owner's rules (200 EMA trend, at support/resistance, stochastic and MACD crossing
// within 3 candles, see server/fxsr.mjs) on the 5, 15, 30 and 60-minute charts, 8 AM - 2 PM New York,
// then adds stricter "line up" requirements:
//   G  all three extra checks at once: bigger chart agrees + rejection candle + normal volatility
//   H  every chart's trend agrees: 5m, 15m, 30m, 1h and 4h all on the trade's side of their 200 EMA
//   I  G and H together (every rule and every trend)
//   J2 the same signal (your full rules, same side, same pair) on 2+ of the 4 charts within 60 minutes
//   J4 the same signal on all 4 charts within 60 minutes
//   K  I and J2 together (everything)
// Expiry prices come from 1-minute candles; scoring as in fx-binary-backtest.mjs.
//
// Run: node --env-file=.env scripts/fx-confluence-backtest.mjs [days=365] [--no-macd]
// --no-macd drops the MACD rule from every row (trend, level and stochastic still required).

import { fxConfig, fromOanda } from '../server/fxbot.mjs';
import { BINARY_RULES, indicators, srSignal, zoned, enrich, trendAt, ema } from '../server/fxsr.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv.find((a) => /^\d+$/.test(a))) || 365;
const NO_MACD = process.argv.includes('--no-macd');
const R = NO_MACD ? { ...BINARY_RULES, useMacd: false } : BINARY_RULES;
const CHARTS = [['5m', 'M5', 5, 'H1'], ['15m', 'M15', 15, 'H1'], ['30m', 'M30', 30, 'H1'], ['1h', 'H1', 60, 'H4']];
const EXP = R.expiries;
const WINDOW = 60 * 60000;

async function candles(pair, gran, mins, fromMs) {
  const out = [];
  let from = fromMs;
  for (;;) {
    const q = new URLSearchParams({ granularity: gran, price: 'M', count: '5000', from: new Date(from).toISOString() });
    let j = null;
    for (let tries = 0; tries < 8; tries++) {
      const r = await fetch(`${C.base}/v3/instruments/${pair}/candles?${q}`, { headers: { authorization: `Bearer ${C.token}`, 'accept-datetime-format': 'RFC3339' } }).catch(() => null);
      if (r && r.ok) {
        j = await r.json();
        break;
      }
      await new Promise((res) => setTimeout(res, 5000 * (tries + 1)));
    }
    if (!j) throw new Error(`OANDA candles failed for ${pair} ${gran}`);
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
const history = (mins) => from - mins * 300 * 60000 * 1.6 - 5 * 864e5;

console.log(`PO Bot "everything lines up" backtest${NO_MACD ? ' WITHOUT THE MACD' : ''}: ${C.pairs.join(', ')}, last ${DAYS} days, 8 AM-2 PM New York...`);
const signals = [];

for (const pair of C.pairs) {
  process.stderr.write(`${pair}: 1-minute prices`);
  const m1 = await candles(pair, 'M1', 1, from - 864e5);
  const closeAt = new Map(m1.map((b) => [b.end, b.c]));
  m1.length = 0;
  const series = {};
  for (const [ch, gran, mins] of [...CHARTS, ['4h', 'H4', 240]]) {
    process.stderr.write(` · ${ch}`);
    const bars = await candles(pair, gran, mins, history(mins));
    series[ch] = { bars, I: indicators(bars, R) };
  }
  const H = { H1: series['1h'], H4: series['4h'] };
  const mine = [];
  for (const [ch, , , htfG] of CHARTS) {
    const { bars, I } = series[ch];
    for (let i = 1; i < bars.length; i++) {
      const T = bars[i].end;
      if (T < from || !inWindow(T)) continue;
      const s = srSignal(bars, I, i, R);
      if (s.none) continue;
      enrich(s, bars, I, i, trendAt(H[htfG].bars, H[htfG].I.e200, T), R);
      const want = s.side === 'call' ? 'up' : 'down';
      const trends = ['5m', '15m', '30m', '1h', '4h'].map((c) => trendAt(series[c].bars, series[c].I.e200, T));
      const entry = bars[i].c;
      const res = {};
      for (const e of EXP) {
        const x = closeAt.get(T + e * 60000);
        if (x != null) res[e] = x === entry ? 0 : (x > entry) === (s.side === 'call') ? 1 : -1;
      }
      mine.push({ pair, chart: ch, side: s.side, t: T, checks: s.checks, allTrend: trends.every((x) => x === want), res });
    }
  }
  // How many of the 4 charts gave the same signal (same pair, same side) in the last 60 minutes
  for (const s of mine) {
    const charts = new Set(mine.filter((o) => o.side === s.side && o.t <= s.t && o.t > s.t - WINDOW).map((o) => o.chart));
    s.charts = charts.size;
  }
  signals.push(...mine);
  process.stderr.write('\n');
}

const extras = (s) => s.checks.htf === true && s.checks.rejection && s.checks.vol === true;
const BOOKS = [
  [NO_MACD ? 'Your rules minus MACD (trend + level + stochastic)' : 'Your rules (all 4 rules together)', () => true],
  ['G · + all 3 extras (bigger chart, rejection candle, normal speed)', extras],
  ['H · + every chart trend agrees (5m, 15m, 30m, 1h, 4h)', (s) => s.allTrend],
  ['I · G and H together (every rule, every trend)', (s) => extras(s) && s.allTrend],
  ['J2 · same signal on 2+ charts within 60 minutes', (s) => s.charts >= 2],
  ['J4 · same signal on all 4 charts within 60 minutes', (s) => s.charts >= 4],
  ['K · everything: I and J2 together', (s) => extras(s) && s.allTrend && s.charts >= 2],
];

const tally = (list, e) => {
  let w = 0;
  let l = 0;
  for (const x of list) {
    if (x.res[e] > 0) w++;
    else if (x.res[e] < 0) l++;
  }
  return { n: w + l, rate: w + l ? w / (w + l) : null };
};
const cell = (x) => `${x.rate == null ? '   —  ' : `${(x.rate * 100).toFixed(1)}%`.padStart(6)} ${`(${x.n})`.padEnd(6)}`;
const head = `  ${'chart'.padEnd(10)}${EXP.map((e) => `${e} min`.padEnd(14)).join('')}`;
const wk = DAYS * (5 / 7);
for (const [name, keep] of BOOKS) {
  const L = signals.filter(keep);
  console.log(`\n${name.toUpperCase()}: ${L.length} signals (${(L.length / wk).toFixed(2)} a weekday, ${((L.length / DAYS) * 30.4).toFixed(1)} a month)`);
  if (!L.length) continue;
  console.log(head);
  for (const ch of ['5m', '15m', '30m', '1h', 'all']) {
    const l = ch === 'all' ? L : L.filter((x) => x.chart === ch);
    console.log(`  ${(ch === 'all' ? 'all charts' : ch).padEnd(10)}${EXP.map((e) => cell(tally(l, e))).join('')}`);
  }
  console.log(`  ${'1st half'.padEnd(10)}${EXP.map((e) => cell(tally(L.filter((x) => x.t < mid), e))).join('')}`);
  console.log(`  ${'2nd half'.padEnd(10)}${EXP.map((e) => cell(tally(L.filter((x) => x.t >= mid), e))).join('')}`);
}
console.log('\nBreak-even: 55.6% at an 80% payout, 54.1% at 85%, 52.6% at 90%.');
