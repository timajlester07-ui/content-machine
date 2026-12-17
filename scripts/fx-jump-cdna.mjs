// Jump fade on Crypto.com FX Strike Options (owner, Dec 17). Crypto.com | Derivatives North America
// (CDNA, the old Nadex) is CFTC-regulated and takes US customers: "Will EUR/USD be above X at 10:35?"
// yes/no contracts that pay $10, on EUR/USD, GBP/USD, USD/JPY and AUD/USD only. Fees per $10 contract:
// $0.20 to open, $0.10 more on a win, nothing on a loss. Trading only in the Crypto.com app (no API),
// closed 5-6 PM New York Mon-Thu and Friday 4:15 PM to Sunday 6 PM.
//
// This copies the real contract layout (nadex.com/contract-specs-forex, Oct 2026):
//   5-minute contracts: one expiry every 5 minutes, tradeable only in its last 5 minutes, a ladder of
//     5-9 strikes 2 pips apart (4 for GBP/USD in the 8 AM-noon "wide" hours) set when it opens.
//   2-hour contracts: one expiry every hour (none at 6 or 7 PM Mon-Thu), tradeable for 2 hours, 11-13
//     strikes 4 pips apart (8 for GBP/USD, 14 for USD/JPY) set when it opens.
// After each jump (same jumps and versions as the live bot), it takes the contract you could actually
// buy a minute after the jump: the current 5-minute one, or the first 2-hour expiry at least 10 minutes
// away, at the strike nearest the price, on the side that wins if price comes back.
//
// The unknown is the contract's price: no quote history is published, only daily highs/lows. So each
// contract gets a "fair" price: its chance of winning if price just wanders (no comeback), from recent
// 1-minute moves, calm (the 240 minutes before the jump) and hot (the last 15 minutes, jump included).
// Market makers charge around that plus their spread. The jump idea pays only if it wins more often
// than the fair price says, by more than the fees and the spread. Random moments (no jump) are scored
// the same way to check the fair price is honest: they should win about as often as it says.
// Settlement is approximated with OANDA practice mid prices; CDNA uses its own index.
//
// Run: node --env-file=.env scripts/fx-jump-cdna.mjs [days=365] > data/review/cdna-jump-365.txt

import { fxConfig, fromOanda } from '../server/fxbot.mjs';
import { BINARY_RULES as R, zoned, inSession } from '../server/fxsr.mjs';
import { findJumps, pullbackOf, JUMP_RULES, JUMP_PAIRS, JUMP_GROUPS, jumpDriver, jumpGroups } from '../server/fxjump.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const LEAD = 10; // minutes: the soonest 2-hour expiry worth buying after a jump
const TZ = 'America/New_York';
// [strike width, number of strikes]
const CDNA = {
  EUR_USD: { five: [0.0002, 5], wide: [0.0002, 9], two: [0.0004, 13] },
  GBP_USD: { five: [0.0002, 7], wide: [0.0004, 7], two: [0.0008, 11] },
  USD_JPY: { five: [0.04, 5], wide: [0.04, 9], two: [0.14, 11] },
  AUD_USD: { five: [0.0002, 5], wide: [0.0002, 9], two: [0.0004, 11] },
};
const TRADE = Object.keys(CDNA);
const pipOf = (pair) => (pair.endsWith('_JPY') ? 0.01 : 0.0001);

/* ---------- CDNA hours ---------- */
function cdnaOpen(ms) {
  const z = zoned(ms, TZ);
  const m = z.minutes;
  if (z.weekday === 'Sat') return false;
  if (z.weekday === 'Sun') return m >= 18 * 60;
  if (z.weekday === 'Fri') return m < 16 * 60 + 15;
  return !(m >= 17 * 60 && m < 18 * 60);
}
function fiveExpiry(t) {
  const E = (Math.floor(t / 300000) + 1) * 300000;
  if (!cdnaOpen(E - 300000) || !cdnaOpen(E - 60000)) return null;
  const z = zoned(E, TZ);
  if (z.weekday === 'Fri' && z.minutes > 16 * 60) return null;
  const wide = !['Sat', 'Sun'].includes(z.weekday) && z.minutes >= 8 * 60 + 5 && z.minutes <= 12 * 60 + 5;
  return { E, L: E - 300000, wide };
}
function hourExpiry(t) {
  for (let H = (Math.floor(t / 3600000) + 1) * 3600000; H - t <= (LEAD + 60) * 60000; H += 3600000) {
    if (H - t < LEAD * 60000) continue;
    const z = zoned(H, TZ);
    const h = z.minutes / 60;
    if (z.weekday === 'Sat' || (z.weekday === 'Sun' && h < 20) || (z.weekday === 'Fri' && h > 16)) continue;
    if (!['Fri', 'Sat', 'Sun'].includes(z.weekday) && (h === 18 || h === 19)) continue;
    if (!cdnaOpen(H - 60000)) continue;
    return { E: H, L: H - 2 * 3600000 };
  }
  return null;
}

