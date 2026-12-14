/*
 * Newsletter: an email list you own, so losing an app can't take your audience.
 * A setup checklist, your signup link, a subscriber count you log, and each week's email drafted from
 * what you posted, trained and launched. You copy it into your email tool and send it yourself;
 * Jarvis never sends email. On your send day, Planner reminds you until you mark the week sent.
 * Saved in the store under 'newsletter'.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const f = CM.fmt;
  const KEY = 'newsletter';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, signup: '', day: 0, steps: {}, counts: [], sent: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  const changed = () => {
    save();
    if (root) render();
  };
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const STEPS = [
    ['tool', 'Pick a free email tool', 'Kit, beehiiv, MailerLite and Buttondown all have free plans for small lists.'],
    ['page', 'Make a signup page', 'Every tool makes one. Paste its link below.'],
    ['bio', 'Put the signup link in your bio', 'Next to your product link, so people who like the videos can follow you off TikTok.'],
    ['first', 'Send your first email', 'Short is fine: who you are, what you’re training for, and what they’ll get each week.'],
  ];
  const safe = (fn, fb) => {
    try {
      const v = fn();
      return v == null ? fb : v;
    } catch (e) {
      return fb;
    }
  };
  const week = (k = D.today()) => D.weekStart(k);

  /** This week's email, built from the other desks. [Brackets] are yours to fill in. */
  function draft() {
    const ws = week();
    const posted = safe(() => CM.producer.posts().filter((p) => p.date >= ws && p.date <= D.add(ws, 6) && p.posted).map((p) => p.title), []);
    const planned = safe(() => CM.producer.posts().filter((p) => p.date >= ws && p.date <= D.add(ws, 6) && !p.posted).map((p) => p.title), []);
    const trained = safe(() => CM.coach.trainedThisWeek(), null);
    const live = safe(() => CM.sales.live()[0], null);
    const store = safe(() => CM.sales.storeUrl(), '');
    const subject = posted[0] || planned[0] ? `This week: ${(posted[0] || planned[0]).toLowerCase()}` : 'This week in training';
    const lines = ['Hey,', '', 'Here’s the week.', ''];
    const vids = posted.length ? posted : planned;
    if (vids.length) lines.push(posted.length ? 'What I posted:' : 'What’s coming on TikTok:', ...vids.map((t) => `- ${t}`), '');
    if (trained) lines.push(`Training: in the gym ${trained} of the last 7 days. [How it went, one line.]`, '');
    lines.push('One thing to try this week:', '[Your tip.]', '');
    if (live) lines.push(`If you’re prepping for a meet, the ${live.name} is what I’m running${store ? `: ${store}` : '. Link’s in my bio.'}`, '');
    lines.push('See you next week.', '[Your name]');
    return { subject: subject.charAt(0).toUpperCase() + subject.slice(1), body: lines.join('\n') };
  }

  const N = (CM.newsletter = {
    draft,
    subscribers: () => (st.counts.length ? st.counts[st.counts.length - 1].n : null),
    sentThisWeek: () => st.sent.some((s) => s.week === week()),
    sendDay: () => st.day,
    /** Planner asks: is this the day to send, and not sent yet? */
    dueOn: (k) => !!(st.signup || st.steps.first) && new Date(D.parse(k)).getDay() === st.day && !st.sent.some((s) => s.week === week(k)) && k >= D.today(),
    status() {
      const n = N.subscribers();
      const done = STEPS.filter(([id]) => st.steps[id]).length;
      if (!st.signup && done < 2) return done ? `Setting up: ${done} of ${STEPS.length} steps` : 'No list yet';
      return `${n != null ? `${n.toLocaleString('en-US')} subscriber${n === 1 ? '' : 's'} · ` : ''}${N.sentThisWeek() ? 'this week sent' : 'this week’s email not sent'}`;
    },
  });

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    $('nlSteps').innerHTML = STEPS.map(([id, t, why]) => `<label class="co-habit"><input type="checkbox" data-step="${id}"${st.steps[id] ? ' checked' : ''}><span>${esc(t)}<small class="fine" style="display:block;margin:2px 0 0">${esc(why)}</small></span></label>`).join('');
    $('nlUrl').value = st.signup || '';
    $('nlOpen').hidden = !st.signup;
    if (st.signup) $('nlOpen').href = st.signup;
    $('nlDay').value = String(st.day);
    const d = draft();
    $('nlSubject').textContent = d.subject;
    $('nlBody').textContent = d.body;
    $('nlSent').textContent = N.sentThisWeek() ? 'Undo sent' : 'Mark this week sent';
    const c = st.counts.slice(-6).reverse();
    $('nlCounts').innerHTML = c.length ? c.map((x, i) => {
      const prev = st.counts[st.counts.length - 2 - i];
      const dlt = prev ? x.n - prev.n : null;
      return `<div><dt>${esc(D.label(x.date))}</dt><dd>${x.n.toLocaleString('en-US')}${dlt ? ` (${dlt > 0 ? '+' : ''}${dlt})` : ''}</dd></div>`;
    }).join('') : '<div><dt>Subscribers</dt><dd>None logged yet</dd></div>';
    $('nlMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    const d = draft();
    const copy = (t, what) =>
      CM.copy(t).then((ok) => {
        msg = ok ? `Copied the ${what}.` : 'Couldn’t copy here. Select the text and copy it.';
        render();
      });
    if (b.id === 'nlCopySubj') copy(d.subject, 'subject');
    if (b.id === 'nlCopyBody') copy(d.body, 'email. Fill in the [brackets], then send it from your email tool');
    if (b.id === 'nlSent') {
      const w = week();
      if (st.sent.some((s) => s.week === w)) st.sent = st.sent.filter((s) => s.week !== w);
      else st.sent.push({ week: w, date: D.today(), subject: d.subject });
      st.sent = st.sent.slice(-52);
      if (!st.steps.first) st.steps.first = D.today();
      changed();
    }
  }
  function onChange(e) {
    const t = e.target;
    if (t.dataset.step) {
      if (t.checked) st.steps[t.dataset.step] = D.today();
      else delete st.steps[t.dataset.step];
      changed();
    }
    if (t.id === 'nlDay') {
      st.day = Math.max(0, Math.min(6, Number(t.value) || 0));
      changed();
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    if (e.target.id === 'nlUrlForm') {
      const u = CM.https($('nlUrl').value);
      if ($('nlUrl').value.trim() && !u) msg = 'Use the full https:// link.';
      else {
        st.signup = u;
        if (u) st.steps.page = st.steps.page || D.today();
        msg = u ? 'Saved your signup link.' : 'Removed the signup link.';
        save();
      }
    } else {
      const n = Math.round(Number($('nlCount').value));
      if (!(n >= 0) || $('nlCount').value.trim() === '') msg = 'Type the number from your email tool.';
      else {
        st.counts = st.counts.filter((x) => x.date !== D.today()).concat({ date: D.today(), n }).slice(-60);
        $('nlCount').value = '';
        msg = 'Logged.';
        save();
      }
    }
    render();
  }

  CM.panels.newsletter = {
    eyebrow: 'Newsletter · a list you own',
    sub: 'An email list so no app can take your audience. Each week’s email is drafted from what you posted and trained; you send it from your email tool.',
    status: () => N.status(),
    summary: () => `Newsletter: ${N.status()}. Send day is ${DAYS[st.day]}.`,
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s5"><header class="card-h"><h3>Set up</h3></header>
          <div class="co-habits" id="nlSteps"></div>
          <form class="row mt" id="nlUrlForm"><label class="field" style="flex-basis:100%">Signup link<input id="nlUrl" placeholder="https://…" autocomplete="off"></label><button class="btn small" type="submit">Save</button><a class="btn small" id="nlOpen" target="_blank" rel="noopener" hidden>Open</a></form>
          <h3 class="mk-h">Subscribers</h3><dl class="kv" id="nlCounts"></dl>
          <form class="row" id="nlCountForm"><label class="field">Count today<input id="nlCount" type="number" min="0" step="1"></label><button class="btn small" type="submit" style="align-self:flex-end">Log</button></form></article>
        <article class="card s7"><header class="card-h"><h3>This week’s email</h3><span class="fine" id="nlMsg" aria-live="polite"></span></header>
          <p class="fine" style="margin:0 0 4px">Subject</p><p class="dr-draft" id="nlSubject"></p>
          <p class="fine" style="margin:10px 0 4px">Email</p><p class="dr-draft" id="nlBody"></p>
          <div class="row mt"><button class="btn small" type="button" id="nlCopySubj">Copy subject</button><button class="btn small primary" type="button" id="nlCopyBody">Copy email</button><button class="btn small" type="button" id="nlSent"></button>
            <label class="field" style="flex:0 1 150px">Send day<select id="nlDay">${DAYS.map((d, i) => `<option value="${i}">${d}</option>`).join('')}</select></label></div>
          <p class="fine mt">Jarvis never sends email. Copy this into your email tool, fill in the [brackets], and send it from there.</p></article>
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
