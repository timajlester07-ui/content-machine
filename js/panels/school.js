/*
 * School: classes, assignments, quizzes and exams, and a study plan worked back from each test.
 * You type the dates in once (from the syllabus or the class portal). It helps you study and
 * keep track; it never writes graded work.
 * Saved in the store under 'school' (shared by every device through the server).
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'school';
  const KINDS = { assignment: 'Assignment', quiz: 'Quiz', exam: 'Exam', project: 'Project' };
  // Study sessions before a test, in days before it: exams get three, quizzes one, projects two check-ins.
  const PLAN = { exam: [5, 3, 1], quiz: [1], project: [7, 3] };

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, classes: [], items: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;

  const cls = (id) => st.classes.find((c) => c.id === id) || { name: '' };
  const open = () => st.items.filter((i) => !i.done);
  const byDue = (a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0);
  const changed = () => {
    save();
    if (root) render();
  };

  /** Study sessions for one test: [{ item, day, n, of }], only days from the item's creation on. */
  function sessions(item) {
    const back = PLAN[item.kind];
    if (!back || item.done || !D.valid(item.due)) return [];
    const days = back.map((b) => D.add(item.due, -b)).filter((k) => k >= (item.added || '0000'));
    return days.map((day, i) => ({ item, day, n: i + 1, of: days.length }));
  }

  const S = (CM.school = {
    /** Semester break: 'YYYY-MM-DD' the next term starts, or ''. */
    breakUntil: () => (st.breakUntil && st.breakUntil > D.today() ? st.breakUntil : ''),
    setBreak(k) {
      st.breakUntil = D.valid(k) ? k : '';
      changed();
    },
    classes: () => st.classes.slice(),
    items: () => st.items.slice(),
    className: (id) => cls(id).name,
    overdue: () => open().filter((i) => i.due < D.today()).sort(byDue),
    /** Not done and due from today to `days` ahead, soonest first. */
    upcoming: (days = 14) => open().filter((i) => i.due >= D.today() && D.diff(D.today(), i.due) <= days).sort(byDue),
    dueOn: (k) => open().filter((i) => i.due === k),
    studyOn: (k) => open().flatMap(sessions).filter((s) => s.day === k),
    studied: (id, k) => !!(st.items.find((i) => i.id === id) || { studied: [] }).studied.includes(k),
    toggleDone(id) {
      const it = st.items.find((i) => i.id === id);
      if (it) it.done = !it.done;
      changed();
    },
    toggleStudied(id, k) {
      const it = st.items.find((i) => i.id === id);
      if (!it) return;
      it.studied = it.studied || [];
      const at = it.studied.indexOf(k);
      if (at >= 0) it.studied.splice(at, 1);
      else it.studied.push(k);
      changed();
    },
    /** Studio checkboxes: tick('done', id) or tick('study', id, day). */
    tick(kind, id, k) {
      if (kind === 'done') S.toggleDone(id);
      if (kind === 'study') S.toggleStudied(id, k);
    },
    addClass(name) {
      name = String(name || '').trim().slice(0, 40);
      if (!name) return null;
      const c = { id: CM.uid(), name };
      st.classes.push(c);
      changed();
      return c;
    },
    addItem({ cls: c, title, kind, due }) {
      title = String(title || '').trim().slice(0, 80);
      if (!title || !D.valid(due) || !KINDS[kind]) return null;
      const it = { id: CM.uid(), cls: c || '', title, kind, due, done: false, studied: [], added: D.today() };
      st.items.push(it);
      changed();
      return it;
    },
    label: (i) => `${cls(i.cls).name ? cls(i.cls).name + ' ' : ''}${i.kind === 'assignment' ? '' : KINDS[i.kind].toLowerCase() + ': '}${i.title}`,
    status() {
      const brk = S.breakUntil();
      if (brk && !S.upcoming(6).length && !S.overdue().length) return `On break · classes start ${D.label(brk)}`;
      if (!st.classes.length && !st.items.length) return 'Add your classes';
      const late = S.overdue().length;
      const week = S.upcoming(6);
      const test = week.find((i) => i.kind === 'exam' || i.kind === 'quiz');
      const parts = [];
      if (late) parts.push(`${late} overdue`);
      if (test) parts.push(`${KINDS[test.kind]} ${D.rel(test.due)}`);
      if (week.length) parts.push(`${week.length} due this week`);
      return parts.length ? parts.join(' · ') : 'Nothing due this week';
    },
  });

  const row = (i) => {
    const late = !i.done && i.due < D.today();
    return `<li class="sc-it${i.done ? ' done' : ''}"><label><input type="checkbox" data-done="${i.id}"${i.done ? ' checked' : ''}><span><b>${esc(i.title)}</b><small>${esc([cls(i.cls).name, KINDS[i.kind]].filter(Boolean).join(' · '))}</small></span></label><span class="sc-due${late ? ' late' : ''}">${esc(D.label(i.due))}</span><button class="icon" type="button" data-del-item="${i.id}" aria-label="Delete ${esc(i.title)}">×</button></li>`;
  };

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const late = S.overdue();
    const soon = open().filter((i) => i.due >= D.today()).sort(byDue);
    const done = st.items.filter((i) => i.done).sort(byDue).reverse().slice(0, 8);
    $('scList').innerHTML =
      (late.length ? `<li class="sc-h">Overdue</li>${late.map(row).join('')}` : '') +
      (soon.length ? `<li class="sc-h">Coming up</li>${soon.map(row).join('')}` : '') +
      (!late.length && !soon.length ? '<li class="empty">Nothing due. Add assignments and tests below.</li>' : '') +
      (done.length ? `<li class="sc-h">Done</li>${done.map(row).join('')}` : '');
    const plan = [];
    for (let n = 0; n < 7; n++) {
      const k = D.add(D.today(), n);
      for (const s of S.studyOn(k)) plan.push(s);
    }
    $('scPlan').innerHTML = plan.length
      ? plan
          .map((s) => `<li class="sc-it${S.studied(s.item.id, s.day) ? ' done' : ''}"><label><input type="checkbox" data-study="${s.item.id}|${s.day}"${S.studied(s.item.id, s.day) ? ' checked' : ''}><span><b>Study: ${esc(s.item.title)}</b><small>${esc([cls(s.item.cls).name, `session ${s.n} of ${s.of}`, `${KINDS[s.item.kind]} ${D.label(s.item.due)}`].filter(Boolean).join(' · '))}</small></span></label><span class="sc-due">${esc(D.label(s.day))}</span></li>`)
          .join('')
      : '<li class="empty">No study sessions this week. Add an exam or quiz and Jarvis plans sessions back from it: 5, 3 and 1 days before an exam, the day before a quiz.</li>';
    $('scClasses').innerHTML = st.classes.length
      ? st.classes.map((c) => `<li><span>${esc(c.name)}</span><span class="fine">${open().filter((i) => i.cls === c.id).length} open</span><button class="icon" type="button" data-del-class="${c.id}" aria-label="Remove ${esc(c.name)}">×</button></li>`).join('')
      : '<li class="empty">No classes yet. Add each class once.</li>';
    const sel = $('scCls');
    const keep = sel.value;
    sel.innerHTML = `<option value="">No class</option>${st.classes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}`;
    if (st.classes.some((c) => c.id === keep)) sel.value = keep;
    $('scSum').textContent = S.status();
    if (document.activeElement !== $('scBreak')) $('scBreak').value = S.breakUntil();
    $('scBreakClear').hidden = !S.breakUntil();
  }

  function onClick(e) {
    if (e.target.closest('#scBreakClear')) return S.setBreak('');
    const di = e.target.closest('[data-del-item]');
    if (di) {
      st.items = st.items.filter((i) => i.id !== di.dataset.delItem);
      return changed();
    }
    const dc = e.target.closest('[data-del-class]');
    if (dc) {
      const id = dc.dataset.delClass;
      const n = st.items.filter((i) => i.cls === id && !i.done).length;
      if (n && !confirm(`Remove this class? Its ${n} open item${n > 1 ? 's' : ''} stay, without a class.`)) return;
      st.classes = st.classes.filter((c) => c.id !== id);
      st.items.forEach((i) => i.cls === id && (i.cls = ''));
      changed();
    }
  }
  function onChange(e) {
    const d = e.target.closest('[data-done]');
    if (d) return S.toggleDone(d.dataset.done);
    const s = e.target.closest('[data-study]');
    if (s) {
      const [id, k] = s.dataset.study.split('|');
      S.toggleStudied(id, k);
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    if (e.target.id === 'scBreakForm') return S.setBreak($('scBreak').value);
    if (e.target.id === 'scClassForm') {
      if (S.addClass($('scClassName').value)) $('scClassName').value = '';
      return $('scClassName').focus();
    }
    if (e.target.id === 'scAdd') {
      const it = S.addItem({ cls: $('scCls').value, title: $('scTitle').value, kind: $('scKind').value, due: $('scDue').value });
      const msg = $('scMsg');
      if (!it) {
        msg.textContent = 'Needs a name and a due date.';
        return;
      }
      msg.textContent = `Added ${KINDS[it.kind].toLowerCase()} due ${D.label(it.due)}.${PLAN[it.kind] ? ` ${sessions(it).length} study session${sessions(it).length === 1 ? '' : 's'} planned.` : ''}`;
      $('scTitle').value = '';
      $('scTitle').focus();
    }
  }

  CM.panels.school = {
    eyebrow: 'School · classes and due dates',
    sub: 'Every assignment, quiz and exam in one list, with study time planned back from each test. It helps you study; it won’t write graded work.',
    status: () => S.status(),
    summary: () => {
      const late = S.overdue().length;
      const week = S.upcoming(6);
      return `School: ${week.length} due in the next 7 days${late ? `, ${late} overdue` : ''}.${week[0] ? ` Next: ${S.label(week[0])}, ${D.rel(week[0].due)}.` : ''}`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s7"><header class="card-h"><h3>Due</h3><span class="fine" id="scSum"></span></header>
          <ul class="sc-list" id="scList"></ul>
          <form class="row" id="scAdd">
            <label class="field">Class<select id="scCls"></select></label>
            <label class="field">Type<select id="scKind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
            <label class="field" style="flex-basis:200px">Name<input id="scTitle" maxlength="80" placeholder="Chapter 4 problems" autocomplete="off"></label>
            <label class="field">Due<input id="scDue" type="date" value="${D.add(D.today(), 7)}"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
          <p class="fine" id="scMsg" aria-live="polite"></p>
        </article>
        <article class="card s5"><header class="card-h"><h3>Study plan · next 7 days</h3></header>
          <ul class="sc-list" id="scPlan"></ul>
        </article>
        <article class="card s5"><header class="card-h"><h3>Classes</h3></header>
          <form class="row tight" id="scBreakForm" style="margin-bottom:12px"><label class="field">On break until (first day of classes)<input id="scBreak" type="date"></label><button class="btn" type="submit" style="align-self:flex-end">Set</button><button class="btn" type="button" id="scBreakClear" style="align-self:flex-end">Not on break</button></form>
          <ul class="co-list" id="scClasses"></ul>
          <form class="row" id="scClassForm"><label class="sr" for="scClassName">New class</label><input id="scClassName" class="grow" maxlength="40" placeholder="Add a class, like Biology 101" autocomplete="off"><button class="btn" type="submit">Add</button></form>
        </article>
        <article class="card s7"><header class="card-h"><h3>How it works</h3></header>
          <ul class="cardlist">
            <li>Type each class once, then every date from the syllabus or class portal. It takes ten minutes at the start of a term.</li>
            <li>Exams get study sessions 5, 3 and 1 days before, quizzes the day before, projects a week and 3 days before. They show up in Planner.</li>
            <li>Tick things off here or from the School desk in the Studio.</li>
          </ul>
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
