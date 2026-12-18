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

  /* ---------- what the daily email check found ---------- */
  const nameMatch = (a, b) => {
    const x = norm(a);
    const y = norm(b);
    return x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x));
  };
  const dayOf = (it, today) => (isDay(it.date) ? it.date : isDay(it.email && it.email.date) ? it.email.date : today);

  /**
   * Apply one email finding to the wallet. Returns { ok: true, undo } with what undoEmail needs, or
   * { ok: false, reason }: 'dupe' (already here), 'have' (bill already on the list at that amount),
   * 'nobill' (no bill matches), 'noamount', 'bad' (not a Wallet finding or incomplete).
   */
  function applyEmail(w, it, today, newId) {
    it = obj(it);
    const amount = positiveOrNull(it.amount);
    const date = dayOf(it, today);
    switch (it.kind) {
      case 'spend': {
        if (amount == null) return { ok: false, reason: 'bad' };
        const desc = clean(it.name, 60);
        if (w.tx.some((t) => t.date === date && t.amount === -amount && String(t.desc).toLowerCase() === desc.toLowerCase())) return { ok: false, reason: 'dupe' };
        const trip = it.trip ? w.trips.find((t) => nameMatch(t.name, it.trip)) : null;
        const t = { id: newId(), date, amount: -amount, desc, cat: trip ? 'Trips' : CATS.includes(it.cat) && it.cat !== 'Income' ? it.cat : guess(desc, -amount), src: 'email', batch: '' };
        if (trip) {
          t.trip = trip.id;
          trip.paid = r2((trip.paid || 0) + amount);
        }
        w.tx.push(t);
        trim(w, today);
        return { ok: true, undo: { t: 'tx', id: t.id } };
      }
      case 'income': {
        const src = it.source ? w.sources.find((s) => s.id === it.source) : null;
        const a = amount != null ? amount : src && src.usual ? src.usual : null;
        if (a == null) return { ok: false, reason: 'noamount' };
        const desc = clean(it.name, 60) || (src ? src.name : 'Money in');
        if (src ? w.tx.some((t) => t.source === src.id && t.date === date) : w.tx.some((t) => t.date === date && t.amount === a && String(t.desc).toLowerCase() === desc.toLowerCase())) return { ok: false, reason: 'dupe' };
        const t = { id: newId(), date, amount: a, desc, cat: 'Income', src: 'email', batch: '' };
        if (src) t.source = src.id;
        if (amount == null) t.estimate = true;
        w.tx.push(t);
        trim(w, today);
        return { ok: true, undo: { t: 'tx', id: t.id } };
      }
      case 'paid': {
        const ym = isMonth(it.month) ? it.month : date.slice(0, 7);
        const b = matchBill(w.bills, it);
        if (b) {
          const undo = { t: 'paid', billId: b.id, ym, prevPaid: !!b.paid[ym], prevAmt: ym in b.paidAmt ? b.paidAmt[ym] : null };
          b.paid[ym] = true;
          if (amount != null) b.paidAmt[ym] = amount;
          return { ok: true, undo };
        }
        if (!it.varies || amount == null || !clean(it.name, 40)) return { ok: false, reason: 'nobill' };
        const nb = { id: newId(), name: clean(it.name, 40), amount, day: Number(date.slice(8)) || 1, kind: 'bill', paid: { [ym]: true }, paidAmt: { [ym]: amount }, varies: true };
        w.bills.push(nb);
        return { ok: true, undo: { t: 'billAdd', id: nb.id } };
      }
      case 'change': {
        const b = matchBill(w.bills, it);
        if (!b) return { ok: false, reason: 'nobill' };
        if (amount == null) return { ok: false, reason: 'bad' };
        const undo = { t: 'amount', billId: b.id, prev: b.amount };
        b.amount = amount;
        return { ok: true, undo };
      }
      case 'bill':
      case 'sub': {
        if (amount == null || !clean(it.name, 40)) return { ok: false, reason: 'bad' };
        const have = matchBill(w.bills, it);
        if (have && Math.abs(have.amount - amount) < 0.005) return { ok: false, reason: 'have' };
        if (have) {
          const undo = { t: 'amount', billId: have.id, prev: have.amount };
          have.amount = amount;
          return { ok: true, undo };
        }
        const day = parseInt(it.day, 10);
        const nb = { id: newId(), name: clean(it.name, 40), amount, day: day >= 1 && day <= 31 ? day : 1, kind: it.kind, paid: {}, paidAmt: {} };
        if (it.varies) nb.varies = true;
        w.bills.push(nb);
        return { ok: true, undo: { t: 'billAdd', id: nb.id } };
      }
      case 'cancel': {
        const b = matchBill(w.bills, it);
        if (!b) return { ok: false, reason: 'nobill' };
        const index = w.bills.indexOf(b);
        w.bills.splice(index, 1);
        return { ok: true, undo: { t: 'billBack', bill: JSON.parse(JSON.stringify(b)), index } };
      }
      case 'apy': {
        const n = num(it.amount);
        if (!(isFinite(n) && n >= 0 && n < 20)) return { ok: false, reason: 'bad' };
        const s = w.accounts.savings;
        const undo = { t: 'apy', prev: { apy: s.apy, apyAsOf: s.apyAsOf } };
        s.apy = r2(n);
        s.apyAsOf = date;
        return { ok: true, undo };
      }
      case 'rates': {
        const n = num(it.amount);
        if (!(isFinite(n) && n > 0 && n < 20)) return { ok: false, reason: 'bad' };
        const s = w.accounts.savings;
        const undo = { t: 'rates', prev: s.rateCheck ? JSON.parse(JSON.stringify(s.rateCheck)) : null };
        s.rateCheck = { at: today, best: r2(n), note: clean(it.note, 200) };
        return { ok: true, undo };
      }
      default:
        return { ok: false, reason: 'bad' };
    }
  }

  /** Reverse one applied finding. False when what it changed is already gone. */
  function undoEmail(w, undo) {
    undo = obj(undo);
    const bill = (id) => w.bills.find((b) => b.id === id);
    switch (undo.t) {
      case 'tx': {
        const t = w.tx.find((x) => x.id === undo.id);
        if (!t) return false;
        const trip = t.trip && w.trips.find((x) => x.id === t.trip);
        if (trip) trip.paid = Math.max(0, r2((trip.paid || 0) + t.amount));
        w.tx = w.tx.filter((x) => x !== t);
        return true;
      }
      case 'paid': {
        const b = bill(undo.billId);
        if (!b) return false;
        if (undo.prevPaid) b.paid[undo.ym] = true;
        else delete b.paid[undo.ym];
        if (undo.prevAmt != null) b.paidAmt[undo.ym] = undo.prevAmt;
        else delete b.paidAmt[undo.ym];
        return true;
      }
      case 'billAdd': {
        if (!bill(undo.id)) return false;
        w.bills = w.bills.filter((b) => b.id !== undo.id);
        return true;
      }
      case 'amount': {
        const b = bill(undo.billId);
        if (!b) return false;
        b.amount = undo.prev;
        return true;
      }
      case 'billBack': {
        if (!undo.bill || bill(undo.bill.id)) return false;
        w.bills.splice(Math.min(Math.max(0, undo.index | 0), w.bills.length), 0, undo.bill);
        return true;
      }
      case 'apy':
        w.accounts.savings.apy = undo.prev ? undo.prev.apy : null;
        w.accounts.savings.apyAsOf = undo.prev ? undo.prev.apyAsOf : '';
        return true;
      case 'rates':
        w.accounts.savings.rateCheck = undo.prev || null;
        return true;
      default:
        return false;
    }
  }

  CM.moneyRules = { CATS, guess, matchBill, billDate, migrate, op, applyEmail, undoEmail, _h: { r2, isDay, isMonth, addDays, norm, clean, arr, obj, pad } };
})(typeof window !== 'undefined' ? (window.CM = window.CM || {}) : CM);
