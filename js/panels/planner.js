/*
 * Planner: one list for today and the next 7 days, pulled from every desk:
 * work shifts and to-dos you add here, School due dates and study sessions, the Coach check-in,
 * Producer's planned posts, Wallet's bills and Career's follow-ups and interviews. Ticking an item here ticks it on its own desk.
 * Saved in the store under 'planner' (shared by every device through the server).
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'planner';
  const COL = { work: '#f2d06b', todo: '#ece8df', school: '#7aa7ff', coach: '#ffb03b', producer: '#ff4f7b', wallet: '#43d99a', career: '#8fd0a0', deals: '#ffd98f', newsletter: '#9fd3ff' };

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, todos: [], shifts: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  const changed = () => {
    save();
    if (root) render();
  };

  const hm = (t) => {
    const [h, m] = String(t || '').split(':').map(Number);
    if (isNaN(h)) return '';
    const ap = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return m ? `${h12}:${String(m).padStart(2, '0')} ${ap}` : `${h12} ${ap}`;
  };
  const span = (s) => [hm(s.start), hm(s.end)].filter(Boolean).join('–');
  const money = (n) => CM.fmt.usd(n);

  /**
   * Everything on day k, in the order a day runs: work first, then what's due, then the rest.
   * Each item: { key, src, title, sub, done, check } where check is 'desk|kind|id|day' for a checkbox,
   * or open is a page id for items you finish on their own page.
   */
  function itemsOn(k) {
    const out = [];
    for (const s of st.shifts.filter((x) => x.date === k).sort((a, b) => (a.start < b.start ? -1 : 1))) {
      out.push({ key: 'w' + s.id, src: 'work', title: s.what || 'Work', sub: span(s), del: 'shift|' + s.id });
    }
    const S = CM.school;
    if (S) {
      for (const i of S.dueOn(k)) out.push({ key: 's' + i.id, src: 'school', title: `Due: ${i.title}`, sub: [S.className(i.cls), i.kind === 'assignment' ? '' : i.kind].filter(Boolean).join(' · '), done: false, check: `school|done|${i.id}` });
      for (const x of S.studyOn(k)) out.push({ key: 'st' + x.item.id + k, src: 'school', title: `Study: ${x.item.title}`, sub: `session ${x.n} of ${x.of} · ${x.item.kind} ${D.rel(x.item.due)}`, done: S.studied(x.item.id, k), check: `school|study|${x.item.id}|${k}` });
    }
    if (S && S.breakUntil() && k === D.add(S.breakUntil(), -3)) out.push({ key: 'sbrk', src: 'school', title: 'Add your new classes and due dates', sub: `classes start ${D.label(S.breakUntil())}`, open: 'school' });
    const Pr = CM.producer;
    if (Pr) for (const p of Pr.on(k)) out.push({ key: 'p' + p.id, src: 'producer', title: `Post: ${p.title}`, sub: `${p.shots.filter((s) => s.done).length} of ${p.shots.length} shots filmed`, done: false, check: `producer|post|${p.id}` });
    const W = CM.wallet;
    if (W) for (const b of W.billsOn(k)) out.push({ key: 'b' + b.id + k, src: 'wallet', title: `Pay ${b.name}`, sub: `${money(b.amount)} · ${b.kind === 'sub' ? 'subscription' : 'bill'}`, done: false, check: `wallet|bill|${b.id}|${k}` });
    if (CM.deals) for (const d of CM.deals.dueOn(k)) out.push({ key: 'd' + d.id, src: 'deals', title: `Sponsored post: ${d.brand}`, sub: '#ad on screen and in the caption · paid partnership label on', done: false, check: `deals|posted|${d.id}` });
    if (CM.newsletter && CM.newsletter.dueOn(k)) out.push({ key: 'nl' + k, src: 'newsletter', title: 'Send this week’s email', sub: 'drafted in Newsletter', open: 'newsletter' });
    if (CM.career) for (const c of CM.career.plannerOn(k)) out.push(c.id.startsWith('rs-') ? { key: 'c' + c.id, src: 'career', title: c.title, sub: `${c.sub} · tick when done`, done: false, check: `career|step|${c.step}` } : c.id.startsWith('fu-') ? { key: 'c' + c.id, src: 'career', title: c.title, sub: `${c.sub} · tick once you’ve sent it`, done: false, check: `career|followed|${c.job}` } : { key: 'c' + c.id, src: 'career', title: c.title, sub: [c.sub, c.note].filter(Boolean).join(' · '), open: 'career' });
    if (k === D.today() && CM.coach) {
      const t = CM.coach.today();
      out.push({ key: 'coach', src: 'coach', title: t.train ? `Checked in: ${t.train === 'trained' ? 'trained' : 'rest day'}` : 'Check in: trained or rest', sub: CM.coach.status(), done: !!t.train, open: 'coach' });
    }
    for (const t of st.todos.filter((x) => x.date === k)) out.push({ key: 't' + t.id, src: 'todo', title: t.title, sub: '', done: t.done, check: `planner|todo|${t.id}`, del: 'todo|' + t.id });
    return out;
  }

  const P = (CM.planner = {
    itemsOn,
    /** Today's list, plus anything late and undated to-dos. */
    today() {
      const late = [];
      const S = CM.school;
      if (S) for (const i of S.overdue()) late.push({ key: 's' + i.id, src: 'school', title: `Late: ${i.title}`, sub: `${S.className(i.cls) || 'School'} · was due ${D.rel(i.due)}`, done: false, check: `school|done|${i.id}` });
      for (const t of st.todos.filter((x) => !x.done && x.date && x.date < D.today())) late.push({ key: 't' + t.id, src: 'todo', title: t.title, sub: `from ${D.rel(t.date)}`, done: false, check: `planner|todo|${t.id}`, del: 'todo|' + t.id });
      const any = st.todos.filter((x) => !x.date && (!x.done || x.doneOn === D.today())).map((t) => ({ key: 't' + t.id, src: 'todo', title: t.title, sub: 'anytime', done: t.done, check: `planner|todo|${t.id}`, del: 'todo|' + t.id }));
      return [...itemsOn(D.today()), ...late, ...any];
    },
    addTodo(title, date = '') {
      title = String(title || '').trim().slice(0, 100);
      if (!title || (date && !D.valid(date))) return null;
      const t = { id: CM.uid(), title, date: date || '', done: false };
      st.todos.push(t);
      changed();
      return t;
    },
    addShift({ date, start, end, what }) {
      if (!D.valid(date) || !start) return null;
      const s = { id: CM.uid(), date, start, end: end || '', what: String(what || 'Work').trim().slice(0, 40) || 'Work' };
      st.shifts.push(s);
      changed();
      return s;
    },
    shiftsOn: (k) => st.shifts.filter((s) => s.date === k),
    toggleTodo(id) {
      const t = st.todos.find((x) => x.id === id);
      if (!t) return;
      t.done = !t.done;
      t.doneOn = t.done ? D.today() : '';
      changed();
    },
    /** Tick an item by its check string, on whichever desk owns it. */
    check(spec) {
      const [desk, kind, id, k] = String(spec).split('|');
      if (desk === 'planner') return P.toggleTodo(id);
      const mod = CM[desk];
      if (mod && mod.tick) mod.tick(kind, id, k);
      if (root) render();
    },
    tick(kind, id) {
      if (kind === 'todo') P.toggleTodo(id);
    },
    status() {
      const items = P.today();
      const left = items.filter((i) => !i.done).length;
      const work = P.shiftsOn(D.today())[0];
      const parts = [];
      if (work) parts.push(`${work.what} ${span(work)}`);
      parts.push(left ? `${left} thing${left > 1 ? 's' : ''} today` : items.length ? 'All done today' : 'Clear day');
      return parts.join(' · ');
    },
  });

  // Drop finished to-dos and old shifts after 30 days so the record stays small.
  const cutoff = D.add(D.today(), -30);
  const before = st.todos.length + st.shifts.length;
  st.todos = st.todos.filter((t) => !(t.done && (t.doneOn || t.date || '9') < cutoff));
  st.shifts = st.shifts.filter((s) => s.date >= cutoff);
  if (st.todos.length + st.shifts.length !== before) save();

  function itemHTML(i) {
    const box = i.check ? `<input type="checkbox" data-check="${esc(i.check)}"${i.done ? ' checked' : ''}>` : `<i class="pl-dot"></i>`;
    const tail = i.open ? `<button class="btn small" type="button" data-open="${i.open}">Open</button>` : i.del ? `<button class="icon" type="button" data-del="${esc(i.del)}" aria-label="Remove">×</button>` : '';
    return `<li class="sc-it pl-it${i.done ? ' done' : ''}" style="--c:${COL[i.src]}"><label>${box}<span><b>${esc(i.title)}</b>${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</span></label>${tail}</li>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const today = P.today();
    $('plToday').innerHTML = today.length ? today.map(itemHTML).join('') : '<li class="empty">Nothing on today. Add a to-do or a shift.</li>';
    $('plSum').textContent = P.status();
    $('plWeek').innerHTML = Array.from({ length: 6 }, (_, n) => D.add(D.today(), n + 1))
      .map((k) => {
        const its = itemsOn(k);
        return `<div class="pl-day"><h4>${esc(D.label(k))} <small>${D.parse(k).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></h4>${its.length ? `<ul class="sc-list">${its.map(itemHTML).join('')}</ul>` : '<p class="empty">Nothing yet.</p>'}</div>`;
      })
      .join('');
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.open && CM.app) return CM.app.open(b.dataset.open);
    if (b.dataset.del) {
      const [kind, id] = b.dataset.del.split('|');
      if (kind === 'todo') st.todos = st.todos.filter((t) => t.id !== id);
      if (kind === 'shift') st.shifts = st.shifts.filter((s) => s.id !== id);
      changed();
    }
  }
  function onChange(e) {
    const c = e.target.closest('[data-check]');
    if (c) P.check(c.dataset.check);
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    if (e.target.id === 'plAddTodo') {
      if (P.addTodo($('plTodo').value, $('plTodoDate').value)) $('plTodo').value = '';
      return $('plTodo').focus();
    }
    if (e.target.id === 'plAddShift') {
      const s = P.addShift({ date: $('plShiftDate').value, start: $('plStart').value, end: $('plEnd').value, what: $('plWhat').value });
      $('plShiftMsg').textContent = s ? `Added ${s.what.toLowerCase()} ${D.rel(s.date)}, ${span(s)}.` : 'Needs a day and a start time.';
      if (s) $('plShiftDate').value = D.add(s.date, 1);
    }
  }

  CM.panels.planner = {
    eyebrow: 'Planner · today and this week',
    sub: 'One list from every desk: work shifts, school, training check-in, posts and bills, plus your own to-dos. Tick things off here or on their own desk.',
    status: () => P.status(),
    summary: () => {
      const items = P.today().filter((i) => !i.done);
      return `Planner: ${P.status()}.${items.length ? ` Today: ${items.slice(0, 5).map((i) => i.title).join('; ')}.` : ''}`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s6"><header class="card-h"><h3>Today</h3><span class="fine" id="plSum"></span></header>
          <ul class="sc-list" id="plToday"></ul>
          <form class="row" id="plAddTodo"><label class="field" style="flex-basis:200px">To-do<input id="plTodo" maxlength="100" placeholder="Email coach about meet entry" autocomplete="off"></label><label class="field">Day (blank = anytime)<input id="plTodoDate" type="date"></label><button class="btn" type="submit" style="align-self:flex-end">Add</button></form>
        </article>
        <article class="card s6"><header class="card-h"><h3>Work shifts</h3><span class="fine">type them in from your schedule</span></header>
          <form class="row tight" id="plAddShift">
            <label class="field">Day<input id="plShiftDate" type="date" value="${D.today()}"></label>
            <label class="field" style="flex-basis:90px">Start<input id="plStart" type="time" value="16:00"></label>
            <label class="field" style="flex-basis:90px">End<input id="plEnd" type="time" value="21:00"></label>
            <label class="field" style="flex-basis:110px">What<input id="plWhat" maxlength="40" value="Work" autocomplete="off"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
          <p class="fine" id="plShiftMsg" aria-live="polite"></p>
          <p class="fine">Shifts show up in Today and the week below. After adding one, the day moves forward so a whole week goes in fast.</p>
        </article>
        <article class="card s12"><header class="card-h"><h3>Next 6 days</h3></header><div class="pl-week" id="plWeek"></div></article>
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
