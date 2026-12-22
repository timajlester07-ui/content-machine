// A second opinion on the Prime results (owner, Dec 22): every Prime alert, live and last year, is scored
// again on another company's prices (Twelve Data, free plan), so a result that only exists in OANDA's
// prices shows up. It never makes an alert or changes a rule.
//
// One lookup per alert, once its 60-minute result is in: the 1-minute candles from 4 hours before the jump
// (to measure the jump by the same rule) to an hour after. Only results are kept, never the prices.

import { JUMP_RULES, moveZ } from './fxjump.mjs';

const MIN = 60000;
const HOUR = 60 * MIN;
const EXP = [2, 5, 15, 30, 60];
const DAY_CAP = 750; // the free plan allows 800 a day
const URL_ = 'https://api.twelvedata.com/time_series';
const FILE = 'fxsecond.json';
export const secondKey = (x) => `${x.pair}|${x.barT}`;

/** Twelve Data's answer (UTC, any order) as finished 1-minute candles, oldest first. */
export function parseBars(j) {
  return ((j && Array.isArray(j.values) && j.values) || [])
    .map((v) => {
      const t = Date.parse(`${String(v.datetime).replace(' ', 'T')}Z`);
      return { t, end: t + MIN, o: Number(v.open), c: Number(v.close) };
    })
    .filter((b) => Number.isFinite(b.t) && b.o > 0 && b.c > 0)
    .sort((a, b) => a.t - b.t);
}

/**
 * One alert on these candles: { x, r }. x = how big the jump minute was here, in the rule's units (8 = the
 * rule), negative if it moved the other way, null if there's too little history. r = { expiry: 1/-1/0/null }.
 * Null when the entry minute is missing. A quiet minute at expiry uses the last price, up to 3 minutes old.
 */
export function checkRow(bars, { side, barT, t }) {
  const entry = bars.find((b) => b.end === t);
  if (!entry) return null;
  const j = bars.findIndex((b) => b.end === barT);
  const z = j >= 60 ? moveZ(bars, j, Math.min(JUMP_RULES.lookback, j)) : null;
  const r = {};
  for (const e of EXP) {
    const at = t + e * MIN;
    const b = bars.filter((k) => k.end <= at && k.end > at - 3 * MIN && k.end > t).pop();
    r[e] = !b ? null : b.c === entry.c ? 0 : (b.c > entry.c) === (side === 'call') ? 1 : -1;
  }
  return { x: z == null ? null : Math.round(z * (side === 'put' ? 1 : -1) * 10) / 10, r };
}

/** The same alerts scored on both sources. `showed` = the jump was at least half the rule's size here too. */
export function compareRows(list, rows, e, cfg, score) {
  const both = [];
  for (const a of list) {
    const row = rows[secondKey(a)];
    const o = a.res && a.res[e];
    if (row && row.r && row.r[e] != null && o && o.r != null) both.push({ a, o: o.r, s: row.r[e], x: row.x });
  }
  return {
    n: both.length,
    oanda: score(both.map((b) => ({ res: { [e]: { r: b.o } } })), e, cfg),
    second: score(both.map((b) => ({ res: { [e]: { r: b.s } } })), e, cfg),
    same: both.filter((b) => b.o === b.s).length,
    showed: both.filter((b) => b.x != null && b.x >= JUMP_RULES.mult / 2).length,
  };
}

/** `queue()` = the alerts to check, most important first: [{ pair, side, barT, t }]. */
export function createSecondSource({ key, queue, readJSON, writeJSON, fetchImpl }) {
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  let s = { rows: {}, day: '', used: 0 };
  let busy = false;
  let error = '';
  let waitUntil = 0;
  let timer = null;
  const due = (x, now) => {
    if (now < x.t + 62 * MIN) return false;
    const row = s.rows[secondKey(x)];
    return !row || (row.none && row.none < 3 && now - row.at >= HOUR);
  };
  const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

  async function lookup(x) {
    const q = new URLSearchParams({ symbol: x.pair.replace('_', '/'), interval: '1min', timezone: 'UTC', order: 'asc', start_date: stamp(x.barT - (JUMP_RULES.lookback + 2) * MIN), end_date: stamp(x.t + 61 * MIN) });
    const r = await doFetch(`${URL_}?${q}`, { headers: { authorization: `apikey ${key}` }, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => null);
    const code = !r.ok ? r.status : j && j.status === 'error' ? Number(j.code) || 500 : 200;
    return { code, bars: code === 200 ? parseBars(j) : [] };
  }

  /** One lookup at most. */
  async function tick() {
    const now = Date.now();
    if (!key || busy || now < waitUntil) return;
    const day = new Date(now).toISOString().slice(0, 10);
    if (s.day !== day) Object.assign(s, { day, used: 0 });
    if (s.used >= DAY_CAP) return;
    const x = queue().find((k) => due(k, now));
    if (!x) return;
    busy = true;
    try {
      s.used++;
      const { code, bars } = await lookup(x);
      if (code === 401 || code === 403) {
        error = 'Twelve Data did not accept the key.';
        waitUntil = now + HOUR;
      } else if (code === 429) {
        error = 'Twelve Data is out of free lookups for now.';
        waitUntil = now + 15 * MIN;
      } else if (code >= 500) {
        error = 'Twelve Data is having problems.';
        waitUntil = now + 5 * MIN;
      } else {
        const k = secondKey(x);
        s.rows[k] = checkRow(bars, x) || { none: ((s.rows[k] || {}).none || 0) + 1, at: now };
        error = '';
      }
      await writeJSON(FILE, s);
    } catch (e) {
      error = e.name === 'TimeoutError' ? 'Twelve Data timed out.' : 'Could not reach Twelve Data.';
      waitUntil = now + 5 * MIN;
    }
    busy = false;
  }

  return {
    async load() {
      const d = await readJSON(FILE, null);
      if (d && d.rows) s = { rows: d.rows, day: d.day || '', used: d.used || 0 };
    },
    start() {
      if (key && !timer) timer = setInterval(tick, 10_000); // 6 a minute; the free plan allows 8
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
    tick,
    rows: () => s.rows,
    status: () => ({ on: !!key, error }),
  };
}
