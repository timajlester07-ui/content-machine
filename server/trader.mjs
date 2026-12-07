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
const env = (k, d) => (process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);
const num = (v, d) => (process.env[v] != null && process.env[v] !== '' ? Number(process.env[v]) : d);

export const RULES = {
  startCash: 250,
  size: num('TRADER_SIZE', 25), // $ per trade
  maxOpen: num('TRADER_MAX_OPEN', 3),
  takeProfit: num('TRADER_TAKE_PROFIT', 0.4), // +40%
  stopLoss: num('TRADER_STOP_LOSS', -0.2), // -20%
  maxHoldMin: num('TRADER_MAX_HOLD_MIN', 0), // time stop in minutes; 0 = none (owner removed it Dec 2; it was 30, before that 120)
  fee: 0.01, // DEX + priority fees, each side
  minLiquidity: num('TRADER_MIN_LIQUIDITY', 50000), // $ in the pool (owner, Dec 2; was 10,000: pools under $50k lost $97 over 31 trades in run 2)
  maxAgeHours: num('TRADER_MAX_AGE_HOURS', 72), // only fresh coins
  minAgeMin: num('TRADER_MIN_AGE_MIN', 30), // but not brand-new: pools minutes old are where most rugs happen (owner, Dec 1)
  minVolume1h: num('TRADER_MIN_VOLUME_1H', 10000), // $ traded in the last hour
  followUpMin: 60, // re-check skipped coins after this long
  copycatHours: num('TRADER_COPYCAT_HOURS', 24), // skip a coin whose name another coin used this recently
  cooldownHours: num('TRADER_COOLDOWN_HOURS', 24), // no re-buying a coin for this long after losing on it
};

const TICK_MS = 20_000; // finding and checking new coins
const POS_MS = 2_000; // watching open positions, on its own faster loop
const AFTER_MIN = 120; // follow each sold coin this long after the sale

// Rule tests: each variant sees the same coins at the same moment and price as the bot, with its
// own pretend $250, 3 slots and $25 per trade. Entry rules only ever ADD conditions to the bot's,
// so every coin a variant could buy has already passed the bot's own checks (and RugCheck).
// A rule is { key, op: 'min' | 'max', value } on one coin stat. 'min' blocks a coin whose stat is
// unknown; 'max' lets it through.
export const VARIANTS = [
  { id: 'now', name: 'Current rules', desc: "The bot's rules, started fresh at the same time as the others.", rules: [] },
  { id: 'A', name: 'A · Even bigger pools', desc: 'Only pools with at least $100,000 of liquidity (the bot now needs $50,000).', rules: [{ key: 'liq', op: 'min', value: 100000 }] },
  { id: 'B', name: "B · Don't chase", desc: 'Skip coins already up more than 30% in the last 5 minutes.', rules: [{ key: 'chg5m', op: 'max', value: 0.3 }] },
  { id: 'C', name: 'C · Old fixed exits', desc: 'The exits before Dec 2: take profit at +40%, stop at -20%. Checks that letting winners run keeps paying.', rules: [], exit: 'fixed' },
  { id: 'D', name: 'D · Fresh buying', desc: 'Buys must be at least 60% of trades in the last 5 minutes.', rules: [{ key: 'buyShare5m', op: 'min', value: 0.6 }] },
];

