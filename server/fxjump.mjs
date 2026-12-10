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
