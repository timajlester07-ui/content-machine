/*
 * Rules: the business setup checklist. Taxes and records, posting rules (sponsor disclosure,
 * music on paid posts, no fake engagement), and selling rules (disclaimer, refunds, sales tax, claims).
 * Plain-language reminders to tick off, not legal or tax advice: the items that need a pro say so.
 * Saved in the store under 'rules'.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'rules';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, done: {}, skip: {} };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  const changed = () => {
    save();
    if (root) render();
  };

  const ITEMS = [
    ['Money and taxes', 'records', 'Keep a record of every business dollar', 'Sales, sponsor pay and creator payouts all count as income for taxes, even small amounts and even when no tax form shows up. Money keeps the record.', 'money'],
    ['Money and taxes', 'aside', 'Set money aside for taxes', 'Nobody takes taxes out of business money for you. Money shows what to set aside; a tax pro can give you the right percentage.', 'money'],
    ['Money and taxes', 'ein', 'Get a free EIN (optional)', 'Lets you give brands a business number instead of your Social Security number on a W-9. It’s free at irs.gov; never pay a website for one.', ''],
    ['Money and taxes', 'forms', 'Keep W-9s and 1099s together', 'Brands that pay you usually ask for a W-9 and may send a 1099 early in the year. Keep them for tax time.', ''],
    ['Money and taxes', 'llc', 'Decide on an LLC later', 'You don’t need one to start selling. It costs a state filing fee plus a yearly fee, so most people wait until the business makes steady money, then ask a pro.', ''],
    ['Posting', 'disclose', 'Disclose every sponsored post', 'Say the brand sponsors you, put #ad on screen and at the start of the caption, and turn on TikTok’s paid partnership label. The FTC wants it easy to notice; the label alone may not be enough.', 'deals'],
    ['Posting', 'music', 'Licensed music on sponsored posts', 'Paid posts shouldn’t use regular trending songs. Pick from TikTok’s Commercial Music Library or use your own audio.', ''],
    ['Posting', 'fake', 'No bought followers or engagement groups', 'TikTok removes fake engagement, and brands check for it before they pay.', ''],
    ['Posting', 'contracts', 'Read sponsor contracts before you sign', 'Check how long they can use your videos, whether you can’t work with other brands, exactly what you must post, and when you get paid.', 'deals'],
    ['Selling', 'disclaimer', 'Put a health disclaimer in the product', 'One line is enough: not medical advice; check with a doctor before starting a training program.', 'maker'],
    ['Selling', 'refunds', 'Write a refund policy', 'Say what happens if someone wants their money back, and put it on the listing so nobody is surprised.', 'sales'],
    ['Selling', 'salestax', 'Check sales tax on digital products', 'If you sell on Payhip, it handles EU and UK VAT for you. In the US, whether downloads are taxed depends on the state, so check your state’s rule.', ''],
    ['Selling', 'claims', 'Only promise what you can back up', 'No “guaranteed PR” or “add 50 lb in 12 weeks”. Say what the program is and what it did for you. Reviewer flags these.', 'reviewer'],
  ].map(([group, id, title, why, open]) => ({ group, id, title, why, open }));

  const R = (CM.rules = {
    items: () => ITEMS.map((i) => ({ ...i, done: !!st.done[i.id], skip: !!st.skip[i.id] })),
    todo: () => R.items().filter((i) => !i.done && !i.skip),
    toggle(id) {
      if (!ITEMS.some((i) => i.id === id)) return;
      if (st.done[id]) delete st.done[id];
      else st.done[id] = D.today();
      changed();
    },
    /** Studio checkboxes: tick('done', id). */
    tick(kind, id) {
      if (kind === 'done') R.toggle(id);
    },
    status() {
      const n = R.items().filter((i) => i.done || i.skip).length;
      return n === ITEMS.length ? 'All set' : `${n} of ${ITEMS.length} done`;
    },
  });

  function render() {
    if (!root) return;
    const groups = [...new Set(ITEMS.map((i) => i.group))];
    root.querySelector('#ruList').innerHTML = groups
      .map(
        (g) => `<h3 class="mk-h">${esc(g)}</h3><div class="co-habits">${R.items()
          .filter((i) => i.group === g)
          .map(
            (i) => `<div class="co-habit ru-item${i.skip ? ' ru-skip' : ''}"><input type="checkbox" data-done="${i.id}" aria-label="${esc(i.title)}"${i.done ? ' checked' : ''}${i.skip ? ' disabled' : ''}><span>${esc(i.title)}<small class="fine" style="display:block;margin:2px 0 0">${esc(i.why)}</small></span>
            <span class="row" style="margin:0 0 0 auto;gap:6px;flex-wrap:nowrap">${i.open ? `<button class="btn small" type="button" data-open="${i.open}">Open</button>` : ''}<button class="btn small" type="button" data-skip="${i.id}">${i.skip ? 'Undo' : 'Not for me'}</button></span></div>`
          )
          .join('')}</div>`
      )
      .join('');
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.open && CM.app) return CM.app.open(b.dataset.open);
    if (b.dataset.skip) {
      if (st.skip[b.dataset.skip]) delete st.skip[b.dataset.skip];
      else st.skip[b.dataset.skip] = true;
      changed();
    }
  }
  function onChange(e) {
    if (e.target.dataset.done) R.toggle(e.target.dataset.done);
  }

  CM.panels.rules = {
    eyebrow: 'Rules · business setup',
    sub: 'Taxes and records, posting rules and selling rules, in plain words. Reminders to tick off, not legal or tax advice; the ones that need a pro say so.',
    status: () => R.status(),
    summary: () => {
      const next = R.todo().slice(0, 3).map((i) => i.title);
      return `Rules: ${R.status()}.${next.length ? ` Next: ${next.join('; ')}.` : ''}`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `<div class="grid"><article class="card s12" id="ruList"></article></div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      render();
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
      }
      root = null;
    },
  };
})();
