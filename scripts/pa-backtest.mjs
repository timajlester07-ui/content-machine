// Backtest the Price Action Bot's chart rules on past prices.
//
// It replays the same findSignal() the bot uses, candle by candle, with only the candles that
// had finished at each moment, and follows each trade on 15-minute (swing) or 5-minute (day)
// candles until the stop, the 2R target or the time exit. Results are in R: +2R is a full win,
// -1R a full stop-out. With 1% risk on $25,000, 1R is about $250.
//
// What it leaves out: option prices (the bot trades options, so real results also pay the bid/ask
// and time decay), the earnings rule (no free history of report dates), the 4-open and 3%-daily
// limits, and gaps between candles (a stop that gaps is booked at the stop price, which flatters
// losses a little). If stop and target are both inside one candle it books the stop.
//
// Run: node --env-file=.env scripts/pa-backtest.mjs [days=180]

import { sessionBars, groupBars, dailyBars, hourBucket, hourEnd, fourHourBucket, fourHourEnd, findSignal, orbSignal, config, et } from '../server/pabot.mjs';

const C = config();
const KEY = process.env.PA_ALPACA_API_KEY_ID || process.env.ALPACA_API_KEY_ID;
const SECRET = process.env.PA_ALPACA_API_SECRET_KEY || process.env.ALPACA_API_SECRET_KEY;
if (!KEY || !SECRET) {
  console.error('Needs Alpaca keys in .env (ALPACA_API_KEY_ID / ALPACA_API_SECRET_KEY).');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 180;
const END = new Date(Date.now() - 20 * 60000).toISOString(); // free plan: SIP data is 15 min delayed

async function bars(timeframe, startMs, symbols = C.symbols) {
  const out = {};
  let token = null;
  do {
    const q = new URLSearchParams({ symbols: symbols.join(','), timeframe, start: new Date(startMs).toISOString(), end: END, feed: 'sip', limit: '10000', adjustment: 'split' });
    if (token) q.set('page_token', token);
    const r = await fetch(`https://data.alpaca.markets/v2/stocks/bars?${q}`, { headers: { 'APCA-API-KEY-ID': KEY, 'APCA-API-SECRET-KEY': SECRET } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.message || r.status);
    for (const [k, v] of Object.entries(j.bars || {})) (out[k] = out[k] || []).push(...v);
    token = j.next_page_token;
  } while (token);
  return out;
}

const tail = (arr, end, n) => {
  // Finished candles (end <= time), last n. Arrays are sorted by time.
  let hi = arr.length;
  let lo = 0;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].end <= end) lo = mid + 1;
    else hi = mid;
  }
  return arr.slice(Math.max(0, lo - n), lo);
};

function follow(sig, path, exitAt, rr = 2) {
  // Walk candles after entry until stop, target or the time exit.
  const long = sig.side === 'call';
  for (const b of path) {
    const hitStop = long ? b.l <= sig.stop : b.h >= sig.stop;
    const hitTarget = long ? b.h >= sig.target : b.l <= sig.target;
    if (hitStop) return { r: -1, why: 'stop', at: b.end };
    if (hitTarget) return { r: rr, why: 'target', at: b.end };
    if (exitAt(b)) {
      const r = ((long ? 1 : -1) * (b.c - sig.entry)) / sig.r;
      return { r, why: 'time', at: b.end };
    }
  }
  return null; // still open at the end of the data
}

function summarize(name, trades) {
  const n = trades.length;
  const wins = trades.filter((t) => t.r > 0);
  const total = trades.reduce((a, t) => a + t.r, 0);
  let peak = 0;
  let run = 0;
  let dd = 0;
  for (const t of trades.sort((a, b) => a.t - b.t)) {
    run += t.r;
    peak = Math.max(peak, run);
    dd = Math.max(dd, peak - run);
  }
  const gw = wins.reduce((a, t) => a + t.r, 0);
  const gl = -trades.filter((t) => t.r <= 0).reduce((a, t) => a + t.r, 0);
  const by = (k) => Object.entries(trades.reduce((a, t) => ((a[t[k]] = a[t[k]] || []).push(t), a), {})).map(([key, arr]) => `${key} ${arr.length} trades ${arr.reduce((a, t) => a + t.r, 0) >= 0 ? '+' : ''}${arr.reduce((a, t) => a + t.r, 0).toFixed(1)}R`);
  console.log(`\n${name}: ${n} trades`);
  if (!n) return;
  console.log(`  win rate ${((wins.length / n) * 100).toFixed(0)}% · total ${total >= 0 ? '+' : ''}${total.toFixed(1)}R · average ${(total / n).toFixed(2)}R per trade · profit factor ${gl ? (gw / gl).toFixed(2) : '∞'} · worst drawdown ${dd.toFixed(1)}R`);
  console.log(`  exits: ${by('why').join(' · ')}`);
  console.log(`  by symbol: ${by('sym').join(' · ')}`);
  console.log(`  by side: ${by('side').join(' · ')}`);
  console.log(`  at 1R = $250: ${total >= 0 ? '+' : '-'}$${Math.abs(total * 250).toFixed(0)} before option costs`);
}

