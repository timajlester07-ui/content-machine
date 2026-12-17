// Jump fade as real OANDA trades (owner, Dec 17). Pocket Option doesn't take US residents and has no
// official API; OANDA does both (CFTC/NFA regulated, official v20 API, 1-unit minimum). But OANDA is
// spot forex, not fixed-payout bets: a trade makes or loses however many pips price moved, minus the
// bid/ask spread. A 66% "higher or lower at 15 minutes" record can still lose money if the wins are
// small and the spread is big. This answers one question: after the spread, is there anything left?
//
// Same jumps as the live test (server/fxjump.mjs: 8x the average 1-minute body, all 28 pairs, entered
// at the close of the next 1-minute candle, no :00/:15/:30/:45 starts, market hours) and the same
// versions (JUMP_GROUPS). Fills use OANDA's real bid and ask 1-minute candles, not mid prices: a bet
// against a jump down buys at the ask and sells at the bid, and the reverse for a jump up. Exits after
// 5, 15, 30 or 60 minutes; also a 15-minute trade with a stop one jump-size away (a live bot needs one).
// Practice-account prices; OANDA's spread-only live pricing should be close. Results in pips:
// 1 pip on 1,000 units is about $0.10 on pairs ending in USD.
//
// Run: node --env-file=.env scripts/fx-jump-spot.mjs [days=365] > data/review/oanda-jump-spot-365.txt

import { fxConfig } from '../server/fxbot.mjs';
import { BINARY_RULES as R, inSession } from '../server/fxsr.mjs';
import { findJumps, pullbackOf, JUMP_RULES, JUMP_PAIRS, JUMP_GROUPS, jumpDriver, jumpGroups } from '../server/fxjump.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const EXP = [5, 15, 30, 60];
const PAIRS = JUMP_PAIRS;
const MAJORS = new Set(C.pairs);
const pipOf = (pair) => (pair.endsWith('_JPY') ? 0.01 : 0.0001);

