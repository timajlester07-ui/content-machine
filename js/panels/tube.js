/*
 * The YouTube floor's three desks, all drawn from one record the server keeps (key 'tube', rules in
 * server/tube.mjs): Idea Dump (his raw ideas), Cartoon Scout (new ideas every day) and Cartoon Writer
 * (finished cartoon scripts). The content loop's runs turn dumps and Scout's best ideas into scripts on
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

  const LISTS = ['dumps', 'ideas', 'nah', 'scripts', 'tossed'];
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
  const words = (s) => s.lines.reduce((n, l) => n + l.say.split(/\s+/).length, 0);
  const secs = (s) => Math.max(5, Math.round(words(s) / 2.7 / 5) * 5); // about 160 words a minute, like the test clip
  const waiting = () => st.dumps.filter((d) => !d.scripts.length);
  const fresh = () => st.ideas.filter((i) => !i.script);
  const ready = () => st.scripts.filter((s) => s.status === 'ready');

  const T = (CM.tube = {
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
    summary: () => `YouTube: ${plural(ready().length, 'script')} ready to make, ${plural(fresh().length, 'Scout idea')} and ${plural(waiting().length, 'dump')} waiting for the next run at ${nextRun()}.`,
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
    const flag = s.status === 'redo' ? '<span class="wr-flag work">Being redone</span>' : s.status === 'made' ? '<span class="wr-flag">Made</span>' : s.love ? '<span class="wr-flag ok">Loved</span>' : '';
    const from = s.from === 'dump' ? 'your idea' : 'Scout’s idea';
    return `<li class="pr-post wr-row" data-id="${id}"><details${open.has(s.id) ? ' open' : ''}>
      <summary><span class="wr-sum"><b>${esc(s.title)}</b><small>${esc(`${D.rel(s.day)} · from ${from} · about ${secs(s)} seconds`)}</small></span>${flag}</summary>
      ${s.status === 'redo' ? `<p class="fine">The next run (${nextRun()}) rewrites this${s.note ? `: “${esc(s.note)}”` : ''}.</p>` : ''}
      <div class="wr-sec"><h4>Who says what</h4><div class="yt-lines">${s.lines.map((l) => `<p class="yt-line ${l.voice === 'girl' ? 'girl' : 'guy'}"><span>${esc(l.who)}<small>${VOICE[l.voice]}</small></span>${esc(l.say)}</p>`).join('')}</div></div>
      <div class="wr-sec"><h4>What you see</h4><ol class="yt-shots">${s.shots.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>
      <div class="wr-sec"><h4>The twist</h4><p>${esc(s.twist)}</p></div>
      <div class="wr-sec"><h4>For YouTube</h4><p><b>${esc(s.yt.title)}</b></p>${s.yt.description ? `<p class="yt-desc">${esc(s.yt.description)}</p>` : ''}${s.yt.tags.length ? `<p class="fine">${s.yt.tags.map((g) => '#' + esc(g)).join(' ')}</p>` : ''}</div>
      ${noting === s.id ? `<div class="row yt-note"><input class="grow" type="text" maxlength="500" placeholder="What should change? Like: make her ruder" aria-label="What should change?">${act('redo-send', 'Redo it', ' primary')}${act('redo-stop', 'Never mind')}</div>` : `<div class="row wr-acts">${act('love', s.love ? 'Loved ✓' : 'More like this')}${s.status === 'made' ? '' : act('redo', 'Redo')}${act('made', s.status === 'made' ? 'Not made yet' : 'Mark made')}${act('copy', 'Copy')}${act('toss', tossing === s.id ? 'Tap again to toss' : 'Toss')}</div>`}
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
      const list = newest(st.scripts).filter((s) => s.status !== 'made');
      const made = newest(st.scripts).filter((s) => s.status === 'made');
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
      else if (act === 'made') change({ op: 'made', id: s.id, on: s.status !== 'made' }, s.status === 'made' ? '' : 'Moved to Made.');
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
})();
