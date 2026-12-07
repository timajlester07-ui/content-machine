// BTC 15-minute recorder and paper trader against Kalshi's real prices.
//
// Kalshi's KXBTC15M markets ask "BTC price up in next 15 mins?". The target is the previous
// round's settlement: the average of CF Benchmarks' BRTI index over the 60 seconds before the
// open. A round settles Yes if the 60-second average before the close is at or above it.
//
// Every 2 seconds this reads BTC (median of Coinbase, Kraken and Bitstamp, a close stand-in for
// BRTI, which is built from the same exchanges) and the current round's Kalshi prices. A simple
// model turns distance-to-target and recent volatility into odds. With PAPER money only, it buys
// Yes or No when its odds beat Kalshi's ask by at least 4 cents after Kalshi's fee, at most once
// a round, and settles each trade on Kalshi's actual result.
//
// Accuracy is measured fairly: every round, with 10 minutes left, it records its own odds AND
// Kalshi's (the mid price) next to the result. A model is only worth trading if it is more
// accurate than the market (lower Brier score). No orders are ever sent to Kalshi.

const KALSHI = 'https://api.elections.kalshi.com/trade-api/v2';
const SERIES = 'KXBTC15M';
const num = (k, d) => (process.env[k] != null && process.env[k] !== '' ? Number(process.env[k]) : d);

export const BRULES = {
  // Paper trading is off (owner, Dec 7): it lost the whole $250 on its first afternoon, and after 587
  // rounds Kalshi's odds were more accurate than the model's. Recording and scoring continue.
  trading: (process.env.BTC15_TRADE || '0') === '1',
  startCash: 250,
  size: num('BTC15_SIZE', 25), // $ per trade
  minEdge: num('BTC15_MIN_EDGE', 0.04), // model odds minus (ask + fee per contract)
  feeRate: 0.07, // Kalshi taker fee: 0.07 x contracts x price x (1 - price), rounded up to the cent
  tradeFromLeft: 12 * 60, // seconds left in the round: trade only between these
  tradeToLeft: 2 * 60,
  snapshotLeft: 10 * 60, // record both sets of odds here
  callUp: 0.62,
  callDown: 0.38,
  minHistorySec: 20 * 60, // volatility needs 20 minutes of prices; a few minutes after a spike overstates it
  minAsk: 0.1, // no long shots or near-sure things: a simple model is least reliable in the tails
  maxAsk: 0.9,
};

