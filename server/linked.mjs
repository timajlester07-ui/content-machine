// Linked balances: Wallet reads the savings and investing balances through Plaid, look-only.
// You sign in on the bank's or broker's own page (opened from Plaid's hosted page), so Jarvis never sees a password.
// It can't move money or trade: PATHS below is every Plaid call it can make, and it never asks for account numbers.
// Plaid's key for each link stays in linked.json on the server; the page only ever gets state().
import crypto from 'node:crypto';

const PATHS = new Set(['/link/token/create', '/link/token/get', '/item/public_token/exchange', '/accounts/balance/get', '/accounts/get', '/item/remove']);
const KINDS = {
  savings: { ask: { products: ['transactions'], transactions: { days_requested: 30 }, account_filters: { depository: { account_subtypes: ['savings', 'money market'] } } }, counts: (a) => a.type === 'depository' && ['savings', 'money market'].includes(a.subtype) },
  investing: { ask: { products: ['investments'] }, counts: (a) => a.type === 'investment' },
};
const MIN = 60_000;
const SOFT = 10 * MIN; // opening Wallet asks again after this long; the Refresh button after 1 minute
const PENDING = 6 * 60 * MIN; // Plaid keeps a finished sign-in this long
const LOGIN = new Set(['ITEM_LOGIN_REQUIRED', 'INVALID_CREDENTIALS', 'INVALID_MFA', 'ITEM_LOCKED', 'USER_SETUP_REQUIRED', 'ACCESS_NOT_GRANTED', 'NO_ACCOUNTS', 'USER_PERMISSION_REVOKED']);
const GONE = new Set(['ITEM_NOT_FOUND', 'INVALID_ACCESS_TOKEN']);
const NOT_LIVE = new Set(['PRODUCTS_NOT_SUPPORTED', 'PRODUCT_NOT_READY', 'INVALID_PRODUCT', 'PRODUCT_NOT_ENABLED', 'ADDITIONAL_CONSENT_REQUIRED']);