const now = Date.now();
console.log(`Backtesting ${C.symbols.join(', ')} over the last ${DAYS} days (SIP prices, ending 20 minutes ago)...`);
const rawDay = await bars('1Day', now - (DAYS + 400) * 864e5);
const raw15 = await bars('15Min', now - (DAYS + 80) * 864e5);
const raw5 = await bars('5Min', now - (Math.min(DAYS, 90) + 5) * 864e5, C.all); // a few extra days for the 200 EMA
const from = now - DAYS * 864e5;
const swingTrades = [];
const dayTrades = [];

for (const sym of C.symbols) {
  const day = dailyBars(rawDay[sym]);
  const m15 = sessionBars(raw15[sym], 15);
  const m5 = sessionBars(raw5[sym], 5);
  const hours = groupBars(m15, hourBucket, hourEnd);
  const four = groupBars(m15, fourHourBucket, fourHourEnd);

  // Swing: decide at the end of every 1-hour candle.
  let busyUntil = 0;
  const used = new Set();
  for (const h of hours) {
    const T = h.end;
    if (T < from || T <= busyUntil) continue;
    const m = et(T - 1).minutes;
    if (m < 10 * 60 + 25) continue; // first hourly candle closes 10:30
    const sig = findSignal({ trendBars: tail(day, T, 250), zoneBars: tail(four, T, 300), entryBars: tail(hours, T, 300), price: h.c, rules: C.swing });
    if (sig.none) continue;
    const id = sig.zone.baseT + sig.zone.kind;
    if (used.has(id)) continue;
    used.add(id);
    const openDate = et(T - 1).date;
    const path = m15.filter((b) => b.t >= T);
    const res = follow(sig, path, (b) => {
      const d = et(b.t).date;
      let days = 0;
      for (let x = openDate; x < d; x = new Date(Date.parse(x) + 864e5).toISOString().slice(0, 10)) {
        const wd = new Date(x + 'T12:00:00Z').getUTCDay();
        if (wd && wd !== 6) days++;
      }
      return days >= C.swing.maxHoldDays && b.m >= 15 * 60 + 15;
    });
    if (!res) continue;
    swingTrades.push({ sym, side: sig.side, t: T, ...res });
    busyUntil = res.at;
  }

  // Day: decide at the end of every 5-minute candle from 9:45 to 3:00.
  busyUntil = 0;
  used.clear();
  for (const b5 of m5) {
    const T = b5.end;
    if (T < from || T <= busyUntil) continue;
    const m = et(T - 1).minutes + 1;
    if (m < C.day.entryStart || m > C.day.entryEnd) continue;
    const sig = findSignal({ trendBars: tail(hours, T, 300), zoneBars: tail(m15, T, 300), entryBars: tail(m5, T, 300), price: b5.c, rules: C.day });
    if (sig.none) continue;
    const id = sig.zone.baseT + sig.zone.kind;
    if (used.has(id)) continue;
    used.add(id);
    const date = et(T - 1).date;
    const path = m5.filter((b) => b.t >= T && b.date === date);
    const res = follow(sig, path, (b) => b.m >= C.day.flatAt - 5);
    if (!res) continue;
    dayTrades.push({ sym, side: sig.side, t: T, ...res });
    busyUntil = res.at;
  }
}

// Opening range: decide at the end of every 5-minute candle, one trade per symbol per day.
// Three versions: the first video's rules (3R, any direction), + the 200 EMA filter, + EMA and next-level target.
const ORB_VERSIONS = [
  ['1st video: 3R target, any direction', { ...C.orb, ema: false, target: 'fixed' }],
  ['+ 200 EMA filter, 3R target', { ...C.orb, ema: true, target: 'fixed' }],
  ['+ 200 EMA filter + next-level target (2nd video)', { ...C.orb, ema: true, target: 'level' }],
  ['200 EMA for calls only + next-level target', { ...C.orb, ema: 'calls', target: 'level' }],
];
const orbRuns = ORB_VERSIONS.map(([name, rules]) => {
  const trades = [];
  for (const sym of C.orb.symbols) {
    const m5 = sessionBars(raw5[sym], 5);
    const usedDays = new Set();
    for (let i = 0; i < m5.length; i++) {
      const b5 = m5[i];
      const T = b5.end;
      if (T < from || usedDays.has(b5.date)) continue;
      const sig = orbSignal({ bars: m5.slice(Math.max(0, i - 400), i + 1), date: b5.date, price: b5.c, rules });
      if (sig.none) {
        if (sig.done) usedDays.add(b5.date);
        continue;
      }
      usedDays.add(b5.date);
      const path = m5.filter((b) => b.t >= T && b.date === b5.date);
      const res = follow(sig, path, (b) => b.m >= C.orb.flatAt - 5, Math.abs(sig.target - sig.entry) / sig.r);
      if (res) trades.push({ sym, side: sig.side, t: T, ...res });
    }
  }
  return [name, trades];
});

summarize(`SWING (last ${DAYS} days)`, swingTrades);
summarize(`DAY (last ${Math.min(DAYS, 90)} days)`, dayTrades);
for (const [name, trades] of orbRuns) summarize(`OPENING RANGE · ${name} (${C.orb.symbols.length} symbols, last ${Math.min(DAYS, 90)} days)`, trades);