const FEEDS = [
  { name: 'Coinbase', url: 'https://api.coinbase.com/v2/prices/BTC-USD/spot', parse: (j) => +j.data.amount },
  { name: 'Kraken', url: 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD', parse: (j) => +Object.values(j.result)[0].c[0] },
  { name: 'Bitstamp', url: 'https://www.bitstamp.net/api/v2/ticker/btcusd/', parse: (j) => +j.last },
];

/* ---------- pure (exported for tests) ---------- */
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

/** Per-second volatility in $ from samples [{t, p}], using returns at least 10 s apart. */
export function sigmaOf(samples, windowMs = 30 * 60000, minSec = BRULES.minHistorySec) {
  const now = samples.length ? samples[samples.length - 1].t : 0;
  const s = samples.filter((x) => x.t >= now - windowMs);
  let sum = 0;
  let secs = 0;
  let prev = s[0];
  for (const x of s) {
    if (x.t - prev.t >= 10000) {
      const dt = (x.t - prev.t) / 1000;
      sum += (x.p - prev.p) ** 2;
      secs += dt;
      prev = x;
    }
  }
  return secs >= minSec ? Math.sqrt(sum / secs) : null;
}

/**
 * Chance the round settles Yes. Settlement averages the last 60 seconds, so the variance still
 * to come is sigma^2 x (seconds left - 40) while more than a minute remains.
 */
export function probUp(price, target, leftS, sigma) {
  if (!(sigma > 0)) return null;
  const v = sigma * sigma * Math.max(1, leftS > 60 ? leftS - 40 : leftS / 3);
  return normCdf((price - target) / Math.sqrt(v));
}

export const kalshiFee = (contracts, price, rate = BRULES.feeRate) => Math.ceil(rate * contracts * price * (1 - price) * 100 - 1e-9) / 100;

/** Decide a paper trade: buy the side whose model odds beat its ask by minEdge after fees. */
export function decide(P, yesAsk, noAsk, cash, rules = BRULES) {
  const opts = [];
  for (const [side, ask, p] of [['yes', yesAsk, P], ['no', noAsk, 1 - P]]) {
    if (!(ask >= rules.minAsk && ask <= rules.maxAsk)) continue;
    const contracts = Math.floor(Math.min(rules.size, cash) / ask);
    if (contracts < 1) continue;
    const fee = kalshiFee(contracts, ask, rules.feeRate);
    const edge = p - ask - fee / contracts;
    opts.push({ side, ask, p, contracts, fee, edge, cost: contracts * ask + fee });
  }
  const best = opts.sort((a, b) => b.edge - a.edge)[0];
  return best && best.edge >= rules.minEdge ? best : null;
}

export const brier = (rows, key) => (rows.length ? rows.reduce((a, r) => a + (r[key] - (r.result === 'yes' ? 1 : 0)) ** 2, 0) / rows.length : null);

/* ---------- the recorder ---------- */
export function createBtc15({ readJSON, writeJSON }) {
  let s = null;
  let busy = false;
  let lastError = '';
  let feedsUp = 0;
  const samples = []; // { t, p } for volatility
  let market = null; // current Kalshi round
  let lastDiscover = 0;

  const fresh = () => ({ v: 1, startedAt: Date.now(), cash: BRULES.startCash, start: BRULES.startCash, rounds: [], trades: [], open: [], thoughts: [], equity: [] });
  const save = () => writeJSON('btc15.json', s).catch(() => {});
  const think = (msg) => {
    s.thoughts.push({ t: Date.now(), msg });
    if (s.thoughts.length > 100) s.thoughts.splice(0, s.thoughts.length - 100);
  };

  async function getJSON(url, ms = 5000) {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: 'application/json', 'user-agent': 'jarvis-paper-recorder' } });
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
    return r.json();
  }

  async function spot() {
    const res = await Promise.allSettled(FEEDS.map(async (f) => f.parse(await getJSON(f.url, 3500))));
    const v = res.filter((r) => r.status === 'fulfilled' && isFinite(r.value) && r.value > 0).map((r) => r.value).sort((a, b) => a - b);
    feedsUp = v.length;
    if (!v.length) return null;
    return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  }

  const num$ = (x) => (x == null || x === '' ? null : Number(x));
  function readMarket(m) {
    return {
      ticker: m.ticker, closeT: Date.parse(m.close_time), openT: Date.parse(m.open_time), target: num$(m.floor_strike),
      yesBid: num$(m.yes_bid_dollars), yesAsk: num$(m.yes_ask_dollars), noBid: num$(m.no_bid_dollars), noAsk: num$(m.no_ask_dollars),
      volume: num$(m.volume_fp), status: m.status, result: m.result || '',
    };
  }

  async function currentMarket(now) {
    if (market && market.closeT > now && now - lastDiscover < 30000) {
      const j = await getJSON(`${KALSHI}/markets/${market.ticker}`);
      market = { ...readMarket(j.market), snap: market.snap, traded: market.traded };
      return market;
    }
    lastDiscover = now;
    const j = await getJSON(`${KALSHI}/markets?series_ticker=${SERIES}&status=open&limit=20`);
    const live = (j.markets || []).map(readMarket).filter((m) => m.closeT > now && m.openT <= now).sort((a, b) => a.closeT - b.closeT);
    const m = live[0] || null;
    if (m && market && m.ticker === market.ticker) market = { ...m, snap: market.snap, traded: market.traded };
    else market = m;
    return market;
  }

  // Settle paper trades and finished rounds on Kalshi's real result.
  async function settle(now) {
    const due = [...new Set([...s.open.map((t) => t.ticker), ...s.rounds.filter((r) => !r.result && r.closeT < now - 5000).map((r) => r.ticker)])];
    for (const ticker of due.slice(0, 6)) {
      const j = await getJSON(`${KALSHI}/markets/${ticker}`).catch(() => null);
      const m = j && j.market;
      if (!m || !['yes', 'no'].includes(m.result)) continue;
      const settleValue = num$(m.expiration_value);
      for (const r of s.rounds.filter((x) => x.ticker === ticker && !x.result)) {
        r.result = m.result;
        r.settle = settleValue;
        if (r.call === 'UP' || r.call === 'DOWN') r.hit = (r.call === 'UP') === (m.result === 'yes');
      }
      for (const t of s.open.filter((x) => x.ticker === ticker)) {
        const won = t.side === m.result;
        t.payout = won ? t.contracts : 0;
        t.pnl = t.payout - t.cost;
        t.result = m.result;
        t.settledAt = now;
        s.cash += t.payout;
        s.trades.push(t);
        if (s.trades.length > 3000) s.trades.shift();
        think(`${ticker}: settled ${m.result.toUpperCase()}. Our ${t.side.toUpperCase()} ${won ? 'won' : 'lost'}: ${t.pnl >= 0 ? '+' : '-'}$${Math.abs(t.pnl).toFixed(2)}.`);
      }
      s.open = s.open.filter((x) => x.ticker !== ticker);
      save();
    }
  }

  async function tick() {
    if (busy || !s) return;
    busy = true;
    const now = Date.now();
    try {
      const p = await spot();
      if (p) {
        samples.push({ t: now, p });
        while (samples.length && samples[0].t < now - 40 * 60000) samples.shift();
      }
      const m = await currentMarket(now);
      if (m && p && m.target) {
        const left = (m.closeT - now) / 1000;
        const sigma = sigmaOf(samples);
        const P = probUp(p, m.target, left, sigma);
        const mid = m.yesBid != null && m.yesAsk != null ? (m.yesBid + m.yesAsk) / 2 : null;
        m.live = { price: p, sigma, P, mid, left, at: now };
        // Snapshot for accuracy: both sets of odds, once per round, at 10 minutes left.
        if (!m.snap && s.rounds.some((r) => r.ticker === m.ticker)) m.snap = true; // after a restart
        if (!m.traded && [...s.open, ...s.trades.slice(-5)].some((t) => t.ticker === m.ticker)) m.traded = true;
        if (!m.snap && left <= BRULES.snapshotLeft && left > BRULES.snapshotLeft - 60 && P != null && mid != null) {
          m.snap = true;
          const call = P >= BRULES.callUp ? 'UP' : P <= BRULES.callDown ? 'DOWN' : 'SKIP';
          s.rounds.push({ ticker: m.ticker, closeT: m.closeT, target: m.target, price: p, model: P, market: mid, call, result: '', t: now });
          if (s.rounds.length > 3000) s.rounds.shift();
        }
        // Paper trade: once per round, inside the trading window, only with enough edge.
        if (BRULES.trading && !m.traded && !s.open.some((t) => t.ticker === m.ticker) && P != null && left <= BRULES.tradeFromLeft && left >= BRULES.tradeToLeft) {
          const d = decide(P, m.yesAsk, m.noAsk, s.cash);
          if (d) {
            m.traded = true;
            s.cash -= d.cost;
            s.open.push({ ticker: m.ticker, side: d.side, contracts: d.contracts, price: d.ask, fee: d.fee, cost: d.cost, model: d.p, edge: d.edge, btc: p, target: m.target, left: Math.round(left), t: now });
            save();
            think(`${m.ticker}: bought ${d.contracts} ${d.side.toUpperCase()} at ${Math.round(d.ask * 100)}c (+$${d.fee.toFixed(2)} fee). Model ${Math.round(d.p * 100)}% vs ${Math.round(d.ask * 100)}c: ${Math.round(d.edge * 100)}c edge. BTC $${p.toFixed(0)} vs target $${m.target.toFixed(0)}, ${Math.round(left / 60)} min left.`);
          }
        }
      }
      await settle(now);
      const eq = s.cash + s.open.reduce((a, t) => a + t.cost, 0);
      const last = s.equity[s.equity.length - 1];
      if (!last || now - last.x >= 15 * 60000) {
        s.equity.push({ x: now, y: Math.round(eq * 100) / 100 });
        if (s.equity.length > 3000) s.equity.shift();
      }
      lastError = '';
    } catch (e) {
      lastError = e.name === 'TimeoutError' ? 'Kalshi or a price feed timed out' : e.message;
    }
    busy = false;
    if (now % 30000 < 2500) save();
  }

  function report() {
    const done = s.rounds.filter((r) => r.result);
    const calls = done.filter((r) => r.call !== 'SKIP');
    const T = s.trades;
    const wins = T.filter((t) => t.pnl > 0);
    const gw = wins.reduce((a, t) => a + t.pnl, 0);
    const gl = -T.filter((t) => t.pnl <= 0).reduce((a, t) => a + t.pnl, 0);
    // Calibration buckets: when the model said ~x%, how often was it Yes?
    const buckets = [0, 0.2, 0.4, 0.6, 0.8].map((lo) => {
      const rows = done.filter((r) => r.model >= lo && r.model < lo + 0.2 + (lo === 0.8 ? 1e-9 : 0));
      return { from: lo, to: lo + 0.2, n: rows.length, model: rows.length ? rows.reduce((a, r) => a + r.model, 0) / rows.length : null, market: rows.length ? rows.reduce((a, r) => a + r.market, 0) / rows.length : null, actual: rows.length ? rows.filter((r) => r.result === 'yes').length / rows.length : null };
    });
    return {
      rounds: done.length, upShare: done.length ? done.filter((r) => r.result === 'yes').length / done.length : null,
      calls: calls.length, hits: calls.filter((r) => r.hit).length,
      brierModel: brier(done, 'model'), brierMarket: brier(done, 'market'), buckets,
      trades: T.length, wins: wins.length, net: gw - gl, pf: gl > 0 ? gw / gl : null, fees: T.reduce((a, t) => a + t.fee, 0),
      avgEdge: T.length ? T.reduce((a, t) => a + t.edge, 0) / T.length : null,
    };
  }

  return {
    async start() {
      s = (await readJSON('btc15.json', null)) || fresh();
      if (s.v !== 1) s = fresh();
      if (!BRULES.trading && !s.tradingOffNoted) {
        s.tradingOffNoted = true;
        think('Paper trading turned off: the model lost the $250 account and Kalshi\'s odds were more accurate over 587 rounds. Still recording every round and scoring the model against Kalshi.');
      }
      if (!s.thoughts.length) think('Started: BTC every 2 seconds from Coinbase, Kraken and Bitstamp, and Kalshi\'s real prices for each 15-minute round. Paper trades only when the model beats Kalshi\'s price by 4c after fees.');
      setInterval(tick, 2000);
      tick();
    },
    tick,
    _s: () => s,
    state() {
      if (!s) return { error: 'starting' };
      const m = market;
      return {
        rules: BRULES, startedAt: s.startedAt, lastError, feedsUp, cash: s.cash, start: s.start,
        equity: s.cash + s.open.reduce((a, t) => a + t.cost, 0), equityCurve: s.equity.slice(-1000),
        market: m ? { ticker: m.ticker, closeT: m.closeT, target: m.target, yesBid: m.yesBid, yesAsk: m.yesAsk, noBid: m.noBid, noAsk: m.noAsk, volume: m.volume, live: m.live || null, traded: !!m.traded } : null,
        open: s.open, trades: s.trades.slice(-40).reverse(), rounds: s.rounds.slice(-96), report: report(), thoughts: s.thoughts.slice(-30),
      };
    },
  };
}