const cents = (n) => Math.round(n * 100) / 100;
/** A bank's text without anything that could be an account number. */
const clean = (x, d) => String(x || '').replace(/[\s.…*x#-]*\d{3,}/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || d;

function words(code) {
  if (code === 'DOWN') return 'Couldn’t reach Plaid. Try again in a few minutes.';
  if (code === 'INVALID_API_KEYS' || code === 'UNAUTHORIZED_ENVIRONMENT') return 'Plaid didn’t accept the keys. Check PLAID_CLIENT_ID and PLAID_SECRET (the Production one) in Railway.';
  if (LOGIN.has(code)) return 'Sign in again to keep this balance live.';
  if (/^INSTITUTION/.test(code)) return 'The bank isn’t answering Plaid right now. Try again later.';
  return `Plaid couldn’t do that (${code}).`;
}

export function createLinked({ clientId = process.env.PLAID_CLIENT_ID || '', secret = process.env.PLAID_SECRET || '', env = process.env.PLAID_ENV || 'production', base = '', publicUrl = '', readJSON, writeJSON, fetchImpl = fetch, now = Date.now, onBalances = async () => {} }) {
  const on = !!(clientId && secret);
  const root = base || process.env.PLAID_URL || `https://${env === 'sandbox' ? 'sandbox' : 'production'}.plaid.com`;
  let rec = { v: 1, items: [], pending: null };
  const save = () => writeJSON('linked.json', rec);

  async function plaid(path, body) {
    if (!PATHS.has(path)) throw new Error('Not a look-only call');
    let r;
    let j;
    try {
      r = await fetchImpl(root + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_id: clientId, secret, ...body }), signal: AbortSignal.timeout(45_000) });
      j = await r.json();
    } catch {
      throw Object.assign(new Error('Plaid unreachable'), { code: 'DOWN' });
    }
    if (!r.ok) {
      const code = /^[A-Z_]{3,60}$/.test(j && j.error_code) ? j.error_code : `HTTP ${r.status}`;
      throw Object.assign(new Error(code), { code });
    }
    return j;
  }

  // One job at a time, so two open pages can't add the same sign-in twice.
  let line = Promise.resolve();
  const queued = (fn) => (...a) => {
    const run = line.then(() => fn(...a));
    line = run.catch(() => {});
    return run;
  };

  async function check(it) {
    it.tried = now();
    try {
      let j;
      let daily = false;
      try {
        j = await plaid('/accounts/balance/get', { access_token: it.token });
      } catch (e) {
        if (!NOT_LIVE.has(e.code)) throw e;
        j = await plaid('/accounts/get', { access_token: it.token }); // Plaid's own copy, about a day old at most
        daily = true;
      }
      const list = (j.accounts || []).filter(KINDS[it.kind].counts).map((a) => ({ name: clean(a.name, it.kind === 'savings' ? 'Savings' : 'Investing'), balance: (a.balances || {}).current ?? (a.balances || {}).available }));
      if (!list.length || list.some((a) => !Number.isFinite(a.balance))) {
        it.error = 'The bank didn’t send a balance this time.';
        return false;
      }
      Object.assign(it, { accounts: list.map((a) => ({ ...a, balance: cents(a.balance) })), at: new Date(now()).toISOString(), daily, error: '', needsLogin: false });
      return true;
    } catch (e) {
      if (!e.code) throw e;
      it.error = words(e.code);
      if (LOGIN.has(e.code) || GONE.has(e.code)) it.needsLogin = true;
      return false;
    }
  }

  const total = (it) => (it.accounts.length ? cents(it.accounts.reduce((a, x) => a + x.balance, 0)) : null);

  /** Adds what a finished sign-in linked. Returns true if anything was added or fixed. */
  async function finish() {
    const p = rec.pending;
    if (!p) return false;
    if (now() - p.at > PENDING) {
      rec.pending = null;
      return false;
    }
    if (p.id) {
      const it = rec.items.find((x) => x.id === p.id);
      if (it && !(await check(it))) return false;
      rec.pending = null;
      return !!it;
    }
    const j = await plaid('/link/token/get', { link_token: p.token });
    const found = (j.link_sessions || []).flatMap((s) => ((s.results || {}).item_add_results || []));
    if (!found.length) return false;
    for (const f of found) {
      const x = await plaid('/item/public_token/exchange', { public_token: f.public_token });
      const inst = f.institution || {};
      const it = { id: crypto.randomBytes(5).toString('hex'), kind: p.kind, token: x.access_token, inst: String(inst.institution_id || ''), name: clean(inst.name, 'Your bank'), accounts: [], at: '', daily: false, error: '', needsLogin: false, tried: 0 };
      const old = rec.items.filter((o) => it.inst && o.inst === it.inst && o.kind === it.kind);
      rec.items = rec.items.filter((o) => !old.includes(o)).concat(it);
      rec.pending = null;
      await save(); // the sign-in can only be traded once, so keep it before anything else can fail
      await check(it);
      for (const o of old) await plaid('/item/remove', { access_token: o.token }).catch(() => {});
    }
    return true;
  }

  const api = {
    async start() {
      const r = await readJSON('linked.json', rec);
      if (r && r.v === 1 && Array.isArray(r.items)) rec = r;
    },
    /** What the page may see. Never a token, an id from Plaid or an account number. */
    state: () => ({
      on,
      pending: rec.pending && now() - rec.pending.at <= PENDING ? rec.pending.kind : null,
      items: rec.items.map((it) => ({ id: it.id, kind: it.kind, name: it.name, accounts: it.accounts.map(({ name, balance }) => ({ name, balance })), total: total(it), at: it.at, daily: !!it.daily, needsLogin: !!it.needsLogin, error: it.error || '' })),
    }),
    /** Opens a sign-in: a new link, or with an id the same link again after its sign-in ran out. */
    link: queued(async (kind, id = '') => {
      if (!on) return { ok: false, error: 'Add the Plaid keys in Railway first.' };
      const it = id ? rec.items.find((x) => x.id === id) : null;
      if (id ? !it : !Object.hasOwn(KINDS, kind)) return { ok: false, error: 'That link is gone. Reload the page.' };
      try {
        const hosted = { url_lifetime_seconds: 1800 };
        if (/^https:/.test(publicUrl)) hosted.completion_redirect_uri = `${publicUrl}/linked`;
        const j = await plaid('/link/token/create', { client_name: 'Jarvis', language: 'en', country_codes: ['US'], user: { client_user_id: 'owner' }, hosted_link: hosted, ...(it ? { access_token: it.token } : KINDS[kind].ask) });
        if (!/^https:\/\//.test(j.hosted_link_url || '')) return { ok: false, error: words('NO_LINK') };
        rec.pending = { token: j.link_token, kind: it ? it.kind : kind, id: it ? it.id : '', at: now() };
        await save();
        return { ok: true, url: j.hosted_link_url };
      } catch (e) {
        if (!e.code) throw e;
        return { ok: false, error: words(e.code) };
      }
    }),
    /** Finishes a waiting sign-in and checks balances that are due. force: the Refresh button. */
    refresh: queued(async (force = false) => {
      if (!on || (!rec.items.length && !rec.pending)) return { ok: true };
      let error = '';
      const had = JSON.stringify(rec);
      try {
        await finish();
      } catch (e) {
        if (!e.code) throw e;
        error = words(e.code);
      }
      const due = rec.items.filter((it) => now() - it.tried >= (force ? MIN : SOFT) && (force || !it.needsLogin));
      await Promise.all(due.map(check));
      if (JSON.stringify(rec) !== had) {
        await save();
        const sums = {};
        const fresh = rec.items.filter((it) => !it.error && it.accounts.length && now() - Date.parse(it.at) < SOFT);
        for (const kind of Object.keys(KINDS)) {
          // One failed link would make the sum too low, so that kind keeps its last number.
          if (rec.items.some((it) => it.kind === kind && !fresh.includes(it))) continue;
          const mine = fresh.filter((it) => it.kind === kind);
          if (mine.length) sums[kind] = cents(mine.reduce((a, it) => a + total(it), 0));
        }
        await onBalances(sums);
      }
      return error ? { ok: false, error } : { ok: true };
    }),
    /** Disconnects a link here and at Plaid. The last balance stays in Wallet as a typed number. */
    remove: queued(async (id) => {
      const it = rec.items.find((x) => x.id === id);
      if (!it) return { ok: false, error: 'That link is gone. Reload the page.' };
      try {
        await plaid('/item/remove', { access_token: it.token });
      } catch (e) {
        if (!GONE.has(e.code)) return { ok: false, error: `Not disconnected yet. ${words(e.code || 'DOWN')}` };
      }
      rec.items = rec.items.filter((x) => x !== it);
      if (rec.pending && rec.pending.id === id) rec.pending = null;
      await save();
      return { ok: true };
    }),
  };
  return api;
}
