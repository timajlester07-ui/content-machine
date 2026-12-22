// Backtest the owner's 2-minute setup on two charts (server/fxtwo.mjs, Dec 22) on OANDA's past prices:
// 5-minute trend and level, 1-minute stochastic entry, 2-minute expiry. The rule was fixed before the first
// run; the variants only show how sensitive it is and aren't candidates to pick from.
//
// Run: node --env-file=.env scripts/fx-two-chart.mjs [days=365]

import { fxConfig, fromOanda } from '../server/fxbot.mjs';
import { indicators, zoned } from '../server/fxsr.mjs';
import { TWO_RULES as R, scanTwoChart } from '../server/fxtwo.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const EXP = [1, 2, 3, 5, 15];
const now = Date.now();
const from = now - DAYS * 864e5;
const mid = from + (now - from) / 2;
const VARIANTS = [
  ['main', 'YOUR SETUP: 5m trend + level, 1m stochastic', {}],
  ['noLevel', 'no support/resistance needed', { needLevel: false }],
  ['touch5', 'touched the level in the last 5 minutes', { touchMin: 5 }],
  ['touch30', 'touched the level in the last 30 minutes', { touchMin: 30 }],
  ['tight', 'closer to the level (quarter candle)', { touchAtr: 0.25 }],
  ['stoch5', '5-minute stochastic stretched too', { stoch5: true }],
];

async function candles(pair, gran, mins, start) {
  const out = [];
  let at = start;
  for (;;) {
    const q = new URLSearchParams({ granularity: gran, price: 'M', count: '5000', from: new Date(at).toISOString() });
    let j = null;
    for (let tries = 0; tries < 6 && !j; tries++) {
      const r = await fetch(`${C.base}/v3/instruments/${pair}/candles?${q}`, { headers: { authorization: `Bearer ${C.token}`, 'accept-datetime-format': 'RFC3339' }, signal: AbortSignal.timeout(30000) }).catch(() => null);
      if (r && r.ok) j = await r.json().catch(() => null);
      if (!j) await new Promise((res) => setTimeout(res, 2000 * (tries + 1)));
    }
    if (!j) throw new Error(`OANDA candles failed for ${pair} ${gran}`);
    const list = j.candles || [];
    for (const b of fromOanda(list, mins)) if (b.complete) out.push(b);
    if (list.length < 5000) return out;
    at = Date.parse(list[list.length - 1].time) + 1000;
  }
}

const sig = Object.fromEntries(VARIANTS.map(([id]) => [id, []]));
await Promise.all(C.pairs.map(async (pair) => {
  const [m1, m5] = await Promise.all([candles(pair, 'M1', 1, from - 2 * 864e5), candles(pair, 'M5', 5, from - 10 * 864e5)]);
  const closeAt = new Map(m1.map((b) => [b.end, b.c]));
  const I1 = indicators(m1, R);
  const I5 = indicators(m5, R);
  const pip = pair.includes('JPY') ? 0.01 : 0.0001;
  for (const [id, , extra] of VARIANTS) {
    for (const s of scanTwoChart(m1, m5, { ...R, ...extra }, I1, I5)) {
      if (s.t < from) continue;
      const move = {}; // pips the bet's way, by expiry
      const dir = s.side === 'call' ? 1 : -1;
      for (const e of EXP) { const x = closeAt.get(s.t + e * 60000); if (x != null) move[e] = Math.round(((x - s.entry) / pip) * dir * 100) / 100; }
      const late = closeAt.get(s.t + 60000);
      const lx = closeAt.get(s.t + 180000);
      const lateMove = late != null && lx != null ? Math.round(((lx - late) / pip) * dir * 100) / 100 : null;
      sig[id].push({ pair, t: s.t, side: s.side, move, lateMove });
    }
  }
  process.stderr.write(`${pair} ${m1.length} `);
}));
process.stderr.write('\n');

const tally = (xs, cost = 0) => {
  let w = 0, l = 0, t = 0;
  for (const x of xs) if (x != null) { const v = Math.round((x - cost) * 100) / 100; if (v > 0) w++; else if (v < 0) l++; else t++; }
  const n = w + l;
  return { w, l, t, n, rate: n ? w / n : null, se: n ? Math.sqrt((w / n) * (1 - w / n) / n) : 0 };
};
const f = (t) => (t.n ? `${(t.rate * 100).toFixed(1)}% (${t.w}-${t.l}, ${t.t} ties)` : '-');
const at = (L, e = R.expiry) => tally(L.map((x) => x.move[e]));
const main = sig.main;
console.log(`Two-chart setup, ${C.pairs.length} pairs, last ${DAYS} days: ${main.length} signals (${(main.length / (DAYS * 5 / 7)).toFixed(1)} a weekday)`);
const m = at(main);
console.log(`2-minute: ${f(m)}, 95% range ${((m.rate - 1.96 * m.se) * 100).toFixed(1)}-${((m.rate + 1.96 * m.se) * 100).toFixed(1)}%. Break-even 52.1% at a 92% payout, 54.1% at 85%.`);
console.log(`halves: ${f(at(main.filter((x) => x.t < mid)))} / ${f(at(main.filter((x) => x.t >= mid)))}`);
console.log(`calls ${f(at(main.filter((x) => x.side === 'call')))} · puts ${f(at(main.filter((x) => x.side === 'put')))}`);
console.log(`entered a minute late: ${f(tally(main.map((x) => x.lateMove)))}`);
for (const c of [0.1, 0.2, 0.3]) console.log(`price ${c} pip worse than OANDA's: ${f(tally(main.map((x) => x.move[R.expiry]), c))}`);
console.log('\nBY EXPIRY');
for (const e of EXP) console.log(`  ${e} min  ${f(at(main, e))}`);
console.log('\nBY TIME (New York)');
const hr = (t) => Math.floor(zoned(t, R.tz).minutes / 60);
for (const [name, ok] of [['7 PM-3 AM', (h) => h >= 19 || h < 3], ['3-8 AM', (h) => h >= 3 && h < 8], ['8 AM-12 PM', (h) => h >= 8 && h < 12], ['12-5 PM', (h) => h >= 12 && h < 17], ['5-7 PM', (h) => h >= 17 && h < 19]]) {
  const L = main.filter((x) => ok(hr(x.t)));
  console.log(`  ${name.padEnd(11)} ${f(at(L))} · halves ${f(at(L.filter((x) => x.t < mid)))} / ${f(at(L.filter((x) => x.t >= mid)))}`);
}
console.log('\nBY PAIR');
for (const p of C.pairs) { const L = main.filter((x) => x.pair === p); console.log(`  ${p}  ${f(at(L))} · halves ${f(at(L.filter((x) => x.t < mid)))} / ${f(at(L.filter((x) => x.t >= mid)))}`); }
console.log('\nVARIANTS (sensitivity only)');
for (const [id, name] of VARIANTS) { const L = sig[id]; console.log(`  ${name.padEnd(46)} ${f(at(L))} · halves ${f(at(L.filter((x) => x.t < mid)))} / ${f(at(L.filter((x) => x.t >= mid)))}`); }
