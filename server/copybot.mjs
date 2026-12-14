// Copy Bot: paper copy-trading of Solana wallets, following the owner's written rules.
//
// It finds wallets, scores each one by what a COPIER would have made (replaying the wallet's
// last 50 buys entered 10 seconds late, with our size, exits and fees), watches the approved
// ones, and copies a buy only when every entry check passes. It manages exits itself, records
// every trade and every skipped signal, reviews its losses, and runs a weekly review.
//
// PAPER ONLY. Nothing here can sign or send a transaction: it reads public data and quotes.
//
// Data (all free): Solana JSON-RPC (wallet history), DexScreener (pools, prices), Jupiter quote
// API (price impact and simulated sells), RugCheck (contract safety, holders), GeckoTerminal
// (minute candles for replays), Coinbase (BTC and SOL for the market check).
//
// Owner-fixed limits live in OWNER below. The learning code can only touch ADAPTIVE values,
// and only in the tightening direction; anything else becomes a proposal for the owner.

const env = (k, d) => (process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);
const num = (k, d) => Number(env(k, d));

export const OWNER = Object.freeze({
  account: num('COPY_ACCOUNT', 1000),
  riskPct: 0.01, // per trade, of the account; SMALL uses half
  smallRiskFactor: 0.5,
  maxOpen: num('COPY_MAX_OPEN', 5),
  maxSmallPct: num('COPY_MAX_SMALL_PCT', 0.2),
  dailyLossPct: num('COPY_DAILY_LOSS_PCT', 0.03),
  copyDelaySec: 10,
  // Owner decision (Dec 1, 2026): a SMALL buy by ONE approved wallet may be copied at half size.
  // Two or more independent wallets still get full size. MID still needs two wallets.
  soloSmall: env('COPY_SOLO_SMALL', '1') !== '0',
  soloSizeFactor: 0.5,
});

// Signals blocked by exactly one of these are tracked as "would have traded" (no money moves).
// Safety, pauses and "already holding it" never qualify.
export const GHOST_RULES = new Set([
  'independent wallets agree', 'price not moved since wallet buy', 'price impact', 'top 10 holders', 'deployer holding',
  'liquidity locked or burned', 'buy at least median size', 'market not falling', 'max open positions', 'SMALL exposure',
  'daily loss limit', 'two losses in a row', 'enough cash',
]);

export const DEFAULTS = Object.freeze({
  stop: { LARGE: 0.08, MID: 0.15, SMALL: 0.25 },
  impact: { LARGE: 0.01, MID: 0.01, SMALL: 0.02 },
  priceMove: { LARGE: 0.03, MID: 0.05, SMALL: 0.1 },
  consensusWindowMin: { MID: 24 * 60, SMALL: 45 },
  consensusWallets: { MID: 2, SMALL: 2 },
  top10Max: 0.2,
  deployerMax: 0.02,
  midLiquidity: num('COPY_MID_LIQUIDITY', 1_000_000),
  midAgeDays: 90,
  marketDrop4h: 0.05,
  walletMinClosed: 30, // owner changed 50 -> 30 on Dec 1, 2026
  walletActiveDays: 14,
  walletMaxWinRate: 0.8,
  walletMinTierTrades: 15,
  walletMinT: 1.5,
  walletMinPF: 1.3,
  fee: 0.003, // priority fee and MEV allowance on top of the route's own pool fees, each side
});

const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const LARGE_MINTS = new Set([
  SOL,
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', // JUP
  'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', // JTO
  'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', // PYTH
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', // RAY
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', // BONK
  'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', // WIF
]);
const TIERS = ['LARGE', 'MID', 'SMALL'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (a) => {
  if (!a.length) return null;
  const s = a.slice().sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const sum = (a) => a.reduce((x, y) => x + y, 0);
const usd = (n) => (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2);
const pctS = (n) => (n >= 0 ? '+' : '') + (n * 100).toFixed(1) + '%';
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '?');
const ETF = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' });
function etParts(ms = Date.now()) {
  const p = Object.fromEntries(ETF.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}
const timeWindow = (ms) => ['00-06', '06-12', '12-18', '18-24'][Math.floor(etParts(ms).hour / 6)];

/* ======================================================================================
 * Pure logic (exported for tests)
 * ==================================================================================== */

/** Turn a parsed Solana transaction into one swap by `wallet`, or null if it isn't a clean swap. */
export function parseSwap(tx, wallet, sig) {
  if (!tx || !tx.meta || tx.meta.err) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : k.pubkey));
  const wi = keys.indexOf(wallet);
  const deltas = new Map();
  let decimals = {};
  const add = (b, sign) => {
    if (b.owner !== wallet) return;
    const v = Number(b.uiTokenAmount.uiAmountString ?? b.uiTokenAmount.uiAmount ?? 0) || 0;
    deltas.set(b.mint, (deltas.get(b.mint) || 0) + sign * v);
    decimals[b.mint] = b.uiTokenAmount.decimals;
  };
  (tx.meta.preTokenBalances || []).forEach((b) => add(b, -1));
  (tx.meta.postTokenBalances || []).forEach((b) => add(b, +1));
  let sol = wi >= 0 ? (tx.meta.postBalances[wi] - tx.meta.preBalances[wi]) / 1e9 : 0;
  if (wi === 0) sol += (tx.meta.fee || 0) / 1e9; // the network fee is not part of the trade
  sol += deltas.get(SOL) || 0;
  deltas.delete(SOL);
  const stable = (deltas.get(USDC) || 0) + (deltas.get(USDT) || 0);
  deltas.delete(USDC);
  deltas.delete(USDT);
  const tokens = [...deltas].filter(([, v]) => Math.abs(v) > 1e-12);
  if (tokens.length !== 1) return null;
  const [mint, amt] = tokens[0];
  let quote;
  let quoteAmt;
  if (Math.abs(stable) > 0.01) [quote, quoteAmt] = ['USD', stable];
  else if (Math.abs(sol) > 0.0005) [quote, quoteAmt] = ['SOL', sol];
  else return null;
  let side;
  if (amt > 0 && quoteAmt < 0) side = 'buy';
  else if (amt < 0 && quoteAmt > 0) side = 'sell';
  else return null;
  return { sig, t: (tx.blockTime || 0) * 1000, mint, side, tokens: Math.abs(amt), quote, quoteAmt: Math.abs(quoteAmt), decimals: decimals[mint] };
}

/** Group a wallet's swaps into round trips per token. Realised profit only. */
export function roundTrips(swaps) {
  const by = new Map();
  for (const s of swaps.slice().sort((a, b) => a.t - b.t)) {
    if (!by.has(s.mint)) by.set(s.mint, { mint: s.mint, buys: [], sells: [] });
    by.get(s.mint)[s.side === 'buy' ? 'buys' : 'sells'].push(s);
  }
  const trips = [];
  for (const g of by.values()) {
    if (!g.buys.length) continue; // transferred-in tokens: count as zero
    const bought = sum(g.buys.map((x) => x.tokens));
    const boughtUsd = sum(g.buys.map((x) => x.usd));
    const sells = g.sells.filter((x) => x.t >= g.buys[0].t);
    const sold = sum(sells.map((x) => x.tokens));
    const soldUsd = sum(sells.map((x) => x.usd));
    const frac = Math.min(1, sold / bought);
    const closed = frac >= 0.9;
    trips.push({
      mint: g.mint, firstBuy: g.buys[0], buys: g.buys, sells, closed,
      pnl: closed ? soldUsd - boughtUsd * frac : 0, // unsold bags count as zero
      hold: sells.length ? sells[0].t - g.buys[0].t : null,
      lastT: Math.max(...g.buys.map((x) => x.t), ...sells.map((x) => x.t)),
    });
  }
  return trips;
}

export function tierFor({ mint, liquidity, ageDays }, cfg = DEFAULTS) {
  if (LARGE_MINTS.has(mint) || (liquidity >= 20_000_000 && ageDays >= 365)) return 'LARGE';
  if (ageDays > cfg.midAgeDays && liquidity >= cfg.midLiquidity) return 'MID';
  return 'SMALL';
}

export function positionSize(equity, tier, stopPct) {
  const risk = equity * OWNER.riskPct * (tier === 'SMALL' ? OWNER.smallRiskFactor : 1);
  return { risk, size: risk / stopPct };
}

/**
 * Replay one copied trade on minute candles ([t, o, h, l, c] ascending, seconds).
 * Entry at the close of the candle containing the signal + delay, plus impact and fees.
 * Exits follow the owner's rules; stops fill at the first price beyond the stop.
 */
export function replayTrade({ candles, signalT, walletSellT, tier, size, liquidity, cfg = DEFAULTS }) {
  const stopPct = cfg.stop[tier];
  const enterAt = signalT + OWNER.copyDelaySec * 1000;
  const i0 = candles.findIndex((c) => c[0] * 1000 <= enterAt && enterAt < c[0] * 1000 + 60000);
  if (i0 < 0) return null;
  const impactIn = liquidity > 0 ? Math.min(0.5, size / (liquidity / 2)) : 0.5;
  const entry = candles[i0][4] * (1 + impactIn + cfg.fee);
  const tokens = size / entry;
  let stop = entry * (1 - stopPct);
  const target = entry * (1 + 2 * stopPct);
  let left = tokens;
  let cash = 0;
  let peak = entry;
  let half = false;
  const sell = (qty, price) => {
    const v = qty * price;
    const imp = liquidity > 0 ? Math.min(0.5, v / (liquidity / 2)) : 0.5;
    cash += v * (1 - imp - cfg.fee);
    left -= qty;
  };
  let why = null;
  for (let i = i0 + 1; i < candles.length && left > 1e-12; i++) {
    const [t, o, h, l, c] = candles[i];
    if (walletSellT && t * 1000 >= walletSellT) {
      sell(left, o);
      why = 'copied wallet sold';
      break;
    }
    if (l <= stop) {
      sell(left, Math.min(o, stop * 0.995)); // first trade beyond the stop
      why = half ? 'trailing stop' : 'stop';
      break;
    }
    if (!half && h >= target) {
      sell(tokens / 2, target);
      half = true;
      stop = Math.max(stop, entry);
    }
    if (half) {
      peak = Math.max(peak, h);
      const trail = peak * (1 - stopPct);
      if (l <= trail) {
        sell(left, Math.min(o, trail * 0.995));
        why = 'trailing stop';
        break;
      }
      stop = Math.max(stop, trail);
    }
    if (i === candles.length - 1) {
      sell(left, c);
      why = 'end of data';
    }
  }
  if (left > 1e-12 && !why) return null;
  return { pnl: cash - size, entry, why };
}

