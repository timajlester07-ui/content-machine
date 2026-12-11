// Backtest the PO Bot's call/put signals (owner's rules, Dec 8) and every rule test on OANDA's past prices.
//
// Rules: server/fxsr.mjs. Signals whenever the market is open (New York time) (BINARY_RULES hours), Monday-Friday, on the 5, 15, 30 and 60-minute
// charts. A call wins if the price is higher at expiry than at the signal, a put if lower; equal is a
// tie. Signal price = close of the 5-minute candle after the one that triggered it (G: the trigger candle); expiry price = close of the 1-minute
// candle ending at expiry (2, 5, 15, 30 and 60 minutes).
//
// Rule sets (since Dec 8 your rules have no MACD: 200 EMA trend + S/R level + stochastic): your rules;
// A no S/R needed; B MACD added back (old rules); C MACD instead of stochastic; D your rules + bigger
// chart agrees; E your rules + rejection candle; F your rules + normal volatility. Baseline: "every candle,
// call above the 200 EMA, put below".
// Entry (owner, Dec 10): every rule set waits for the next 5-minute candle after the bounce candle and
// enters at its close; G is your rules entered right on the bounce (the old way).
// Jump test (server/fxjump.mjs): bet against an 8x 1-minute jump, entered a minute later.
//
// Break-even at payout p is 1 / (1 + p): 80% -> 55.6%, 85% -> 54.1%, 90% -> 52.6%.
// It also saves every signal to data/review/po-seed.json, so the live bot's learning starts with history.
//
// Run: node --env-file=.env scripts/fx-binary-backtest.mjs [days=365]

import { writeFileSync, mkdirSync } from 'node:fs';
import { fxConfig, fromOanda } from '../server/fxbot.mjs';
import { BINARY_RULES as R, PO_RULES, indicators, srSignal, zoned, inSession, enrich, trendAt, ema } from '../server/fxsr.mjs';
import { findJumps, pullbackOf, jumpGroups, JUMP_GROUPS } from '../server/fxjump.mjs';
import { packSeed, WAIT_MIN } from '../server/fxcalls.mjs';

const C = fxConfig();
if (!C.token || !/fxpractice\.oanda\.com/.test(C.base)) {
  console.error('Needs OANDA_API_KEY (practice) in .env.');
  process.exit(1);
}
const DAYS = Number(process.argv[2]) || 365;
const CHARTS = [['5m', 'M5', 5, 'H1'], ['15m', 'M15', 15, 'H1'], ['30m', 'M30', 30, 'H1'], ['1h', 'H1', 60, 'H4']];
const BOOKS = [
  ['mine', 'Your rules (no MACD)'], ['noLevel', 'A · S/R not required'], ['withMacd', 'B · MACD added back'], ['macdNotStoch', 'C · MACD instead of stochastic'],
  ['htf', 'D · + bigger chart agrees'], ['rejection', 'E · + rejection candle'], ['vol', 'F · + normal volatility'],
  ['bounceNow', 'G · your rules, entered on the bounce candle (old way)'], ['jumpFade', 'Jump test · bet against 8x 1-minute jumps'],
];
const RULES = { mine: PO_RULES, noLevel: { ...PO_RULES, requireLevel: false }, withMacd: R, macdNotStoch: { ...R, useStoch: false } };
const EXP = R.expiries;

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
const inWindow = (T) => inSession(T, R);
const history = (mins) => from - mins * 300 * 60000 * 1.6 - 5 * 864e5;

console.log(`PO Bot backtest: ${C.pairs.join(', ')}, last ${DAYS} days, whenever the market is open (New York time), OANDA practice prices...`);
const signals = [];
const base = {}; // chart -> exp -> [w, l]
for (const [ch] of CHARTS) base[ch] = Object.fromEntries(EXP.map((e) => [e, [0, 0]]));

