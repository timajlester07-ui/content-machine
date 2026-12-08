// Forex calls & puts tracker (owner's plan, Dec 8): paper calls and puts on the 7 major pairs,
// New York morning only, scored at 5/15/30/60-minute expiries. No orders are placed anywhere:
// it reads OANDA practice prices, records each signal and checks the price at each expiry.
//
//   Rules:    server/fxsr.mjs PO_RULES (200 EMA trend, price at zigzag support/resistance, stochastic
//             turning from oversold/overbought; MACD dropped by the owner on Dec 8). Signals 8 AM - 2 PM
//             New York, Monday-Friday, on the 5, 15, 30 and 60-minute charts.
//   Paper:    $100 a call or put at an 85% payout (FX_PAYOUT): a win pays $85, a loss costs $100,
//             a tie returns the stake. Break-even is 54.1% wins.
//   News:     the week's economic calendar (high impact). A signal is skipped if high-impact news for
//             either currency is due within 60 minutes after it or came out in the 30 minutes before.
//             Skipped signals are still scored on the side, to show whether skipping helps.
//   Learning: every signal records what the chart looked like. It runs three rule variations next to
//             the owner's rules and reports which hours, pairs, charts and setups win. It proposes
//             changes once they hold up in both halves of the record; it never changes the owner's
//             rules by itself.

import { fxConfig } from './fxbot.mjs';
import { BINARY_RULES, PO_RULES, indicators, srSignal, zoned, enrich, trendAt, ema } from './fxsr.mjs';

const env = (k, d) => (process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);

export const CHARTS = [
  { id: '5m', gran: 'M5', mins: 5, htf: 'H1' },
  { id: '15m', gran: 'M15', mins: 15, htf: 'H1' },
  { id: '30m', gran: 'M30', mins: 30, htf: 'H1' },
  { id: '1h', gran: 'H1', mins: 60, htf: 'H4' },
];
export const BOOKS = {
  mine: { name: 'Your rules', rules: PO_RULES },
  noLevel: { name: 'A · S/R not required', rules: { ...PO_RULES, requireLevel: false } },
  withMacd: { name: 'B · MACD added back (old rules)', rules: BINARY_RULES },
  macdNotStoch: { name: 'C · MACD instead of stochastic', rules: { ...BINARY_RULES, useStoch: false } },
  // Your rules plus one extra check (owner approved, Dec 8). These take a subset of your signals.
  htf: { name: 'D · + bigger chart agrees', check: 'htf' },
  rejection: { name: 'E · + rejection candle', check: 'rejection' },
  vol: { name: 'F · + normal volatility', check: 'vol' },
};
export const EXPIRIES = BINARY_RULES.expiries;
const TZ = BINARY_RULES.tz;
const FF_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

export function callsConfig() {
  const payout = Number(env('FX_PAYOUT', 0.85));
  return {
    stake: Number(env('FX_STAKE', 100)),
    payout,
    breakEven: 1 / (1 + payout),
    newsBeforeMin: 30, // news that came out up to 30 minutes before the signal
    newsAfterMin: Math.max(...EXPIRIES), // news due before the longest expiry ends
    // With last year's history loaded, a proposal must hold in the history AND in at least liveBook /
    // liveBucket live signals; without history it must hold in both halves of the live record.
    learn: { minBook: 50, minLead: 0.05, minBucket: 30, badRate: 0.42, warnAfter: 100, liveBook: 30, liveBucket: 20 },
  };
}

/* ---------- pure helpers (exported for tests) ---------- */

/**
 * Records made before the MACD was dropped (rules v1) -> today's rule sets. The old "no MACD" test is
 * exactly today's rules, the old rules are B, the old "no stochastic" test is C. Old A (no level, with
 * MACD) has no match and is dropped; D/E/F are rebuilt from today's rules using each signal's checks.
 */
