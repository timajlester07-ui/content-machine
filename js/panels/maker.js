/*
 * Maker: what you sell. Each product has a status, a price, links to its files and a launch checklist.
 * Maker never lists, prices or sells anything by itself: you tick the steps as you do them.
 * Saved in the store under 'maker' (shared by every device through the server).
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'maker';
  const STATUS = { building: 'Building', ready: 'Ready to list', live: 'Live' };
  const STEPS = ['Write the product', 'Make the files buyers download', 'Make a cover image', 'Set a price', 'Put it on a store', 'Test-buy it yourself', 'Link it in your bio', 'Post about it'];

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, products: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  const changed = () => {
    save();
    if (root) render();
  };

  const find = (id) => st.products.find((p) => p.id === id) || null;
  const safeUrl = (u) => (/^https:\/\//i.test(String(u || '')) ? String(u) : '');
  const doneN = (p) => p.steps.filter((s) => s.done).length;

  const M = (CM.maker = {
    products: () => st.products.slice(),
    product: find,
    /** The first product that isn't live yet, else the newest one. */
    current: () => st.products.find((p) => p.status !== 'live') || st.products[st.products.length - 1] || null,
    nextStep: (p) => (p ? p.steps.find((s) => !s.done) || null : null),
    add(name) {
      name = String(name || '').trim().slice(0, 80);
      if (!name) return null;
      const p = { id: CM.uid(), name, status: 'building', price: null, note: '', links: [], steps: STEPS.map((t) => ({ id: CM.uid(), title: t, done: false, doneOn: '' })), made: D.today() };
      st.products.push(p);
      changed();
      return p;
    },
    toggleStep(pid, sid) {
      const p = find(pid);
      const s = p && p.steps.find((x) => x.id === sid);
      if (!s) return;
      s.done = !s.done;
      s.doneOn = s.done ? D.today() : '';
      changed();
    },
    setStatus(pid, status) {
      const p = find(pid);
      if (!p || !STATUS[status]) return;
      p.status = status;
      changed();
    },
    /** Studio checkboxes: tick('step', 'productId:stepId'). */
    tick(kind, id) {
      if (kind !== 'step') return;
      const [pid, sid] = String(id).split(':');
      M.toggleStep(pid, sid);
    },
    status() {
      const p = M.current();
      if (!p) return 'No products yet';
      return `${p.name}: ${STATUS[p.status] || p.status} · ${doneN(p)} of ${p.steps.length} steps`;
    },
  });

  function productCard(p) {
    const links = (p.links || []).map((l) => (safeUrl(l.url) ? `<a class="btn small" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener">${esc(l.label || 'Open')}</a>` : '')).join('');
    const n = doneN(p);
    return `<article class="card s12 mk-prod">
      <header class="card-h"><h3>${esc(p.name)}</h3>
        <label class="fine" style="display:flex;gap:6px;align-items:center;margin:0">Status <select data-status="${p.id}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${p.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label></header>
      <dl class="kv">${p.price != null ? `<div><dt>Price</dt><dd>${CM.fmt.usd(p.price)}</dd></div>` : ''}${p.store ? `<div><dt>Store</dt><dd>${esc(p.store)}</dd></div>` : ''}<div><dt>Launch</dt><dd>${n} of ${p.steps.length} steps done</dd></div></dl>
      ${p.note ? `<p class="fine">${esc(p.note)}</p>` : ''}
      <div class="w-prog mt"><i style="--w:${Math.round((n / Math.max(1, p.steps.length)) * 100)}%"></i></div>
      ${links ? `<div class="row">${links}</div>` : ''}
      <h4 class="mk-h">Launch checklist</h4>
      <div class="co-habits">${p.steps.map((s) => `<label class="co-habit"><input type="checkbox" data-step="${p.id}:${s.id}"${s.done ? ' checked' : ''}><span>${esc(s.title)}${s.done && s.doneOn ? ` <small class="fine">· ${esc(D.label(s.doneOn))}</small>` : ''}</span></label>`).join('')}</div>
    </article>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    $('mkList').innerHTML = st.products.length ? st.products.map(productCard).join('') : '<article class="card s12"><p class="fine">No products yet. Add the first one below, or ask Claude to build one with you.</p></article>';
    $('mkMsg').textContent = msg;
  }

  function onChange(e) {
    const s = e.target.closest('[data-step]');
    if (s) {
      const [pid, sid] = s.dataset.step.split(':');
      return M.toggleStep(pid, sid);
    }
    const t = e.target.closest('[data-status]');
    if (t) return M.setStatus(t.dataset.status, t.value);
  }
  function onSubmit(e) {
    e.preventDefault();
    const inp = root.querySelector('#mkName');
    const p = M.add(inp.value);
    msg = p ? `Added ${p.name}.` : 'Name the product first.';
    if (p) inp.value = '';
    render();
  }

  CM.panels.maker = {
    eyebrow: 'Maker · what you sell',
    sub: 'Each product’s files, price and launch checklist. Nothing is listed or sold until you do it.',
    status: () => M.status(),
    summary: () => {
      const p = M.current();
      if (!p) return 'Maker: no products yet.';
      const next = M.nextStep(p);
      return `Maker: ${M.status()}.${next ? ` Next step: ${next.title}.` : ' Every launch step is done.'}`;
    },
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <div class="s12 grid" id="mkList" style="margin:0"></div>
        <article class="card s12"><header class="card-h"><h3>Add a product</h3></header>
          <form class="row" id="mkAdd">
            <label class="field" style="flex-basis:280px">Name<input id="mkName" maxlength="80" placeholder="Beginner powerlifting program" autocomplete="off"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
            <span class="fine" id="mkMsg" aria-live="polite" style="margin:0;align-self:center"></span>
          </form>
        </article>
      </div>`;
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      render();
    },
    unmount() {
      if (root) {
        root.removeEventListener('change', onChange);
        root.removeEventListener('submit', onSubmit);
      }
      root = null;
    },
  };
})();
