/*
 * The YouTube floor's six desks, all drawn from one record the server keeps (key 'tube', rules in
 * server/tube.mjs): Idea Dump (his raw ideas), Cartoon Scout (new ideas every day), Cartoon Writer (finished
 * scripts), Cartoon Producer (the next video, being made), Cartoon Editor (captions, sound and checks) and
 * Cartoon Reviewer (he watches it, then says what to fix, posts it to YouTube with a tap, or saves the file).
 * Scheduled runs do the work and pass it along on their own; nothing goes on YouTube until he taps Post.
 * Changes go through POST /api/tube, one at a time, so a page left open can't wipe what a run added.
 * The weekly episode is one script marked `long` with its sketches (`ep`): the sketches are written and made like the
 * rest but never reach Reviewer; the joined episode does.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'tube';
  const VOICE = { guy: 'Michael', girl: 'Bella' };
  // When the scheduled runs start, New York time: the content loop writes, the Cartoon maker makes videos.
  const WRITES = { at: 7, hours: [7, 10, 13, 16, 19, 22] };
  const MAKES = { at: 37, hours: [7, 13, 18, 22] };

  const LISTS = ['dumps', 'ideas', 'nah', 'scripts', 'tossed', 'checks'];
  const okState = (v) => v && v.v === 1;
  const tidy = (v) => {
    for (const k of LISTS) if (!Array.isArray(v[k])) v[k] = [];
    return v;
  };
  let st = CM.store.get(KEY, null);
  st = tidy(okState(st) ? st : { v: 1 });
  let root = null;
  let draw = () => {};
  let msg = '';
  let yt = { on: false, connected: false, channel: '', posted: 0, error: '' }; // his YouTube channel, as far as the page may know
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
  function change(body, done, to = '/api/tube') {
    return CM.store.send(KEY, to, body).then((j) => {
      if (j.youtube) yt = j.youtube;
      if (j.last && okState(j.tube)) {
        st = tidy(j.tube);
        CM.store.keep(KEY, st);
      }
      msg = j.ok ? done || '' : j.error;
      render();
      return j.ok;
    });
  }

  /** When a scheduled run starts next, as "4:07 PM" or "7:07 AM tomorrow". */
  function nextRun(now = new Date(), { at, hours } = WRITES) {
    const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).format(now).split(':').map(Number);
    const hit = hours.find((r) => r > h || (r === h && m < at));
    const r = hit || hours[0];
    return `${r % 12 || 12}:${String(at).padStart(2, '0')} ${r < 12 ? 'AM' : 'PM'}${hit ? '' : ' tomorrow'}`;
  }
  const nextMake = (now) => nextRun(now, MAKES);
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const newest = (a) => a.slice().reverse();
  const over = (s) => s.status !== 'ready' && s.status !== 'redo'; // it left the Writer
  const words = (s) => s.lines.reduce((n, l) => n + l.say.split(/\s+/).length, 0);
  const secs = (s) => Math.max(5, Math.round(words(s) / 2.7 / 5) * 5); // about 160 words a minute, like the test clip
  const waiting = () => st.dumps.filter((d) => !d.scripts.length);
  const fresh = () => st.ideas.filter((i) => !i.script);
  const ready = () => st.scripts.filter((s) => s.status === 'ready');
  const episodeOf = (s) => st.scripts.find((x) => x.long && x.id === s.ep);
  const sketches = (e) => e.parts.map((id) => st.scripts.find((x) => x.id === id)).filter(Boolean);
  const joinable = (e) => e.status === 'wait' && sketches(e).every((s) => s.status === 'part');
  const nyDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
  const mins = (n) => (n >= 90 ? `${Math.floor(n / 60)} min ${Math.round(n % 60)} s` : `${Math.round(n)} seconds`);

  const status = (k) => st.scripts.filter((s) => s.status === k);
  /** Finished and waiting for him, the newest on top (the oldest ones have no finish time). */
  const toWatch = () => status('review').sort((a, b) => ((b.done || '') > (a.done || '') ? 1 : (b.done || '') < (a.done || '') ? -1 : 0));
  const saved = () => status('made');
  const posted = () => status('posted');
  const making = () => status('making')[0];
  /** The one thing that stops new videos: no room for the files. His fixes still go. */
  const noRoom = () => !!st.full && !making() && !status('fix').length;
  /** Producer's line, in the order the server hands them out (nextUp in server/tube.mjs): his fixes, then two Shorts a day,
   *  then the episode. Within each: ones he moved up, his own ideas, then the oldest. */
  function plan() {
    const rank = (s) => [-(s.bump || 0), s.from === 'dump' ? 0 : 1, st.scripts.indexOf(s)];
    const order = (list) => list.sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      const i = x.findIndex((v, n) => v !== y[n]);
      return i < 0 ? 0 : x[i] - y[i];
    });
    const fixes = order(status('fix').filter((s) => !st.tight || !(s.ep || s.long)));
    const short = order(ready().filter((s) => !s.ep));
    const long = st.tight ? [] : [...st.scripts.filter((s) => s.long && joinable(s)), ...order(ready().filter((s) => s.ep))];
    const left = Math.max(0, 2 - st.scripts.filter((s) => s.born === nyDay()).length);
    return [...fixes, ...short.slice(0, left), ...long, ...short.slice(left)];
  }
  const sentBack = () => st.checks.filter((c) => !c.ok);
  /** Where this week's episode is, while it's still being made. */
  function episodeLine() {
    const e = st.scripts.find((s) => s.long && ['wait', 'making', 'fix', 'stuck'].includes(s.status));
    if (!e) return '';
    const done = sketches(e).filter((s) => s.status === 'part').length;
    const then = st.tight ? 'Paused: it needs a bigger disk (jarvis-volume in Railway, 5 GB).' : e.status === 'stuck' ? 'Joining them failed, see below.' : joinable(e) || e.status !== 'wait' ? 'Next: joining the sketches.' : 'Two Shorts come first each day.';
    return `This week’s episode: “${e.title}”, ${done} of ${e.parts.length} sketches filmed. ${then}`;
  }

  const T = (CM.tube = {
    plan,
    making,
    toWatch,
    saved,
    /** Every video Editor has worked on, newest first. */
    edited: () => newest(st.scripts.filter((s) => s.cut)),
    reviewerStatus: () => (toWatch().length ? `${plural(toWatch().length, 'video')} to watch` : saved().length ? `${plural(saved().length, 'video')} ready to post` : 'Nothing to watch yet'),
    producerStatus: () => (making() ? `Making “${making().title}”` : noRoom() ? 'Paused: the disk is full' : plan().length ? `${plan().length} in line · next run ${nextMake()}` : 'Nothing in line'),
    editorStatus: () => (making() && making().making.step === 'editing' ? `Finishing “${making().title}”` : status('fix').length ? `${plural(status('fix').length, 'fix')}`.replace('fixs', 'fixes') + ' from you' : st.scripts.some((s) => s.cut) ? 'All caught up' : 'No videos yet'),
    pull,
    nextRun,
    nextMake,
    dumps: () => newest(st.dumps),
    waiting,
    ideas: () => newest(st.ideas),
    fresh,
    scripts: () => newest(st.scripts.filter((s) => !s.long)),
    ready,
    secs,
    dumpStatus: () => (waiting().length ? `${waiting().length} waiting · next run ${nextRun()}` : 'Type or say anything funny'),
    scoutStatus: () => (st.ideas.length ? `${plural(fresh().length, 'new idea')}` : 'No ideas yet'),
    writerStatus: () => (st.scripts.length ? `${plural(ready().length, 'script')} ready` : 'No scripts yet'),
    summary: () => {
      const say = [
        toWatch().length && `${plural(toWatch().length, 'video')} ready for you to watch`,
        saved().length && `${plural(saved().length, 'saved video')} to post`,
        making() && `“${making().title}” is being made`,
        plan().length && `${plan().length} more in line`,
        waiting().length && `${plural(waiting().length, 'dump')} getting written at ${nextRun()}`,
      ].filter(Boolean);
      return say.length ? `YouTube: ${say.join(', ')}.` : 'YouTube: nothing in line. Dump an idea and it becomes a video by itself.';
    },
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
  const FLAGS = { redo: 'Being redone', making: 'Being made', stuck: 'Stuck', review: 'Ready to watch', fix: 'Being fixed', made: 'Saved', posted: 'Posted', part: 'Filmed' };
  /** Where a script came from, or which part of the episode it is. */
  const from = (s) => {
    const e = s.ep && episodeOf(s);
    if (e) return `sketch ${e.parts.indexOf(s.id) + 1} of ${e.parts.length} for the episode`;
    return s.from === 'dump' ? 'your idea' : 'Scout’s idea';
  };
  const plainText = (s) => [s.title, '', ...s.lines.map((l) => `${l.who} (${VOICE[l.voice]}): ${l.say}`), '', 'Shots:', ...s.shots.map((x, n) => `${n + 1}. ${x}`), '', `Twist: ${s.twist}`, '', `YouTube title: ${s.yt.title}`, s.yt.description, s.yt.tags.map((g) => '#' + g).join(' ')].join('\n');

  function card(s) {
    const id = esc(s.id);
    const act = (a, label, cls = '') => `<button class="btn small${cls}" type="button" data-act="${a}">${label}</button>`;
    const flag = FLAGS[s.status] ? `<span class="wr-flag${s.status === 'redo' || s.status === 'making' || s.status === 'fix' ? ' work' : s.status === 'stuck' ? ' fix' : ''}">${FLAGS[s.status]}</span>` : s.love ? '<span class="wr-flag ok">Loved</span>' : '';
    return `<li class="pr-post wr-row" data-id="${id}"><details${open.has(s.id) ? ' open' : ''}>
      <summary><span class="wr-sum"><b>${esc(s.title)}</b><small>${esc(`${D.rel(s.day)} · ${s.ep ? '' : 'from '}${from(s)} · about ${secs(s)} seconds`)}</small></span>${flag}</summary>
      ${s.status === 'redo' ? `<p class="fine">The next run (${nextRun()}) rewrites this${s.note ? `: “${esc(s.note)}”` : ''}.</p>` : ''}
      <div class="wr-sec"><h4>Who says what</h4><div class="yt-lines">${s.lines.map((l) => `<p class="yt-line ${l.voice === 'girl' ? 'girl' : 'guy'}"><span>${esc(l.who)}<small>${VOICE[l.voice]}</small></span>${esc(l.say)}</p>`).join('')}</div></div>
      <div class="wr-sec"><h4>What you see</h4><ol class="yt-shots">${s.shots.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>
      <div class="wr-sec"><h4>The twist</h4><p>${esc(s.twist)}</p></div>
      <div class="wr-sec"><h4>For YouTube</h4><p><b>${esc(s.yt.title)}</b></p>${s.yt.description ? `<p class="yt-desc">${esc(s.yt.description)}</p>` : ''}${s.yt.tags.length ? `<p class="fine">${s.yt.tags.map((g) => '#' + esc(g)).join(' ')}</p>` : ''}</div>
      ${noting === s.id ? `<div class="row yt-note"><input class="grow" type="text" maxlength="500" placeholder="What should change? Like: make her ruder" aria-label="What should change?">${act('redo-send', 'Redo it', ' primary')}${act('redo-stop', 'Never mind')}</div>` : `<div class="row wr-acts">${act('love', s.love ? 'Loved ✓' : 'More like this')}${over(s) && s.status !== 'stuck' ? '' : act('redo', 'Redo')}${act('copy', 'Copy')}${act('toss', tossing === s.id ? 'Tap again to toss' : 'Toss')}</div>`}
    </details></li>`;
  }

  CM.panels.ytwriter = panel({
    eyebrow: 'YouTube · Cartoon Writer',
    sub: 'Writes the script the moment there’s an idea, checks it, and hands it to Producer. The buttons are only for when you want something different.',
    status: T.writerStatus,
    summary: () => `Cartoon Writer: ${T.writerStatus()}.`,
    build(el) {
      noting = tossing = '';
      el.innerHTML = `<div class="grid"><article class="card s12"><header class="card-h"><h3>Scripts</h3><span class="fine" id="ytN"></span></header><p class="fine" id="ytMsg" aria-live="polite"></p><ul class="pr-list" id="ytScripts"></ul><details class="wr-past" id="ytMade" hidden><summary id="ytMadeN"></summary><ul class="pr-list" id="ytMadeList"></ul></details><details class="wr-past" id="ytChecks" hidden><summary id="ytChecksN"></summary><p class="fine">Every script is checked the second it’s written: real names, no twist, too short or too long, or too close to one you already have. YouTube won’t pay for copy-paste videos. A bad one gets rewritten.</p><ul class="pr-list" id="ytChecksList"></ul></details></article></div>`;
      el.addEventListener('toggle', (e) => {
        const li = e.target.closest('[data-id]');
        if (li) open[e.target.open ? 'add' : 'delete'](li.dataset.id);
      }, true);
    },
    draw($) {
      // A note being typed survives a redraw.
      const old = root.querySelector('.yt-note input');
      const note = old ? { v: old.value, on: document.activeElement === old } : null;
      const list = newest(st.scripts).filter((s) => !s.long && !over(s));
      const made = newest(st.scripts).filter((s) => !s.long && over(s));
      $('ytN').textContent = ready().length ? `${ready().length} with Producer` : '';
      $('ytScripts').innerHTML = list.map(card).join('') || `<li class="empty">No scripts yet. Dump an idea and the next run (${nextRun()}) writes it.</li>`;
      $('ytMade').hidden = !made.length;
      $('ytMadeN').textContent = `Already a video, or being made (${made.length})`;
      $('ytMadeList').innerHTML = made.map(card).join('');
      const back = newest(sentBack());
      $('ytChecks').hidden = !st.checks.length;
      $('ytChecksN').textContent = `Script checks: ${st.checks.length - back.length} passed, ${back.length} sent back`;
      $('ytChecksList').innerHTML = back.map((c) => `<li class="w-mail"><div><b>${esc(c.title)}</b><small>${esc(`${D.rel(c.day)} · ${c.why}`)}</small></div></li>`).join('') || '<li class="empty">Nothing sent back.</li>';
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

  /* ---------- Cartoon Producer ---------- */
  const row = (s, sub, acts, cls = '') => `<li class="w-mail" data-id="${esc(s.id)}"><div><b>${esc(s.title)}</b><small${cls ? ` class="${cls}"` : ''}>${esc(sub)}</small></div><div class="row yt-acts">${acts}</div></li>`;
  const act = (a, label, cls = '') => `<button class="btn small${cls}" type="button" data-act="${a}">${label}</button>`;
  const see = (s) => (s.long ? '' : `<button class="btn small" type="button" data-script="${esc(s.id)}">See script</button>`);
  const found = (b) => {
    const li = b.closest('[data-id]');
    return li && st.scripts.find((x) => x.id === li.dataset.id);
  };
  const since = (iso) => {
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  };
  /** The video being made, with how far along it is. */
  const progress = (s, doing) => `<li class="yt-now" data-id="${esc(s.id)}"><b>${esc(s.title)}</b><small>${esc(`${doing} · started ${since(s.making.at)} ago`)}</small><div class="yt-bar"><i style="width:${Number(s.making.pct) || 0}%"></i></div><small>${Number(s.making.pct) || 0}%</small></li>`;

  CM.panels.ytproducer = panel({
    eyebrow: 'YouTube · Cartoon Producer',
    sub: 'Takes the next script and makes the whole video by itself: the voices, the set, the acting. A video takes an hour or two. Two Shorts a day come first, then the weekly long video, one sketch at a time. It never waits for you: finished ones line up on the Reviewer desk.',
    status: T.producerStatus,
    summary: () => `Cartoon Producer: ${T.producerStatus()}.`,
    build(el) {
      el.innerHTML = `<div class="grid"><article class="card s12"><header class="card-h"><h3>Making now</h3><span class="fine" id="ytNext"></span></header><p class="fine" id="ytEp"></p><p class="fine" id="ytMsg" aria-live="polite"></p><ul class="pr-list" id="ytNow"></ul></article>
        <article class="card s12" id="ytStuckCard" hidden><header class="card-h"><h3>Couldn’t make these</h3></header><ul class="pr-list" id="ytStuck"></ul></article>
        <article class="card s12"><header class="card-h"><h3>Next up</h3><span class="fine" id="ytN"></span></header><ul class="pr-list" id="ytPlan"></ul></article></div>`;
    },
    draw($) {
      const m = making();
      const line = plan();
      $('ytNext').textContent = m ? '' : noRoom() ? 'Paused: the disk is full. Tap “I posted it” on the ones that are up and it starts again.' : `Next video run: ${nextMake()}`;
      $('ytEp').textContent = episodeLine();
      $('ytNow').innerHTML = m ? progress(m, m.long ? 'Joining the sketches' : m.making.step === 'editing' ? 'With Editor' : m.fix ? 'Remaking it with your note' : 'Making the video') : `<li class="empty">${noRoom() ? 'Nothing right now.' : line.length ? 'Nothing right now. The next run starts the first one below.' : 'Nothing to make yet. Dump an idea and it ends up here by itself.'}</li>`;
      $('ytStuckCard').hidden = !status('stuck').length;
      $('ytStuck').innerHTML = status('stuck').map((s) => row(s, s.why || 'It failed twice.', `${see(s)}${act('retry', 'Try again', ' primary')}`)).join('');
      $('ytN').textContent = line.length || '';
      $('ytPlan').innerHTML = line.map((s, n) => row(s, s.status === 'fix' ? `your fix: “${s.fix}”` : s.long ? 'the episode · joining the sketches' : `${from(s)} · about ${secs(s)} seconds`, `${n && s.status !== 'fix' && !s.long ? act('next', 'Move up') : ''}${see(s)}`, 'w-src')).join('') || '<li class="empty">Every finished script lands here by itself.</li>';
    },
    click(b) {
      const s = found(b);
      if (!s) return;
      if (b.dataset.act === 'next') change({ op: 'next', id: s.id }, 'Moved to the front.');
      else if (b.dataset.act === 'retry') change({ op: 'retry', id: s.id }, 'Back in line.');
    },
  });

  /* ---------- Cartoon Editor ---------- */
  CM.panels.yteditor = panel({
    eyebrow: 'YouTube · Cartoon Editor',
    sub: 'Puts the captions and sound on, checks the finished video, and sends it to Reviewer for you to watch. What you want fixed comes back here.',
    status: T.editorStatus,
    summary: () => `Cartoon Editor: ${T.editorStatus()}.`,
    build(el) {
      const col = (id, title) => `<article class="card s12"><header class="card-h"><h3>${title}</h3><span class="fine" id="${id}N"></span></header><ul class="pr-list" id="${id}"></ul></article>`;
      el.innerHTML = `<p class="fine" id="ytMsg" aria-live="polite"></p><div class="grid">${col('ytNow', 'Finishing now')}${col('ytFix', 'Your fixes')}${col('ytDone', 'Checked and sent to you')}</div>`;
    },
    draw($) {
      const m = making();
      const mine = m && m.making.step === 'editing' ? m : null;
      const fixes = [...status('fix'), ...(m && m.fix && m !== mine ? [m] : [])];
      const done = T.edited();
      $('ytNow').innerHTML = mine ? progress(mine, 'Captions, sound and checks') : `<li class="empty">${m ? `“${esc(m.title)}” is still with Producer.` : 'Nothing on the desk right now.'}</li>`;
      $('ytFixN').textContent = fixes.length || '';
      $('ytFix').innerHTML = fixes.map((s) => row(s, `“${s.fix}” · ${s.status === 'making' ? 'being fixed now' : `goes first in the ${nextMake()} run`}`, see(s))).join('') || '<li class="empty">Nothing to fix. Say what’s wrong on the Reviewer desk and it lands here.</li>';
      $('ytDoneN').textContent = done.length || '';
      $('ytDone').innerHTML = done.map((s) => `<li class="yt-proof"><b>${esc(s.title)}</b><small>${esc([`version ${s.cut}`, s.secs && mins(s.secs)].filter(Boolean).join(' · '))}</small><ul>${(s.proof || []).map((q) => `<li class="${q.ok ? 'ok' : 'no'}"><b>${esc(q.name)}</b> ${esc(q.note)}</li>`).join('')}</ul></li>`).join('') || '<li class="empty">No videos yet.</li>';
    },
  });

  /* ---------- Cartoon Reviewer ---------- */
  const videoUrl = (s) => `/api/tube/video/${s.id}?v=${s.cut}`;
  const files = new Map(); // finished videos fetched on this visit, for the phone's share sheet
  const fetchFile = (s) => {
    const key = `${s.id}.${s.cut}`;
    if (!files.has(key)) {
      const got = fetch(videoUrl(s)).then(async (r) => {
        if (!r.ok) throw new Error('The video didn’t load. Try again.');
        const name = (s.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cartoon') + '.mp4';
        return new File([await r.blob()], name, { type: 'video/mp4' });
      });
      got.catch(() => files.delete(key));
      files.set(key, got);
    }
    return files.get(key);
  };
  const isPhone = () => window.matchMedia('(pointer: coarse)').matches && !!navigator.share && !!navigator.canShare;

  /** Give him the file: the share sheet on a phone (Save Video, or straight to YouTube), a download on a computer. True if he took it. */
  async function saveFile(s) {
    if (!isPhone()) {
      const a = document.createElement('a');
      a.href = videoUrl(s) + '&save=1';
      a.download = '';
      a.click();
      return true;
    }
    const file = await fetchFile(s);
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      // A phone only opens the share sheet right after a tap, and the download can outlast that.
      msg = e.name === 'NotAllowedError' ? 'It’s ready. Tap Save video again.' : e.name === 'AbortError' ? '' : 'Your phone wouldn’t save it. Try again.';
      render();
      return false;
    }
  }

  /* Posting to YouTube: his tap, then the server uploads it and the page follows along. */
  const channelNow = () =>
    fetch('/api/youtube')
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => {
        if (v) yt = v;
        render();
      })
      .catch(() => {});
  let choosing = ''; // the saved video whose Post choices are open
  let watching = 0; // the timer that follows an upload
  const uploading = () => saved().some((s) => s.up && s.up.state === 'sending');
  /** Everyone or just him. Private leads until one has gone up, so the first post is a safe test. */
  const choices = () => {
    const first = !yt.posted;
    return `<p>${first ? `First one on <b>${esc(yt.channel)}</b>: post it as private, check it on YouTube, then make it public there.` : `Goes on <b>${esc(yt.channel)}</b> with the title and description below.`}</p>
      <div class="row yt-acts">${act('post-private', first ? 'Post as private' : 'Only me (private)', first ? ' primary' : '')}${act('post-public', 'Post for everyone', first ? '' : ' primary')}${act('post-stop', 'Never mind')}</div>`;
  };
  const openIt = (link) => `<a class="btn small" href="${esc(link)}" target="_blank" rel="noopener">Open on YouTube</a>`;
  const savedRow = (s) => {
    const up = s.up || {};
    if (up.state === 'sending') return `<li class="yt-now" data-id="${esc(s.id)}"><b>${esc(s.title)}</b><small>Uploading to YouTube${up.privacy === 'private' ? ' as private' : ''}…</small><div class="yt-bar"><i style="width:${Number(up.pct) || 0}%"></i></div></li>`;
    if (up.state === 'done') return `<li class="yt-saved" data-id="${esc(s.id)}"><b>${esc(s.title)}</b><small>On YouTube as private, only you can see it. To show everyone, open it, tap edit and set it to Public.</small><div class="row yt-acts">${openIt(up.link)}${act('posted', 'It’s public now', ' primary')}</div>${postText(s)}</li>`;
    const post = yt.connected ? act('post', up.state === 'failed' ? 'Try again' : 'Post to YouTube', ' primary') : '';
    return `<li class="yt-saved" data-id="${esc(s.id)}"><b>${esc(s.title)}</b><small class="w-src">saved ${esc(D.rel(s.made))}</small>${up.state === 'failed' ? `<p class="yt-why">It didn’t post. ${esc(up.why)}</p>` : ''}<div class="row yt-acts">${post}${act('again', 'Save video')}${act('unsave', 'Watch again')}${act('posted', 'I posted it', post ? '' : ' primary')}</div><div class="yt-post"${choosing === s.id && post ? '' : ' hidden'}>${choosing === s.id ? choices() : ''}</div>${postText(s)}</li>`;
  };

  /** What to paste into each app, made from the title, description and tags the Writer already wrote.
   *  Hashtags can't hold spaces or punctuation, and TikTok and Instagram get five at most. */
  function posts(s) {
    const tags = [...new Set(s.yt.tags.map((g) => g.replace(/[^\p{L}\p{N}_]+/gu, '').toLowerCase()).filter(Boolean))].map((g) => '#' + g);
    const title = s.yt.title.replace(/\s*#shorts?\b/gi, '').trim() || s.title;
    const join = (...parts) => parts.filter(Boolean).join('\n\n');
    const few = tags.filter((g) => !/^#(yt|youtube)?shorts?$/.test(g)).slice(0, 5).join(' ');
    return [
      { app: 'YouTube', parts: [['Title', s.yt.title], ['Description', join(s.yt.description, tags.join(' '))]] },
      { app: 'TikTok', parts: [['Title', title], ['Description', join(s.yt.description, few)]] },
      { app: 'Instagram', parts: [['Caption', join(title, s.yt.description, few)]] },
    ];
  }
  const postText = (s) => `<div class="yt-posts">${posts(s)
    .filter((p) => !s.long || p.app === 'YouTube') // the long video is for YouTube only
    .map((p, i) => `<section><h5>${p.app}</h5>${p.parts.filter(([, v]) => v).map(([k, v]) => `<div class="yt-paste"><p><small>${k}</small>${esc(v)}</p><button class="btn small" type="button" data-act="paste" data-paste="${i}.${k}" aria-label="Copy the ${p.app} ${k.toLowerCase()}">Copy</button></div>`).join('')}</section>`)
    .join('')}</div>`;

  const watchCard = (s) => {
    const last = (s.fixes || []).slice(-1)[0];
    return `<div class="yt-watch${s.long ? ' wide' : ''}"><video controls playsinline preload="metadata" src="${esc(videoUrl(s))}"></video>
      <div class="yt-side"><h4>${esc(s.title)}</h4><p class="fine">${esc([s.long && 'Weekly episode', s.secs && mins(s.secs), s.cut > 1 && `version ${s.cut}`].filter(Boolean).join(' · '))}</p>${last ? `<p class="fine">You asked: “${esc(last.note)}”</p>` : ''}
        <div class="row yt-acts"><button class="btn small primary" type="button" data-act="post" hidden>Post to YouTube</button>${act('save', 'Save video', ' primary')}${act('fix', 'Fix something')}${see(s)}</div>
        <div class="yt-post" hidden></div>
        <div class="yt-fix" hidden><label class="yt-lab" for="fix-${esc(s.id)}">What should change?</label><textarea id="fix-${esc(s.id)}" rows="3" maxlength="1000" placeholder="She walks in too slow, and make his face angrier at the end"></textarea><div class="row yt-acts">${act('fix-send', 'Send it back', ' primary')}${act('fix-stop', 'Never mind')}</div></div>${postText(s)}</div></div>`;
  };

  const FEW = 6; // videos shown at once, so a long line doesn't load them all on a phone
  let shown = FEW;

  CM.panels.ytreviewer = panel({
    eyebrow: 'YouTube · Cartoon Reviewer',
    sub: 'Finished videos wait here for you, with the title and description for YouTube, TikTok and Instagram under each one. Like it? Post it to YouTube from here, or save it for the other apps. Don’t? Say what to fix and it comes back redone.',
    status: T.reviewerStatus,
    summary: () => `Cartoon Reviewer: ${T.reviewerStatus()}.`,
    build(el) {
      shown = FEW;
      choosing = '';
      channelNow();
      el.innerHTML = `<div class="yt-channel" id="ytChannel" hidden></div><p class="fine" id="ytMsg" aria-live="polite"></p><div class="grid"><article class="card s12"><header class="card-h"><h3>Watch these</h3><span class="fine" id="ytN"></span></header><ul class="yt-watchlist" id="ytWatch"></ul><button class="btn yt-more" id="ytMore" type="button" hidden></button></article>
        <article class="card s12"><header class="card-h"><h3>Being fixed</h3></header><ul class="pr-list" id="ytFixing"></ul></article>
        <article class="card s12"><header class="card-h"><h3>Saved, ready to post</h3></header><ul class="pr-list" id="ytSaved"></ul></article>
        <article class="card s12"><header class="card-h"><h3>Posted</h3></header><ul class="pr-list" id="ytPosted"></ul></article></div>`;
      // Fetch the file while he watches, so Save is one tap.
      el.querySelector('#ytWatch').addEventListener('play', (e) => {
        const s = found(e.target);
        if (s && isPhone()) fetchFile(s).catch(() => {});
      }, true);
    },
    draw($) {
      const top = $('ytChannel');
      top.hidden = !yt.on;
      top.innerHTML = `${yt.error ? `<p class="yt-why">${esc(yt.error)}</p>` : ''}<div class="row">${yt.connected ? `<p>Posting to <b>${esc(yt.channel)}</b></p>${uploading() ? '' : act('yt-out', 'Disconnect')}` : '<p>Connect your cartoon channel and posting is one tap. Sign in with the <b>cartoon</b> Google account.</p><a class="btn primary" href="/api/youtube/connect">Connect YouTube</a>'}</div>`;
      if (uploading() && !watching)
        watching = setTimeout(() => {
          watching = 0;
          if (!root) return;
          pull().then(() => {
            if (!uploading()) msg = saved().some((s) => s.up && s.up.state === 'failed') ? 'It didn’t post. Why is under “Saved, ready to post”.' : 'It’s up on YouTube.';
            channelNow();
          });
        }, 2000);
      const list = toWatch();
      const ul = $('ytWatch');
      $('ytN').textContent = list.length || '';
      // A card that's already up is left alone, so a refresh never stops the video or clears a half-written note.
      const have = new Map([...ul.children].map((li) => [li.dataset.key, li]));
      const want = list.map((s) => [`${s.id}.${s.cut}`, s]).filter(([key], i) => i < shown || have.has(key));
      const more = list.length - want.length;
      $('ytMore').hidden = !more;
      $('ytMore').textContent = `Show ${more} more`;
      if (!want.length) ul.innerHTML = `<li class="empty">Nothing to watch yet. ${making() ? `“${esc(making().title)}” is being made now.` : `The next video run is at ${nextMake()}.`} Your phone buzzes when one is ready.</li>`;
      else {
        for (const [key, li] of have) if (!want.some(([k]) => k === key)) li.remove();
        // New cards go in around the ones already up, which are never moved: moving a video stops it.
        let spot = ul.firstElementChild;
        want.forEach(([key, s]) => {
          if (have.has(key)) {
            spot = have.get(key).nextElementSibling;
            return;
          }
          const li = document.createElement('li');
          li.dataset.key = key;
          li.dataset.id = s.id;
          li.innerHTML = watchCard(s);
          ul.insertBefore(li, spot);
        });
      }
      for (const li of ul.querySelectorAll('[data-id]')) {
        li.querySelector('[data-act=post]').hidden = !yt.connected;
        li.querySelector('[data-act=save]').classList.toggle('primary', !yt.connected);
        if (!yt.connected) li.querySelector('.yt-post').hidden = true;
      }
      const fixing = st.scripts.filter((s) => s.fix);
      $('ytFixing').closest('.card').hidden = !fixing.length;
      $('ytFixing').innerHTML = fixing.map((s) => row(s, `“${s.fix}” · ${s.status === 'making' ? 'being fixed now' : s.status === 'stuck' ? 'stuck, see Producer' : `next run ${nextMake()}`}`, '')).join('');
      $('ytSaved').innerHTML = newest(saved()).map(savedRow).join('') || '<li class="empty">Videos you save show up here with the title and description to copy.</li>';
      $('ytPosted').closest('.card').hidden = !posted().length;
      $('ytPosted').innerHTML = newest(posted()).map((s) => row(s, D.rel(s.posted), `${s.link ? openIt(s.link) : ''}${act('unposted', 'Not posted')}`, 'w-src')).join('');
    },
    click(b) {
      if (b.id === 'ytMore') {
        shown = root.querySelectorAll('#ytWatch > li').length + FEW;
        return render();
      }
      const s = found(b);
      const a = b.dataset.act;
      if (a === 'yt-out') return change({ op: 'disconnect' }, 'Disconnected. Nothing can post until you connect again.', '/api/youtube');
      if (!s || !a) return;
      const li = b.closest('[data-id]');
      if (a === 'post' || a === 'post-stop') {
        const box = li.querySelector('.yt-post');
        box.innerHTML = a === 'post' ? choices() : '';
        box.hidden = a === 'post-stop';
        choosing = a === 'post' ? s.id : '';
      } else if (a === 'post-private' || a === 'post-public') {
        for (const x of li.querySelectorAll('.yt-post button')) x.disabled = true; // one tap, one post
        choosing = '';
        change({ op: 'post', id: s.id, privacy: a.slice(5) }, 'Uploading. It’s under “Saved, ready to post” until it’s up.', '/api/youtube').then((ok) => {
          if (!ok) for (const x of li.querySelectorAll('.yt-post button')) x.disabled = false;
        });
      } else if (a === 'save' || a === 'again') {
        b.disabled = true;
        b.textContent = 'Getting it ready…';
        saveFile(s)
          .then((ok) => {
            b.textContent = ok || !msg ? 'Save video' : 'Tap again to save';
            if (ok && a === 'save') return change({ op: 'save', id: s.id }, 'Saved. Post it when you’re ready.');
          })
          .catch((e) => {
            b.textContent = 'Save video';
            msg = e.message;
            render();
          })
          .finally(() => (b.disabled = false));
      } else if (a === 'fix' || a === 'fix-stop') {
        const box = li.querySelector('.yt-fix');
        box.hidden = a === 'fix-stop';
        if (!box.hidden) box.querySelector('textarea').focus();
      } else if (a === 'fix-send') change({ op: 'fix', id: s.id, note: li.querySelector('textarea').value }, `Sent back. It goes first in the ${nextMake()} run.`);
      else if (a === 'unsave') change({ op: 'save', id: s.id, on: false }, 'Back in Watch these.');
      else if (a === 'posted' || a === 'unposted') change({ op: 'posted', id: s.id, on: a === 'posted' }, a === 'posted' ? 'Nice. It’s in Posted.' : 'Back in Saved.');
      else if (a === 'paste') {
        const [i, k] = b.dataset.paste.split('.');
        CM.copy(posts(s)[i].parts.find(([name]) => name === k)[1]).then((ok) => {
          // Said on the button itself: the message line is far up the page on a phone.
          b.textContent = ok ? 'Copied ✓' : 'Couldn’t copy';
          setTimeout(() => (b.textContent = 'Copy'), 1800);
        });
      }
    },
  });
})();
