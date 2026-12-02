// Replay the coin bot's real trades under its current exit rules.
//
// For every trade the bot actually took, it fetches that coin's 1-minute candles (GeckoTerminal)
// from the moment of the buy and replays the exits: -20% stop; once up 20%, the stop moves to
// break-even, then trails 20% below the peak; no take-profit; no time limit (marked at the last
// price if no stop is hit within the window). It also reports the $50k minimum-pool filter where
// the trade recorded its pool size (run 2 onward).
//
// Limits: 1-minute candles miss moves inside a minute, so real stops fill a bit worse; the bot
// checks every 2 seconds. Fees and slippage are charged like the bot does (1% a side plus price
// impact from pool size; $20k is assumed where the pool size wasn't recorded).
//
// Run: node scripts/coin-backtest.mjs <run1.json> [<run2.json or the /api/trader URL saved to a file>]

import { readFileSync } from 'node:fs';

const GT = 'https://api.geckoterminal.com/api/v2/networks/solana';
const SIZE = 25;
const FEE = 0.01;
const SL = -0.2;
const WINDOW_MIN = 1000; // follow each trade up to about 16 hours
const impact = (usd, liq) => (liq > 0 ? Math.min(0.5, usd / (liq / 2)) : 0.5);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function gt(path) {
  for (let tries = 0; tries < 4; tries++) {
    const wait = Math.max(0, last + 2200 - Date.now());
    if (wait) await sleep(wait);
    last = Date.now();
    const r = await fetch(GT + path, { headers: { accept: 'application/json' } });
    if (r.status === 429) {
      await sleep(15000);
      continue;
    }
    if (!r.ok) return null;
    return r.json();
  }
  return null;
}

const poolCache = new Map();
async function poolFor(mint) {
  if (poolCache.has(mint)) return poolCache.get(mint);
  const j = await gt(`/tokens/${mint}/pools?page=1`);
  const pools = (j && j.data) || [];
  pools.sort((a, b) => Number(b.attributes?.reserve_in_usd || 0) - Number(a.attributes?.reserve_in_usd || 0));
  const id = pools[0] ? pools[0].attributes.address : null;
  poolCache.set(mint, id);
  return id;
}

async function candlesAfter(pool, startMs) {
  const before = Math.floor((startMs + WINDOW_MIN * 60000) / 1000);
  const j = await gt(`/pools/${pool}/ohlcv/minute?aggregate=1&limit=1000&currency=usd&before_timestamp=${before}`);
  const list = (j && j.data && j.data.attributes && j.data.attributes.ohlcv_list) || [];
  return list.map(([t, o, h, l, c]) => ({ t: t * 1000, o, h, l, c })).filter((b) => b.t >= startMs - 60000).sort((a, b) => a.t - b.t);
}

/** Value change after costs if sold at `price`. */
const chAt = (qty, price, liq) => {
  const v = qty * price;
  return (v * (1 - FEE - impact(v, liq))) / SIZE - 1;
};

function replay(trade, bars, liq) {
  const entry = trade.entry;
  const qty = (SIZE * (1 - FEE - impact(SIZE, liq))) / entry;
  let peak = -Infinity;
  for (const b of bars) {
    // Stop from the peak so far (before this candle's high), checked against this candle's low.
    let stop = SL;
    if (peak >= 0.2) stop = Math.max(0, (1 + peak) * 0.8 - 1);
    const low = chAt(qty, b.l, liq);
    if (low <= stop) {
      const fill = Math.min(stop, chAt(qty, b.o, liq)); // gap down: fill at the open
      return { ch: fill, why: stop > SL ? (stop === 0 ? 'break-even stop' : 'trailing stop') : 'stop loss', minutes: Math.round((b.t - trade.boughtAt) / 60000) };
    }
    peak = Math.max(peak, chAt(qty, b.h, liq));
  }
  const lastBar = bars[bars.length - 1];
  return lastBar ? { ch: chAt(qty, lastBar.c, liq), why: 'still open (marked at last price)', minutes: Math.round((lastBar.t - trade.boughtAt) / 60000) } : null;
}

const files = process.argv.slice(2);
const runs = files.map((f, i) => ({ name: `Run ${i + 1}`, trades: (JSON.parse(readFileSync(f, 'utf8')).closed || []).filter((c) => c.entry > 0 && c.addr) }));
const rows = [];
for (const run of runs) {
  for (const c of run.trades) {
    const boughtAt = c.t - (c.held || 0) * 1000;
    const pool = await poolFor(c.addr);
    if (!pool) {
      rows.push({ run: run.name, sym: c.sym, actual: c.pnl, sim: null, why: 'no price history' });
      continue;
    }
    const bars = await candlesAfter(pool, boughtAt);
    const liq = (c.feat && c.feat.liq) || 20000;
    const r = replay({ entry: c.entry, boughtAt }, bars, liq);
    rows.push({ run: run.name, sym: c.sym, liq: c.feat ? c.feat.liq : null, actual: c.pnl, actualWhy: c.why, sim: r ? r.ch * SIZE : null, why: r ? r.why : 'no candles', minutes: r ? r.minutes : null });
    process.stderr.write('.');
  }
}
process.stderr.write('\n');

const money = (x) => (x < 0 ? '-$' : '+$') + Math.abs(x).toFixed(2);
const sum = (a) => a.reduce((x, y) => x + y, 0);
function report(label, list) {
  const ok = list.filter((r) => r.sim != null);
  const wins = ok.filter((r) => r.sim > 0).length;
  console.log(`\n${label}: ${ok.length} trades replayed${list.length - ok.length ? ` (${list.length - ok.length} without price history)` : ''}`);
  if (!ok.length) return;
  console.log(`  actual result:          ${money(sum(ok.map((r) => r.actual)))}  (${ok.filter((r) => r.actual > 0).length} wins)`);
  console.log(`  with the new exits:     ${money(sum(ok.map((r) => r.sim)))}  (${wins} wins)`);
  const exits = {};
  for (const r of ok) exits[r.why] = (exits[r.why] || 0) + 1;
  console.log(`  new exits by reason:    ${Object.entries(exits).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
}
for (const run of runs) report(run.name, rows.filter((r) => r.run === run.name));
report('Both runs', rows);
const withLiq = rows.filter((r) => r.liq != null);
if (withLiq.length) {
  report('Run 2, only pools of $50k+ (the new entry rule)', withLiq.filter((r) => r.liq >= 50000));
  report('Run 2, pools under $50k (now skipped)', withLiq.filter((r) => r.liq < 50000));
}
console.log('\nBiggest differences (new exits vs actual):');
for (const r of rows.filter((x) => x.sim != null).sort((a, b) => Math.abs(b.sim - b.actual) - Math.abs(a.sim - a.actual)).slice(0, 10)) {
  console.log(`  ${r.run} ${r.sym}: actual ${money(r.actual)} (${r.actualWhy}) -> new ${money(r.sim)} (${r.why}, ${r.minutes} min)`);
}