export const STAT = {
  liq: ['pool size', 'usd'], ageMin: ['pool age', 'min'], mcap: ['market cap', 'usd'], vol5m: ['5-min volume', 'usd'], vol1h: ['1-hour volume', 'usd'],
  chg5m: ['5-min price change', 'pct'], chg1h: ['1-hour price change', 'pct'], chg6h: ['6-hour price change', 'pct'], buyShare5m: ['5-min buy share', 'share'],
  buyShare1h: ['1-hour buy share', 'share'], txns5m: ['5-min trade count', 'n'], rcScore: ['RugCheck score', 'n'], rcWarnings: ['RugCheck warnings', 'n'], socials: ['socials and websites', 'n'],
};
const fmtStat = (key, v) => {
  const kind = (STAT[key] || [])[1];
  if (kind === 'usd') return '$' + Math.round(v).toLocaleString('en-US');
  if (kind === 'pct') return (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
  if (kind === 'share') return Math.round(v * 100) + '%';
  if (kind === 'min') return v >= 120 ? (v / 60).toFixed(1) + 'h' : Math.round(v) + ' min';
  return String(Math.round(v * 10) / 10);
};
export const ruleText = (r) => `${(STAT[r.key] || [r.key])[0]} ${r.op === 'min' ? 'at least' : 'at most'} ${fmtStat(r.key, r.value)}`;
const holdText = (m) => (m > 0 ? `; sell after ${m} min` : '; no time limit');
export const exitText = (e) => (e === 'trail' ? `no take-profit; break-even stop at +20%, then a 20% trailing stop${holdText(RULES.maxHoldMin)}` : e && typeof e === 'object' ? `take profit at +${Math.round((e.tp ?? RULES.takeProfit) * 100)}%, stop at ${Math.round((e.sl ?? RULES.stopLoss) * 100)}%${holdText(e.hold ?? RULES.maxHoldMin)}` : `take profit at +${Math.round(RULES.takeProfit * 100)}%, stop at ${Math.round(RULES.stopLoss * 100)}%${holdText(RULES.maxHoldMin)}`);

/** First rule this coin breaks, as a reason, or null if it passes them all. */
export function ruleBlocks(rules, f) {
  for (const r of rules || []) {
    const v = f ? f[r.key] : null;
    if (r.op === 'min' && !(v != null && v >= r.value)) return `${ruleText(r)} (it has ${v == null ? 'unknown' : fmtStat(r.key, v)})`;
    if (r.op === 'max' && v != null && v > r.value) return `${ruleText(r)} (it has ${fmtStat(r.key, v)})`;
  }
  return null;
}
export const variantBlocks = (v, f) => ruleBlocks(v.rules, f);

/** What a coin looked like when it was bought, from its DexScreener pair and RugCheck summary. */
export function featuresOf(pair, rc) {
  const n = (x) => (x == null || x === '' || isNaN(Number(x)) ? null : Number(x));
  const m5 = pair.txns?.m5 || {};
  const h1 = pair.txns?.h1 || {};
  const share = (t) => (n(t.buys) != null && n(t.buys) + n(t.sells) > 0 ? n(t.buys) / (n(t.buys) + n(t.sells)) : null);
  return {
    liq: n(pair.liquidity?.usd),
    ageMin: pair.pairCreatedAt ? Math.round((Date.now() - pair.pairCreatedAt) / 60000) : null,
    mcap: n(pair.marketCap ?? pair.fdv),
    vol5m: n(pair.volume?.m5),
    vol1h: n(pair.volume?.h1),
    chg5m: n(pair.priceChange?.m5) != null ? n(pair.priceChange.m5) / 100 : null,
    chg1h: n(pair.priceChange?.h1) != null ? n(pair.priceChange.h1) / 100 : null,
    chg6h: n(pair.priceChange?.h6) != null ? n(pair.priceChange.h6) / 100 : null,
    buyShare5m: share(m5),
    buyShare1h: share(h1),
    txns5m: n(m5.buys) != null ? n(m5.buys) + n(m5.sells) : null,
    rcScore: rc ? n(rc.score_normalised ?? rc.score) : null,
    rcWarnings: rc && Array.isArray(rc.risks) ? rc.risks.filter((r) => String(r.level).toLowerCase() === 'warn').length : null,
    socials: (pair.info?.socials?.length || 0) + (pair.info?.websites?.length || 0),
    boosts: n(pair.boosts?.active) || 0,
  };
}

/** Exit decision on the after-costs change `ch`. Trailing variants move the stop up with the peak. */
export function exitFor(exit, p, ch, heldMin) {
  if (exit === 'trail') {
    p.peakCh = Math.max(p.peakCh ?? ch, ch);
    let stop = RULES.stopLoss;
    if (p.peakCh >= 0.2) stop = Math.max(0, (1 + p.peakCh) * 0.8 - 1);
    if (ch <= stop) return stop > RULES.stopLoss ? (stop === 0 ? 'break-even stop' : 'trailing stop') : 'stop loss';
    return RULES.maxHoldMin > 0 && heldMin >= RULES.maxHoldMin ? `time stop (${RULES.maxHoldMin} min)` : null;
  }
  const tp = exit && typeof exit === 'object' && exit.tp != null ? exit.tp : RULES.takeProfit;
  const sl = exit && typeof exit === 'object' && exit.sl != null ? exit.sl : RULES.stopLoss;
  const hold = exit && typeof exit === 'object' && exit.hold != null ? exit.hold : RULES.maxHoldMin;
  return ch >= tp ? 'take profit' : ch <= sl ? 'stop loss' : hold > 0 && heldMin >= hold ? `time stop (${hold} min)` : null;
}

/* ======================================================================================
 * Learning (pure, exported for tests)
 * The owner's rules: under 30 trades is noise; a change must hold on older AND newer trades;
 * the bot may only TIGHTEN entries by itself; exits, loosening, size and limits need the owner;
 * every change is re-checked after 30 more trades and undone if it didn't help.
 * ==================================================================================== */
export const LEARN = { minTrades: 30, minEdge: 0.5, searchMin: 40, keepShare: 0.5, maxBooks: 6, recheckAfter: 30 };
const perTrade = (a) => (a.length ? a.reduce((x, t) => x + t.pnl, 0) / a.length : 0);
const halves = (a) => {
  const s = a.slice().sort((x, y) => x.t - y.t);
  const m = Math.floor(s.length / 2);
  return [s.slice(0, m), s.slice(m)];
};

/** Does challenger `v` beat baseline `b` (closed trades)? Needs 30+ each and a lead in both halves. */
export function beats(v, b) {
  if (v.length < LEARN.minTrades || b.length < LEARN.minTrades) return null;
  const all = [...v.map((t) => t.t), ...b.map((t) => t.t)].sort((x, y) => x - y);
  const mid = all[Math.floor(all.length / 2)];
  const part = (a, early) => a.filter((t) => (early ? t.t < mid : t.t >= mid));
  const d1 = perTrade(part(v, true)) - perTrade(part(b, true));
  const d2 = perTrade(part(v, false)) - perTrade(part(b, false));
  const d = perTrade(v) - perTrade(b);
  return { d, d1, d2, wins: d >= LEARN.minEdge && d1 > 0 && d2 > 0, loses: d <= -LEARN.minEdge && d1 < 0 && d2 < 0 };
}

/** Search past trades for one stat threshold that would have cut losers on older AND newer trades. */
export function searchRule(trades, skip = () => false) {
  const tr = trades.filter((t) => t.feat);
  if (tr.length < LEARN.searchMin) return null;
  const H = halves(tr);
  let best = null;
  for (const key of Object.keys(STAT)) {
    const vals = tr.map((t) => t.feat[key]).filter((v) => v != null && isFinite(v)).sort((a, b) => a - b);
    if (vals.length < LEARN.minTrades) continue;
    for (const q of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const value = vals[Math.floor(q * (vals.length - 1))];
      for (const op of ['max', 'min']) {
        const rule = { key, op, value };
        if (skip(rule)) continue;
        let score = Infinity;
        for (const h of H) {
          const kept = h.filter((t) => !ruleBlocks([rule], t.feat));
          const d = perTrade(kept) - perTrade(h);
          if (kept.length < Math.max(8, h.length * LEARN.keepShare) || d < LEARN.minEdge) {
            score = -Infinity;
            break;
          }
          score = Math.min(score, d);
        }
        if (score > 0 && (!best || score > best.score)) best = { rule, score, kept: tr.filter((t) => !ruleBlocks([rule], t.feat)).length, n: tr.length };
      }
    }
  }
  return best;
}

/** One step stricter than a rule that just won. */
export function tighter(r) {
  const v = r.op === 'min' ? (r.key.startsWith('buyShare') ? Math.min(0.95, r.value + 0.1) : r.value * 1.6) : r.value >= 0 ? r.value * 0.6 : r.value * 1.4;
  return { key: r.key, op: r.op, value: v };
}
const SCAN_MS = 60_000;
const GT = 'https://api.geckoterminal.com/api/v2/networks/solana';
const GT_MS = 3 * 60_000; // GeckoTerminal allows 30 calls a minute, shared with the copy bot: stay light
const RETRY_MIN = [5, 15, 30, 60]; // re-check a coin that was only "too early" after this many minutes
const NOT_TOKENS = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);

