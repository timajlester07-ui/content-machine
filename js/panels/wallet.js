/*
 * Wallet: personal money, look-only. Spending (logged from your email by a daily check, typed in, or
 * imported from a bank CSV), bills and subscriptions, a money plan (cushion, interest, trips, investing),
 * trips with their own fund, and savings, checking and investing balances: typed in, or read live through
 * Plaid (look-only, /api/linked). It never sees a bank password and can't move money.
 * The server keeps the record under 'wallet': the page sends one change at a time to POST /api/wallet and
 * takes the copy it sends back. The rules are js/money-rules.js, shared with the server, so a change
 * shows at once here and lands the same way there.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const f = CM.fmt;
  const D = CM.day;
  const M = CM.moneyRules;
  const KEY = 'wallet';
  const CATS = M.CATS;
  const DISCLAIMER = 'Rules of thumb, not financial advice. Wallet never moves money.';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const okState = (v) => v && v.v === 2 && Array.isArray(v.bills) && Array.isArray(v.tx);
  let st = M.migrate(CM.store.get(KEY, null));
  let root = null;
  let lastImport = '';
  let msg = '';
  const openBills = new Set(); // bills whose "More" is open, kept across redraws
  const redraw = () => root && render();
  /** An id the server will accept as given (letters and digits, 10 long), so page and server agree on it. */
  const newId = () => {
    let s = '';
    while (s.length < 10) s += Math.random().toString(36).slice(2);
    return s.slice(0, 10);
  };

  /** Show a change now, then send it; the server's copy replaces ours once no other change is on its way. */
  function change(body) {
    body = Object.assign({}, body);
    if (/\.add$/.test(body.op) && !body.id) body.id = newId();
    const r = M.op(st, body, D.today(), newId);
    if (!r.ok) {
      msg = r.error || 'That didn’t work.';
      redraw();
      return r;
    }
    msg = '';
    CM.store.keep(KEY, st);
    redraw();
    if (CM.server) {
      CM.store.send(KEY, '/api/wallet', body).then((j) => {
        if (j.last && okState(j.wallet)) take(j.wallet);
        if (!j.ok) msg = j.error || 'Couldn’t save that change.';
        redraw();
      });
    }
    return r;
  }
  function take(v) {
    st = M.migrate(v);
    CM.store.keep(KEY, st);
  }
  function pull() {
    if (CM.store.pull) {
      CM.store.pull(KEY).then((v) => {
        if (!okState(v)) return;
        take(v);
        redraw();
      });
    }
    refreshInbox();
    if (root) refreshLinked();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pull();
  });

  // What the daily email check found (see /api/inbox in server.mjs). The server owns this list.
  // Wallet findings apply themselves on the server and show under "Logged from email" with an Undo;
  // a few wait under "Needs a look". Sales and customer emails show in Sales, brand emails in Deals
  // (through CM.inbox below).
  let inbox = Object.assign({ items: [], lastRun: null, logged: [] }, (CM.server && CM.server.inbox) || {});
  if (!Array.isArray(inbox.logged)) inbox.logged = [];
  // Job emails (applied, interview, rejected, offer) belong to Career; they never show here.
  const DESK_OF = { sale: 'sales', question: 'sales', brand: 'deals', applied: 'career', interview: 'career', rejected: 'career', offer: 'career' };
  const deskOf = (it) => DESK_OF[it.kind] || 'wallet';
  const mine = () => inbox.items.filter((i) => deskOf(i) === 'wallet');
  const myLogged = () => inbox.logged.filter((i) => deskOf(i) === 'wallet');
  const watchers = new Set();
  const told = () => {
    redraw();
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
        if (d && Array.isArray(d.items)) inbox = { items: d.items, lastRun: d.lastRun, logged: Array.isArray(d.logged) ? d.logged : [] };
        told();
      })
      .catch(() => {});

  // Balances read live through Plaid. The server holds the links; this is only names, amounts and times.
  let linked = null;
  let linkBusy = '';
  let linkMsg = '';
  const LINK_KINDS = [['savings', 'Savings', 'High yield savings, like American Express'], ['investing', 'Investing', 'Brokerage, like Robinhood']];
  const linkFor = (kind) => (linked ? linked.items.filter((i) => i.kind === kind) : []);
  async function linkedOp(body, busy) {
    if (!CM.server || linkBusy) return null;
    linkBusy = busy;
    redraw();
    let j = null;
    try {
      const r = await fetch('/api/linked', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      j = await r.json();
    } catch (e) {
      j = { ok: false, error: 'Couldn’t reach Jarvis. Try again.' };
    }
    linkBusy = '';
    if (j.linked) linked = j.linked;
    if (okState(j.wallet)) take(j.wallet);
    linkMsg = j.ok ? '' : j.error || 'That didn’t work.';
    redraw();
    return j;
  }
  function refreshLinked() {
    if (!CM.server) return;
    fetch('/api/linked')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !Array.isArray(d.items)) return;
        linked = d;
        redraw();
        if (d.on && (d.items.length || d.pending)) linkedOp({ op: 'refresh' }, 'refresh');
      })
      .catch(() => {});
  }
  async function startLink(kind, id) {
    const j = await linkedOp({ op: 'link', kind, id }, 'link');
    if (j && j.ok && /^https:\/\//.test(j.url)) location.href = j.url;
  }
  const ago = (iso) => {
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
  };
  function linkedHTML() {
    if (!linked) return '<p class="empty">Checking…</p>';
    if (!linked.on)
      return `<ol class="w-setup"><li>Make a free Plaid account at <a href="https://dashboard.plaid.com/signup" target="_blank" rel="noopener">dashboard.plaid.com</a> and choose the Trial plan.</li><li>Under Developers, Keys, copy the client ID and the <b>Production</b> secret.</li><li>In Railway, open the jarvis service, Variables, and add them as <code>PLAID_CLIENT_ID</code> and <code>PLAID_SECRET</code>.</li></ol><p class="fine">Then the buttons to link each account show up here.</p>`;
    return `<ul class="sc-list">${LINK_KINDS.map(([kind, label, hint]) => {
      const list = linkFor(kind);
      if (!list.length) return `<li class="w-mail"><div><b>${label}</b><small>${hint}</small></div><button class="btn small" type="button" data-link="${kind}"${linkBusy ? ' disabled' : ''}>Link</button></li>`;
      return list
        .map((i) => {
          const when = i.at ? `${i.daily ? 'Daily balance' : i.error ? 'Last live balance' : 'Live'} · ${ago(i.at)}` : 'No balance yet';
          const parts = i.accounts.length > 1 ? `<small>${i.accounts.map((a) => `${esc(a.name)} ${f.usd(a.balance)}`).join(' · ')}</small>` : '';
          return `<li class="w-mail"><div><b>${esc(i.name)}</b><small>${label} · ${when}</small>${parts}${i.error ? `<small class="w-stale">${esc(i.error)}</small>` : ''}</div><b class="num w-live">${i.total == null ? '—' : f.usd(i.total)}</b><div class="w-acts">${i.needsLogin ? `<button class="btn small" type="button" data-link="${kind}" data-link-id="${esc(i.id)}"${linkBusy ? ' disabled' : ''}>Sign in again</button>` : ''}<button class="btn small" type="button" data-unlink="${esc(i.id)}"${linkBusy ? ' disabled' : ''}>Disconnect</button></div></li>`;
        })
        .join('');
    }).join('')}</ul>${linked.pending ? '<p class="fine">Waiting for a sign-in to finish. If you just finished one, tap Refresh.</p>' : ''}`;
  }

  const monthOf = (k) => String(k).slice(0, 7);
  const thisMonth = () => monthOf(D.today());
  const nextMonth = (ym) => D.add(`${ym}-01`, 32).slice(0, 7);
  const billDate = (b, ym) => M.billDate(b, ym);
  const when = (d) => (String(d).length === 7 ? `${MON[Number(String(d).slice(5)) - 1]} ${String(d).slice(0, 4)}` : D.label(d));
  const numOrNull = (v) => (String(v).trim() === '' ? null : Number(v));

  const W = (CM.wallet = {
    tx: () => st.tx.slice(),
    bills: () => st.bills.slice(),
    budget: () => st.budget,
    goal: () => st.goal,
    trips: () => st.trips.slice(),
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
      change({ op: 'bill.paid', id, ym });
    },
    /** Studio checkboxes: tick('bill', id, day). */
    tick(kind, id, k) {
      if (kind === 'bill') W.togglePaid(id, monthOf(k || D.today()));
    },
    addTx({ date, amount, desc, cat }) {
      const r = change({ op: 'tx.add', date, amount, desc, cat });
      return r.ok ? st.tx.find((t) => t.id === r.id) || null : null;
    },
    /** This month's money plan (see js/money-rules.js). */
    plan: () => M.plan(st, D.today()),
    inbox: () => mine(),
    inboxRun: () => inbox.lastRun,
    logged: () => inbox.logged.slice(),
    status() {
      const n = mine().length;
      const mail = n ? `${n} from email to look at` : '';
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
  /** Read a bank CSV in the browser and send its rows as one change. Returns { added, dupes, bad, spent, earned, ins, batch } or { error }. flip: charges are positive numbers in this file. */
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
    const out = rows.slice(hi + 1).map((r) => {
      let amount = cAmt >= 0 ? money(r[cAmt]) : money(r[cCredit]) - Math.abs(money(r[cDebit]));
      if (cAmt >= 0 && flip) amount = -amount;
      return { date: toDate(r[cDate] || ''), amount, desc: (cDesc >= 0 ? r[cDesc] : '').slice(0, 80) };
    });
    const batch = 'csv-' + newId();
    const r = change({ op: 'tx.import', rows: out, batch });
    if (!r.ok) return { error: r.error };
    const added = st.tx.filter((t) => t.batch === batch);
    return {
      added: r.added,
      dupes: r.dupes,
      bad: r.bad,
      spent: -added.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0),
      earned: added.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0),
      ins: added.filter((t) => t.amount > 0).length,
      batch,
    };
  }

  /* ---------- from your email ---------- */
  /** The one-tap action for a waiting email item, or null when it is information only. */
  function mailAction(it) {
    const b = ['cancel', 'paid', 'change'].includes(it.kind) ? M.matchBill(st.bills, it) : null;
    if (it.kind === 'bill' || it.kind === 'sub') {
      const have = M.matchBill(st.bills, it);
      if (have && Math.abs(have.amount - it.amount) < 0.005) return null; // already on the list
      return { label: have ? `Update ${have.name} to ${f.usd(it.amount)}` : `Add ${it.kind === 'sub' ? 'subscription' : 'bill'}` };
    }
    if (it.kind === 'cancel') return b ? { label: `Remove ${b.name}` } : null;
    if (it.kind === 'paid') {
      const ym = it.month || monthOf(it.date || D.today());
      if (b) return W.paid(b, ym) ? null : { label: `Mark ${b.name} paid${ym !== thisMonth() ? ` for ${ym}` : ''}` };
      return it.name && it.amount ? { label: `Add ${it.name} as a bill` } : null;
    }
    if (it.kind === 'change') return b ? { label: `Update ${b.name} to ${f.usd(it.amount)}` } : null;
    if (it.kind === 'todo') return CM.planner ? { label: 'Add to Planner' } : null;
    return null;
  }
  function applyMail(it) {
    const b = M.matchBill(st.bills, it);
    if (it.kind === 'bill' || it.kind === 'sub') {
      if (b) change({ op: 'bill.set', id: b.id, amount: it.amount });
      else change({ op: 'bill.add', name: it.name, amount: it.amount, day: it.day || 1, kind: it.kind });
    } else if (it.kind === 'todo') CM.planner.addTodo(it.title, it.date || '');
    else if (it.kind === 'cancel' && b) change({ op: 'bill.del', id: b.id });
    else if (it.kind === 'change' && b) change({ op: 'bill.set', id: b.id, amount: it.amount });
    else if (it.kind === 'paid') {
      const ym = it.month || monthOf(it.date || D.today());
      if (b) {
        if (!W.paid(b, ym)) change({ op: 'bill.paid', id: b.id, ym });
      } else if (it.name && it.amount) {
        const id = newId();
        if (change({ op: 'bill.add', id, name: it.name, amount: it.amount, day: Number(String(it.date || '').slice(8)) || 1 }).ok) change({ op: 'bill.paid', id, ym });
      }
    }
  }
  function resolveMail(id, status) {
    inbox.items = inbox.items.filter((i) => i.id !== id);
    if (CM.server) fetch('/api/inbox/resolve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, status }) }).catch(() => {});
    told();
  }
  /** Undo one finding the email check applied. The server reverses it and sends the record back. */
  function undoMail(id) {
    const it = myLogged().find((i) => i.id === id);
    if (!it || it.status !== 'auto' || !CM.server) return;
    it.status = 'undone';
    redraw();
    CM.store.send(KEY, '/api/wallet', { op: 'email.undo', id }).then((j) => {
      if (j.last && okState(j.wallet)) take(j.wallet);
      if (!j.ok) {
        it.status = 'auto';
        msg = j.error || 'Couldn’t undo that.';
      }
      redraw();
    });
  }
  /** Email items for another desk. `done` means you added it there; `dismissed` means you skipped it. */
  CM.inbox = {
    items: (desk) => inbox.items.filter((i) => deskOf(i) === desk),
    /** What the email check applied by itself for a desk (status 'auto', or 'undone' after Undo). */
    logged: (desk) => inbox.logged.filter((i) => deskOf(i) === desk),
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
  const KIND_LABEL = { bill: 'New bill', sub: 'New subscription', cancel: 'Canceled', paid: 'Payment', change: 'Price change', todo: 'Due date', note: 'Note', spend: 'Purchase', income: 'Money in', apy: 'Savings rate', rates: 'Rate check' };
  const facts = (it) => [KIND_LABEL[it.kind], it.amount ? (it.kind === 'apy' || it.kind === 'rates' ? `${it.amount}%` : f.usd(it.amount) + (it.kind === 'bill' || it.kind === 'sub' ? ' a month' : '')) : '', it.day ? `day ${it.day}` : '', it.date ? D.label(it.date) : ''].filter(Boolean).join(' · ');
  function needsHTML() {
    return mine()
      .map((it) => {
        const a = mailAction(it);
        const src = CM.inbox.source(it);
        return `<li class="w-mail"><div><b>${esc(it.title)}</b><small>${esc(facts(it))}</small>${it.note ? `<small>${esc(it.note)}</small>` : ''}${src ? `<small class="w-src">From ${esc(src)}</small>` : ''}</div><div class="row tight">${a ? `<button class="btn small" type="button" data-mail-do="${esc(it.id)}">${esc(a.label)}</button>` : ''}<button class="btn small" type="button" data-mail-skip="${esc(it.id)}">${a ? 'Dismiss' : 'Got it'}</button></div></li>`;
      })
      .join('');
  }
  function loggedHTML() {
    const all = myLogged();
    const list = all.slice(0, 25);
    if (!list.length) return '<li class="empty">Nothing logged from your email in the last 30 days.</li>';
    return (
      list
        .map((it) => {
          const undone = it.status === 'undone';
          const src = CM.inbox.source(it);
          return `<li class="w-mail${undone ? ' w-undone' : ''}"><div><b>${esc(it.title)}</b><small>${esc(facts(it))}</small>${it.note ? `<small>${esc(it.note)}</small>` : ''}${src ? `<small class="w-src">From ${esc(src)}</small>` : ''}</div><div class="row tight">${undone ? '<span class="tag">Undone</span>' : `<button class="btn small" type="button" data-mail-undo="${esc(it.id)}">Undo</button>`}</div></li>`;
        })
        .join('') + (all.length > list.length ? `<li class="empty">And ${all.length - list.length} more from the last 30 days.</li>` : '')
    );
  }

  /* ---------- money plan, trips, accounts ---------- */
  const STEP_NOTE = {
    starter: (s) => (s.need ? `${f.usd0(s.need)} to go` : 'Done: your savings covers it'),
    payLater: (s) => (s.need ? `${f.usd0(s.need)} owed on plans that charge interest` : 'No plans charging interest'),
    trips: (s, p) => (s.need ? 'Each trip’s monthly share, below' : p.trips.some((t) => t.cost != null) ? 'Trips are covered' : 'No trips with a cost yet'),
    cushion: (s, p) => (s.need ? `Target ${f.usd0(p.cushionTarget)}: 3 months of bills, groceries and gas` : `Done: ${f.usd0(p.cushionTarget)} covers 3 months`),
    invest: () => 'What’s left after the steps above',
  };
  function planHTML(p) {
    const out = [];
    if (p.leftover == null) out.push('<p class="fine">Add your monthly take-home to see where each month’s money goes.</p>');
    else out.push(`<p class="w-sum num">${f.usd0(p.takeHome)} take-home − ${f.usd0(p.bills)} bills − ${f.usd0(p.everyday)} everyday = <b class="${p.leftover < 0 ? 'down' : 'up'}">${f.usd0(p.leftover)}</b> a month</p>`);
    out.push('<ol class="w-steps">');
    for (const s of p.steps) {
      const amt = p.leftover == null ? '—' : f.usd0(s.give) + (s.give < s.need ? ` of ${f.usd0(s.need)}` : '');
      const done = s.key !== 'invest' && !s.need;
      out.push(`<li class="${done ? 'done' : ''}"><span>${esc(s.label)}</span><b class="num">${done ? '✓' : amt}</b><small>${esc(STEP_NOTE[s.key](s, p))}</small></li>`);
    }
    out.push('</ol>');
    for (const s of p.short) out.push(`<p class="w-short">Short ${f.usd0(s.amount)} for ${esc(s.label)} this month.</p>`);
    const toTrips = p.trips.reduce((x, t) => x + t.fromSavings, 0);
    const ck = p.checking;
    out.push(`<p class="fine mt">Savings${ck && ck.extra ? ' + extra checking' : ''} ${f.usd0(p.pot.balance)}: ${f.usd0(p.pot.cushion)} cushion${toTrips ? `, ${f.usd0(toTrips)} toward trips` : ''}.</p>`);
    if (ck) {
      const earn = ck.extra && ck.earn != null && p.rate ? `; moved there at ${p.rate.apy}% it would earn about ${f.usd0(ck.earn)} a year` : '';
      out.push(`<p class="fine">Checking ${f.usd0(ck.balance)}: keep about ${f.usd0(ck.keep)} for a month of bills and spending.${ck.extra ? ` The other ${f.usd0(ck.extra)} counts with your savings${earn}.` : ''}</p>`);
    }
    if (p.rate && p.rate.big) out.push(`<p class="w-rate">Your savings pays ${p.rate.apy}%; top accounts pay ${p.rate.best}%${p.rate.note ? ` (${esc(p.rate.note)})` : ''}.${p.rate.worth > 0 ? ` On your balance that’s about ${f.usd0(p.rate.worth)} a year more.` : ''}</p>`);
    else if (p.rate) out.push(`<p class="fine">Your savings pays ${p.rate.apy}%, within half a point of the top accounts (${p.rate.best}%).</p>`);
    if (p.nudges.length) out.push(`<ul class="cardlist">${p.nudges.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`);
    if (p.rothNote) out.push(`<p class="fine">${esc(p.rothNote)}</p>`);
    out.push(`<p class="fine w-disc">${esc(DISCLAIMER)}</p>`);
    return out.join('');
  }
  function tripsHTML(p) {
    const rows = p.trips.map((t) => {
      const head = `<div class="w-trip-h"><b>${esc(t.name)}</b><small>${esc(when(t.date))}</small><button class="icon" type="button" data-del-trip="${esc(t.id)}" aria-label="Remove ${esc(t.name)}">×</button></div>`;
      const cost = `<label class="field w-cost">Cost<input type="number" min="0" step="1" data-trip-cost="${esc(t.id)}" value="${t.cost == null ? '' : t.cost}" placeholder="Add a cost"></label>`;
      if (t.cost == null) return `<li class="w-trip">${head}${cost}<small class="fine">Add a cost to plan for it.</small></li>`;
      const saved = Math.min(t.cost, t.paid + t.fromFund + t.fromSavings);
      const line = [`Saved ${f.usd0(saved)} of ${f.usd0(t.cost)}`, `${f.usd0(t.monthly)} a month from pay`, t.fromSide ? `${f.usd0(t.fromSide)} from set-aside income` : '', `${t.monthsLeft} month${t.monthsLeft === 1 ? '' : 's'} to go`].filter(Boolean).join(' · ');
      const pay = `<form class="row tight w-pay" data-trip-pay="${esc(t.id)}"><input type="number" min="0" step="0.01" name="amt" placeholder="Paid toward it" aria-label="Paid toward ${esc(t.name)}"><label class="fine"><input type="checkbox" name="fund" checked> from the trip fund</label><button class="btn small" type="submit">Add</button></form>`;
      return `<li class="w-trip">${head}${cost}<small class="fine">${esc(line)}</small><div class="w-prog"><i style="--w:${Math.min(100, (saved / t.cost) * 100)}%"></i></div>${pay}</li>`;
    });
    const shown = new Set(p.trips.map((t) => t.id));
    const past = st.trips.filter((t) => !shown.has(t.id));
    if (past.length) rows.push(`<li class="empty">Past: ${past.map((t) => `${esc(t.name)} <button class="icon" type="button" data-del-trip="${esc(t.id)}" aria-label="Remove ${esc(t.name)}">×</button>`).join(' ')}</li>`);
    return rows.join('') || '<li class="empty">No trips yet. Add one below with its month and what it will cost.</li>';
  }
  function txRow(t) {
    const src = t.src === 'csv' ? 'from CSV' : t.src === 'email' ? 'from email' : '';
    const srcName = t.source ? (st.sources.find((s) => s.id === t.source) || {}).name : '';
    const cat = t.amount < 0 ? `<select class="w-cat" data-tx-cat="${esc(t.id)}" aria-label="Category">${CATS.filter((c) => c !== 'Income').map((c) => `<option${c === t.cat ? ' selected' : ''}>${c}</option>`).join('')}</select>` : `<small>${esc(srcName ? `Set aside · ${srcName}` : t.cat)}</small>`;
    const amt = t.estimate
      ? `<input class="w-amt" type="number" min="0" step="0.01" data-tx-amt="${esc(t.id)}" value="${Math.abs(t.amount)}" aria-label="Real amount">`
      : `${t.amount > 0 ? '+' : ''}${f.usd(Math.abs(t.amount))}`;
    return `<tr><td class="num">${esc(D.label(t.date))}</td><td>${esc(t.desc || '—')}<br>${cat}${src ? ` <small>${src}</small>` : ''}${t.estimate ? '<br><small class="w-est">estimated · tap the amount to fix</small>' : ''}</td><td class="r num ${t.amount > 0 ? 'up' : ''}">${amt}</td><td class="r"><button class="icon" type="button" data-del-tx="${esc(t.id)}" aria-label="Delete">×</button></td></tr>`;
  }
  /** Replace a list's HTML unless you are typing in it (a server answer shouldn't wipe what you're typing). */
  function setHTML(el, html) {
    const a = document.activeElement;
    if (a && el.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return;
    el.innerHTML = html;
  }
  const setVal = (el, v) => {
    if (document.activeElement !== el) el.value = v == null ? '' : v;
  };

  /* ---------- page ---------- */
  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const p = M.plan(st, D.today());
    $('wMsg').hidden = !msg;
    $('wMsg').textContent = msg;

    const needs = needsHTML();
    $('wNeedsCard').hidden = !needs;
    setHTML($('wNeeds'), needs);
    const run = inbox.lastRun;
    $('wLogCard').hidden = !run && !myLogged().length;
    $('wLogWhen').textContent = run ? `Last check ${D.rel(D.key(new Date(run.at)))}` : '';
    setHTML($('wLog'), loggedHTML());

    const left = W.left();
    $('wBig').textContent = left == null ? f.usd0(W.spent()) : f.usd0(Math.abs(left));
    $('wBigL').textContent = left == null ? 'spent this month' : left >= 0 ? 'left this month' : 'over budget this month';
    $('wBig').className = 'big num' + (left != null && left < 0 ? ' down' : '');
    $('wMonth').textContent = `${f.usd0(W.spent())} spent · ${f.usd0(W.earned())} in${st.budget != null ? ` · budget ${f.usd0(st.budget)}` : ''}`;
    setVal($('wBudget'), st.budget);
    const byCat = {};
    for (const t of W.monthTx()) if (t.amount < 0) byCat[t.cat] = (byCat[t.cat] || 0) - t.amount;
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const top = cats.length ? cats[0][1] : 1;
    $('wCats').innerHTML = cats.length
      ? cats.map(([c, v]) => `<div class="w-bar"><span>${esc(c)}</span><i style="--w:${Math.max(3, (v / top) * 100)}%"></i><b class="num">${f.usd0(v)}</b></div>`).join('')
      : '<p class="empty">Nothing spent this month yet.</p>';

    // Money plan
    setVal($('wTake'), st.takeHome);
    const sug = p.takeHomeSuggest;
    $('wTakeUse').hidden = !(sug && sug !== p.takeHome);
    $('wTakeUse').textContent = sug ? `Use ${f.usd0(sug)} from your income` : '';
    $('wPlan').innerHTML = planHTML(p);

    // Trips
    $('wFund').textContent = `Trip fund ${f.usd0(p.fund.balance)}${p.fund.perMonth ? ` · about ${f.usd0(p.fund.perMonth)} a month set aside (${p.fund.from === 'typed' ? 'your average' : 'from your payouts'})` : ''}`;
    setHTML($('wTrips'), tripsHTML(p));
    const srcs = st.sources;
    $('wAddPay').hidden = !srcs.length;
    $('wPayHint').hidden = !!srcs.length;
    const paySel = $('wPaySrc');
    if (document.activeElement !== paySel) paySel.innerHTML = srcs.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    if (document.activeElement !== $('wPayAmt') && !$('wPayAmt').value && srcs[0] && srcs[0].usual) $('wPayAmt').placeholder = String(srcs[0].usual);

    // Linked balances
    $('wLinked').innerHTML = linkedHTML();
    $('wLinkMsg').textContent = linkMsg;
    $('wLinkRef').hidden = !(linked && linked.on && (linked.items.length || linked.pending));
    $('wLinkRef').disabled = !!linkBusy;
    $('wLinkRef').textContent = linkBusy === 'refresh' ? 'Checking…' : 'Refresh';
    for (const [kind, id] of [['savings', 'wSavBal'], ['investing', 'wInvBal']]) $(id).disabled = linkFor(kind).some((i) => i.total != null);

    // Accounts
    const sv = st.accounts.savings;
    setVal($('wSavBal'), sv.balance);
    setVal($('wSavApy'), sv.apy);
    setVal($('wInvBal'), st.accounts.investing.balance);
    setVal($('wChkBal'), st.accounts.checking.balance);
    $('wChkAsOf').textContent = st.accounts.checking.asOf ? `as of ${D.rel(st.accounts.checking.asOf)}` : '';
    $('wSavAsOf').textContent = sv.asOf ? `as of ${D.rel(sv.asOf)}` : '';
    $('wApyAsOf').textContent = sv.apyAsOf ? `as of ${D.rel(sv.apyAsOf)}` : '';
    $('wInvAsOf').textContent = st.accounts.investing.asOf ? `as of ${D.rel(st.accounts.investing.asOf)}` : '';
    $('wRoth').checked = !!st.accounts.roth;
    setHTML(
      $('wSrcs'),
      srcs.length
        ? srcs.map((s) => `<li class="sc-it"><span><b>${esc(s.name)}</b><small>Set aside for trips</small></span><label class="field w-usual">Usual payout<input type="number" min="0" step="0.01" data-src-usual="${esc(s.id)}" value="${s.usual == null ? '' : s.usual}"></label><label class="field w-usual">About per month<input type="number" min="0" step="1" data-src-monthly="${esc(s.id)}" value="${s.monthly == null ? '' : s.monthly}"></label><button class="icon" type="button" data-del-src="${esc(s.id)}" aria-label="Remove ${esc(s.name)}">×</button></li>`).join('')
        : '<li class="empty">No set-aside income yet. Add one if money from a side job goes to trips.</li>'
    );

    // Bills
    const ym = thisMonth();
    setHTML(
      $('wBills'),
      st.bills.length
        ? st.bills
            .slice()
            .sort((a, b) => a.day - b.day)
            .map((b) => {
              const tags = [b.kind === 'sub' ? 'Subscription' : 'Bill', D.label(billDate(b, ym)), b.varies ? 'amount varies' : '', b.payLater ? `pay later${b.apr != null ? ` · ${b.apr}% APR` : ''}` : '', W.paid(b) ? 'paid' : ''].filter(Boolean).join(' · ');
              const more = `<details class="w-more" data-bill-more="${esc(b.id)}"${openBills.has(b.id) ? ' open' : ''}><summary>More</summary><div class="row tight"><label class="fine"><input type="checkbox" data-bill-flag="payLater" data-bill="${esc(b.id)}"${b.payLater ? ' checked' : ''}> Pay-later plan</label><label class="fine"><input type="checkbox" data-bill-flag="varies" data-bill="${esc(b.id)}"${b.varies ? ' checked' : ''}> Amount varies</label></div>${b.payLater ? `<div class="row tight"><label class="field">APR %<input type="number" min="0" step="0.01" data-bill-num="apr" data-bill="${esc(b.id)}" value="${b.apr == null ? '' : b.apr}" placeholder="check the app"></label><label class="field">Still owed<input type="number" min="0" step="0.01" data-bill-num="balance" data-bill="${esc(b.id)}" value="${b.balance == null ? '' : b.balance}"></label></div>` : ''}</details>`;
              return `<li class="sc-it w-bill${W.paid(b) ? ' done' : ''}"><label><input type="checkbox" data-paid="${esc(b.id)}"${W.paid(b) ? ' checked' : ''}><span><b>${esc(b.name)}</b><small>${esc(tags)}</small></span></label><span class="num">${f.usd(b.amount)}</span><button class="icon" type="button" data-del-bill="${esc(b.id)}" aria-label="Remove ${esc(b.name)}">×</button>${more}</li>`;
            })
            .join('')
        : '<li class="empty">No bills yet. Add rent, phone, insurance and every subscription.</li>'
    );
    $('wBillSum').textContent = st.bills.length ? `${f.usd(p.bills)} a month · subscriptions ${f.usd(st.bills.filter((b) => b.kind === 'sub').reduce((s, b) => s + b.amount, 0))}` : '';

    // Savings goal
    const g = st.goal;
    $('wGoal').innerHTML = g
      ? `<div class="w-goal"><b>${esc(g.name)}</b><span class="num">${f.usd0(g.saved)} of ${f.usd0(g.target)}</span></div><div class="w-prog"><i style="--w:${Math.min(100, (g.saved / g.target) * 100)}%"></i></div><p class="fine">${g.saved >= g.target ? 'Goal reached.' : `${f.usd0(g.target - g.saved)} to go.`}</p>`
      : '<p class="empty">No savings goal yet.</p>';
    $('wGoalForm').hidden = !g;
    $('wGoalNew').hidden = !!g;
    $('wGoalDrop').hidden = !g;

    // Spending
    const recent = st.tx.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 40);
    setHTML($('wTx'), recent.length ? recent.map(txRow).join('') : '<tr><td colspan="4" class="empty">No spending yet. The email check logs purchases here, or type one above or import a bank CSV.</td></tr>');
    $('wImpMsg').innerHTML = lastImport;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || b.type === 'submit') return;
    if (b.dataset.mailDo || b.dataset.mailSkip) {
      const id = b.dataset.mailDo || b.dataset.mailSkip;
      const it = mine().find((x) => x.id === id);
      if (!it) return;
      if (b.dataset.mailDo) applyMail(it);
      return resolveMail(id, b.dataset.mailDo ? 'done' : 'dismissed');
    }
    if (b.dataset.link) return startLink(b.dataset.link, b.dataset.linkId || '');
    if (b.dataset.unlink) return confirm('Disconnect this account? The last balance stays, and you can type over it.') && linkedOp({ op: 'remove', id: b.dataset.unlink }, 'remove');
    if (b.id === 'wLinkRef') return linkedOp({ op: 'refresh', force: true }, 'refresh');
    if (b.dataset.mailUndo) return undoMail(b.dataset.mailUndo);
    if (b.dataset.delBill) return change({ op: 'bill.del', id: b.dataset.delBill });
    if (b.dataset.delTx) return change({ op: 'tx.del', id: b.dataset.delTx });
    if (b.dataset.delTrip) return confirm('Remove this trip?') && change({ op: 'trip.del', id: b.dataset.delTrip });
    if (b.dataset.delSrc) return confirm('Remove this set-aside income? Payouts already logged stay.') && change({ op: 'source.del', id: b.dataset.delSrc });
    if (b.dataset.undo) {
      const r = change({ op: 'tx.undoImport', batch: b.dataset.undo });
      lastImport = r.ok ? `Removed the ${r.removed} imported rows.` : '';
      return redraw();
    }
    if (b.id === 'wTakeUse') return change({ op: 'takeHome', amount: M.plan(st, D.today()).takeHomeSuggest });
    if (b.id === 'wGoalDrop' && confirm('Remove the savings goal?')) change({ op: 'goal.drop' });
  }
  function onChange(e) {
    const $ = (id) => root.querySelector('#' + id);
    const t = e.target;
    const d = t.dataset;
    // A value typed in a list row is committed: let go of it so the row redraws with the new numbers.
    const commit = () => t.closest('ul, tbody') && t.blur();
    if (d.paid) return W.togglePaid(d.paid);
    if (d.txCat) return commit(), change({ op: 'tx.cat', id: d.txCat, cat: t.value });
    if (d.txAmt) return commit(), change({ op: 'tx.amount', id: d.txAmt, amount: t.value });
    if (d.tripCost) return commit(), change({ op: 'trip.set', id: d.tripCost, cost: numOrNull(t.value) });
    if (d.srcUsual) return commit(), change({ op: 'source.set', id: d.srcUsual, usual: numOrNull(t.value) });
    if (d.srcMonthly) return commit(), change({ op: 'source.set', id: d.srcMonthly, monthly: numOrNull(t.value) });
    if (d.billFlag) return change({ op: 'bill.set', id: d.bill, [d.billFlag]: t.checked });
    if (d.billNum) return commit(), change({ op: 'bill.set', id: d.bill, [d.billNum]: numOrNull(t.value) });
    if (t.id === 'wBudget') return change({ op: 'budget', amount: t.value });
    if (t.id === 'wTake') return change({ op: 'takeHome', amount: numOrNull(t.value) });
    if (t.id === 'wSavBal') return change({ op: 'accounts', savings: { balance: numOrNull(t.value) } });
    if (t.id === 'wSavApy') return change({ op: 'accounts', savings: { apy: numOrNull(t.value) } });
    if (t.id === 'wInvBal') return change({ op: 'accounts', investing: { balance: numOrNull(t.value) } });
    if (t.id === 'wChkBal') return change({ op: 'accounts', checking: { balance: numOrNull(t.value) } });
    if (t.id === 'wRoth') return change({ op: 'accounts', roth: t.checked });
    if (t.id === 'wFile') {
      const file = t.files && t.files[0];
      if (!file) return;
      if (file.size > 3e6) {
        lastImport = 'That file is too big. Download one or two months at a time.';
        return redraw();
      }
      file.text().then((text) => {
        const r = importCSV(text, $('wFlip').checked);
        lastImport = r.error
          ? esc(r.error)
          : `Imported ${r.added} row${r.added === 1 ? '' : 's'} (${f.usd0(r.spent)} spent, ${f.usd0(r.earned)} in)${r.dupes ? `, skipped ${r.dupes} already here` : ''}${r.bad ? `, ${r.bad} without a date or amount` : ''}. ${r.added ? `<button class="btn small" type="button" data-undo="${esc(r.batch)}">Undo import</button>` : ''}${r.added >= 5 && r.ins / r.added > 0.8 ? ' Most rows came in as money in: if they are purchases, undo, tick “Purchases show as positive numbers” and import again.' : ''}`;
        t.value = '';
        redraw();
      });
    }
  }
  function onToggle(e) {
    const id = e.target.dataset && e.target.dataset.billMore;
    if (!id) return;
    if (e.target.open) openBills.add(id);
    else openBills.delete(id);
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const form = e.target;
    const id = form.id;
    if (form.dataset.tripPay) {
      const amt = parseFloat(form.elements.amt.value);
      if (!(amt > 0)) return;
      if (change({ op: 'trip.pay', id: form.dataset.tripPay, amount: amt, fromFund: form.elements.fund.checked }).ok) form.elements.amt.value = '';
      return;
    }
    if (id === 'wAddTx') {
      const amt = Math.abs(parseFloat($('wAmt').value));
      const dir = $('wDir').value;
      if (!amt) return;
      const r = change({ op: 'tx.add', date: $('wDate').value, amount: dir === 'in' ? amt : -amt, desc: $('wDesc').value, cat: dir === 'in' ? 'Income' : $('wCat').value });
      if (!r.ok) return;
      $('wAmt').value = '';
      $('wDesc').value = '';
      $('wAmt').focus();
      return;
    }
    if (id === 'wAddBill') {
      const r = change({ op: 'bill.add', name: $('wBillName').value, amount: Math.abs(parseFloat($('wBillAmt').value)), day: $('wBillDay').value, kind: $('wBillKind').value });
      if (r.ok) {
        $('wBillName').value = '';
        $('wBillAmt').value = '';
      }
      return;
    }
    if (id === 'wAddTrip') {
      const r = change({ op: 'trip.add', name: $('wTripName').value, date: $('wTripDate').value, cost: numOrNull($('wTripCost').value) });
      if (r.ok) {
        $('wTripName').value = '';
        $('wTripCost').value = '';
      }
      return;
    }
    if (id === 'wAddPay') {
      const s = st.sources.find((x) => x.id === $('wPaySrc').value);
      const amt = parseFloat($('wPayAmt').value) || (s && s.usual) || 0;
      if (!s || !(amt > 0)) return;
      if (change({ op: 'tx.add', source: s.id, amount: amt, date: $('wPayDate').value, desc: s.name }).ok) $('wPayAmt').value = '';
      return;
    }
    if (id === 'wAddSrc') {
      const r = change({ op: 'source.add', name: $('wSrcName').value, usual: numOrNull($('wSrcUsual').value) });
      if (r.ok) {
        $('wSrcName').value = '';
        $('wSrcUsual').value = '';
      }
      return;
    }
    if (id === 'wGoalNew') return change({ op: 'goal.set', name: $('wGoalName').value, target: $('wGoalTarget').value });
    if (id === 'wGoalForm') {
      if (change({ op: 'goal.add', amount: $('wGoalAdd').value }).ok) $('wGoalAdd').value = '';
    }
  }

  CM.panels.wallet = {
    eyebrow: 'Wallet · look-only',
    sub: 'Spending logged from your email, bills, and a money plan for savings, trips and investing. It can show balances live, look-only. It never sees a bank password and can’t move money.',
    status: () => W.status(),
    summary: () => {
      const due = W.billsDue(7);
      const mail = mine().slice(0, 5).map((i) => i.title);
      const p = W.plan();
      const plan = p.leftover == null ? '' : ` Money plan: ${f.usd0(p.leftover)} left a month after bills and everyday spending; ${p.steps.filter((s) => s.give > 0).map((s) => `${s.label} ${f.usd0(s.give)}`).join(', ')}.${p.short.length ? ` Short: ${p.short.map((s) => `${s.label} ${f.usd0(s.amount)}`).join(', ')}.` : ''}`;
      const trips = p.trips.length ? ` Trips: ${p.trips.map((t) => (t.cost == null ? `${t.name} (${when(t.date)}, no cost yet)` : `${t.name} (${when(t.date)}, ${f.usd0(t.monthly)} a month from pay)`)).join('; ')}.` : '';
      const ac = st.accounts;
      const bal = [['savings', ac.savings.balance], ['checking', ac.checking.balance], ['investing', ac.investing.balance]].filter(([, v]) => v != null).map(([k, v]) => `${k} ${f.usd0(v)}`);
      const accts = bal.length ? ` Balances${linked && linked.items.length ? ` (live from Plaid: ${linked.items.map((i) => i.kind).join(', ')}; the rest typed)` : ' he typed'}: ${bal.join(', ')}.` : '';
      return `Wallet: ${W.status()}.${accts}${mail.length ? ` From email, waiting for a look: ${mail.join('; ')}.` : ''}${due.length ? ` Bills this week: ${due.map((x) => `${x.bill.name} ${f.usd(x.bill.amount)} ${D.rel(x.date)}`).join(', ')}.` : ''}${plan}${trips}${st.goal ? ` Savings goal ${st.goal.name}: ${f.usd0(st.goal.saved)} of ${f.usd0(st.goal.target)}.` : ''}`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `
      <p class="w-err s12" id="wMsg" role="alert" hidden></p>
      <div class="grid">
        <article class="card s12" id="wNeedsCard" hidden><header class="card-h"><h3>Needs a look</h3><span class="fine">from your email</span></header>
          <ul class="sc-list" id="wNeeds"></ul>
        </article>
        <article class="card s5"><header class="card-h"><h3>This month</h3><span class="fine" id="wMonth"></span></header>
          <p class="big num" id="wBig"></p><p class="fine" id="wBigL"></p>
          <label class="field mt" style="max-width:220px">Monthly spending budget<input id="wBudget" type="number" min="0" step="10" placeholder="e.g. 800"></label>
          <div class="w-cats mt" id="wCats"></div>
        </article>
        <article class="card s7" id="wLogCard" hidden><header class="card-h"><h3>Logged from email</h3><span class="fine" id="wLogWhen"></span></header>
          <p class="fine">A daily check reads your email (read-only) and logs purchases, payments and bill changes here by itself. Undo anything that’s wrong.</p>
          <ul class="sc-list" id="wLog"></ul>
        </article>
        <article class="card s7" id="wPlanCard"><header class="card-h"><h3>Money plan</h3><span class="fine">this month</span></header>
          <div class="row tight"><label class="field" style="max-width:200px">Monthly take-home<input id="wTake" type="number" min="0" step="10" placeholder="after taxes"></label><button class="btn small" type="button" id="wTakeUse" hidden style="align-self:flex-end"></button></div>
          <div id="wPlan"></div>
        </article>
        <article class="card s5" id="wAcctCard"><header class="card-h"><h3>Accounts</h3><span class="fine">linked balances fill in, type the rest</span></header>
          <section class="w-link" id="wLinkCard">
            <div class="w-link-h"><h4 class="w-h4">Linked balances</h4><button class="btn small" type="button" id="wLinkRef" hidden>Refresh</button></div>
            <div id="wLinked"></div>
            <p class="w-stale" id="wLinkMsg" role="status" aria-live="polite"></p>
            <p class="fine">You sign in on the bank’s own page. Jarvis only reads the balance: no password, no transfers, no trades.</p>
          </section>
          <div class="row tight">
            <label class="field">Savings balance<input id="wSavBal" type="number" min="0" step="1"><small class="w-asof" id="wSavAsOf"></small></label>
            <label class="field">Savings APY %<input id="wSavApy" type="number" min="0" step="0.01"><small class="w-asof" id="wApyAsOf"></small></label>
          </div>
          <div class="row tight">
            <label class="field">Checking balance<input id="wChkBal" type="number" min="0" step="1"><small class="w-asof" id="wChkAsOf"></small></label>
            <label class="field">Investing balance<input id="wInvBal" type="number" min="0" step="1"><small class="w-asof" id="wInvAsOf"></small></label>
          </div>
          <label class="fine" style="display:flex;gap:6px;align-items:center;margin:4px 0 0"><input type="checkbox" id="wRoth"> I have a Roth IRA</label>
          <h4 class="w-h4">Income set aside for trips</h4>
          <ul class="sc-list" id="wSrcs"></ul>
          <form class="row" id="wAddSrc">
            <label class="field">Name<input id="wSrcName" maxlength="30" placeholder="Side job" autocomplete="off"></label>
            <label class="field" style="max-width:120px">Usual payout<input id="wSrcUsual" type="number" min="0" step="0.01"></label>
            <button class="btn small" type="submit" style="align-self:flex-end">Add</button>
          </form>
        </article>
        <article class="card s7" id="wTripsCard"><header class="card-h"><h3>Trips</h3><span class="fine" id="wFund"></span></header>
          <ul class="sc-list" id="wTrips"></ul>
          <form class="row" id="wAddTrip">
            <label class="field" style="flex-basis:150px">Trip<input id="wTripName" maxlength="40" placeholder="Beach trip" autocomplete="off"></label>
            <label class="field" style="flex-basis:130px">Month<input id="wTripDate" type="month"></label>
            <label class="field" style="flex-basis:90px">Cost<input id="wTripCost" type="number" min="0" step="1" placeholder="optional"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add trip</button>
          </form>
          <form class="row" id="wAddPay" hidden>
            <label class="field">Payout from<select id="wPaySrc"></select></label>
            <label class="field" style="flex-basis:90px">Amount<input id="wPayAmt" type="number" min="0" step="0.01"></label>
            <label class="field">Date<input id="wPayDate" type="date" value="${D.today()}"></label>
            <button class="btn small" type="submit" style="align-self:flex-end">Add payout</button>
          </form>
          <p class="fine" id="wPayHint">Money from a side job can go to trips: add it under Accounts, then log each payout here.</p>
        </article>
        <article class="card s5"><header class="card-h"><h3>Savings goal</h3><button class="btn small" type="button" id="wGoalDrop">Remove</button></header>
          <div id="wGoal"></div>
          <form class="row" id="wGoalForm" hidden><label class="field" style="max-width:160px">Add to it<input id="wGoalAdd" type="number" step="1" placeholder="50 (or -50)"></label><button class="btn" type="submit" style="align-self:flex-end">Add</button></form>
          <form class="row" id="wGoalNew" hidden><label class="field">Goal<input id="wGoalName" maxlength="40" placeholder="Meet fees and travel" autocomplete="off"></label><label class="field" style="max-width:140px">Target<input id="wGoalTarget" type="number" min="1" step="1" placeholder="1500"></label><button class="btn" type="submit" style="align-self:flex-end">Set</button></form>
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
        <article class="card s5"><header class="card-h"><h3>Bills and subscriptions</h3><span class="fine" id="wBillSum"></span></header>
          <ul class="sc-list" id="wBills"></ul>
          <form class="row" id="wAddBill">
            <label class="field" style="flex-basis:150px">Name<input id="wBillName" maxlength="40" placeholder="Phone" autocomplete="off"></label>
            <label class="field" style="flex-basis:90px">Amount<input id="wBillAmt" type="number" min="0" step="0.01" placeholder="45"></label>
            <label class="field" style="flex-basis:80px">Day of month<input id="wBillDay" type="number" min="1" max="31" value="1"></label>
            <label class="field">Type<select id="wBillKind"><option value="bill">Bill</option><option value="sub">Subscription</option></select></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
        </article>
        <article class="card s12"><header class="card-h"><h3>Bank CSV</h3></header>
          <ul class="cardlist">
            <li>On your bank’s website, open the account, choose Download or Export, and pick CSV for the last month or two. Then tap Import bank CSV here.</li>
            <li>Rows already here are skipped (including purchases the email check logged), so importing the same month twice is fine. Categories are guessed from the store name.</li>
            <li>The file is read in your browser and saved only in your Jarvis. Wallet never sees your bank password and can’t move money.</li>
          </ul>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      el.addEventListener('toggle', onToggle, true);
      lastImport = '';
      msg = '';
      render();
      pull();
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
        root.removeEventListener('submit', onSubmit);
        root.removeEventListener('toggle', onToggle, true);
      }
      root = null;
    },
  };
  W._importCSV = importCSV; // for tests
})();