export function remapV1(list) {
  const out = [];
  const to = { mine: 'withMacd', noMacd: 'mine', noStoch: 'macdNotStoch' };
  for (const x of list) {
    if (!to[x.book]) continue;
    const book = to[x.book];
    const rec = { ...x, book, ...(x.id ? { id: x.id.replace(/^[^-]+/, book) } : {}) };
    out.push(rec);
    if (book !== 'mine' || !rec.checks) continue;
    for (const [id, b] of Object.entries(BOOKS)) {
      if (b.check && rec.checks[b.check]) out.push({ ...rec, book: id, ...(rec.id ? { id: rec.id.replace(/^[^-]+/, id) } : {}) });
    }
  }
  return out;
}
export const currencies = (pair) => pair.split('_');

/** High-impact events for either currency of the pair that sit too close to time t. */
export function newsNear(events, pair, t, cfg, impact = 'High') {
  const cur = currencies(pair);
  return (events || []).filter((e) => e.impact === impact && cur.includes(e.cur) && e.t >= t - cfg.newsBeforeMin * 60000 && e.t <= t + cfg.newsAfterMin * 60000);
}

export function parseCalendar(list) {
  return (list || [])
    .map((e) => ({ title: String(e.title || ''), cur: String(e.country || ''), t: Date.parse(e.date), impact: String(e.impact || '') }))
    .filter((e) => Number.isFinite(e.t) && e.cur);
}

/** Wins/losses/ties and paper P/L at expiry e. */
export function score(list, e, cfg) {
  let w = 0;
  let l = 0;
  let ties = 0;
  for (const s of list) {
    const r = s.res && s.res[e];
    if (!r) continue;
    if (r.r > 0) w++;
    else if (r.r < 0) l++;
    else ties++;
  }
  return { n: w + l, w, l, ties, rate: w + l ? w / (w + l) : null, pnl: w * cfg.payout * cfg.stake - l * cfg.stake };
}

/** [first, second] for "holds up in both": history vs live when there is history, else the two halves of time. */
export const halves = (list) => {
  const hist = list.filter((x) => x.seed);
  if (hist.length) return [hist, list.filter((x) => !x.seed)];
  const sorted = list.slice().sort((a, b) => a.t - b.t);
  const m = sorted.length >> 1;
  return [sorted.slice(0, m), sorted.slice(m)];
};
const liveOnly = (list) => list.filter((x) => !x.seed);

const depthBucket = (s) => {
  const f = s.features || {};
  if (f.stochExtreme == null) return null;
  const d = s.side === 'call' ? f.stochExtreme : 100 - f.stochExtreme;
  return d < 5 ? 'stochastic very deep (under 5 / over 95)' : d < 10 ? 'stochastic deep (5-10 / 90-95)' : 'stochastic 10-20 / 80-90';
};
const emaBucket = (s) => {
  const x = s.features && s.features.emaDistAtr;
  if (x == null) return null;
  return x < 1 ? 'close to the 200 EMA (under 1 ATR)' : x < 3 ? '1-3 ATR from the 200 EMA' : 'far from the 200 EMA (3+ ATR)';
};
export const BUCKETS = {
  chart: (s) => `${s.chart} chart`,
  pair: (s) => s.pair.replace('_', '/'),
  side: (s) => (s.side === 'call' ? 'calls' : 'puts'),
  hour: (s) => {
    const h = Math.floor(zoned(s.barT, TZ).minutes / 60);
    return `${h > 12 ? h - 12 : h}${h >= 12 ? ' PM' : ' AM'} hour`;
  },
  setup: depthBucket,
  trend: emaBucket,
  medium: (s) => (s.seed ? null : s.mediumNews ? 'medium news nearby' : 'no medium news nearby'),
  htf: (s) => (s.features && s.features.htf != null ? (s.features.htf ? 'bigger chart agrees' : 'bigger chart disagrees') : null),
  rejection: (s) => (s.features && s.features.rejection !== undefined ? (s.features.rejection ? `rejection candle (${s.features.rejection})` : 'no rejection candle') : null),
  vol: (s) => {
    const v = s.features && s.features.volRatio;
    if (v == null) return null;
    return v < 0.75 ? 'quiet market (under 0.75x usual)' : v > 1.75 ? 'fast market (over 1.75x usual)' : 'normal movement';
  },
};