/** Token mints from a GeckoTerminal pools list (the base token of each pool, skipping SOL and stablecoins). */
export function gtMints(j) {
  const out = [];
  for (const p of (j && j.data) || []) {
    const id = p?.relationships?.base_token?.data?.id || '';
    const mint = id.replace(/^solana_/, '');
    if (mint && !NOT_TOKENS.has(mint) && !out.includes(mint)) out.push(mint);
  }
  return out;
}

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
  out.all = new Map(); // token -> every pair seen, so a position can stay on the pool it was bought in
  for (let i = 0; i < addresses.length; i += 30) {
    const batch = addresses.slice(i, i + 30);
    const pairs = (await getJSON(`${DS}/tokens/v1/solana/${batch.join(',')}`)) || [];
    for (const p of Array.isArray(pairs) ? pairs : []) {
      const a = p.baseToken && p.baseToken.address;
      if (!a || !batch.includes(a) || !p.priceUsd) continue;
      const cur = out.get(a);
      if (!cur || (p.liquidity?.usd || 0) > (cur.liquidity?.usd || 0)) out.set(a, p);
      (out.all.get(a) || out.all.set(a, []).get(a)).push(p);
    }
  }
  return out;
}
/** The pair for an open position: the pool it was bought in when it's still listed, else the deepest. */
const pairOf = (map, p) => (p.pair && map.all && (map.all.get(p.addr) || []).find((x) => x.pairAddress === p.pair)) || map.get(p.addr);

/**
 * A price that drops more than 60% from the last one in a single check is treated as suspect: it is
 * acted on only if it is still there 20 seconds later. Wrong reads (a different pool, a glitch) sold
 * ACR at -100% and EXEN at -89% in $900k+ pools; a real crash still gets sold, 20 seconds later.
 */
