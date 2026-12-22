// "Bet against big jumps" (owner, Dec 10, after scripts/fx-ideas-backtest.mjs): when one 1-minute
// candle's body is 8x the average of the previous 240 one-minute bodies, bet the price comes back:
// a jump up is a put, a jump down a call. Entered at the close of the NEXT 1-minute candle (time to
// see the alert and click). Jumps starting on :00, :15, :30 or :45 New York time (scheduled news
// releases) are left out; one jump per pair per 15 minutes.
//
// Backtest (365 days, 7 pairs, market hours): 55.7% at 15-minute expiries over 2,503 signals,
// 54.7% / 56.7% in the two halves. Break-even at an 85% payout is 54.1%. Being tested live, not proven.
//
// Pure, so the live tracker and the backtest share it.

import { zoned } from './fxsr.mjs';

// skipPairs (owner, Dec 11): the 3 weakest crosses last year (still going, 15m: CAD/CHF 53.7%, GBP/JPY
// 54.4%, EUR/CHF 54.7%). Their jumps are still recorded, in a comparison row of their own, because the
// fair check (scripts/fx-jump-combos.mjs: worst 3 picked on one half, tested on the other) found picking
// pairs by their past results helped only 0.1-0.2 points; live results decide.
export const JUMP_RULES = { mult: 8, lookback: 240, gapMin: 15, skipScheduled: true, tz: 'America/New_York', skipPairs: ['CAD_CHF', 'GBP_JPY', 'EUR_CHF'] };
const skipped = (pair) => JUMP_RULES.skipPairs.includes(pair);

/** Share of the jump given back by the entry candle's close: < 0 = kept going, 0.5 = gave back half. */
export function pullbackOf(jump, entry) {
  const jb = jump.c - jump.o;
  return jb ? Math.round(((jump.c - entry.c) / jb) * 100) / 100 : 0;
}

/*
 * Pickier versions (owner's 62-70% goal, Dec 11; scripts/fx-jump-research.mjs, 2,547 jumps):
 *   still: price has not already come back: the entry minute kept going or gave back under 25% of the
 *          jump. 15-minute wins 60.1% / 59.9% for the two parts, about 60% in both halves of the year,
 *          vs 42.6% when it had already given back half. Known at entry, so it can be used live.
 *   best:  still + the hours that did best in both halves (3-8 AM and 12-7 PM New York: London,
 *          New York afternoon, evening). Asia evening and the 8 AM-noon overlap were weaker in both.
 * All three are tested live side by side.
 */
const still = (f) => f.pull != null && f.pull < 0.25;
const goodHours = (h) => (h >= 3 && h < 8) || (h >= 12 && h < 19);
const oneCur = (f) => f.driver != null && f.driver !== 'both';
const prime = (f, h, pair, z) => !skipped(pair) && still(f) && h >= 12 && h < 18 && (!z || z.weekday !== 'Sun');
export const JUMP_GROUPS = [
  { id: 'all', name: 'Every 8x jump', test: (f, h, pair) => !skipped(pair) },
  // Prime (owner, Dec 17; data/review/po-deep-review.txt): still going, 12-6 PM New York, Monday-Friday
  // (not Sunday's market open). Counted one per alert, last year 66.7% at 15 minutes (67.8 / 65.6
  // halves, about 2.5 alerts a weekday, most 5:15-6 PM); 6-7 PM was a coin flip (50.3%), mornings and
  // nights 57-58%, Sunday's open 58% vs 66% on other evenings. This is the version the owner trades.
  { id: 'prime', name: 'Prime: still going, 12–6 PM New York, Mon–Fri', test: prime },
  // Prime in two halves (owner, Dec 22): 5-6 PM is the thin hour right after the 5 PM rollover, so this shows
  // whether Prime works the rest of the afternoon too. For the results table only, not alert choices.
  { id: 'primeDay', part: 'prime', name: 'Prime, 12–5 PM only', test: (f, h, pair, z) => prime(f, h, pair, z) && h < 17 },
  { id: 'primeRoll', part: 'prime', name: 'Prime, 5–6 PM only', test: (f, h, pair, z) => prime(f, h, pair, z) && h >= 17 },
  { id: 'still', name: 'Still going at entry (gave back under 25%)', test: (f, h, pair) => !skipped(pair) && still(f) },
  { id: 'best', name: 'Still going + 3–8 AM or 12–7 PM New York', test: (f, h, pair) => !skipped(pair) && still(f) && goodHours(h) },
  // Currency strength (Dec 11, scripts/fx-jump-research2.mjs): still-going jumps where BOTH currencies
  // were moving against everything (a market-wide move) won 58.3%; one currency driving it, 60.4-62%.
  { id: 'oneCur', name: 'Still going + one currency driving it (not market-wide)', test: (f, h, pair) => !skipped(pair) && still(f) && oneCur(f) },
  // Both together (owner, Dec 11; scripts/fx-jump-combos.mjs, data/review/po-jump-combos-365.txt):
  // 64.0% at 15 minutes on all 28 pairs (63.1% / 64.8% halves, 2,460 jumps, about 9 a weekday);
  // 65.5% without the 3 skipped pairs, but most of that extra is hindsight.
  { id: 'bestOne', name: 'Still going + best hours + one currency driving it', test: (f, h, pair) => !skipped(pair) && still(f) && goodHours(h) && oneCur(f) },
  { id: 'skipped', name: 'Skipped pairs, still going (CAD/CHF, GBP/JPY, EUR/CHF): for comparison', test: (f, h, pair) => skipped(pair) && still(f) },
  // Paper tests for more trades a day (owner, Dec 17). Never alerted (not in ALERT_GROUPS); turned on
  // only if they hold up live. Last year, one per alert, 15 minutes:
  //   evening: still going 7 PM-12 AM Mon-Thu, 57.8% (59.1 / 56.7 halves, about 1.6 a weekday);
  //            the 7-8 PM hour alone was 50.5%.
  //   snap:    the entry minute already gave back half the jump or more, 5:15-6 PM: bet the JUMP'S way
  //            (flip: results count the other side). 60.3% (59.6 / 61.1, about 0.7 a weekday); at all
  //            hours only 53.6%, so the window was picked from the data and needs live proof.
  { id: 'evening', trial: true, name: 'Test: still going, 7 PM–12 AM New York, Mon–Thu', test: (f, h, pair, z) => !skipped(pair) && still(f) && h >= 19 && !!z && ['Mon', 'Tue', 'Wed', 'Thu'].includes(z.weekday) },
  { id: 'snap', trial: true, flip: true, name: 'Test: gave back half or more, 5:15–6 PM New York, bet the jump\'s way', test: (f, h, pair, z) => f.pull != null && f.pull >= 0.5 && !!z && z.weekday !== 'Sat' && z.weekday !== 'Sun' && z.minutes >= 1035 && z.minutes < 1080 },
];

