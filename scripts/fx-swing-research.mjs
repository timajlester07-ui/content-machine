// Can anything beat the spread on OANDA? (owner, Dec 29). The jump fade moves about 1.5 pips and pays 7 in
// spread, so this looks only at trades held for days, where the move is tens to hundreds of pips.
//
// Fixed before any result was seen, so nothing is picked by hindsight:
//   - six versions: breakouts (20 and 55 days), momentum (60 and 120 days), and two buy-the-dip versions
//   - daily candles that end at noon New York, when spreads are normal (not the 5 PM rollover)
//   - fills at the real bid or ask, plus a financing charge for every night held (assumed 3% a year)
//   - the first 7 years and the last 3 are scored apart; a version PASSES only if it makes money in both,
//     and in the last 3 has 100+ trades, a profit factor of 1.15+ and an average 2 standard errors above zero
// A pass would be a reason to paper trade it, not to use real money.
//
// Run: node --env-file=.env scripts/fx-swing-research.mjs > data/review/oanda-swing.txt
import { pathToFileURL } from 'node:url';
import { fxConfig } from '../server/fxbot.mjs';
import { JUMP_PAIRS } from '../server/fxjump.mjs';

export const VERSIONS = [
  { id: 'breakout20', kind: 'breakout', n: 20 },
  { id: 'breakout55', kind: 'breakout', n: 55 },
  { id: 'momentum60', kind: 'momentum', n: 60 },
  { id: 'momentum120', kind: 'momentum', n: 120 },
  { id: 'dip10', kind: 'revert', level: 10 },
  { id: 'dip5', kind: 'revert', level: 5 },
];
const WARM = 201;
const NIGHT = 0.03 / 365;
const pipOf = (pair) => (pair.endsWith('_JPY') ? 0.01 : 0.0001);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

/** What the version wants after the close of bar i: 1 buy, -1 sell, 0 nothing. Uses bars up to i only. */
function signal(bars, i, v) {
  const c = bars[i].c;
  if (v.kind === 'breakout') {
    const past = bars.slice(i - v.n, i);
    return c > Math.max(...past.map((b) => b.h)) ? 1 : c < Math.min(...past.map((b) => b.l)) ? -1 : 0;
  }
  if (v.kind === 'momentum') return Math.sign(c - bars[i - v.n].c);
  const trend = Math.sign(c - mean(bars.slice(i - 199, i + 1).map((b) => b.c)));
  const d = [bars[i - 1].c - bars[i - 2].c, c - bars[i - 1].c];
  const up = d.filter((x) => x > 0).reduce((s, x) => s + x, 0);
  const all = d.reduce((s, x) => s + Math.abs(x), 0);
  if (!all) return 0;
  const rsi = (100 * up) / all;
  return trend > 0 && rsi < v.level ? 1 : trend < 0 && rsi > 100 - v.level ? -1 : 0;
}

/** Signals at a close, filled at the next open. r is the result in units of the risk taken (the first stop's distance). */
export function backtest(bars, v, pair) {
  const trades = [];
  let pos = null;
  const close = (price, i) => {
    const nights = Math.max(0, Math.round((bars[i].t - bars[pos.i].t) / 864e5));
    const move = (price - pos.entry) * pos.side - pos.entry * NIGHT * nights;
    trades.push({ t: bars[pos.i].t, out: bars[i].t, side: pos.side, r: move / pos.risk, pips: move / pipOf(pair) });
    pos = null;
  };
  for (let i = WARM; i < bars.length - 1; i++) {
    const b = bars[i];
    if (pos) {
      // A stop is hit during the day; a gap fills at the open.
      const hit = pos.stop != null && (pos.side > 0 ? b.l <= pos.stop : b.h >= pos.stop);
      if (hit) close((pos.side > 0 ? Math.min(b.o, pos.stop) : Math.max(b.o, pos.stop)) - pos.side * b.sc, i);
    }
    if (pos) {
      pos.best = pos.side > 0 ? Math.max(pos.best, b.c) : Math.min(pos.best, b.c);
      const next = bars[i + 1];
      let leave = false;
      if (v.kind === 'momentum') leave = signal(bars, i, v) === -pos.side;
      else if (v.kind === 'revert') leave = (b.c - mean(bars.slice(i - 4, i + 1).map((x) => x.c))) * pos.side > 0 || i - pos.i >= 9;
      else pos.stop = pos.side > 0 ? Math.max(pos.stop, pos.best - pos.risk) : Math.min(pos.stop, pos.best + pos.risk);
      if (leave) close(next.o - pos.side * next.so, i + 1);
      else continue;
    }
    const side = signal(bars, i, v);
    if (!side) continue;
    const atr = mean(bars.slice(i - 19, i + 1).map((x, k) => {
      const prev = bars[i - 20 + k].c;
      return Math.max(x.h - x.l, Math.abs(x.h - prev), Math.abs(x.l - prev));
    }));
    const next = bars[i + 1];
    const entry = next.o + side * next.so;
    const risk = (v.kind === 'revert' ? 2.5 : 2) * atr;
    if (!(risk > 0)) continue;
    pos = { side, entry, risk, i: i + 1, best: entry, stop: v.kind === 'momentum' ? null : entry - side * risk };
  }
  // Still open at the end: counted at the last price, so a long winner isn't left out.
  if (pos) close(bars[bars.length - 1].c - pos.side * bars[bars.length - 1].sc, bars.length - 1);
  return trades;
}