export function acceptPrice(p, next, now = Date.now()) {
  if (!(p.price > 0) || next >= p.price * 0.4) {
    p.suspectSince = 0;
    return true;
  }
  if (!p.suspectSince) p.suspectSince = now;
  return now - p.suspectSince >= 20_000;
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

  const newBook = (def) => ({ id: def.id, def, startedAt: Date.now(), cash: RULES.startCash, open: [], closed: [], peak: RULES.startCash, maxDD: 0 });
  const freshVariants = () => VARIANTS.map((v) => newBook(v));
  const freshLearn = () => ({ rules: [], exit: env('TRADER_EXIT', 'trail') === 'fixed' ? null : 'trail', // owner approved letting winners run, Dec 2
     changes: [], proposals: [], alerts: [], tried: [], nextId: 1, lastRun: 0, said100: false });
  const fresh = () => ({
    v: 1, running: true, startedAt: Date.now(), start: RULES.startCash, cash: RULES.startCash,
    open: [], closed: [], equity: [], thoughts: [], skipped: [], seen: [], names: {}, variants: freshVariants(), learn: freshLearn(), retry: {}, sources: {}, checkedAt: [], cooldown: {}, ownerMinAge: Date.now(), ownerHold30: Date.now(), ownerLiq50: Date.now(), ownerNoHold: Date.now(),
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
    if (pnl <= 0) s.cooldown[p.addr] = Date.now() + RULES.cooldownHours * 3.6e6;
    if (pnl > 0) {
      s.stats.wins++;
      s.stats.gw += pnl;
    } else s.stats.gl -= pnl;
    s.closed.push({ sym: p.sym, addr: p.addr, url: p.url, pnl, pct: pnl / p.size, why, held: Math.round((Date.now() - p.openedAt) / 1000), t: Date.now(), entry: p.entryRaw, exit: p.price, feat: p.feat || null, after: p.price > 0 ? { max: p.price, min: p.price, last: p.price, done: false } : null });
    if (s.closed.length > 200) s.closed.splice(0, s.closed.length - 200);
    think(`Sold ${p.sym} on ${why}: ${pnl >= 0 ? '+' : ''}${usd(pnl)} (${pct(pnl / p.size)}).`);
  }

  // Variant books: same fills, fees and exit math as the bot, with pretend money.
  function vSell(book, p, why) {
    const value = p.qty * p.price;
    const proceeds = Math.max(0, value * (1 - RULES.fee - impact(value, p.liq)));
    book.cash += proceeds;
    book.open = book.open.filter((x) => x !== p);
    book.closed.push({ sym: p.sym, addr: p.addr, pnl: proceeds - p.size, pct: proceeds / p.size - 1, why, t: Date.now(), held: Math.round((Date.now() - p.openedAt) / 1000) });
    if (book.closed.length > 300) book.closed.shift();
  }
  function updateVariants(map) {
    for (const book of s.variants) {
      const v = book.def;
      for (const p of book.open.slice()) {
        const pair = pairOf(map, p);
        if (!pair || !(Number(pair.liquidity?.usd) > 0)) {
          p.missingSince = p.missingSince || Date.now();
          if (Date.now() - p.missingSince >= 60_000) {
            p.price = 0;
            vSell(book, p, 'liquidity pulled');
          }
          continue;
        }
        p.missingSince = 0;
        if (!acceptPrice(p, Number(pair.priceUsd))) continue;
        p.price = Number(pair.priceUsd);
        p.liq = Number(pair.liquidity.usd);
        const value = p.qty * p.price;
        const ch = (value * (1 - RULES.fee - impact(value, p.liq))) / p.size - 1;
        const why = exitFor(v.exit || s.learn.exit || 'fixed', p, ch, (Date.now() - p.openedAt) / 60000);
        if (why) vSell(book, p, why);
      }
      const eq = book.cash + book.open.reduce((a, p) => a + p.qty * p.price, 0);
      book.peak = Math.max(book.peak, eq);
      book.maxDD = Math.max(book.maxDD, (book.peak - eq) / book.peak);
    }
  }

  async function updateOpen() {
    const vOpen = s.variants.flatMap((b) => b.open.map((p) => p.addr));
    if (!s.open.length && !vOpen.length) return;
    const snapshot = s.open.slice();
    // Recently sold coins ride along in the same request, so after-sale highs aren't missed.
    const sold = afterDue().map((c) => c.addr);
    const map = await pairsFor([...new Set([...snapshot.map((p) => p.addr), ...vOpen, ...sold])].slice(0, 30));
    updateVariants(map);
    trackAfter(map);
    const keep = [];
    for (const p of snapshot) {
      if (!s.open.includes(p)) continue; // sold by hand while prices were loading
      const pair = pairOf(map, p);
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
      if (!acceptPrice(p, Number(pair.priceUsd))) {
        if (p.suspectSince && !p.suspectNoted) {
          p.suspectNoted = true;
          think(`${p.sym}: price read ${(Number(pair.priceUsd) / p.price - 1) * 100 > -100 ? ((Number(pair.priceUsd) / p.price - 1) * 100).toFixed(0) : '-100'}% in one check. Waiting 20 seconds to confirm before acting.`);
        }
        keep.push(p);
        continue;
      }
      p.suspectNoted = false;
      p.price = Number(pair.priceUsd);
      p.liq = Number(pair.liquidity.usd);
      // Judge exits on what selling now would actually return, after the fee and slippage,
      // so a -20% stop lands near -20% in the record instead of a couple of points worse.
      const value = p.qty * p.price;
      const ch = (value * (1 - RULES.fee - impact(value, p.liq))) / p.size - 1;
      const heldMin = (Date.now() - p.openedAt) / 60000;
      const why = exitFor(s.learn.exit || 'fixed', p, ch, heldMin);
      if (why) sell(p, why);
      else keep.push(p);
    }
    s.open = keep.concat(s.open.filter((p) => !snapshot.includes(p)));
  }

  // Coin sources: DexScreener's new profiles, latest and top boosts every minute; GeckoTerminal's
  // newest and trending Solana pools every 3 minutes (those already have real pools).
  let lastGT = 0;
  async function discover() {
    lastScan = Date.now();
    const jobs = [
      ['profiles', getJSON(`${DS}/token-profiles/latest/v1`)],
      ['boosts', getJSON(`${DS}/token-boosts/latest/v1`)],
      ['topBoosts', getJSON(`${DS}/token-boosts/top/v1`)],
    ];
    if (Date.now() - lastGT >= GT_MS) {
      lastGT = Date.now();
      jobs.push(['gtNew', getJSON(`${GT}/new_pools?page=1`)], ['gtTrending', getJSON(`${GT}/trending_pools?page=1`)]);
    }
    const lists = await Promise.allSettled(jobs.map((x) => x[1]));
    const seen = new Set(s.seen);
    let added = 0;
    lists.forEach((r, i) => {
      if (r.status !== 'fulfilled' || !r.value) return;
      const src = jobs[i][0];
      const mints = src.startsWith('gt') ? gtMints(r.value) : (Array.isArray(r.value) ? r.value : []).filter((x) => x.chainId === 'solana' && x.tokenAddress).map((x) => x.tokenAddress);
      for (const m of mints) {
        if (seen.has(m) || queue.includes(m)) continue;
        queue.push(m);
        seen.add(m);
        s.sources[src] = (s.sources[src] || 0) + 1;
        added++;
      }
    });
    if (lists.slice(0, 3).every((r) => r.status === 'rejected')) throw new Error(`DexScreener: ${lists[0].reason.message}`);
    return added;
  }

  // "Too early" coins (no pool yet, a thin pool, little volume) get looked at again later instead
  // of being dropped for good. The rules don't change; the coin just gets another chance to meet them.
  function scheduleRetry(addr) {
    const r = s.retry[addr] || { tries: 0, first: Date.now() };
    if (r.tries >= RETRY_MIN.length) {
      delete s.retry[addr];
      return false;
    }
    r.next = r.first + RETRY_MIN[r.tries] * 60000;
    r.tries++;
    s.retry[addr] = r;
    return true;
  }
  function queueRetries() {
    const now = Date.now();
    const due = Object.entries(s.retry).filter(([, r]) => r.next <= now).sort((a, b) => a[1].next - b[1].next).slice(0, 20);
    for (const [addr] of due) if (!queue.includes(addr)) queue.unshift(addr);
    const keys = Object.keys(s.retry);
    if (keys.length > 800) for (const k of keys.slice(0, keys.length - 800)) delete s.retry[k];
  }

  function skip(pair, addr, reason, early = false) {
    const again = !!s.retry[addr]; // a re-check of a coin already counted once
    const later = early && scheduleRetry(addr);
    if (!early) delete s.retry[addr];
    s.checkedAt.push(Date.now());
    if (again) return; // keep the log and the accuracy check to the first look
    s.stats.scanned++;
    const price = pair && Number(pair.priceUsd);
    if (price > 0) {
      s.skipped.push({ addr, sym: ticker(pair).slice(1), url: pair.url, reason, price, t: Date.now() });
      if (s.skipped.length > 300) s.skipped.splice(0, s.skipped.length - 300);
    }
    think(`Skipped ${pair ? ticker(pair) : addr.slice(0, 6) + '…'}: ${reason}${later ? '. Will look again in 5 minutes' : ''}.`);
  }

  async function evaluate(addrs) {
    const map = await pairsFor(addrs);
    for (const addr of addrs) {
      if (!s.seen.includes(addr)) s.seen.push(addr); // re-checks used to fill this and let coins be rediscovered
      const pair = map.get(addr);
      if (!pair) {
        skip(null, addr, 'no trading pair yet', true);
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
      // Lost on this coin recently? Don't buy it again for 24 hours (Warren, QI and PumpFrog were each
      // bought 5-6 times in a row, losing almost every time).
      if (s.cooldown[addr] > Date.now()) {
        skip(pair, addr, `lost on ${sym} ${Math.max(1, Math.round((Date.now() - (s.cooldown[addr] - RULES.cooldownHours * 3.6e6)) / 3.6e6))}h ago: no re-buy for ${RULES.cooldownHours} hours`);
        continue;
      }
      const liq = Number(pair.liquidity?.usd) || 0;
      const ageH = pair.pairCreatedAt ? (Date.now() - pair.pairCreatedAt) / 3.6e6 : Infinity;
      const vol1h = Number(pair.volume?.h1) || 0;
      const tx = pair.txns?.h1 || { buys: 0, sells: 0 };
      if (liq < RULES.minLiquidity) { skip(pair, addr, `liquidity ${usd(liq)} is under ${usd(RULES.minLiquidity)}`, true); continue; }
      if (ageH > RULES.maxAgeHours) { skip(pair, addr, `pool is ${Math.round(ageH)}h old, not fresh`); continue; }
      if (ageH * 60 < RULES.minAgeMin) { skip(pair, addr, `pool is only ${Math.max(0, Math.round(ageH * 60))} min old (needs ${RULES.minAgeMin})`, true); continue; }
      if (vol1h < RULES.minVolume1h) { skip(pair, addr, `only ${usd(vol1h)} traded in the last hour`, true); continue; }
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

      if (s.retry[addr]) think(`${sym} passed on a re-check ${Math.round((Date.now() - s.retry[addr].first) / 60000)} min after it was first seen.`);
      delete s.retry[addr];
      s.checkedAt.push(Date.now());
      s.stats.scanned++;
      s.stats.passed++;
      const feat = featuresOf(pair, rc);
      const price0 = Number(pair.priceUsd);
      // Rules the bot learned (and kept) apply to it and to every rule test built on top of it.
      const learned = ruleBlocks(s.learn.rules, feat);
      if (learned) {
        skip(pair, addr, `learned rule: ${learned}`);
        continue;
      }
      for (const book of s.variants) {
        const v = book.def;
        if (variantBlocks(v, feat) || book.open.length >= RULES.maxOpen || book.cash < RULES.size || book.open.some((p) => p.addr === addr)) continue;
        const c = RULES.fee + impact(RULES.size, liq);
        book.cash -= RULES.size;
        book.open.push({ addr, sym, pair: pair.pairAddress, size: RULES.size, qty: (RULES.size * (1 - c)) / price0, entryRaw: price0, price: price0, liq, openedAt: Date.now() });
      }
      if (s.open.length >= RULES.maxOpen) { think(`${sym} passed every check, but ${RULES.maxOpen} positions are already open.`); continue; }
      if (s.cash < RULES.size) { think(`${sym} passed, but cash is under ${usd(RULES.size)}.`); continue; }
      if (!s.running) { think(`${sym} passed every check. Paused, so no buy.`); continue; }

      const price = Number(pair.priceUsd);
      const cost = RULES.fee + impact(RULES.size, liq);
      const qty = (RULES.size * (1 - cost)) / price;
      s.cash -= RULES.size;
      s.open.push({ addr, sym, pair: pair.pairAddress, name: pair.baseToken.name, url: pair.url, size: RULES.size, qty, entryRaw: price, price, liq, openedAt: Date.now(), rcScore: rc.score_normalised ?? rc.score ?? null, feat });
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

  // Follow each sold coin for 2 hours: did the take-profit leave money behind, did stops recover?
  const afterDue = () => s.closed.filter((c) => c.after && !c.after.done);
  function trackAfter(map) {
    for (const c of afterDue()) {
      if (!map.has(c.addr) && !map.fetchedAll) continue;
      const pair = map.get(c.addr);
      const px = pair && Number(pair.liquidity?.usd) > 0 ? Number(pair.priceUsd) : 0;
      c.after.max = Math.max(c.after.max, px);
      c.after.min = Math.min(c.after.min, px);
      c.after.last = px;
      if (Date.now() - c.t >= AFTER_MIN * 60000) c.after.done = true;
    }
  }
  async function followUpSold() {
    const due = afterDue();
    if (!due.length) return;
    const map = await pairsFor([...new Set(due.map((c) => c.addr))]);
    map.fetchedAll = true; // a coin missing from this answer has no pool left
    trackAfter(map);
  }

  let posBusy = false;
  async function checkPositions() {
    if (posBusy || !s || (!s.open.length && !s.variants.some((b) => b.open.length))) return;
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
      for (const [k, v] of Object.entries(s.cooldown)) if (v < Date.now()) delete s.cooldown[k];
      queueRetries();
      while (s.checkedAt.length && s.checkedAt[0] < Date.now() - 3600e3) s.checkedAt.shift();
      if (queue.length) await evaluate(queue.splice(0, 10));
      await followUpSkipped();
      await followUpSold();
      if (Date.now() - s.learn.lastRun >= 10 * 60000) {
        s.learn.lastRun = Date.now();
        learnStep();
      }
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

  const median = (a) => {
    const x = a.filter((v) => v != null && isFinite(v)).sort((p, q) => p - q);
    return x.length ? (x.length % 2 ? x[(x.length - 1) / 2] : (x[x.length / 2 - 1] + x[x.length / 2]) / 2) : null;
  };
  function statsOf(trades) {
    const wins = trades.filter((t) => t.pnl > 0);
    const gw = wins.reduce((a, t) => a + t.pnl, 0);
    const gl = -trades.filter((t) => t.pnl <= 0).reduce((a, t) => a + t.pnl, 0);
    return { n: trades.length, wins: wins.length, winRate: trades.length ? wins.length / trades.length : null, net: gw - gl, pf: gl > 0 ? gw / gl : gw > 0 ? null : 0, avgWin: wins.length ? gw / wins.length : null, avgLoss: trades.length - wins.length ? -gl / (trades.length - wins.length) : null };
  }
  function variantReport() {
    return s.variants.map((b) => {
      const v = b.def;
      const eq = b.cash + b.open.reduce((a, p) => a + p.qty * p.price, 0);
      return { id: b.id, name: v.name, desc: v.desc, startedAt: b.startedAt, equity: eq, open: b.open.length, maxDD: b.maxDD, ...statsOf(b.closed) };
    });
  }
  function afterReport() {
    const done = s.closed.filter((c) => c.after && c.after.done && c.exit > 0);
    const tp = done.filter((c) => c.pnl > 0); // winning exits: take-profits, or trailing/break-even stops in profit
    const sl = done.filter((c) => c.why === 'stop loss');
    return {
      tracking: s.closed.filter((c) => c.after && !c.after.done).length,
      takeProfits: tp.length,
      kept: tp.filter((c) => c.after.max >= c.exit * 1.5).length, // kept going +50% or more after we sold
      tpMedianMore: median(tp.map((c) => c.after.max / c.exit - 1)),
      tpMedianLast: median(tp.map((c) => c.after.last / c.exit - 1)),
      stops: sl.length,
      recovered: sl.filter((c) => c.after.max >= c.entry).length, // got back to our entry price after the stop
      dead: sl.filter((c) => c.after.last === 0 || c.after.last <= c.exit * 0.5).length,
      recent: done.slice(-12).reverse().map((c) => ({ sym: c.sym, why: c.why, exit: c.exit, entry: c.entry, max: c.after.max, last: c.after.last, t: c.t })),
    };
  }
  const FEATS = [
    ['liq', 'Pool size', 'usd'], ['ageMin', 'Pool age', 'min'], ['mcap', 'Market cap', 'usd'], ['vol5m', 'Volume, last 5 min', 'usd'],
    ['chg5m', 'Price change, 5 min', 'pct'], ['chg1h', 'Price change, 1 h', 'pct'], ['buyShare5m', 'Buys share, 5 min', 'share'],
    ['buyShare1h', 'Buys share, 1 h', 'share'], ['txns5m', 'Trades, last 5 min', 'n'], ['rcScore', 'RugCheck score', 'n'], ['rcWarnings', 'RugCheck warnings', 'n'], ['socials', 'Socials and websites', 'n'],
  ];
  function featureReport() {
    const withF = s.closed.filter((c) => c.feat);
    const w = withF.filter((c) => c.pnl > 0);
    const l = withF.filter((c) => c.pnl <= 0);
    return {
      n: withF.length, wins: w.length, losses: l.length,
      rows: FEATS.map(([k, label, kind]) => ({ key: k, label, kind, winners: median(w.map((c) => c.feat[k])), losers: median(l.map((c) => c.feat[k])) })),
    };
  }

  function logChange(what, evidence, extra = {}) {
    const c = { id: s.learn.nextId++, t: Date.now(), date: new Date().toISOString().slice(0, 10), what, evidence, tradesAt: s.stats.n, ...extra };
    s.learn.changes.push(c);
    if (s.learn.changes.length > 100) s.learn.changes.shift();
    think(`Change: ${what}. Evidence: ${evidence}`);
    return c;
  }
  function alertOwner(msg) {
    s.learn.alerts.push({ t: Date.now(), msg });
    if (s.learn.alerts.length > 30) s.learn.alerts.shift();
    think(msg);
  }
  const sig = (r) => `${r.key}|${r.op}|${Number(r.value).toPrecision(2)}`;
  const describe = (def) => [...(def.rules || []).map(ruleText), def.exit ? exitText(def.exit) : null].filter(Boolean).join('; ');
  function addChallenger(def) {
    if (s.variants.length >= LEARN.maxBooks) return false;
    def.id = def.id || 'L' + s.learn.nextId++;
    s.variants.push(newBook(def));
    for (const r of def.rules || []) s.learn.tried.push({ sig: sig(r), t: Date.now() });
    think(`New rule test: ${def.name} (${def.desc})`);
    return true;
  }
  /** After the bot's rules change, every test restarts from the new rules so the comparison is fair. */
  function restartTests(keep) {
    s.variants = [newBook(VARIANTS[0]), ...keep.map((d) => {
      if (!d.id) d.id = 'L' + s.learn.nextId++;
      return newBook(d);
    })];
  }
  const fu = (x) => (x < 0 ? '-$' : '$') + Math.abs(x).toFixed(2);

  function learnStep() {
    const L = s.learn;
    const base = s.variants.find((b) => b.id === 'now');
    // 1. Rule tests: adopt a stricter entry rule that clearly beats the current rules; propose an
    //    exit change to the owner; retire a test that clearly loses.
    for (const b of s.variants.filter((x) => x.id !== 'now')) {
      const r = base && beats(b.closed, base.closed);
      if (!r) continue;
      if (r.wins && b.def.exit) {
        if (!L.proposals.some((p) => p.bookId === b.id && p.status === 'open')) {
          L.proposals.push({ id: L.nextId++, t: Date.now(), status: 'open', bookId: b.id, kind: 'exit', exit: b.def.exit, what: `Change exits to: ${exitText(b.def.exit)}`, evidence: `On the same coins, "${b.def.name}" made ${fu(r.d)} more per trade than the current rules over ${b.closed.length} vs ${base.closed.length} trades, and was ahead on both older (${fu(r.d1)}) and newer (${fu(r.d2)}) trades.` });
          alertOwner(`Proposal for you: ${b.def.name} is beating the current exits. Exit changes need your approval: open the Coin Bot dashboard.`);
        }
      } else if (r.wins && (b.def.rules || []).length) {
        const added = b.def.rules.filter((x) => !L.rules.some((y) => y.key === x.key && y.op === x.op && y.value === x.value));
        L.rules.push(...added.map((x) => ({ ...x, adoptedAt: Date.now(), tradesAt: s.stats.n })));
        logChange(`Adopted: ${added.map(ruleText).join('; ')}`, `On the same coins it made ${fu(r.d)} more per trade than the current rules (${b.closed.length} vs ${base.closed.length} trades) and was ahead on both older (${fu(r.d1)}) and newer (${fu(r.d2)}) trades. Re-check after ${LEARN.recheckAfter} more trades.`, { kind: 'adopt', rules: added, recheckAt: s.stats.n + LEARN.recheckAfter });
        // Restart the tests on the new rules: the other ideas again, plus one step stricter.
        const others = s.variants.filter((x) => x.id !== 'now' && x !== b).map((x) => x.def);
        const next = added.map((x) => {
          const t = tighter(x);
          return { name: `Stricter: ${ruleText(t)}`, desc: `One step past the rule just adopted: ${ruleText(t)}.`, rules: [t], learned: true };
        });
        restartTests([...others, ...next].slice(0, LEARN.maxBooks - 1));
        return; // one change at a time
      } else if (r.loses && b.closed.length >= LEARN.minTrades + 10) {
        s.variants = s.variants.filter((x) => x !== b);
        think(`Retired the rule test "${b.def.name}": it made ${fu(-r.d)} less per trade than the current rules, on both older and newer trades.`);
      }
    }
    // 2. Re-check each adopted rule 30 trades later; undo it if results didn't improve.
    for (const c of L.changes.filter((x) => x.kind === 'adopt' && !x.rechecked && s.stats.n >= x.recheckAt)) {
      c.rechecked = true;
      const closed = s.closed;
      const shift = s.stats.n - closed.length; // the record keeps the last 200 trades
      const before = closed.slice(Math.max(0, c.tradesAt - shift - LEARN.recheckAfter), c.tradesAt - shift);
      const after = closed.slice(c.tradesAt - shift, c.tradesAt - shift + LEARN.recheckAfter);
      if (before.length >= 10 && perTrade(after) <= perTrade(before)) {
        L.rules = L.rules.filter((x) => !c.rules.some((y) => y.key === x.key && y.op === x.op && y.value === x.value));
        logChange(`Undid: ${c.rules.map(ruleText).join('; ')}`, `In the ${after.length} trades after adopting it, profit per trade was ${fu(perTrade(after))} against ${fu(perTrade(before))} before: no improvement`, { kind: 'undo' });
        alertOwner(`Undid my earlier rule "${c.rules.map(ruleText).join('; ')}": it didn't improve results.`);
      } else think(`Re-checked "${c.rules.map(ruleText).join('; ')}": profit per trade ${fu(perTrade(after))} after vs ${fu(perTrade(before))} before. Keeping it.`);
    }
    for (const c of L.changes.filter((x) => x.kind === 'exit' && !x.rechecked && s.stats.n >= x.recheckAt)) {
      c.rechecked = true;
      const closed = s.closed.slice(-LEARN.recheckAfter);
      const earlier = s.closed.slice(-2 * LEARN.recheckAfter, -LEARN.recheckAfter);
      if (earlier.length >= 10 && perTrade(closed) <= perTrade(earlier)) {
        L.proposals.push({ id: L.nextId++, t: Date.now(), status: 'open', kind: 'exit', exit: c.prevExit || null, what: `Undo the exit change: go back to ${exitText(c.prevExit || 'fixed')}`, evidence: `In the ${closed.length} trades since the change, profit per trade was ${fu(perTrade(closed))} against ${fu(perTrade(earlier))} before.` });
        alertOwner('The exit change you approved has not improved results after 30 trades. Proposal: undo it. Open the Coin Bot dashboard.');
      }
    }
    // 3. Look for a new idea in the coin stats, and test it going forward.
    const recent = (r) => L.tried.some((x) => x.sig === sig(r) && Date.now() - x.t < 7 * 864e5) || L.rules.some((y) => y.key === r.key && y.op === r.op);
    if (s.variants.length < LEARN.maxBooks) {
      const found = searchRule(s.closed, recent);
      if (found) {
        addChallenger({ name: `Learned: ${ruleText(found.rule)}`, desc: `Found in the bot's last ${found.n} trades: keeping only coins with ${ruleText(found.rule)} would have kept ${found.kept} of them and made at least ${fu(found.score)} more per trade, on older and newer trades alike. Now tested going forward.`, rules: [found.rule], learned: true });
      }
    }
    // 4. After-sale data can suggest exit tests (adopting one still needs the owner).
    const A = afterReport();
    if (s.variants.length < LEARN.maxBooks && A.takeProfits >= 15 && A.kept / A.takeProfits >= 0.5 && !s.variants.some((b) => b.def.exit && b.def.exit.tp) && !L.tried.some((x) => x.sig === 'exit-tp')) {
      L.tried.push({ sig: 'exit-tp', t: Date.now() });
      addChallenger({ name: 'Learned: take profit at +80%', desc: `${A.kept} of ${A.takeProfits} take-profits kept climbing another 50%+ after the bot sold. Testing a higher take-profit.`, rules: [], exit: { tp: 0.8 }, learned: true });
    }
    if (s.variants.length < LEARN.maxBooks && A.stops >= 15 && A.recovered / A.stops >= 0.5 && !s.variants.some((b) => b.def.exit && b.def.exit.sl) && !L.tried.some((x) => x.sig === 'exit-sl')) {
      L.tried.push({ sig: 'exit-sl', t: Date.now() });
      addChallenger({ name: 'Learned: stop at -30%', desc: `${A.recovered} of ${A.stops} stopped-out coins came back to the entry price within 2 hours. Testing a wider stop.`, rules: [], exit: { sl: -0.3 }, learned: true });
    }
    // 5. Say it plainly after 100 trades if it isn't working.
    if (!L.said100 && s.stats.n >= 100 && s.stats.gw - s.stats.gl < 0) {
      L.said100 = true;
      alertOwner(`After ${s.stats.n} trades the coin bot is down ${fu(s.stats.gw - s.stats.gl)} after fees. It is not working; don't put real money on it as it stands.`);
    }
  }

  function decideProposal(id, approve) {
    const p = s.learn.proposals.find((x) => x.id === Number(id) && x.status === 'open');
    if (!p) return { error: 'That proposal is no longer open.' };
    p.status = approve ? 'approved' : 'rejected';
    p.decidedAt = Date.now();
    if (approve) {
      const prevExit = s.learn.exit;
      s.learn.exit = p.exit && p.exit !== 'fixed' ? p.exit : null;
      logChange(`Owner approved: ${p.what}`, p.evidence, { kind: 'exit', prevExit, recheckAt: s.stats.n + LEARN.recheckAfter });
      const b = s.variants.find((x) => x.id === p.bookId);
      if (b) restartTests(s.variants.filter((x) => x.id !== 'now' && x !== b).map((x) => x.def));
    } else {
      think(`Owner rejected: ${p.what}.`);
      s.variants = s.variants.filter((x) => x.id !== p.bookId);
    }
    save();
    return { ok: true };
  }

  function learnReport() {
    const L = s.learn;
    return {
      rules: L.rules.map((r) => ({ text: ruleText(r), adoptedAt: r.adoptedAt })),
      exit: exitText(L.exit || 'fixed'), exitChanged: !!L.exit,
      changes: L.changes.slice(-20).reverse(), proposals: L.proposals.filter((p) => p.status === 'open'), alerts: L.alerts.slice(-8).reverse(),
      lastRun: L.lastRun,
    };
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
      if (s.variants) for (const b of s.variants) if (!b.def) b.def = VARIANTS.find((v) => v.id === b.id) || { id: b.id, name: b.id, desc: '', rules: [] };
      if (!s.learn) {
        s.learn = freshLearn();
        think('Learning is on. Ideas found in the coin stats become new rule tests; a stricter entry rule that clearly beats the current rules on 30+ trades (older and newer) is adopted, logged and re-checked 30 trades later. Exit changes, loosening, size and limits need your approval.');
      }
      if (!s.variants) {
        s.variants = freshVariants();
        think('New: rule tests. Four rule variants and a fresh copy of the current rules each trade the same coins with their own pretend $250. Every buy also records what the coin looked like, and every sold coin is followed for 2 hours. Open positions are now checked every 2 seconds.');
      }
      if (!s.retry) {
        s.retry = {};
        s.sources = {};
        s.checkedAt = [];
        think('More coins: added DexScreener top boosts and GeckoTerminal new and trending Solana pools as sources, and coins that were only "too early" (no pool, thin pool, low volume) are looked at again at 5, 15, 30 and 60 minutes. Same rules.');
      }
      if (!s.ownerMinAge) {
        s.ownerMinAge = Date.now();
        s.variants = freshVariants(); // the bot's rules changed, so the rule tests restart on the new rules
        s.learn.changes.push({ id: s.learn.nextId++, t: Date.now(), date: new Date().toISOString().slice(0, 10), what: `Owner added: minimum pool age ${RULES.minAgeMin} minutes`, evidence: 'The 4 trades after more coin sources were added all lost ($41.85, one a -97% rug); every one was a pool 2-10 minutes old. Too-young coins are re-checked once they are old enough. Rule tests restarted on the new rules.', tradesAt: s.stats.n, kind: 'owner' });
        think(`New rule from you: skip pools younger than ${RULES.minAgeMin} minutes; they get re-checked once old enough. Rule tests restarted on the new rules.`);
      }
      if (!s.ownerHold30) {
        s.ownerHold30 = Date.now();
        s.learn.changes.push({ id: s.learn.nextId++, t: Date.now(), date: new Date().toISOString().slice(0, 10), what: `Owner changed the time stop to ${RULES.maxHoldMin} minutes (was 120)`, evidence: 'In run 1, 8 of 9 winners hit +40% within 17 minutes and no trade ever reached 120 minutes; of the 3 trades held past 30 minutes, 2 lost.', tradesAt: s.stats.n, kind: 'owner' });
        think(`Time stop is now ${RULES.maxHoldMin} minutes (was 120): every trade is sold after ${RULES.maxHoldMin} minutes no matter what.`);
      }
      if (!s.cooldown) {
        s.cooldown = {};
        // Seed from recent losses, and de-duplicate the seen list.
        for (const c of s.closed) if (c.pnl <= 0 && Date.now() - c.t < RULES.cooldownHours * 3.6e6) s.cooldown[c.addr] = c.t + RULES.cooldownHours * 3.6e6;
        s.seen = [...new Set(s.seen)];
        think(`Fixed two bugs: (1) a coin I lost on can't be bought again for ${RULES.cooldownHours} hours (Warren, QI and PumpFrog were re-bought 5-6 times); (2) a price drop over 60% in one check is confirmed for 20 seconds before acting, and each position stays on the pool it was bought in (bad reads sold ACR at -100% and EXEN at -89%).`);
      }
      if (!s.ownerNoHold && RULES.maxHoldMin <= 0) {
        s.ownerNoHold = Date.now();
        s.learn.changes.push({ id: s.learn.nextId++, t: Date.now(), date: new Date().toISOString().slice(0, 10), what: 'Owner removed the time stop (was 30 minutes)', evidence: 'With the trailing stop letting winners run, a fixed time limit would cut them off. Trades now close only on the -20% stop, the break-even stop or the trailing stop.', tradesAt: s.stats.n, kind: 'owner' });
        think('Time limit removed at your request: trades close only on the -20% stop, the break-even stop or the trailing stop.');
      }
      if (!s.ownerLiq50) {
        s.ownerLiq50 = Date.now();
        s.variants = freshVariants(); // the bot's rules changed: restart the tests on the new rules
        s.learn.changes.push({ id: s.learn.nextId++, t: Date.now(), date: new Date().toISOString().slice(0, 10), what: `Owner changed the minimum pool to $${RULES.minLiquidity.toLocaleString('en-US')} (was $10,000)`, evidence: 'Run 2: pools under $50k lost $97.04 over 31 trades (9 wins); pools of $50k+ made $2.09 over 11 (5 wins); rule test A ($50k+) was the only profitable test (+$5.33). Rule tests restarted: $100k pools, the old fixed exits, don\'t chase, fresh buying.', tradesAt: s.stats.n, kind: 'owner' });
        think(`New rule from you: only pools with $${RULES.minLiquidity.toLocaleString('en-US')}+ of liquidity. Exits now let winners run (you approved). Rule tests restarted on the new rules.`);
      }
      // Owner: 30 minutes only, no 60-minute comparison.
      if (s.variants.some((b) => b.id === 'H60')) {
        s.variants = s.variants.filter((b) => b.id !== 'H60');
        think('Removed the 60-minute rule test at your request: 30 minutes is the only time stop.');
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
        runs: s.runs || [], checkedLastHour: s.checkedAt.length, retrying: Object.keys(s.retry).length, sources: s.sources, variants: variantReport(), afterSale: afterReport(), features: featureReport(), checkEverySec: POS_MS / 1000, learning: learnReport(),
      };
    },
    tick, // exposed for tests
    decideProposal,
    _learn: () => learnStep(),
    _s: () => s,
    checkPositions, // exposed for tests
    /** Sell one open position now, at a fresh real price. */
    async sellNow(addr) {
      const p = s.open.find((x) => x.addr === addr);
      if (!p) return { error: 'That position is already closed.' };
      let pair;
      try {
        pair = pairOf(await pairsFor([addr]), p);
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
      // Keep what protects the next run: the copycat name memory and the coins waiting for a re-check.
      const keep = { names: s.names, retry: s.retry, cooldown: s.cooldown || {}, runs: (s.runs || []).concat({ startedAt: s.startedAt, endedAt: Date.now(), start: s.start, end: equityNow(), trades: s.stats.n, wins: s.stats.wins }) };
      s = { ...fresh(), ...keep };
      queue.length = 0; // rule tests and learning restart with the record
      think(`Reset to $250 paper money. Previous run: ${keep.runs[keep.runs.length - 1].trades} trades, ended at ${usd(keep.runs[keep.runs.length - 1].end)}. Copycat memory kept.`);
      save();
    },
  };
}
