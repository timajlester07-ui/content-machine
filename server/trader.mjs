// Paper trader on real Solana prices.
//
// It finds newly listed Solana coins on DexScreener, checks each one with RugCheck, and "buys"
// with paper money when a coin passes every rule. Prices, liquidity and volume are real; the money
// is not, and no order is ever sent anywhere. Fees and slippage are charged from each coin's real
// liquidity, so the paper results are close to what a real fill would have cost.
//
// To measure how good the filters are, every coin it skips is checked again an hour later:
// did skipping it dodge a rug, or miss a winner?

const DS = 'https://api.dexscreener.com';
const RC = 'https://api.rugcheck.xyz';
const num = (v, d) => (process.env[v] != null && process.env[v] !== '' ? Number(process.env[v]) : d);

export const RULES = {
  startCash: 250,
  size: num('TRADER_SIZE', 25), // $ per trade
  maxOpen: num('TRADER_MAX_OPEN', 3),
  takeProfit: num('TRADER_TAKE_PROFIT', 0.4), // +40%
  stopLoss: num('TRADER_STOP_LOSS', -0.2), // -20%
  maxHoldMin: num('TRADER_MAX_HOLD_MIN', 120), // time stop
  fee: 0.01, // DEX + priority fees, each side
  minLiquidity: num('TRADER_MIN_LIQUIDITY', 10000), // $ in the pool
  maxAgeHours: num('TRADER_MAX_AGE_HOURS', 72), // only fresh coins
  minVolume1h: num('TRADER_MIN_VOLUME_1H', 10000), // $ traded in the last hour
  followUpMin: 60, // re-check skipped coins after this long
  copycatHours: num('TRADER_COPYCAT_HOURS', 24), // skip a coin whose name another coin used this recently
};

const TICK_MS = 20_000; // finding and checking new coins
const POS_MS = 5_000; // watching open positions, on its own faster loop
const SCAN_MS = 60_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10_000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'jarvis-paper-trader' } });
    if (r.status === 429) throw new Error('rate limited');
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'timed out' : e.message === 'fetch failed' ? 'network unreachable' : e.message);
  } finally {
    clearTimeout(t);
  }
}

/** Best (deepest) Solana pair per token address. */
async function pairsFor(addresses) {
  const out = new Map();
  for (let i = 0; i < addresses.length; i += 30) {
    const batch = addresses.slice(i, i + 30);
    const pairs = (await getJSON(`${DS}/tokens/v1/solana/${batch.join(',')}`)) || [];
    for (const p of Array.isArray(pairs) ? pairs : []) {
      const a = p.baseToken && p.baseToken.address;
      if (!a || !batch.includes(a) || !p.priceUsd) continue;
      const cur = out.get(a);
      if (!cur || (p.liquidity?.usd || 0) > (cur.liquidity?.usd || 0)) out.set(a, p);
    }
  }
  return out;
}

const impact = (usd, liq) => (liq > 0 ? Math.min(0.5, usd / (liq / 2)) : 0.5);
const usd = (n) => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2, maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 });
// Some coins already have a $ in their ticker; show exactly one.
const ticker = (pair) => '$' + String(pair.baseToken.symbol || '?').replace(/^\$+/, '');
const nameKey = (pair) => String(pair.baseToken.symbol || '?').replace(/^\$+/, '').trim().toLowerCase();
const pct = (n) => (n >= 0 ? '+' : '') + (n * 100).toFixed(1) + '%';

