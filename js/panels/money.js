/*
 * Money: business money, kept apart from Wallet (personal money).
 * Income comes in from Sales (each sale) and Deals (sponsor pay marked paid), plus anything you add.
 * Costs come from Sales (store fees) and Ads (test spend), plus anything you add.
 * It shows profit and what to set aside for taxes, and exports a CSV for tax time. It never moves money.
 * Saved in the store under 'money'.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const f = CM.fmt;
  const KEY = 'money';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, setAside: 25, income: [], costs: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  const changed = () => {
    save();
    if (root) render();
  };
  const CATS = { software: 'Software', equipment: 'Equipment', fees: 'Fees', ads: 'Ads', other: 'Other' };
  const safe = (fn) => {
    try {
      return fn() || [];
    } catch (e) {
      return [];
    }
  };

  /** Every business entry: { date, type:'in'|'out', src, what, amount, id? (yours, so you can delete it) }. */
  function entries() {
    const out = [];
    for (const o of safe(() => CM.sales.orders())) {
      if (o.refunded) continue;
      out.push({ date: o.date, type: 'in', src: 'Sales', what: o.product, amount: o.price });
      if (o.fee) out.push({ date: o.date, type: 'out', src: 'Sales', what: `Store fees: ${o.product}`, amount: o.fee });
    }
    for (const p of safe(() => CM.deals.payments())) out.push({ date: p.date, type: 'in', src: 'Deals', what: p.what, amount: p.amount });
    for (const s of safe(() => CM.ads.spends())) out.push({ date: s.date, type: 'out', src: 'Ads', what: s.what, amount: s.amount });
    for (const i of st.income) out.push({ date: i.date, type: 'in', src: 'You', what: i.what, amount: i.amount, id: i.id, list: 'income' });
    for (const c of st.costs) out.push({ date: c.date, type: 'out', src: CATS[c.cat] || 'Other', what: c.what, amount: c.amount, id: c.id, list: 'costs' });
    return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  // CM.money is the dollar-parsing helper in core.js, so this desk lives at CM.moneyDesk.
  const M = (CM.moneyDesk = {
    entries,
    setAside: () => st.setAside,
    /** Totals between two day keys (inclusive). */
    totals(from, to) {
      let inc = 0;
      let out = 0;
      for (const e of entries()) {
        if ((from && e.date < from) || (to && e.date > to)) continue;
        if (e.type === 'in') inc += e.amount;
        else out += e.amount;
      }
      const profit = inc - out;
      return { inc, out, profit, aside: Math.max(0, profit) * (st.setAside / 100) };
    },
    add(list, what, amount, date, cat) {
      amount = CM.money(amount);
      what = String(what || '').trim().slice(0, 80);
      if (!what || amount == null || amount <= 0) return null;
      const e = { id: CM.uid(), date: D.valid(date) ? date : D.today(), what, amount };
      if (list === 'costs') e.cat = CATS[cat] ? cat : 'other';
      st[list === 'costs' ? 'costs' : 'income'].push(e);
      changed();
      return e;
    },
    /** This year's entries as CSV, for you or a tax pro. */
    csv(year = D.today().slice(0, 4)) {
      const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
      const rows = entries()
        .filter((e) => e.date.startsWith(year))
        .reverse()
        .map((e) => [e.date, e.type === 'in' ? 'income' : 'cost', q(e.src), q(e.what), e.amount.toFixed(2)].join(','));
      return ['date,type,source,what,amount', ...rows].join('\n') + '\n';
    },
    status() {
      const y = D.today().slice(0, 4);
      const t = M.totals(y + '-01-01');
      if (!entries().length) return 'No business money yet';
      return `${f.usd0(t.profit)} profit in ${y} · set aside ${f.usd0(t.aside)}`;
    },
  });

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const today = D.today();
    const kv = (t) => `<div><dt>Money in</dt><dd>${f.usd(t.inc)}</dd></div><div><dt>Money out</dt><dd>${f.usd(t.out)}</dd></div><div><dt>Profit</dt><dd>${f.usd(t.profit)}</dd></div><div><dt>Set aside (${st.setAside}%)</dt><dd>${f.usd(t.aside)}</dd></div>`;
    $('mnMonth').innerHTML = kv(M.totals(today.slice(0, 7) + '-01'));
    $('mnYear').innerHTML = kv(M.totals(today.slice(0, 4) + '-01-01'));
    $('mnYearH').textContent = today.slice(0, 4);
    $('mnPct').value = st.setAside;
    const list = entries().filter((e) => e.date.startsWith(today.slice(0, 4))).slice(0, 40);
    $('mnList').innerHTML = list.length
      ? list
          .map(
            (e) => `<li class="w-mail"><div><b>${e.type === 'in' ? '+' : '−'}${f.usd(e.amount)} · ${esc(e.what)}</b><small class="w-src">${esc(D.label(e.date))} · ${esc(e.src)}</small></div>${e.id ? `<button class="icon" type="button" data-del="${e.list}:${e.id}" aria-label="Remove">×</button>` : ''}</li>`
          )
          .join('')
      : '<li class="empty">Nothing this year yet. Sales, paid sponsor deals and ad spend show up here by themselves.</li>';
    $('mnMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.del) {
      const [list, id] = b.dataset.del.split(':');
      if (st[list]) st[list] = st[list].filter((x) => x.id !== id);
      return changed();
    }
    if (b.id === 'mnCsv') {
      const y = D.today().slice(0, 4);
      CM.download(`business-money-${y}.csv`, M.csv(y));
      msg = 'Downloaded this year as a CSV.';
      render();
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    if (e.target.id === 'mnPctForm') {
      const n = Number($('mnPct').value);
      if (isFinite(n) && n >= 0 && n <= 60) {
        st.setAside = Math.round(n);
        save();
        msg = `Setting aside ${st.setAside}% of profit.`;
      } else msg = 'Pick a number from 0 to 60.';
    } else {
      const cost = e.target.id === 'mnCost';
      const x = M.add(cost ? 'costs' : 'income', $(cost ? 'mnCWhat' : 'mnIWhat').value, $(cost ? 'mnCAmt' : 'mnIAmt').value, $(cost ? 'mnCDate' : 'mnIDate').value, cost ? $('mnCat').value : '');
      msg = x ? `Added ${f.usd(x.amount)}.` : 'Type what it was and the amount.';
      if (x) {
        $(cost ? 'mnCWhat' : 'mnIWhat').value = '';
        $(cost ? 'mnCAmt' : 'mnIAmt').value = '';
      }
    }
    render();
  }

  CM.panels.money = {
    eyebrow: 'Money · business money',
    sub: 'What the business makes and spends, profit, and what to set aside for taxes. Separate from Wallet, and it never moves money.',
    status: () => M.status(),
    summary: () => {
      const t = M.totals(D.today().slice(0, 7) + '-01');
      return `Business money: ${M.status()}. This month ${f.usd0(t.inc)} in, ${f.usd0(t.out)} out.`;
    },
    mount(el) {
      root = el;
      msg = '';
      const today = D.today();
      el.innerHTML = `
      <div class="grid">
        <article class="card s6"><header class="card-h"><h3>This month</h3></header><dl class="kv" id="mnMonth"></dl></article>
        <article class="card s6"><header class="card-h"><h3 id="mnYearH"></h3><button class="btn small" type="button" id="mnCsv">Download CSV</button></header><dl class="kv" id="mnYear"></dl>
          <form class="row mt" id="mnPctForm"><label class="field" style="flex-basis:120px">Set aside %<input id="mnPct" type="number" min="0" max="60" step="1"></label><button class="btn small" type="submit" style="align-self:flex-end">Save</button></form>
          <p class="fine">Nobody takes taxes out of business money for you. Many self-employed people set aside 25 to 30% of profit; a tax pro can give you your number.</p></article>
        <article class="card s8"><header class="card-h"><h3>Money in and out</h3><span class="fine" id="mnMsg" aria-live="polite"></span></header><ul class="pr-list" id="mnList"></ul></article>
        <article class="card s4"><header class="card-h"><h3>Add income</h3></header>
          <form id="mnInc"><label class="field">What<input id="mnIWhat" maxlength="80" placeholder="Creator Rewards payout" autocomplete="off"></label>
            <div class="row"><label class="field">Amount<input id="mnIAmt" inputmode="decimal" placeholder="40" autocomplete="off"></label><label class="field">Date<input id="mnIDate" type="date" value="${today}"></label></div>
            <button class="btn mt" type="submit">Add income</button></form>
          <h3 class="mk-h">Add a cost</h3>
          <form id="mnCost"><label class="field">What<input id="mnCWhat" maxlength="80" placeholder="Tripod for filming" autocomplete="off"></label>
            <div class="row"><label class="field">Amount<input id="mnCAmt" inputmode="decimal" placeholder="25" autocomplete="off"></label><label class="field">Kind<select id="mnCat">${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label></div>
            <label class="field mt">Date<input id="mnCDate" type="date" value="${today}"></label>
            <button class="btn mt" type="submit">Add cost</button></form></article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('submit', onSubmit);
      render();
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('submit', onSubmit);
      }
      root = null;
    },
  };
})();
