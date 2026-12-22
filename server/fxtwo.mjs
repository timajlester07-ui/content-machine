// The owner's 2-minute setup on two charts (Dec 22): the 5-minute chart gives the direction and the level,
// the 1-minute chart gives the entry.
//   5-minute: price above the 200 EMA and at support = calls only; below it and at resistance = puts only.
//   1-minute: the stochastic crosses up from under 20 (calls) or down from over 80 (puts).
//   Entry at that 1-minute candle's close, 2-minute expiry.
// "At" a level: within the last 10 minutes price came within half an average 5-minute candle of a 5-minute
// swing low (high), and it's still on the right side of it. Only finished candles are used.
//
// Pure, so the backtest (scripts/fx-two-chart.mjs) and a live test can share it.

import { BINARY_RULES, indicators, inSession } from './fxsr.mjs';

export const TWO_RULES = { ...BINARY_RULES, expiry: 2, touchMin: 10, needLevel: true, stoch5: false };

/** The setup on the finished 1-minute candle i; i5 = the last finished 5-minute candle. {} when there's none. */
export function twoChartSignal({ m1, I1, i, I5, i5 }, R = TWO_RULES) {
  const e = I5.e200[i5];
  const a = I5.atr[i5];
  const [k0, d0, k, d] = [I1.k[i - 1], I1.d[i - 1], I1.k[i], I1.d[i]];
  if (e == null || a == null || k0 == null || d0 == null) return {};
  const c = m1[i].c;
  const up = c > e;
  if (up ? !(k0 <= d0 && k > d && Math.min(k0, k) < R.oversold) : !(k0 >= d0 && k < d && Math.max(k0, k) > R.overbought)) return {};
  if (R.stoch5 && (I5.k[i5] == null || (up ? I5.k[i5] > R.oversold + 10 : I5.k[i5] < R.overbought - 10))) return {};
  const side = up ? 'call' : 'put';
  if (!R.needLevel) return { side, level: null };
  let ext = up ? Infinity : -Infinity;
  for (let j = i; j >= 0 && m1[i].end - m1[j].t <= R.touchMin * 60000; j--) ext = up ? Math.min(ext, m1[j].l) : Math.max(ext, m1[j].h);
  let level = null;
  let seen = 0;
  for (let j = lastKnown(I5.pivots, i5); j >= 0 && seen < R.levels; j--, seen++) {
    const p = I5.pivots[j];
    if (p.type !== (up ? 'L' : 'H') || (up ? p.price >= c : p.price <= c) || Math.abs(ext - p.price) > R.touchAtr * a) continue;
    if (level == null || (up ? p.price > level : p.price < level)) level = p.price;
  }
  return level == null ? {} : { side, level };
}

/** Index of the newest swing already known by 5-minute candle i5 (-1 if none). */
function lastKnown(piv, i5) {
  let lo = 0;
  let hi = piv.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (piv[m].conf <= i5) lo = m + 1;
    else hi = m;
  }
  return lo - 1;
}

/** Every signal in market hours, one open trade at a time: [{ t, side, entry, level, i }]. */
export function scanTwoChart(m1, m5, R = TWO_RULES, I1 = indicators(m1, R), I5 = indicators(m5, R)) {
  const out = [];
  let i5 = -1;
  let busyUntil = 0;
  for (let i = 1; i < m1.length; i++) {
    const t = m1[i].end;
    while (i5 + 1 < m5.length && m5[i5 + 1].end <= t) i5++;
    if (i5 < 0 || t < busyUntil || m1[i].t !== m1[i - 1].end) continue;
    const s = twoChartSignal({ m1, I1, i, I5, i5 }, R);
    if (!s.side || !inSession(t, R)) continue;
    busyUntil = t + R.expiry * 60000;
    out.push({ t, side: s.side, entry: m1[i].c, level: s.level, i });
  }
  return out;
}
