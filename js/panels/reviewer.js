/*
 * Reviewer: reads a script or caption before you post it. It checks it against your real numbers
 * (lifts, followers, views), the voice guide's "never" list, sponsor rules (#ad, the paid partnership
 * label, licensed music), blanks left in [brackets], and claims that get videos pulled or buyers upset.
 * The checks are plain rules, so it works without Claude. It only reads; it changes nothing.
 * Saved in the store under 'reviewer' (your numbers and the last few checks).
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'reviewer';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, nums: { squat: null, bench: null, deadlift: null, bw: null }, last: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let result = null;
  const safe = (fn, fb) => {
    try {
      const v = fn();
      return v == null ? fb : v;
    } catch (e) {
      return fb;
    }
  };
  /** Check a draft with the shared rules (js/review-rules.js). Returns { fix, check, blanks, blockers, words, seconds, sponsored }. */
  function check(text, opts = {}) {
    const tk = CM.tiktok;
    const top = safe(() => tk.top(), null);
    return CM.reviewRules(text, {
      nums: st.nums,
      brands: safe(() => CM.deals.brands(), []),
      never: safe(() => CM.librarian.voice().never, ''),
      followers: safe(() => tk.stats().followers, null),
      topViews: top && top.views ? top.views : null,
      sponsored: !!opts.sponsored,
    });
  }

  const R = (CM.reviewer = {
    check,
    nums: () => ({ ...st.nums }),
    last: () => st.last.slice(),
    /** Check and remember the result (title and counts only, not the text). */
    review(text, opts) {
      const r = check(text, opts);
      const title = String(text).trim().split('\n')[0].slice(0, 70) || 'Draft';
      st.last.unshift({ id: CM.uid(), date: D.today(), title, fix: r.fix.length, check: r.check.length });
      st.last = st.last.slice(0, 12);
      save();
      return r;
    },
    status() {
      const l = st.last[0];
      if (!l) return 'Paste a draft to check';
      return l.fix ? `Last draft: ${l.fix} to fix` : 'Last draft: nothing to fix';
    },
  });

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    for (const k of ['squat', 'bench', 'deadlift', 'bw']) $('rvN' + k).value = st.nums[k] != null ? st.nums[k] : '';
    if (result) {
      const li = (cls, t) => `<li class="w-mail"><div><b><span class="rv-dot ${cls}" aria-hidden="true"></span>${esc(t)}</b></div></li>`;
      $('rvOut').innerHTML =
        (result.fix.length ? result.fix.map((t) => li('fix', t)).join('') : li('ok', 'Nothing to fix.')) +
        result.check.map((t) => li('chk', t)).join('');
      $('rvMeta').textContent = `${result.words} words · about ${result.seconds} seconds spoken${result.sponsored ? ' · reads as sponsored' : ''}`;
    } else {
      $('rvOut').innerHTML = '<li class="empty">Paste a script or caption and press Check.</li>';
      $('rvMeta').textContent = '';
    }
    $('rvLast').innerHTML = st.last.length
      ? st.last.slice(0, 6).map((l) => `<li class="w-mail"><div><b>${esc(l.title)}</b><small class="w-src">${esc(D.label(l.date))} · ${l.fix ? `${l.fix} to fix` : 'nothing to fix'}${l.check ? ` · ${l.check} to check` : ''}</small></div></li>`).join('')
      : '<li class="empty">No drafts checked yet.</li>';
  }

  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    if (e.target.id === 'rvNums') {
      for (const k of ['squat', 'bench', 'deadlift', 'bw']) {
        const n = Number($('rvN' + k).value);
        st.nums[k] = $('rvN' + k).value.trim() && n > 0 ? n : null;
      }
      save();
    } else {
      const text = $('rvText').value;
      result = text.trim() ? R.review(text, { sponsored: $('rvSp').checked }) : null;
    }
    render();
  }

  CM.panels.reviewer = {
    eyebrow: 'Reviewer · checks drafts first',
    sub: 'Paste a script or caption. It checks your numbers, the #ad rules, blanks left in [brackets], risky claims and your voice guide before anything goes out.',
    status: () => R.status(),
    summary: () => {
      const l = st.last[0];
      return `Reviewer: ${R.status()}.${l ? ` That was “${l.title}”.` : ''}`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s7"><header class="card-h"><h3>Check a draft</h3><span class="fine" id="rvMeta"></span></header>
          <form id="rvForm"><label class="field">Script or caption<textarea id="rvText" rows="8" placeholder="Paste what you’ll say, the on-screen text and the caption"></textarea></label>
            <div class="row"><label class="co-habit" style="flex:1 1 auto"><input type="checkbox" id="rvSp"><span>This is a sponsored post</span></label><button class="btn primary" type="submit">Check</button></div></form>
          <ul class="pr-list mt" id="rvOut"></ul></article>
        <article class="card s5"><header class="card-h"><h3>Your real numbers</h3></header>
          <form class="row" id="rvNums">
            <label class="field">Squat<input id="rvNsquat" type="number" min="0" step="0.5"></label>
            <label class="field">Bench<input id="rvNbench" type="number" min="0" step="0.5"></label>
            <label class="field">Deadlift<input id="rvNdeadlift" type="number" min="0" step="0.5"></label>
            <label class="field">Bodyweight<input id="rvNbw" type="number" min="0" step="0.5"></label>
            <button class="btn small" type="submit" style="align-self:flex-end">Save</button></form>
          <p class="fine">Followers and views come from Analyst; the “never” list from Librarian; sponsor names from Deals.</p>
          <h3 class="mk-h">Recent checks</h3><ul class="pr-list" id="rvLast"></ul></article>
      </div>`;
      el.addEventListener('submit', onSubmit);
      render();
    },
    unmount() {
      if (root) root.removeEventListener('submit', onSubmit);
      root = null;
    },
  };
})();