for (const pair of C.pairs) {
  process.stderr.write(`${pair}: 1-minute prices`);
  const m1 = await candles(pair, 'M1', 1, from - 864e5);
  const closeAt = new Map(m1.map((b) => [b.end, b.c]));
  const outcome = (side, t0, entry) => {
    const o = {};
    for (const e of EXP) {
      const x = closeAt.get(t0 + e * 60000);
      if (x == null) continue;
      o[e] = { r: x === entry ? 0 : (x > entry) === (side === 'call') ? 1 : -1 };
    }
    return o;
  };
  for (const j of findJumps(m1)) {
    const b = m1[j.i];
    const nx = m1[j.i + 1];
    if (!nx || nx.t !== b.end || nx.end < from || !inWindow(nx.end)) continue;
    signals.push({ book: 'jumpFade', pair, chart: '1m', side: j.side, t: nx.end, barT: b.end, entry: nx.c, features: { jumpX: j.x, pull: pullbackOf(b, nx) }, res: outcome(j.side, nx.end, nx.c), seed: true });
  }
  m1.length = 0;
  const htfBars = {};
  for (const g of ['H1', 'H4']) {
    const mins = g === 'H1' ? 60 : 240;
    const bars = await candles(pair, g, mins, history(mins));
    htfBars[g] = { bars, e200: ema(bars.map((b) => b.c), R.emaLen) };
  }
  for (const [ch, gran, mins, htfG] of CHARTS) {
    process.stderr.write(` · ${ch}`);
    const bars = gran === 'H1' ? htfBars.H1.bars : await candles(pair, gran, mins, history(mins));
    const I = indicators(bars, R);
    for (let i = 1; i < bars.length; i++) {
      const T = bars[i].end;
      if (T < from || !inWindow(T)) continue;
      const entry = bars[i].c;
      const tw = T + WAIT_MIN * 60000; // after the 5-minute wait candle
      const wEntry = closeAt.get(tw);
      if (I.e200[i] != null) {
        const o = outcome(bars[i].c > I.e200[i] ? 'call' : 'put', T, entry);
        for (const e of EXP) if (o[e] && o[e].r) base[ch][e][o[e].r > 0 ? 0 : 1]++;
      }
      let mineSig = null;
      for (const [id, rules] of Object.entries(RULES)) {
        const s = srSignal(bars, I, i, rules);
        if (s.none) continue;
        const H = htfBars[htfG];
        enrich(s, bars, I, i, trendAt(H.bars, H.e200, T), R);
        if (id === 'mine') signals.push({ book: 'bounceNow', pair, chart: ch, side: s.side, t: T, barT: T, entry, features: s.features, checks: s.checks, res: outcome(s.side, T, entry), seed: true });
        if (wEntry == null) continue; // no price at the end of the wait candle (gap)
        const w = wEntry === entry ? 0 : (wEntry > entry) === (s.side === 'call') ? 1 : -1;
        const rec = { book: id, pair, chart: ch, side: s.side, t: tw, barT: T, entry: wEntry, features: { ...s.features, wait: w }, checks: s.checks, res: outcome(s.side, tw, wEntry), seed: true };
        signals.push(rec);
        if (id === 'mine') mineSig = rec;
      }
      if (mineSig) {
        for (const k of ['htf', 'rejection', 'vol']) if (mineSig.checks[k]) signals.push({ ...mineSig, book: k });
      }
    }
  }
  process.stderr.write('\n');
}