/** Win rate by bucket at expiry e. */
export function breakdown(list, e, cfg) {
  const out = {};
  for (const [k, f] of Object.entries(BUCKETS)) {
    const g = {};
    for (const s of list) {
      const key = f(s);
      if (key == null) continue;
      (g[key] = g[key] || []).push(s);
    }
    out[k] = Object.entries(g)
      .map(([key, arr]) => ({ key, ...score(arr, e, cfg) }))
      .filter((x) => x.n)
      .sort((a, b) => b.n - a.n);
  }
  return out;
}

/**
 * Proposals for the owner. Only things that hold up in both halves of the record.
 * `byBook` maps book id -> its scored, not-news-skipped signals; `skipped` = owner's rules skipped for news.
 */
export function proposals(byBook, skipped, cfg) {
  const L = cfg.learn;
  const out = [];
  const mine = byBook.mine || [];
  const seeded = Object.values(byBook).some((l) => l.some((x) => x.seed));
  const where = seeded ? "in last year's history and in live signals" : 'in both halves of the record';
  // Both parts must have results; with history, the live part needs enough signals of its own.
  const both = (a, b, minLive) => a.n > 0 && b.n > 0 && (!seeded || b.n >= minLive);
  for (const e of EXPIRIES) {
    const base = score(mine, e, cfg);
    const [m1, m2] = halves(mine).map((h) => score(h, e, cfg));
    // A variation beats the owner's rules
    for (const [id, list] of Object.entries(byBook)) {
      if (id === 'mine' || !BOOKS[id]) continue;
      const v = score(list, e, cfg);
      if (v.n < L.minBook || base.n < L.minBook) continue;
      const [v1, v2] = halves(list).map((h) => score(h, e, cfg));
      if (!both(v1, v2, L.liveBook) || !both(m1, m2, L.liveBook)) continue;
      if (v1.rate - m1.rate >= L.minLead && v2.rate - m2.rate >= L.minLead && v.rate > cfg.breakEven) {
        out.push({ id: `book:${id}:${e}`, kind: 'variation', text: `${BOOKS[id].name} wins ${(v.rate * 100).toFixed(1)}% at ${e}-minute expiries vs ${(base.rate * 100).toFixed(1)}% for your rules (${v.n} vs ${base.n} signals), ahead ${where}. Switch to it?` });
      }
    }
    // A bucket that keeps losing under the owner's rules
    for (const [k, f] of Object.entries(BUCKETS)) {
      if (k === 'medium') continue;
      const groups = {};
      for (const s of mine) {
        const key = f(s);
        if (key != null) (groups[key] = groups[key] || []).push(s);
      }
      for (const [key, arr] of Object.entries(groups)) {
        const g = score(arr, e, cfg);
        if (g.n < L.minBucket) continue;
        const [g1, g2] = halves(arr).map((h) => score(h, e, cfg));
        if (!both(g1, g2, L.liveBucket)) continue;
        const rest = score(mine.filter((s) => f(s) !== key), e, cfg);
        if (g1.rate <= L.badRate && g2.rate <= L.badRate && rest.rate != null && rest.rate > g.rate + 0.05) {
          out.push({ id: `skip:${k}:${key}:${e}`, kind: 'skip', text: `${key}: ${(g.rate * 100).toFixed(1)}% wins at ${e}-minute expiries over ${g.n} signals (under ${L.badRate * 100}% ${where}), vs ${(rest.rate * 100).toFixed(1)}% for everything else. Stop taking these?` });
        }
      }
    }
    // Live only from here: the history has no news record.
    const live = score(liveOnly(mine), e, cfg);
    const sk = score(skipped, e, cfg);
    if (sk.n >= L.minBucket && live.n >= L.minBook && sk.rate >= live.rate + 0.05) {
      out.push({ id: `news:${e}`, kind: 'news', text: `Signals skipped for news won ${(sk.rate * 100).toFixed(1)}% at ${e}-minute expiries (${sk.n}) vs ${(live.rate * 100).toFixed(1)}% for the ones taken. The news skip isn't helping at this expiry.` });
    }
    if (live.n >= L.warnAfter && live.rate < cfg.breakEven) {
      out.push({ id: `warn:${e}:${Math.floor(live.n / 50)}`, kind: 'warn', text: `After ${live.n} live signals, your rules win ${(live.rate * 100).toFixed(1)}% at ${e}-minute expiries, under the ${(cfg.breakEven * 100).toFixed(1)}% needed to break even at a ${Math.round(cfg.payout * 100)}% payout.` });
    }
  }
  return out;
}

