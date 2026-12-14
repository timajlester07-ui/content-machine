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
  const LIFTS = { squat: 'squat', bench: 'bench', deadlift: 'deadlift' };
  const safe = (fn, fb) => {
    try {
      const v = fn();
      return v == null ? fb : v;
    } catch (e) {
      return fb;
    }
  };
  // '2.3M', '40k', '1,200', '2 million' as a number.
  const amount = (n, unit) => {
    const v = parseFloat(String(n).replace(/,/g, ''));
    const u = String(unit || '').toLowerCase();
    return v * (u === 'k' || u === 'thousand' ? 1e3 : u === 'm' || u === 'million' ? 1e6 : 1);
  };

  /** Check a draft. Returns { fix: [..], check: [..], words, seconds }. */
  function check(text, opts = {}) {
    text = String(text || '');
    const low = text.toLowerCase();
    const fix = [];
    const chk = [];
    const words = (text.match(/\S+/g) || []).length;
    const seconds = Math.round(words / 2.5);

    // Sponsors and #ad
    const brands = safe(() => CM.deals.brands(), []).filter((b) => b && b.length > 2);
    const brandHit = brands.find((b) => low.includes(b.toLowerCase()));
    const sponsorWords = /\b(sponsor(ed|s)?|discount|promo ?code|my code|use code|code [a-z0-9]{3,}|% ?off|affiliate|gifted|paid partner(ship)?)\b/i.test(text);
    const sponsored = !!(opts.sponsored || brandHit || sponsorWords);
    const adAt = text.search(/#ad\b|#sponsored\b/i);
    if (sponsored && adAt < 0) fix.push(`This reads as sponsored${brandHit ? ` (${brandHit})` : ''} but has no #ad. Put #ad on screen and at the start of the caption, and turn on TikTok’s paid partnership label.`);
    else if (sponsored && adAt > 100) chk.push('#ad is far down. Move it to the start of the caption, where people see it before “more”.');
    if (sponsored) chk.push('Sponsored: use a sound from TikTok’s Commercial Music Library or your own audio, not a regular trending song.');

    // Blanks
    const blanks = [...new Set((text.match(/\[[^\]\n]{1,40}\]/g) || []).concat(text.match(/\b(TODO|TBD|XXX+)\b/g) || []))];
    if (blanks.length) fix.push(`Fill in before posting: ${blanks.slice(0, 6).join(', ')}${blanks.length > 6 ? '…' : ''}`);

    // Lift numbers against your real ones
    const said = [];
    const re1 = /(\d{2,4})\s*(?:lbs?|pounds)?\s*(squat|bench|deadlift|dead|pull)/gi;
    const re2 = /(squat|bench|deadlift|pull(?:ed)?)\w*\s*(?:of|at|is|was|for)?\s*(\d{2,4})/gi;
    let m;
    while ((m = re1.exec(text))) said.push([m[2], Number(m[1])]);
    while ((m = re2.exec(text))) said.push([m[1], Number(m[2])]);
    const seen = new Set();
    for (const [w, n] of said) {
      const lift = /squat/i.test(w) ? 'squat' : /bench/i.test(w) ? 'bench' : 'deadlift';
      const best = st.nums[lift];
      const k = lift + n;
      if (seen.has(k) || best == null || n < 100) continue;
      seen.add(k);
      if (n > best) fix.push(`You say ${n} ${lift}, but your best on record is ${best}. If that’s a new PR, update your numbers below.`);
    }
    const bw = /(?:weigh|weighing|bodyweight|body weight)\D{0,12}(\d{2,3})/i.exec(text);
    if (bw && st.nums.bw && Math.abs(Number(bw[1]) - st.nums.bw) > 5) chk.push(`You say you weigh ${bw[1]}; your numbers say ${st.nums.bw}.`);

    // Followers and views against Analyst
    const tk = CM.tiktok;
    const stats = safe(() => tk.stats(), {});
    const top = safe(() => tk.top(), null);
    const re3 = /(\d[\d,.]*)\s*(k|m|thousand|million)?\s*(followers|views)/gi;
    while ((m = re3.exec(text))) {
      const v = amount(m[1], m[2]);
      if (m[3].toLowerCase() === 'followers' && stats.followers && v > stats.followers * 1.15) fix.push(`You say ${m[0]}, but you have ${tk.compact(stats.followers)} followers.`);
      if (m[3].toLowerCase() === 'views' && top && top.views && v > top.views * 1.15) fix.push(`You say ${m[0]}, but your biggest video has ${tk.compact(top.views)} views.`);
    }

    // Claims
    const claim = text.match(/\b(guarantee[ds]?|cures?|cured|clinically|proven to|scientifically proven|lose \d+ ?(?:lbs?|pounds) in|burns? fat fast|detox|get rich|passive income|100% (?:results|guaranteed))\b/i);
    if (claim) fix.push(`“${claim[0]}” is a promise people (and TikTok) can hold you to. Say what happened to you instead.`);

    // Voice guide
    const never = safe(() => CM.librarian.voice().never, '');
    for (const w of String(never).split(/[,\n;]+/).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 3)) {
      if (low.includes(w)) fix.push(`Your voice guide says never: “${w}”.`);
    }

    // Shape
    const first = (text.trim().split(/[.!?](?:\s|$)|\n/)[0] || '').trim();
    const fw = (first.match(/\S+/g) || []).length;
    if (fw > 14) chk.push(`The first line is ${fw} words. Hooks that land are usually under 10.`);
    const tags = (text.match(/#\w+/g) || []).length;
    if (tags > 5) chk.push(`${tags} hashtags. Three to five is plenty.`);
    if (seconds > 75) chk.push(`About ${seconds} seconds spoken. Long for one video; cut it or make it a part 2.`);

    return { fix, check: chk, words, seconds, sponsored };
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