export function score(trades) {
  const rs = trades.map((x) => x.r);
  const n = rs.length;
  const totalR = rs.reduce((s, x) => s + x, 0);
  const avg = n ? totalR / n : 0;
  const sd = n > 1 ? Math.sqrt(rs.reduce((s, x) => s + (x - avg) ** 2, 0) / (n - 1)) : 0;
  const gain = rs.filter((x) => x > 0).reduce((s, x) => s + x, 0);
  const loss = -rs.filter((x) => x < 0).reduce((s, x) => s + x, 0);
  return { n, totalR, avg, win: n ? rs.filter((x) => x > 0).length / n : 0, pf: loss ? gain / loss : gain ? Infinity : 0, t: sd ? avg / (sd / Math.sqrt(n)) : 0, pips: n ? trades.reduce((s, x) => s + x.pips, 0) / n : 0 };
}
export const passes = (first, last) => first.totalR > 0 && last.n >= 100 && last.pf >= 1.15 && last.t >= 2;

async function history(C, pair) {
  const url = `${C.base}/v3/instruments/${pair}/candles?granularity=D&price=MBA&count=3000&dailyAlignment=12&alignmentTimezone=America%2FNew_York`;
  const r = await fetch(url, { headers: { authorization: `Bearer ${C.token}`, 'accept-datetime-format': 'RFC3339' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`OANDA ${r.status} for ${pair}`);
  return (await r.json()).candles
    .filter((k) => k.complete)
    .map((k) => ({ t: Date.parse(k.time), o: +k.mid.o, h: +k.mid.h, l: +k.mid.l, c: +k.mid.c, so: (k.ask.o - k.bid.o) / 2, sc: (k.ask.c - k.bid.c) / 2 }));
}

async function main() {
  const C = fxConfig();
  if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) throw new Error('Needs OANDA_API_KEY (practice) in .env.');
  const all = {};
  for (const pair of JUMP_PAIRS) all[pair] = await history(C, pair);
  const ends = Math.max(...Object.values(all).map((b) => b.at(-1).t));
  const split = ends - 3 * 365.25 * 864e5;
  const from = ends - 10 * 365.25 * 864e5;
  console.log(`${JUMP_PAIRS.length} pairs, daily, ${new Date(from).toISOString().slice(0, 10)} to ${new Date(ends).toISOString().slice(0, 10)}; judged from ${new Date(split).toISOString().slice(0, 10)}`);
  const line = (s) => `${s.n} trades, ${(s.win * 100).toFixed(1)}% won, ${s.avg.toFixed(3)}R and ${s.pips.toFixed(1)} pips a trade, profit factor ${s.pf.toFixed(2)}, t ${s.t.toFixed(2)}`;
  for (const v of VERSIONS) {
    const t = JUMP_PAIRS.flatMap((p) => backtest(all[p], v, p)).filter((x) => x.t >= from);
    const first = score(t.filter((x) => x.t < split));
    const last = score(t.filter((x) => x.t >= split));
    console.log(`\n${v.id}: ${passes(first, last) ? 'PASSES' : 'fails'}\n  first 7 years: ${line(first)}\n  last 3 years:  ${line(last)}`);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.error(e.message); process.exit(1); });
