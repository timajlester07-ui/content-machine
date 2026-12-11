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

export const JUMP_RULES = { mult: 8, lookback: 240, gapMin: 15, skipScheduled: true, tz: 'America/New_York' };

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
export const JUMP_GROUPS = [
  { id: 'all', name: 'Every 8x jump', test: () => true },
  { id: 'still', name: 'Still going at entry (gave back under 25%)', test: (f) => f.pull != null && f.pull < 0.25 },
  { id: 'best', name: 'Still going + 3–8 AM or 12–7 PM New York', test: (f, h) => f.pull != null && f.pull < 0.25 && ((h >= 3 && h < 8) || (h >= 12 && h < 19)) },
];
/** Which groups a jump record belongs to. */
export function jumpGroups(rec, R = JUMP_RULES) {
  const h = Math.floor(zoned(rec.t, R.tz).minutes / 60);
  const f = rec.features || {};
  return JUMP_GROUPS.filter((g) => g.test(f, h)).map((g) => g.id);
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
