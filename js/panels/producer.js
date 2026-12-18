/*
 * Producer: keeps posting on your weekly target. Plans which idea goes out which day, gives each
 * post a shot list to film from, and counts what went out this week.
 * Ideas come from Writer (the TikTok pipeline). Marking a post as posted moves its idea to Posted there.
 *
 * The server owns the 'producer' key: approved scripts land here on their own, and a post is marked
 * posted on its own when your TikTok video count goes up (postedBy 'auto', with Undo). This page shows
 * each change at once and sends it to POST /api/producer, never as a whole-key save, so a page left
 * open can't wipe posts the server added. The 8 AM morning message switch lives here too (POST /api/loop).
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'producer';
  const SHOTS = [
    'Hook: the first 2 seconds, bar loaded or face to camera',
    'The main set, side angle, whole body in frame',
    'Close-up of the cue you’re teaching',
    'On-screen text with the one point',
    'Ending: the takeaway, or a question for the comments',
  ];

  const okState = (v) => v && v.v === 1 && Array.isArray(v.posts);
  let st = CM.store.get(KEY, null);
  if (!okState(st)) st = { v: 1, target: 3, posts: [] };
  let root = null;
  let msg = '';
  const tk = () => CM.tiktok || null;

  /** Show a change now, then send it; the server's copy replaces ours once no other change is on its way. */
  function change(body) {
    CM.store.keep(KEY, st);
    if (root) render();
    if (!CM.server) return;
    CM.store.send(KEY, '/api/producer', body).then((j) => {
      if (j.last && okState(j.producer)) take(j.producer);
      if (j.error) msg = j.error;
      if (root) render();
    });
  }
  /** Use the server's copy, and move ideas of posts it marked posted to Posted in Writer's pipeline. */
  function take(v) {
    st = v;
    CM.store.keep(KEY, st);
    const t = tk();
    if (!t) return;
    for (const p of st.posts) {
      const i = p.posted && p.postedBy === 'auto' && p.idea ? t.idea(p.idea) : null;
      if (i && i.stage < 3) t.setStage(i.id, 3);
    }
  }
  function pull() {
    if (!CM.store.pull) return;
    CM.store.pull(KEY).then((v) => {
      if (!okState(v)) return;
      take(v);
      if (root) render();
    });
    CM.store.pull('loop').then((v) => {
      if (v && root) render();
    });
  }
  pull();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pull();
  });
  const loop = () => CM.store.get('loop', null) || {};
  function setDigest(on) {
    CM.store.keep('loop', { ...loop(), digest: on });
    if (!CM.server) return;
    CM.store.send('loop', '/api/loop', { digest: on }).then((j) => {
      if (j.last && j.loop) CM.store.keep('loop', j.loop);
      msg = j.error || (on ? 'Morning message on: today’s post and what changed, at 8 AM.' : 'Morning message off.');
      if (root) render();
    });
  }

  const week = (k = D.today()) => {
    const a = D.weekStart(k);
    return Array.from({ length: 7 }, (_, i) => D.add(a, i));
  };
  const inWeek = (k, ref = D.today()) => k >= D.weekStart(ref) && k <= D.add(D.weekStart(ref), 6);
  const sortPosts = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

  const P = (CM.producer = {
    target: () => st.target,
    posts: () => st.posts.slice(),
    on: (k) => st.posts.filter((p) => p.date === k && !p.posted),
    /** Posts that went out this week: Producer's own, plus pipeline items moved to Posted and not planned here. */
    doneThisWeek() {
      const mine = st.posts.filter((p) => p.posted && inWeek(p.postedOn || p.date));
      const linked = new Set(st.posts.map((p) => p.idea).filter(Boolean));
      const t = tk();
      const other = t ? t.posted().filter((i) => i.posted && !linked.has(i.id) && inWeek(D.key(new Date(i.posted)))) : [];
      return mine.length + other.length;
    },
    plannedThisWeek: () => st.posts.filter((p) => !p.posted && inWeek(p.date) && p.date >= D.today()).length,
    overdue: () => st.posts.filter((p) => !p.posted && p.date < D.today()).sort(sortPosts),
    /** shots: the script's own shot list (Writer passes it); otherwise the standard one. */
    add({ date, title, idea, shots }) {
      if (!D.valid(date)) return null;
      const t = tk();
      const i = idea && t ? t.idea(idea) : null;
      title = String((i && i.title) || title || '').trim().slice(0, 120);
      if (!title) return null;
      const list = Array.isArray(shots) && shots.length ? shots.slice(0, 10).map((s) => String(s).slice(0, 200)) : SHOTS;
      const p = { id: CM.uid(), date, title, idea: i ? i.id : '', shots: list.map((s) => ({ t: s, done: false })), posted: false, postedBy: '' };
      st.posts.push(p);
      change({ op: 'add', id: p.id, date, title, idea: p.idea, shots: list });
      return p;
    },
    togglePosted(id) {
      const p = st.posts.find((x) => x.id === id);
      if (!p) return;
      p.posted = !p.posted;
      p.postedOn = p.posted ? D.today() : '';
      p.postedBy = p.posted ? 'you' : '';
      const t = tk();
      if (p.idea && t && t.idea(p.idea)) t.setStage(p.idea, p.posted ? 3 : 2);
      change({ op: 'posted', id, on: p.posted });
    },
    toggleShot(id, n) {
      const p = st.posts.find((x) => x.id === id);
      if (!p || !p.shots[n]) return;
      p.shots[n].done = !p.shots[n].done;
      const t = tk();
      // Every shot filmed: the idea is at least in Filming.
      if (p.idea && t && t.idea(p.idea) && p.shots.every((s) => s.done) && t.idea(p.idea).stage < 1) t.setStage(p.idea, 1);
      change({ op: 'shot', id, n, done: p.shots[n].done });
    },
    remove(id) {
      st.posts = st.posts.filter((p) => p.id !== id);
      change({ op: 'del', id });
    },
    setTarget(n) {
      st.target = Math.min(14, Math.max(1, parseInt(n, 10) || 3));
      change({ op: 'target', n: st.target });
    },
    /** Pick up posts the server added (approved scripts, auto-posted) — Writer calls this after approving. */
    pull,
    /** Studio checkboxes: tick('post', id). */
    tick(kind, id) {
      if (kind === 'post') P.togglePosted(id);
    },
    /**
     * Fill this week up to the target with Writer's oldest ideas, spread across the week. Returns how many it planned.
     * With the server on, days left over stay open for the content loop (a placeholder post would hold the day).
     */
    planWeek() {
      const days = week();
      const have = st.posts.filter((p) => inWeek(p.date)).length;
      let need = Math.max(0, st.target - have);
      if (!need) return 0;
      const taken = new Set(st.posts.filter((p) => inWeek(p.date)).map((p) => p.date));
      const spread = Array.from({ length: st.target }, (_, i) => days[Math.round((i * 7) / st.target)]);
      const free = [...spread, ...days].filter((k, i, a) => a.indexOf(k) === i && k >= D.today() && !taken.has(k));
      const used = new Set(st.posts.filter((p) => !p.posted).map((p) => p.idea));
      const t = tk();
      const pool = t ? t.ideas().filter((i) => !used.has(i.id)).sort((a, b) => a.created - b.created) : [];
      let n = 0;
      for (const k of free.slice(0, need).sort()) {
        const idea = pool.shift();
        if (!idea && CM.server) break;
        P.add({ date: k, idea: idea ? idea.id : '', title: idea ? '' : 'Post: pick an idea from Writer' });
        n++;
      }
      return n;
    },
    status() {
      const done = P.doneThisWeek();
      const today = P.on(D.today()).length;
      const late = P.overdue().length;
      const parts = [`${done} of ${st.target} posts this week`];
      if (today) parts.push(today > 1 ? `${today} posts planned today` : 'post planned today');
      else if (late) parts.push(`${late} missed`);
      return parts.join(' · ');
    },
  });

  function postCard(p) {
    const filmed = p.shots.filter((s) => s.done).length;
    const late = !p.posted && p.date < D.today();
    const edit = [!p.posted && CM.writer ? CM.writer.statusOf(p) : '', !p.posted && CM.editor ? CM.editor.statusOf(p.id) : ''].filter(Boolean).join(' · ');
    const auto = p.posted && p.postedBy === 'auto';
    return `<li class="pr-post${p.posted ? ' done' : ''}">
      <div class="pr-top"><label><input type="checkbox" data-posted="${p.id}"${p.posted ? ' checked' : ''}><span><b>${esc(p.title)}</b><small>${esc(D.label(p.date))}${late ? ' · missed' : ''} · ${auto ? 'marked posted automatically when a new TikTok went up' : p.posted ? 'posted' : `${filmed} of ${p.shots.length} shots filmed`}${edit ? ` · ${esc(edit)}` : ''}</small></span></label>
      ${auto ? `<button class="btn small" type="button" data-undo="${p.id}">Undo</button>` : ''}<button class="icon" type="button" data-del="${p.id}" aria-label="Remove">×</button></div>
      ${p.posted ? '' : `<details><summary>Shot list</summary><div class="co-habits">${p.shots.map((s, n) => `<label class="co-habit"><input type="checkbox" data-shot="${p.id}|${n}"${s.done ? ' checked' : ''}><span>${esc(s.t)}</span></label>`).join('')}</div></details>`}
    </li>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const done = P.doneThisWeek();
    $('prBig').textContent = `${done} of ${st.target}`;
    $('prProg').style.setProperty('--w', Math.min(100, (done / Math.max(1, st.target)) * 100) + '%');
    $('prTarget').value = st.target;
    $('prWeek').innerHTML = week()
      .map((k) => {
        const ps = st.posts.filter((p) => p.date === k);
        const cls = ps.some((p) => p.posted) ? 'tr' : ps.length ? 'pl' : '';
        return `<div class="co-day ${cls}${k === D.today() ? ' now' : ''}"><span>${D.parse(k).toLocaleDateString('en-US', { weekday: 'short' })}<br>${D.parse(k).getDate()}</span><b>${ps.some((p) => p.posted) ? '✓' : ps.length ? '•' : '·'}</b></div>`;
      })
      .join('');
    const upcoming = st.posts.filter((p) => !p.posted).sort(sortPosts);
    const recent = st.posts.filter((p) => p.posted).sort(sortPosts).reverse().slice(0, 5);
    $('prList').innerHTML = upcoming.length ? upcoming.map(postCard).join('') : '<li class="empty">Nothing planned. Tap “Plan this week” or add a post below.</li>';
    $('prDone').innerHTML = recent.length ? recent.map(postCard).join('') : '<li class="empty">Nothing posted from here yet.</li>';
    const t = tk();
    const planned = new Set(st.posts.filter((p) => !p.posted).map((p) => p.idea));
    const ideas = t ? t.ideas().filter((i) => !planned.has(i.id)) : [];
    const sel = $('prIdea');
    sel.innerHTML = `${ideas.map((i) => `<option value="${i.id}">${esc(i.title.slice(0, 70))}</option>`).join('')}<option value="">Type a new one…</option>`;
    $('prTitleWrap').hidden = !!sel.value;
    $('prDigest').checked = loop().digest !== false;
    $('prMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.undo) {
      msg = 'Back to not posted.';
      return P.togglePosted(b.dataset.undo);
    }
    if (b.dataset.del) return P.remove(b.dataset.del);
    if (b.id === 'prPlan') {
      const n = P.planWeek();
      msg = n ? `Planned ${n} post${n > 1 ? 's' : ''} this week.` : st.posts.filter((p) => inWeek(p.date)).length >= st.target ? 'This week already has enough posts planned.' : 'No days left this week.';
      render();
    }
  }
  function onChange(e) {
    const p = e.target.closest('[data-posted]');
    if (p) return P.togglePosted(p.dataset.posted);
    const s = e.target.closest('[data-shot]');
    if (s) {
      const [id, n] = s.dataset.shot.split('|');
      return P.toggleShot(id, +n);
    }
    if (e.target.id === 'prTarget') return P.setTarget(e.target.value);
    if (e.target.id === 'prDigest') return setDigest(e.target.checked);
    if (e.target.id === 'prIdea') root.querySelector('#prTitleWrap').hidden = !!e.target.value;
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const p = P.add({ date: $('prDate').value, idea: $('prIdea').value, title: $('prTitle').value });
    msg = p ? `Planned for ${D.rel(p.date)}.` : 'Pick an idea or type one, and a day.';
    if (p) $('prTitle').value = '';
    render();
  }

  CM.panels.producer = {
    eyebrow: 'Producer · posting plan',
    sub: 'Keeps you on your weekly posting target: which idea goes out which day, and a shot list to film from.',
    status: () => P.status(),
    summary: () => {
      const next = st.posts.filter((p) => !p.posted && p.date >= D.today()).sort(sortPosts)[0];
      return `Producer: ${P.status()}.${next ? ` Next post: ${next.title}, ${D.rel(next.date)}.` : ' Nothing planned yet.'}`;
    },
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s5"><header class="card-h"><h3>This week</h3><label class="fine" style="display:flex;gap:6px;align-items:center;margin:0">Target <input id="prTarget" type="number" min="1" max="14" style="width:64px"> a week</label></header>
          <p class="big num" id="prBig"></p><p class="fine">posts out this week</p>
          <div class="w-prog mt"><i id="prProg"></i></div>
          <div class="co-days pr-week mt" id="prWeek"></div>
          <div class="row"><button class="btn primary" type="button" id="prPlan">Plan this week</button><span class="fine" id="prMsg" aria-live="polite" style="margin:0"></span></div>
          <label class="pr-digest"><input type="checkbox" id="prDigest"><span>Morning message at 8 AM<small>today’s post and what changed, sent to your phone</small></span></label>
        </article>
        <article class="card s7"><header class="card-h"><h3>Coming up</h3><span class="fine">ticks itself when a new TikTok goes up</span></header>
          <ul class="pr-list" id="prList"></ul>
          <form class="row" id="prAdd">
            <label class="field" style="flex-basis:220px">Idea from Writer<select id="prIdea"></select></label>
            <label class="field" id="prTitleWrap" style="flex-basis:200px">New idea<input id="prTitle" maxlength="120" placeholder="Bench lockout: 3 fixes" autocomplete="off"></label>
            <label class="field">Day<input id="prDate" type="date" value="${D.today()}"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Plan</button>
          </form>
        </article>
        <article class="card s12"><header class="card-h"><h3>Posted recently</h3></header><ul class="pr-list" id="prDone"></ul></article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      render();
      pull();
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
