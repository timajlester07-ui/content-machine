// Forex calls & puts tracker (owner's plan, Dec 8): paper calls and puts on the 7 major pairs,
// New York morning only, scored at 5/15/30/60-minute expiries. No orders are placed anywhere:
// it reads OANDA practice prices, records each signal and checks the price at each expiry.
//
//   Rules:    server/fxsr.mjs PO_RULES (200 EMA trend, price at zigzag support/resistance, stochastic
//             turning from oversold/overbought; MACD dropped by the owner on Dec 8). Signals whenever the currency
//             market is open (Sunday 5 PM - Friday 5 PM New York, see inSession), on the 5, 15, 30 and 60-minute charts.
//   Entry:    (owner, Dec 10) not on the bounce candle: it waits for the next 5-minute candle to close and
//             enters then, on every chart. Test G keeps entering right on the bounce (the old way).
//   Idea:     "bet against big jumps" (server/fxjump.mjs), tested next to the rules, separate from them.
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
import { BINARY_RULES, PO_RULES, inSession, indicators, srSignal, zoned, enrich, trendAt, ema } from './fxsr.mjs';
import { JUMP_RULES, JUMP_GROUPS, JUMP_PAIRS, DRIVERS, findJumps, pullbackOf, jumpGroups, perAlert, asBet, moveZ, jumpDriver, driverText, strengthMeter } from './fxjump.mjs';
import { createSecondSource, compareRows } from './fxsecond.mjs';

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
  // Your rules' signal entered right on the bounce candle, the way it worked before Dec 10.
  bounceNow: { name: 'G · enter on the bounce candle (before Dec 10)', same: 'mine', now: true },
  // A separate idea, not a version of your rules: never proposed as a replacement for them.
  jumpFade: { name: 'Idea · bet against big 1-minute jumps', idea: 'jump' },
};
// Every rule set except G waits this long after the bounce candle before entering (owner, Dec 10).
export const WAIT_MIN = 5;
export const EXPIRIES = BINARY_RULES.expiries;
const TZ = BINARY_RULES.tz;
const FF_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

/* ---------- phone alerts (owner, Dec 17) ----------
 * The owner trades the jump bets by hand on Pocket Option. When a jump passes the chosen version, the
 * server pushes a phone notification through ntfy (free app; NTFY_TOPIC is a long random topic name
 * kept in the server's settings, never in the code). Nothing is placed anywhere. Several pairs jumping
 * in the same minute are one move, so they come as one alert, for the pickiest of them. Kept short on
 * the owner's request: PUT or CALL, the pair and the price (the trade is always a 15-minute expiry).
 * Alerts for other pairs keep coming while a trade runs; the same pair can't jump again for 15 minutes
 * (JUMP_RULES.gapMin).
 * Around each trade alert (owner, Dec 23), to him and the friends channel: a "Get ready" when the jump candle closes,
 * about a minute before the bet is known; a silent "No trade" if it came back first; and WON, LOST or TIE
 * at the 15-minute expiry, on the same prices as the results table. */
export const ALERT_EXPIRY = 15;
const RESULT_LATE = 30 * 60000; // a result this long after the expiry (the server was off) isn't pushed
export const ALERT_GROUPS = ['prime', 'still', 'best', 'oneCur', 'bestOne'];
const ALERT_RANK = ['bestOne', 'best', 'oneCur', 'prime', 'still'];
const alertRank = (rec) => {
  const i = ALERT_RANK.findIndex((g) => (rec.groups || []).includes(g));
  return i < 0 ? ALERT_RANK.length : i;
};
/** The notification for one minute's jumps (all passed the chosen version): the pickiest, then the biggest. */
export function jumpAlert(recs) {
  const top = [...recs].sort((a, b) => alertRank(a) - alertRank(b) || ((b.features || {}).jumpX || 0) - ((a.features || {}).jumpX || 0))[0];
  const px = Number(top.entry).toFixed(top.pair.includes('JPY') ? 3 : 5);
  return {
    top,
    title: `${top.side.toUpperCase()} ${top.pair.replace('_', '/')}`,
    message: `Price ${px}`,
    priority: 4,
    tags: [top.side === 'put' ? 'chart_with_downwards_trend' : 'chart_with_upwards_trend'],
  };
}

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

/**
 * Records made before the 5-minute wait (rules v2) -> today's rule sets. They all entered on the bounce
 * candle, so your rules' records become test G (which still enters that way); the rest have no match
 * (their rule sets now wait too) and are dropped.
 */
export function remapV2(list) {
  return list.filter((x) => x.book === 'mine').map((x) => ({ ...x, book: 'bounceNow', ...(x.id ? { id: x.id.replace(/^[^-]+/, 'bounceNow') } : {}) }));
}

