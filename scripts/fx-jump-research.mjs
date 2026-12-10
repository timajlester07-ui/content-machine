// Can the jump test ("bet against big 1-minute jumps", server/fxjump.mjs) be made more accurate?
// Owner's goal (Dec 10): 62-70% wins. This looks for conditions under which the fade wins more often,
// without fooling ourselves: conditions are FOUND on one half of the year and then CHECKED on the other
// half (both ways round). Only conditions that hold up on the half they were not found on count.
//
// Every 8x jump (same detector as live), entered at the close of the next 1-minute candle. Features:
//   size        how big the jump was (8-10x, 10-15x, 15x+)
//   session     New York hour group
//   pair
//   pullback    how much of the jump the entry minute already gave back (continued / 0-25% / 25-50% / 50%+)
//   trend       jump with or against the 5-minute 200 EMA trend (fading an against-trend jump = trading with the trend)
//   level       the jump ran into or through a 5-minute zigzag support/resistance level
//   runup       how far price had already run the same way in the 30 minutes before the jump (in 5-minute ATRs)
//   close       where the jump candle closed in its range (strong close near the extreme vs wick)
//   speed       the market's average 1-minute body vs its median over the last day (quiet / normal / fast)
//
// Run: node --env-file=.env scripts/fx-jump-research.mjs [days=365]

import { fxConfig, fromOanda } from '../server/fxbot.mjs';
import { BINARY_RULES as R, zoned, inSession, indicators } from '../server/fxsr.mjs';
import { findJumps, JUMP_RULES } from '../server/fxjump.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const EXP = [2, 5, 15, 30];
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
// last index with bars[i].end <= T
const lastBefore = (bars, T) => {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (bars[m].end <= T) lo = m + 1;
    else hi = m;
  }
  return lo - 1;
};

const now = Date.now();
const from = now - DAYS * 864e5;
const mid = from + (now - from) / 2;
const sigs = [];

for (const pair of C.pairs) {
  process.stderr.write(`${pair}: 1-minute`);
  const m1 = await candles(pair, 'M1', 1, from - 2 * 864e5);
  process.stderr.write(' · 5-minute');
  const m5 = await candles(pair, 'M5', 5, from - 400 * 5 * 60000 * 1.6 - 5 * 864e5);
  const I5 = indicators(m5, R);
  const piv = I5.pivots; // sorted by conf
  const closeAt = new Map(m1.map((b) => [b.end, b.c]));
  const body = m1.map((b) => Math.abs(b.c - b.o));
  for (const j of findJumps(m1)) {
    const b = m1[j.i];
    const nx = m1[j.i + 1];
    if (!nx || nx.t !== b.end || nx.end < from || !inSession(nx.end, R)) continue;
    const up = b.c > b.o;
    const side = j.side; // the fade
    const res = {};
    for (const e of EXP) {
      const x = closeAt.get(nx.end + e * 60000);
      if (x != null) res[e] = x === nx.c ? 0 : (x > nx.c) === (side === 'call') ? 1 : -1;
    }
    // features
    const jb = b.c - b.o;
    const pull = (b.c - nx.c) / jb; // share of the jump given back during the entry minute
    const k = lastBefore(m5, b.t);
    const atr5 = k >= 0 ? I5.atr[k] : null;
    const e200 = k >= 0 ? I5.e200[k] : null;
    let level = null;
    if (atr5) {
      level = false;
      for (let p = piv.length - 1, seen = 0; p >= 0 && seen < 30; p--) {
        if (piv[p].conf > k) continue;
        seen++;
        const pp = piv[p];
        if (up && pp.type === 'H' && pp.price >= b.o - 0.25 * atr5 && pp.price <= b.h + 0.5 * atr5) level = true;
        if (!up && pp.type === 'L' && pp.price <= b.o + 0.25 * atr5 && pp.price >= b.l - 0.5 * atr5) level = true;
        if (level) break;
      }
    }
    const back = m1[Math.max(0, j.i - 30)];
    const runup = atr5 ? ((b.o - back.o) * (up ? 1 : -1)) / atr5 : null;
    const rng = b.h - b.l;
    const closePos = rng > 0 ? (up ? (b.h - b.c) / rng : (b.c - b.l) / rng) : 0; // 0 = closed at the extreme
    let med = null;
    if (j.i >= 1440) {
      const xs = body.slice(j.i - 1440, j.i).sort((a, c) => a - c);
      med = xs[720];
    }
    const avg60 = body.slice(j.i - 60, j.i).reduce((a, c) => a + c, 0) / 60;
    const h = Math.floor(zoned(nx.end, R.tz).minutes / 60);
    sigs.push({
      t: nx.end, pair, res,
      f: {
        size: j.x < 10 ? '8-10x' : j.x < 15 ? '10-15x' : '15x+',
        session: h >= 19 || h < 3 ? 'Asia 7PM-3AM' : h < 8 ? 'London 3-8AM' : h < 12 ? 'Overlap 8AM-12' : h < 17 ? 'NY 12-5PM' : 'Evening 5-7PM',
        pair: pair.replace('_', '/'),
        pullback: pull < 0 ? 'kept going' : pull < 0.25 ? 'gave back 0-25%' : pull < 0.5 ? 'gave back 25-50%' : 'gave back 50%+',
        trend: e200 == null ? null : (up ? b.o > e200 : b.o < e200) ? 'jump WITH the trend' : 'jump AGAINST the trend',
        level: level == null ? null : level ? 'ran into S/R' : 'no S/R nearby',
        runup: runup == null ? null : runup < 0 ? 'no run-up' : runup < 1 ? 'run-up under 1 ATR' : runup < 2 ? 'run-up 1-2 ATR' : 'run-up 2+ ATR',
        close: closePos < 0.15 ? 'closed at the extreme' : closePos < 0.4 ? 'small wick' : 'big wick',
        speed: med ? (avg60 / med < 0.8 ? 'quiet hour before' : avg60 / med < 1.5 ? 'normal hour before' : 'fast hour before') : null,
      },
    });
  }
  m1.length = 0;
  process.stderr.write('\n');
}

