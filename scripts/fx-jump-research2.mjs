// Jump test, round 2 (owner, Dec 11): three questions, one run.
//   1. More pairs: does betting against big 1-minute jumps also work on the 21 crosses of the 8 major
//      currencies (EUR/JPY, GBP/JPY, EUR/GBP, ...), not just the 7 dollar pairs?
//   2. Smaller jumps: 5-8x the usual 1-minute size (live uses 8x+). More trades, maybe a smaller edge.
//   3. Currency strength: was the jump one pair on its own, or a whole currency moving? Worked out from
//      OANDA practice prices of all 28 pairs, minute by minute (no outside data). For a jump on A/B,
//      every other pair with A or B in it is checked in the same minute: it "agrees" if it moved at
//      least 2x its usual size the same way (A stronger / B weaker). Then:
//        alone     no other pair agreed: a one-pair blip
//        A-driven  A's other pairs agreed (A moved against everything), B's did not
//        B-driven  the reverse
//        both / broad   both sides' pairs agreed
//      Strength meter value per currency (shown live later if it helps): its average 1-minute move
//      against the other 7, in units of each pair's usual move.
//
// Same scoring as the live jump test: entered at the close of the next 1-minute candle; a bet against
// the jump; expiry price = 1-minute close. "Still going" = the entry minute kept going or gave back
// under 25% of the jump. "Best hours" = 3-8 AM and 12-7 PM New York. Each result is shown for the
// two halves of the year separately; break-even at a 92% payout is 52.1%, at 85% 54.1%.
//
// Run: node --env-file=.env scripts/fx-jump-research2.mjs [days=365] [--seed]
// --seed also writes every 8x jump to data/review/po-jump-seed.json (upload as fxjumpseed.json) so the
// live jump card has last year's history for all 28 pairs, with currency strength.

import { fxConfig, fromOanda } from '../server/fxbot.mjs';
import { BINARY_RULES as R, zoned, inSession } from '../server/fxsr.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { findJumps, pullbackOf, JUMP_RULES, JUMP_PAIRS, jumpDriver } from '../server/fxjump.mjs';
import { packSeed } from '../server/fxcalls.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const EXP = [2, 5, 15, 30, 60];
const SEED = process.argv.includes('--seed');
const PAIRS = JUMP_PAIRS; // the 8 major currencies, every pair (server/fxjump.mjs)
const MAJORS = new Set(C.pairs);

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
      if (r && r.status === 400) throw new Error(`OANDA has no ${pair}`);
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
const base = Math.floor((from - 2 * 864e5) / 60000) * 60000;
const N = Math.ceil((now - base) / 60000) + 2;
const close = {}; // pair -> Float64Array by candle-start minute
const z = {}; // pair -> Float32Array: signed body / average of the previous 240 bodies
const jumps = [];

console.log(`Jump test round 2: ${PAIRS.length} pairs (${MAJORS.size} dollar pairs + ${PAIRS.length - MAJORS.size} crosses), last ${DAYS} days, OANDA practice prices.`);
for (const pair of PAIRS) {
  process.stderr.write(`${pair} `);
  let bars;
  try {
    bars = await candles(pair, 'M1', 1, base);
  } catch (e) {
    console.log(`  skipped ${pair}: ${e.message}`);
    continue;
  }
  const cl = (close[pair] = new Float64Array(N).fill(NaN));
  const zz = (z[pair] = new Float32Array(N).fill(NaN));
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const k = (b.t - base) / 60000;
    const body = Math.abs(b.c - b.o);
    if (k >= 0 && k < N) {
      cl[k] = b.c;
      if (i >= JUMP_RULES.lookback && sum > 0) zz[k] = (b.c - b.o) / (sum / JUMP_RULES.lookback);
    }
    sum += body;
    if (i >= JUMP_RULES.lookback) sum -= Math.abs(bars[i - JUMP_RULES.lookback].c - bars[i - JUMP_RULES.lookback].o);
  }
  for (const [set, mult] of [['8x', 8], ['5x', 5]]) {
    for (const j of findJumps(bars, { ...JUMP_RULES, mult })) {
      const b = bars[j.i];
      const nx = bars[j.i + 1];
      if (!nx || nx.t !== b.end || nx.end < from || !inSession(nx.end, R)) continue;
      jumps.push({ set, pair, x: j.x, side: j.side, up: b.c > b.o, k: (b.t - base) / 60000, t: nx.end, entry: nx.c, pull: pullbackOf(b, nx) });
    }
  }
  bars.length = 0;
}
process.stderr.write('\n');