/* History file (fxseed.json) v2: compact rows so a year of every rule set fits the 20MB import.
 * Row: [book, pair, chart, side 'c'/'p', barT, waitMin, results ('+' won, '-' lost, '0' tie, '.' none,
 * one per `exp`), features [stochExtreme, emaDistAtr, htf 1/0/null, rejection code, volRatio, wait 1/-1/0/null]]. */
const REJ = ['long lower wick', 'bullish engulfing', 'long upper wick', 'bearish engulfing'];
const tri = (v) => (v == null ? null : v ? 1 : 0);
export function packSeed(list, exp) {
  return list.map((x) => {
    const f = x.features || {};
    const res = exp.map((e) => {
      const r = x.res && x.res[e];
      return !r || r.r == null ? '.' : r.r > 0 ? '+' : r.r < 0 ? '-' : '0';
    }).join('');
    const feats = x.book === 'jumpFade' ? [f.jumpX ?? null, f.pull ?? null, f.driver ? DRIVERS.indexOf(f.driver) : null] : [f.stochExtreme ?? null, f.emaDistAtr ?? null, tri(f.htf), f.rejection ? REJ.indexOf(f.rejection) : f.rejection === null ? -1 : null, f.volRatio ?? null, f.wait ?? null];
    return [x.book, x.pair, x.chart, x.side === 'call' ? 'c' : 'p', x.barT, Math.round((x.t - x.barT) / 60000), res, feats];
  });
}
export function unpackSeed(sd, R = BINARY_RULES) {
  if (Array.isArray(sd.signals)) return sd.signals; // v1: full records
  const exp = sd.exp || EXPIRIES;
  return (sd.rows || []).map(([book, pair, chart, side, barT, wait, res, ft]) => {
    const r = {};
    exp.forEach((e, k) => {
      const ch = res[k];
      if (ch && ch !== '.') r[e] = { r: ch === '+' ? 1 : ch === '-' ? -1 : 0 };
    });
    let features;
    let checks;
    if (book === 'jumpFade') features = { jumpX: ft[0], pull: ft[1] ?? null, driver: ft[2] == null ? null : DRIVERS[ft[2]] };
    else {
      const [stochExtreme, emaDistAtr, htf, rej, volRatio, w] = ft;
      features = { stochExtreme, emaDistAtr, htf: htf == null ? null : !!htf, rejection: rej == null ? undefined : rej < 0 ? null : REJ[rej], volRatio, wait: w };
      checks = { htf: features.htf, rejection: !!features.rejection, vol: volRatio == null ? null : volRatio >= R.volLow && volRatio <= R.volHigh };
    }
    return { book, pair, chart, side: side === 'c' ? 'call' : 'put', barT, t: barT + wait * 60000, features, checks, res: r };
  });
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
  // The 5-minute candle it waited for: did price move the trade's way before entry?
  wait: (s) => {
    const w = s.features && s.features.wait;
    if (w == null) return null;
    return w > 0 ? 'wait candle went your way' : w < 0 ? 'wait candle went against you' : 'wait candle flat';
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
      if (id === 'mine' || !BOOKS[id] || BOOKS[id].idea) continue;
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
  const jumpBars = {}; // pair -> latest 1-minute candles (jump test + currency strength)
  let strength = null; // { at, list } currency strength meter, last hour
  const triedAt = {};

  const fresh = () => ({ v: 1, rulesV: 3, running: true, startedAt: Date.now(), signals: [], thoughts: [], news: { at: 0, events: [], error: '' }, proposals: [], seenProposals: {} });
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
  const etClock = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });

  /* ---------- phone alerts ---------- */
  const NTFY = { url: env('NTFY_URL', 'https://ntfy.sh').replace(/\/$/, ''), topic: env('NTFY_TOPIC', ''), click: env('PUBLIC_URL', '') };
  // A second channel he can give to friends: the trade messages only (heads-up, alert, result), never the site
  // address. His own topic also carries the morning message, so it is never used for this.
  const SHARE = env('FX_SHARE_TOPIC', '') === NTFY.topic ? '' : env('FX_SHARE_TOPIC', '');
  const SHARE_NOTE = 'Paper test, not financial advice.';
  let alertError = '';
  const alertedMin = new Map(); // jump minute -> when its alert went out (a late pair in the same minute is the same move)
  const alertsOf = () => (s.alerts ||= { on: true, group: 'prime', sent: 0, log: [] });
  async function push(msg) {
    if (!NTFY.topic) throw new Error('NTFY_TOPIC is not set on the server');
    const body = { topic: NTFY.topic, title: msg.title, message: msg.message, priority: msg.priority, tags: msg.tags };
    if (/^https:\/\//.test(NTFY.click)) body.click = NTFY.click;
    await post(body);
  }
  /** The friends copy, sent alongside his, so a slow or failed one never delays or marks his own. */
  function share(msg) {
    if (SHARE) post({ topic: SHARE, title: msg.title, message: `${msg.message}\n${SHARE_NOTE}`, priority: msg.priority, tags: msg.tags }).catch((e) => console.warn(`Friends alert: ${e.message}`));
  }
  async function post(body) {
    const r = await doFetch(NTFY.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`ntfy answered ${r.status}`);
  }
  async function sendJumpAlerts(recs, now) {
    const a = alertsOf();
    if (!a.on || !NTFY.topic) return;
    for (const [m, at] of alertedMin) if (now - at > 3600e3) alertedMin.delete(m);
    const byMin = new Map();
    for (const x of recs) {
      if (!(x.groups || []).includes(a.group) || now - x.t > 90000 || alertedMin.has(x.barT)) continue;
      if (!byMin.has(x.barT)) byMin.set(x.barT, []);
      byMin.get(x.barT).push(x);
    }
    for (const [m, list] of byMin) {
      alertedMin.set(m, now);
      const msg = jumpAlert(list);
      share(msg);
      const wait = { id: msg.top.id, title: msg.title, mine: false, friends: !!SHARE }; // who still gets the result
      try {
        await push(msg);
        const sentAt = Date.now();
        a.sent++;
        // lag: seconds from the moment the bet became known (the entry minute's close) to the push
        wait.mine = true;
        a.log.push({ id: msg.top.id, t: sentAt, title: msg.title, n: list.length, lag: Math.round((sentAt - msg.top.t) / 1000) });
        if (a.log.length > 20) a.log.splice(0, a.log.length - 20);
        alertError = '';
      } catch (e) {
        alertError = e.name === 'TimeoutError' ? 'ntfy timed out' : e.message;
      }
      if (wait.mine || wait.friends) (a.waiting ||= []).push(wait);
      dirty = true;
    }
  }

  const warned = new Map(); // jump minute -> the pairs in its "Get ready", until the trade alert or the all-clear
  /** Jumps whose candle just closed: the bet is only known a minute later, so this says get ready, not enter. */
  async function sendWarnings(list, now) {
    const a = alertsOf();
    if (!a.on || !NTFY.topic) return;
    const byMin = new Map();
    for (const x of list) {
      if (!x.groups.includes(a.group) || now - x.barT > 40000 || warned.has(x.barT) || alertedMin.has(x.barT)) continue;
      if (!byMin.has(x.barT)) byMin.set(x.barT, []);
      byMin.get(x.barT).push(x);
    }
    for (const [m, xs] of byMin) {
      xs.sort((x, y) => alertRank(x) - alertRank(y) || y.features.jumpX - x.features.jumpX);
      const [top, ...rest] = xs;
      warned.set(m, xs.map((x) => x.pair));
      const msg = {
        title: `Get ready: ${top.side.toUpperCase()} ${nice(top.pair)}${rest.length ? ` +${rest.length}` : ''}`,
        message: `Setting up now. Don’t enter yet: wait for the trade alert in about a minute.${rest.length ? ` Also ${rest.slice(0, 3).map((x) => nice(x.pair)).join(', ')}.` : ''}`,
        priority: 4,
        tags: ['eyes'],
      };
      share(msg);
      try {
        await push(msg);
        alertError = '';
      } catch (e) {
        if (!SHARE) warned.delete(m); // no all-clear for a warning that never arrived
        alertError = e.name === 'TimeoutError' ? 'ntfy timed out' : e.message;
      }
    }
  }
  /** Warned, but the next minute gave no trade: say so without a sound. */
  async function callOff(due) {
    for (const [m, pairs] of warned) {
      if (alertedMin.has(m)) warned.delete(m);
      else if (due > m && pairs.every((p) => (lastEnd[`${p}|jump`] || 0) > m)) {
        warned.delete(m);
        const msg = { title: `No trade: ${pairs.map(nice).slice(0, 2).join(', ')}`, message: 'The setup didn’t hold. Skip this one.', priority: 2, tags: ['no_entry_sign'] };
        share(msg);
        await push(msg).catch(() => {});
      }
    }
  }
  /** WON, LOST or TIE for each trade alert, once its 15 minutes are up. Kept in the record, so a restart can't lose one. */
  async function sendResults(now) {
    const a = alertsOf();
    for (const w of [...(a.waiting || [])]) {
      const sg = s.signals.find((x) => x.id === w.id);
      const res = sg && sg.res[ALERT_EXPIRY];
      if (sg && !res) continue;
      const row = a.log.find((x) => x.id === w.id);
      if (row && res && res.r != null) row.result = res.r;
      if (a.on && NTFY.topic && res && res.r != null && now - sg.t < ALERT_EXPIRY * 60000 + RESULT_LATE) {
        const msg = {
          title: `${res.r > 0 ? 'WON' : res.r < 0 ? 'LOST' : 'TIE'}: ${w.title}`,
          message: `Price ${pxFmt(sg.pair, sg.entry)} → ${pxFmt(sg.pair, res.px)} after ${ALERT_EXPIRY} minutes`,
          priority: 4,
          tags: [res.r > 0 ? 'white_check_mark' : res.r < 0 ? 'x' : 'heavy_minus_sign'],
        };
        if (w.friends) {
          share(msg);
          w.friends = false; // once, even if his own is retried
          dirty = true;
        }
        if (w.mine) {
          try {
            await push(msg);
            alertError = '';
          } catch (e) {
            alertError = e.name === 'TimeoutError' ? 'ntfy timed out' : e.message;
            continue; // try again on the next pass
          }
        }
      }
      a.waiting = a.waiting.filter((x) => x !== w);
      dirty = true;
    }
  }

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
    // Your rules' pairs plus every pair the jump test watches (the 21 crosses, Dec 11)
    const all = [...new Set([...C.pairs, ...JUMP_PAIRS])];
    const j = await api(`/v3/accounts/${C.account}/pricing?instruments=${all.join(',')}`);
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

  const inWindow = (ms) => inSession(ms, BINARY_RULES);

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
      if (!inWindow(last.end)) continue; // the signal window (market open, not at the 5 PM rollover)
      const i = bars.length - 1;
      const ind = indicators(bars, BINARY_RULES); // the variations share the indicators
      let htf; // the bigger chart's trend, fetched only when something fires
      const made = {};
      for (const [id, book] of Object.entries(BOOKS)) {
        if (book.idea) continue;
        let sig;
        if (book.check) {
          // D/E/F: your rules' signal, only when its extra check passed
          if (!made.mine || !made.mine.checks || !made.mine.checks[book.check]) continue;
          sig = made.mine;
        } else if (book.same) {
          // G: your rules' signal, entered at once
          if (!made[book.same]) continue;
          sig = made[book.same];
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
        // Everything but G waits for the next 5-minute candle to close, then enters (owner, Dec 10).
        const enterAt = book.now ? now : last.end + WAIT_MIN * 60000;
        const near = newsNear(s.news.events, pair, enterAt, cfg);
        const medium = newsNear(s.news.events, pair, enterAt, cfg, 'Medium');
        const rec = {
          id: `${id}-${pair}-${ch.id}-${last.end}`, book: id, pair, chart: ch.id, side: sig.side, barT: last.end, t: enterAt,
          entry: book.now ? p.mid : null, signalPx: p.mid,
          why: sig.why, features: { ...sig.features }, checks: sig.checks, level: sig.level,
          news: near.length ? near.map((e) => `${e.cur} ${e.title} at ${new Date(e.t).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`) : null,
          newsUnknown: !s.news.events.length || undefined,
          mediumNews: medium.length > 0 || undefined,
          skip: near.length ? 'news' : null, res: {},
        };
        s.signals.push(rec);
        dirty = true;
        if (id === 'mine') {
          think(rec.skip
            ? `Skipped a ${rec.side.toUpperCase()} setup on ${nice(pair)} (${ch.id} chart): ${rec.news.join('; ')}. Scoring it on the side anyway.`
            : `${rec.side.toUpperCase()} setup on ${nice(pair)} (${ch.id} chart, bounce candle closed at ${pxFmt(pair, p.mid)}): ${sig.why}. Waiting for the next 5-minute candle; enters at ${etClock(enterAt)}.${rec.newsUnknown ? ' News calendar not loaded.' : ''}`);
        }
      }
    }
  }

  /** Signals waiting for their 5-minute candle: enter at its close. */
  async function enterPending(now, px) {
    let lookups = 0;
    for (const sg of s.signals) {
      if (sg.entry != null || sg.missed || now < sg.t) continue;
      let x = null;
      if (now - sg.t <= 60000 && px[sg.pair]) x = px[sg.pair].mid;
      else if (now - sg.t < 3 * 864e5 && lookups < 30) {
        lookups++;
        x = await priceAt(sg.pair, sg.t).catch(() => null);
      }
      if (x == null) {
        if (now - sg.t > 864e5) {
          sg.missed = true;
          for (const e of EXPIRIES) sg.res[e] = { px: null, r: null, missed: true };
          dirty = true;
        }
        continue;
      }
      sg.entry = x;
      const w = x === sg.signalPx ? 0 : (x > sg.signalPx) === (sg.side === 'call') ? 1 : -1;
      sg.features = { ...(sg.features || {}), wait: w };
      dirty = true;
      if (sg.book === 'mine' && !sg.skip) {
        think(`${sg.side.toUpperCase()} ${nice(sg.pair)} at ${pxFmt(sg.pair, x)} (${sg.chart} chart), entered after the wait candle, which went ${w > 0 ? 'your way' : w < 0 ? 'against you' : 'nowhere'} (${pxFmt(sg.pair, sg.signalPx)} at the bounce).`);
      }
    }
  }

  /** "Bet against big jumps": 1-minute candles, every pair, once a minute. */
  async function scanJumps(now) {
    const due = Math.floor(now / 60000) * 60000;
    // 1. This minute's 1-minute candles for all 28 pairs (7 dollar pairs + 21 crosses)
    // Fetched 7 at a time and retried every few seconds until the minute's candle is final, so an alert
    // goes out within seconds of the minute closing (owner, Dec 17: entering 15-45 s late kept about 70%,
    // a minute late about 66%).
    const fresh = [];
    let fetched = 0;
    let failed = null;
    const todo = JUMP_PAIRS.filter((pair) => {
      const key = `${pair}|jump`;
      if ((lastEnd[key] || 0) >= due) return false;
      if (triedAt[key] && now - triedAt[key] < 2500) return false;
      triedAt[key] = now;
      return true;
    });
    const got = new Array(todo.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(7, todo.length) }, async () => {
      while (next < todo.length) {
        const k = next++;
        try {
          got[k] = await candles(todo[k], 'M1', 1, JUMP_RULES.lookback + 70);
        } catch (e) {
          got[k] = null;
          if (C.pairs.includes(todo[k]) && !failed) failed = e; // a dollar pair failing is an OANDA problem; a cross is skipped this minute
        }
      }
    }));
    for (let k = 0; k < todo.length; k++) {
      const pair = todo[k];
      const key = `${pair}|jump`;
      const bars = got[k];
      if (!bars) continue;
      fetched++;
      const last = bars[bars.length - 1];
      if (!last) continue;
      if (last.end < due && now - due < 60000) continue; // not finished yet; try again shortly
      lastEnd[key] = Math.max(last.end, due);
      jumpBars[pair] = bars;
      if (now - last.end > 2 * 60000) continue; // stale (market quiet or closed)
      fresh.push(pair);
    }
    if (fetched) strength = { at: now, list: strengthMeter(jumpBars, 60) };
    // Currency strength in the jump minute: one pair, one currency, or the whole market?
    const driverAt = (pair, bar) => jumpDriver(pair, bar.c > bar.o, (p) => {
      const b = jumpBars[p];
      if (!b) return null;
      const i = b.findIndex((x) => x.t === bar.t);
      return i < 0 ? null : moveZ(b, i);
    });
    // Never the same pair twice within 15 minutes, even across a restart (findJumps already does this on the candles)
    const recent = (pair, end) => s.signals.some((x) => x.book === 'jumpFade' && x.pair === pair && end - x.barT < JUMP_RULES.gapMin * 60000 && x.barT <= end);
    // 2. A jump in the candle before the last one, on any pair
    const made = [];
    for (const pair of fresh) {
      const bars = jumpBars[pair];
      const last = bars[bars.length - 1];
      const prev = bars[bars.length - 2];
      if (!prev || last.t !== prev.end || !inWindow(last.end)) continue;
      const j = findJumps(bars).find((x) => x.i === bars.length - 2);
      if (!j) continue;
      if (recent(pair, prev.end)) continue;
      const near = newsNear(s.news.events, pair, last.end, cfg);
      const pull = pullbackOf(prev, last);
      const st = driverAt(pair, prev);
      const rec = {
        id: `jumpFade-${pair}-1m-${prev.end}`, book: 'jumpFade', pair, chart: '1m', side: j.side, barT: prev.end, t: last.end, entry: last.c,
        why: `1-minute candle ${j.x}x the usual size ${j.side === 'put' ? 'up' : 'down'} at ${etClock(prev.t)}; betting it comes back`,
        features: { jumpX: j.x, jumpFrom: prev.o, jumpTo: prev.c, pull, driver: st.driver, aShare: st.a, bShare: st.b },
        news: near.length ? near.map((e) => `${e.cur} ${e.title} at ${etClock(e.t)}`) : null,
        skip: null, res: {},
      };
      rec.groups = jumpGroups(rec);
      s.signals.push(rec);
      made.push(rec);
      dirty = true;
      const how = pull < 0 ? 'price kept going the jump\'s way' : `price already gave back ${Math.round(pull * 100)}%`;
      const grade = JUMP_RULES.skipPairs.includes(pair)
        ? `${nice(pair)} is one of the 3 skipped pairs: recorded for comparison only.`
        : rec.groups.includes('bestOne') ? 'Passes the pickiest version (still going, good hours, one currency driving it).'
        : rec.groups.includes('best') ? 'Passes "still going + best hours", but both currencies were moving (market-wide), so not the pickiest version.'
        : rec.groups.includes('still') ? 'Passes the "still going" version (outside the best hours).'
        : 'Fails the "still going" check: the move already came back, so the pickier tests skip it.';
      think(`Jump: ${nice(pair)} moved ${j.x}x its usual 1-minute size ${j.side === 'put' ? 'up' : 'down'} (${pxFmt(pair, prev.o)} to ${pxFmt(pair, prev.c)}). Test bet against it: ${j.side.toUpperCase()} at ${pxFmt(pair, last.c)}, a minute later; ${how}. Strength: ${driverText(pair, st.driver)}. ${grade}${near.length ? ` News: ${rec.news.join('; ')}.` : ''}`);
    }
    if (made.length) await sendJumpAlerts(made, Date.now());
    await callOff(due);
    // 3. A jump in the candle that just closed: a trade may follow in a minute if it keeps going
    const forming = [];
    for (const pair of fresh) {
      const bars = jumpBars[pair];
      const last = bars[bars.length - 1];
      const t = last.end + 60000;
      if (!inWindow(t) || recent(pair, last.end)) continue;
      const j = findJumps(bars).find((x) => x.i === bars.length - 1);
      if (!j) continue;
      const rec = { pair, side: j.side, barT: last.end, t, features: { jumpX: j.x, pull: 0, driver: driverAt(pair, last).driver } };
      forming.push({ ...rec, groups: jumpGroups(rec) });
    }
    if (forming.length) await sendWarnings(forming, Date.now());
    if (failed) throw failed;
  }

  async function settle(now, px) {
    let lookups = 0;
    for (const sg of s.signals) {
      if (sg.entry == null) continue; // still waiting for its 5-minute candle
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
      const nearWindow = z.weekday !== 'Sat'; // the market runs Sunday evening to Friday evening
      if (nearWindow || !s.news.events.length) await refreshNews(now);
      if (open || pending) {
        const px = await prices();
        if (open && s.running) for (const ch of CHARTS) await scanChart(ch, now, px);
        await enterPending(now, px);
        await settle(now, px);
        await sendResults(now);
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

  /** The jump test on its own quick loop (every 3 s), so a slow chart scan never delays a phone alert. */
  let jumpBusy = false;
  let jumpTimer = null;
  async function jumpTick() {
    if (jumpBusy || !s || !configured || !practiceOnly || !s.running) return;
    const now = Date.now();
    if (!inWindow(now)) return;
    jumpBusy = true;
    try {
      await scanJumps(now);
    } catch (e) {
      const msg = e.name === 'TimeoutError' ? 'OANDA timed out' : e.message;
      if (!lastError) lastError = msg;
    }
    jumpBusy = false;
    if (dirty && !busy) await save();
  }

  /** Prime's alerts, one per minute: the live ones, or last year's. */
  const primeAlerts = (list, id = 'prime') => {
    const G = new Map();
    const gOf = (x) => { let g = G.get(x); if (!g) G.set(x, (g = jumpGroups(x))); return g; };
    return perAlert(list.filter((x) => x.book === 'jumpFade' && x.features && x.features.pull != null), (x) => gOf(x).includes(id), gOf);
  };
  const histPrime = {}; // last year's never change after start
  const histOf = (id) => (histPrime[id] ||= primeAlerts(seed, id));
  const second = createSecondSource({
    key: env('TWELVE_DATA_API_KEY', ''), readJSON, writeJSON, fetchImpl,
    queue: () => (s ? [...primeAlerts(s.signals).reverse(), ...[...histOf('prime')].reverse()] : []),
  });
  /** The same Prime alerts on both price sources, 15-minute results. */
  function secondView() {
    const rows = second.rows();
    return {
      ...second.status(),
      rows: ['prime', 'primeDay', 'primeRoll'].map((id) => {
        const live = primeAlerts(s.signals, id);
        const hist = histOf(id);
        return { id, name: JUMP_GROUPS.find((g) => g.id === id).name, alerts: live.length, histAlerts: hist.length, live: compareRows(live, rows, 15, cfg, score), hist: compareRows(hist, rows, 15, cfg, score) };
      }),
    };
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
    const jumps = s.signals.filter((x) => x.book === 'jumpFade');
    const jumpHist = seed.filter((x) => x.book === 'jumpFade');
    const kept = (x) => !JUMP_RULES.skipPairs.includes(x.pair); // headline numbers leave the 3 skipped pairs out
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
      strength,
      alerts: (() => {
        const a = alertsOf();
        return { ready: !!NTFY.topic, on: a.on, group: a.group, groups: ALERT_GROUPS, sent: a.sent, log: a.log.slice(-10).reverse(), error: alertError, topic: NTFY.topic || null, shareTopic: SHARE || null, server: NTFY.url };
      })(),
      jumps: (() => {
        // Counted one per alert (owner, Dec 17): pairs jumping in the same minute are one move.
        const G = new Map();
        const gOf = (x) => { let g = G.get(x); if (!g) G.set(x, (g = jumpGroups(x))); return g; };
        const liveAll = perAlert(jumps, kept, gOf);
        const histAll = perAlert(jumpHist, kept, gOf);
        return {
          pairs: JUMP_PAIRS,
          skipPairs: JUMP_RULES.skipPairs,
          perAlert: true,
          n: liveAll.length, byExp: Object.fromEntries(EXPIRIES.map((e) => [e, score(liveAll, e, cfg)])), hist: histAll.length,
          histByExp: Object.fromEntries(EXPIRIES.map((e) => [e, score(histAll, e, cfg)])),
          // The pickier versions, side by side (live, and last year where the history has the pullback)
          groups: JUMP_GROUPS.map((g) => {
            const l = asBet(g, perAlert(jumps, (x) => gOf(x).includes(g.id), gOf));
            const h = asBet(g, perAlert(jumpHist, (x) => (g.id === 'all' || (x.features && x.features.pull != null)) && gOf(x).includes(g.id), gOf));
            return { id: g.id, name: g.name, part: g.part || null, trial: !!g.trial, flip: !!g.flip, n: l.length, byExp: Object.fromEntries(EXPIRIES.map((e) => [e, score(l, e, cfg)])), hist: h.length, histByExp: Object.fromEntries(EXPIRIES.map((e) => [e, score(h, e, cfg)])) };
          }),
          second: secondView(),
          recent: jumps.slice(-20).reverse().map((x) => ({ ...x, groups: gOf(x) })), mult: JUMP_RULES.mult, lookback: JUMP_RULES.lookback,
        };
      })(),
      variants: s.signals.filter((x) => x.book !== 'mine').slice(-30).reverse(),
      thoughts: s.thoughts.slice(-40),
      rules: { pairs: C.pairs, charts: CHARTS.map((c) => c.id), expiries: EXPIRIES, waitMin: WAIT_MIN, session: BINARY_RULES.session, rolloverFrom: BINARY_RULES.rolloverFrom, rolloverTo: BINARY_RULES.rolloverTo, fridayEnd: BINARY_RULES.fridayEnd, newsBeforeMin: cfg.newsBeforeMin, newsAfterMin: cfg.newsAfterMin },
    };
  }

  /**
   * The Friday phone report (GET /api/fx/week, readable with the scheduled jobs' token): each jump version
   * live, this week and last year at every expiry; the jump test day by day; the rule sets; and how many
   * separate moves the jumps came from (one currency moving hits several pairs in the same minute).
   * Results only: no prices, no settings beyond stake and payout.
   */
  function weekly() {
    const now = Date.now();
    const from = now - 7 * 864e5;
    const day = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(t));
    const r = (sc) => ({ w: sc.w, l: sc.l, rate: sc.rate == null ? null : Math.round(sc.rate * 1000) / 10, pnl: Math.round(sc.pnl) });
    const byExp = (l) => Object.fromEntries(EXPIRIES.map((e) => [e, r(score(l, e, cfg))]));
    const jumps = s.signals.filter((x) => x.book === 'jumpFade');
    const hist = seed.filter((x) => x.book === 'jumpFade');
    // Counted one per alert (owner, Dec 17): pairs jumping in the same minute are one move and one alert.
    const G = new Map();
    const gOf = (x) => { let g = G.get(x); if (!g) G.set(x, (g = jumpGroups(x))); return g; };
    const inG = (l, id) => perAlert(l, (x) => gOf(x).includes(id), gOf);
    const week = jumps.filter((x) => x.t >= from);
    const moves = (l) => l.length;
    const taken = s.signals.filter((x) => x.book === 'mine' && !x.skip);
    return {
      asOf: new Date(now).toISOString(),
      running: s.running,
      lastError,
      paper: { stake: cfg.stake, payout: cfg.payout, breakEven: Math.round(cfg.breakEven * 1000) / 10 },
      liveSince: jumps.length ? new Date(Math.min(...jumps.map((x) => x.t))).toISOString() : null,
      counting: 'one result per alert: pairs that jump in the same minute count once',
      main: 'prime',
      jumpVersions: JUMP_GROUPS.map((g) => ({
        id: g.id,
        name: g.name,
        part: g.part || null,
        trial: !!g.trial,
        live: byExp(asBet(g, inG(jumps, g.id))),
        thisWeek: byExp(asBet(g, inG(week, g.id))),
        lastYear15: r(score(asBet(g, g.id === 'all' ? inG(hist, g.id) : inG(hist.filter((x) => x.features && x.features.pull != null), g.id)), 15, cfg)),
        separateMoves: moves(inG(jumps, g.id)),
      })),
      // The same Prime alerts scored on a second company's prices (Twelve Data), 15 minutes
      secondSource: (() => {
        const v = secondView();
        const side = (c) => ({ compared: c.n, oanda: r(c.oanda), second: r(c.second), sameResult: c.same, jumpShowedToo: c.showed });
        return { on: v.on, error: v.error, versions: v.rows.map((x) => ({ id: x.id, live: { alerts: x.alerts, ...side(x.live) }, lastYear: { alerts: x.histAlerts, ...side(x.hist) } })) };
      })(),
      jumpByDay: [...new Set(week.map((x) => day(x.t)))].sort().map((d) => {
        const l = week.filter((x) => day(x.t) === d);
        return { day: d, ...Object.fromEntries(['prime', 'all', 'still', 'bestOne'].map((id) => [id, r(score(inG(l, id), 15, cfg))])) };
      }),
      rules: Object.entries(BOOKS)
        .filter(([id]) => id !== 'jumpFade')
        .map(([id, b]) => {
          const l = s.signals.filter((x) => x.book === id && !x.skip);
          return { id, name: b.name, live15: r(score(l, 15, cfg)), live60: r(score(l, 60, cfg)), lastYear15: r(score(seed.filter((x) => x.book === id), 15, cfg)) };
        }),
      yourRulesByChart: CHARTS.map((c) => ({ chart: c.id, m15: r(score(taken.filter((x) => x.chart === c.id), 15, cfg)) })),
      warnings: (s.proposals || []).map((p) => p.text).slice(0, 6),
    };
  }

  return {
    weekly: () => (s && configured && practiceOnly ? weekly() : { configured: false }),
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
      if (s.rulesV < 3) {
        // Owner (Dec 10): wait for the next 5-minute candle after the bounce, then enter.
        const had = s.signals.filter((x) => x.book === 'mine').length;
        s.signals = remapV2(s.signals);
        s.rulesV = 3;
        think(`Rules changed (your call): your rules now wait for the next 5-minute candle to close after the bounce and enter then, on every chart. Rule test G keeps entering right on the bounce, the old way, so the two can be compared.${had ? ` Your ${had} earlier signals entered on the bounce, so they moved to G; the other tests start fresh.` : ''} Also new: a test that bets against big 1-minute jumps.`);
        dirty = true;
      }
      const sd = await readJSON('fxseed.json', null);
      if (sd && (Array.isArray(sd.signals) || Array.isArray(sd.rows))) {
        let list = unpackSeed(sd);
        if ((sd.rulesV || 1) < 2) list = remapV1(list);
        if ((sd.rulesV || 1) < 3) list = remapV2(list);
        seed = list.filter((x) => BOOKS[x.book] && x.res).map((x) => ({ ...x, seed: true }));
        seedInfo = { n: seed.length, mine: seed.filter((x) => x.book === 'mine').length, days: sd.days, from: sd.from, createdAt: sd.createdAt };
      }
      // Jump test history for all 28 pairs with currency strength (scripts/fx-jump-research2.mjs --seed):
      // replaces the dollar-pair-only jump history in fxseed.json.
      const js = await readJSON('fxjumpseed.json', null);
      if (js && Array.isArray(js.rows)) {
        const jl = unpackSeed(js).filter((x) => x.book === 'jumpFade' && x.res).map((x) => ({ ...x, seed: true }));
        seed = [...seed.filter((x) => x.book !== 'jumpFade'), ...jl];
        seedInfo = { ...(seedInfo || {}), n: seed.length, mine: seed.filter((x) => x.book === 'mine').length, jumpPairs: new Set(jl.map((x) => x.pair)).size };
      }
      if (configured && practiceOnly) {
        if (!s.thoughts.length) think(`Calls & puts tracker started: ${C.pairs.map(nice).join(', ')}, whenever the currency market is open, paper $${cfg.stake} each at a ${Math.round(cfg.payout * 100)}% payout. No orders are placed.`);
        timer = setInterval(tick, 20_000);
        jumpTimer = setInterval(jumpTick, 3_000);
        tick();
        await second.load();
        second.start();
      }
    },
    stop: () => {
      second.stop();
      clearInterval(timer);
      clearInterval(jumpTimer);
    },
    tick,
    jumpTick,
    secondTick: second.tick,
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
      const alerts = s ? s.alerts : undefined;
      s = fresh();
      if (news) s.news = news;
      if (alerts) s.alerts = alerts;
      think('Reset the record.');
      save();
    },
    /** Phone alerts: { on, group } from the owner's dashboard. */
    setAlerts(body = {}) {
      if (!s) return;
      const a = alertsOf();
      if (body.on != null) a.on = !!body.on;
      if (ALERT_GROUPS.includes(body.group)) a.group = body.group;
      save();
    },
    /** Every live jump with its exit prices, for the owner's reviews (passcode only, read-only). */
    jumpsExport() {
      if (!s) return { jumps: [] };
      const list = s.signals
        .filter((x) => x.book === 'jumpFade')
        .map((x) => ({ pair: x.pair, side: x.side, barT: x.barT, t: x.t, entry: x.entry, groups: x.groups, features: x.features, news: x.news, res: x.res }));
      return { at: Date.now(), payout: cfg.payout, expiries: EXPIRIES, jumps: list };
    },
    async testAlert() {
      if (!s) return { ok: false, error: 'The PO Bot is still starting.' };
      try {
        await push({ title: 'Jarvis test alert', message: 'Phone alerts work. A real one looks like "PUT EUR/JPY" with "Price 150.220". You get a "Get ready" about a minute before, and WON or LOST after 15 minutes.', priority: 4, tags: ['white_check_mark'] });
        alertError = '';
        return { ok: true };
      } catch (e) {
        alertError = e.name === 'TimeoutError' ? 'ntfy timed out' : e.message;
        return { ok: false, error: alertError };
      }
    },
  };
}