/* ---------- prices ---------- */
async function candles(pair, fromMs) {
  const out = [];
  let from = fromMs;
  for (;;) {
    const q = new URLSearchParams({ granularity: 'M1', price: 'M', count: '5000', from: new Date(from).toISOString() });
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
    out.push(...fromOanda(list, 1).filter((b) => b.complete));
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
const close = {}; // traded pairs: close by candle-start minute
const z = {}; // all pairs: signed body / average body (currency strength)
const jumps = [];

console.log(`Jump fade on Crypto.com FX Strike Options: ${TRADE.length} pairs, last ${DAYS} days, OANDA practice mid prices.`);
for (const pair of JUMP_PAIRS) {
  process.stderr.write(`${pair} `);
  let bars;
  try {
    bars = await candles(pair, base);
  } catch (e) {
    console.log(`  skipped ${pair}: ${e.message}`);
    continue;
  }
  const zz = (z[pair] = new Float32Array(N).fill(NaN));
  const cl = TRADE.includes(pair) ? (close[pair] = new Float64Array(N).fill(NaN)) : null;
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const k = (b.t - base) / 60000;
    if (k >= 0 && k < N) {
      if (cl) cl[k] = b.c;
      if (i >= JUMP_RULES.lookback && sum > 0) zz[k] = (b.c - b.o) / (sum / JUMP_RULES.lookback);
    }
    sum += Math.abs(b.c - b.o);
    if (i >= JUMP_RULES.lookback) sum -= Math.abs(bars[i - JUMP_RULES.lookback].c - bars[i - JUMP_RULES.lookback].o);
  }
  if (cl) {
    for (const j of findJumps(bars, JUMP_RULES)) {
      const b = bars[j.i];
      const nx = bars[j.i + 1];
      if (!nx || nx.t !== b.end || nx.end < from || !inSession(nx.end, R) || !cdnaOpen(nx.end)) continue;
      jumps.push({ pair, side: j.side, up: b.c > b.o, k: (b.t - base) / 60000, t: nx.end, entry: nx.c, pull: pullbackOf(b, nx) });
    }
  }
  bars.length = 0;
}
process.stderr.write('\n');

/* ---------- score ---------- */
const closeAt = (pair, T) => close[pair][(T - 60000 - base) / 60000];
function lastCloseBefore(pair, T, back = 60) {
  for (let m = 0; m <= back; m++) {
    const x = closeAt(pair, T - m * 60000);
    if (Number.isFinite(x)) return x;
  }
  return null;
}
function sigma(pair, k0, k1) {
  // standard deviation of 1-minute close-to-close changes for candles k0..k1 (start-minute indexes)
  const cl = close[pair];
  let n = 0;
  let s = 0;
  let s2 = 0;
  for (let k = Math.max(1, k0); k <= k1; k++) {
    const d = cl[k] - cl[k - 1];
    if (!Number.isFinite(d)) continue;
    n++;
    s += d;
    s2 += d * d;
  }
  return n > 5 ? Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) : null;
}
function erf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}
const Phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
/** One contract: the strike nearest `entry` on the ladder set at listing, bet on the side `side`. */
function contract(pair, side, t, entry, kind, k0) {
  const ex = kind === 'two' ? hourExpiry(t) : fiveExpiry(t);
  if (!ex) return null;
  const spec = kind === 'two' ? CDNA[pair].two : ex.wide ? CDNA[pair].wide : CDNA[pair].five;
  const [w, n] = spec;
  const c0 = lastCloseBefore(pair, ex.L);
  const X = closeAt(pair, ex.E);
  if (c0 == null || !Number.isFinite(X)) return null;
  const center = Math.round(c0 / w) * w;
  let K = null;
  for (let i = 0; i < n; i++) {
    const s = center + (i - (n - 1) / 2) * w;
    const better = K == null || Math.abs(s - entry) < Math.abs(K - entry) - 1e-9 || (Math.abs(Math.abs(s - entry) - Math.abs(K - entry)) < 1e-9 && (side === 'put' ? s > K : s < K));
    if (better) K = s;
  }
  const mins = (ex.E - t) / 60000;
  const win = side === 'put' ? X <= K + 1e-9 : X > K + 1e-9;
  const d = side === 'put' ? K - entry : entry - K; // > 0: the strike is on our side already
  const fair = (sg) => (sg ? Phi(d / (sg * Math.sqrt(mins))) : null);
  return { mins, win, gap: d / pipOf(pair), calm: fair(sigma(pair, k0 - 240, k0 - 1)), hot: fair(sigma(pair, k0 - 13, k0 + 1)) };
}
for (const s of jumps) {
  s.driver = jumpDriver(s.pair, s.up, (p) => (z[p] ? z[p][s.k] : null), JUMP_PAIRS).driver;
  s.groups = jumpGroups({ t: s.t, pair: s.pair, features: { pull: s.pull, driver: s.driver } });
  s.five = contract(s.pair, s.side, s.t, s.entry, 'five', s.k);
  s.two = contract(s.pair, s.side, s.t, s.entry, 'two', s.k);
}
// Random moments, no jump: every 47th minute the market is open, alternating sides. These should win
// about as often as their fair price says; if not, the fair price is off.
const randoms = [];
for (const pair of TRADE) {
  const cl = close[pair];
  let flip = 0;
  for (let k = 300; k < N; k += 47) {
    const t = base + (k + 1) * 60000;
    if (t < from || !Number.isFinite(cl[k]) || !inSession(t, R) || !cdnaOpen(t)) continue;
    const side = flip++ % 2 ? 'call' : 'put';
    randoms.push({ pair, t, groups: ['random'], five: contract(pair, side, t, cl[k], 'five', k - 1), two: contract(pair, side, t, cl[k], 'two', k - 1) });
  }
}

