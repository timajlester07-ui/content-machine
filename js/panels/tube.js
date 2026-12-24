/*
 * The YouTube floor's six desks, all drawn from one record the server keeps (key 'tube', rules in
 * server/tube.mjs): Idea Dump (his raw ideas), Cartoon Scout (new ideas every day), Cartoon Writer
 * (finished scripts), Cartoon Reviewer (the server's checks), Cartoon Producer (upload days) and
 * Cartoon Editor (each video from script to uploaded). The content loop's runs turn dumps and Scout's best ideas into scripts on
 * their own; nothing on this floor waits for an approval, and nothing is uploaded from here.
 * Changes go through POST /api/tube, one at a time, so a page left open can't wipe what a run added.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'tube';
  const VOICE = { guy: 'Michael', girl: 'Bella' };
  const RUNS = [7, 10, 13, 16, 19, 22]; // the content loop's hours in New York, at :07

  const LISTS = ['dumps', 'ideas', 'nah', 'scripts', 'tossed', 'checks'];
  const okState = (v) => v && v.v === 1;
  const tidy = (v) => {
    for (const k of LISTS) if (!Array.isArray(v[k])) v[k] = [];
    if (!Array.isArray(v.days) || !v.days.length) v.days = [1, 3, 5];
    return v;
  };
  let st = CM.store.get(KEY, null);
  st = tidy(okState(st) ? st : { v: 1 });
  let root = null;
  let draw = () => {};
  let msg = '';
  const render = () => root && draw();

  function pull() {
    return CM.store.pull(KEY).then((v) => {
      if (!okState(v)) return;
      st = tidy(v);
      render();
    });
  }
  pull();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pull();
  });
  setInterval(() => {
    if (root && document.visibilityState === 'visible') pull();
  }, 60_000);

  /** Send one change; the server's copy replaces ours once nothing else is on its way. Resolves to true if it took. */
  function change(body, done) {
    return CM.store.send(KEY, '/api/tube', body).then((j) => {
      if (j.last && okState(j.tube)) {
        st = tidy(j.tube);
        CM.store.keep(KEY, st);
      }
      msg = j.ok ? done || '' : j.error;
      render();
      return j.ok;
    });
  }

  /** When the content loop runs next, as "4:07 PM" or "7:07 AM tomorrow". */
  function nextRun(now = new Date()) {
    const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).format(now).split(':').map(Number);
    const at = RUNS.find((r) => r > h || (r === h && m < 7));
    const r = at || RUNS[0];
    return `${r % 12 || 12}:07 ${r < 12 ? 'AM' : 'PM'}${at ? '' : ' tomorrow'}`;
  }
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const newest = (a) => a.slice().reverse();
  const over = (s) => s.status === 'made' || s.status === 'posted';
  const words = (s) => s.lines.reduce((n, l) => n + l.say.split(/\s+/).length, 0);
  const secs = (s) => Math.max(5, Math.round(words(s) / 2.7 / 5) * 5); // about 160 words a minute, like the test clip
  const waiting = () => st.dumps.filter((d) => !d.scripts.length);
  const fresh = () => st.ideas.filter((i) => !i.script);
  const ready = () => st.scripts.filter((s) => s.status === 'ready');

  const toMake = () => st.scripts.filter((s) => s.status === 'ready' || s.status === 'redo');
  const finished = () => st.scripts.filter((s) => s.status === 'made');
  const posted = () => st.scripts.filter((s) => s.status === 'posted');
  /** Producer's line: finished videos first, then ones he moved up, then his own ideas, then the oldest. One per upload day. */
  function plan(today = D.today()) {
    const rank = (s) => [s.status === 'made' ? 0 : 1, -(s.bump || 0), s.from === 'dump' ? 0 : 1, st.scripts.indexOf(s)];
    const line = [...finished(), ...toMake()].sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      const i = x.findIndex((v, n) => v !== y[n]);
      return i < 0 ? 0 : x[i] - y[i];
    });
    let day = posted().some((s) => s.posted === today) ? D.add(today, 1) : today;
    return line.map((script) => {
      while (!st.days.includes(D.parse(day).getDay())) day = D.add(day, 1);
      const date = day;
      day = D.add(day, 1);
      return { script, date };
    });
  }
  const sentBack = () => st.checks.filter((c) => !c.ok);

  const T = (CM.tube = {
    plan,
    checks: () => newest(st.checks),
    finished,
    reviewerStatus: () => (st.checks.length ? `${st.checks.length - sentBack().length} passed · ${sentBack().length} sent back` : 'Checks every script'),
    producerStatus: () => {
      const p = plan()[0];
      return p ? `Next upload: ${D.label(p.date)}` : 'Nothing to plan yet';
    },
    editorStatus: () => (st.scripts.length ? `${toMake().length} to make · ${finished().length} to upload` : 'No videos yet'),
    pull,
    nextRun,
    dumps: () => newest(st.dumps),
    waiting,
    ideas: () => newest(st.ideas),
    fresh,
    scripts: () => newest(st.scripts),
    ready,
    secs,
    dumpStatus: () => (waiting().length ? `${waiting().length} waiting · next run ${nextRun()}` : 'Type or say anything funny'),
    scoutStatus: () => (st.ideas.length ? `${plural(fresh().length, 'new idea')}` : 'No ideas yet'),
    writerStatus: () => (st.scripts.length ? `${plural(ready().length, 'script')} ready` : 'No scripts yet'),
    summary: () => `YouTube: ${plural(ready().length, 'script')} ready to make, ${plural(finished().length, 'video')} ready to upload, ${plural(fresh().length, 'Scout idea')} and ${plural(waiting().length, 'dump')} waiting for the next run at ${nextRun()}.`,
    change,
  });

  /** A panel's shared life: draw on every change, listen while it's open. */
  const panel = (def) => ({
    ...def,
    mount(el) {
      root = el;
      msg = '';
      def.build(el);
      draw = () => {
        def.draw((id) => el.querySelector('#' + id));
        const m = el.querySelector('#ytMsg');
        if (m) m.textContent = msg;
      };
      el.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.script) {
          open.add(b.dataset.script);
          jump = b.dataset.script;
          return CM.app.open('ytwriter');
        }
        if (def.click) def.click(b, el);
      };
      pull();
      render();
      if (def.ready) def.ready(el);
    },
    unmount() {
      if (root) root.onclick = null;
      if (hearing) CM.voice.done();
      root = null;
      draw = () => {};
    },
  });

  /* ---------- Idea Dump ---------- */
  let typed = ''; // what's in the box, kept if you leave the page and come back
  let hearing = false;
  let sending = false;
  const scriptChips = (ids) =>
    ids
      .map((id) => st.scripts.find((s) => s.id === id))
      .filter(Boolean)
      .map((s) => `<button class="btn small" type="button" data-script="${esc(s.id)}">${esc(s.title)}</button>`)
      .join('');

  CM.panels.ytdump = panel({
    eyebrow: 'YouTube · Idea Dump',
    sub: 'Dump anything funny that happened or that annoys everybody. One line or a whole rant, messy is fine. Each one turns into a cartoon script on its own.',
    status: T.dumpStatus,
    summary: T.summary,
    build(el) {
      const mic = CM.voice && CM.voice.canListen;
      el.innerHTML = `
      <div class="grid">
        <article class="card s12 yt-box">
          <label class="yt-lab" for="ytText">What happened?</label>
          <textarea id="ytText" rows="4" maxlength="5000" placeholder="This lady came in two minutes before close, touched every shirt, then called her sister to come look too"></textarea>
          <div class="row"><button class="btn primary" id="ytSend" type="button">Dump it</button>${mic ? '<button class="btn" id="ytTalk" type="button">Talk</button>' : ''}<span class="fine" id="ytNext"></span></div>
          <p class="fine" id="ytMsg" aria-live="polite"></p>
        </article>
        <article class="card s6"><header class="card-h"><h3>Waiting</h3><span class="fine" id="ytWaitN"></span></header><ul class="pr-list" id="ytWait"></ul></article>
        <article class="card s6"><header class="card-h"><h3>Script ready</h3><span class="fine" id="ytDoneN"></span></header><ul class="pr-list" id="ytDone"></ul></article>
      </div>`;
      const box = el.querySelector('#ytText');
      box.value = typed;
      box.oninput = () => (typed = box.value);
      box.onkeydown = (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) el.querySelector('#ytSend').click();
      };
    },
    draw($) {
      const w = newest(waiting());
      const done = newest(st.dumps.filter((d) => d.scripts.length));
      const row = (d, foot) => `<li class="w-mail yt-dump"><div><b>${esc(d.text)}</b><small class="w-src">${esc(D.rel(d.day))}</small>${foot}</div><button class="icon" type="button" data-undump="${esc(d.id)}" aria-label="Remove this idea">×</button></li>`;
      $('ytNext').textContent = `Next run: ${nextRun()}`;
      $('ytSend').disabled = sending;
      if ($('ytTalk')) $('ytTalk').textContent = hearing ? 'Listening… tap to stop' : 'Talk';
      $('ytWaitN').textContent = w.length || '';
      $('ytDoneN').textContent = done.length || '';
      $('ytWait').innerHTML = w.map((d) => row(d, '')).join('') || '<li class="empty">Nothing waiting. Dump as many as you want, there’s no limit.</li>';
      $('ytDone').innerHTML = done.map((d) => row(d, `<div class="yt-chips">${scriptChips(d.scripts) || '<small>You tossed the script.</small>'}</div>`)).join('') || '<li class="empty">Scripts made from your ideas show up here.</li>';
    },
    click(b, el) {
      const box = el.querySelector('#ytText');
      if (b.id === 'ytSend') {
        const text = box.value.trim();
        if (sending) return;
        sending = true;
        render();
        change({ op: 'dump', text }, `Got it. The next run (${nextRun()}) writes it.`).then((ok) => {
          sending = false;
          // Only clear what was sent; anything typed since stays.
          if (ok && typed.trim() === text) typed = '';
          const now = root && root.querySelector('#ytText');
          if (now) now.value = typed;
          render();
        });
        typed = box.value;
      } else if (b.id === 'ytTalk') {
        if (hearing) return CM.voice.done();
        const before = box.value.trim();
        const put = (said) => {
          typed = [before, said].filter(Boolean).join('\n');
          const now = root && root.querySelector('#ytText');
          if (now) now.value = typed;
        };
        hearing = true;
        msg = '';
        CM.voice
          .listen(put, true)
          .then((said) => said && put(said))
          .catch((e) => (msg = e.message))
          .then(() => {
            hearing = false;
            render();
          });
        render();
      } else if (b.dataset.undump) change({ op: 'undump', id: b.dataset.undump }, 'Removed.');
    },
  });

  /* ---------- Cartoon Scout ---------- */
  CM.panels.ytscout = panel({
    eyebrow: 'YouTube · Cartoon Scout',
    sub: 'Finds little everyday annoyances everybody knows, about ten a day. The best ones turn into scripts on their own. Nah means never show me anything like that again.',
    status: T.scoutStatus,
    summary: () => `Cartoon Scout: ${T.scoutStatus()}.`,
    build(el) {
      el.innerHTML = `<div class="grid"><article class="card s12"><header class="card-h"><h3>Ideas</h3><span class="fine">new ones every morning at 7:07</span></header><p class="fine" id="ytMsg" aria-live="polite"></p><ul class="pr-list" id="ytIdeas"></ul></article></div>`;
    },
    draw($) {
      $('ytIdeas').innerHTML =
        newest(st.ideas)
          .map((i) => {
            const s = st.scripts.find((x) => x.id === i.script);
            const src = /^https:\/\//.test(String(i.source || '')) ? `<a class="sx-src" href="${esc(i.source)}" target="_blank" rel="noopener">Source</a>` : '';
            return `<li class="w-mail"><div><b>${esc(i.title)}</b>${i.gag ? `<small>${esc(i.gag)}</small>` : ''}<small class="w-src">${[esc(D.rel(i.day)), esc(i.why || ''), src].filter(Boolean).join(' · ')}</small></div>
              <div class="row yt-acts">${s ? `<button class="btn small" type="button" data-script="${esc(s.id)}">See script</button>` : ''}<button class="btn small" type="button" data-nah="${esc(i.id)}">Nah</button></div></li>`;
          })
          .join('') || '<li class="empty">No ideas yet. Scout’s first list comes with the next morning run.</li>';
    },
    click(b) {
      if (b.dataset.nah) change({ op: 'nah', id: b.dataset.nah }, 'Gone. Scout won’t bring that one back.');
    },
  });

  /* ---------- Cartoon Writer ---------- */
  const open = new Set(); // scripts opened on this visit
  let jump = ''; // the script to scroll to (tapped on another desk)
  let noting = ''; // the script whose redo note is being typed
  let tossing = ''; // the script waiting for the second Toss tap
  const plainText = (s) => [s.title, '', ...s.lines.map((l) => `${l.who} (${VOICE[l.voice]}): ${l.say}`), '', 'Shots:', ...s.shots.map((x, n) => `${n + 1}. ${x}`), '', `Twist: ${s.twist}`, '', `YouTube title: ${s.yt.title}`, s.yt.description, s.yt.tags.map((g) => '#' + g).join(' ')].join('\n');

  function card(s) {
    const id = esc(s.id);
    const act = (a, label, cls = '') => `<button class="btn small${cls}" type="button" data-act="${a}">${label}</button>`;
    const flag = s.status === 'redo' ? '<span class="wr-flag work">Being redone</span>' : over(s) ? `<span class="wr-flag">${s.status === 'made' ? 'Video made' : 'Uploaded'}</span>` : s.love ? '<span class="wr-flag ok">Loved</span>' : '';
    const from = s.from === 'dump' ? 'your idea' : 'Scout’s idea';
    return `<li class="pr-post wr-row" data-id="${id}"><details${open.has(s.id) ? ' open' : ''}>
      <summary><span class="wr-sum"><b>${esc(s.title)}</b><small>${esc(`${D.rel(s.day)} · from ${from} · about ${secs(s)} seconds`)}</small></span>${flag}</summary>
      ${s.status === 'redo' ? `<p class="fine">The next run (${nextRun()}) rewrites this${s.note ? `: “${esc(s.note)}”` : ''}.</p>` : ''}
      <div class="wr-sec"><h4>Who says what</h4><div class="yt-lines">${s.lines.map((l) => `<p class="yt-line ${l.voice === 'girl' ? 'girl' : 'guy'}"><span>${esc(l.who)}<small>${VOICE[l.voice]}</small></span>${esc(l.say)}</p>`).join('')}</div></div>
      <div class="wr-sec"><h4>What you see</h4><ol class="yt-shots">${s.shots.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>
      <div class="wr-sec"><h4>The twist</h4><p>${esc(s.twist)}</p></div>
      <div class="wr-sec"><h4>For YouTube</h4><p><b>${esc(s.yt.title)}</b></p>${s.yt.description ? `<p class="yt-desc">${esc(s.yt.description)}</p>` : ''}${s.yt.tags.length ? `<p class="fine">${s.yt.tags.map((g) => '#' + esc(g)).join(' ')}</p>` : ''}</div>
      ${noting === s.id ? `<div class="row yt-note"><input class="grow" type="text" maxlength="500" placeholder="What should change? Like: make her ruder" aria-label="What should change?">${act('redo-send', 'Redo it', ' primary')}${act('redo-stop', 'Never mind')}</div>` : `<div class="row wr-acts">${act('love', s.love ? 'Loved ✓' : 'More like this')}${over(s) ? '' : act('redo', 'Redo')}${act('copy', 'Copy')}${act('toss', tossing === s.id ? 'Tap again to toss' : 'Toss')}</div>`}
    </details></li>`;
  }

  CM.panels.ytwriter = panel({
    eyebrow: 'YouTube · Cartoon Writer',
    sub: 'Finished cartoon scripts, written on their own from your dumps and Scout’s best ideas. The buttons are only for when you want something different.',
    status: T.writerStatus,
    summary: () => `Cartoon Writer: ${T.writerStatus()}.`,
    build(el) {
      noting = tossing = '';
      el.innerHTML = `<div class="grid"><article class="card s12"><header class="card-h"><h3>Scripts</h3><span class="fine" id="ytN"></span></header><p class="fine" id="ytMsg" aria-live="polite"></p><ul class="pr-list" id="ytScripts"></ul><details class="wr-past" id="ytMade" hidden><summary id="ytMadeN"></summary><ul class="pr-list" id="ytMadeList"></ul></details></article></div>`;
      el.addEventListener('toggle', (e) => {
        const li = e.target.closest('[data-id]');
        if (li) open[e.target.open ? 'add' : 'delete'](li.dataset.id);
      }, true);
    },
    draw($) {
      // A note being typed survives a redraw.
      const old = root.querySelector('.yt-note input');
      const note = old ? { v: old.value, on: document.activeElement === old } : null;
      const list = newest(st.scripts).filter((s) => !over(s));
      const made = newest(st.scripts).filter(over);
      $('ytN').textContent = ready().length ? `${ready().length} ready to make` : '';
      $('ytScripts').innerHTML = list.map(card).join('') || `<li class="empty">No scripts yet. Dump an idea and the next run (${nextRun()}) writes it.</li>`;
      $('ytMade').hidden = !made.length;
      $('ytMadeN').textContent = `Made (${made.length})`;
      $('ytMadeList').innerHTML = made.map(card).join('');
      const now = root.querySelector('.yt-note input');
      if (now && note) {
        now.value = note.v;
        if (note.on) now.focus();
      }
    },
    ready(el) {
      const li = jump && el.querySelector(`[data-id="${CSS.escape(jump)}"]`);
      jump = '';
      if (li) li.scrollIntoView({ block: 'start' });
    },
    click(b, el) {
      const li = b.closest('[data-id]');
      const act = b.dataset.act;
      const s = li && st.scripts.find((x) => x.id === li.dataset.id);
      if (!act || !s) return;
      if (act !== 'toss') tossing = '';
      if (act === 'love') change({ op: 'love', id: s.id, on: !s.love }, s.love ? '' : 'Noted. The next scripts lean that way.');
      else if (act === 'redo') {
        noting = s.id;
        render();
        el.querySelector('.yt-note input').focus();
      } else if (act === 'redo-stop') {
        noting = '';
        render();
      } else if (act === 'redo-send') {
        const note = li.querySelector('input').value;
        noting = '';
        change({ op: 'redo', id: s.id, note }, `Sent back. The next run (${nextRun()}) rewrites it.`);
      } else if (act === 'copy') {
        CM.copy(plainText(s)).then((ok) => {
          msg = ok ? 'Script copied.' : 'Couldn’t copy. Select the text and copy it by hand.';
          render();
        });
      } else if (act === 'toss') {
        if (tossing === s.id) {
          tossing = '';
          return change({ op: 'toss', id: s.id }, 'Tossed.');
        }
        tossing = s.id;
        render();
      }
    },
  });

  /* ---------- Cartoon Reviewer ---------- */
  CM.panels.ytreviewer = panel({
    eyebrow: 'YouTube · Cartoon Reviewer',
    sub: 'Checks every script the second it’s written. Good ones go straight to Producer. Bad ones go back with the reason and get rewritten, you don’t have to do anything.',
    status: T.reviewerStatus,
    summary: () => `Cartoon Reviewer: ${T.reviewerStatus()}.`,
    build(el) {
      el.innerHTML = `<div class="grid">
        <article class="card s8"><header class="card-h"><h3>Checks</h3><span class="fine" id="ytN"></span></header><p class="fine" id="ytMsg" aria-live="polite"></p><ul class="pr-list" id="ytChecks"></ul></article>
        <article class="card s4"><header class="card-h"><h3>What it looks for</h3></header><ul class="yt-rules"><li>Names your job, a sponsor or your TikTok</li><li>Too close to a script you already have (YouTube won’t pay for copy-paste videos)</li><li>No twist, or no shots</li><li>Under about 10 seconds or over 3 minutes</li><li>A line with no voice picked</li></ul></article></div>`;
    },
    draw($) {
      $('ytN').textContent = st.checks.length ? T.reviewerStatus() : '';
      $('ytChecks').innerHTML =
        newest(st.checks)
          .map((c) => {
            const s = c.ok && st.scripts.find((x) => x.id === c.script);
            return `<li class="w-mail"><div><b>${esc(c.title)}</b><small${c.ok ? ' class="w-src"' : ''}>${c.ok ? esc(D.rel(c.day)) : `${esc(D.rel(c.day))} · ${esc(c.why)}`}</small></div><div class="row yt-acts">${s ? `<button class="btn small" type="button" data-script="${esc(s.id)}">See script</button>` : ''}<span class="wr-flag ${c.ok ? 'ok' : 'fix'}">${c.ok ? 'Passed' : 'Sent back'}</span></div></li>`;
          })
          .join('') || '<li class="empty">Nothing to check yet. Every script gets checked the moment it’s written.</li>';
    },
  });

  /* ---------- Cartoon Producer ---------- */
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  CM.panels.ytproducer = panel({
    eyebrow: 'YouTube · Cartoon Producer',
    sub: 'Gives every script an upload day on its own. Pick the days you post, one video each. Finished videos go first, then your own ideas.',
    status: T.producerStatus,
    summary: () => `Cartoon Producer: ${T.producerStatus()}.`,
    build(el) {
      el.innerHTML = `<div class="grid"><article class="card s12"><header class="card-h"><h3>Upload days</h3></header><div class="row yt-days" id="ytDays" role="group" aria-label="Upload days"></div><p class="fine" id="ytMsg" aria-live="polite"></p></article>
        <article class="card s12"><header class="card-h"><h3>Coming up</h3><span class="fine" id="ytN"></span></header><ul class="pr-list" id="ytPlan"></ul></article></div>`;
    },
    draw($) {
      const p = plan();
      $('ytDays').innerHTML = DAYS.map((d, i) => `<button class="btn small" type="button" data-day="${i}" aria-pressed="${st.days.includes(i)}">${d}</button>`).join('');
      $('ytN').textContent = p.length ? plural(p.length, 'video') : '';
      $('ytPlan').innerHTML =
        p
          .map(({ script: s, date }, n) => `<li class="w-mail" data-id="${esc(s.id)}"><div><b>${esc(s.title)}</b><small class="w-src">${esc(D.label(date))} · ${s.status === 'made' ? 'video ready to upload' : s.status === 'redo' ? 'script being redone' : 'video not made yet'}</small></div><div class="row yt-acts">${n && s.status !== 'made' ? '<button class="btn small" type="button" data-act="next">Move up</button>' : ''}<button class="btn small" type="button" data-script="${esc(s.id)}">See script</button></div></li>`)
          .join('') || '<li class="empty">Nothing yet. Every new script lands here with a day.</li>';
    },
    click(b) {
      if (b.dataset.day) {
        const d = Number(b.dataset.day);
        // Show it at once: a second tap has to build on the first.
        const days = st.days.includes(d) ? st.days.filter((x) => x !== d) : [...st.days, d];
        if (days.length) st.days = days;
        change({ op: 'days', days });
        render();
      } else if (b.dataset.act === 'next') change({ op: 'next', id: b.closest('[data-id]').dataset.id }, 'Moved to the front.');
    },
  });

  /* ---------- Cartoon Editor ---------- */
  CM.panels.yteditor = panel({
    eyebrow: 'YouTube · Cartoon Editor',
    sub: 'Every video from script to finished to uploaded. To get one made, tell Claude “make the next video” in our chat. You upload it to YouTube yourself.',
    status: T.editorStatus,
    summary: () => `Cartoon Editor: ${T.editorStatus()}.`,
    build(el) {
      const col = (id, title) => `<article class="card s12"><header class="card-h"><h3>${title}</h3><span class="fine" id="${id}N"></span></header><ul class="pr-list" id="${id}"></ul></article>`;
      el.innerHTML = `<p class="fine" id="ytMsg" aria-live="polite"></p><div class="grid">${col('ytUp', 'Ready to upload')}${col('ytMake', 'Next to make')}${col('ytPosted', 'Uploaded')}</div>`;
    },
    draw($) {
      const line = plan();
      const row = (s, sub, acts) => `<li class="w-mail" data-id="${esc(s.id)}"><div><b>${esc(s.title)}</b><small class="w-src">${esc(sub)}</small></div><div class="row yt-acts">${acts}</div></li>`;
      const act = (a, label, cls = '') => `<button class="btn small${cls}" type="button" data-act="${a}">${label}</button>`;
      const watch = (u, label) => (CM.https(u) ? `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">${label}</a>` : '');
      const fill = (id, rows, none) => {
        $(id).innerHTML = rows.join('') || `<li class="empty">${none}</li>`;
        $(id + 'N').textContent = rows.length || '';
      };
      const see = (s) => `<button class="btn small" type="button" data-script="${esc(s.id)}">See script</button>`;
      fill('ytUp', line.filter((p) => p.script.status === 'made').map(({ script: s, date }) => row(s, `upload ${D.rel(date)}`, `${watch(s.video, 'Watch')}${act('title', 'Copy title')}${act('desc', 'Copy description')}${act('unmade', 'Not done yet')}${act('posted', 'I uploaded it', ' primary')}`)), 'No finished videos waiting.');
      fill('ytMake', line.filter((p) => p.script.status !== 'made').map(({ script: s, date }) => row(s, `planned for ${D.rel(date)} · about ${secs(s)} seconds`, `${see(s)}${s.status === 'redo' ? '<span class="wr-flag work">Being redone</span>' : act('made', 'Video’s done')}`)), 'No scripts waiting for a video.');
      fill('ytPosted', newest(posted()).map((s) => row(s, D.rel(s.posted), `${watch(s.link, 'Open')}${act('unposted', 'Not uploaded')}`)), 'Nothing uploaded yet.');
    },
    click(b) {
      const li = b.closest('[data-id]');
      const s = li && st.scripts.find((x) => x.id === li.dataset.id);
      const act = b.dataset.act;
      if (!s || !act) return;
      if (act === 'made' || act === 'unmade') change({ op: 'made', id: s.id, on: act === 'made' }, act === 'made' ? 'Ready to upload.' : 'Back in line to be made.');
      else if (act === 'posted' || act === 'unposted') change({ op: 'posted', id: s.id, on: act === 'posted' }, act === 'posted' ? 'Nice. It’s in Uploaded.' : 'Back in Ready to upload.');
      else
        CM.copy(act === 'title' ? s.yt.title : [s.yt.description, s.yt.tags.map((g) => '#' + g).join(' ')].filter(Boolean).join('\n\n')).then((ok) => {
          msg = ok ? 'Copied.' : 'Couldn’t copy. Open the script and copy it by hand.';
          render();
        });
    },
  });
})();