/* ======================================================================================
 * The tracker
 * ==================================================================================== */
export function createFxCalls({ readJSON, writeJSON, fetchImpl }) {
  const C = fxConfig();
  const cfg = callsConfig();
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  const configured = !!(C.token && C.account);
  const practiceOnly = /fxpractice\.oanda\.com/.test(C.base);
  let s = null;
  let seed = []; // last year's backtest signals (fxseed.json), read-only, used for learning
  let seedInfo = null;
  let busy = false;
  let lastError = '';
  let timer = null;
  const lastEnd = {}; // pair|chart -> end of the last candle evaluated
  const triedAt = {};

  const fresh = () => ({ v: 1, rulesV: 2, running: true, startedAt: Date.now(), signals: [], thoughts: [], news: { at: 0, events: [], error: '' }, proposals: [], seenProposals: {} });
  let dirty = false;
  const save = () => {
    dirty = false;
    return writeJSON('fxcalls.json', s).catch(() => {});
  };
  const think = (msg) => {
    s.thoughts.push({ t: Date.now(), msg });
    if (s.thoughts.length > 150) s.thoughts.splice(0, s.thoughts.length - 150);
    dirty = true;
  };
  const nice = (p) => p.replace('_', '/');
  const pxFmt = (pair, x) => Number(x).toFixed(pair.includes('JPY') ? 3 : 5);

  async function api(path) {
    const r = await doFetch(C.base + path, { headers: { authorization: `Bearer ${C.token}`, 'accept-datetime-format': 'RFC3339' }, signal: AbortSignal.timeout(20000) });
    const text = await r.text();
    let j = null;
    try {
      j = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    if (!r.ok) throw new Error(`OANDA ${r.status}: ${(j && j.errorMessage) || text.slice(0, 120)}`);
    return j;
  }
  async function candles(pair, gran, mins, count) {
    const j = await api(`/v3/instruments/${pair}/candles?granularity=${gran}&count=${count}&price=M`);
    return (j.candles || [])
      .filter((k) => k.complete !== false)
      .map((k) => {
        const t = Date.parse(k.time);
        return { t, end: t + mins * 60000, o: +k.mid.o, h: +k.mid.h, l: +k.mid.l, c: +k.mid.c };
      });
  }
  async function prices() {
    const j = await api(`/v3/accounts/${C.account}/pricing?instruments=${C.pairs.join(',')}`);
    const out = {};
    for (const p of j.prices || []) out[p.instrument] = { mid: (Number(p.bids[0].price) + Number(p.asks[0].price)) / 2, tradeable: p.tradeable !== false };
    return out;
  }
  async function priceAt(pair, ms) {
    // Close of the 1-minute candle that ends at ms.
    const j = await api(`/v3/instruments/${pair}/candles?granularity=M1&price=M&count=1&from=${new Date(ms - 60000).toISOString()}`);
    const k = (j.candles || [])[0];
    return k && Date.parse(k.time) === ms - 60000 ? Number(k.mid.c) : null;
  }

  async function refreshNews(now) {
    if (now - s.news.at < 60 * 60000 && s.news.events.length) return;
    if (now - (s.news.triedAt || 0) < 5 * 60000) return;
    s.news.triedAt = now;
    try {
      const r = await doFetch(FF_URL, { headers: { 'user-agent': 'Mozilla/5.0 (Jarvis)' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`calendar ${r.status}`);
      const events = parseCalendar(await r.json());
      if (!events.length) throw new Error('calendar empty');
      // Keep last week's events too (for signals near the week boundary), drop older.
      const keep = s.news.events.filter((e) => e.t > now - 8 * 864e5 && !events.some((x) => x.t === e.t && x.title === e.title));
      s.news = { at: now, events: [...keep, ...events].sort((a, b) => a.t - b.t), error: '' };
      dirty = true;
    } catch (e) {
      if (s.news.error !== e.message) think(`Couldn't load the economic calendar (${e.message}). ${s.news.events.length ? 'Using the copy from earlier.' : 'Signals are marked "news unknown" until it loads.'}`);
      s.news.error = e.message;
    }
  }

  const inWindow = (ms) => {
    const z = zoned(ms, TZ);
    return z.weekday !== 'Sat' && z.weekday !== 'Sun' && z.minutes >= BINARY_RULES.startMin && z.minutes < BINARY_RULES.endMin;
  };

  const htfCache = {};
  async function htfTrend(pair, gran, T) {
    const mins = gran === 'H4' ? 240 : 60;
    const key = `${pair}|${gran}`;
    let c = htfCache[key];
    if (!c || Date.now() - c.at > 5 * 60000) {
      const bars = await candles(pair, gran, mins, 400);
      c = htfCache[key] = { at: Date.now(), bars, e200: ema(bars.map((b) => b.c), BINARY_RULES.emaLen) };
    }
    return trendAt(c.bars, c.e200, T);
  }

  async function scanChart(ch, now, px) {
    const ms = ch.mins * 60000;
    const due = Math.floor(now / ms) * ms; // the candle ending here should be finished
    for (const pair of C.pairs) {
      const key = `${pair}|${ch.id}`;
      if ((lastEnd[key] || 0) >= due) continue;
      if (triedAt[key] && now - triedAt[key] < 15000) continue;
      triedAt[key] = now;
      const bars = await candles(pair, ch.gran, ch.mins, 1200);
      const last = bars[bars.length - 1];
      if (!last) continue;
      if (last.end < due && now - due < 120000) continue; // OANDA hasn't finished it yet; try again shortly
      const firstLook = lastEnd[key] == null;
      lastEnd[key] = Math.max(last.end, due);
      if (firstLook && now - last.end > ms) continue; // after a restart, don't act on an old candle
      if (now - last.end > 5 * 60000) continue; // stale: no fresh candle (market quiet or closed)
      if (!inWindow(last.end)) continue; // same window as the backtest: candles ending 8:00 to 1:59
      const i = bars.length - 1;
      const ind = indicators(bars, BINARY_RULES); // the variations share the indicators
      let htf; // the bigger chart's trend, fetched only when something fires
      const made = {};
      for (const [id, book] of Object.entries(BOOKS)) {
        let sig;
        if (book.check) {
          // D/E/F: your rules' signal, only when its extra check passed
          if (!made.mine || !made.mine.checks || !made.mine.checks[book.check]) continue;
          sig = made.mine;
        } else {
          sig = srSignal(bars, ind, i, book.rules, null);
          if (sig.none) continue;
          if (htf === undefined) htf = await htfTrend(pair, ch.htf, last.end).catch(() => null);
          enrich(sig, bars, ind, i, htf, BINARY_RULES);
        }
        made[id] = sig;
        if (s.signals.some((x) => x.book === id && x.pair === pair && x.chart === ch.id && x.barT === last.end)) continue;
        const p = px[pair];
        if (!p || !p.tradeable) continue;
        const near = newsNear(s.news.events, pair, now, cfg);
        const medium = newsNear(s.news.events, pair, now, cfg, 'Medium');
        const rec = {
          id: `${id}-${pair}-${ch.id}-${last.end}`, book: id, pair, chart: ch.id, side: sig.side, barT: last.end, t: now, entry: p.mid,
          why: sig.why, features: sig.features, checks: sig.checks, level: sig.level,
          news: near.length ? near.map((e) => `${e.cur} ${e.title} at ${new Date(e.t).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`) : null,
          newsUnknown: !s.news.events.length || undefined,
          mediumNews: medium.length > 0 || undefined,
          skip: near.length ? 'news' : null, res: {},
        };
        s.signals.push(rec);
        dirty = true;
        if (id === 'mine') {
          think(rec.skip
            ? `Skipped a ${rec.side.toUpperCase()} on ${nice(pair)} (${ch.id} chart): ${rec.news.join('; ')}. Scoring it on the side anyway.`
            : `${rec.side.toUpperCase()} ${nice(pair)} at ${pxFmt(pair, p.mid)} (${ch.id} chart): ${sig.why}.${rec.newsUnknown ? ' News calendar not loaded.' : ''}`);
        }
      }
    }
  }

  async function settle(now, px) {
    let lookups = 0;
    for (const sg of s.signals) {
      for (const e of EXPIRIES) {
        if (sg.res[e]) continue;
        const at = sg.t + e * 60000;
        if (at > now) continue;
        let x = null;
        if (now - at <= 60000 && px[sg.pair]) x = px[sg.pair].mid;
        else if (now - at < 3 * 864e5 && lookups < 30) {
          lookups++;
          x = await priceAt(sg.pair, Math.ceil(at / 60000) * 60000).catch(() => null);
        }
        if (x == null) {
          if (now - at > 864e5) sg.res[e] = { px: null, r: null, missed: true };
          continue;
        }
        const r = x === sg.entry ? 0 : (x > sg.entry) === (sg.side === 'call') ? 1 : -1;
        sg.res[e] = { px: x, r };
        dirty = true;
        if (sg.book === 'mine' && !sg.skip && e === Math.max(...EXPIRIES)) {
          const parts = EXPIRIES.map((k) => `${k}m ${sg.res[k] && sg.res[k].r != null ? (sg.res[k].r > 0 ? 'won' : sg.res[k].r < 0 ? 'lost' : 'tie') : '—'}`).join(', ');
          think(`${sg.side.toUpperCase()} ${nice(sg.pair)} (${sg.chart}) from ${pxFmt(sg.pair, sg.entry)}: ${parts}.`);
        }
      }
    }
  }

  function learn() {
    const byBook = {};
    for (const id of Object.keys(BOOKS)) byBook[id] = [...seed.filter((x) => x.book === id), ...s.signals.filter((x) => x.book === id && !x.skip)];
    const skipped = s.signals.filter((x) => x.book === 'mine' && x.skip);
    const list = proposals(byBook, skipped, cfg);
    for (const p of list) {
      if (!s.seenProposals[p.id]) {
        s.seenProposals[p.id] = Date.now();
        think(`${p.kind === 'warn' ? 'Warning' : 'Proposal'}: ${p.text}`);
      }
    }
    s.proposals = list;
  }

  async function tick() {
    if (busy || !s || !configured || !practiceOnly) return;
    busy = true;
    try {
      const now = Date.now();
      const pending = s.signals.some((x) => EXPIRIES.some((e) => !x.res[e]));
      const open = inWindow(now);
      const z = zoned(now, TZ);
      const nearWindow = z.weekday !== 'Sat' && z.weekday !== 'Sun' && z.minutes >= BINARY_RULES.startMin - 90 && z.minutes < BINARY_RULES.endMin + 5;
      if (nearWindow || !s.news.events.length) await refreshNews(now);
      if (open || pending) {
        const px = await prices();
        if (open && s.running) for (const ch of CHARTS) await scanChart(ch, now, px);
        await settle(now, px);
        learn();
      }
      lastError = '';
    } catch (e) {
      lastError = e.name === 'TimeoutError' ? 'OANDA timed out' : e.message;
      const last = s.thoughts[s.thoughts.length - 1];
      if (!last || !last.msg.startsWith('OANDA problem')) think(`OANDA problem: ${lastError}. Retrying.`);
    }
    if (s.signals.length > 8000) {
      s.signals.splice(0, s.signals.length - 8000);
      dirty = true;
    }
    busy = false;
    if (dirty) await save();
  }

  function view() {
    const now = Date.now();
    const mine = s.signals.filter((x) => x.book === 'mine');
    const taken = mine.filter((x) => !x.skip);
    const skipped = mine.filter((x) => x.skip);
    const grid = {};
    for (const ch of [...CHARTS.map((c) => c.id), 'all']) {
      const l = ch === 'all' ? taken : taken.filter((x) => x.chart === ch);
      grid[ch] = Object.fromEntries(EXPIRIES.map((e) => [e, score(l, e, cfg)]));
    }
    const books = Object.entries(BOOKS).map(([id, b]) => {
      const l = s.signals.filter((x) => x.book === id && !x.skip);
      const h = seed.filter((x) => x.book === id);
      return {
        id, name: b.name, n: l.length, byExp: Object.fromEntries(EXPIRIES.map((e) => [e, score(l, e, cfg)])),
        hist: h.length, histByExp: Object.fromEntries(EXPIRIES.map((e) => [e, score(h, e, cfg)])),
      };
    });
    const learnList = [...seed.filter((x) => x.book === 'mine'), ...taken];
    const z = zoned(now, TZ);
    const today = s.news.events.filter((e) => e.impact === 'High' && C.pairs.some((p) => currencies(p).includes(e.cur)) && e.t > now - 3600e3 && e.t < now + 36 * 3600e3);
    return {
      configured: true, running: s.running, startedAt: s.startedAt, lastError,
      clock: { minutes: z.minutes, weekday: z.weekday, open: inWindow(now) },
      paper: { stake: cfg.stake, payout: cfg.payout, breakEven: cfg.breakEven },
      grid, skipped: Object.fromEntries(EXPIRIES.map((e) => [e, score(skipped, e, cfg)])), books,
      learn: Object.fromEntries(EXPIRIES.map((e) => [e, breakdown(learnList, e, cfg)])),
      history: seedInfo,
      proposals: s.proposals,
      news: { at: s.news.at, error: s.news.error, upcoming: today.slice(0, 20) },
      recent: mine.slice(-40).reverse(),
      variants: s.signals.filter((x) => x.book !== 'mine').slice(-30).reverse(),
      thoughts: s.thoughts.slice(-40),
      rules: { pairs: C.pairs, charts: CHARTS.map((c) => c.id), expiries: EXPIRIES, startMin: BINARY_RULES.startMin, endMin: BINARY_RULES.endMin, newsBeforeMin: cfg.newsBeforeMin, newsAfterMin: cfg.newsAfterMin },
    };
  }

  return {
    async start() {
      s = (await readJSON('fxcalls.json', null)) || fresh();
      if (s.v !== 1) s = fresh();
      if ((s.rulesV || 1) < 2) {
        // Owner dropped the MACD (Dec 8): carry the record over to the new rule sets.
        const had = s.signals.length;
        if (had) s.signals = remapV1(s.signals);
        s.rulesV = 2;
        if (had) think('Rules changed (your call): MACD dropped. Your rules are now 200 EMA trend + support/resistance + stochastic. The old rules (with MACD) keep running as rule test B. Earlier signals were moved to match.');
        dirty = true;
      }
      const sd = await readJSON('fxseed.json', null);
      if (sd && Array.isArray(sd.signals)) {
        const list = (sd.rulesV || 1) < 2 ? remapV1(sd.signals) : sd.signals;
        seed = list.filter((x) => BOOKS[x.book] && x.res).map((x) => ({ ...x, seed: true }));
        seedInfo = { n: seed.length, mine: seed.filter((x) => x.book === 'mine').length, days: sd.days, from: sd.from, createdAt: sd.createdAt };
      }
      if (configured && practiceOnly) {
        if (!s.thoughts.length) think(`Calls & puts tracker started: ${C.pairs.map(nice).join(', ')}, 8 AM-2 PM New York, paper $${cfg.stake} each at a ${Math.round(cfg.payout * 100)}% payout. No orders are placed.`);
        timer = setInterval(tick, 20_000);
        tick();
      }
    },
    stop: () => clearInterval(timer),
    tick,
    _s: () => s,
    state() {
      if (!configured) return { configured: false };
      if (!practiceOnly) return { configured: false, error: 'OANDA_BASE_URL points at a live account. Jarvis only reads prices from api-fxpractice.oanda.com.' };
      if (!s) return { configured: true, error: 'starting' };
      return view();
    },
    setRunning(v) {
      if (!s) return;
      s.running = !!v;
      think(v ? 'Resumed: taking signals again.' : 'Paused: no new signals. Open ones still get scored.');
      save();
    },
    reset() {
      const news = s ? s.news : undefined;
      s = fresh();
      if (news) s.news = news;
      think('Reset the record.');
      save();
    },
  };
}
