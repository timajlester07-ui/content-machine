// Backtest two new call/put ideas for the PO Bot (owner, Dec 10), as binary trades on OANDA's past
// prices, whenever the market is open (inSession: Sunday 5:15 PM - Friday 4 PM New York, no new
// signals 4:45-5:15 PM). A call wins if price is higher at expiry, a put if lower; equal is a tie.
// Signal price = close of the candle that triggered it; expiry price = close of the 1-minute candle
// ending at expiry.
//
// 1. Breakouts (trade WITH the move instead of buying pullbacks):
//    London: the Asian range (midnight-7 AM London, 15-minute candles); the first 15-minute close
//            outside it between 7 and 10 AM London; range 0.15-0.8 of the average daily range.
//    New York: the 8-9 AM New York range; the first 15-minute close outside it between 9 AM and noon.
//    Channel: a close above the highest high (below the lowest low) of the previous 20 candles on the
//            15, 30 and 60-minute charts; only the first candle of a breakout; with and without the
//            200 EMA trend agreeing.
// 2. News jumps (trade the direction of a sudden jump; a stand-in for news, since there is no free
//    year-long calendar): a 1-minute candle whose body is 5x (or 8x) the average of the last 240
//    one-minute bodies. "Scheduled" = it starts on :00, :15, :30 or :45 New York time, when releases
//    come out. Entered at that candle's close, or one minute later (time to place it by hand).
//    One per pair per 15 minutes.
//
// Each idea is scored on the first half of the year and the second half separately; something only
// counts if it is above break-even in both. Break-even at payout p is 1 / (1 + p): 85% -> 54.1%.
//
// Run: node --env-file=.env scripts/fx-ideas-backtest.mjs [days=365]

import { fxConfig, fromOanda, london } from '../server/fxbot.mjs';
import { BINARY_RULES as R, zoned, inSession, ema } from '../server/fxsr.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const EXP = [2, 5, 15, 30, 60, 120, 240];
const BE = 1 / 1.85;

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
const signals = []; // { idea, pair, side, t, res: { e: 1|-1|0 } }

console.log(`PO Bot new-idea backtest: ${C.pairs.join(', ')}, last ${DAYS} days, whenever the market is open (New York time)...`);

for (const pair of C.pairs) {
  process.stderr.write(`${pair}: 1-minute`);
  const m1 = await candles(pair, 'M1', 1, from - 2 * 864e5);
  const closeAt = new Map(m1.map((b) => [b.end, b.c]));
  const score = (T, side, entry) => {
    const o = {};
    for (const e of EXP) {
      const x = closeAt.get(T + e * 60000);
      if (x != null) o[e] = x === entry ? 0 : (x > entry) === (side === 'call') ? 1 : -1;
    }
    return o;
  };
  const add = (idea, side, T, entry) => {
    if (T < from || !inSession(T, R)) return;
    signals.push({ idea, pair, side, t: T, res: score(T, side, entry) });
  };

  /* ---- 2. news jumps on 1-minute candles ---- */
  {
    const N = 240;
    let sum = 0;
    const body = m1.map((b) => Math.abs(b.c - b.o));
    const last = {};
    for (let i = 0; i < m1.length; i++) {
      if (i >= N) {
        const avg = sum / N;
        const b = m1[i];
        const sched = zoned(b.t, R.tz).minutes % 15 === 0;
        for (const k of [5, 8]) {
          if (avg > 0 && body[i] >= k * avg) {
            const side = b.c > b.o ? 'call' : 'put';
            const id = `${sched ? 'sched' : 'any'}${k}`;
            if (last[id] != null && b.t - last[id] < 15 * 60000) continue;
            last[id] = b.t;
            const name = `News jump ${k}x (${sched ? 'on the :00/:15/:30/:45' : 'any minute'})`;
            add(`${name}, enter at once`, side, b.end, b.c);
            const nx = m1[i + 1];
            if (nx && nx.t === b.end) add(`${name}, enter 1 min later`, side, nx.end, nx.c);
          }
        }
      }
      sum += body[i];
      if (i >= N) sum -= body[i - N];
    }
  }
  m1.length = 0;

  /* ---- 1. breakouts ---- */
  process.stderr.write(' · 15m');
  const m15 = await candles(pair, 'M15', 15, from - 400 * 15 * 60000 * 1.6 - 5 * 864e5);
  process.stderr.write(' · 30m');
  const m30 = await candles(pair, 'M30', 30, from - 400 * 30 * 60000 * 1.6 - 5 * 864e5);
  process.stderr.write(' · 1h');
  const h1 = await candles(pair, 'H1', 60, from - 400 * 60 * 60000 * 1.6 - 30 * 864e5);

  // Average daily range by London day, from 1-hour candles (previous 20 days)
  const dayRange = new Map();
  for (const b of h1) {
    const d = london(b.t).date;
    const r = dayRange.get(d) || { h: -Infinity, l: Infinity };
    r.h = Math.max(r.h, b.h);
    r.l = Math.min(r.l, b.l);
    dayRange.set(d, r);
  }
  const days = [...dayRange.keys()].sort();
  const adrOf = new Map();
  for (let i = 20; i < days.length; i++) {
    const prev = days.slice(i - 20, i).map((d) => dayRange.get(d).h - dayRange.get(d).l);
    adrOf.set(days[i], prev.reduce((a, b) => a + b, 0) / prev.length);
  }

  // London breakout
  {
    const byDay = new Map();
    for (const b of m15) {
      const L = london(b.t);
      if (!byDay.has(L.date)) byDay.set(L.date, []);
      byDay.get(L.date).push(b);
    }
    for (const [d, bars] of byDay) {
      const asia = bars.filter((b) => london(b.t).minutes < 7 * 60);
      if (asia.length < 20) continue;
      const hi = Math.max(...asia.map((b) => b.h));
      const lo = Math.min(...asia.map((b) => b.l));
      const adr = adrOf.get(d);
      if (!adr || hi - lo < 0.15 * adr || hi - lo > 0.8 * adr) continue;
      const b = bars.find((x) => london(x.t).minutes >= 7 * 60 && london(x.t).minutes < 10 * 60 && (x.c > hi || x.c < lo));
      if (b) add('London breakout (Asian range)', b.c > hi ? 'call' : 'put', b.end, b.c);
    }
  }
  // New York 8-9 AM range breakout
  {
    const byDay = new Map();
    for (const b of m15) {
      const z = zoned(b.t, R.tz);
      if (!byDay.has(z.date)) byDay.set(z.date, []);
      byDay.get(z.date).push(b);
    }
    for (const bars of byDay.values()) {
      const rng = bars.filter((b) => {
        const m = zoned(b.t, R.tz).minutes;
        return m >= 8 * 60 && m < 9 * 60;
      });
      if (rng.length < 4) continue;
      const hi = Math.max(...rng.map((b) => b.h));
      const lo = Math.min(...rng.map((b) => b.l));
      const b = bars.find((x) => {
        const m = zoned(x.t, R.tz).minutes;
        return m >= 9 * 60 && m < 12 * 60 && (x.c > hi || x.c < lo);
      });
      if (b) add('New York breakout (8-9 AM range)', b.c > hi ? 'call' : 'put', b.end, b.c);
    }
  }
  // 20-candle channel breakout, first candle only
  for (const [ch, bars] of [['15m', m15], ['30m', m30], ['1h', h1]]) {
    const e200 = ema(bars.map((b) => b.c), 200);
    for (let i = 21; i < bars.length; i++) {
      let hi = -Infinity;
      let lo = Infinity;
      for (let j = i - 20; j < i; j++) {
        hi = Math.max(hi, bars[j].h);
        lo = Math.min(lo, bars[j].l);
      }
      const b = bars[i];
      const up = b.c > hi;
      const dn = b.c < lo;
      if (!up && !dn) continue;
      // first candle of the breakout: the previous close was inside its own channel
      let phi = -Infinity;
      let plo = Infinity;
      for (let j = i - 21; j < i - 1; j++) {
        phi = Math.max(phi, bars[j].h);
        plo = Math.min(plo, bars[j].l);
      }
      if (bars[i - 1].c > phi || bars[i - 1].c < plo) continue;
      const side = up ? 'call' : 'put';
      add(`Channel breakout ${ch}`, side, b.end, b.c);
      if (e200[i] != null && (up ? b.c > e200[i] : b.c < e200[i])) add(`Channel breakout ${ch} + 200 EMA agrees`, side, b.end, b.c);
    }
  }
  process.stderr.write('\n');
}

