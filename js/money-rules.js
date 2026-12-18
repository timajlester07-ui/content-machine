/*
 * Wallet's rules, shared by the Wallet page and the server (server/money.mjs loads this file in a
 * sandbox), so a change works the same in both places: the page shows it at once, the server keeps it.
 * Plain functions over the wallet record; nothing here reads the page, the store or the clock.
 *
 *   CM.moneyRules.migrate(w)                        -> the record at version 2 (old data kept)
 *   CM.moneyRules.op(w, body, today, newId)         -> { ok, error? } and w changed
 *
 * Record (v2): { v, budget, goal, bills, tx, takeHome, accounts, trips, sources, fundSpent }
 *   bills[]:   { id, name, amount, day, kind: 'bill'|'sub', paid: {YYYY-MM: true}, paidAmt: {YYYY-MM: n},
 *                varies?, payLater?, apr?, balance? }
 *   tx[]:      { id, date, amount (negative = money out), desc, cat, src: 'typed'|'csv'|'email', batch,
 *                source?, trip?, estimate? }
 *   trips[]:   { id, name, date: YYYY-MM or YYYY-MM-DD, cost: n|null, paid }
 *   sources[]: { id, name, forTrips, usual: n|null }  (income set aside for trips)
 *   fundSpent: what was paid toward trips out of the set-aside income
 */
