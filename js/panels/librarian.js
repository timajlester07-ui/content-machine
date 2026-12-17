/*
 * Librarian: shared memory. Your voice guide (how you talk, who it's for, what you'd never post),
 * what worked, and decisions you've made, kept in one place so every desk starts from the same page.
 * Saved in the store under 'library' (shared by every device through the server).
 * The content loop reads the voice guide (the goal steers how Scout ranks ideas) and, every night,
 * writes what it learned from your posts and edits to the server-owned 'lessons' key. Lessons apply at
 * once; Undo here drops one for good (POST /api/lessons { op: 'drop', id }).
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'library';
  const VOICE = [
    ['goal', 'Your goal for the next 6 months', 'Grow followers first, then Playbook buyers and sponsors'],
    ['tone', 'How you sound', 'Coach. Blunt. Short sentences.'],
    ['audience', 'Who it’s for', 'Gym beginners, powerlifters…'],
    ['phrases', 'Things you say a lot', 'Lines and words people know you for'],
    ['opinions', 'Opinions you’d argue about', 'The takes you’d defend in the comments'],
    ['never', 'What you’d never post', 'Topics, words or claims that are off-limits'],
  ];
  const KINDS = { worked: 'What worked', decision: 'Decisions', note: 'Notes' };

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, voice: {}, notes: [] };
  st.voice = st.voice || {};
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  let lmsg = '';
  const changed = () => {
    save();
    if (root) render();
  };

  const filled = () => VOICE.filter(([k]) => String(st.voice[k] || '').trim()).length;

  /** What the nightly content run learned (server-owned). */
  const lessons = () => {
    const v = CM.store.get('lessons', null);
    return v && Array.isArray(v.items) ? v.items : [];
  };
  function pullLessons() {
    if (CM.store.pull) CM.store.pull('lessons').then((v) => v && root && render());
  }
  pullLessons();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pullLessons();
  });
  function dropLesson(id) {
    const v = CM.store.get('lessons', null);
    if (!v) return;
    CM.store.keep('lessons', { ...v, items: v.items.filter((x) => x.id !== id) });
    lmsg = 'Dropped. The content loop won’t use it again.';
    render();
    if (!CM.server) return;
    CM.store.send('lessons', '/api/lessons', { op: 'drop', id }).then((j) => {
      if (j.last && j.lessons) CM.store.keep('lessons', j.lessons);
      if (j.error) lmsg = j.error;
      if (root) render();
    });
  }

  const L = (CM.librarian = {
    voice: () => Object.assign({}, st.voice),
    missing: () => VOICE.filter(([k]) => !String(st.voice[k] || '').trim()).map(([, label]) => label),
    notes: (kind) => st.notes.filter((n) => !kind || n.kind === kind).sort((a, b) => (a.date < b.date ? 1 : -1)),
    addNote(kind, text) {
      text = String(text || '').trim().slice(0, 300);
      if (!text || !KINDS[kind]) return null;
      const n = { id: CM.uid(), kind, text, date: D.today() };
      st.notes.push(n);
      changed();
      return n;
    },
    /** One paragraph other desks (and Jarvis) can read before they write anything for you. */
    brief() {
      const v = st.voice;
      // Trailing full stops are dropped so "Coach. Blunt." doesn't read "Coach. Blunt.." once joined.
      const t = (x) => String(x).trim().replace(/[.\s]+$/, '');
      const bits = [];
      if (v.goal) bits.push(`Goal: ${t(v.goal)}`);
      if (v.tone) bits.push(`Voice: ${t(v.tone)}`);
      if (v.audience) bits.push(`For: ${t(v.audience)}`);
      if (v.never) bits.push(`Never: ${t(v.never)}`);
      return bits.join('. ');
    },
    status() {
      const f = filled();
      const n = st.notes.length;
      return `Voice guide ${f} of ${VOICE.length} · ${n} note${n === 1 ? '' : 's'}`;
    },
  });

  function noteList(kind) {
    const list = L.notes(kind);
    return list.length
      ? list.map((n) => `<li class="w-mail"><div><b>${esc(n.text)}</b><small class="w-src">${esc(D.label(n.date))}</small></div><button class="icon" type="button" data-del="${n.id}" aria-label="Remove">×</button></li>`).join('')
      : '<li class="empty">Nothing yet.</li>';
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    for (const [k] of VOICE) {
      const el = $('lb_' + k);
      if (el && document.activeElement !== el) el.value = st.voice[k] || '';
    }
    const miss = L.missing();
    $('lbMiss').textContent = miss.length ? `Still to fill in: ${miss.join(', ')}.` : 'All filled in.';
    for (const k of Object.keys(KINDS)) $('lbN_' + k).innerHTML = noteList(k);
    const ls = lessons().slice().reverse();
    $('lbLearned').innerHTML = ls.length
      ? ls.map((x) => `<li class="w-mail"><div><b>${esc(x.text)}</b><small class="w-src">${esc([x.evidence, x.date ? D.label(x.date) : ''].filter(Boolean).join(' · '))}</small></div><button class="btn small" type="button" data-undolesson="${esc(x.id)}">Undo</button></li>`).join('')
      : '<li class="empty">Nothing yet. Every night the content loop looks at what you posted and what you changed in its scripts, and writes down what to do differently.</li>';
    $('lbMsg').textContent = msg;
    $('lbLearnMsg').textContent = lmsg;
  }

  function onInput(e) {
    const k = e.target.dataset.voice;
    if (!k) return;
    st.voice[k] = String(e.target.value).slice(0, 600);
    save();
    const miss = L.missing();
    root.querySelector('#lbMiss').textContent = miss.length ? `Still to fill in: ${miss.join(', ')}.` : 'All filled in.';
  }
  function onClick(e) {
    const b = e.target.closest('button');
    if (b && b.dataset.undolesson) return dropLesson(b.dataset.undolesson);
    if (b && b.dataset.del) {
      st.notes = st.notes.filter((n) => n.id !== b.dataset.del);
      changed();
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const n = L.addNote($('lbKind').value, $('lbText').value);
    msg = n ? `Saved under ${KINDS[n.kind]}.` : 'Type something first.';
    if (n) $('lbText').value = '';
    render();
  }

  CM.panels.librarian = {
    eyebrow: 'Librarian · shared memory',
    sub: 'Your voice guide, what worked and the decisions you’ve made, so every desk starts from the same page.',
    status: () => L.status(),
    summary: () => {
      const b = L.brief();
      const miss = L.missing();
      return `Librarian: ${L.status()}.${b ? ` ${b}.` : ''}${miss.length ? ` Still to fill in: ${miss.join(', ')}.` : ''}`;
    },
    mount(el) {
      root = el;
      msg = '';
      lmsg = '';
      pullLessons();
      el.innerHTML = `
      <div class="grid">
        <article class="card s7"><header class="card-h"><h3>Voice guide</h3><span class="fine">saves as you type</span></header>
          <div class="lb-voice">${VOICE.map(([k, label, ph]) => `<label class="field">${esc(label)}<textarea id="lb_${k}" data-voice="${k}" rows="2" maxlength="600" placeholder="${esc(ph)}"></textarea></label>`).join('')}</div>
          <p class="fine mt" id="lbMiss"></p>
        </article>
        <article class="card s5"><header class="card-h"><h3>What it learned</h3><span class="fine">used right away</span></header>
          <ul class="pr-list" id="lbLearned"></ul><p class="fine" id="lbLearnMsg" aria-live="polite"></p></article>
        <article class="card s4"><header class="card-h"><h3>What worked</h3></header><ul class="pr-list" id="lbN_worked"></ul></article>
        <article class="card s4"><header class="card-h"><h3>Decisions</h3></header><ul class="pr-list" id="lbN_decision"></ul></article>
        <article class="card s4"><header class="card-h"><h3>Notes</h3></header><ul class="pr-list" id="lbN_note"></ul></article>
        <article class="card s12"><header class="card-h"><h3>Remember something</h3></header>
          <form class="row" id="lbAdd">
            <label class="field">Kind<select id="lbKind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
            <label class="field" style="flex-basis:320px">What<input id="lbText" maxlength="300" placeholder="Bench takes get the most comments" autocomplete="off"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Save</button>
            <span class="fine" id="lbMsg" aria-live="polite" style="margin:0;align-self:center"></span>
          </form>
        </article>
      </div>`;
      el.addEventListener('input', onInput);
      el.addEventListener('click', onClick);
      el.addEventListener('submit', onSubmit);
      render();
    },
    unmount() {
      if (root) {
        root.removeEventListener('input', onInput);
        root.removeEventListener('click', onClick);
        root.removeEventListener('submit', onSubmit);
      }
      root = null;
    },
  };
})();
