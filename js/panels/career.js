/*
 * Career: job and internship matches, applications he proofreads and approves, and a tracker that moves
 * itself from his email. A daily Career check (a scheduled Claude task) finds matches and writes the
 * applications; nothing is sent until he taps Approve, and Claude in Chrome applies only on company sites
 * from the apply page (/career/apply/<id>). On LinkedIn, Indeed and Handshake he taps Submit himself.
 * The server keeps the record under 'career': the page sends one change at a time to POST /api/career and
 * takes the copy it sends back. The rules are js/career-rules.js, shared with the server.
 * Job text comes from postings and is shown as text, never as markup.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const R = CM.careerRules;
  const KEY = 'career';
  const KIND = { intern: 'Internship', parttime: 'Part-time', fulltime: 'Full-time' };
  const SOURCE = { linkedin: 'LinkedIn', indeed: 'Indeed', handshake: 'Handshake', company: 'company site', web: 'the web' };
  const APPLY = { company: 'Company site', linkedin: 'LinkedIn Easy Apply', indeed: 'Indeed Apply', handshake: 'Handshake' };
  const STATUS = { applied: 'Applied', interview: 'Interview', offer: 'Offer', no: 'Not moving forward' };
  const MAIL = { applied: 'Application received', interview: 'Interview', rejected: 'Not moving forward', offer: 'Offer' };
  const ANSWERS = [
    ['authorized', 'Are you legally authorized to work in the US?', 'Yes'],
    ['sponsorship', 'Will you now or later need visa sponsorship?', 'No'],
    ['startIntern', 'Earliest start for an internship', 'May 2027'],
    ['startPart', 'Earliest start for part-time work', 'Now'],
    ['startFull', 'Earliest start for full-time work', 'Now'],
    ['hours', 'Hours a week you can work during school', '20 to 25'],
    ['relocate', 'Willing to relocate?', 'No'],
    ['howHeard', 'How did you hear about the job? (usual answer)', 'Company website'],
    ['selfId', 'Voluntary self-ID (gender, race, veteran, disability)', ''],
  ];

  const okState = (v) => v && v.v === 1 && Array.isArray(v.jobs);
  let st = R.migrate(CM.store.get(KEY, null));
  let root = null;
  let msg = '';
  let note = '';
  let unwatch = null;
  const redraw = () => root && render();
  const newId = () => {
    let s = '';
    while (s.length < 10) s += Math.random().toString(36).slice(2);
    return s.slice(0, 10);
  };

  /** Show a change now, then send it; the server's copy replaces ours once no other change is on its way. */
  function change(body) {
    body = Object.assign({}, body);
    if (/\.add$/.test(body.op) && !body.id) body.id = newId();
    const r = R.op(st, body, D.today(), newId);
    if (!r.ok) {
      msg = r.error || 'That didn’t work.';
      redraw();
      return r;
    }
    msg = '';
    CM.store.keep(KEY, st);
    redraw();
    if (CM.server) {
      CM.store.send(KEY, '/api/career', body).then((j) => {
        if (j.last && okState(j.career)) take(j.career);
        if (!j.ok) msg = j.error || 'Couldn’t save that change.';
        redraw();
      });
    }
    return r;
  }
  function take(v) {
    st = R.migrate(v);
    CM.store.keep(KEY, st);
  }
  function pull() {
    if (CM.store.pull) {
      CM.store.pull(KEY).then((v) => {
        if (!okState(v)) return;
        take(v);
        redraw();
      });
    }
    if (CM.inbox) CM.inbox.refresh();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && root) pull();
  });

  const jobById = (id) => st.jobs.find((j) => j.id === id);
  const counts = () => R.counts(st, D.today());
  const of = (s) => st.jobs.filter((j) => j.status === s);
  const link = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const mail = (kind) => (CM.inbox ? (kind === 'logged' ? (CM.inbox.logged ? CM.inbox.logged('career') : []) : CM.inbox.items('career')) : []);
  const mgrUrl = (org) => 'https://www.linkedin.com/search/results/people/?keywords=' + encodeURIComponent(`${org} finance manager OR controller OR recruiter`);
  // Only the apply page's address: the posting's title and company come from job sites, so they stay on that page as
  // information and never become part of what he pastes to Claude as his own words.
  const applyText = (j) => `Open ${location.origin}/career/apply/${j.id} and follow it to apply for the job it shows.`;
  function practiceText(j) {
    const p = j.prep || {};
    const qs = (p.questions || []).map((x, i) => `${i + 1}. ${x.q}`).join('\n');
    return `Run a mock interview with me for the ${j.title} job at ${j.org}. Ask one question at a time, wait for my answer, then tell me what was strong and what to tighten before the next question.${qs ? `\n\nStart with these:\n${qs}` : ''}${p.ask && p.ask.length ? `\n\nAt the end, check my questions for them: ${p.ask.join(' / ')}` : ''}\n\nFinish with how I come across overall.`;
  }

  function copy(text, done, then) {
    const ok = () => {
      note = done;
      msg = '';
      redraw();
      if (then) then();
    };
    const fallback = () => {
      const t = document.createElement('textarea');
      t.value = text;
      t.setAttribute('readonly', '');
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      let worked = false;
      try {
        worked = document.execCommand('copy');
      } catch (e) {
        worked = false;
      }
      t.remove();
      if (worked) ok();
      else {
        msg = 'Couldn’t copy. Select the text and copy it yourself.';
        redraw();
        if (then) then();
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fallback);
    else fallback();
  }

  /** Undo one tracker move the email check made. The server reverses it unless he moved the job since. */
  function undoMail(id) {
    const it = mail('logged').find((i) => i.id === id);
    if (!it || it.status !== 'auto' || !CM.server) return;
    it.status = 'undone';
    redraw();
    CM.store.send(KEY, '/api/career', { op: 'email.undo', id }).then((j) => {
      if (j.last && okState(j.career)) take(j.career);
      if (!j.ok) {
        it.status = 'auto';
        msg = j.error || 'Couldn’t undo that.';
      } else if (j.gone) note = 'Marked undone. You moved that job since, so it stays where you put it.';
      redraw();
    });
  }

  const C = (CM.career = {
    counts,
    jobs: () => st.jobs.slice(),
    plannerOn: (day) => R.plannerOn(st, day, D.today()),
    /** Planner's tick: a follow-up sent. */
    tick(kind, id) {
      if (kind === 'followed' && jobById(id)) change({ op: 'job.followed', id });
      if (kind === 'step' && st.roadmap.steps.some((x) => x.id === id)) change({ op: 'step.done', id, done: true });
    },
    status() {
      const k = counts();
      const parts = [];
      if (k.proofread) parts.push(`${k.proofread} to proofread`);
      if (k.approved) parts.push(`${k.approved} to send`);
      if (k.followDue.length) parts.push(`${plural(k.followDue.length, 'follow-up')} due`);
      if (k.interviews.length) parts.push(plural(k.interviews.length, 'interview'));
      if (!parts.length) parts.push(k.matches ? plural(k.matches, 'match', 'matches') : 'No matches yet');
      return parts.join(' · ');
    },
  });

  /* ---------- pieces ---------- */
  function factsLine(j) {
    return [j.org, j.place || (j.where === 'remote' ? 'Remote' : ''), KIND[j.kind], j.pay, j.deadline ? `apply by ${D.label(j.deadline)}` : '', j.source ? `from ${SOURCE[j.source] || j.source}` : '', j.score != null ? `score ${j.score}` : ''].filter(Boolean).join(' · ');
  }
  const posting = (j, label = 'Open posting') => (link(j.url) ? `<a class="btn small" href="${esc(link(j.url))}" target="_blank" rel="noopener noreferrer">${label}</a>` : '');
  /** His tailored résumé, named the way the saved PDF will be, and the place to apply, side by side. */
  const pdfAndApply = (j) =>
    `<a class="btn small" data-pdf href="/career/resume/${esc(j.id)}" target="_blank" rel="noopener">Résumé PDF: ${esc(R.pdfName(st, j))}</a>` +
    (link(j.url) ? `<a class="btn primary small" data-apply-link href="${esc(link(j.url))}" target="_blank" rel="noopener noreferrer">Apply</a>` : '');
  const whyLine = (j) =>
    (j.why && j.why.length ? `<p class="fine">Why it fits: ${esc(j.why.join('; '))}</p>` : '') + (j.gaps && j.gaps.length ? `<p class="fine">Gaps: ${esc(j.gaps.join('; '))}</p>` : '');
  const msgFields = (k, label, m) => {
    const v = Object.assign({ subject: '', body: '' }, m || {});
    return `<div class="cr-msg"><h4 class="w-h4">${label}</h4><label class="field">Subject<input data-pack-msg="${k}.subject" maxlength="120" value="${esc(v.subject)}"></label><label class="field">Message<textarea data-pack-msg="${k}.body" rows="4" maxlength="600">${esc(v.body)}</textarea></label></div>`;
  };

  function readyHTML(j) {
    const p = j.pack;
    const on = new Set(p.bullets || []);
    const edits = p.edits || {};
    const bullets = st.experience
      .map(
        (e) =>
          `<div class="cr-exp"><b>${esc(e.title)} · ${esc(e.org)}</b>${e.bullets
            .map(
              (b) =>
                `<div class="cr-b"><label class="cr-bul"><input type="checkbox" data-bul="${esc(b.id)}"${on.has(b.id) ? ' checked' : ''}><span>${esc(b.text)}</span></label>${
                  on.has(b.id) ? `<input class="cr-reword" data-reword="${esc(b.id)}" maxlength="300" value="${esc(edits[b.id] || '')}" placeholder="Reword for this job (optional)" aria-label="Reword for this job">` : ''
                }</div>`
            )
            .join('')}</div>`
      )
      .join('');
    const skills = (p.skills || []).map((id) => (st.skills.find((s) => s.id === id) || {}).text).filter(Boolean);
    const answers = (p.answers || []).map((a, i) => `<label class="field">${esc(a.q)}<textarea data-pack-ans="${i}" rows="3" maxlength="1200">${esc(a.a)}</textarea></label>`).join('');
    return `<div class="cr-job" data-job="${esc(j.id)}">
      <div class="cr-top"><div><b class="cr-t">${esc(j.title)}</b><small>${esc(factsLine(j))}</small></div>${posting(j)}</div>
      ${whyLine(j)}
      <label class="field">Summary at the top of the résumé<textarea data-pack="summary" rows="3" maxlength="300">${esc(p.summary || '')}</textarea></label>
      <h4 class="w-h4">Résumé bullets · ${on.size} picked from your master file</h4>
      ${bullets}
      <p class="fine">Skills: ${esc(skills.join(', ') || 'none picked')}${p.coursework && p.coursework.length ? ` · Coursework: ${esc(p.coursework.join(', '))}` : ''}</p>
      ${answers ? `<h4 class="w-h4">This job’s questions</h4>${answers}` : ''}
      ${msgFields('note', 'Note to the hiring manager', p.note)}
      ${msgFields('followUp', 'Follow-up, 5 days after you apply', p.followUp)}
      <div class="row">
        <label class="field cr-on">Apply button leads to<select data-apply-on>${Object.entries(APPLY).map(([k, v]) => `<option value="${k}"${j.applyOn === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      <div class="row">${pdfAndApply(j)}<button class="btn small" type="button" data-applied="${esc(j.id)}">I applied</button></div>
      <div class="row">
        <a class="btn small" data-mgr href="${esc(mgrUrl(j.org))}" target="_blank" rel="noopener noreferrer">Find the hiring manager</a>
        <button class="btn small" type="button" data-approve="${esc(j.id)}">Approve</button>
        <button class="btn small" type="button" data-skip="${esc(j.id)}">Skip</button>
        <button class="btn small" type="button" data-never="${esc(j.id)}">Never this company</button>
      </div>
    </div>`;
  }

  function approvedHTML(j) {
    const company = j.applyOn === 'company';
    const answers = (j.pack && j.pack.answers) || [];
    const how = company
      ? `<p class="fine">Apply with Claude copies one line and opens the posting. Paste the line into Claude in Chrome: it fills the company’s form from your apply page, submits, and marks it applied here.</p>
         <div class="row">${pdfAndApply(j)}</div>
         <div class="row"><button class="btn small" type="button" data-claude="${esc(j.id)}">Apply with Claude</button><button class="btn small" type="button" data-applied="${esc(j.id)}">I applied</button><button class="btn small" type="button" data-edit="${esc(j.id)}">Edit</button></div>`
      : `<p class="fine">This one is ${esc(APPLY[j.applyOn] || 'another site')}: tap Submit yourself. Save the PDF, then copy each answer in.</p>
         ${answers.map((a, i) => `<div class="cr-copy"><div><b>${esc(a.q)}</b><small>${esc(a.a)}</small></div><button class="btn small" type="button" data-copy-ans="${esc(j.id)}|${i}">Copy</button></div>`).join('')}
         <div class="row">${pdfAndApply(j)}<button class="btn small" type="button" data-applied="${esc(j.id)}">I applied</button><button class="btn small" type="button" data-edit="${esc(j.id)}">Edit</button></div>`;
    return `<div class="cr-job" data-job="${esc(j.id)}"><div class="cr-top"><div><b class="cr-t">${esc(j.title)}</b><small>${esc(factsLine(j))}</small></div>${company ? posting(j) : ''}</div>${how}</div>`;
  }

  /* ---------- the Roadmap card ---------- */
  const WHERE = { city: 'In your city', move: 'Means moving', either: 'City or moving' };
  const FIELD = { name: 'name', summary: 'summary', hours: 'hours', where: 'where', needs: 'what it takes', tags: 'tags', asOf: 'as-of date', text: 'wording', by: 'due date', paths: 'paths', link: 'link', sources: 'sources' };
  const PAY = { early: 'early pay', year10: 'year-10 pay' };
  const rmPath = (id) => st.roadmap.paths.find((p) => p.id === id);
  const pathNames = (ids) => (ids || []).map((id) => (rmPath(id) || {}).name).filter(Boolean);
  /** 'Sep 2027' for a month, 'Sep 3' style for a day. */
  function byLabel(by) {
    by = String(by || '');
    if (by.length === 7) return new Date(+by.slice(0, 4), +by.slice(5, 7) - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    return by ? D.label(by) : '';
  }
  /** A plain date, 'Dec 20, 2026', for a fact that was true on that day ('Today' would go stale). */
  const plainDay = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'an unknown date');
  const srcLinks = (list) =>
    (list || [])
      .filter((x) => link(x.url))
      .map((x) => `<a href="${esc(link(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.label || 'Source')}</a>`)
      .join(' · ');
  function sayVal(k, v) {
    if (k === 'sources') return (Array.isArray(v) ? v : []).map((x) => (x && x.label) || '').filter(Boolean).join(', ') || 'new sources';
    if (k === 'by') return byLabel(v);
    if (k === 'paths') return pathNames(Array.isArray(v) ? v : []).join(', ') || 'any path';
    return Array.isArray(v) ? v.join(', ') : String(v == null ? '' : v);
  }
  /** A suggested change in plain words. */
  function sayChange(ch) {
    if (ch.op === 'path.add') return `Add the path “${ch.name || ''}”`;
    if (ch.op === 'step.add') return `Add a step: “${ch.text || ''}” by ${byLabel(ch.by)}`;
    const isPath = ch.op === 'path.set';
    const target = isPath ? (rmPath(ch.id) || {}).name : (st.roadmap.steps.find((x) => x.id === ch.id) || {}).text;
    const parts = [];
    for (const [k, v] of Object.entries(ch)) {
      if (k === 'op' || k === 'id') continue;
      if (k === 'pay' && v && typeof v === 'object') for (const [pk, pv] of Object.entries(v)) parts.push(`${PAY[pk] || pk}: “${pv}”`);
      else parts.push(`${FIELD[k] || k}: “${sayVal(k, v)}”`);
    }
    return `Change ${isPath ? '' : 'the step '}${target ? `“${target}”` : 'something you no longer have'}: ${parts.join(', ') || 'nothing'}`;
  }
  function pathHTML(p) {
    const pay = [p.pay.early && `Early: ${p.pay.early}`, p.pay.year10 && `Year 10: ${p.pay.year10}`].filter(Boolean).join(' · ');
    const facts = [pay, p.hours && `Hours: ${p.hours}`, WHERE[p.where]].filter(Boolean).join(' · ');
    const srcs = srcLinks(p.sources);
    return `<li class="w-mail" data-path="${esc(p.id)}"><div><b>${esc(p.name)}</b>${p.summary ? `<small>${esc(p.summary)}</small>` : ''}${facts ? `<small>${esc(facts)}</small>` : ''}${p.needs.length ? `<small>It takes: ${esc(p.needs.join('; '))}</small>` : ''}${srcs || p.asOf ? `<small>${srcs ? `${srcs} · ` : ''}as of ${esc(plainDay(p.asOf))}</small>` : ''}</div>
      <div class="row tight"><button class="btn small${p.star ? ' primary' : ''}" type="button" data-star="${esc(p.id)}" aria-pressed="${p.star ? 'true' : 'false'}">${p.star ? '★ On your roadmap' : '☆ Add to my roadmap'}</button></div></li>`;
  }
  function stepHTML(s, withBy) {
    const names = pathNames(s.paths).join(', ');
    const sub = [withBy ? byLabel(s.by) : '', names, s.done ? `done ${D.rel(s.done)}` : ''].filter(Boolean).join(' · ');
    const lk = link(s.link) ? ` <a href="${esc(link(s.link))}" target="_blank" rel="noopener noreferrer">link</a>` : '';
    return `<li class="w-mail" data-step="${esc(s.id)}"><div><label><input type="checkbox" data-step-done="${esc(s.id)}"${s.done ? ' checked' : ''}> ${esc(s.text)}</label>${lk}${sub ? `<small>${esc(sub)}</small>` : ''}${s.note ? `<small>${esc(s.note)}</small>` : ''}</div>
      <div class="row tight"><button class="icon" type="button" data-step-del="${esc(s.id)}" aria-label="Remove this step">×</button></div></li>`;
  }
  function sugHTML(x) {
    const src = srcLinks([{ label: 'Source', url: x.source }]);
    return `<li class="w-mail" data-sug="${esc(x.id)}"><div><b>${esc(sayChange(x.change))}</b><small>${esc(x.why)}</small>${src ? `<small>${src}</small>` : ''}</div>
      <div class="row tight"><button class="btn small primary" type="button" data-sug-accept="${esc(x.id)}">Accept</button><button class="btn small" type="button" data-sug-dismiss="${esc(x.id)}">Dismiss</button></div></li>`;
  }
  function roadmapBodyHTML() {
    const rm = st.roadmap;
    const steps = rm.steps.slice().sort((a, b) => (a.by < b.by ? -1 : a.by > b.by ? 1 : a.text.localeCompare(b.text)));
    const months = [...new Set(steps.map((x) => x.by.slice(0, 7)))];
    return `<label class="field">What you want in a job, in your words<input data-rm="pref" maxlength="200" value="${esc(rm.pref)}" placeholder="e.g. good pay, hours that leave time for training"></label>
      <h4 class="w-h4">Paths</h4>
      <ul class="sc-list">${rm.paths.map(pathHTML).join('') || '<li class="empty">No paths yet. The next Career review researches some from public sources; tap the star on the ones you want.</li>'}</ul>
      <p class="fine">Pay and hours are typical ranges from the sources shown, not promises.</p>
      <h4 class="w-h4">Steps</h4>
      ${months.map((m) => `<h5 class="fine">${esc(byLabel(m))}</h5><ul class="sc-list">${steps.filter((x) => x.by.slice(0, 7) === m).map((x) => stepHTML(x, false)).join('')}</ul>`).join('') || '<p class="fine">No steps yet.</p>'}
      <form class="row tight cr-form" id="crStepForm"><input class="grow" id="crStepText" maxlength="160" placeholder="Add a step" aria-label="New step"><input id="crStepBy" type="month" placeholder="2027-09" aria-label="Month"><select id="crStepPath" aria-label="Path"><option value="">Any path</option>${rm.paths.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select><button class="btn small" type="submit">Add</button></form>
      ${rm.suggestions.length ? `<h4 class="w-h4">Suggestions to review</h4><p class="fine">The monthly check proposes these from public sources. Nothing changes until you tap Accept.</p><ul class="sc-list">${rm.suggestions.map(sugHTML).join('')}</ul>` : ''}`;
  }
  function renderRoadmap($, k) {
    const rm = st.roadmap;
    const due = R.dueSteps(st, D.today());
    const reviewed = rm.reviewed ? `reviewed ${D.rel(rm.reviewed)}` : rm.paths.length ? 'not reviewed yet' : '';
    $('crRmHead').textContent = [due.length ? `${plural(due.length, 'step')} due` : 'nothing due', reviewed].filter(Boolean).join(' · ');
    const goal = $('crRmGoal');
    if (document.activeElement !== goal) goal.value = rm.goal;
    setHTML($('crRmNext'), due.length ? due.slice(0, 3).map((x) => stepHTML(x, true)).join('') + (due.length > 3 ? `<li class="empty">And ${due.length - 3} more in the steps below.</li>` : '') : '<li class="empty">No roadmap steps due. Add some below, or star a path.</li>', true);
    setHTML($('crRmBody'), roadmapBodyHTML(), true);
  }
  const tagChip = (j) => {
    const t = R.tagged(st, j);
    return t.length ? `<span class="tag">On your roadmap: ${esc(t.map((p) => p.name).join(', '))}</span>` : '';
  };

  function matchHTML(j) {
    return `<li class="w-mail" data-job="${esc(j.id)}"><div><b>${esc(j.title)}</b><small>${esc(factsLine(j))}</small>${tagChip(j)}${j.why && j.why.length ? `<small>${esc(j.why.join('; '))}</small>` : ''}</div>
      <div class="row tight">${j.want ? '<span class="tag">Asked: the next check writes it</span>' : `<button class="btn small primary" type="button" data-want="${esc(j.id)}">Write the application</button>`}${posting(j, 'Posting')}<button class="btn small" type="button" data-skip="${esc(j.id)}">Skip</button><button class="btn small" type="button" data-never="${esc(j.id)}">Never this company</button></div></li>`;
  }

  const MOVES = ['interview', 'offer', 'no'];
  function trackHTML(j) {
    const today = D.today();
    const f = j.followUp;
    const due = j.status === 'applied' && f && !f.done;
    const facts = [j.org, j.applied ? `applied ${D.label(j.applied)}` : '', due ? (f.due <= today ? 'follow up today' : `follow up ${D.rel(f.due)}`) : '', j.status === 'interview' && j.interview && j.interview.date ? `interview ${D.label(j.interview.date)}` : '', j.interview && j.interview.note, j.byEmail ? 'from your email' : '']
      .filter(Boolean)
      .join(' · ');
    const opts = [j.status, ...MOVES.filter((s) => s !== j.status)].map((s) => `<option value="${s}"${s === j.status ? ' selected' : ''}>${STATUS[s]}</option>`).join('');
    const p = j.prep;
    const prep =
      j.status === 'interview'
        ? `<details class="cr-prep"><summary>Interview prep</summary>${
            p
              ? `<ol>${p.questions.map((x) => `<li><b>${esc(x.q)}</b><small>${esc(x.a)}</small></li>`).join('')}</ol>${p.ask && p.ask.length ? `<p class="fine">Ask them: ${esc(p.ask.join(' · '))}</p>` : ''}`
              : '<p class="fine">The next Career check writes likely questions with answers from your master file.</p>'
          }<button class="btn small" type="button" data-practice="${esc(j.id)}">Practice with Claude</button></details>`
        : '';
    const fu = due && f.due <= today && j.pack && j.pack.followUp ? `<button class="btn small" type="button" data-copy-fu="${esc(j.id)}">Copy the follow-up</button>` : '';
    const undo = CM.careerRules.canUnapply(j) ? `<button class="btn small" type="button" data-unapply="${esc(j.id)}">Undo: I didn’t apply</button>` : '';
    return `<li class="w-mail" data-job="${esc(j.id)}"><div><b>${esc(j.title)}</b><small>${esc(facts)}</small>${prep}</div><div class="row tight">${undo}${fu}${due ? `<button class="btn small" type="button" data-followed="${esc(j.id)}">Followed up</button>` : ''}<select data-status="${esc(j.id)}" aria-label="Status">${opts}</select></div></li>`;
  }

  function loggedHTML() {
    const list = mail('logged').slice(0, 15);
    if (!list.length) return '<li class="empty">Nothing from your email yet. Application, interview and offer emails move the tracker here by themselves.</li>';
    return list
      .map((it) => {
        const undone = it.status === 'undone';
        const src = CM.inbox.source(it);
        return `<li class="w-mail${undone ? ' w-undone' : ''}"><div><b>${esc(it.title)}</b><small>${esc([MAIL[it.kind], it.name, it.date ? D.label(it.date) : ''].filter(Boolean).join(' · '))}</small>${src ? `<small class="w-src">From ${esc(src)}</small>` : ''}</div><div class="row tight">${undone ? '<span class="tag">Undone</span>' : `<button class="btn small" type="button" data-cr-undo="${esc(it.id)}">Undo</button>`}</div></li>`;
      })
      .join('');
  }
  function waitHTML() {
    return mail('items')
      .map((it) => `<li class="w-mail"><div><b>${esc(it.title)}</b><small>${esc([MAIL[it.kind], it.name, it.date ? D.label(it.date) : ''].filter(Boolean).join(' · '))} · didn’t match a job here</small></div><div class="row tight"><button class="btn small" type="button" data-cr-dismiss="${esc(it.id)}">Got it</button></div></li>`)
      .join('');
  }

  const answersHTML = () =>
    `<div class="cr-grid">${ANSWERS.map(([k, label, ph]) => `<label class="field">${esc(label)}<input data-ans="${k}" maxlength="300" value="${esc(st.answers[k] || '')}"${ph ? ` placeholder="e.g. ${esc(ph)}"` : ''}></label>`).join('')}</div>`;

  function masterHTML() {
    const pr = st.profile;
    const sc = st.school;
    const t = st.targets;
    const field = (attr, k, label, v, extra = '') => `<label class="field">${label}<input data-${attr}="${k}" value="${esc(v || '')}" ${extra}></label>`;
    const exp = st.experience
      .map(
        (e) => `<div class="cr-mexp" data-exp-id="${esc(e.id)}">
        <div class="cr-grid">${field('exp', 'title', 'Title', e.title, 'maxlength="80"')}${field('exp', 'org', 'Employer', e.org, 'maxlength="80"')}${field('exp', 'place', 'Place', e.place, 'maxlength="80"')}${field('exp', 'from', 'From', e.from, 'maxlength="20" placeholder="2025-02"')}${field('exp', 'to', 'To', e.to, 'maxlength="20" placeholder="Present"')}
        <label class="field">Section<select data-exp="section"><option value="work"${e.section === 'work' ? ' selected' : ''}>Experience</option><option value="venture"${e.section === 'venture' ? ' selected' : ''}>Entrepreneurship</option></select></label></div>
        <ul class="sc-list">${e.bullets.map((b) => `<li class="cr-mb"><input data-bullet-text="${esc(b.id)}" maxlength="300" value="${esc(b.text)}" aria-label="Bullet"><button class="icon" type="button" data-bullet-drop="${esc(b.id)}" aria-label="Remove bullet">×</button></li>`).join('')}</ul>
        <form class="row tight cr-form" data-bullet-add="${esc(e.id)}"><input class="grow" maxlength="300" placeholder="Add a true bullet" aria-label="New bullet"><button class="btn small" type="submit">Add</button><button class="btn small" type="button" data-exp-drop="${esc(e.id)}">Remove this job</button></form>
      </div>`
      )
      .join('');
    return `
      <h4 class="w-h4">You</h4>
      <div class="cr-grid">${field('prof', 'name', 'Name', pr.name, 'maxlength="120"')}${field('prof', 'city', 'City', pr.city, 'maxlength="120"')}${field('prof', 'phone', 'Phone', pr.phone, 'maxlength="120"')}${field('prof', 'email', 'Email', pr.email, 'maxlength="120"')}${field('prof', 'linkedin', 'LinkedIn', pr.linkedin, 'maxlength="120" placeholder="https://www.linkedin.com/in/…"')}</div>
      <p class="fine">Your contact details show only on your résumé and the apply page, never in what the Career check reads.</p>
      <h4 class="w-h4">School</h4>
      <div class="cr-grid">${field('school', 'name', 'School', sc.name, 'maxlength="80"')}${field('school', 'degree', 'Degree', sc.degree, 'maxlength="80"')}${field('school', 'place', 'Place', sc.place, 'maxlength="80"')}${field('school', 'grad', 'Graduation', sc.grad, 'maxlength="7" placeholder="2027-12"')}${field('school', 'gpa', 'GPA', sc.gpa, 'maxlength="5"')}${field('school', 'coursework', 'Coursework (commas)', sc.coursework.join(', '), 'maxlength="700"')}</div>
      <h4 class="w-h4">Experience</h4>
      ${exp || '<p class="fine">No jobs yet.</p>'}
      <form class="row tight cr-form" id="crExpForm"><input id="crExpTitle" maxlength="80" placeholder="Title" aria-label="Title"><input id="crExpOrg" maxlength="80" placeholder="Employer" aria-label="Employer"><select id="crExpSec" aria-label="Section"><option value="work">Experience</option><option value="venture">Entrepreneurship</option></select><button class="btn small" type="submit">Add a job</button></form>
      <h4 class="w-h4">Skills</h4>
      <div class="cr-chips">${st.skills.map((s) => `<span class="cr-chip">${esc(s.text)}<button class="icon" type="button" data-skill-drop="${esc(s.id)}" aria-label="Remove ${esc(s.text)}">×</button></span>`).join('') || '<span class="fine">None yet.</span>'}</div>
      <form class="row tight cr-form" id="crSkillForm"><input id="crSkillNew" maxlength="60" placeholder="Add a skill" aria-label="New skill"><button class="btn small" type="submit">Add</button></form>
      <h4 class="w-h4">Wins not on the résumé yet</h4>
      <ul class="sc-list">${st.wins.map((w) => `<li class="cr-mb"><span>${esc(w.text)}</span><button class="icon" type="button" data-win-drop="${esc(w.id)}" aria-label="Remove">×</button></li>`).join('')}</ul>
      <form class="row tight cr-form" id="crWinForm"><input class="grow" id="crWinNew" maxlength="300" placeholder="A true fact the check can turn into a bullet" aria-label="New win"><button class="btn small" type="submit">Add</button></form>
      ${st.answers.authorized ? `<h4 class="w-h4">Standard answers</h4>${answersHTML()}` : ''}
      <h4 class="w-h4">What to look for</h4>
      <div class="cr-kinds">${R.KINDS.map((k) => `<label class="fine"><input type="checkbox" data-tgt-kind="${k}"${t.kinds.includes(k) ? ' checked' : ''}> ${KIND[k]}</label>`).join('')}<label class="fine"><input type="checkbox" data-tgt="remote"${t.where.remote ? ' checked' : ''}> Remote too</label></div>
      <div class="cr-grid">${field('tgt', 'city', 'City', t.where.city, 'maxlength="80"')}${field('tgt', 'perDay', 'Applications a day', t.perDay, 'type="number" min="1" max="10"')}${field('tgt', 'weekly', 'Weekly goal', t.weekly, 'type="number" min="1" max="30"')}</div>
      <label class="field">Employers to watch (commas)<textarea data-tgt="companies" rows="2" maxlength="3000">${esc(t.companies.join(', '))}</textarea></label>
      <h4 class="w-h4">Never show jobs from</h4>
      <div class="cr-chips">${t.never.map((n) => `<span class="cr-chip">${esc(n)}<button class="icon" type="button" data-never-drop="${esc(n)}" aria-label="Remove ${esc(n)}">×</button></span>`).join('') || '<span class="fine">Nobody.</span>'}</div>
      <form class="row tight cr-form" id="crNeverForm"><input id="crNeverNew" maxlength="80" placeholder="Company" aria-label="Company to never show"><button class="btn small" type="submit">Add</button></form>`;
  }

  /** Replace a list's HTML unless you are typing in it (a server answer shouldn't wipe what you're typing). */
  function setHTML(el, html, tickable) {
    const a = document.activeElement;
    // A ticked box is not typing: the Roadmap lists redraw so a ticked step leaves the list.
    if (a && el.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && !(tickable && a.type === 'checkbox')) return;
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  /* ---------- page ---------- */
  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const k = counts();
    $('crMsg').hidden = !msg;
    $('crMsg').textContent = msg;
    $('crNote').hidden = !note;
    $('crNote').textContent = note;
    const orgs = [...new Set(k.followDue.map((j) => j.org))];
    $('crLine').textContent = [`${k.proofread} to proofread`, `${k.appliedWeek} of ${k.weekly} applied this week`, orgs.length ? `follow up with ${orgs.slice(0, 3).join(', ')}${orgs.length > 3 ? ` and ${orgs.length - 3} more` : ''} today` : '', ...k.interviews.map((j) => `interview ${j.org} ${D.label(j.interview.date)}`), k.stepsDue ? `${plural(k.stepsDue, 'roadmap step')} due` : ''].filter(Boolean).join(' · ');
    renderRoadmap($, k);
    const run = st.lastRun;
    $('crRun').textContent = run && run.at ? `Last check ${D.rel(D.key(new Date(run.at)))}${run.found != null ? ` · ${plural(run.found, 'new match', 'new matches')}` : ''}${run.drafted ? ` · ${run.drafted} written` : ''}` : 'The daily Career check hasn’t run yet.';

    const fill = !st.answers.authorized;
    $('crFillCard').hidden = !fill;
    setHTML($('crFill'), fill ? answersHTML() : '');

    const ready = of('ready');
    setHTML($('crReady'), ready.length ? ready.map(readyHTML).join('') : `<p class="empty">Nothing to proofread.${k.matches ? ' Tap Write the application on a match and the next check writes it.' : ''}</p>`);
    const appr = of('approved');
    $('crApprovedCard').hidden = !appr.length;
    setHTML($('crApproved'), appr.map(approvedHTML).join(''));
    const matches = of('new').sort((a, b) => R.rank(st, b) - R.rank(st, a) || (b.score || 0) - (a.score || 0));
    setHTML($('crMatches'), matches.length ? matches.map(matchHTML).join('') : '<li class="empty">No matches yet. The daily Career check adds them.</li>');
    const track = st.jobs.filter((j) => ['applied', 'interview', 'offer', 'no'].includes(j.status)).sort((a, b) => ((b.applied || '') > (a.applied || '') ? 1 : -1));
    setHTML($('crTrack'), track.length ? track.map(trackHTML).join('') : '<li class="empty">Nothing applied yet.</li>');
    setHTML($('crLog'), loggedHTML());
    const wait = waitHTML();
    $('crWaitWrap').hidden = !wait;
    setHTML($('crWait'), wait);
    setHTML($('crMaster'), masterHTML());
  }

  const idOf = (el) => {
    const x = el.closest('[data-job]');
    return x ? x.dataset.job : '';
  };
  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const d = b.dataset;
    note = '';
    if (d.approve) return change({ op: 'job.approve', id: d.approve });
    if (d.skip) return change({ op: 'job.status', id: d.skip, to: 'skipped' });
    if (d.never) {
      const j = jobById(d.never);
      return j && change({ op: 'never.add', org: j.org });
    }
    if (d.want) return change({ op: 'job.want', id: d.want });
    if (d.applied) return change({ op: 'job.applied', id: d.applied });
    if (d.unapply) return change({ op: 'job.unapply', id: d.unapply });
    if (d.edit) return change({ op: 'job.status', id: d.edit, to: 'ready' });
    if (d.followed) return change({ op: 'job.followed', id: d.followed });
    if (d.claude) {
      const j = jobById(d.claude);
      if (!j) return;
      const url = link(j.url);
      return copy(applyText(j), 'Copied. Paste it into Claude in Chrome on the posting.', () => url && window.open(url, '_blank', 'noopener'));
    }
    if (d.copyAns) {
      const [id, i] = d.copyAns.split('|');
      const a = ((jobById(id) || {}).pack || {}).answers || [];
      return a[i] && copy(a[i].a, 'Answer copied.');
    }
    if (d.copyFu) {
      const fu = ((jobById(d.copyFu) || {}).pack || {}).followUp;
      return fu && copy(`${fu.subject ? `Subject: ${fu.subject}\n\n` : ''}${fu.body}`, 'Follow-up copied. Send it, then tap Followed up.');
    }
    if (d.practice) {
      const j = jobById(d.practice);
      return j && copy(practiceText(j), 'Copied. Paste it into Claude to practice.');
    }
    if (d.star) {
      const p = rmPath(d.star);
      return p && change({ op: 'path.star', id: p.id, star: !p.star });
    }
    if (d.stepDel) return change({ op: 'step.del', id: d.stepDel });
    if (d.sugAccept) {
      const r = change({ op: 'suggest.accept', id: d.sugAccept });
      if (r.ok && r.note) {
        note = r.note;
        redraw();
      }
      return r;
    }
    if (d.sugDismiss) return change({ op: 'suggest.dismiss', id: d.sugDismiss });
    if (d.crUndo) return undoMail(d.crUndo);
    if (d.crDismiss) return CM.inbox && CM.inbox.resolve(d.crDismiss, 'dismissed');
    if (d.expDrop) return change({ op: 'exp.drop', id: d.expDrop });
    if (d.bulletDrop) return change({ op: 'bullet.drop', id: d.bulletDrop });
    if (d.skillDrop) return change({ op: 'skill.drop', id: d.skillDrop });
    if (d.winDrop) return change({ op: 'win.drop', id: d.winDrop });
    if (d.neverDrop) return change({ op: 'never.drop', org: d.neverDrop });
  }

  function onChange(e) {
    const el = e.target;
    const d = el.dataset;
    const v = el.type === 'checkbox' ? el.checked : el.value;
    const id = idOf(el);
    const j = id && jobById(id);
    if (d.rm === 'goal' || d.rm === 'pref') return change({ op: 'roadmap.set', [d.rm]: v });
    if (d.stepDone) return change({ op: 'step.done', id: d.stepDone, done: el.checked });
    if (d.pack === 'summary' && j) return change({ op: 'pack.set', id, summary: v });
    if (d.reword && j) return change({ op: 'pack.reword', id, bullet: d.reword, text: v });
    if (d.bul && j && j.pack) {
      const cur = (j.pack.bullets || []).filter((x) => x !== d.bul);
      return change({ op: 'pack.bullets', id, bullets: el.checked ? [...cur, d.bul] : cur });
    }
    if (d.packAns != null && j && j.pack) {
      const i = Number(d.packAns);
      return change({ op: 'pack.set', id, answers: j.pack.answers.map((a, k) => (k === i ? { q: a.q, a: v } : a)) });
    }
    if (d.packMsg && j && j.pack) {
      const [k, part] = d.packMsg.split('.');
      return change({ op: 'pack.set', id, [k]: Object.assign({ subject: '', body: '' }, j.pack[k], { [part]: v }) });
    }
    if (el.matches('[data-apply-on]') && j) return change({ op: 'job.applyOn', id, applyOn: v });
    if (d.status) return v !== (jobById(d.status) || {}).status && change({ op: 'job.status', id: d.status, to: v });
    if (d.ans) return change({ op: 'answers.set', [d.ans]: v });
    if (d.prof) return change({ op: 'profile.set', [d.prof]: v });
    if (d.school) return change({ op: 'school.set', [d.school]: v });
    if (d.exp) return change({ op: 'exp.set', id: el.closest('[data-exp-id]').dataset.expId, [d.exp]: v });
    if (d.bulletText) return change({ op: 'bullet.set', id: d.bulletText, text: v });
    if (d.tgtKind) {
      const kinds = st.targets.kinds.filter((x) => x !== d.tgtKind);
      return change({ op: 'targets.set', kinds: el.checked ? [...kinds, d.tgtKind] : kinds });
    }
    if (d.tgt) return change({ op: 'targets.set', [d.tgt]: v });
  }

  function onSubmit(e) {
    const f = e.target;
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const clear = (r, ...els) => r.ok && els.forEach((x) => (x.value = ''));
    if (f.dataset.bulletAdd) {
      const inp = f.querySelector('input');
      return clear(change({ op: 'bullet.add', expId: f.dataset.bulletAdd, text: inp.value }), inp);
    }
    if (f.id === 'crStepForm') {
      const body = { op: 'step.add', text: $('crStepText').value, by: $('crStepBy').value };
      if ($('crStepPath').value) body.paths = [$('crStepPath').value];
      return clear(change(body), $('crStepText'), $('crStepBy'));
    }
    if (f.id === 'crSkillForm') return clear(change({ op: 'skill.add', text: $('crSkillNew').value }), $('crSkillNew'));
    if (f.id === 'crWinForm') return clear(change({ op: 'win.add', text: $('crWinNew').value }), $('crWinNew'));
    if (f.id === 'crNeverForm') return clear(change({ op: 'never.add', org: $('crNeverNew').value }), $('crNeverNew'));
    if (f.id === 'crExpForm') return clear(change({ op: 'exp.add', title: $('crExpTitle').value, org: $('crExpOrg').value, section: $('crExpSec').value }), $('crExpTitle'), $('crExpOrg'));
  }

  CM.panels.career = {
    eyebrow: 'Career · you approve every application',
    sub: 'Banking, finance and accounting jobs and internships from LinkedIn, Indeed, Handshake and company sites, with applications written for you to proofread. Nothing is sent until you tap Approve.',
    status: () => C.status(),
    summary: () => {
      const k = counts();
      const list = (xs) => xs.map((j) => `${j.title} at ${j.org}`).join('; ');
      const top = of('new').sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3);
      return `Career: ${C.status()}. ${k.appliedWeek} of ${k.weekly} applied this week.${of('ready').length ? ` To proofread: ${list(of('ready'))}.` : ''}${of('approved').length ? ` Approved, waiting to send: ${list(of('approved'))}.` : ''}${k.followDue.length ? ` Follow up with: ${[...new Set(k.followDue.map((j) => j.org))].join(', ')}.` : ''}${k.interviews.length ? ` Interviews: ${k.interviews.map((j) => `${j.org} ${D.label(j.interview.date)}`).join(', ')}.` : ''}${top.length ? ` Top matches: ${top.map((j) => `${j.title} at ${j.org} (score ${j.score})`).join('; ')}.` : ''}`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `
      <p class="w-err s12" id="crMsg" role="alert" hidden></p>
      <p class="cr-note" id="crNote" aria-live="polite" hidden></p>
      <div class="grid">
        <article class="card s12" id="crHeadCard"><header class="card-h"><h3>This week</h3><span class="fine" id="crRun"></span></header>
          <p class="cr-line" id="crLine"></p>
        </article>
        <article class="card s12" id="crRoadmapCard"><header class="card-h"><h3>Roadmap</h3><span class="fine" id="crRmHead"></span></header>
          <label class="field">Where you want to end up<input id="crRmGoal" data-rm="goal" maxlength="200" placeholder="e.g. a steady finance career with good pay and a good work-to-time ratio"></label>
          <ul class="sc-list" id="crRmNext"></ul>
          <details class="cr-fold" id="crRmFold"><summary>Paths, steps and suggestions</summary><div id="crRmBody"></div></details>
        </article>
        <article class="card s12" id="crFillCard" hidden><header class="card-h"><h3>Fill these once</h3><span class="fine">every application uses them</span></header>
          <p class="fine">Applications ask these every time. Answer once and Claude uses your words; anything left blank makes it stop and ask you.</p>
          <div id="crFill"></div>
        </article>
        <article class="card s12" id="crReadyCard"><header class="card-h"><h3>To proofread</h3><span class="fine">edit anything, then Approve</span></header>
          <div id="crReady"></div>
        </article>
        <article class="card s12" id="crApprovedCard" hidden><header class="card-h"><h3>Approved</h3><span class="fine">ready to send</span></header>
          <div id="crApproved"></div>
        </article>
        <article class="card s7" id="crMatchesCard"><header class="card-h"><h3>Matches</h3><span class="fine">best fit first</span></header>
          <ul class="sc-list" id="crMatches"></ul>
        </article>
        <article class="card s5" id="crTrackCard"><header class="card-h"><h3>Tracker</h3><span class="fine">applied and later</span></header>
          <ul class="sc-list" id="crTrack"></ul>
          <h4 class="w-h4">Logged from email</h4>
          <ul class="sc-list" id="crLog"></ul>
          <div id="crWaitWrap" hidden><h4 class="w-h4">Couldn’t match these</h4><ul class="sc-list" id="crWait"></ul></div>
        </article>
        <article class="card s12" id="crMasterCard"><header class="card-h"><h3>Master file</h3><span class="fine">every application is built only from this</span></header>
          <div id="crMaster"></div>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      if (CM.inbox) unwatch = CM.inbox.watch(redraw);
      msg = '';
      note = '';
      render();
      pull();
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
        root.removeEventListener('submit', onSubmit);
      }
      if (unwatch) unwatch();
      unwatch = null;
      root = null;
    },
  };
})();