/* ---------- report ---------- */
const tally = (list, e) => {
  let w = 0;
  let l = 0;
  for (const x of list) {
    if (x.res[e] > 0) w++;
    else if (x.res[e] < 0) l++;
  }
  return { n: w + l, rate: w + l ? w / (w + l) : null };
};
const pc = (x) => (x.rate == null ? '  —  ' : `${(x.rate * 100).toFixed(1)}%`);
const ideas = [...new Set(signals.map((x) => x.idea))];
const wk = DAYS * (5 / 7);
const held = [];
console.log(`\nWin rate by expiry: whole year (signals) / 1st half / 2nd half. * = above ${(BE * 100).toFixed(1)}% in both halves.`);
for (const idea of ideas) {
  const L = signals.filter((x) => x.idea === idea);
  console.log(`\n${idea.toUpperCase()}: ${L.length} signals (${(L.length / wk).toFixed(1)} a weekday)`);
  for (const e of EXP) {
    const a = tally(L, e);
    const h1 = tally(L.filter((x) => x.t < mid), e);
    const h2 = tally(L.filter((x) => x.t >= mid), e);
    const star = h1.rate >= BE && h2.rate >= BE && h1.n >= 50 && h2.n >= 50;
    const fade = h1.rate != null && h2.rate != null && 1 - h1.rate >= BE && 1 - h2.rate >= BE && h1.n >= 50 && h2.n >= 50;
    if (star) held.push(`${idea}, ${e} min: ${pc(a)} of ${a.n} (halves ${pc(h1)} / ${pc(h2)})`);
    if (fade) held.push(`${idea} FADED (trade the opposite way), ${e} min: ${pc({ rate: 1 - a.rate })} of ${a.n} (halves ${pc({ rate: 1 - h1.rate })} / ${pc({ rate: 1 - h2.rate })})`);
    console.log(`  ${`${e} min`.padEnd(8)} ${pc(a).padStart(6)} (${a.n})`.padEnd(30) + `${pc(h1).padStart(6)} / ${pc(h2).padStart(6)}${star ? '  *' : ''}${fade ? '  (opposite side wins)' : ''}`);
  }
}
console.log(`\nABOVE BREAK-EVEN (${(BE * 100).toFixed(1)}%) IN BOTH HALVES:`);
console.log(held.length ? held.map((x) => '  ' + x).join('\n') : '  none');
console.log(`\nChecks run: ${ideas.length} ideas x ${EXP.length} expiries x 2 directions = ${ideas.length * EXP.length * 2}. A few can pass by luck; treat a pass as a lead to watch live, not proof.`);