(function (CM) {
  'use strict';

  const CATS = ['Food', 'Groceries', 'Gas and transport', 'Shopping', 'Gym and supplements', 'Subscriptions', 'Bills', 'Fun', 'Trips', 'Other', 'Income'];
  // First match wins. Used for bank CSV rows and email purchases; any category can be changed after.
  const GUESS = [
    ['Income', /payroll|direct dep|deposit|salary|vitamin shoppe|zelle from|venmo cashout|refund|interest paid/i],
    ['Subscriptions', /spotify|netflix|hulu|disney|apple\.com|itunes|google \*|youtube|prime video|amazon prime|capcut|adobe|chatgpt|openai|anthropic|patreon|subscription/i],
    ['Gym and supplements', /gym|fitness|planet fit|crunch|la fitness|gnc|vitamin|supplement|protein|bodybuilding|myprotein|rogue|sbd|uspa|usapl/i],
    ['Gas and transport', /shell|exxon|chevron|bp |sunoco|mobil|wawa|gas|fuel|uber|lyft|parking|toll|metro|transit/i],
    ['Groceries', /walmart|kroger|aldi|publix|trader joe|whole foods|safeway|costco|target|food lion|giant|heb|grocery|market/i],
    ['Food', /mcdonald|chick-fil|chipotle|starbucks|dunkin|wendy|burger|taco|pizza|subway|doordash|uber eats|grubhub|restaurant|cafe|grill|kitchen/i],
    ['Bills', /verizon|t-mobile|at&t|comcast|xfinity|spectrum|electric|water|insurance|geico|progressive|state farm|rent|loan|tuition/i],
    ['Fun', /steam|playstation|xbox|nintendo|ticketmaster|cinema|amc|bar |liquor/i],
    ['Shopping', /amazon|amzn|ebay|nike|adidas|best buy|shein|temu|etsy/i],
  ];
  const GONE = { ok: false, error: 'That item is gone. Reload the page.' };

  const pad = (n) => String(n).padStart(2, '0');
  const r2 = (n) => Math.round(Number(n) * 100) / 100;
  const num = (x) => (x === null || x === '' || x === undefined ? NaN : Number(x));
  const isDay = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  };
  const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
  const isTripDate = (s) => isMonth(s) || isDay(s);
  const addDays = (k, n) => {
    const [y, m, d] = k.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  };
  const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const arr = (x) => (Array.isArray(x) ? x : []);
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

  /** Category for a row with no category: income for money in, else the first matching store name. */
  const guess = (desc, amount) => (amount > 0 ? 'Income' : (GUESS.find(([, re]) => re.test(desc || '')) || ['Other'])[0]);

  /** The bill an item is about: by id, else by name (either name containing the other, 3+ letters). */
  function matchBill(bills, it) {
    const list = arr(bills);
    const byId = it && it.billId && list.find((b) => b.id === it.billId);
    if (byId) return byId;
    const n = norm(it && it.name);
    if (n.length < 3) return null;
    return (
      list.find((b) => {
        const m = norm(b.name);
        return m.length >= 3 && (m.includes(n) || n.includes(m));
      }) || null
    );
  }

  /** The date a monthly bill lands in month 'YYYY-MM' (day 31 becomes the month's last day). */
  function billDate(b, ym) {
    const [y, m] = ym.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${ym}-${pad(Math.min(b.day || 1, last))}`;
  }

  /** Bring any stored wallet up to version 2, keeping everything it already has. */
  function migrate(w) {
    if (!w || typeof w !== 'object' || Array.isArray(w)) w = {};
    w.v = 2;
    if (!('budget' in w)) w.budget = null;
    if (!('goal' in w)) w.goal = null;
    w.bills = arr(w.bills);
    for (const b of w.bills) {
      b.paid = obj(b.paid);
      b.paidAmt = obj(b.paidAmt);
    }
    w.tx = arr(w.tx);
    if (!('takeHome' in w)) w.takeHome = null;
    const a = (w.accounts = obj(w.accounts));
    a.savings = Object.assign({ balance: null, asOf: '', apy: null, apyAsOf: '', rateCheck: null }, obj(a.savings));
    a.investing = Object.assign({ balance: null, asOf: '' }, obj(a.investing));
    a.roth = !!a.roth;
    w.trips = arr(w.trips);
    w.sources = arr(w.sources);
    w.fundSpent = Number(w.fundSpent) || 0;
    return w;
  }

  function idFor(w, body, newId) {
    const want = String((body && body.id) || '');
    if (/^[a-z0-9]{4,24}$/i.test(want)) {
      const used = [w.tx, w.bills, w.trips, w.sources].some((l) => l.some((x) => x.id === want));
      if (!used) return want;
    }
    return newId();
  }
  /** Keep about a year of rows so the record every device loads stays small. */
  function trim(w, today) {
    if (w.tx.length > 500) w.tx = w.tx.filter((t) => t.date >= addDays(today, -400)).slice(-4000);
  }
  const money = (x) => {
    const n = num(x);
    return isFinite(n) && n !== 0 && Math.abs(n) < 1e7 ? r2(n) : null;
  };
  const positiveOrNull = (x) => {
    const n = num(x);
    return isFinite(n) && n > 0 && n < 1e7 ? r2(n) : null;
  };

  /** One change to the wallet. Returns { ok: true, ... } or { ok: false, error }. */
  function op(w, body, today, newId) {
    body = obj(body);
    const find = (list, id) => list.find((x) => x.id === id);
    switch (body.op) {
      case 'tx.add': {
        const amount = money(body.amount);
        if (!isDay(body.date) || amount == null) return { ok: false, error: 'Add a date and an amount.' };
        const desc = clean(body.desc, 80);
        let src = null;
        if (body.source) {
          src = find(w.sources, String(body.source));
          if (!src) return GONE;
          if (amount <= 0) return { ok: false, error: 'A payout is money in.' };
        }
        const t = { id: idFor(w, body, newId), date: body.date, amount, desc, cat: src ? 'Income' : CATS.includes(body.cat) ? body.cat : guess(desc, amount), src: 'typed', batch: '' };
        if (src) t.source = src.id;
        w.tx.push(t);
        trim(w, today);
        return { ok: true, id: t.id };
      }
      case 'tx.del': {
        const t = find(w.tx, body.id);
        if (!t) return GONE;
        const trip = t.trip && find(w.trips, t.trip);
        if (trip) trip.paid = Math.max(0, r2((trip.paid || 0) + t.amount));
        w.tx = w.tx.filter((x) => x !== t);
        return { ok: true };
      }
      case 'tx.cat': {
        const t = find(w.tx, body.id);
        if (!t) return GONE;
        if (!CATS.includes(body.cat)) return { ok: false, error: 'Pick a category from the list.' };
        t.cat = body.cat;
        return { ok: true };
      }
      case 'tx.amount': {
        const t = find(w.tx, body.id);
        if (!t) return GONE;
        const a = money(body.amount);
        if (a == null) return { ok: false, error: 'Type the amount.' };
        t.amount = t.amount < 0 ? -Math.abs(a) : Math.abs(a);
        delete t.estimate;
        return { ok: true };
      }
      case 'tx.import': {
        const rows = arr(body.rows).slice(0, 5000);
        const batch = clean(body.batch, 40) || 'csv-' + newId();
        const key = (d, a, s) => `${d}|${r2(a)}|${String(s || '').toLowerCase()}`;
        const seen = new Set(w.tx.map((t) => key(t.date, t.amount, t.desc)));
        const out = { ok: true, added: 0, dupes: 0, bad: 0, batch };
        for (const row of rows) {
          const r = obj(row);
          const amount = money(r.amount);
          const desc = clean(r.desc, 80);
          if (!isDay(r.date) || amount == null) {
            out.bad++;
            continue;
          }
          const k = key(r.date, amount, desc);
          if (seen.has(k)) {
            out.dupes++;
            continue;
          }
          seen.add(k);
          w.tx.push({ id: newId(), date: r.date, amount, desc, cat: guess(desc, amount), src: 'csv', batch });
          out.added++;
        }
        trim(w, today);
        return out;
      }
      case 'tx.undoImport': {
        const before = w.tx.length;
        w.tx = w.tx.filter((t) => !(body.batch && t.batch === body.batch));
        return { ok: true, removed: before - w.tx.length };
      }
      case 'bill.add': {
        const name = clean(body.name, 40);
        const amount = positiveOrNull(body.amount);
        if (!name || amount == null) return { ok: false, error: 'Add a name and an amount.' };
        const day = Math.min(31, Math.max(1, parseInt(body.day, 10) || 1));
        const b = { id: idFor(w, body, newId), name, amount, day, kind: body.kind === 'sub' ? 'sub' : 'bill', paid: {}, paidAmt: {} };
        w.bills.push(b);
        return { ok: true, id: b.id };
      }
      case 'bill.del': {
        if (!find(w.bills, body.id)) return GONE;
        w.bills = w.bills.filter((b) => b.id !== body.id);
        return { ok: true };
      }
      case 'bill.set': {
        const b = find(w.bills, body.id);
        if (!b) return GONE;
        if ('name' in body && clean(body.name, 40)) b.name = clean(body.name, 40);
        if ('amount' in body) {
          const a = positiveOrNull(body.amount);
          if (a == null) return { ok: false, error: 'Type the amount.' };
          b.amount = a;
        }
        if ('day' in body) b.day = Math.min(31, Math.max(1, parseInt(body.day, 10) || 1));
        if ('apr' in body) {
          const a = num(body.apr);
          b.apr = isFinite(a) && a >= 0 && a <= 100 ? r2(a) : null;
        }
        if ('balance' in body) {
          const a = num(body.balance);
          b.balance = isFinite(a) && a >= 0 && a < 1e7 ? r2(a) : null;
        }
        if ('payLater' in body) b.payLater = !!body.payLater;
        if ('varies' in body) b.varies = !!body.varies;
        return { ok: true };
      }
      case 'bill.paid': {
        const b = find(w.bills, body.id);
        if (!b) return GONE;
        const ym = isMonth(body.ym) ? body.ym : today.slice(0, 7);
        if (b.paid[ym]) {
          delete b.paid[ym];
          delete b.paidAmt[ym];
        } else b.paid[ym] = true;
        return { ok: true };
      }
      case 'budget': {
        const a = num(body.amount);
        w.budget = isFinite(a) && a > 0 ? Math.round(a) : null;
        return { ok: true };
      }
      case 'goal.set': {
        const target = num(body.target);
        if (!(target > 0)) return { ok: false, error: 'Add a target.' };
        w.goal = { name: clean(body.name, 40) || 'Savings', target: Math.round(target), saved: 0 };
        return { ok: true };
      }
      case 'goal.add': {
        if (!w.goal) return GONE;
        const a = money(body.amount);
        if (a == null) return { ok: false, error: 'Type an amount.' };
        w.goal.saved = Math.max(0, r2(w.goal.saved + a));
        return { ok: true };
      }
      case 'goal.drop':
        w.goal = null;
        return { ok: true };
      case 'trip.add': {
        const name = clean(body.name, 40);
        if (!name || !isTripDate(body.date)) return { ok: false, error: 'Add a name and a month.' };
        const t = { id: idFor(w, body, newId), name, date: body.date, cost: positiveOrNull(body.cost), paid: 0 };
        w.trips.push(t);
        return { ok: true, id: t.id };
      }
      case 'trip.set': {
        const t = find(w.trips, body.id);
        if (!t) return GONE;
        if ('date' in body) {
          if (!isTripDate(body.date)) return { ok: false, error: 'Pick a month.' };
          t.date = body.date;
        }
        if ('name' in body && clean(body.name, 40)) t.name = clean(body.name, 40);
        if ('cost' in body) t.cost = positiveOrNull(body.cost);
        return { ok: true };
      }
      case 'trip.del': {
        if (!find(w.trips, body.id)) return GONE;
        w.trips = w.trips.filter((t) => t.id !== body.id);
        return { ok: true };
      }
      case 'trip.pay': {
        const t = find(w.trips, body.id);
        if (!t) return GONE;
        const a = money(body.amount);
        if (a == null) return { ok: false, error: 'Type the amount.' };
        t.paid = r2((t.paid || 0) + a);
        if (body.fromFund) w.fundSpent = r2(w.fundSpent + a);
        return { ok: true };
      }
      case 'source.add': {
        const name = clean(body.name, 30);
        if (!name) return { ok: false, error: 'Add a name.' };
        const s = { id: idFor(w, body, newId), name, forTrips: body.forTrips !== false, usual: positiveOrNull(body.usual) };
        w.sources.push(s);
        return { ok: true, id: s.id };
      }
      case 'source.set': {
        const s = find(w.sources, body.id);
        if (!s) return GONE;
        if ('name' in body && clean(body.name, 30)) s.name = clean(body.name, 30);
        if ('usual' in body) s.usual = positiveOrNull(body.usual);
        return { ok: true };
      }
      case 'source.del': {
        if (!find(w.sources, body.id)) return GONE;
        w.sources = w.sources.filter((s) => s.id !== body.id);
        return { ok: true };
      }
      case 'accounts': {
        const a = w.accounts;
        const bal = (x) => {
          const n = num(x);
          return isFinite(n) && n >= 0 && n < 1e8 ? r2(n) : null;
        };
        const sv = obj(body.savings);
        if ('balance' in sv) {
          a.savings.balance = bal(sv.balance);
          a.savings.asOf = today;
        }
        if ('apy' in sv) {
          const n = num(sv.apy);
          a.savings.apy = isFinite(n) && n >= 0 && n < 20 ? r2(n) : null;
          a.savings.apyAsOf = today;
        }
        const iv = obj(body.investing);
        if ('balance' in iv) {
          a.investing.balance = bal(iv.balance);
          a.investing.asOf = today;
        }
        if ('roth' in body) a.roth = !!body.roth;
        return { ok: true };
      }
      case 'takeHome': {
        w.takeHome = positiveOrNull(body.amount);
        return { ok: true };
      }
      default:
        return { ok: false, error: 'Unknown change.' };
    }
  }

  CM.moneyRules = { CATS, guess, matchBill, billDate, migrate, op, _h: { r2, isDay, isMonth, addDays, norm, clean, arr, obj, pad } };
})(typeof window !== 'undefined' ? (window.CM = window.CM || {}) : CM);
