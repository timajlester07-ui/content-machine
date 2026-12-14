/*
 * TikTok · Make Powerlifting Fly. Stats for @timajlester.
 * With the server running, stats come live from the public profile (and per-video numbers from
 * TikTok's official API once connected). Without it, the panel shows the last pulled snapshot and
 * says so. The idea pipeline is seeded from the Quiet Plates training idea bank.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const HANDLE = 'timajlester';
  const KEY = 'content';

  // Real numbers, each with where it came from.
  const SNAPSHOT = {
    profile: {
      followers: 1997, following: 219, likes: 472500, videos: null,
      bio: 'Make powerlifting fly 👟 Code: TimajLester @Thavages · 20 yr powerlifter · 180lbs · 585/340/575',
      fetchedAt: '2026-11-30T00:00:00Z', source: 'snapshot',
    },
    history: [
      { date: '2026-09-22', followers: 1997, likes: 471900 },
      { date: '2026-11-30', followers: 1997, likes: 472500 },
    ],
    videos: [
      { title: '"Women don\'t care abt looks, they care abt how much you bench"', posted: '2025-03-07', views: 2300000, likes: 20100, comments: 145, saves: 1047, source: 'review' },
      { title: '"3 things stopping you from gaining muscle" (photo carousel)', posted: '2024-06-26', views: 76000, likes: 1236, comments: 6, saves: 25, source: 'review' },
    ],
  };

  const IDEAS = [
    ['1,505 total, one shift away', 'Cold open on the lift, reveal the retail shift right before it, cut to a track that matches the intensity', 'Music-driven edit'],
    ['Bar path breakdown', '"Your bar path is costing you pounds." Slow-mo side angle, one lift, one fix', 'Talking + b-roll'],
    ['PR attempt, no cap', 'Raw, unedited attempt and real reaction. Post it even if you miss', 'Straight video'],
    ["What's actually in my stack", '"I read every label so you don\'t have to." Tag @Thavages, mention the code', 'Talking + photo'],
    ['Bodybuilding vs. powerlifting', '"These are not the same sport." Three quick contrasts', 'Talking'],
    ['Bulking on a college budget', '"This is what $40 of bulking food looks like"', 'Photo/video'],
    ['The set that almost broke me', 'On-screen text for what you were thinking rep by rep, music swells on the last rep', 'Music-driven edit'],
    ['Why powerlifting looks boring on camera', '"If you\'ve never watched a meet, this is for you." The mission-statement video', 'Talking'],
  ];
  const STAGES = ['Ideas', 'Filming', 'Edited', 'Posted'];
  const uid = () => Math.random().toString(36).slice(2, 9);

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 2) {
    st = { v: 2, items: IDEAS.map(([title, hook, format], i) => ({ id: uid(), title, hook, format, stage: 0, created: Date.now() - (8 - i) * 1000 })) };
    // Save the starter ideas right away so their ids stay the same on every device (Producer links posts to them).
    CM.store.set(KEY, st);
  }
  let tk = CM.store.get('tiktok', null) || JSON.parse(JSON.stringify(SNAPSHOT));
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let hooks = [];
  let refreshing = false;
  let note = '';

  /* ---------- live stats through the server ---------- */
  async function refresh(force) {
    if (!CM.server || refreshing) return;
    refreshing = true;
    note = '';
    if (root) render();
    try {
      const r = await fetch('/api/tiktok' + (force ? '?force=1' : ''), { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'TikTok request failed');
      tk = { ...tk, ...j };
      if (!j.videos || !j.videos.length) tk.videos = tk.videos && tk.videos.length ? tk.videos : SNAPSHOT.videos;
      CM.store.set('tiktok', tk);
    } catch (e) {
      note = `Couldn't refresh: ${e.message}. Showing the last numbers.`;
    }
    refreshing = false;
    if (root) render();
  }
  if (CM.server) {
    refresh(false);
    setInterval(() => refresh(false), 15 * 60 * 1000);
  }

  /* ---------- helpers ---------- */
  const trim0 = (x) => x.replace(/\.0$/, '');
  const compact = (n) => (n == null ? '—' : n >= 1e6 ? trim0((n / 1e6).toFixed(1)) + 'M' : n >= 1e4 ? trim0((n / 1e3).toFixed(1)) + 'K' : n.toLocaleString('en-US'));
  const dateShort = (iso) => new Date(iso + (iso.length === 10 ? 'T12:00:00Z' : '')).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const esc = CM.esc;
  const $ = (id) => root.querySelector('#' + id);

  const TEMPLATES = [
    (t) => `Nobody talks about this part of ${t}.`,
    (t) => `I've been powerlifting for years. Here's what I wish I knew about ${t}.`,
    (t) => `Stop doing ${t} the hard way.`,
    (t) => `3 rules I follow for ${t}.`,
    (t) => `The ${t} mistake I see every day at the gym.`,
    (t) => `Watch me fix ${t} in one cue.`,
    (t) => `If you've never watched a meet, ${t} is why it matters.`,
  ];

  function render() {
    if (!root) return;
    const p = tk.profile || {};
    const h = (tk.history || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const first = h[0];
    const live = p.source === 'live' || p.source === 'api';

    const src = $('ttSrc');
    src.textContent = live ? 'Live' : 'Snapshot';
    src.className = 'pill ' + (live ? 'is-on' : 'is-warn');
    $('ttSrcNote').textContent = live
      ? `Pulled from tiktok.com/@${HANDLE} ${new Date(p.fetchedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.${tk.apiConnected ? ' Per-video stats from TikTok’s API.' : ''}`
      : `Last pulled ${dateShort(p.fetchedAt.slice(0, 10))} from your public profile. Run the Jarvis server to keep these live.`;
    $('ttRefresh').hidden = !CM.server;
    $('ttRefresh').disabled = refreshing;
    $('ttRefresh').textContent = refreshing ? 'Refreshing…' : 'Refresh';
    $('ttConnect').hidden = !(CM.server && tk.apiConfigured && !tk.apiConnected);
    $('ttNote').textContent = note;
    $('ttNote').hidden = !note;

    const delta = (k) => (first && p[k] != null ? p[k] - first[k] : null);
    const dl = (v) => (v == null ? '' : `${v >= 0 ? '+' : ''}${compact(v)} since ${dateShort(first.date)}`);
    $('ttStats').innerHTML = [
      ['Followers', compact(p.followers), dl(delta('followers'))],
      ['Total likes', compact(p.likes), dl(delta('likes'))],
      ['Following', compact(p.following), ''],
      ['Videos', p.videos != null ? compact(p.videos) : '—', p.videos != null ? '' : 'Shows with the server running'],
    ].map(([k, v, n]) => `<article class="card stat"><h3>${k}</h3><p class="big num">${v}</p><p class="fine num">${esc(n)}</p></article>`).join('');

    CM.lineChart($('ttChart'), h.map((x) => ({ x: Date.parse(x.date + 'T12:00:00Z'), y: x.followers })), {
      color: '#ff4f7b',
      xFmt: (v) => new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      yFmt: (v) => compact(Math.round(v)),
      empty: 'Follower history builds as Jarvis checks your profile.',
    });
    $('ttHistNote').textContent = `${h.length} check-in${h.length === 1 ? '' : 's'} so far. With the server running, Jarvis records one a day.`;

    $('ttBio').textContent = p.bio || '';
    const vids = (tk.videos || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0));
    $('ttVideos').innerHTML = `<thead><tr><th>Video</th><th>Posted</th><th class="r">Views</th><th class="r">Likes</th><th class="r">Comments</th><th class="r">Engagement</th></tr></thead><tbody>${vids
      .map((v) => {
        const eng = v.views ? (((v.likes || 0) + (v.comments || 0) + (v.shares || 0) + (v.saves || 0)) / v.views) * 100 : null;
        const title = v.url && /^https:\/\//.test(v.url) ? `<a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title)}</a>` : esc(v.title);
        return `<tr><td>${title}</td><td class="num">${v.posted ? dateShort(v.posted) : '—'}</td><td class="r num">${compact(v.views)}</td><td class="r num">${compact(v.likes)}</td><td class="r num">${compact(v.comments)}</td><td class="r num">${eng == null ? '—' : eng.toFixed(1) + '%'}</td></tr>`;
      })
      .join('')}</tbody>`;
    $('ttVidNote').textContent = tk.apiConnected
      ? 'Your 20 most recent videos, from TikTok’s API.'
      : 'From your video reviews. Connect TikTok’s API on the server to pull every video automatically.';

    // Pipeline
    const pipeline = st.items.filter((i) => i.stage < 3).length;
    $('ttPipeN').textContent = `${pipeline} in the pipeline · ${st.items.filter((i) => i.stage === 3).length} posted`;
    $('ttBoard').innerHTML = STAGES.map((name, s) => {
      const list = st.items.filter((i) => i.stage === s);
      return `<section class="col" aria-label="${name}"><header class="col-h"><h3>${name}</h3><span class="fine num">${list.length}</span></header>
        ${s === 0 ? '<form class="add" id="ttAdd"><label class="sr" for="ttNew">New idea</label><input id="ttNew" placeholder="New idea…" autocomplete="off" maxlength="140"><button class="btn" type="submit">Add</button></form>' : ''}
        <ul class="cards">${
          list
            .map(
              (i) => `<li class="idea"><p>${esc(i.title)}</p>${i.hook ? `<p class="fine">${esc(i.hook)}</p>` : ''}
              <div class="idea-f">${i.format ? `<span class="tag">${esc(i.format)}</span>` : ''}<span class="spacer"></span>
              ${s > 0 ? `<button class="icon" type="button" data-act="back" data-id="${i.id}" aria-label="Move back to ${STAGES[s - 1]}">←</button>` : ''}
              ${s < 3 ? `<button class="icon" type="button" data-act="fwd" data-id="${i.id}" aria-label="Move to ${STAGES[s + 1]}">→</button>` : ''}
              <button class="icon" type="button" data-act="del" data-id="${i.id}" aria-label="Delete">✕</button></div></li>`
            )
            .join('') || '<li class="empty">Nothing here.</li>'
        }</ul></section>`;
    }).join('');

    $('ttHooks').innerHTML = hooks.length
      ? hooks.map((x, i) => `<li><span>${esc(x)}</span><button class="btn small" type="button" data-hook="${i}">Add to ideas</button></li>`).join('')
      : '<li class="empty">Pick a topic, like bench lockout.</li>';
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'ttRefresh') return refresh(true);
    if (b.id === 'ttConnect') {
      window.location.href = '/api/tiktok/connect';
      return;
    }
    if (b.dataset.hook != null) {
      st.items.push({ id: uid(), title: hooks[+b.dataset.hook], stage: 0, created: Date.now() });
      hooks.splice(+b.dataset.hook, 1);
    } else if (b.dataset.act) {
      const it = st.items.find((i) => i.id === b.dataset.id);
      if (!it) return;
      if (b.dataset.act === 'del') st.items = st.items.filter((i) => i !== it);
      if (b.dataset.act === 'fwd') it.stage = Math.min(3, it.stage + 1);
      if (b.dataset.act === 'back') it.stage = Math.max(0, it.stage - 1);
      if (it.stage === 3 && !it.posted) it.posted = Date.now();
    } else return;
    save();
    render();
  }

  function onSubmit(e) {
    e.preventDefault();
    if (e.target.id === 'ttAdd') {
      const v = $('ttNew').value.trim();
      if (!v) return;
      st.items.push({ id: uid(), title: v, stage: 0, created: Date.now() });
      save();
      render();
      $('ttNew').focus();
    } else if (e.target.id === 'ttHookForm') {
      const t = $('ttTopic').value.trim();
      const pool = TEMPLATES.map((fn) => fn(t || 'powerlifting'));
      hooks = pool.sort(() => Math.random() - 0.5).slice(0, 5);
      render();
    }
  }

  CM.tiktok = {
    stats: () => tk.profile || {},
    /** Ideas not yet posted, newest first: the Writer desk reads these. */
    ideas: () => st.items.filter((i) => i.stage < 3).sort((a, b) => b.created - a.created),
    /** Posted pipeline items (stage 3), with `posted` as the time they were moved there. */
    posted: () => st.items.filter((i) => i.stage === 3),
    idea: (id) => st.items.find((i) => i.id === id) || null,
    handle: HANDLE,
    /** Scout sends a ranked idea here. The same title twice returns the idea that is already in the pipeline. */
    addIdea(title, hook) {
      title = String(title || '').trim().slice(0, 140);
      if (!title) return null;
      const same = st.items.find((i) => i.title.toLowerCase() === title.toLowerCase());
      if (same) return same;
      const it = { id: uid(), title, hook: String(hook || '').trim().slice(0, 200), stage: 0, created: Date.now() };
      st.items.push(it);
      save();
      render();
      return it;
    },
    /** Producer moves an idea along when you film or post it. */
    setStage(id, stage) {
      const it = st.items.find((i) => i.id === id);
      if (!it) return;
      it.stage = Math.max(0, Math.min(3, stage));
      if (it.stage === 3 && !it.posted) it.posted = Date.now();
      save();
      render();
    },
    stage: (i) => STAGES[i.stage],
    top: () => (tk.videos || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0))[0] || null,
    compact,
    describe() {
      const p = tk.profile || {};
      const top = (tk.videos || []).slice().sort((a, b) => (b.views || 0) - (a.views || 0))[0];
      return `You have ${compact(p.followers)} followers and ${compact(p.likes)} total likes on TikTok${p.source === 'live' || p.source === 'api' ? '' : ', as of the last check'}.${top ? ` Your biggest video is ${top.title} with ${compact(top.views)} views.` : ''}`;
    },
  };

  CM.panels.content = {
    eyebrow: `TikTok · @${HANDLE}`,
    sub: 'Make powerlifting fly. Your TikTok numbers, your best videos, and the ideas you are filming next.',
    status: () => `${compact((tk.profile || {}).followers)} followers`,
    summary: () => `${CM.tiktok.describe()} ${st.items.filter((i) => i.stage < 3).length} content ideas in the pipeline.`,
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="src-row">
        <span class="pill" id="ttSrc"></span><span class="fine" id="ttSrcNote"></span>
        <button class="btn small" type="button" id="ttRefresh">Refresh</button>
        <button class="btn small primary" type="button" id="ttConnect">Connect TikTok for per-video stats</button>
      </div>
      <p class="fine down" id="ttNote" hidden></p>
      <div class="grid">
        <div class="s12 stat-row four" id="ttStats"></div>
        <article class="card s8"><header class="card-h"><h3>Followers over time</h3><span class="fine" id="ttHistNote"></span></header>
          <canvas class="chart" id="ttChart" style="height:220px"></canvas></article>
        <article class="card s4"><header class="card-h"><h3>Profile</h3>
          <a class="fine" href="https://www.tiktok.com/@${HANDLE}" target="_blank" rel="noopener">tiktok.com/@${HANDLE}</a></header>
          <p class="prose" id="ttBio"></p>
          <p class="fine">Mission: get people who have never watched a meet to find the sport compelling, then keep them with real education.</p></article>
        <article class="card s12"><header class="card-h"><h3>Top videos</h3><span class="fine" id="ttVidNote"></span></header>
          <div class="tbl-wrap"><table class="tbl" id="ttVideos"></table></div>
          <p class="callout">Your biggest post (2.3M views) had no call to action. On the next one that takes off, pin a comment pointing to coaching and your @Thavages code.</p></article>
        <div class="s12 card-h"><h3 class="section-h">Content pipeline</h3><span class="fine num" id="ttPipeN"></span></div>
        <div class="s12 board" id="ttBoard"></div>
        <article class="card s12"><header class="card-h"><h3>Hook writer</h3></header>
          <form class="row" id="ttHookForm">
            <label class="sr" for="ttTopic">Topic</label>
            <input id="ttTopic" class="grow" placeholder="Topic, like bench lockout" maxlength="80" autocomplete="off">
            <button class="btn primary" type="submit">Write hooks</button>
          </form>
          <ul class="hooks" id="ttHooks"></ul></article>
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
    resize: render,
  };
})();