/* ---------- report ---------- */
const tally = (list, e) => {
  let w = 0;
  let l = 0;
  let t = 0;
  for (const x of list) {
    const o = x.res[e];
    if (!o) continue;
    if (o.r > 0) w++;
    else if (o.r < 0) l++;
    else t++;
  }
  return { w, l, t, n: w + l, rate: w + l ? w / (w + l) : null };
};
const pc = (x) => (x.rate == null ? '   —  ' : `${(x.rate * 100).toFixed(1)}%`.padStart(6));
const cell = (x) => `${pc(x)} ${`(${x.n})`.padEnd(6)}`;
const head = `  ${'chart'.padEnd(10)}${EXP.map((e) => `${e} min`.padEnd(14)).join('')}`;
const days = DAYS * (5 / 7);
for (const [id, name] of BOOKS) {
  const L = signals.filter((x) => x.book === id);
  if (id === 'jumpFade') continue; // reported on its own below
  console.log(`\n${name.toUpperCase()}: ${L.length} signals (${(L.length / days).toFixed(1)} a weekday)`);
  console.log(head);
  for (const [ch] of [...CHARTS, ['all']]) {
    const l = ch === 'all' ? L : L.filter((x) => x.chart === ch);
    console.log(`  ${(ch === 'all' ? 'all charts' : ch).padEnd(10)}${EXP.map((e) => cell(tally(l, e))).join('')}`);
  }
  const h1 = L.filter((x) => x.t < mid);
  const h2 = L.filter((x) => x.t >= mid);
  console.log(`  ${'1st half'.padEnd(10)}${EXP.map((e) => cell(tally(h1, e))).join('')}`);
  console.log(`  ${'2nd half'.padEnd(10)}${EXP.map((e) => cell(tally(h2, e))).join('')}`);
}
// Your rules by New York hour, by pair and by chart (owner, Dec 10: the bot now runs around the clock)
{
  const L = signals.filter((x) => x.book === 'mine');
  const hr = (t) => Math.floor(zoned(t, R.tz).minutes / 60);
  const label = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  console.log('\nYOUR RULES BY HOUR (New York time, hour the signal came in)');
  console.log(head);
  for (let h = 0; h < 24; h++) {
    const l = L.filter((x) => hr(x.t) === h);
    if (l.length) console.log(`  ${label(h).padEnd(10)}${EXP.map((e) => cell(tally(l, e))).join('')}`);
  }
  console.log('\nYOUR RULES BY PAIR');
  console.log(head);
  for (const pair of C.pairs) console.log(`  ${pair.replace('_', '/').padEnd(10)}${EXP.map((e) => cell(tally(L.filter((x) => x.pair === pair), e))).join('')}`);
  const sess = [['Asia 7 PM-3 AM', (h) => h >= 19 || h < 3], ['London 3-8 AM', (h) => h >= 3 && h < 8], ['Overlap 8 AM-12', (h) => h >= 8 && h < 12], ['NY 12-5 PM', (h) => h >= 12 && h < 17], ['Evening 5-7 PM', (h) => h >= 17 && h < 19]];
  console.log('\nYOUR RULES BY SESSION (New York time)');
  console.log(`  ${'session'.padEnd(17)}${EXP.map((e) => `${e} min`.padEnd(14)).join('')}`);
  for (const [name, f] of sess) console.log(`  ${name.padEnd(17)}${EXP.map((e) => cell(tally(L.filter((x) => f(hr(x.t))), e))).join('')}`);
}
// The 5-minute wait (owner, Dec 10): your rules split by what the wait candle did
{
  const L = signals.filter((x) => x.book === 'mine');
  console.log('\nYOUR RULES BY WHAT THE 5-MINUTE WAIT CANDLE DID');
  console.log(head);
  for (const [name, w] of [['your way', 1], ['against', -1], ['flat', 0]]) console.log(`  ${name.padEnd(10)}${EXP.map((e) => cell(tally(L.filter((x) => x.features.wait === w), e))).join('')}`);
}
// The jump test, by half, hour, pair
{
  const L = signals.filter((x) => x.book === 'jumpFade');
  const hr = (t) => Math.floor(zoned(t, R.tz).minutes / 60);
  const label = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  console.log(`\nJUMP TEST (bet against 8x 1-minute jumps, entered a minute later): ${L.length} signals (${(L.length / days).toFixed(1)} a weekday)`);
  console.log(head);
  console.log(`  ${'all'.padEnd(10)}${EXP.map((e) => cell(tally(L, e))).join('')}`);
  console.log(`  ${'1st half'.padEnd(10)}${EXP.map((e) => cell(tally(L.filter((x) => x.t < mid), e))).join('')}`);
  console.log(`  ${'2nd half'.padEnd(10)}${EXP.map((e) => cell(tally(L.filter((x) => x.t >= mid), e))).join('')}`);
  console.log('  by New York hour of the entry:');
  for (let h = 0; h < 24; h++) {
    const l = L.filter((x) => hr(x.t) === h);
    if (l.length) console.log(`  ${label(h).padEnd(10)}${EXP.map((e) => cell(tally(l, e))).join('')}`);
  }
  console.log('  by pair:');
  for (const pair of C.pairs) console.log(`  ${pair.replace('_', '/').padEnd(10)}${EXP.map((e) => cell(tally(L.filter((x) => x.pair === pair), e))).join('')}`);
  console.log('  pickier versions (the live jump card):');
  for (const g of JUMP_GROUPS) {
    const l = L.filter((x) => jumpGroups(x).includes(g.id));
    console.log(`  ${g.id.padEnd(10)}${EXP.map((e) => cell(tally(l, e))).join('')}  ${g.name}, ${l.length} (halves at 15m ${pc(tally(l.filter((x) => x.t < mid), 15))} / ${pc(tally(l.filter((x) => x.t >= mid), 15))})`);
  }
  console.log('  by jump size:');
  for (const [name, f] of [['8-10x', (x) => x < 10], ['10-15x', (x) => x >= 10 && x < 15], ['15x+', (x) => x >= 15]]) console.log(`  ${name.padEnd(10)}${EXP.map((e) => cell(tally(L.filter((x) => f(x.features.jumpX)), e))).join('')}`);
}
console.log('\nBASELINE (every candle, follow the 200 EMA)');
console.log(head);
for (const [ch] of CHARTS) console.log(`  ${ch.padEnd(10)}${EXP.map((e) => `${pc({ rate: base[ch][e][0] / (base[ch][e][0] + base[ch][e][1]) })}        `).join('')}`);