/* ---------- analysis ---------- */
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
const H1 = sigs.filter((x) => x.t < mid);
const H2 = sigs.filter((x) => x.t >= mid);
const keys = Object.keys(sigs[0].f);

console.log(`Jump research: ${sigs.length} jumps (8x, entered a minute later), ${DAYS} days, ${C.pairs.length} pairs. Break-even ${(BE * 100).toFixed(1)}%.`);
console.log(`\nALL JUMPS: ${EXP.map((e) => `${e}m ${pc(tally(sigs, e))}`).join('  ')}   (halves at 15m: ${pc(tally(H1, 15))} / ${pc(tally(H2, 15))})`);

console.log('\nEACH FEATURE (whole year, 5 and 15 minutes; halves at 15m)');
for (const k of keys) {
  console.log(`  ${k}:`);
  const vals = [...new Set(sigs.map((x) => x.f[k]).filter((v) => v != null))].sort();
  for (const v of vals) {
    const l = sigs.filter((x) => x.f[k] === v);
    console.log(`    ${v.padEnd(24)} n=${String(l.length).padEnd(5)} 5m ${pc(tally(l, 5)).padStart(6)}  15m ${pc(tally(l, 15)).padStart(6)}   halves ${pc(tally(l.filter((x) => x.t < mid), 15)).padStart(6)} / ${pc(tally(l.filter((x) => x.t >= mid), 15)).padStart(6)}`);
  }
}

// Conditions: single feature values and pairs of them. Found on one half (>= 58%, >= 60 signals),
// checked on the other.
const conds = [];
for (const a of keys) {
  const va = [...new Set(sigs.map((x) => x.f[a]).filter((v) => v != null))];
  for (const x of va) conds.push([[a, x]]);
  for (const b of keys) {
    if (b <= a) continue;
    const vb = [...new Set(sigs.map((s) => s.f[b]).filter((v) => v != null))];
    for (const x of va) for (const y of vb) conds.push([[a, x], [b, y]]);
  }
}
const match = (c) => (s) => c.every(([k, v]) => s.f[k] === v);
const name = (c) => c.map(([, v]) => v).join(' + ');
console.log(`\nFOUND ON ONE HALF, CHECKED ON THE OTHER (${conds.length} conditions x ${EXP.length} expiries, both ways round)`);
let found = 0;
const kept = [];
for (const [A, B, label] of [[H1, H2, '1st half -> 2nd half'], [H2, H1, '2nd half -> 1st half']]) {
  const rows = [];
  for (const c of conds) {
    const f = match(c);
    const la = A.filter(f);
    if (la.length < 60) continue;
    const lb = B.filter(f);
    for (const e of EXP) {
      const ta = tally(la, e);
      if (ta.n < 60 || ta.rate < 0.58) continue;
      found++;
      const tb = tally(lb, e);
      rows.push({ c, e, ta, tb });
    }
  }
  rows.sort((x, y) => (y.tb.rate ?? 0) - (x.tb.rate ?? 0));
  console.log(`  ${label}: ${rows.length} conditions won 58%+ where found; on the other half they averaged ${pc({ rate: rows.length ? rows.reduce((s, r) => s + (r.tb.rate ?? 0), 0) / rows.length : null })}`);
  for (const r of rows.slice(0, 12)) console.log(`    ${r.e}m  ${name(r.c).padEnd(48)} found ${pc(r.ta)} (${r.ta.n})  ->  checked ${pc(r.tb)} (${r.tb.n})${r.tb.rate >= 0.58 && r.tb.n >= 40 ? '  HELD 58%+' : r.tb.rate >= BE ? '  above break-even' : ''}`);
  for (const r of rows) if (r.tb.rate >= 0.58 && r.tb.n >= 40) kept.push(`${r.e}m ${name(r.c)}: found ${pc(r.ta)} of ${r.ta.n} (${label.split(' ->')[0]}), checked ${pc(r.tb)} of ${r.tb.n}`);
}
console.log(`\nHELD 58%+ ON THE HALF IT WASN'T FOUND ON (${kept.length} of ${found}):`);
console.log(kept.length ? kept.map((x) => '  ' + x).join('\n') : '  none');
console.log('\nSome of these will hold by luck. Trust a condition only if it holds both ways round and its neighbours (similar conditions) point the same way.');