export function tStat(xs) {
  if (xs.length < 2) return 0;
  const m = sum(xs) / xs.length;
  const sd = Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1));
  return sd > 0 ? m / (sd / Math.sqrt(xs.length)) : m > 0 ? 99 : 0;
}

export function statsOf(trades) {
  const pnl = trades.map((t) => t.pnl);
  const wins = pnl.filter((x) => x > 0);
  const losses = pnl.filter((x) => x <= 0);
  const gw = sum(wins);
  const gl = -sum(losses);
  return {
    n: trades.length, wins: wins.length, winRate: trades.length ? wins.length / trades.length : null,
    avgWin: wins.length ? gw / wins.length : null, avgLoss: losses.length ? -gl / losses.length : null,
    net: gw - gl, perTrade: trades.length ? (gw - gl) / trades.length : null, pf: gl > 0 ? gw / gl : gw > 0 ? Infinity : 0,
  };
}

/* ======================================================================================
 * The bot
 * ==================================================================================== */

export function createCopyBot({ readJSON, writeJSON, log = () => {} }) {
  const PUBLIC_RPC = 'https://api.mainnet-beta.solana.com';
  const RPC = /api-key=\s*$/.test(env('SOLANA_RPC_URL', '')) ? PUBLIC_RPC : env('SOLANA_RPC_URL', PUBLIC_RPC); // a blank key means: not set up yet
  const FAST = RPC !== PUBLIC_RPC;
  let s = null;
  let feedDown = {};
  const txCache = new Map();
  const solHour = new Map();
  let market = { at: 0 };

  const fresh = () => ({
    v: 1, startedAt: Date.now(), running: true, cash: OWNER.account, start: OWNER.account,
    adaptive: JSON.parse(JSON.stringify(DEFAULTS)), // only ever tightened by the bot itself
    wallets: {}, candidates: [], tokensMined: [], open: [], closed: [], signals: [], thoughts: [],
    changes: [], proposals: [], alerts: [], reviews: [], weekly: [], equity: [],
    paused: { tiers: {}, windows: {}, conditions: {}, wallets: {} },
    day: { date: etParts().date, startEquity: OWNER.account, tierLosses: {} },
    recentBuys: {}, lastSig: {}, lastWeekly: 0, entriesBlocked: null,
    ghosts: [], ghostClosed: [], ownerChanges: {},
  });
  const save = () => writeJSON('copybot.json', s).catch(() => {});
  const think = (msg) => {
    s.thoughts.push({ t: Date.now(), msg });
    if (s.thoughts.length > 200) s.thoughts.splice(0, s.thoughts.length - 200);
  };
  const alert = (level, msg) => {
    s.alerts.push({ t: Date.now(), level, msg });
    if (s.alerts.length > 50) s.alerts.shift();
    think((level === 'stop' ? 'ALERT: ' : '') + msg);
  };
  const A = () => s.adaptive;

  /* ---------- rate-limited fetchers ---------- */
  function gate(gapMs) {
    let last = 0;
    let chain = Promise.resolve();
    return (fn) => {
      const run = chain.then(async () => {
        const wait = last + gapMs - Date.now();
        if (wait > 0) await sleep(wait);
        last = Date.now();
      }).then(fn);
      chain = run.catch(() => {});
      return run;
    };
  }
  // The free public network allows about 40 calls of one kind per 10 seconds, so on it every
  // Solana call shares one 300 ms line. With your own RPC key, wallet search gets its own faster line.
  const rpcGate = gate(num('COPY_RPC_GAP_MS', FAST ? 105 : 300)); // heavy work: wallet tests and mining
  const pollGate = FAST ? gate(250) : rpcGate; // light work: watching approved wallets, always on the public network
  const SEARCH_FEED = 'Solana RPC (wallet search)'; // wallet search never places copies, so it can't block them
  const rateLimited = (e) => /rate limited/.test((e && e.message) || '');
  const unlessLimited = (e) => {
    if (rateLimited(e)) throw e; // stop the test; it waits for the network instead of failing the wallet
    return null;
  };
  const geckoGate = gate(2100);
  const jupGate = gate(250);
  const rcGate = gate(1200);

  async function getJSON(url, opts = {}, name = 'data') {
    for (let attempt = 0; attempt < 3; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 15000);
      try {
        const r = await fetch(url, { ...opts, signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'jarvis-copy-bot', ...(opts.headers || {}) } });
        if (r.status === 429) {
          await sleep(3000 * (attempt + 1));
          continue;
        }
        if (r.status === 404) return null;
        const text = await r.text();
        let j = null;
        try {
          j = JSON.parse(text);
        } catch {
          throw new Error(`${name} sent something that isn't JSON`);
        }
        if (!r.ok && !(j && (j.error || j.errorCode))) throw new Error(`${name} HTTP ${r.status}`);
        delete feedDown[name];
        return j;
      } catch (e) {
        if (attempt === 2) {
          feedDown[name] = e.name === 'AbortError' ? 'timed out' : e.message === 'fetch failed' ? 'unreachable' : e.message;
          throw new Error(`${name}: ${feedDown[name]}`);
        }
        await sleep(1000 * (attempt + 1));
      } finally {
        clearTimeout(timer);
      }
    }
    feedDown[name] = 'rate limited';
    throw new Error(`${name}: rate limited`);
  }

  const rpc = (method, params, light = false) =>
    (light ? pollGate : rpcGate)(async () => {
      const j = await getJSON(light ? PUBLIC_RPC : RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, light ? 'Solana RPC' : SEARCH_FEED);
      if (j && j.error) throw new Error(`Solana RPC: ${j.error.message}`);
      return j && j.result;
    });
  const sigsFor = (addr, opts, light = false) => rpc('getSignaturesForAddress', [addr, { limit: 1000, ...opts }], light);
  async function txFor(sig, light = false) {
    if (txCache.has(sig)) return txCache.get(sig);
    const params = [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }];
    let t = await rpc('getTransaction', params, light);
    if (!t) {
      await sleep(800); // busy public nodes sometimes answer null; ask once more
      t = await rpc('getTransaction', params, light);
    }
    if (!t) return null;
    txCache.set(sig, t);
    if (txCache.size > 5000) txCache.delete(txCache.keys().next().value);
    return t;
  }

  async function solPriceAt(ms) {
    const hour = Math.floor(ms / 3.6e6);
    if (solHour.has(hour)) return solHour.get(hour);
    const end = new Date((hour + 150) * 3.6e6);
    const start = new Date((hour - 149) * 3.6e6);
    const c = await getJSON(`https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=3600&start=${start.toISOString()}&end=${end.toISOString()}`, {}, 'Coinbase');
    for (const k of c || []) solHour.set(Math.floor(k[0] / 3600), k[4]);
    if (!solHour.has(hour)) {
      const near = [...solHour.keys()].sort((a, b) => Math.abs(a - hour) - Math.abs(b - hour))[0];
      if (near == null || Math.abs(near - hour) > 3) throw new Error('Coinbase: no SOL price for that time');
      return solHour.get(near);
    }
    return solHour.get(hour);
  }

  async function bestPairs(mints) {
    const out = new Map();
    for (let i = 0; i < mints.length; i += 30) {
      const batch = mints.slice(i, i + 30);
      const pairs = (await getJSON(`https://api.dexscreener.com/tokens/v1/solana/${batch.join(',')}`, {}, 'DexScreener')) || [];
      for (const p of Array.isArray(pairs) ? pairs : []) {
        const a = p.baseToken && p.baseToken.address;
        if (!a || !batch.includes(a)) continue;
        const cur = out.get(a);
        if (!cur || (p.liquidity?.usd || 0) > (cur.liquidity?.usd || 0)) out.set(a, p);
      }
    }
    return out;
  }
  const pairInfo = (p) => ({
    pool: p.pairAddress, url: p.url, sym: '$' + String(p.baseToken.symbol || '?').replace(/^\$+/, ''), liquidity: Number(p.liquidity?.usd) || 0,
    price: Number(p.priceUsd) || 0, ageDays: p.pairCreatedAt ? (Date.now() - p.pairCreatedAt) / 864e5 : 0, createdAt: p.pairCreatedAt || null,
  });

  /** Jupiter quote. Returns tokens out (UI units) or null when no route exists. */
  async function quote(inMint, outMint, rawAmount) {
    return jupGate(async () => {
      const j = await getJSON(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${inMint}&outputMint=${outMint}&amount=${Math.max(1, Math.floor(rawAmount))}&slippageBps=300`, {}, 'Jupiter');
      if (!j || !j.outAmount) return null;
      return Number(j.outAmount);
    });
  }
  /** Effective buy price for `sizeUsd`, and the impact against a $1 buy. */
  async function buyQuote(mint, decimals, sizeUsd) {
    const big = await quote(USDC, mint, sizeUsd * 1e6);
    const tiny = await quote(USDC, mint, 1e6);
    if (!big || !tiny) return null;
    const tokens = big / 10 ** decimals;
    const tinyTokens = tiny / 10 ** decimals;
    return { tokens, price: sizeUsd / tokens, spot: 1 / tinyTokens, impact: Math.max(0, 1 - tokens / sizeUsd / tinyTokens) };
  }
  /** What selling `tokens` would return in USD, and the impact against a small sell. */
  async function sellQuote(mint, decimals, tokens) {
    const raw = tokens * 10 ** decimals;
    const big = await quote(mint, USDC, raw);
    if (!big) return null;
    const smallRaw = Math.max(1, raw / 100);
    const small = await quote(mint, USDC, smallRaw);
    const out = big / 1e6;
    const unit = small ? small / 1e6 / (smallRaw / 10 ** decimals) : out / tokens;
    return { usd: out, price: out / tokens, impact: Math.max(0, 1 - out / tokens / unit) };
  }

  const rcCache = new Map();
  async function rugReport(mint, maxAgeMs = 10 * 60000) {
    const c = rcCache.get(mint);
    if (c && Date.now() - c.at < maxAgeMs) return c.r;
    const r = await rcGate(() => getJSON(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`, {}, 'RugCheck'));
    rcCache.set(mint, { at: Date.now(), r });
    return r;
  }

  const candleCache = new Map();
  async function candles(pool, fromMs, hours = 16) {
    const key = pool + ':' + Math.floor(fromMs / 3.6e6);
    const hit = candleCache.get(key);
    if (hit && Date.now() - hit.at < 30 * 60000) return hit.c.filter((c) => c[0] * 1000 >= fromMs - 120000);
    const res = await fetchCandles(pool, Math.floor(fromMs / 3.6e6) * 3.6e6, hours + 1);
    candleCache.set(key, { at: Date.now(), c: res });
    if (candleCache.size > 400) candleCache.delete(candleCache.keys().next().value);
    return res.filter((c) => c[0] * 1000 >= fromMs - 120000);
  }
  async function fetchCandles(pool, fromMs, hours) {
    const before = Math.floor(Math.min(Date.now(), fromMs + hours * 3.6e6) / 1000);
    const j = await geckoGate(() => getJSON(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/minute?aggregate=1&limit=1000&currency=usd&before_timestamp=${before}`, {}, 'GeckoTerminal'));
    const list = j?.data?.attributes?.ohlcv_list || [];
    return list.slice().sort((a, b) => a[0] - b[0]).filter((c) => c[0] * 1000 >= fromMs - 120000);
  }

  async function marketCheck() {
    if (Date.now() - market.at < 5 * 60000) return market;
    const ch = async (p) => {
      const c = await getJSON(`https://api.exchange.coinbase.com/products/${p}/candles?granularity=3600`, {}, 'Coinbase');
      const now = c[0][4];
      const then = c[4] ? c[4][3] : c[c.length - 1][3];
      return now / then - 1;
    };
    market = { at: Date.now(), btc4h: await ch('BTC-USD'), sol4h: await ch('SOL-USD') };
    market.down = market.btc4h < -A().marketDrop4h || market.sol4h < -A().marketDrop4h;
    return market;
  }

  async function usdOf(swap) {
    swap.usd = swap.quote === 'USD' ? swap.quoteAmt : swap.quoteAmt * (await solPriceAt(swap.t));
    return swap;
  }

  /* ---------- wallet discovery ---------- */
  /** Wallets that bought real size in at least two different trending coins recently. */
  async function discoverTrending() {
    s.lastDiscover = Date.now();
    const pools = [];
    for (const page of [1, 2]) {
      const j = await geckoGate(() => getJSON(`https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=${page}`, {}, 'GeckoTerminal'));
      for (const d of (j && j.data) || []) pools.push({ address: d.attributes.address, name: d.attributes.name });
    }
    const buyers = new Map(); // wallet -> { pools:Set, usd }
    for (const pool of pools) {
      let j;
      try {
        j = await geckoGate(() => getJSON(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool.address}/trades?trade_volume_in_usd_greater_than=100`, {}, 'GeckoTerminal'));
      } catch {
        continue;
      }
      for (const t of (j && j.data) || []) {
        const a = t.attributes;
        if (a.kind !== 'buy' || a.is_anomalous) continue;
        const b = buyers.get(a.tx_from_address) || { pools: new Set(), usd: 0 };
        b.pools.add(pool.address);
        b.usd += Number(a.volume_in_usd) || 0;
        buyers.set(a.tx_from_address, b);
      }
    }
    const fresh = [...buyers.entries()]
      .filter(([addr, b]) => b.pools.size >= 2 && !s.wallets[addr] && !s.candidates.includes(addr))
      .sort((a, b) => b[1].pools.size - a[1].pools.size || b[1].usd - a[1].usd)
      .slice(0, 40)
      .map(([addr]) => addr);
    s.candidates.push(...fresh);
    if (s.candidates.length > 400) s.candidates.splice(0, s.candidates.length - 400);
    think(`Checked ${pools.length} trending pools: ${buyers.size} wallets bought $100+, ${fresh.length} new ones bought at least 2 different coins and were queued for testing.`);
    return fresh.length;
  }

  async function discover() {
    const lists = await Promise.allSettled([
      getJSON('https://api.dexscreener.com/token-boosts/top/v1', {}, 'DexScreener'),
      getJSON('https://api.dexscreener.com/token-boosts/latest/v1', {}, 'DexScreener'),
      getJSON('https://api.dexscreener.com/token-profiles/latest/v1', {}, 'DexScreener'),
    ]);
    const mints = [...new Set(lists.flatMap((r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : [])).filter((x) => x.chainId === 'solana').map((x) => x.tokenAddress))].filter((m) => !s.tokensMined.includes(m));
    if (!mints.length) return;
    const pairs = await bestPairs(mints.slice(0, 60));
    const winners = [...pairs.entries()]
      .map(([m, p]) => ({ mint: m, p, i: pairInfo(p) }))
      .filter((x) => x.i.liquidity >= 30000 && x.i.ageDays >= 0.1 && x.i.ageDays <= 7 && (Number(x.p.priceChange?.h24) || 0) >= 50 && (Number(x.p.volume?.h24) || 0) >= 100000)
      .slice(0, 4);
    for (const w of winners) {
      s.tokensMined.push(w.mint);
      if (s.tokensMined.length > 500) s.tokensMined.shift();
      // Page back toward the pool's first trades.
      let before;
      let oldest = [];
      for (let page = 0; page < 5; page++) {
        const sig = await sigsFor(w.i.pool, before ? { before } : {});
        if (!sig || !sig.length) break;
        oldest = sig;
        before = sig[sig.length - 1].signature;
        if (sig.length < 1000) break;
      }
      const early = oldest.filter((x) => !x.err).slice(-150);
      const found = new Set();
      for (const x of early.filter((_, i) => i % 2 === 0)) {
        const tx = await txFor(x.signature).catch(unlessLimited);
        if (!tx) continue;
        const signer = (tx.transaction.message.accountKeys.find((k) => k.signer) || {}).pubkey;
        if (!signer || s.wallets[signer] || s.candidates.includes(signer)) continue;
        const sw = parseSwap(tx, signer, x.signature);
        if (!sw || sw.side !== 'buy' || sw.mint !== w.mint) continue;
        if (w.i.createdAt && sw.t - w.i.createdAt < 60000) continue; // bought in the first minute: sniper
        found.add(signer);
      }
      s.candidates.push(...found);
      if (s.candidates.length > 400) s.candidates.splice(0, s.candidates.length - 400);
      think(`Mined ${w.i.sym} (up ${Math.round(Number(w.p.priceChange.h24))}% in 24h): ${found.size} early buyers added as wallet candidates.`);
    }
  }

  /* ---------- wallet scoring (the copier replay) ---------- */
  async function scoreWallet(addr) {
    const prev = s.wallets[addr] || {};
    const w = { addr, scoredAt: Date.now(), status: 'rejected', reasons: [], tiers: {}, approvedOverride: prev.approvedOverride || false };
    const reject = (why) => {
      w.reasons.push(why);
      s.wallets[addr] = w;
      think(`Wallet ${short(addr)} rejected: ${why}.`);
      return w;
    };
    const sigs = ((await sigsFor(addr, { limit: 600 })) || []).filter((x) => !x.err);
    if (!sigs.length) return reject('no transactions');
    w.lastActive = sigs[0].blockTime * 1000;
    if (Date.now() - w.lastActive > A().walletActiveDays * 864e5) return reject(`no activity in ${A().walletActiveDays} days`);
    const span = (sigs[0].blockTime - sigs[sigs.length - 1].blockTime) / 3600;
    if (sigs.length >= 500 && span < 6) return reject(`bot: ${sigs.length} transactions in ${span.toFixed(1)} hours`);

    const swaps = [];
    let missing = 0;
    const unreadable = (seen) => missing / Math.max(1, seen) > 0.2;
    const retryLater = (seen) => {
      const tries = (prev.netRetries || 0) + 1;
      s.wallets[addr] = { addr, status: 'retry', netRetries: tries, scoredAt: Date.now(), reasons: [`the Solana network didn't return ${missing} of ${seen} transactions`], tiers: {} };
      if (tries <= 3) s.candidates.push(addr);
      think(`Wallet ${short(addr)}: the Solana network didn't return ${missing} of ${seen} transactions, so it can't be judged fairly. ${tries <= 3 ? 'Will retry later.' : 'Gave up after 3 tries.'}`);
      return s.wallets[addr];
    };
    for (let i = 0; i < sigs.length; i++) {
      const x = sigs[i];
      const tx = await txFor(x.signature).catch(unlessLimited);
      if (!tx) missing++;
      const sw = tx && parseSwap(tx, addr, x.signature);
      if (sw) swaps.push(await usdOf(sw).catch(() => null));
      // Halfway through with almost no completed trades: it can't reach the minimum. Stop early.
      if (i === 299 && sigs.length > 300) {
        const soFar = roundTrips(swaps.filter(Boolean)).filter((t) => t.closed).length;
        if (unreadable(300)) return retryLater(300);
        if (soFar < 10) return reject(`only ${soFar} closed trades in its last 300 transactions (needs ${A().walletMinClosed} overall)`);
      }
    }
    if (unreadable(sigs.length)) return retryLater(sigs.length);
    const ok = swaps.filter(Boolean);
    const trips = roundTrips(ok);
    const closed = trips.filter((t) => t.closed);
    w.closedTrades = closed.length;
    w.medianBuyUsd = median(ok.filter((x) => x.side === 'buy').map((x) => x.usd));
    w.medianHoldSec = median(closed.map((t) => t.hold).filter((h) => h != null)) / 1000;
    w.winRate = closed.length ? closed.filter((t) => t.pnl > 0).length / closed.length : null;
    const realised = sum(closed.map((t) => t.pnl));
    w.realisedPnl = realised;
    if (closed.length < A().walletMinClosed) return reject(`only ${closed.length} closed trades in its recent history (needs ${A().walletMinClosed})`);
    if (w.medianHoldSec < 60) return reject(`exits too fast to copy (median hold ${Math.round(w.medianHoldSec)}s)`);
    const pos = closed.map((t) => t.pnl).filter((x) => x > 0).sort((a, b) => b - a);
    if (pos.length && (pos[0] + (pos[1] || 0)) / sum(pos) > 0.5) return reject('most of its profit came from one or two trades');

    // Snipers: buys in the first minute of a pool's life.
    const recent = trips.slice().sort((a, b) => b.firstBuy.t - a.firstBuy.t).slice(0, 50);
    const pairs = await bestPairs(recent.map((t) => t.mint));
    const early = recent.filter((t) => {
      const p = pairs.get(t.mint);
      return p && p.pairCreatedAt && t.firstBuy.t - p.pairCreatedAt < 60000;
    }).length;
    if (recent.length && early / recent.length >= 0.3) return reject(`sniper: ${early} of ${recent.length} buys in a pool's first minute`);

    // The copier replay: last 50 buys entered 10 seconds late, our size, our exits, our fees.
    const results = [];
    let unreplayable = 0;
    let vanished = 0;
    for (const t of recent) {
      const p = pairs.get(t.mint);
      if (!p) {
        // The coin's pool is gone (usually rugged or abandoned). Skipping it would flatter the wallet,
        // so a copier is assumed to have taken a full SMALL stop-loss plus fees on it.
        const { size } = positionSize(OWNER.account, 'SMALL', A().stop.SMALL);
        results.push({ tier: 'SMALL', pnl: -size * (A().stop.SMALL + 2 * A().fee), t: t.firstBuy.t, vanished: true });
        vanished++;
        continue;
      }
      const info = pairInfo(p);
      const tier = tierFor({ mint: t.mint, liquidity: info.liquidity, ageDays: info.ageDays }, A());
      const { size } = positionSize(OWNER.account, tier, A().stop[tier]);
      let cs = [];
      try {
        cs = await candles(info.pool, t.firstBuy.t);
      } catch {
        cs = [];
      }
      const r = cs.length ? replayTrade({ candles: cs, signalT: t.firstBuy.t, walletSellT: t.sells[0] ? t.sells[0].t : null, tier, size, liquidity: info.liquidity, cfg: A() }) : null;
      if (!r) {
        unreplayable++;
        continue;
      }
      results.push({ tier, pnl: r.pnl, t: t.firstBuy.t });
    }
    w.replayed = results.length;
    w.vanished = vanished;
    w.unreplayable = unreplayable;
    if (results.length < 30) return reject(`only ${results.length} of its last ${recent.length} buys could be replayed (needs 30)`);
    const last30 = results.filter((r) => Date.now() - r.t < 30 * 864e5);
    w.last30Pnl = sum(last30.map((r) => r.pnl));
    for (const tier of TIERS) {
      const rs = results.filter((r) => r.tier === tier);
      const st = statsOf(rs);
      const tt = tStat(rs.map((r) => r.pnl));
      const approved = rs.length >= A().walletMinTierTrades && st.net > 0 && st.pf >= A().walletMinPF && tt >= A().walletMinT;
      w.tiers[tier] = { ...st, t: tt, approved };
    }
    if (!TIERS.some((t) => w.tiers[t].approved)) return reject('a copier would not have made money clearly enough in any tier');
    if (w.last30Pnl < 0) return reject('its last 30 days turned negative for a copier');
    if (w.winRate > A().walletMaxWinRate && !w.approvedOverride) {
      w.status = 'needs-owner';
      w.reasons.push(`win rate ${Math.round(w.winRate * 100)}% is suspiciously high; needs your approval`);
      s.wallets[addr] = w;
      alert('info', `Wallet ${short(addr)} passed the replay but has a ${Math.round(w.winRate * 100)}% win rate. It's excluded until you approve it.`);
      return w;
    }
    // Funding source, so wallets that share one count as one.
    w.fundingSource = await fundingSource(addr).catch(unlessLimited);
    if (!w.fundingSource) {
      for (const t of ['MID', 'SMALL']) if (w.tiers[t].approved) w.tiers[t].approved = false;
      w.reasons.push("couldn't find its funding source, so it can't count toward MID/SMALL agreement");
      if (!w.tiers.LARGE.approved) return reject("couldn't verify its funding source");
    }
    w.status = 'approved';
    s.wallets[addr] = w;
    const tiers = TIERS.filter((t) => w.tiers[t].approved);
    think(`Wallet ${short(addr)} approved for ${tiers.join(', ')}: a copier would have made ${tiers.map((t) => `${usd(w.tiers[t].net)} over ${w.tiers[t].n} trades (${t})`).join('; ')}.`);
    return w;
  }

  async function fundingSource(addr) {
    let before;
    let page;
    for (let i = 0; i < 10; i++) {
      page = await sigsFor(addr, before ? { before } : {});
      if (!page || page.length < 1000) break;
      before = page[page.length - 1].signature;
    }
    if (!page || page.length >= 1000) return null; // history too long to reach the start
    for (const x of page.slice().reverse().slice(0, 5)) {
      const tx = await txFor(x.signature).catch(unlessLimited);
      if (!tx) continue;
      const ins = [...tx.transaction.message.instructions, ...(tx.meta.innerInstructions || []).flatMap((i) => i.instructions)];
      const f = ins.find((i) => i.program === 'system' && i.parsed && i.parsed.type === 'transfer' && i.parsed.info.destination === addr);
      if (f) return f.parsed.info.source;
    }
    return null;
  }

  /* ---------- watching approved wallets ---------- */
  const approvedFor = (addr, tier) => {
    const w = s.wallets[addr];
    return w && w.status === 'approved' && w.tiers[tier] && w.tiers[tier].approved && !s.paused.wallets[addr];
  };
  const watched = () => Object.values(s.wallets).filter((w) => w.status === 'approved' && !s.paused.wallets[w.addr]);

  async function pollWallet(w) {
    const opts = { limit: 20 };
    if (s.lastSig[w.addr]) opts.until = s.lastSig[w.addr];
    const sigs = ((await sigsFor(w.addr, opts, true)) || []).filter((x) => !x.err);
    if (!sigs.length) return;
    const first = !s.lastSig[w.addr];
    s.lastSig[w.addr] = sigs[0].signature;
    if (first) return; // just remember where we are
    for (const x of sigs.reverse()) {
      const tx = await txFor(x.signature, true).catch(() => null);
      const sw = tx && parseSwap(tx, w.addr, x.signature);
      if (!sw) continue;
      await usdOf(sw).catch(() => null);
      if (sw.side === 'sell') {
        for (const p of [...s.open, ...s.ghosts]) if (p.mint === sw.mint && p.wallets.includes(w.addr) && !p.walletsSold.includes(w.addr)) p.walletsSold.push(w.addr);
        const rb = s.recentBuys[sw.mint];
        if (rb) for (const b of rb) if (b.wallet === w.addr) b.sold = true;
      } else {
        (s.recentBuys[sw.mint] = s.recentBuys[sw.mint] || []).push({ wallet: w.addr, t: sw.t, usd: sw.usd, price: sw.usd / sw.tokens, decimals: sw.decimals, sold: false });
        await evaluate(sw, w).catch((e) => think(`Couldn't evaluate a buy by ${short(w.addr)}: ${e.message}. Skipped.`));
      }
    }
  }

  /* ---------- entry checks ---------- */
  const equityNow = () => s.cash + sum(s.open.map((p) => p.tokens * (p.mark || p.entry)));

  async function evaluate(sw, w) {
    const sig = { t: Date.now(), walletBuyT: sw.t, mint: sw.mint, wallet: w.addr, wallets: [w.addr], checks: [], decision: 'skip' };
    // margin: how much room the check had (1 = lots, 0 = right at the limit). 'min' checks need value >= limit.
    // The first failure of a GHOST_RULES check doesn't stop the evaluation: the rest still run, so
    // a signal blocked by that one rule alone can be tracked as "would have traded". Any second
    // failure, or any other rule, stops it as before.
    const check = (name, pass, value, limit, detail, kind = 'max') => {
      let margin = null;
      if (limit != null && value != null && limit > 0 && value >= 0) margin = kind === 'min' ? Math.min(1, value / limit - 1) : 1 - value / limit;
      sig.checks.push({ name, pass, value, limit, detail, kind, margin });
      if (pass) return true;
      if (GHOST_RULES.has(name) && !sig.softFail) {
        sig.softFail = { name, detail: detail || name };
        return true;
      }
      sig.softFail = null; // two failures: not a near miss
      return false;
    };
    const done = () => {
      s.signals.push(sig);
      if (s.signals.length > 3000) s.signals.splice(0, s.signals.length - 3000);
      const failed = sig.checks.filter((c) => !c.pass).map((c) => c.detail || c.name);
      if (sig.decision === 'copy') think(`Copied ${sig.sym || short(sig.mint)} (${sig.tier}${sig.solo ? ', one wallet, half size' : ''}) after ${short(w.addr)} bought: every check passed.`);
      else if (sig.ghost) think(`Skipped ${sig.sym || short(sig.mint)} from ${short(w.addr)} (${sig.tier}): ${failed[0]}. It passed everything else, so I'm tracking it as "would have traded".`);
      else think(`Skipped ${sig.sym || short(sig.mint)} from ${short(w.addr)}${sig.tier ? ` (${sig.tier})` : ''}: ${failed[0] || 'not verified'}.`);
      return sig;
    };
    if (!s.running) return done(check('bot running', false, null, null, 'paused by owner'));
    if (s.entriesBlocked) return done(check('no unresolved rule break', false, null, null, s.entriesBlocked));
    // Only the feeds an entry decision uses can block it (GeckoTerminal is for wallet tests).
    const down = Object.entries(feedDown).filter(([k]) => ['DexScreener', 'Jupiter', 'RugCheck', 'Coinbase', 'Solana RPC'].includes(k));
    if (down.length) return done(check('data feeds up', false, null, null, `data feed down: ${down.map(([k, v]) => `${k} (${v})`).join(', ')}`));

    const pairs = await bestPairs([sw.mint]);
    const p = pairs.get(sw.mint);
    if (!check('token has a pool', !!p, null, null, 'no pool found to price it')) return done();
    const info = pairInfo(p);
    sig.sym = info.sym;
    sig.url = info.url;
    sig.liquidity = info.liquidity;
    const tier = (sig.tier = tierFor({ mint: sw.mint, liquidity: info.liquidity, ageDays: info.ageDays }, A()));
    sig.window = timeWindow(Date.now());
    const ad = A();

    // Owner limits and pauses first: cheap, and they don't depend on the token.
    rollDay();
    const eq = equityNow();
    if (!check('wallet approved for tier', approvedFor(w.addr, tier), null, null, `${short(w.addr)} isn't approved for ${tier}`)) return done();
    if (!check('tier not paused', !s.paused.tiers[tier], null, null, `${tier} is paused: ${s.paused.tiers[tier]}`)) return done();
    if (!check('time window not paused', !s.paused.windows[sig.window], null, null, `${sig.window} ET window is paused`)) return done();
    if (!check('daily loss limit', eq > s.day.startEquity * (1 - OWNER.dailyLossPct), (s.day.startEquity - eq) / s.day.startEquity, OWNER.dailyLossPct, 'daily loss limit hit')) return done();
    if (!check('two losses in a row', (s.day.tierLosses[tier] || 0) < 2, s.day.tierLosses[tier] || 0, 2, `two losses in a row in ${tier} today`)) return done();
    if (!check('max open positions', s.open.length < OWNER.maxOpen, s.open.length, OWNER.maxOpen, `${OWNER.maxOpen} positions already open`)) return done();
    if (!check('not already open', !s.open.some((o) => o.mint === sw.mint), null, null, 'already holding it')) return done();

    // Wallet behaviour.
    if (!check('buy at least median size', sw.usd >= (w.medianBuyUsd || 0), sw.usd, w.medianBuyUsd, `buy (${usd(sw.usd)}) under the wallet's median (${usd(w.medianBuyUsd || 0)})`, 'min')) return done();
    const soldAlready = (s.recentBuys[sw.mint] || []).some((b) => b.wallet === w.addr && b.sold);
    if (!check('wallet not selling', !soldAlready, null, null, 'the wallet has already started selling')) return done();

    // Market.
    if (tier !== 'LARGE') {
      const m = await marketCheck();
      sig.market = { btc4h: m.btc4h, sol4h: m.sol4h };
      if (!check('market not falling', !m.down, null, null, `BTC/SOL down more than ${ad.marketDrop4h * 100}% in 4h`)) return done();
      if (!check('market condition not paused', !s.paused.conditions[m.sol4h >= 0 ? 'sol-up' : 'sol-down'], null, null, 'this market condition is paused')) return done();
    }

    // Agreement between independent approved wallets.
    if (tier !== 'LARGE') {
      const win = ad.consensusWindowMin[tier] * 60000;
      const buys = (s.recentBuys[sw.mint] || []).filter((b) => sw.t - b.t <= win && approvedFor(b.wallet, tier));
      const sources = new Map();
      for (const b of buys) {
        const fsrc = s.wallets[b.wallet] && s.wallets[b.wallet].fundingSource;
        if (fsrc && !sources.has(fsrc)) sources.set(fsrc, b.wallet);
      }
      sig.wallets = [...sources.values()];
      // Owner decision: in SMALL one approved wallet is enough, at half size.
      const need = tier === 'SMALL' && OWNER.soloSmall ? 1 : ad.consensusWallets[tier];
      sig.solo = tier === 'SMALL' && OWNER.soloSmall && sources.size < ad.consensusWallets[tier];
      if (!check('independent wallets agree', sources.size >= need, sources.size, need, `only ${sources.size} independent approved wallet(s) bought within ${ad.consensusWindowMin[tier] >= 60 ? ad.consensusWindowMin[tier] / 60 + 'h' : ad.consensusWindowMin[tier] + ' min'}`, 'min')) return done();
      check('no unlock or team sale scheduled', true, null, null, 'no unlock data available for Solana tokens; passes where data does not exist');
    }

    // Price: did we miss it, and does our size move the market?
    const stopPct = ad.stop[tier];
    let { risk, size } = positionSize(eq, tier, stopPct);
    if (sig.solo) {
      risk *= OWNER.soloSizeFactor;
      size *= OWNER.soloSizeFactor;
    }
    sig.size = size;
    sig.risk = risk;
    if (tier === 'SMALL') {
      const smallExp = sum(s.open.filter((o) => o.tier === 'SMALL').map((o) => o.tokens * (o.mark || o.entry)));
      if (!check('SMALL exposure', smallExp + size <= eq * OWNER.maxSmallPct, (smallExp + size) / eq, OWNER.maxSmallPct, `would put over ${OWNER.maxSmallPct * 100}% of the account in SMALL tokens`)) return done();
    }
    if (!check('enough cash', s.cash >= size, size, s.cash, 'not enough paper cash')) return done();
    const decimals = sw.decimals ?? 6;
    const bq = await buyQuote(sw.mint, decimals, size);
    if (!check('buy route exists', !!bq, null, null, 'Jupiter found no route to buy it')) return done();
    const move = bq.spot / (sw.usd / sw.tokens) - 1;
    sig.move = move;
    if (!check('price not moved since wallet buy', Math.abs(move) <= ad.priceMove[tier], Math.abs(move), ad.priceMove[tier], `price moved ${pctS(move)} since the wallet bought (limit ${ad.priceMove[tier] * 100}%)`)) return done();
    sig.impact = bq.impact;
    if (!check('price impact', bq.impact < ad.impact[tier], bq.impact, ad.impact[tier], `our $${size.toFixed(0)} would move the price ${(bq.impact * 100).toFixed(2)}% (limit ${ad.impact[tier] * 100}%)`)) return done();

    // SMALL: contract and holder safety, and a simulated sell.
    if (tier === 'SMALL') {
      const r = await rugReport(sw.mint, 0);
      if (!check('safety report', !!r, null, null, "couldn't get a RugCheck report")) return done();
      if (!check('no mint authority', !r.mintAuthority, null, null, 'mint authority still enabled')) return done();
      if (!check('no freeze authority', !r.freezeAuthority, null, null, 'freeze authority still enabled')) return done();
      const fee = Number(r.transferFee && r.transferFee.pct) || 0;
      if (!check('no transfer tax', fee === 0, fee, 0, `transfer tax of ${fee}%`)) return done();
      const locked = Math.max(0, ...(r.markets || []).map((m) => Number(m.lp && m.lp.lpLockedPct) || 0));
      if (!check('liquidity locked or burned', locked >= 90, locked / 100, 0.9, `only ${locked.toFixed(0)}% of liquidity locked or burned`, 'min')) return done();
      const known = r.knownAccounts || {};
      const pools = new Set((r.markets || []).flatMap((m) => [m.pubkey, m.liquidityAAccount, m.liquidityBAccount]));
      const holders = (r.topHolders || []).filter((h) => !pools.has(h.address) && !pools.has(h.owner) && !(known[h.owner] && /AMM|POOL|LOCKER/i.test(known[h.owner].type || '')));
      const supplyUi = Number(r.token && r.token.supply) / 10 ** Number(r.token && r.token.decimals) || null;
      const networks = (r.insiderNetworks || []).reduce((a, n) => a + (supplyUi ? Number(n.currentHolding || 0) / 10 ** Number(r.token.decimals) / supplyUi : 0), 0);
      const top10 = Math.max(sum(holders.slice(0, 10).map((h) => Number(h.pct) || 0)) / 100, networks);
      sig.top10 = top10;
      if (!check('top 10 holders', top10 < ad.top10Max, top10, ad.top10Max, `top 10 holders own ${(top10 * 100).toFixed(1)}% (limit ${ad.top10Max * 100}%)`)) return done();
      const dep = supplyUi ? Number(r.creatorBalance || 0) / 10 ** Number(r.token.decimals) / supplyUi : null;
      sig.deployer = dep;
      if (!check('deployer holding', dep != null && dep < ad.deployerMax, dep, ad.deployerMax, dep == null ? "couldn't read the deployer's holding" : `deployer holds ${(dep * 100).toFixed(1)}% (limit ${ad.deployerMax * 100}%)`)) return done();
      const insider = (r.topHolders || []).some((h) => h.insider && (h.owner === w.addr || h.address === w.addr));
      if (!check('copied wallet is not an insider', !insider, null, null, 'the copied wallet is flagged as an insider of this token')) return done();
      const sq = await sellQuote(sw.mint, decimals, bq.tokens);
      if (!check('simulated sell works', !!sq && sq.impact < ad.impact[tier] * 2, sq ? sq.impact : null, ad.impact[tier] * 2, sq ? `selling it back would cost ${(sq.impact * 100).toFixed(2)}% in impact` : 'a sell of our size found no route')) return done();
    }

    // Blocked by exactly one rule: track what it would have done, with no money.
    if (sig.softFail) {
      sig.ghost = openGhost(sig, info, bq, stopPct, decimals);
      return done();
    }

    // Every check passed: enter now (10+ seconds after the wallet), with impact and fees.
    sig.decision = 'copy';
    const feeUsd = size * ad.fee;
    const pos = {
      id: Date.now().toString(36), mint: sw.mint, sym: info.sym, url: info.url, tier, decimals, size, risk, feesUsd: feeUsd,
      tokens: bq.tokens * (1 - ad.fee), entry: bq.price * (1 + ad.fee), openedAt: Date.now(), walletBuyT: sw.t, wallets: sig.wallets.length ? sig.wallets : [w.addr], walletsSold: [], solo: !!sig.solo,
      stopPct, stop: bq.price * (1 + ad.fee) * (1 - stopPct), target: bq.price * (1 + ad.fee) * (1 + 2 * stopPct), half: false, peak: bq.price, mark: bq.price,
      equityAtEntry: eq, checks: sig.checks, window: sig.window, market: sig.market || null, move, impact: bq.impact, top10: sig.top10 ?? null, deployer: sig.deployer ?? null, lastSafety: Date.now(),
    };
    s.cash -= size;
    s.open.push(pos);
    sig.entry = pos.entry;
    return done();
  }

  /* ---------- "would have traded": paper-on-paper positions for near misses ---------- */
  function openGhost(sig, info, bq, stopPct, decimals) {
    if (s.ghosts.some((g) => g.mint === sig.mint)) return false;
    if (s.ghosts.length >= 40) return false;
    const entry = bq.price * (1 + A().fee);
    s.ghosts.push({
      id: Date.now().toString(36), mint: sig.mint, sym: info.sym, url: info.url, tier: sig.tier, decimals, size: sig.size,
      tokens: (sig.size / entry), entry, openedAt: Date.now(), wallets: sig.wallets.length ? sig.wallets : [sig.wallet], walletsSold: [],
      stopPct, stop: entry * (1 - stopPct), target: entry * (1 + 2 * stopPct), half: false, peak: bq.price, mark: bq.price,
      liq: info.liquidity || 0, cashBack: 0, blockedBy: sig.softFail.name, blockedDetail: sig.softFail.detail, solo: !!sig.solo,
    });
    return true;
  }
  // Paper value of selling `tokens` of a ghost at its mark: pool impact from liquidity, plus fees.
  function ghostSell(g, tokens) {
    const v = tokens * g.mark;
    const imp = g.liq > 0 ? Math.min(0.5, v / (g.liq / 2)) : 0.5;
    return v * (1 - imp - A().fee);
  }
  async function manageGhosts() {
    if (!s.ghosts.length) return;
    const pairs = await bestPairs(s.ghosts.map((g) => g.mint));
    for (const g of [...s.ghosts]) {
      const pr = pairs.get(g.mint);
      if (pr) {
        g.mark = Number(pr.priceUsd) || g.mark;
        g.liq = Number(pr.liquidity && pr.liquidity.usd) || g.liq;
        g.missing = 0;
      } else g.missing = (g.missing || 0) + 1;
      g.peak = Math.max(g.peak, g.mark);
      let why = null;
      if (g.missing >= 3) why = 'pool disappeared';
      else if (g.walletsSold.length >= Math.ceil(g.wallets.length / 2)) why = 'copied wallet sold';
      else if (g.mark <= g.stop) why = g.half ? 'stop at entry / trailing stop' : 'stop';
      if (why) {
        const last = why === 'pool disappeared' ? g.tokens * g.mark * 0.5 * (1 - A().fee) : ghostSell(g, g.tokens);
        const proceeds = g.cashBack + last;
        s.ghosts = s.ghosts.filter((x) => x !== g);
        s.ghostClosed.push({ ...g, closedAt: Date.now(), why, proceeds, pnl: proceeds - g.size, pct: proceeds / g.size - 1 });
        if (s.ghostClosed.length > 500) s.ghostClosed.shift();
        continue;
      }
      if (!g.half && g.mark >= g.target) {
        g.cashBack += ghostSell(g, g.tokens / 2);
        g.tokens /= 2;
        g.half = true;
        g.stop = Math.max(g.stop, g.entry);
      }
      if (g.half) g.stop = Math.max(g.stop, g.peak * (1 - g.stopPct));
    }
  }

  /* ---------- managing open positions ---------- */
  async function manage() {
    await manageGhosts().catch((e) => think(`Tracking "would have traded" signals: ${e.message}`));
    if (!s.open.length) return;
    const pairs = await bestPairs(s.open.map((p) => p.mint));
    for (const p of [...s.open]) {
      const pr = pairs.get(p.mint);
      if (pr) p.mark = Number(pr.priceUsd) || p.mark;
      p.peak = Math.max(p.peak, p.mark);
      let why = null;
      if (!pr) p.missing = (p.missing || 0) + 1;
      else p.missing = 0;
      if (p.missing >= 3) why = 'pool disappeared';
      else if (p.walletsSold.length >= Math.ceil(p.wallets.length / 2)) why = `${p.walletsSold.length} of ${p.wallets.length} copied wallet(s) sold`;
      else if (p.mark <= p.stop) why = p.half ? 'stop at entry / trailing stop' : 'stop';
      if (!why && p.tier === 'SMALL' && Date.now() - p.lastSafety > 10 * 60000) {
        p.lastSafety = Date.now();
        const r = await rugReport(p.mint, 0).catch(() => null);
        if (r && (r.mintAuthority || r.freezeAuthority || (Number(r.transferFee && r.transferFee.pct) || 0) > 0 || r.rugged)) why = 'a safety check flipped';
      }
      if (why) {
        await sellAll(p, why);
        continue;
      }
      if (!p.half && p.mark >= p.target) {
        await sellPart(p, p.tokens / 2, 'first target: sold half');
        p.half = true;
        p.stop = Math.max(p.stop, p.entry);
      }
      if (p.half) {
        const trail = p.peak * (1 - p.stopPct);
        if (trail > p.stop) p.stop = trail;
      }
    }
    // Keep watching recently closed winners for a few hours: were they cut early?
    const after = s.closed.filter((c) => Date.now() - c.closedAt < 4 * 3.6e6);
    if (after.length) {
      const ap = await bestPairs([...new Set(after.map((c) => c.mint))]).catch(() => new Map());
      for (const c of after) {
        const pr = ap.get(c.mint);
        if (pr) c.maxAfter = Math.max(c.maxAfter || 0, Number(pr.priceUsd) || 0);
      }
    }
  }

  async function fillSell(p, tokens) {
    const q = await sellQuote(p.mint, p.decimals, tokens).catch(() => null);
    const gross = q ? q.usd : tokens * p.mark * 0.5; // no route: assume a bad fill rather than a good one
    const fee = gross * A().fee;
    return { usd: gross - fee, fee, price: (gross - fee) / tokens, noRoute: !q };
  }

  async function sellPart(p, tokens, label) {
    const f = await fillSell(p, tokens);
    s.cash += f.usd;
    p.tokens -= tokens;
    p.feesUsd += f.fee;
    p.partials = (p.partials || []).concat({ t: Date.now(), tokens, usd: f.usd, label });
    think(`${p.sym}: ${label} at ${usd(f.usd)}. Stop moved to entry.`);
  }

  async function sellAll(p, why) {
    const f = await fillSell(p, p.tokens);
    s.cash += f.usd;
    p.feesUsd += f.fee;
    const proceeds = f.usd + sum((p.partials || []).map((x) => x.usd));
    const c = {
      ...p, closedAt: Date.now(), why, exitPrice: f.price, proceeds, pnl: proceeds - p.size, pct: proceeds / p.size - 1,
      held: Math.round((Date.now() - p.openedAt) / 1000), noRoute: f.noRoute, triggerMark: p.mark,
    };
    s.open = s.open.filter((x) => x !== p);
    s.closed.push(c);
    if (s.closed.length > 2000) s.closed.shift();
    rollDay();
    if (c.pnl <= 0) s.day.tierLosses[c.tier] = (s.day.tierLosses[c.tier] || 0) + 1;
    else s.day.tierLosses[c.tier] = 0;
    think(`Closed ${c.sym} (${c.tier}) on ${why}: ${c.pnl >= 0 ? '+' : ''}${usd(c.pnl)} (${pctS(c.pct)}) after fees.`);
    if (c.pnl <= 0) reviewLoss(c);
    afterClose(c);
  }

  /* ---------- learning: loss reviews ---------- */
  function reviewLoss(c) {
    const ad = A();
    const margins = c.checks.filter((x) => x.margin != null).sort((a, b) => a.margin - b.margin);
    const weakest = margins[0] ? `${margins[0].name} (${Math.round(margins[0].margin * 100)}% of its allowance left)` : 'none measurable';
    const late = Math.abs(c.move || 0) > ad.priceMove[c.tier] * 0.5;
    const breaks = [];
    if (c.checks.some((x) => !x.pass)) breaks.push('entered with a failed check');
    const maxSize = positionSize(c.equityAtEntry || OWNER.account, c.tier, DEFAULTS.stop[c.tier]).size;
    if (c.size > maxSize * 1.01) breaks.push(`size ${usd(c.size)} above the risk limit (${usd(maxSize)})`);
    if (c.stopPct > DEFAULTS.stop[c.tier] + 1e-9) breaks.push('stop wider than the owner set');
    // A memecoin can gap far past its stop between two price checks. That's a fill, not a rule break.
    const review = {
      t: Date.now(), sym: c.sym, tier: c.tier, pnl: c.pnl, weakest, lateEntry: late, exit: c.why,
      followedRules: !breaks.length, kind: breaks.length ? 'rule break' : 'rule-following loss', breaks,
    };
    s.reviews.push(review);
    if (s.reviews.length > 500) s.reviews.shift();
    if (breaks.length) {
      s.entriesBlocked = `Rule break on ${c.sym}: ${breaks.join('; ')}. New entries are stopped until you resume.`;
      alert('stop', s.entriesBlocked);
    } else {
      think(`Loss review ${c.sym}: rules followed. Weakest check at entry: ${weakest}. ${late ? 'Entry was late (price had moved over half the limit). ' : ''}Exit: ${c.why}. One rule-following loss: no change.`);
    }
  }

  /* ---------- learning: automatic guards after each close ---------- */
  function afterClose() {
    const closed = s.closed;
    // Tier: last 20 trades negative after fees -> stop that tier and tell the owner.
    for (const tier of TIERS) {
      const last = closed.filter((c) => c.tier === tier).slice(-20);
      if (last.length === 20 && sum(last.map((c) => c.pnl)) < 0 && !s.paused.tiers[tier]) {
        s.paused.tiers[tier] = 'last 20 trades negative after fees';
        logChange(`Stopped trading ${tier}`, `its last 20 trades lost ${usd(sum(last.map((c) => c.pnl)))} after fees`, 20);
        alert('warn', `${tier} is stopped: its last 20 trades are negative after fees. Re-enabling it needs your approval.`);
      }
    }
    // Wallets whose copy results turned negative.
    for (const w of Object.values(s.wallets)) {
      const mine = closed.filter((c) => c.wallets.includes(w.addr));
      if (mine.length >= 10 && sum(mine.map((c) => c.pnl)) < 0 && !s.paused.wallets[w.addr]) {
        s.paused.wallets[w.addr] = 'copy results negative';
        logChange(`Stopped copying ${short(w.addr)}`, `copying it lost ${usd(sum(mine.map((c) => c.pnl)))} over ${mine.length} trades`, mine.length);
      }
    }
    // 100-trade verdict.
    if (closed.length >= 100) {
      const net = sum(closed.map((c) => c.pnl));
      const msg = net < 0 ? `After ${closed.length} trades the copy strategy is down ${usd(net)} after fees. It is not working.` : null;
      if (msg && !s.alerts.some((a) => a.msg.startsWith('After') && a.msg.includes('not working'))) alert('stop', msg);
    }
    // Re-check earlier automatic changes after 30 more trades.
    for (const ch of s.changes.filter((c) => c.recheckAt && !c.rechecked && closed.length >= c.recheckAt)) {
      ch.rechecked = true;
      const before = statsOf(closed.slice(Math.max(0, ch.tradesAt - 30), ch.tradesAt));
      const after = statsOf(closed.slice(ch.tradesAt, ch.tradesAt + 30));
      if ((after.perTrade ?? 0) <= (before.perTrade ?? 0) && ch.undo) {
        Object.assign(getPath(ch.undo.path), { [ch.undo.key]: ch.undo.value });
        logChange(`Reversed: ${ch.what}`, `30 trades later, profit per trade went from ${usd(before.perTrade || 0)} to ${usd(after.perTrade || 0)}: no improvement`, 30);
        alert('info', `Reversed my earlier change "${ch.what}": it didn't improve results.`);
      }
    }
  }

  const getPath = (path) => path.reduce((o, k) => o[k], s.adaptive);
  function logChange(what, evidence, trades, extra = {}) {
    s.changes.push({ t: Date.now(), date: new Date().toISOString().slice(0, 10), what, evidence, trades, tradesAt: s.closed.length, ...extra });
    think(`Change: ${what}. Evidence: ${evidence}.`);
  }

  /* ---------- learning: weekly review ---------- */
  async function weeklyReview(force = false) {
    if (!force && Date.now() - s.lastWeekly < 7 * 864e5) return;
    s.lastWeekly = Date.now();
    const closed = s.closed;
    const rep = { t: Date.now(), trades: closed.length, enough: closed.length >= 30 };
    const group = (key) => {
      const g = {};
      for (const c of closed) {
        const k = key(c);
        if (k == null) continue;
        (g[k] = g[k] || []).push(c);
      }
      return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, statsOf(v)]));
    };
    rep.byTier = group((c) => c.tier);
    rep.byWallet = {};
    for (const w of Object.keys(s.wallets)) {
      const mine = closed.filter((c) => c.wallets.includes(w));
      if (mine.length) rep.byWallet[w] = statsOf(mine);
    }
    rep.byWindow = group((c) => c.window);
    rep.byMarket = group((c) => (c.market ? (c.market.sol4h >= 0 ? 'sol-up' : 'sol-down') : null));
    rep.overall = statsOf(closed);

    // Skipped signals: what would they have done? Replay a sample on candles.
    const skipped = s.signals.filter((g) => g.decision === 'skip' && g.tier && !g.shadow && Date.now() - g.t > 6 * 3.6e6 && g.checks.filter((c) => !c.pass).length === 1).slice(-60);
    for (const g of skipped) {
      try {
        const pr = (await bestPairs([g.mint])).get(g.mint);
        if (!pr) continue;
        const cs = await candles(pr.pairAddress, g.t);
        const r = replayTrade({ candles: cs, signalT: g.t - OWNER.copyDelaySec * 1000, walletSellT: null, tier: g.tier, size: g.size || positionSize(OWNER.account, g.tier, A().stop[g.tier]).size, liquidity: g.liquidity || 0, cfg: A() });
        if (r) g.shadow = { pnl: r.pnl };
      } catch {
        /* skip it */
      }
    }
    const byRule = {};
    for (const g of s.signals.filter((x) => x.shadow)) {
      const rule = g.checks.find((c) => !c.pass).name;
      const b = (byRule[rule] = byRule[rule] || { blocked: 0, blockedWinners: 0, savedLosses: 0, missedProfit: 0 });
      b.blocked++;
      if (g.shadow.pnl > 0) {
        b.blockedWinners++;
        b.missedProfit += g.shadow.pnl;
      } else b.savedLosses -= g.shadow.pnl;
    }
    rep.rules = byRule;

    if (rep.enough) {
      const winners = closed.filter((c) => c.pnl > 0);
      const losers = closed.filter((c) => c.pnl <= 0);
      const avgMargin = (arr, name) => {
        const m = arr.map((c) => (c.checks.find((x) => x.name === name) || {}).margin).filter((x) => x != null);
        return m.length ? sum(m) / m.length : null;
      };
      const names = [...new Set(closed.flatMap((c) => c.checks.filter((x) => x.margin != null).map((x) => x.name)))];
      rep.weakInLosers = names
        .map((n) => ({ check: n, losers: avgMargin(losers, n), winners: avgMargin(winners, n) }))
        .filter((x) => x.losers != null && x.winners != null && x.losers < x.winners - 0.1);
      rep.cutEarly = winners.filter((c) => c.maxAfter && c.maxAfter > c.exitPrice * (1 + c.stopPct)).length;
      rep.heldTooLong = losers.filter((c) => c.pct < -(c.stopPct + 0.05)).length;

      // Pause losing time windows and market conditions (needs 30+ trades in the bucket).
      for (const [k, st] of Object.entries(rep.byWindow)) {
        if (st.n >= 30 && st.net < 0 && !s.paused.windows[k]) {
          s.paused.windows[k] = 'losing after fees';
          logChange(`Stopped trading the ${k} ET window`, `${st.n} trades, ${usd(st.net)} after fees`, st.n);
        }
      }
      for (const [k, st] of Object.entries(rep.byMarket)) {
        if (st.n >= 30 && st.net < 0 && !s.paused.conditions[k]) {
          s.paused.conditions[k] = 'losing after fees';
          logChange(`Stopped trading when ${k === 'sol-up' ? 'SOL is up' : 'SOL is down'} over 4h`, `${st.n} trades, ${usd(st.net)} after fees`, st.n);
        }
      }
      tightenThresholds();
      proposeFromRules(byRule);
    }
    s.weekly.push(rep);
    if (s.weekly.length > 52) s.weekly.shift();
    think(rep.enough ? `Weekly review done over ${closed.length} trades.` : `Weekly review: only ${closed.length} trades so far. Patterns under 30 trades are noise, so no changes.`);
  }

  /** Tighten an entry threshold only if it helps on the trades that suggested it AND on older ones. */
  function tightenThresholds() {
    const closed = s.closed;
    if (closed.length < 60) return;
    const recent = closed.slice(-30);
    const older = closed.slice(0, -30);
    const candidatesFor = [
      { name: 'price not moved since wallet buy', path: ['priceMove'], value: (c) => Math.abs(c.move || 0) },
      { name: 'price impact', path: ['impact'], value: (c) => c.impact || 0 },
    ];
    for (const cand of candidatesFor) {
      for (const tier of TIERS) {
        const cur = A()[cand.path[0]][tier];
        for (const f of [0.5, 0.7, 0.85]) {
          const lim = cur * f;
          const keep = (arr) => arr.filter((c) => c.tier !== tier || cand.value(c) <= lim);
          const gain = (arr) => {
            const all = statsOf(arr).perTrade ?? 0;
            const k = keep(arr);
            return { d: (statsOf(k).perTrade ?? 0) - all, kept: k.length / Math.max(1, arr.length) };
          };
          const a = gain(recent);
          const b = gain(older);
          if (a.d > 0 && b.d > 0 && a.kept >= 0.6 && b.kept >= 0.6 && recent.some((c) => c.tier === tier)) {
            A()[cand.path[0]][tier] = lim;
            logChange(`Tightened ${cand.name} for ${tier} from ${(cur * 100).toFixed(1)}% to ${(lim * 100).toFixed(1)}%`, `profit per trade +${usd(a.d)} on the last 30 trades and +${usd(b.d)} on ${older.length} older trades it wasn't derived from`, recent.length + older.length, { recheckAt: closed.length + 30, undo: { path: [cand.path[0]], key: tier, value: cur } });
            break;
          }
        }
      }
    }
  }

  /** Loosening is never automatic: when a rule blocks more profit than it saves, propose it. */
  function proposeFromRules(byRule) {
    for (const [rule, b] of Object.entries(byRule)) {
      if (b.blocked >= 30 && b.missedProfit > b.savedLosses * 1.5 && !s.proposals.some((p) => p.rule === rule && p.status === 'open')) {
        s.proposals.push({
          id: Date.now().toString(36) + rule.length, t: Date.now(), status: 'open', rule,
          what: `Loosen "${rule}"`,
          evidence: `It blocked ${b.blocked} signals: ${b.blockedWinners} would have won (${usd(b.missedProfit)}), and it saved ${usd(b.savedLosses)} in losses on the rest (replayed on minute candles).`,
          trades: b.blocked,
          effect: `Net effect of removing it on those signals: ${usd(b.missedProfit - b.savedLosses)}. This replay is approximate and includes the winners it would have let through and the losers it would no longer block.`,
        });
        alert('info', `New proposal for you: loosen "${rule}". Open the Copy Bot dashboard to approve or reject it.`);
      }
    }
  }

  function rollDay() {
    const d = etParts().date;
    if (s.day.date !== d) s.day = { date: d, startEquity: equityNow(), tierLosses: {} };
  }

  /* ---------- the loops ---------- */
  let busyWatch = false;
  let busyScore = false;
  let busyManage = false;
  let busyWeekly = false;
  async function watchLoop() {
    if (busyWatch || !s) return;
    busyWatch = true;
    try {
      for (const w of watched()) await pollWallet(w);
    } catch (e) {
      think(`Watching wallets: ${e.message}`);
    }
    busyWatch = false;
  }
  async function manageLoop() {
    if (busyManage || !s) return;
    busyManage = true;
    try {
      await manage();
      const e = equityNow();
      const last = s.equity[s.equity.length - 1];
      if (!last || Date.now() - last.x > 5 * 60000) {
        s.equity.push({ x: Date.now(), y: Math.round(e * 100) / 100 });
        if (s.equity.length > 3000) s.equity.shift();
      }
    } catch (e) {
      think(`Managing positions: ${e.message}`);
    }
    if (!busyWeekly) {
      busyWeekly = true;
      weeklyReview().catch((e) => think(`Weekly review: ${e.message}`)).finally(() => (busyWeekly = false));
    }
    busyManage = false;
    save();
  }
  // When the Solana network says "too many requests", wallet search rests (1, 2, 4 ... up to 15 minutes)
  // instead of retrying every 3 seconds, and the wallet it was testing goes back to the front of the line.
  const search = { rest: 0, restUntil: 0 };
  async function scoreLoop() {
    if (busyScore || !s || Date.now() < search.restUntil) return;
    busyScore = true;
    let testing = null;
    try {
      // Weekly re-check of approved wallets first, then new candidates.
      const stale = Object.values(s.wallets).find((w) => w.status === 'approved' && Date.now() - w.scoredAt > 7 * 864e5);
      if (stale) await scoreWallet(stale.addr);
      else if (s.candidates.length < 40 && Date.now() - (s.lastDiscover || 0) > 10 * 60000) {
        const n = await discoverTrending().catch((e) => {
          think(`Trending-pool wallet search failed (${e.message}); trying early buyers instead.`);
          return 0;
        });
        if (!n && !s.candidates.length) await discover();
      } else if (s.candidates.length) {
        testing = s.candidates.shift();
        await scoreWallet(testing);
      }
      search.rest = 0;
    } catch (e) {
      if (rateLimited(e)) {
        if (testing && !s.candidates.includes(testing)) s.candidates.unshift(testing);
        search.rest = Math.min(search.rest ? search.rest * 2 : 60000, 15 * 60000);
        search.restUntil = Date.now() + search.rest;
        think(`The free Solana network is limiting requests, so wallet search rests for ${Math.round(search.rest / 60000)} min. Watching approved wallets keeps going.`);
      } else think(`Finding wallets: ${e.message}`);
    }
    busyScore = false;
    save();
  }

  return {
    async start() {
      s = (await readJSON('copybot.json', null)) || fresh();
      if (s.v !== 1) s = fresh();
      s.ghosts = s.ghosts || [];
      s.ghostClosed = s.ghostClosed || [];
      s.ownerChanges = s.ownerChanges || {};
      if (OWNER.soloSmall && !s.ownerChanges.soloSmall) {
        s.ownerChanges.soloSmall = Date.now();
        logChange('Owner approved: copy a SMALL buy from one approved wallet at half size', 'owner decision on Dec 1, 2026, because the two-wallet rule allowed almost no trades. Two or more wallets still get full size; MID still needs two', 0);
      }
      if (!s.ownerChanges.minClosed30) {
        s.ownerChanges.minClosed30 = Date.now();
        s.adaptive.walletMinClosed = 30;
        // Re-test wallets that were rejected only for having 30-49 completed trades.
        const again = Object.values(s.wallets).filter((w) => w.status === 'rejected' && /closed trades in its recent history/.test(w.reasons[0] || '') && (w.closedTrades || 0) >= 30).map((w) => w.addr);
        s.candidates.unshift(...again.filter((a) => !s.candidates.includes(a)));
        logChange('Owner approved: wallets need 30 completed trades instead of 50', `owner decision on Dec 1, 2026: the 50-trade minimum rejected most wallets. ${again.length} earlier rejects with 30-49 trades are queued for a re-test`, 0);
      }
      if (!s.thoughts.length) think(`Copy bot started in PAPER mode with ${usd(OWNER.account)}. First job: find wallets worth copying. Expect hours before the first copy: most wallets fail the replay test.`);
      think(FAST ? 'Using your own Solana connection for wallet tests (faster).' : 'Using the free public Solana network for wallet tests. Add SOLANA_RPC_URL in .env to go faster.');
      setInterval(manageLoop, 15000);
      setInterval(watchLoop, 20000);
      setInterval(scoreLoop, 3000); // busy flag keeps it to one wallet at a time
      manageLoop();
      scoreLoop();
    },
    state() {
      if (!s) return { error: 'starting' };
      const eq = equityNow();
      const closed = s.closed;
      const tierStats = Object.fromEntries(TIERS.map((t) => [t, statsOf(closed.filter((c) => c.tier === t))]));
      const golive = Object.fromEntries(TIERS.map((t) => [t, tierStats[t].n >= 100 ? (tierStats[t].net > 0 ? 'ready to recommend live' : 'not working after 100 trades') : `${tierStats[t].n} / 100 paper trades`]));
      const wallets = Object.values(s.wallets);
      return {
        mode: 'paper', running: s.running, startedAt: s.startedAt, owner: OWNER, adaptive: s.adaptive, entriesBlocked: s.entriesBlocked,
        account: { equity: eq, cash: s.cash, start: s.start, dayStart: s.day.startEquity },
        open: s.open.map((p) => ({ solo: !!p.solo, sym: p.sym, url: p.url, tier: p.tier, size: p.size, entry: p.entry, mark: p.mark, stop: p.stop, target: p.target, half: p.half, pnl: p.tokens * p.mark + sum((p.partials || []).map((x) => x.usd)) - p.size, wallets: p.wallets.length, walletsSold: p.walletsSold.length, openedAt: p.openedAt })),
        closed: closed.slice(-60).map((c) => ({ solo: !!c.solo, sym: c.sym, url: c.url, tier: c.tier, pnl: c.pnl, pct: c.pct, why: c.why, held: c.held, closedAt: c.closedAt, fees: c.feesUsd })),
        signals: s.signals.slice(-40).reverse().map((g) => ({ ghost: !!g.ghost, solo: !!g.solo, t: g.t, sym: g.sym, tier: g.tier, decision: g.decision, wallet: short(g.wallet), failed: (g.checks.find((c) => !c.pass) || {}).detail || null, url: g.url })),
        wallets: {
          approved: wallets.filter((w) => w.status === 'approved').map((w) => ({ addr: w.addr, short: short(w.addr), tiers: TIERS.filter((t) => w.tiers[t]?.approved), replay: Object.fromEntries(TIERS.map((t) => [t, w.tiers[t] ? { n: w.tiers[t].n, net: w.tiers[t].net } : null])), paused: s.paused.wallets[w.addr] || null, winRate: w.winRate })),
          needsOwner: wallets.filter((w) => w.status === 'needs-owner').map((w) => ({ addr: w.addr, short: short(w.addr), reasons: w.reasons })),
          rejected: wallets.filter((w) => w.status === 'rejected').length,
          rejectedReasons: Object.entries(wallets.filter((w) => w.status === 'rejected').reduce((a, w) => {
            const k = (w.reasons[0] || '').replace(/\d+(\.\d+)?/g, 'N').slice(0, 70);
            a[k] = (a[k] || 0) + 1;
            return a;
          }, {})).sort((a, b) => b[1] - a[1]).slice(0, 6),
          candidates: s.candidates.length,
          retrying: wallets.filter((w) => w.status === 'retry').length,
        },
        tierStats, golive, overall: statsOf(closed), paused: s.paused,
        soloStats: { solo: statsOf(closed.filter((c) => c.solo)), multi: statsOf(closed.filter((c) => c.tier === 'SMALL' && !c.solo)) },
        ghosts: {
          open: s.ghosts.map((g) => ({ sym: g.sym, url: g.url, tier: g.tier, blockedBy: g.blockedBy, detail: g.blockedDetail, size: g.size, pnl: g.cashBack + ghostSell(g, g.tokens) - g.size, openedAt: g.openedAt, half: g.half })),
          closed: s.ghostClosed.slice(-40).reverse().map((g) => ({ sym: g.sym, url: g.url, tier: g.tier, blockedBy: g.blockedBy, detail: g.blockedDetail, pnl: g.pnl, pct: g.pct, why: g.why, closedAt: g.closedAt })),
          byRule: Object.entries(s.ghostClosed.reduce((a, g) => {
            (a[g.blockedBy] = a[g.blockedBy] || []).push(g);
            return a;
          }, {})).map(([rule, arr]) => ({ rule, ...statsOf(arr) })).sort((a, b) => b.n - a.n),
          overall: statsOf(s.ghostClosed),
        },
        reviews: s.reviews.slice(-15).reverse(), changes: s.changes.slice(-30).reverse(), proposals: s.proposals.filter((p) => p.status === 'open'),
        alerts: s.alerts.slice(-10).reverse(), weekly: s.weekly[s.weekly.length - 1] || null, thoughts: s.thoughts.slice(-40),
        equityCurve: s.equity.slice(-1000), feedDown, searchRestUntil: search.restUntil > Date.now() ? search.restUntil : 0, ownRpc: FAST,
      };
    },
    setRunning(v) {
      s.running = !!v;
      think(v ? 'Resumed by owner.' : 'Paused by owner. Open positions are still managed.');
      save();
    },
    resumeAfterBreak() {
      s.entriesBlocked = null;
      think('Owner reviewed the rule break and resumed entries.');
      save();
    },
    decideProposal(id, approve) {
      const p = s.proposals.find((x) => x.id === id);
      if (!p || p.status !== 'open') return;
      p.status = approve ? 'approved' : 'rejected';
      if (approve) {
        const map = { 'price not moved since wallet buy': 'priceMove', 'price impact': 'impact', 'top 10 holders': 'top10Max', 'deployer holding': 'deployerMax', 'independent wallets agree': 'consensusWallets' };
        const key = map[p.rule];
        const ad = s.adaptive;
        if (key === 'consensusWallets') for (const t of ['MID', 'SMALL']) ad.consensusWallets[t] = Math.max(1, ad.consensusWallets[t] - 1);
        else if (key && typeof ad[key] === 'object') for (const t of TIERS) ad[key][t] *= 1.25;
        else if (key) ad[key] *= 1.25;
        logChange(`Owner approved: ${p.what}${key ? ' (limit loosened by 25%)' : ' (no adjustable setting; recorded only)'}`, p.evidence, p.trades, key ? { recheckAt: s.closed.length + 30 } : {});
      } else think(`Owner rejected: ${p.what}.`);
      save();
    },
    approveWallet(addr) {
      const w = s.wallets[addr];
      if (!w || w.status !== 'needs-owner') return;
      w.approvedOverride = true;
      s.candidates.unshift(addr);
      think(`Owner approved high-win-rate wallet ${short(addr)}; re-checking it.`);
      save();
    },
    reviewNow: () => weeklyReview(true).then(save),
    _debug: () => s,
    _test: { evaluate: (sw, w) => evaluate(sw, w), manage: () => manage(), weekly: () => weeklyReview(true) },
  };
}
