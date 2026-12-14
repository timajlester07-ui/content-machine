/*
 * Coach: a simple daily check-in. Did you train or rest today, and which habits did you hit.
 * Saved in the store under 'coach' (shared by every device through the server).
 * The Studio's Coach desk shows today's check-in inline; this page adds the last 14 days and
 * lets you change the habit list.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const KEY = 'coach';
  const DEFAULT_HABITS = ['Hit protein', 'Sleep 8 hours', 'Mobility or stretching'];
  const uid = () => Math.random().toString(36).slice(2, 9);

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, habits: DEFAULT_HABITS.map((name) => ({ id: uid(), name })), days: {} };
  const save = () => CM.store.set(KEY, st);
  let root = null;

  const dayKey = (d = new Date()) => `${d.getFullYear()}-${CM.fmt.pad(d.getMonth() + 1)}-${CM.fmt.pad(d.getDate())}`;
  const back = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d;
  };
  const day = (k = dayKey()) => st.days[k] || { train: null, done: [], note: '' };
  const put = (k, rec) => {
    // Drop habit ids that no longer exist so counts stay honest.
    rec.done = rec.done.filter((id) => st.habits.some((h) => h.id === id));
    st.days[k] = rec;
    save();
    if (root) render();
  };

  const C = (CM.coach = {
    habits: () => st.habits.slice(),
    today: () => day(),
    setTrain(val) {
      const rec = { ...day() };
      rec.train = rec.train === val ? null : val;
      put(dayKey(), rec);
    },
    toggleHabit(id) {
      const rec = { ...day(), done: day().done.slice() };
      const i = rec.done.indexOf(id);
      if (i >= 0) rec.done.splice(i, 1);
      else rec.done.push(id);
      put(dayKey(), rec);
    },
    setNote(text) {
      put(dayKey(), { ...day(), note: String(text).slice(0, 300) });
    },
    /** Days in a row with a check-in (trained or rest), counting back from today, or from yesterday if today is still open. */
    streak() {
      let n = 0;
      let i = day().train ? 0 : 1;
      while (day(dayKey(back(i))).train) {
        n++;
        i++;
      }
      return n;
    },
    trainedThisWeek: () => [0, 1, 2, 3, 4, 5, 6].filter((i) => day(dayKey(back(i))).train === 'trained').length,
    status() {
      const t = day();
      const hit = t.done.filter((id) => st.habits.some((h) => h.id === id)).length;
      const habits = st.habits.length ? `${hit} of ${st.habits.length} habits` : '';
      if (!t.train) return hit ? `Not checked in · ${habits}` : 'Not checked in today';
      return [t.train === 'trained' ? 'Trained' : 'Rest day', habits].filter(Boolean).join(' · ');
    },
  });

  function render() {
    if (!root) return;
    const t = C.today();
    const $ = (id) => root.querySelector('#' + id);
    $('coTrain').innerHTML = ['trained', 'rest']
      .map((v) => `<button type="button" data-train="${v}" aria-pressed="${t.train === v}">${v === 'trained' ? 'Trained' : 'Rest day'}</button>`)
      .join('');
    $('coHabits').innerHTML = st.habits.length
      ? st.habits.map((h) => `<label class="co-habit"><input type="checkbox" data-habit="${h.id}"${t.done.includes(h.id) ? ' checked' : ''}><span>${esc(h.name)}</span></label>`).join('')
      : '<p class="empty">No habits yet. Add one below.</p>';
    const note = $('coNote');
    if (document.activeElement !== note) note.value = t.note || '';
    const streak = C.streak();
    $('coSum').textContent = `Trained ${C.trainedThisWeek()} of the last 7 days · check-in streak ${streak} day${streak === 1 ? '' : 's'}`;
    $('coDays').innerHTML = Array.from({ length: 14 }, (_, i) => {
      const d = back(13 - i);
      const r = day(dayKey(d));
      const hit = r.done.length;
      const cls = r.train === 'trained' ? 'tr' : r.train === 'rest' ? 'rs' : '';
      return `<div class="co-day ${cls}" title="${esc(r.note || '')}"><span>${d.toLocaleDateString('en-US', { weekday: 'narrow' })}<br>${d.getDate()}</span><b>${r.train === 'trained' ? 'T' : r.train === 'rest' ? 'R' : '·'}</b><small>${st.habits.length ? `${hit}/${st.habits.length}` : ''}</small></div>`;
    }).join('');
    $('coList').innerHTML = st.habits.map((h) => `<li><span>${esc(h.name)}</span><button class="icon" type="button" data-del="${h.id}" aria-label="Remove ${esc(h.name)}">×</button></li>`).join('');
  }

  function onClick(e) {
    const tb = e.target.closest('[data-train]');
    if (tb) return C.setTrain(tb.dataset.train);
    const del = e.target.closest('[data-del]');
    if (del) {
      st.habits = st.habits.filter((h) => h.id !== del.dataset.del);
      save();
      render();
    }
  }
  function onChange(e) {
    const cb = e.target.closest('[data-habit]');
    if (cb) C.toggleHabit(cb.dataset.habit);
    if (e.target.id === 'coNote') C.setNote(e.target.value);
  }
  function onSubmit(e) {
    e.preventDefault();
    const inp = root.querySelector('#coNew');
    const name = inp.value.trim().slice(0, 40);
    if (!name) return;
    st.habits.push({ id: uid(), name });
    save();
    inp.value = '';
    render();
    inp.focus();
  }

  CM.panels.coach = {
    eyebrow: 'Coach · daily check-in',
    sub: 'Did you train or rest today, and which habits did you hit. One tap a day.',
    status: () => C.status(),
    summary: () => `Coach: ${C.status()}. Trained ${C.trainedThisWeek()} of the last 7 days.`,
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s6"><header class="card-h"><h3>Today</h3><span class="fine" id="coSum"></span></header>
          <div class="seg co-seg" id="coTrain" role="group" aria-label="Training today"></div>
          <div class="co-habits" id="coHabits"></div>
          <label class="field mt">Note<input id="coNote" maxlength="300" placeholder="Optional: what you did, how it felt" autocomplete="off"></label>
        </article>
        <article class="card s6"><header class="card-h"><h3>Habits</h3><span class="fine">checked each day</span></header>
          <ul class="co-list" id="coList"></ul>
          <form class="row" id="coAdd"><label class="sr" for="coNew">New habit</label><input id="coNew" class="grow" maxlength="40" placeholder="Add a habit, like 10k steps" autocomplete="off"><button class="btn" type="submit">Add</button></form>
        </article>
        <article class="card s12"><header class="card-h"><h3>Last 14 days</h3><span class="fine">T trained · R rest · habits hit</span></header>
          <div class="co-days" id="coDays"></div>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      render();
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