async function candles(pair, fromMs) {
  const out = [];
  let from = fromMs;
  for (;;) {
    const q = new URLSearchParams({ granularity: 'M1', price: 'MBA', count: '5000', from: new Date(from).toISOString() });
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
    if (!j) throw new Error(`OANDA candles failed for ${pair}`);
    const list = j.candles || [];
    for (const k of list) {
      if (k.complete === false || !k.mid || !k.bid || !k.ask) continue;
      const t = Date.parse(k.time);
      out.push({ t, end: t + 60000, o: +k.mid.o, h: +k.mid.h, l: +k.mid.l, c: +k.mid.c, bo: +k.bid.o, bl: +k.bid.l, bc: +k.bid.c, ao: +k.ask.o, ah: +k.ask.h, ac: +k.ask.c });
    }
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
const z = {}; // pair -> Float32Array: signed body / average of the previous 240 bodies (currency strength)
const trades = [];

console.log(`Jump fade as OANDA spot trades: ${PAIRS.length} pairs, last ${DAYS} days, real bid/ask fills (practice prices).`);
for (const pair of PAIRS) {
  process.stderr.write(`${pair} `);
  let bars;
  try {
    bars = await candles(pair, base);
  } catch (e) {
    console.log(`  skipped ${pair}: ${e.message}`);
    continue;
  }
  const zz = (z[pair] = new Float32Array(N).fill(NaN));
  let sum = 0;
  const at = new Map();
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    at.set(b.t, i);
    const k = (b.t - base) / 60000;
    if (k >= 0 && k < N && i >= JUMP_RULES.lookback && sum > 0) zz[k] = (b.c - b.o) / (sum / JUMP_RULES.lookback);
    sum += Math.abs(b.c - b.o);
    if (i >= JUMP_RULES.lookback) sum -= Math.abs(bars[i - JUMP_RULES.lookback].c - bars[i - JUMP_RULES.lookback].o);
  }
  const pip = pipOf(pair);
  for (const j of findJumps(bars, JUMP_RULES)) {
    const b = bars[j.i];
    const nx = bars[j.i + 1];
    if (!nx || nx.t !== b.end || nx.end < from || !inSession(nx.end, R)) continue;
    const long = j.side === 'call'; // a jump down: buy it back up
    const entry = long ? nx.ac : nx.bc;
    const jump = Math.abs(b.c - b.o);
    const tr = { pair, side: j.side, x: j.x, k: (b.t - base) / 60000, t: nx.end, up: b.c > b.o, pull: pullbackOf(b, nx), spread: (nx.ac - nx.bc) / pip, jumpPips: jump / pip, res: {} };
    for (const e of EXP) {
      const i = at.get(nx.end + (e - 1) * 60000); // the candle that closes e minutes after entry
      if (i == null) continue;
      const x = bars[i];
      tr.res[e] = { net: (long ? x.bc - entry : entry - x.ac) / pip, mid: (long ? x.c - nx.c : nx.c - x.c) / pip };
    }
    // 15 minutes with a stop one jump-size past the entry (filled at the stop, or worse on a gap)
    const stopPx = long ? entry - jump : entry + jump;
    let out = null;
    for (let m = 1; m <= 15 && out == null; m++) {
      const i = at.get(nx.end + (m - 1) * 60000);
      if (i == null) continue;
      const x = bars[i];
      if (long && x.bl <= stopPx) out = (Math.min(stopPx, x.bo) - entry) / pip;
      if (!long && x.ah >= stopPx) out = (entry - Math.max(stopPx, x.ao)) / pip;
    }
    tr.stopped = out != null;
    tr.stop15 = out ?? (tr.res[15] ? tr.res[15].net : null);
    trades.push(tr);
  }
  bars.length = 0;
}
process.stderr.write('\n');

for (const tr of trades) {
  tr.driver = jumpDriver(tr.pair, tr.up, (p) => (z[p] ? z[p][tr.k] : null), PAIRS).driver;
  tr.groups = jumpGroups({ t: tr.t, pair: tr.pair, features: { pull: tr.pull, driver: tr.driver } });
}
trades.sort((a, b) => a.t - b.t);

/* ---------- report ---------- */
const f1 = (v) => (v == null || !Number.isFinite(v) ? '   —' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}`);
const pct = (v) => (v == null ? '  — ' : `${(v * 100).toFixed(1)}%`);
const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const wk = DAYS * (5 / 7);
function stats(list, get) {
  const v = list.map(get).filter((x) => x != null && Number.isFinite(x));
  let up = 0;
  let down = 0;
  let run = 0;
  let peak = 0;
  let dd = 0;
  for (const x of v) {
    if (x > 0) up += x;
    else down -= x;
    run += x;
    peak = Math.max(peak, run);
    dd = Math.max(dd, peak - run);
  }
  return { n: v.length, win: v.length ? v.filter((x) => x > 0).length / v.length : null, avg: avg(v), pf: down ? up / down : null, total: run, dd };
}
const line = (label, L, get) => {
  const s = stats(L, get);
  const h1 = stats(L.filter((x) => x.t < mid), get);
  const h2 = stats(L.filter((x) => x.t >= mid), get);
  return `  ${label.padEnd(26)} ${String(s.n).padStart(5)}  wins ${pct(s.win).padStart(6)}  avg ${f1(s.avg).padStart(6)} pips  halves ${f1(h1.avg).padStart(6)} / ${f1(h2.avg).padStart(6)}  profit factor ${s.pf == null ? ' —' : s.pf.toFixed(2)}  total ${f1(s.total).padStart(8)}  worst dip ${s.dd.toFixed(0).padStart(5)}`;
};

console.log('\nEvery number is pips per trade AFTER the spread unless it says "before spread". Wins = trades that made');
console.log('money after the spread (not the same as "higher or lower" in the PO Bot). Halves = the two halves of the year;');
console.log('a version only counts if it is above zero in both. Worst dip = the biggest drop from a high, in pips, taking');
console.log('every trade in order.');
for (const g of JUMP_GROUPS) {
  const L = trades.filter((x) => x.groups.includes(g.id));
  const sp = avg(L.map((x) => x.spread));
  const jp = avg(L.map((x) => x.jumpPips));
  console.log(`\n${g.name}: ${L.length} trades (${(L.length / wk).toFixed(1)} a day), average spread at entry ${sp == null ? '—' : sp.toFixed(2)} pips, average jump ${jp == null ? '—' : jp.toFixed(1)} pips`);
  for (const e of EXP) {
    console.log(line(`${e} min, before spread`, L, (x) => (x.res[e] ? x.res[e].mid : null)));
    console.log(line(`${e} min, after spread`, L, (x) => (x.res[e] ? x.res[e].net : null)));
  }
  const st = L.filter((x) => x.stop15 != null);
  console.log(line('15 min + stop 1 jump away', st, (x) => x.stop15));
  console.log(`  (the stop was hit on ${st.length ? ((st.filter((x) => x.stopped).length / st.length) * 100).toFixed(1) : '—'}% of trades)`);
}

const S = trades.filter((x) => x.groups.includes('still'));
console.log('\nStill going, 15 minutes after spread: dollar pairs vs crosses');
console.log(line('dollar pairs', S.filter((x) => MAJORS.has(x.pair)), (x) => (x.res[15] ? x.res[15].net : null)));
console.log(line('crosses', S.filter((x) => !MAJORS.has(x.pair)), (x) => (x.res[15] ? x.res[15].net : null)));
console.log('\nStill going, 15 minutes after spread, by pair (best first; the 3 skipped pairs included):');
const S2 = trades.filter((x) => x.pull < 0.25);
const byPair = PAIRS.map((p) => {
  const L = S2.filter((x) => x.pair === p);
  return { p, L, a: stats(L, (x) => (x.res[15] ? x.res[15].net : null)).avg, sp: avg(L.map((x) => x.spread)) };
}).sort((a, b) => (b.a ?? -1e9) - (a.a ?? -1e9));
for (const r of byPair) console.log(`${line(r.p.replace('_', '/'), r.L, (x) => (x.res[15] ? x.res[15].net : null))}  spread ${r.sp == null ? '—' : r.sp.toFixed(2)}`);

console.log('\nVerdict (15 minutes after spread, above zero in both halves):');
for (const g of JUMP_GROUPS) {
  const L = trades.filter((x) => x.groups.includes(g.id));
  const get = (x) => (x.res[15] ? x.res[15].net : null);
  const h1 = stats(L.filter((x) => x.t < mid), get).avg;
  const h2 = stats(L.filter((x) => x.t >= mid), get).avg;
  const ok = h1 != null && h2 != null && h1 > 0 && h2 > 0;
  console.log(`  ${g.name.padEnd(62)} ${ok ? 'HOLDS' : 'no'}  (${f1(h1)} / ${f1(h2)} pips)`);
}
console.log('\nPicking pairs by their results above is hindsight; only a version that holds in both halves is worth a practice-account test.');