/** For a flipped version: the same jumps scored as the opposite bet (a win becomes a loss; ties stay ties). */
export const flipRes = (x) => ({ ...x, side: x.side === 'put' ? 'call' : 'put', res: Object.fromEntries(Object.entries(x.res || {}).map(([e, v]) => [e, v && typeof v.r === 'number' ? { ...v, r: -v.r } : v])) });
export const asBet = (g, list) => (g && g.flip ? list.map(flipRes) : list);

/* ---------- more pairs and currency strength (Dec 11) ---------- */
// The 8 major currencies in OANDA's order; every pair of them is an OANDA instrument (7 dollar pairs
// + 21 crosses). In the backtest the crosses won as often as the dollar pairs.
export const CURRENCIES = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
export const JUMP_PAIRS = [];
for (let a = 0; a < CURRENCIES.length; a++) for (let b = a + 1; b < CURRENCIES.length; b++) JUMP_PAIRS.push(`${CURRENCIES[a]}_${CURRENCIES[b]}`);

/** Signed size of bars[i] in units of the average body of the `n` candles before it (null if too few). */
export function moveZ(bars, i, n = JUMP_RULES.lookback) {
  if (i < n || !bars[i]) return null;
  let sum = 0;
  for (let j = i - n; j < i; j++) sum += Math.abs(bars[j].c - bars[j].o);
  return sum > 0 ? (bars[i].c - bars[i].o) / (sum / n) : null;
}

/**
 * Currency strength in the jump minute: who moved? For a jump on A/B, every other pair containing A
 * (or B) "agrees" if it moved at least 2x its usual size the way that means A got stronger (B weaker)
 * for a jump up, the reverse for a jump down. `zOf(pair)` gives that pair's moveZ in the jump minute
 * (or null). Returns { driver, a, b }: a/b = share of A's / B's other pairs that agreed, and driver:
 *   'alone'  no other pair agreed      'mostly' under a third on both sides
 *   'first'  A moved against everything      'second'  B moved against everything
 *   'both'   both sides moved: a market-wide move
 */