/* ---------- report ---------- */
const pct = (v) => (v == null || !Number.isFinite(v) ? '   — ' : `${(v * 100).toFixed(1)}%`);
const usd = (v) => (v == null || !Number.isFinite(v) ? '    —' : `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(2)}`);
// Profit per $10 contract bought at price p (share of $10): +9.70 - 10p on a win, -(10p + 0.20) on a loss.
const per = (c, p) => (c.win ? 9.7 : -0.2) - 10 * p;
function stats(list, kind, fairKey, extra = 0) {
  const L = list.map((x) => x[kind]).filter((c) => c && c[fairKey] != null);
  if (!L.length) return null;
  const n = L.length;
  const win = L.filter((c) => c.win).length / n;
  const fair = L.reduce((a, c) => a + c[fairKey], 0) / n;
  const pnl = L.reduce((a, c) => a + per(c, c[fairKey] + extra / 10), 0) / n;
  return { n, win, fair, pnl, mins: L.reduce((a, c) => a + c.mins, 0) / n, gap: L.reduce((a, c) => a + c.gap, 0) / n };
}
function row(label, list, kind) {
  const c = stats(list, kind, 'calm');
  if (!c) return `  ${label.padEnd(30)}     0`;
  const h = stats(list, kind, 'hot');
  const c1 = stats(list.filter((x) => x.t < mid), kind, 'calm');
  const c2 = stats(list.filter((x) => x.t >= mid), kind, 'calm');
  const s10 = stats(list, kind, 'calm', 0.1);
  const s25 = stats(list, kind, 'calm', 0.25);
  return `  ${label.padEnd(30)} ${String(c.n).padStart(5)}  ${c.mins.toFixed(1).padStart(4)} min  strike ${c.gap >= 0 ? '+' : ''}${c.gap.toFixed(1)} pips  won ${pct(c.win).padStart(6)}  fair ${pct(c.fair).padStart(6)} (hot ${pct(h.fair)})  per $10 at fair ${usd(c.pnl)} (hot ${usd(h.pnl)})  +10c spread ${usd(s10.pnl)}  +25c ${usd(s25.pnl)}  halves ${usd(c1 && c1.pnl)} / ${usd(c2 && c2.pnl)}`;
}

console.log(`
How to read: "won" = how often the contract paid out. "fair" = its chance if price just wandered, which is
roughly what market makers charge (calm = from the 4 hours before; hot = from the last 15 minutes, jump
included). "per $10 at fair" = average profit per $10 contract after fees if you could buy at that fair
price; "+10c / +25c spread" = paying 10 or 25 cents more per contract than fair, which is what a market
maker's spread costs. "strike" = how far the nearest strike was from the price, on average (+ = already on
the winning side). Halves = the two halves of the year at the fair price; a result counts only if it is
above zero in both, after a realistic spread.`);
console.log(`\nCHECK: random moments (no jump). These should win about as often as "fair" and lose about the fees.`);
console.log(row('random, 5-minute', randoms, 'five'));
console.log(row('random, 2-hour', randoms, 'two'));

for (const g of JUMP_GROUPS) {
  const L = jumps.filter((x) => x.groups.includes(g.id));
  if (!L.length) continue;
  console.log(`\n${g.name}: ${L.length} jumps (${(L.length / (DAYS * (5 / 7))).toFixed(1)} a day) on the 4 Crypto.com pairs in its hours`);
  console.log(row('5-minute contract', L, 'five'));
  console.log(row('2-hour contract', L, 'two'));
  console.log(row('2-hour, 10-30 min left', L.filter((x) => x.two && x.two.mins <= 30), 'two'));
  console.log(row('2-hour, 30-70 min left', L.filter((x) => x.two && x.two.mins > 30), 'two'));
}

const S = jumps.filter((x) => x.groups.includes('still'));
console.log('\nStill going, by pair:');
for (const p of TRADE) {
  console.log(row(`${p.replace('_', '/')} 5-minute`, S.filter((x) => x.pair === p), 'five'));
  console.log(row(`${p.replace('_', '/')} 2-hour`, S.filter((x) => x.pair === p), 'two'));
}
console.log('\nOnly worth a real test if a version makes money in both halves after a 10-25 cent spread, and the random check is close to even before fees.');