// Best book/chart/expiry with enough signals, and whether it held in both halves
const combos = [];
for (const [id, name] of BOOKS) {
  for (const [ch] of [...CHARTS, ['all']]) {
    if (id === 'jumpFade' && ch !== 'all') continue;
    const l = signals.filter((x) => x.book === id && (ch === 'all' || x.chart === ch));
    for (const e of EXP) {
      const t = tally(l, e);
      if (t.n < 100) continue;
      const a = tally(l.filter((x) => x.t < mid), e);
      const b = tally(l.filter((x) => x.t >= mid), e);
      combos.push({ name, ch, e, ...t, h1: a.rate, h2: b.rate });
    }
  }
}
combos.sort((a, b) => b.rate - a.rate);
console.log('\nTOP 10 (100+ signals):');
for (const c of combos.slice(0, 10)) console.log(`  ${c.name}, ${c.ch}, ${c.e} min: ${(c.rate * 100).toFixed(1)}% of ${c.n} · halves ${(c.h1 * 100).toFixed(1)}% / ${(c.h2 * 100).toFixed(1)}%${c.h1 >= 0.541 && c.h2 >= 0.541 ? '  <- above 54.1% in both halves' : ''}`);
console.log('\nBreak-even: 55.6% at an 80% payout, 54.1% at 85%, 52.6% at 90%.');

mkdirSync('data/review', { recursive: true });
// Compact rows (see packSeed in server/fxcalls.mjs) so a year of every rule set fits the 20MB import.
writeFileSync('data/review/po-seed.json', JSON.stringify({ v: 2, rulesV: 3, createdAt: now, days: DAYS, from, exp: EXP, rows: packSeed(signals, EXP) }));
console.log(`Saved ${signals.length} signals to data/review/po-seed.json for the live bot's learning.`);