export function jumpDriver(pair, up, zOf, pairs = JUMP_PAIRS) {
  const [A, B] = pair.split('_');
  const share = (cur, stronger) => {
    let n = 0;
    let yes = 0;
    for (const p of pairs) {
      if (p === pair || !p.split('_').includes(cur)) continue;
      const v = zOf(p);
      if (v == null || !Number.isFinite(v)) continue;
      n++;
      const sign = (p.split('_')[0] === cur) === stronger ? 1 : -1;
      if (v * sign >= 2) yes++;
    }
    return n ? Math.round((yes / n) * 100) / 100 : null;
  };
  const a = share(A, up);
  const b = share(B, !up);
  if (a == null || b == null) return { driver: null, a, b };
  const driver = a < 0.34 && b < 0.34 ? (a === 0 && b === 0 ? 'alone' : 'mostly') : a >= 0.34 && b >= 0.34 ? 'both' : a >= 0.34 ? 'first' : 'second';
  return { driver, a, b };
}
export const DRIVERS = ['alone', 'mostly', 'first', 'second', 'both'];
/** Plain-English strength note for a jump on `pair`. */
export function driverText(pair, driver) {
  const [A, B] = pair.split('_');
  return {
    alone: 'only this pair moved (a one-pair blip)',
    mostly: 'mostly this pair on its own',
    first: `${A} was moving against everything (a ${A} move)`,
    second: `${B} was moving against everything (a ${B} move)`,
    both: `both ${A} and ${B} were moving against everything (market-wide)`,
  }[driver] || 'currency strength unknown';
}

/**
 * Currency strength meter: each currency's average % move against the other 7 over the last
 * `mins` minutes, from 1-minute candles of all 28 pairs (barsByPair). Positive = getting stronger.
 */
export function strengthMeter(barsByPair, mins = 60) {
  const sum = Object.fromEntries(CURRENCIES.map((c) => [c, 0]));
  const cnt = Object.fromEntries(CURRENCIES.map((c) => [c, 0]));
  for (const [pair, bars] of Object.entries(barsByPair)) {
    if (!bars || bars.length < mins + 1) continue;
    const a = bars[bars.length - 1 - mins].c;
    const pct = ((bars[bars.length - 1].c - a) / a) * 100;
    const [A, B] = pair.split('_');
    sum[A] += pct;
    cnt[A]++;
    sum[B] -= pct;
    cnt[B]++;
  }
  return CURRENCIES.map((c) => ({ cur: c, pct: cnt[c] ? Math.round((sum[c] / cnt[c]) * 1000) / 1000 : null, pairs: cnt[c] })).sort((x, y) => (y.pct ?? -1e9) - (x.pct ?? -1e9));
}
/** Which groups a jump record belongs to. */
export function jumpGroups(rec, R = JUMP_RULES) {
  const z = zoned(rec.t, R.tz);
  const h = Math.floor(z.minutes / 60);
  const f = rec.features || {};
  return JUMP_GROUPS.filter((g) => g.test(f, h, rec.pair, z)).map((g) => g.id);
}

/**
 * One result per alert (owner, Dec 17): pairs that jump in the same minute are one move and one phone
 * alert, so they count once, as the jump the alert would name (the pickiest version it passes, then the
 * biggest). `inGroup(x)` picks the version; without it every jump counts.
 */
const PICK = ['bestOne', 'best', 'oneCur', 'prime', 'still', 'all'];
export function perAlert(list, inGroup = () => true, groupsOf = (x) => x.groups || jumpGroups(x)) {
  const rank = (x) => { const g = groupsOf(x); const i = PICK.findIndex((id) => g.includes(id)); return i < 0 ? PICK.length : i; };
  const byMin = new Map();
  for (const x of list) {
    if (!inGroup(x)) continue;
    const cur = byMin.get(x.barT);
    if (!cur || rank(x) < rank(cur) || (rank(x) === rank(cur) && ((x.features || {}).jumpX || 0) > ((cur.features || {}).jumpX || 0))) byMin.set(x.barT, x);
  }
  return [...byMin.values()].sort((a, b) => a.t - b.t);
}

/**
 * Jumps in finished 1-minute candles (oldest first, { t, end, o, h, l, c }). Returns
 * [{ i, side, x }]: i = the jump candle, side = the FADED side (the bet), x = body / average body.
 * Entry is bars[i + 1] when it directly follows (bars[i + 1].t === bars[i].end).
 */
export function findJumps(bars, R = JUMP_RULES) {
  const out = [];
  const N = R.lookback;
  let sum = 0;
  let last = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const body = Math.abs(b.c - b.o);
    if (i >= N) {
      const avg = sum / N;
      if (avg > 0 && body >= R.mult * avg) {
        const sched = R.skipScheduled && zoned(b.t, R.tz).minutes % 15 === 0;
        if (!sched && (last == null || b.t - last >= R.gapMin * 60000)) {
          last = b.t;
          out.push({ i, side: b.c > b.o ? 'put' : 'call', x: Math.round((body / avg) * 10) / 10 });
        }
      }
      sum -= Math.abs(bars[i - N].c - bars[i - N].o);
    }
    sum += body;
  }
  return out;
}
