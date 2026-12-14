/*
 * Sales & Support: the store, orders and customer questions.
 * It never sells, refunds or emails anyone. You log each sale and each question, and copy the
 * drafted answer into your own email. Money reads the sales from here.
 * Sales and customer emails the daily email check found wait at the top until you tap Log or Add.
 * Saved in the store under 'sales'.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const f = CM.fmt;
  const KEY = 'sales';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, storeUrl: '', orders: [], questions: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  const changed = () => {
    save();
    if (root) render();
  };

  const products = () => (CM.maker ? CM.maker.products() : []);
  /** Store and customer emails the daily check found (see CM.inbox in wallet.js). */
  const mail = () => (CM.inbox ? CM.inbox.items('sales') : []);
  let unwatch = null;
  const KINDS = { download: 'Can’t find the download', refund: 'Wants a refund', howto: 'How do I use it', other: 'Something else' };

  /** A first guess at what a customer is asking; you can change it. */
  function guess(text) {
    const t = String(text).toLowerCase();
    if (/refund|money back|charge ?back|cancel/.test(t)) return 'refund';
    if (/download|didn.?t get|never got|can.?t find|receipt|access|link (doesn|isn|won)/.test(t)) return 'download';
    if (/\bhow\b|\bkg\b|\blbs?\b|sheet|excel|calculator|week|program|max|meet date/.test(t)) return 'howto';
    return 'other';
  }

  /** The answer you copy into your own email. Words in [brackets] are yours to fill in. */
  function draft(q) {
    const hi = q.who ? `Hey ${q.who.split(/\s+/)[0]},\n\n` : 'Hey,\n\n';
    const end = '\n\nThanks for buying it.';
    if (q.kind === 'download') return `${hi}Sorry about that. The download link is in your receipt email, so check spam and promotions too. Still nothing? Reply with the email you paid with and I’ll get it to you today.${end}`;
    if (q.kind === 'refund') return `${hi}No problem. I’ll refund it today. It can take 5 to 10 business days to show on your card.\n\nIf something in it didn’t work for you, tell me what. I want to fix it.`;
    if (q.kind === 'howto') {
      const calc = /playbook/i.test(q.product || '') || products().some((p) => /playbook/i.test(p.name));
      return calc
        ? `${hi}Open the calculator and go to the Start Here tab. Put in your three maxes, pick lb or kg, and type your meet date. Every week’s weights and dates fill in from that.\n\nStuck on a step? Tell me which one.${end}`
        : `${hi}[Answer the question.]\n\nStuck on anything else? Just reply.${end}`;
    }
    return `${hi}Thanks for reaching out. [Your answer.]`;
  }

  const inRange = (k, from, to) => (!from || k >= from) && (!to || k <= to);
  const S = (CM.sales = {
    orders: () => st.orders.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    questions: () => st.questions.slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
    open: () => S.questions().filter((q) => q.status === 'open'),
    storeUrl: () => st.storeUrl,
    /** Products you can sell: Maker's products that are ready or live. */
    sellable: () => products().filter((p) => p.status !== 'building'),
    live: () => products().filter((p) => p.status === 'live'),
    /** Sales between two day keys (inclusive), refunds left out. */
    count: (from, to) => st.orders.filter((o) => !o.refunded && inRange(o.date, from, to)).length,
    gross: (from, to) => st.orders.filter((o) => !o.refunded && inRange(o.date, from, to)).reduce((s, o) => s + (o.price || 0), 0),
    fees: (from, to) => st.orders.filter((o) => !o.refunded && inRange(o.date, from, to)).reduce((s, o) => s + (o.fee || 0), 0),
    addOrder(product, price, fee, date) {
      price = CM.money(price);
      if (price == null || price < 0) return null;
      const o = { id: CM.uid(), date: D.valid(date) ? date : D.today(), product: String(product || 'Sale').slice(0, 80), price, fee: Math.max(0, CM.money(fee) || 0), refunded: false };
      st.orders.push(o);
      changed();
      return o;
    },
    addQuestion(who, text, kind, product, date) {
      text = String(text || '').trim().slice(0, 600);
      if (!text) return null;
      const q = { id: CM.uid(), date: D.valid(date) ? date : D.today(), who: String(who || '').trim().slice(0, 60), text, kind: KINDS[kind] ? kind : guess(text), product: String(product || '').slice(0, 80), status: 'open', doneOn: '' };
      st.questions.push(q);
      changed();
      return q;
    },
    answer(id) {
      const q = st.questions.find((x) => x.id === id);
      if (!q) return;
      q.status = q.status === 'open' ? 'done' : 'open';
      q.doneOn = q.status === 'done' ? D.today() : '';
      changed();
    },
    draft,
    /** Studio checkboxes: tick('answered', id). */
    tick(kind, id) {
      if (kind === 'answered') S.answer(id);
    },
    mail,
    status() {
      const open = S.open().length;
      const n = mail().length;
      const ask = (n ? `${n} from email to review · ` : '') + (open ? `${open} question${open > 1 ? 's' : ''} to answer · ` : '');
      const m = D.today().slice(0, 7) + '-01';
      const c = S.count(m);
      if (st.orders.length) return `${ask}${c} sale${c === 1 ? '' : 's'} this month · ${f.usd0(S.gross(m))}`;
      if (S.live().length) return `${ask}Live, no sales yet`;
      return `${ask}Not selling yet`;
    },
  });

  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;

  const mailDate = (it) => (D.valid(it.date) ? it.date : it.email && D.valid(it.email.date) ? it.email.date : D.today());
  function mailRow(it) {
    const sale = it.kind === 'sale';
    const facts = sale
      ? [f.usd(it.amount), it.fee ? `${f.usd(it.fee)} fees` : '', D.label(mailDate(it))]
      : [KINDS[it.topic] || KINDS.other, D.label(mailDate(it))];
    const src = CM.inbox.source(it);
    return `<li class="w-mail w-card"><div class="w-head"><b>${esc(sale ? `${it.name || 'Sale'}` : `${it.name || 'A customer'}: “${it.note || it.title}”`)}</b><span class="tag">${sale ? 'Sale' : 'Question'}</span></div>
      <small>${esc(facts.filter(Boolean).join(' · '))}</small>${sale && it.note ? `<small>${esc(it.note)}</small>` : ''}${src ? `<small class="w-src">From ${esc(src)}</small>` : ''}
      <div class="row" style="margin:8px 0 0;gap:6px"><button class="btn small primary" type="button" data-mail-add="${it.id}">${sale ? 'Log the sale' : 'Add the question'}</button><button class="btn small" type="button" data-mail-skip="${it.id}">Dismiss</button></div></li>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const inbox = mail();
    $('slMailCard').hidden = !inbox.length;
    $('slMail').innerHTML = inbox.map(mailRow).join('');
    const m = D.today().slice(0, 7) + '-01';
    const y = D.today().slice(0, 4) + '-01-01';
    const sellable = S.sellable();
    $('slSum').innerHTML = `<div><dt>This month</dt><dd>${S.count(m)} sale${S.count(m) === 1 ? '' : 's'} · ${f.usd(S.gross(m))}${S.fees(m) ? ` · ${f.usd(S.gross(m) - S.fees(m))} after fees` : ''}</dd></div><div><dt>This year</dt><dd>${S.count(y)} · ${f.usd(S.gross(y))}</dd></div><div><dt>All time</dt><dd>${S.count()} · ${f.usd(S.gross())}</dd></div>`;
    $('slQuick').innerHTML = sellable
      .filter((p) => p.price != null)
      .map((p) => `<button class="btn small" type="button" data-quick="${p.id}">Log a ${f.usd0(p.price)} sale: ${esc(p.name)}</button>`)
      .join('');
    const orders = S.orders().slice(0, 15);
    $('slOrders').innerHTML = orders.length
      ? orders
          .map(
            (o) => `<li class="w-mail${o.refunded ? ' sx-sent' : ''}"><div><b>${esc(o.product)} · ${f.usd(o.price)}</b><small class="w-src">${esc(D.label(o.date))}${o.fee ? ` · ${f.usd(o.fee)} fees` : ''}${o.refunded ? ' · refunded' : ''}</small></div>
        <div class="row" style="margin:0;gap:6px"><button class="btn small" type="button" data-refund="${o.id}">${o.refunded ? 'Undo refund' : 'Refunded'}</button><button class="icon" type="button" data-delorder="${o.id}" aria-label="Remove">×</button></div></li>`
          )
          .join('')
      : '<li class="empty">No sales logged yet.</li>';
    $('slProduct').innerHTML = sellable.map((p) => opt(p.name, p.name, '')).join('') + opt('Other', 'Something else', '');
    if (!$('slPrice').value && sellable[0] && sellable[0].price != null) $('slPrice').value = sellable[0].price;
    const prods = products();
    $('slStore').innerHTML = prods.length
      ? prods.map((p) => `<div><dt>${esc(p.name)}</dt><dd>${esc({ building: 'Building', ready: 'Ready to list', live: 'Live' }[p.status] || p.status)}${p.price != null ? ` · ${f.usd0(p.price)}` : ''}</dd></div>`).join('')
      : '<div><dt>Products</dt><dd>None yet. Add one in Maker.</dd></div>';
    $('slUrl').value = st.storeUrl || '';
    $('slOpenStore').hidden = !st.storeUrl;
    if (st.storeUrl) $('slOpenStore').href = st.storeUrl;
    const open = S.open();
    $('slQs').innerHTML = open.length
      ? open
          .map(
            (q) => `<li class="w-mail w-card"><div class="w-head"><b>${esc(q.who || 'A customer')}: “${esc(q.text)}”</b><span class="tag">${esc(KINDS[q.kind])}</span></div>
        <p class="dr-draft">${esc(draft(q))}</p>
        <div class="row" style="margin:8px 0 0;gap:6px"><button class="btn small primary" type="button" data-copy="${q.id}">Copy the answer</button><button class="btn small" type="button" data-answer="${q.id}">Answered</button><button class="icon" type="button" data-delq="${q.id}" aria-label="Remove">×</button></div></li>`
          )
          .join('')
      : '<li class="empty">No questions waiting.</li>';
    const done = S.questions().filter((q) => q.status === 'done').slice(0, 5);
    $('slDone').innerHTML = done.map((q) => `<li class="w-mail sx-sent"><div><b>${esc(q.who || 'A customer')}: ${esc(q.text.slice(0, 90))}</b><small class="w-src">answered ${esc(D.rel(q.doneOn || q.date))}</small></div><button class="btn small" type="button" data-answer="${q.id}">Reopen</button></li>`).join('');
    $('slMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mailAdd || b.dataset.mailSkip) {
      const id = b.dataset.mailAdd || b.dataset.mailSkip;
      const it = mail().find((x) => x.id === id);
      if (!it) return;
      if (b.dataset.mailAdd) {
        const done = it.kind === 'sale' ? S.addOrder(it.name || 'Sale', it.amount, it.fee || 0, mailDate(it)) : S.addQuestion(it.name, it.note || it.title, it.topic, '', mailDate(it));
        if (!done) return;
        msg = it.kind === 'sale' ? `Logged ${f.usd(it.amount)} for ${it.name || 'a sale'}.` : 'Added. The drafted answer is below.';
      }
      return CM.inbox.resolve(id, b.dataset.mailAdd ? 'done' : 'dismissed');
    }
    if (b.dataset.quick) {
      const p = products().find((x) => x.id === b.dataset.quick);
      if (p && S.addOrder(p.name, p.price, 0, D.today())) msg = `Logged a ${f.usd0(p.price)} sale of ${p.name}.`;
      return render();
    }
    if (b.dataset.refund) {
      const o = st.orders.find((x) => x.id === b.dataset.refund);
      if (o) o.refunded = !o.refunded;
      return changed();
    }
    if (b.dataset.delorder) {
      st.orders = st.orders.filter((o) => o.id !== b.dataset.delorder);
      return changed();
    }
    if (b.dataset.answer) return S.answer(b.dataset.answer);
    if (b.dataset.delq) {
      st.questions = st.questions.filter((q) => q.id !== b.dataset.delq);
      return changed();
    }
    if (b.dataset.copy) {
      const q = st.questions.find((x) => x.id === b.dataset.copy);
      if (q)
        CM.copy(draft(q)).then((ok) => {
          msg = ok ? 'Copied. Fill in anything in [brackets], then send it from your email.' : 'Couldn’t copy here. Select the text and copy it.';
          render();
        });
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    if (e.target.id === 'slAdd') {
      const o = S.addOrder($('slProduct').value, $('slPrice').value, $('slFee').value, $('slDate').value);
      msg = o ? `Logged ${f.usd(o.price)} for ${o.product}.` : 'Type the price first.';
      if (o) $('slFee').value = '';
    } else if (e.target.id === 'slUrlForm') {
      const u = CM.https($('slUrl').value);
      if ($('slUrl').value.trim() && !u) msg = 'Use the full https:// link.';
      else {
        st.storeUrl = u;
        save();
        msg = u ? 'Saved the store link.' : 'Removed the store link.';
      }
    } else if (e.target.id === 'slAsk') {
      const q = S.addQuestion($('slWho').value, $('slText').value, $('slKind').value);
      msg = q ? 'Added. The drafted answer is above.' : 'Type what they asked first.';
      if (q) {
        $('slWho').value = '';
        $('slText').value = '';
        $('slKind').value = '';
      }
    }
    render();
  }

  CM.panels.sales = {
    eyebrow: 'Sales & Support · store and customers',
    sub: 'Every sale and customer question in one place, with answers drafted for you to send. It never sells, refunds or emails anyone by itself.',
    status: () => S.status(),
    summary: () => {
      const open = S.open();
      const m = mail();
      return `Sales: ${S.status()}.${m.length ? ` From email, waiting for review: ${m.slice(0, 3).map((i) => i.title).join('; ')}.` : ''}${open.length ? ` Waiting: ${open.slice(0, 3).map((q) => `${q.who || 'a customer'} (${KINDS[q.kind].toLowerCase()})`).join('; ')}.` : ''}`;
    },
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s12" id="slMailCard" hidden><header class="card-h"><h3>From your email</h3><span class="fine">Nothing is logged until you tap</span></header>
          <ul class="pr-list" id="slMail"></ul>
        </article>
        <article class="card s8"><header class="card-h"><h3>Sales</h3></header>
          <dl class="kv" id="slSum"></dl>
          <div class="row mt" id="slQuick"></div>
          <ul class="pr-list mt" id="slOrders"></ul>
          <form class="row" id="slAdd">
            <label class="field">Product<select id="slProduct"></select></label>
            <label class="field" style="flex-basis:90px">Price<input id="slPrice" inputmode="decimal" placeholder="25" autocomplete="off"></label>
            <label class="field" style="flex-basis:90px">Fees<input id="slFee" inputmode="decimal" placeholder="0" autocomplete="off"></label>
            <label class="field" style="flex-basis:140px">Date<input id="slDate" type="date" value="${D.today()}"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Log sale</button>
          </form>
        </article>
        <article class="card s4"><header class="card-h"><h3>Store</h3></header>
          <dl class="kv" id="slStore"></dl>
          <form class="row mt" id="slUrlForm"><label class="field" style="flex-basis:100%">Store link<input id="slUrl" placeholder="https://payhip.com/…" autocomplete="off"></label><button class="btn small" type="submit">Save</button><a class="btn small" id="slOpenStore" target="_blank" rel="noopener" hidden>Open store</a></form>
          <p class="fine mt">Jarvis doesn’t connect to your store. Log each sale here, or once a week from the store’s sales page.</p>
        </article>
        <article class="card s12"><header class="card-h"><h3>Customer questions</h3><span class="fine" id="slMsg" aria-live="polite"></span></header>
          <ul class="pr-list" id="slQs"></ul>
          <form class="row mt" id="slAsk">
            <label class="field" style="flex-basis:140px">Who<input id="slWho" maxlength="60" placeholder="Name" autocomplete="off"></label>
            <label class="field" style="flex-basis:320px">What they said<input id="slText" maxlength="600" placeholder="I never got the download link" autocomplete="off"></label>
            <label class="field" style="flex-basis:170px">About<select id="slKind"><option value="">Guess for me</option>${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
          <ul class="pr-list mt" id="slDone"></ul>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('submit', onSubmit);
      render();
      if (CM.inbox) {
        unwatch = CM.inbox.watch(render);
        CM.inbox.refresh();
      }
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('submit', onSubmit);
      }
      if (unwatch) unwatch();
      unwatch = null;
      root = null;
    },
  };
})();
