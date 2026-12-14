/*
 * Wallet: personal money, look-only. A monthly budget, bills and subscriptions, a savings goal,
 * and what you spent: typed in, or imported from a CSV file you download from your bank's site.
 * It never connects to a bank and can't move money.
 * Saved in the store under 'wallet' (shared by every device through the server).
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const f = CM.fmt;
  const D = CM.day;
  const KEY = 'wallet';
  const CATS = ['Food', 'Groceries', 'Gas and transport', 'Shopping', 'Gym and supplements', 'Subscriptions', 'Bills', 'Fun', 'Other', 'Income'];
  // First match wins. Used for bank CSV rows; you can change any category after.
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

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, budget: null, goal: null, bills: [], tx: [] };
  const save = () => {
    // Keep about a year of rows so the record every device loads stays small.
    const cut = D.add(D.today(), -400);
    if (st.tx.length > 500) st.tx = st.tx.filter((t) => t.date >= cut).slice(-4000);
    CM.store.set(KEY, st);
  };
  let root = null;
  let lastImport = '';
  const changed = () => {
    save();
    if (root) render();
  };

  // What the daily email check found (see /api/inbox in server.mjs). The server owns this list;
  // the page only reads it and marks items handled, so it is never saved under a store key.
  // Wallet keeps the list for every desk: sales and customer emails show in Sales, brand emails in Deals
  // (through CM.inbox below), and everything else here.
  let inbox = (CM.server && CM.server.inbox) || { items: [], lastRun: null };
  const DESK_OF = { sale: 'sales', question: 'sales', brand: 'deals' };
  const deskOf = (it) => DESK_OF[it.kind] || 'wallet';
  const mine = () => inbox.items.filter((i) => deskOf(i) === 'wallet');
  const watchers = new Set();
  const told = () => {
    if (root) render();
    for (const fn of watchers) {
      try {
        fn();
      } catch (e) {
        /* one desk's redraw shouldn't stop the others */
      }
    }
  };
  const refreshInbox = () =>
    CM.server &&
    fetch('/api/inbox')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.items)) inbox = { items: d.items, lastRun: d.lastRun };
        told();
      })
      .catch(() => {});
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  /** The bill an email item is about: by id, else by name (either name containing the other). */
  function matchBill(it) {
    const byId = it.billId && st.bills.find((b) => b.id === it.billId);
    if (byId) return byId;
    const n = norm(it.name);
    if (n.length < 3) return null;
    return st.bills.find((b) => {
      const m = norm(b.name);
      return m.length >= 3 && (m.includes(n) || n.includes(m));
    }) || null;
  }

  const monthOf = (k) => String(k).slice(0, 7);
  const thisMonth = () => monthOf(D.today());
  const guess = (desc, amount) => (amount > 0 ? 'Income' : (GUESS.find(([, re]) => re.test(desc)) || ['Other'])[0]);
  /** The date a monthly bill lands in month 'YYYY-MM' (day 31 becomes the month's last day). */
  const billDate = (b, ym) => {
    const [y, m] = ym.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return `${ym}-${f.pad(Math.min(b.day, last))}`;
  };
  const nextMonth = (ym) => D.add(`${ym}-01`, 32).slice(0, 7);

  const W = (CM.wallet = {
    tx: () => st.tx.slice(),
    bills: () => st.bills.slice(),
    budget: () => st.budget,
    goal: () => st.goal,
    monthTx: (ym = thisMonth()) => st.tx.filter((t) => monthOf(t.date) === ym),
    spent: (ym = thisMonth()) => -W.monthTx(ym).filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0),
    earned: (ym = thisMonth()) => W.monthTx(ym).filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0),
    left: () => (st.budget == null ? null : st.budget - W.spent()),
    billsMonthly: () => st.bills.reduce((s, b) => s + b.amount, 0),
    paid: (b, ym = thisMonth()) => !!(b.paid && b.paid[ym]),
    /** Bills not yet paid that land on day k. */
    billsOn: (k) => st.bills.filter((b) => billDate(b, monthOf(k)) === k && !W.paid(b, monthOf(k))),
    /** Unpaid bills in the next `days` days: [{ bill, date }], soonest first. */
    billsDue(days = 7) {
      const out = [];
      const end = D.add(D.today(), days);
      for (const ym of [thisMonth(), nextMonth(thisMonth())]) {
        for (const b of st.bills) {
          const k = billDate(b, ym);
          if (k >= D.today() && k <= end && !W.paid(b, ym)) out.push({ bill: b, date: k });
        }
      }
      return out.sort((a, b) => (a.date < b.date ? -1 : 1));
    },
    togglePaid(id, ym = thisMonth()) {
      const b = st.bills.find((x) => x.id === id);
      if (!b) return;
      b.paid = b.paid || {};
      if (b.paid[ym]) delete b.paid[ym];
      else b.paid[ym] = true;
      changed();
    },
    /** Studio checkboxes: tick('bill', id, day). */
    tick(kind, id, k) {
      if (kind === 'bill') W.togglePaid(id, monthOf(k || D.today()));
    },
    addTx({ date, amount, desc, cat, src = 'typed', batch = '' }) {
      amount = Math.round(Number(amount) * 100) / 100;
      if (!D.valid(date) || !amount || !isFinite(amount)) return null;
      desc = String(desc || '').trim().slice(0, 80);
      const t = { id: CM.uid(), date, amount, desc, cat: CATS.includes(cat) ? cat : guess(desc, amount), src, batch };
      st.tx.push(t);
      return t;
    },
    inbox: () => mine(),
    inboxRun: () => inbox.lastRun,
    status() {
      const n = mine().length;
      const mail = n ? `${n} from email to review` : '';
      if (st.budget == null && !st.tx.length && !st.bills.length) return mail || 'Set a budget';
      const left = W.left();
      const due = W.billsDue(3);
      const parts = [left == null ? `${f.usd0(W.spent())} spent this month` : left >= 0 ? `${f.usd0(left)} left this month` : `${f.usd0(-left)} over budget`];
      if (due.length) parts.push(`${due.length} bill${due.length > 1 ? 's' : ''} due soon`);
      if (mail) parts.push(mail);
      return parts.join(' · ');
    },
  });

  /* ---------- bank CSV ---------- */
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') {
        row.push(cell);
        cell = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell);
        if (row.some((x) => x.trim())) rows.push(row);
        row = [];
        cell = '';
      } else cell += c;
    }
    row.push(cell);
    if (row.some((x) => x.trim())) rows.push(row);
    return rows.map((r) => r.map((x) => x.trim()));
  }
  function toDate(s) {
    s = String(s).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${f.pad(+m[2])}-${f.pad(+m[3])}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); // US banks: month/day/year
    if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${f.pad(+m[1])}-${f.pad(+m[2])}`;
    const d = new Date(s);
    return isNaN(d) ? '' : D.key(d);
  }
  const money = (s) => {
    s = String(s || '').replace(/[$,\s]/g, '');
    if (!s) return 0;
    const neg = /^\(.*\)$/.test(s) || /^-/.test(s);
    const n = parseFloat(s.replace(/[()\-+]/g, ''));
    return isNaN(n) ? 0 : neg ? -n : n;
  };
  /** Returns { added, dupes, bad, spent, earned } or { error }. flip: charges are positive numbers in this file. */
  function importCSV(text, flip) {
    const rows = parseCSV(text);
    const hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|debit|credit|withdraw|deposit/i.test(c)));
    if (hi < 0) return { error: 'Couldn’t find the Date and Amount columns. Download the CSV again from your bank, or type the purchases in.' };
    const h = rows[hi].map((c) => c.toLowerCase());
    const col = (re, not) => h.findIndex((c) => re.test(c) && !(not && not.test(c)));
    const cDate = col(/transaction date|trans\. date|posted date|posting date|^date/) >= 0 ? col(/transaction date|trans\. date|posted date|posting date|^date/) : col(/date/);
    const cDesc = [/description/, /payee|merchant/, /^name|name$/, /memo/, /details/, /transaction/].map((re) => col(re, /date|type|id|amount/)).find((i) => i >= 0) ?? -1;
    const cAmt = col(/^amount|amount$/);
    const cDebit = col(/debit|withdraw|money out|charge/);
    const cCredit = col(/credit|deposit|money in|payment/, /card/);
    if (cDate < 0 || (cAmt < 0 && cDebit < 0)) return { error: 'Couldn’t find the Date and Amount columns in that file.' };
    const seen = new Set(st.tx.map((t) => `${t.date}|${t.amount}|${t.desc.toLowerCase()}`));
    const batch = 'csv-' + Date.now();
    const out = { added: 0, dupes: 0, bad: 0, spent: 0, earned: 0, ins: 0, batch };
    for (const r of rows.slice(hi + 1)) {
      const date = toDate(r[cDate] || '');
      let amount = cAmt >= 0 ? money(r[cAmt]) : money(r[cCredit]) - Math.abs(money(r[cDebit]));
      if (cAmt >= 0 && flip) amount = -amount;
      const desc = (cDesc >= 0 ? r[cDesc] : '').slice(0, 80);
      if (!date || !amount) {
        out.bad++;
        continue;
      }
      const key = `${date}|${Math.round(amount * 100) / 100}|${desc.toLowerCase()}`;
      if (seen.has(key)) {
        out.dupes++;
        continue;
      }
      seen.add(key);
      W.addTx({ date, amount, desc, src: 'csv', batch });
      out.added++;
      if (amount < 0) out.spent -= amount;
      else {
        out.earned += amount;
        out.ins++;
      }
    }
    save();
    return out;
  }

  /* ---------- from your email ---------- */
  /** The one-tap action for an email item, or null when it is information only. */
  function mailAction(it) {
    const b = ['cancel', 'paid', 'change'].includes(it.kind) ? matchBill(it) : null;
    if (it.kind === 'bill' || it.kind === 'sub') {
      const have = matchBill(it);
      if (have && Math.abs(have.amount - it.amount) < 0.005) return null; // already on the list
      return { label: have ? `Update ${have.name} to ${f.usd(it.amount)}` : `Add ${it.kind === 'sub' ? 'subscription' : 'bill'}` };
    }
    if (it.kind === 'cancel') return b ? { label: `Remove ${b.name}` } : null;
    if (it.kind === 'paid') return b ? { label: `Mark ${b.name} paid${it.month && it.month !== thisMonth() ? ` for ${it.month}` : ''}` } : null;
    if (it.kind === 'change') return b ? { label: `Update ${b.name} to ${f.usd(it.amount)}` } : null;
    if (it.kind === 'todo') return CM.planner ? { label: 'Add to Planner' } : null;
    return null;
  }
  function applyMail(it) {
    if (it.kind === 'bill' || it.kind === 'sub') {
      const have = matchBill(it);
      if (have) have.amount = it.amount;
      else st.bills.push({ id: CM.uid(), name: it.name, amount: it.amount, day: it.day || 1, kind: it.kind, paid: {} });
    } else if (it.kind === 'todo') {
      CM.planner.addTodo(it.title, it.date || '');
    } else {
      const b = matchBill(it);
      if (!b) return;
      if (it.kind === 'cancel') st.bills = st.bills.filter((x) => x.id !== b.id);
      if (it.kind === 'change') b.amount = it.amount;
      if (it.kind === 'paid') (b.paid = b.paid || {})[it.month || thisMonth()] = true;
    }
    save();
  }
  function resolveMail(id, status) {
    inbox.items = inbox.items.filter((i) => i.id !== id);
    if (CM.server) fetch('/api/inbox/resolve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, status }) }).catch(() => {});
    told();
  }
  /** Email items for another desk. `done` means you added it there; `dismissed` means you skipped it. */
  CM.inbox = {
    items: (desk) => inbox.items.filter((i) => deskOf(i) === desk),
    lastRun: () => inbox.lastRun,
    resolve: (id, status) => resolveMail(id, status === 'done' ? 'done' : 'dismissed'),
    refresh: () => refreshInbox(),
    /** Call fn whenever the list changes. Returns a function that stops it. */
    watch(fn) {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    /** The "From <who> · “subject” · date" line under an item. */
    source(it) {
      const e = it.email;
      return e ? [e.from, e.subject && `“${e.subject}”`, e.date && D.label(e.date)].filter(Boolean).join(' · ') : '';
    },
  };
  const KIND_LABEL = { bill: 'New bill', sub: 'New subscription', cancel: 'Canceled', paid: 'Payment', change: 'Price change', todo: 'Due date', note: 'Note' };
  function mailHTML() {
    const run = inbox.lastRun;
    const when = run ? `Last check ${D.rel(D.key(new Date(run.at)))}${run.added ? `, ${run.added} new` : ', nothing new'}` : '';
    const rows = mine()
      .map((it) => {
        const a = mailAction(it);
        const facts = [KIND_LABEL[it.kind], it.amount ? f.usd(it.amount) + (it.kind === 'bill' || it.kind === 'sub' ? ' a month' : '') : '', it.day ? `day ${it.day}` : '', it.date ? D.label(it.date) : ''].filter(Boolean).join(' · ');
        const src = CM.inbox.source(it);
        return `<li class="w-mail"><div><b>${esc(it.title)}</b><small>${esc(facts)}</small>${it.note ? `<small>${esc(it.note)}</small>` : ''}${src ? `<small class="w-src">From ${esc(src)}</small>` : ''}</div><div class="row tight">${a ? `<button class="btn small" type="button" data-mail-do="${it.id}">${esc(a.label)}</button>` : ''}<button class="btn small" type="button" data-mail-skip="${it.id}">${a ? 'Dismiss' : 'Got it'}</button></div></li>`;
      })
      .join('');
    return { when, rows };
  }

  /* ---------- page ---------- */
  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const mail = mailHTML();
    $('wMailCard').hidden = !mine().length && !inbox.lastRun;
    $('wMailWhen').textContent = mail.when;
    $('wMail').innerHTML = mail.rows || '<li class="empty">Nothing new from your email.</li>';
    const left = W.left();
    $('wBig').textContent = left == null ? f.usd0(W.spent()) : f.usd0(Math.abs(left));
    $('wBigL').textContent = left == null ? 'spent this month' : left >= 0 ? 'left this month' : 'over budget this month';
    $('wBig').className = 'big num' + (left != null && left < 0 ? ' down' : '');
    $('wMonth').textContent = `${f.usd0(W.spent())} spent · ${f.usd0(W.earned())} in${st.budget != null ? ` · budget ${f.usd0(st.budget)}` : ''}`;
    if (document.activeElement !== $('wBudget')) $('wBudget').value = st.budget == null ? '' : st.budget;
    const byCat = {};
    for (const t of W.monthTx()) if (t.amount < 0) byCat[t.cat] = (byCat[t.cat] || 0) - t.amount;
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const top = cats.length ? cats[0][1] : 1;
    $('wCats').innerHTML = cats.length
      ? cats.map(([c, v]) => `<div class="w-bar"><span>${esc(c)}</span><i style="--w:${Math.max(3, (v / top) * 100)}%"></i><b class="num">${f.usd0(v)}</b></div>`).join('')
      : '<p class="empty">Nothing spent this month yet.</p>';
    const ym = thisMonth();
    $('wBills').innerHTML = st.bills.length
      ? st.bills
          .slice()
          .sort((a, b) => a.day - b.day)
          .map((b) => `<li class="sc-it${W.paid(b) ? ' done' : ''}"><label><input type="checkbox" data-paid="${b.id}"${W.paid(b) ? ' checked' : ''}><span><b>${esc(b.name)}</b><small>${b.kind === 'sub' ? 'Subscription' : 'Bill'} · ${esc(D.label(billDate(b, ym)))}${W.paid(b) ? ' · paid' : ''}</small></span></label><span class="num">${f.usd(b.amount)}</span><button class="icon" type="button" data-del-bill="${b.id}" aria-label="Remove ${esc(b.name)}">×</button></li>`)
          .join('')
      : '<li class="empty">No bills yet. Add rent, phone, insurance and every subscription.</li>';
    $('wBillSum').textContent = st.bills.length ? `${f.usd(W.billsMonthly())} a month · subscriptions ${f.usd(st.bills.filter((b) => b.kind === 'sub').reduce((s, b) => s + b.amount, 0))}` : '';
    const g = st.goal;
    $('wGoal').innerHTML = g
      ? `<div class="w-goal"><b>${esc(g.name)}</b><span class="num">${f.usd0(g.saved)} of ${f.usd0(g.target)}</span></div><div class="w-prog"><i style="--w:${Math.min(100, (g.saved / g.target) * 100)}%"></i></div><p class="fine">${g.saved >= g.target ? 'Goal reached.' : `${f.usd0(g.target - g.saved)} to go.`}</p>`
      : '<p class="empty">No savings goal yet.</p>';
    $('wGoalForm').hidden = !g;
    $('wGoalNew').hidden = !!g;
    const recent = st.tx.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 40);
    $('wTx').innerHTML = recent.length
      ? recent.map((t) => `<tr><td class="num">${esc(D.label(t.date))}</td><td>${esc(t.desc || '—')}<br><small>${esc(t.cat)}${t.src === 'csv' ? ' · from CSV' : ''}</small></td><td class="r num ${t.amount > 0 ? 'up' : ''}">${t.amount > 0 ? '+' : ''}${f.usd(Math.abs(t.amount))}</td><td class="r"><button class="icon" type="button" data-del-tx="${t.id}" aria-label="Delete">×</button></td></tr>`).join('')
      : '<tr><td colspan="4" class="empty">No spending yet. Type a purchase above or import a bank CSV.</td></tr>';
    $('wImpMsg').innerHTML = lastImport;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mailDo || b.dataset.mailSkip) {
      const id = b.dataset.mailDo || b.dataset.mailSkip;
      const it = mine().find((x) => x.id === id);
      if (!it) return;
      if (b.dataset.mailDo) applyMail(it);
      return resolveMail(id, b.dataset.mailDo ? 'done' : 'dismissed');
    }
    if (b.dataset.delBill) {
      st.bills = st.bills.filter((x) => x.id !== b.dataset.delBill);
      return changed();
    }
    if (b.dataset.delTx) {
      st.tx = st.tx.filter((x) => x.id !== b.dataset.delTx);
      return changed();
    }
    if (b.dataset.undo) {
      const n = st.tx.filter((t) => t.batch === b.dataset.undo).length;
      st.tx = st.tx.filter((t) => t.batch !== b.dataset.undo);
      lastImport = `Removed the ${n} imported rows.`;
      return changed();
    }
    if (b.id === 'wGoalDrop' && confirm('Remove the savings goal?')) {
      st.goal = null;
      changed();
    }
  }
  function onChange(e) {
    const $ = (id) => root.querySelector('#' + id);
    const p = e.target.closest('[data-paid]');
    if (p) return W.togglePaid(p.dataset.paid);
    if (e.target.id === 'wBudget') {
      const v = parseFloat(e.target.value);
      st.budget = isFinite(v) && v > 0 ? Math.round(v) : null;
      return changed();
    }
    if (e.target.id === 'wFile') {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 3e6) {
        lastImport = 'That file is too big. Download one or two months at a time.';
        return render();
      }
      file.text().then((text) => {
        const r = importCSV(text, $('wFlip').checked);
        lastImport = r.error
          ? esc(r.error)
          : `Imported ${r.added} row${r.added === 1 ? '' : 's'} (${f.usd0(r.spent)} spent, ${f.usd0(r.earned)} in)${r.dupes ? `, skipped ${r.dupes} already here` : ''}${r.bad ? `, ${r.bad} without a date or amount` : ''}. ${r.added ? `<button class="btn small" type="button" data-undo="${r.batch}">Undo import</button>` : ''}${r.added >= 5 && r.ins / r.added > 0.8 ? ' Most rows came in as money in: if they are purchases, undo, tick “Purchases show as positive numbers” and import again.' : ''}`;
        e.target.value = '';
        changed();
      });
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const id = e.target.id;
    if (id === 'wAddTx') {
      const amt = Math.abs(parseFloat($('wAmt').value));
      const dir = $('wDir').value;
      const t = W.addTx({ date: $('wDate').value, amount: dir === 'in' ? amt : -amt, desc: $('wDesc').value, cat: dir === 'in' ? 'Income' : $('wCat').value });
      if (!t) return;
      $('wAmt').value = '';
      $('wDesc').value = '';
      $('wAmt').focus();
      return changed();
    }
    if (id === 'wAddBill') {
      const amount = Math.abs(parseFloat($('wBillAmt').value));
      const day = Math.min(31, Math.max(1, parseInt($('wBillDay').value, 10) || 1));
      const name = $('wBillName').value.trim().slice(0, 40);
      if (!name || !amount) return;
      st.bills.push({ id: CM.uid(), name, amount, day, kind: $('wBillKind').value, paid: {} });
      $('wBillName').value = '';
      $('wBillAmt').value = '';
      return changed();
    }
    if (id === 'wGoalNew') {
      const target = parseFloat($('wGoalTarget').value);
      const name = $('wGoalName').value.trim().slice(0, 40) || 'Savings';
      if (!(target > 0)) return;
      st.goal = { name, target: Math.round(target), saved: 0 };
      return changed();
    }
    if (id === 'wGoalForm') {
      const v = parseFloat($('wGoalAdd').value);
      if (!isFinite(v) || !v) return;
      st.goal.saved = Math.max(0, Math.round((st.goal.saved + v) * 100) / 100);
      $('wGoalAdd').value = '';
      return changed();
    }
  }

  CM.panels.wallet = {
    eyebrow: 'Wallet · look-only',
    sub: 'Your budget, bills, subscriptions and savings goal. It never connects to your bank and can’t move money: you type purchases in or import a CSV from your bank’s website.',
    status: () => W.status(),
    summary: () => {
      const due = W.billsDue(7);
      const mail = mine().slice(0, 5).map((i) => i.title);
      return `Wallet: ${W.status()}.${mail.length ? ` From email, waiting for review: ${mail.join('; ')}.` : ''}${due.length ? ` Bills this week: ${due.map((d) => `${d.bill.name} ${f.usd(d.bill.amount)} ${D.rel(d.date)}`).join(', ')}.` : ''}${st.goal ? ` Savings goal ${st.goal.name}: ${f.usd0(st.goal.saved)} of ${f.usd0(st.goal.target)}.` : ''}`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s12" id="wMailCard" hidden><header class="card-h"><h3>From your email</h3><span class="fine" id="wMailWhen"></span></header>
          <p class="fine">A daily check reads your email (read-only) for bills, subscriptions, cancellations and due dates. Nothing changes here until you tap.</p>
          <ul class="sc-list" id="wMail"></ul>
        </article>
        <article class="card s5"><header class="card-h"><h3>This month</h3><span class="fine" id="wMonth"></span></header>
          <p class="big num" id="wBig"></p><p class="fine" id="wBigL"></p>
          <label class="field mt" style="max-width:220px">Monthly spending budget<input id="wBudget" type="number" min="0" step="10" placeholder="e.g. 800"></label>
          <div class="w-cats mt" id="wCats"></div>
        </article>
        <article class="card s7"><header class="card-h"><h3>Spending</h3><span class="fine">newest first</span></header>
          <form class="row tight" id="wAddTx">
            <label class="field" style="flex-basis:90px">Amount<input id="wAmt" type="number" min="0" step="0.01" placeholder="12.50"></label>
            <label class="field" style="flex-basis:160px">What<input id="wDesc" maxlength="80" placeholder="Chipotle" autocomplete="off"></label>
            <label class="field">Category<select id="wCat">${CATS.filter((c) => c !== 'Income').map((c) => `<option>${c}</option>`).join('')}</select></label>
            <label class="field" style="flex-basis:90px">Money<select id="wDir"><option value="out">Out</option><option value="in">In</option></select></label>
            <label class="field">Date<input id="wDate" type="date" value="${D.today()}"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
          <div class="row">
            <label class="btn small" for="wFile" style="cursor:pointer">Import bank CSV</label><input id="wFile" type="file" accept=".csv,text/csv" class="sr">
            <label class="fine" style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" id="wFlip"> Purchases show as positive numbers</label>
          </div>
          <p class="fine" id="wImpMsg" aria-live="polite"></p>
          <div class="tbl-wrap mt"><table class="tbl"><tbody id="wTx"></tbody></table></div>
        </article>
        <article class="card s7"><header class="card-h"><h3>Bills and subscriptions</h3><span class="fine" id="wBillSum"></span></header>
          <ul class="sc-list" id="wBills"></ul>
          <form class="row" id="wAddBill">
            <label class="field" style="flex-basis:150px">Name<input id="wBillName" maxlength="40" placeholder="Phone" autocomplete="off"></label>
            <label class="field" style="flex-basis:90px">Amount<input id="wBillAmt" type="number" min="0" step="0.01" placeholder="45"></label>
            <label class="field" style="flex-basis:80px">Day of month<input id="wBillDay" type="number" min="1" max="31" value="1"></label>
            <label class="field">Type<select id="wBillKind"><option value="bill">Bill</option><option value="sub">Subscription</option></select></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
        </article>
        <article class="card s5"><header class="card-h"><h3>Savings goal</h3><button class="btn small" type="button" id="wGoalDrop">Remove</button></header>
          <div id="wGoal"></div>
          <form class="row" id="wGoalForm" hidden><label class="field" style="max-width:160px">Add to it<input id="wGoalAdd" type="number" step="1" placeholder="50 (or -50)"></label><button class="btn" type="submit" style="align-self:flex-end">Add</button></form>
          <form class="row" id="wGoalNew" hidden><label class="field">Goal<input id="wGoalName" maxlength="40" placeholder="Meet fees and travel" autocomplete="off"></label><label class="field" style="max-width:140px">Target<input id="wGoalTarget" type="number" min="1" step="1" placeholder="1500"></label><button class="btn" type="submit" style="align-self:flex-end">Set</button></form>
        </article>
        <article class="card s12"><header class="card-h"><h3>Bank CSV</h3></header>
          <ul class="cardlist">
            <li>On your bank’s website, open the account, choose Download or Export, and pick CSV for the last month or two. Then tap Import bank CSV here.</li>
            <li>Rows already imported are skipped, so importing the same month twice is fine. Categories are guessed from the store name.</li>
            <li>The file is read in your browser and saved only in your Jarvis. Wallet never logs in to your bank and can’t move money.</li>
          </ul>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      lastImport = '';
      render();
      refreshInbox();
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
        root.removeEventListener('submit', onSubmit);
      }
      root = null;
    },
  };
  W._importCSV = importCSV; // for tests
})();
