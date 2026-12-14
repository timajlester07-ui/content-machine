/*
 * Ads: paid ads with hard caps. It plans small tests, refuses any test over your caps, and shows
 * whether each sale cost less than it made. It never connects to an ad account or spends anything:
 * you set the same caps in Ads Manager and type the results in. Spend goes to Money as a cost.
 * Saved in the store under 'ads'.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const f = CM.fmt;
  const KEY = 'ads';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, daily: null, total: null, minSales: 10, tests: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  const changed = () => {
    save();
    if (root) render();
  };
  const STATUS = { planned: 'Planned', running: 'Running', done: 'Done' };
  const safe = (fn, fb) => {
    try {
      const v = fn();
      return v == null ? fb : v;
    } catch (e) {
      return fb;
    }
  };
  const salesCount = () => safe(() => CM.sales.count(), 0);
  const liveProduct = () => safe(() => CM.sales.live()[0], null);
  const spentAll = () => st.tests.reduce((s, t) => s + (t.spent || 0), 0);

  const A = (CM.ads = {
    tests: () => st.tests.slice().sort((a, b) => (a.start < b.start ? 1 : -1)),
    caps: () => ({ daily: st.daily, total: st.total }),
    /** Ready means a live product that already sells without ads. */
    ready: () => !!liveProduct() && salesCount() >= st.minSales,
    /** Ad spend for Money: { date, what, amount }. */
    spends: () => st.tests.filter((t) => t.spent > 0).map((t) => ({ date: t.start, what: `Ad test: ${t.what}`, amount: t.spent })),
    spent: spentAll,
    /** Plan a test. Refused (returns a reason string) when it would go over a cap. */
    plan(what, daily, days) {
      what = String(what || '').trim().slice(0, 100);
      daily = CM.money(daily);
      days = Math.round(Number(days));
      if (!what || !daily || daily <= 0 || !(days >= 1 && days <= 30)) return 'Type which video, a daily budget and 1 to 30 days.';
      if (st.daily == null || st.total == null) return 'Set your daily and total caps first.';
      if (daily > st.daily) return `That’s over your daily cap of ${f.usd0(st.daily)}.`;
      const planned = st.tests.filter((t) => t.status !== 'done').reduce((s, t) => s + t.daily * t.days, 0);
      if (spentAll() + planned + daily * days > st.total) return `That would take you past your total cap of ${f.usd0(st.total)} (${f.usd0(spentAll() + planned)} already spent or planned).`;
      st.tests.push({ id: CM.uid(), what, daily, days, start: D.today(), status: 'planned', spent: 0, sales: 0, note: '' });
      changed();
      return '';
    },
    status() {
      const run = st.tests.filter((t) => t.status === 'running').length;
      if (run) return `${run} test${run > 1 ? 's' : ''} running · ${f.usd0(spentAll())} spent`;
      if (!A.ready()) return liveProduct() ? `Not yet: ${salesCount()} of ${st.minSales} sales without ads` : 'Not yet: no live product';
      return st.tests.length ? `${f.usd0(spentAll())} spent so far` : 'Ready for a first small test';
    },
  });

  function verdict(t) {
    const p = liveProduct();
    if (!t.spent) return 'No spend typed in yet.';
    if (!t.sales) return `${f.usd(t.spent)} spent, no sales from it yet.`;
    const per = t.spent / t.sales;
    if (!p || p.price == null) return `Each sale cost ${f.usd(per)} in ads.`;
    const keep = p.price - per;
    return keep > 0 ? `Each sale cost ${f.usd(per)} in ads. You keep about ${f.usd(keep)} per ${f.usd0(p.price)} sale before store fees.` : `Each sale cost ${f.usd(per)} in ads, more than the ${f.usd0(p.price)} price. Stop this one.`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const p = liveProduct();
    const n = salesCount();
    const row = (ok, text) => `<div><dt>${ok ? '✓' : '·'} ${esc(text)}</dt><dd>${ok ? 'Done' : 'Not yet'}</dd></div>`;
    $('adReady').innerHTML = row(!!p, p ? `${p.name} is live` : 'A live product') + row(n >= st.minSales, `${n} of ${st.minSales} sales without ads`) + row(st.daily != null && st.total != null, 'Caps set');
    $('adDaily').value = st.daily != null ? st.daily : '';
    $('adTotal').value = st.total != null ? st.total : '';
    const list = A.tests();
    $('adList').innerHTML = list.length
      ? list
          .map(
            (t) => `<li class="w-mail w-card"><div class="w-head"><b>${esc(t.what)}</b><span class="row" style="margin:0;gap:6px"><select data-status="${t.id}" aria-label="Status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${t.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select><button class="icon" type="button" data-del="${t.id}" aria-label="Remove">×</button></span></div>
        <small>${f.usd0(t.daily)} a day for ${t.days} day${t.days > 1 ? 's' : ''} (up to ${f.usd0(t.daily * t.days)}) · from ${esc(D.label(t.start))}</small>
        <div class="row" style="margin:8px 0 0;gap:6px"><label class="field" style="flex:0 1 120px">Spent<input data-f="spent" data-id="${t.id}" inputmode="decimal" value="${t.spent || ''}" placeholder="$"></label><label class="field" style="flex:0 1 120px">Sales from it<input data-f="sales" data-id="${t.id}" type="number" min="0" step="1" value="${t.sales || ''}"></label></div>
        <small class="w-src">${esc(verdict(t))}</small></li>`
          )
          .join('')
      : '<li class="empty">No tests yet.</li>';
    $('adMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (b && b.dataset.del) {
      st.tests = st.tests.filter((t) => t.id !== b.dataset.del);
      changed();
    }
  }
  function onChange(e) {
    const t = st.tests.find((x) => x.id === (e.target.dataset.status || e.target.dataset.id));
    if (!t) return;
    if (e.target.dataset.status) t.status = STATUS[e.target.value] ? e.target.value : t.status;
    if (e.target.dataset.f === 'spent') t.spent = Math.max(0, CM.money(e.target.value) || 0);
    if (e.target.dataset.f === 'sales') t.sales = Math.max(0, Math.round(Number(e.target.value) || 0));
    msg = st.total != null && spentAll() > st.total ? `Spent ${f.usd0(spentAll())}, past your total cap of ${f.usd0(st.total)}. Pause the ads in Ads Manager.` : '';
    changed();
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    if (e.target.id === 'adCaps') {
      const d = CM.money($('adDaily').value);
      const t = CM.money($('adTotal').value);
      if (!d || !t || d <= 0 || t < d) msg = 'Type a daily cap and a total cap at least as big.';
      else {
        st.daily = d;
        st.total = t;
        save();
        msg = `Caps saved: ${f.usd0(d)} a day, ${f.usd0(t)} total. Set the same in Ads Manager.`;
      }
    } else {
      const why = A.plan($('adWhat').value, $('adDay').value, $('adDays').value);
      msg = why || 'Planned. Start it in Ads Manager with the same budget, then set it to Running here.';
      if (!why) ['adWhat', 'adDay', 'adDays'].forEach((id) => ($(id).value = ''));
    }
    render();
  }

  CM.panels.ads = {
    eyebrow: 'Ads · paid ads with hard caps',
    sub: 'Small ad tests with caps it won’t let you go over, and whether each sale cost less than it made. It never touches your ad account or spends anything.',
    status: () => A.status(),
    summary: () => `Ads: ${A.status()}.${st.daily != null ? ` Caps ${f.usd0(st.daily)} a day, ${f.usd0(st.total)} total.` : ' No caps set.'}`,
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s6"><header class="card-h"><h3>Ready for ads?</h3></header><dl class="kv" id="adReady"></dl>
          <p class="fine mt">Ads make something that already sells sell more. If it doesn’t sell from your own videos yet, paying for views won’t fix that.</p></article>
        <article class="card s6"><header class="card-h"><h3>Your caps</h3></header>
          <form class="row" id="adCaps"><label class="field">Most per day<input id="adDaily" inputmode="decimal" placeholder="$10" autocomplete="off"></label><label class="field">Most in total<input id="adTotal" inputmode="decimal" placeholder="$100" autocomplete="off"></label><button class="btn small" type="submit" style="align-self:flex-end">Save</button></form>
          <p class="fine mt">Jarvis can’t see or change your ad account. Set the same caps in TikTok Ads Manager so they’re enforced there too.</p></article>
        <article class="card s12"><header class="card-h"><h3>Tests</h3><span class="fine" id="adMsg" aria-live="polite"></span></header>
          <ul class="pr-list" id="adList"></ul>
          <form class="row mt" id="adPlan">
            <label class="field" style="flex-basis:260px">Which video to boost<input id="adWhat" maxlength="100" placeholder="Launch video" autocomplete="off"></label>
            <label class="field" style="flex-basis:100px">Per day<input id="adDay" inputmode="decimal" placeholder="$5" autocomplete="off"></label>
            <label class="field" style="flex-basis:80px">Days<input id="adDays" type="number" min="1" max="30" step="1" placeholder="5"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Plan test</button>
          </form></article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      render();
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
})();