// Score, and the strength features
const closeAt = (pair, T) => close[pair][(T - 60000 - base) / 60000];
const LABEL = { alone: 'alone', mostly: 'mostly alone', first: 'first currency (e.g. EUR in EUR/USD)', second: 'second currency (e.g. USD in EUR/USD)', both: 'both currencies' };
for (const s of jumps) {
  s.res = {};
  for (const e of EXP) {
    const x = closeAt(s.pair, s.t + e * 60000);
    if (Number.isFinite(x)) s.res[e] = x === s.entry ? 0 : (x > s.entry) === (s.side === 'call') ? 1 : -1;
  }
  // Currency strength in the jump minute, the same code as the live bot
  const st = jumpDriver(s.pair, s.up, (p) => (z[p] ? z[p][s.k] : null), PAIRS);
  s.code = st.driver;
  s.driver = st.driver ? LABEL[st.driver] : null;
  const h = Math.floor(zoned(s.t, R.tz).minutes / 60);
  s.still = s.pull < 0.25;
  s.best = s.still && ((h >= 3 && h < 8) || (h >= 12 && h < 19));
  s.cross = !MAJORS.has(s.pair);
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
const wk = DAYS * (5 / 7);
const row = (label, L) => {
  const h1 = L.filter((x) => x.t < mid);
  const h2 = L.filter((x) => x.t >= mid);
  return `  ${label.padEnd(50)} ${String(L.length).padStart(5)} (${(L.length / wk).toFixed(1).padStart(4)}/day)  ${EXP.map((e) => `${e}m ${pc(tally(L, e)).padStart(6)}`).join('  ')}   15m halves ${pc(tally(h1, 15)).padStart(6)} / ${pc(tally(h2, 15)).padStart(6)}`;
};
const J8 = jumps.filter((x) => x.set === '8x');
const J5 = jumps.filter((x) => x.set === '5x');
const small = J5.filter((x) => x.x < 8);

console.log('\nBreak-even: 52.1% at a 92% payout, 54.1% at 85%.');
console.log('\n1. MORE PAIRS (8x jumps, as live)');
for (const [name, f] of [['dollar pairs (live now)', (x) => !x.cross], ['crosses', (x) => x.cross]]) {
  const L = J8.filter(f);
  console.log(row(`${name}: every jump`, L));
  console.log(row(`${name}: still going`, L.filter((x) => x.still)));
  console.log(row(`${name}: still going + best hours`, L.filter((x) => x.best)));
}
console.log('  crosses by pair (still going):');
for (const p of PAIRS.filter((p) => !MAJORS.has(p))) console.log(row(`    ${p.replace('_', '/')}`, J8.filter((x) => x.pair === p && x.still)));

console.log('\n2. SMALLER JUMPS (5-8x; all 28 pairs and dollar pairs only)');
for (const [name, f] of [['all pairs', () => true], ['dollar pairs', (x) => !x.cross]]) {
  const L = small.filter(f);
  console.log(row(`5-8x ${name}: every jump`, L));
  console.log(row(`5-8x ${name}: still going`, L.filter((x) => x.still)));
  console.log(row(`5-8x ${name}: still going + best hours`, L.filter((x) => x.best)));
}

console.log('\n3. CURRENCY STRENGTH: one pair alone, or a whole currency? (8x and 5-8x, all pairs)');
for (const [name, L0] of [['8x', J8], ['5-8x', small]]) {
  for (const [sub, f] of [['every jump', () => true], ['still going', (x) => x.still]]) {
    console.log(`  ${name}, ${sub}:`);
    const L = L0.filter(f);
    for (const d of ['alone', 'mostly alone', 'first currency (e.g. EUR in EUR/USD)', 'second currency (e.g. USD in EUR/USD)', 'both currencies']) console.log(row(`    ${d}`, L.filter((x) => x.driver === d)));
  }
}
console.log('\nA result counts only if it is above break-even in BOTH halves and has a few hundred jumps.');

if (SEED) {
  const recs = J8.map((s) => ({
    book: 'jumpFade', pair: s.pair, chart: '1m', side: s.side, barT: base + (s.k + 1) * 60000, t: s.t,
    features: { jumpX: s.x, pull: s.pull, driver: s.code }, res: Object.fromEntries(Object.entries(s.res).map(([e, r]) => [e, { r }])),
  }));
  mkdirSync('data/review', { recursive: true });
  writeFileSync('data/review/po-jump-seed.json', JSON.stringify({ v: 2, rulesV: 3, kind: 'jumps', createdAt: now, days: DAYS, from, exp: EXP, rows: packSeed(recs, EXP) }));
  console.log(`Saved ${recs.length} jumps to data/review/po-jump-seed.json (upload as fxjumpseed.json).`);
}