export function createTrader({ readJSON, writeJSON }) {
  let s = null;
  let busy = false;
  let lastScan = 0;
  let lastError = '';
  const queue = [];

  const fresh = () => ({
    v: 1, running: true, startedAt: Date.now(), start: RULES.startCash, cash: RULES.startCash,
    open: [], closed: [], equity: [], thoughts: [], skipped: [], seen: [], names: {},
    stats: { n: 0, wins: 0, gw: 0, gl: 0, scanned: 0, passed: 0 }, peak: RULES.startCash, maxDD: 0,
  });

  const save = () => writeJSON('trader.json', s).catch(() => {});
  const think = (msg) => {
    s.thoughts.push({ t: Date.now(), msg });
    if (s.thoughts.length > 60) s.thoughts.splice(0, s.thoughts.length - 60);
  };
  const equityNow = () => s.cash + s.open.reduce((a, p) => a + p.qty * p.price, 0);

  function sell(p, why) {
    const value = p.qty * p.price;
    const proceeds = Math.max(0, value * (1 - RULES.fee - impact(value, p.liq)));
    const pnl = proceeds - p.size;
    s.cash += proceeds;
    s.stats.n++;
    if (pnl > 0) {
      s.stats.wins++;
      s.stats.gw += pnl;
    } else s.stats.gl -= pnl;
    s.closed.push({ sym: p.sym, addr: p.addr, url: p.url, pnl, pct: pnl / p.size, why, held: Math.round((Date.now() - p.openedAt) / 1000), t: Date.now(), entry: p.entryRaw, exit: p.price });
    if (s.closed.length > 200) s.closed.splice(0, s.closed.length - 200);
    think(`Sold ${p.sym} on ${why}: ${pnl >= 0 ? '+' : ''}${usd(pnl)} (${pct(pnl / p.size)}).`);
  }

  async function updateOpen() {
    if (!s.open.length) return;
    const snapshot = s.open.slice();
    const map = await pairsFor(snapshot.map((p) => p.addr));
    const keep = [];
    for (const p of snapshot) {
      if (!s.open.includes(p)) continue; // sold by hand while prices were loading
      const pair = map.get(p.addr);
      if (!pair || !(Number(pair.liquidity?.usd) > 0)) {
        p.missingSince = p.missingSince || Date.now();
        if (Date.now() - p.missingSince >= 60_000) {
          p.price = 0;
          sell(p, 'liquidity pulled');
          continue;
        }
        keep.push(p);
        continue;
      }
      p.missingSince = 0;
      p.price = Number(pair.priceUsd);
      p.liq = Number(pair.liquidity.usd);
      // Judge exits on what selling now would actually return, after the fee and slippage,
      // so a -20% stop lands near -20% in the record instead of a couple of points worse.
      const value = p.qty * p.price;
      const ch = (value * (1 - RULES.fee - impact(value, p.liq))) / p.size - 1;
      const heldMin = (Date.now() - p.openedAt) / 60000;
      const why = ch >= RULES.takeProfit ? 'take profit' : ch <= RULES.stopLoss ? 'stop loss' : heldMin >= RULES.maxHoldMin ? 'time stop' : null;
      if (why) sell(p, why);
      else keep.push(p);
    }
    s.open = keep.concat(s.open.filter((p) => !snapshot.includes(p)));
  }

  async function discover() {
    lastScan = Date.now();
    const lists = await Promise.allSettled([getJSON(`${DS}/token-profiles/latest/v1`), getJSON(`${DS}/token-boosts/latest/v1`)]);
    const seen = new Set(s.seen);
    let added = 0;
    for (const r of lists) {
      if (r.status !== 'fulfilled' || !Array.isArray(r.value)) continue;
      for (const x of r.value) {
        if (x.chainId !== 'solana' || !x.tokenAddress || seen.has(x.tokenAddress) || queue.includes(x.tokenAddress)) continue;
        queue.push(x.tokenAddress);
        added++;
      }
    }
    if (lists.every((r) => r.status === 'rejected')) throw new Error(`DexScreener: ${lists[0].reason.message}`);
    return added;
  }

  function skip(pair, addr, reason) {
    s.stats.scanned++;
    const price = pair && Number(pair.priceUsd);
    if (price > 0) {
      s.skipped.push({ addr, sym: ticker(pair).slice(1), url: pair.url, reason, price, t: Date.now() });
      if (s.skipped.length > 300) s.skipped.splice(0, s.skipped.length - 300);
    }
    think(`Skipped ${pair ? ticker(pair) : addr.slice(0, 6) + '…'}: ${reason}.`);
  }

  async function evaluate(addrs) {
    const map = await pairsFor(addrs);
    for (const addr of addrs) {
      s.seen.push(addr);
      const pair = map.get(addr);
      if (!pair) {
        skip(null, addr, 'no trading pair yet');
        continue;
      }
      const sym = ticker(pair);
      // Copycats: when a coin pumps, clones with the same name follow. The first coin seen with a
      // name owns it for 24 hours; a different coin using that name in that window is skipped.
      const nm = nameKey(pair);
      const owner = s.names[nm];
      if (owner && owner.addr !== addr && Date.now() - owner.t < RULES.copycatHours * 3.6e6) {
        skip(pair, addr, `copycat: a different ${sym} coin appeared ${Math.max(1, Math.round((Date.now() - owner.t) / 60000))} min ago`);
        continue;
      }
      if (!owner || owner.addr !== addr) s.names[nm] = { addr, t: Date.now() };
      const liq = Number(pair.liquidity?.usd) || 0;
      const ageH = pair.pairCreatedAt ? (Date.now() - pair.pairCreatedAt) / 3.6e6 : Infinity;
      const vol1h = Number(pair.volume?.h1) || 0;
      const tx = pair.txns?.h1 || { buys: 0, sells: 0 };
      if (liq < RULES.minLiquidity) { skip(pair, addr, `liquidity ${usd(liq)} is under ${usd(RULES.minLiquidity)}`); continue; }
      if (ageH > RULES.maxAgeHours) { skip(pair, addr, `pool is ${Math.round(ageH)}h old, not fresh`); continue; }
      if (vol1h < RULES.minVolume1h) { skip(pair, addr, `only ${usd(vol1h)} traded in the last hour`); continue; }
      if (tx.buys <= tx.sells) { skip(pair, addr, `more sells than buys in the last hour (${tx.buys}/${tx.sells})`); continue; }

      let rc = null;
      try {
        rc = await getJSON(`${RC}/v1/tokens/${addr}/report/summary`);
        await sleep(1200); // be gentle with RugCheck's free API
      } catch (e) {
        skip(pair, addr, `RugCheck unavailable (${e.message})`);
        continue;
      }
      const dangers = (rc && Array.isArray(rc.risks) ? rc.risks : []).filter((r) => String(r.level).toLowerCase() === 'danger');
      if (!rc) { skip(pair, addr, 'RugCheck has no report for it'); continue; }
      if (dangers.length) { skip(pair, addr, `RugCheck flagged ${dangers.map((d) => d.name).join(', ')}`); continue; }

      s.stats.scanned++;
      s.stats.passed++;
      if (s.open.length >= RULES.maxOpen) { think(`${sym} passed every check, but ${RULES.maxOpen} positions are already open.`); continue; }
      if (s.cash < RULES.size) { think(`${sym} passed, but cash is under ${usd(RULES.size)}.`); continue; }
      if (!s.running) { think(`${sym} passed every check. Paused, so no buy.`); continue; }

      const price = Number(pair.priceUsd);
      const cost = RULES.fee + impact(RULES.size, liq);
      const qty = (RULES.size * (1 - cost)) / price;
      s.cash -= RULES.size;
      s.open.push({ addr, sym, name: pair.baseToken.name, url: pair.url, size: RULES.size, qty, entryRaw: price, price, liq, openedAt: Date.now(), rcScore: rc.score_normalised ?? rc.score ?? null });
      think(`Bought ${usd(RULES.size)} of ${sym} at $${price.toPrecision(4)} (liquidity ${usd(liq)}, RugCheck score ${rc.score_normalised ?? rc.score ?? '—'}, ${(cost * 100).toFixed(1)}% fees and slippage).`);
    }
    if (s.seen.length > 3000) s.seen.splice(0, s.seen.length - 3000);
  }

  async function followUpSkipped() {
    const due = s.skipped.filter((x) => x.after == null && Date.now() - x.t >= RULES.followUpMin * 60000).slice(0, 30);
    if (!due.length) return;
    const map = await pairsFor(due.map((x) => x.addr));
    for (const x of due) {
      const p = map.get(x.addr);
      const now = p && Number(p.liquidity?.usd) > 0 ? Number(p.priceUsd) : 0;
      x.after = now;
      x.change = now / x.price - 1;
      x.checkedAt = Date.now();
    }
  }

  let posBusy = false;
  async function checkPositions() {
    if (posBusy || !s || !s.open.length) return;
    posBusy = true;
    try {
      await updateOpen();
    } catch (e) {
      lastError = e.message;
    }
    posBusy = false;
    save();
  }

  async function tick() {
    if (busy || !s) return;
    busy = true;
    try {
      if (Date.now() - lastScan >= SCAN_MS) await discover();
      for (const [k, v] of Object.entries(s.names)) if (Date.now() - v.t > 2 * RULES.copycatHours * 3.6e6) delete s.names[k];
      if (queue.length) await evaluate(queue.splice(0, 10));
      await followUpSkipped();
      lastError = '';
    } catch (e) {
      lastError = e.message;
      if (!s.thoughts.length || !s.thoughts[s.thoughts.length - 1].msg.startsWith("Couldn't reach")) think(`Couldn't reach the market data: ${e.message}. Retrying.`);
    }
    const e = equityNow();
    s.peak = Math.max(s.peak, e);
    s.maxDD = Math.max(s.maxDD, (s.peak - e) / s.peak);
    const last = s.equity[s.equity.length - 1];
    if (!last || Date.now() - last.x >= 60_000) {
      s.equity.push({ x: Date.now(), y: Math.round(e * 100) / 100 });
      if (s.equity.length > 2000) s.equity.splice(0, s.equity.length - 2000);
    }
    s.lastTick = Date.now();
    busy = false;
    save();
  }

  function filterReport() {
    const checked = s.skipped.filter((x) => x.after != null);
    const dodged = checked.filter((x) => x.change <= -0.5).length;
    const missed = checked.filter((x) => x.change >= RULES.takeProfit).length;
    const avg = checked.length ? checked.reduce((a, x) => a + x.change, 0) / checked.length : null;
    return {
      checked: checked.length,
      waiting: s.skipped.length - checked.length,
      dodged,
      missed,
      avgChange: avg,
      recent: checked.slice(-12).reverse().map(({ sym, reason, price, after, change, url, t }) => ({ sym, reason, price, after, change, url, t })),
    };
  }

  return {
    async start() {
      s = (await readJSON('trader.json', null)) || fresh();
      if (s.v !== 1) s = fresh();
      if (!s.names) {
        // Older records: learn the names already seen from past trades and skipped coins.
        s.names = {};
        const past = [...s.skipped.map((x) => ({ sym: x.sym, addr: x.addr, t: x.t })), ...s.closed.map((c) => ({ sym: c.sym, addr: c.addr, t: c.t - c.held * 1000 }))].sort((a, b) => a.t - b.t);
        for (const x of past) {
          const k = String(x.sym || '').replace(/^\$+/, '').trim().toLowerCase();
          if (k && !s.names[k]) s.names[k] = { addr: x.addr, t: x.t };
        }
        think(`New rule: skip copycat coins (a different coin using a name seen in the last ${RULES.copycatHours} hours). Learned ${Object.keys(s.names).length} names from earlier activity.`);
      }
      if (!s.thoughts.length) think('Paper trader started on real Solana prices from DexScreener, with RugCheck as the safety check.');
      setInterval(tick, TICK_MS);
      setInterval(checkPositions, POS_MS);
      tick();
    },
    state() {
      if (!s) return { error: 'starting' };
      return {
        mode: 'live', running: s.running, start: s.start, cash: s.cash, equityNow: equityNow(), startedAt: s.startedAt,
        open: s.open.map((p) => ({ addr: p.addr, sym: p.sym, url: p.url, size: p.size, entry: p.entryRaw, price: p.price, pct: (p.qty * p.price) / p.size - 1, held: Math.round((Date.now() - p.openedAt) / 1000), liq: p.liq })),
        closed: s.closed.slice(-60), equity: s.equity.slice(-600), thoughts: s.thoughts.slice(-30),
        stats: s.stats, maxDD: s.maxDD, rules: RULES, filters: filterReport(), queue: queue.length, lastTick: s.lastTick, lastError,
      };
    },
    tick, // exposed for tests
    checkPositions, // exposed for tests
    /** Sell one open position now, at a fresh real price. */
    async sellNow(addr) {
      const p = s.open.find((x) => x.addr === addr);
      if (!p) return { error: 'That position is already closed.' };
      let pair;
      try {
        pair = (await pairsFor([addr])).get(addr);
      } catch (e) {
        return { error: `Couldn't get a fresh price (${e.message}). Nothing was sold; try again.` };
      }
      if (!s.open.includes(p)) return { error: 'The bot closed that position a moment ago.' };
      if (!pair || !(Number(pair.priceUsd) > 0)) return { error: "Couldn't get a fresh price for it. Nothing was sold; try again." };
      p.price = Number(pair.priceUsd);
      p.liq = Number(pair.liquidity?.usd) || p.liq;
      sell(p, 'sold by you');
      s.open = s.open.filter((x) => x !== p);
      save();
      return { ok: true, trade: s.closed[s.closed.length - 1] };
    },
    setRunning(v) {
      s.running = !!v;
      think(v ? 'Resumed. Buying again when a coin passes every check.' : 'Paused. Open positions are still managed; no new buys.');
      save();
    },
    reset() {
      s = fresh();
      queue.length = 0;
      think('Reset to $250 paper money.');
      save();
    },
  };
}
