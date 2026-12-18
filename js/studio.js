/*
 * The Studio: Jarvis's home page. Desks in a ring of light around Jarvis, a Life side and a
 * Business side. All twenty-one desks work and read real data from their own pages:
 *   Jarvis (talk or type), Planner (today from every desk), Trader (the four paper bots),
 *   Coach (daily check-in), School, Wallet, Writer and Analyst (TikTok), Scout (ranked ideas),
 *   Producer (posting plan), Reviewer (checks drafts), Community (comments and DMs),
 *   Maker (what you sell), Sales & Support, Money (business money), Deals (sponsors),
 *   Newsletter, Rules (business setup), Ads (capped tests), Librarian (voice guide and memory),
 *   Watchdog (bot health). Nothing here invents numbers, and nothing posts, sends, sells or spends.
 *
 * CM.studio.init({ open, talk }) builds the room; app.js calls refresh() every second.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const $ = (id) => document.getElementById(id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const BOT_IDS = ['trading-bots', 'copy-bot', 'pa-bot', 'fx-bot'];
  const proj = (id) => (CM.projects || []).find((p) => p.id === id) || { id, name: id, color: '#ece8df' };

  /* ---------- the desks ---------- */
  const AG = [
    { id: 'jarvis', name: 'Jarvis', role: 'Chief of staff', col: '#9fc4ff', live: true, job: 'Talk or type. Jarvis answers out loud, tells you how everything is doing, and opens any page by name.' },
    { id: 'planner', name: 'Planner', role: 'Your day and week', col: '#f2d06b', live: true, open: 'planner', job: 'Today and the next 6 days in one list: work shifts, school, the training check-in, posts and bills, plus your own to-dos.' },
    { id: 'school', name: 'School', role: 'Classes, due dates, exams', col: '#7aa7ff', live: true, open: 'school', job: 'Your classes, assignments, quizzes and exams, with study time planned back from each test. It helps you study; it won’t write graded work.' },
    { id: 'coach', name: 'Coach', role: 'Training and habits', col: '#ffb03b', live: true, open: 'coach', job: 'One tap a day: did you train or rest, and which habits you hit.' },
    { id: 'wallet', name: 'Wallet', role: 'Personal money', col: '#43d99a', live: true, open: 'wallet', job: 'Logs spending from your email, plans savings and trips. Look-only: it never connects to your bank or moves money.' },
    { id: 'career', name: 'Career', role: 'Jobs and internships', col: '#8fd0a0', live: true, open: 'career', job: 'Banking, finance and accounting jobs and internships, with each application written for you to proofread. Nothing is sent until you tap Approve; then Claude in Chrome applies on company sites and you tap Submit on LinkedIn, Indeed and Handshake.' },
    { id: 'trader', name: 'Trader', role: 'The trading desk', col: '#b48cff', live: true, job: 'Your four paper bots in one place. Tap a bot to open its full page. Paper money only.' },
    { id: 'writer', name: 'Writer', role: 'Full scripts', col: '#ff8fb1', live: true, open: 'writer', job: 'A full script for every post: what to say, the first-frame text, shots and caption, in your voice. The content loop keeps the next 14 days written, six runs a day. Reviewer approves the clean ones on its own and sends the rest back to be rewritten; after 3 tries one waits for you.' },
    { id: 'scout', name: 'Scout', role: 'Research and trends', col: '#4fc3ff', live: true, open: 'scout', job: 'Ranked video ideas from research, with the hook and why each should work. The content loop researches six times a day, re-ranks the list and writes scripts from the top ideas.' },
    { id: 'analyst', name: 'Analyst', role: 'Numbers', col: '#8be37a', live: true, open: 'content', job: 'Your TikTok numbers: followers, likes and your best videos. Later: a weekly report on what worked.' },
    { id: 'community', name: 'Community', role: 'Comments, DMs, collabs', col: '#ffa36c', live: true, open: 'community', job: 'The comments and DMs worth answering, with a reply drafted in your voice to copy. Questions become videos and brands become deals with one tap.' },
    { id: 'producer', name: 'Producer', role: 'Shot lists and posting', col: '#ff4f7b', live: true, open: 'producer', job: 'Keeps you posting on your weekly target: which idea goes out which day, with a shot list to film from. Approved scripts land here on their own, and a post ticks itself when a new TikTok goes up.' },
    { id: 'editor', name: 'Editor', role: 'Clips to finished videos', col: '#ff7ad9', live: true, open: 'editor', job: 'Every planned post from raw clips to a finished video. AirDrop your clips to the Mac, Claude edits them in your style, and each video waits here with its caption and time for you to schedule in TikTok Studio. Nothing posts by itself.' },
    { id: 'maker', name: 'Maker', role: 'Builds the product', col: '#e3b8ff', live: true, open: 'maker', job: 'What you sell: each product’s files, price and a launch checklist. Nothing is listed or sold until you do it.' },
    { id: 'sales', name: 'Sales & Support', role: 'Store, orders, customers', col: '#f7c873', live: true, open: 'sales', job: 'Every sale and customer question, with answers drafted for you to send. It never sells, refunds or emails anyone by itself.' },
    { id: 'money', name: 'Money', role: 'Business money', col: '#3ddc84', live: true, open: 'money', job: 'Business income and costs (sales, sponsor pay, ad spend come in by themselves), profit, and what to set aside for taxes. Separate from Wallet.' },
    { id: 'watchdog', name: 'Watchdog', role: 'Keeps Jarvis healthy', col: '#ff6161', live: true, job: 'Watches the four bots, the content loop and the server, and flags anything that stops or breaks.' },
    { id: 'reviewer', name: 'Reviewer', role: 'Checks drafts first', col: '#c9b8ff', live: true, open: 'reviewer', job: 'Paste a script or caption: it flags wrong numbers, missing #ad, blanks left in [brackets], risky claims and anything your voice guide says never to post.' },
    { id: 'librarian', name: 'Librarian', role: 'Shared memory', col: '#9ff0ff', brain: true, live: true, open: 'librarian', job: 'Your voice guide, what worked and the decisions you’ve made, in one place so every desk starts from the same page.' },
    { id: 'deals', name: 'Deals', role: 'Sponsorships', col: '#ffd98f', live: true, open: 'deals', job: 'A media kit from your real numbers, your rate, and every brand from idea to paid. Pitch emails are drafted for you to send.' },
    { id: 'newsletter', name: 'Newsletter', role: 'An email list you own', col: '#9fd3ff', live: true, open: 'newsletter', job: 'An email list so no app can take your audience, with each week’s email drafted from what you posted and trained. You send it yourself.' },
    { id: 'rules', name: 'Rules', role: 'Business setup', col: '#d8d2c4', live: true, open: 'rules', job: 'Taxes and records, sponsor disclosure, music on paid posts, refunds and sales tax, as a checklist in plain words.' },
    { id: 'ads', name: 'Ads', role: 'Paid ads', col: '#ff9e6d', live: true, open: 'ads', job: 'Small ad tests with caps it won’t let you go over, and whether each sale cost less than it made. It never touches your ad account.' },
  ];
  const by = Object.fromEntries(AG.map((a) => [a.id, a]));
  const LIVE = AG.filter((a) => a.live).map((a) => a.id);
  const ORDER = ['jarvis', 'planner', 'trader', 'coach', 'school', 'wallet', 'career', 'writer', 'scout', 'reviewer', 'producer', 'editor', 'analyst', 'community', 'maker', 'sales', 'money', 'deals', 'newsletter', 'ads', 'rules', 'librarian', 'watchdog'];
  const LATER = AG.filter((a) => !a.live && !a.hire);
  const HIRE = AG.filter((a) => a.hire);
  // Hand-offs: arcs between desks. Only links between working desks are drawn.
  const LINKS = [['analyst', 'writer'], ['writer', 'jarvis'], ['analyst', 'jarvis'], ['coach', 'jarvis'], ['trader', 'jarvis'], ['watchdog', 'jarvis'], ['watchdog', 'trader'], ['scout', 'writer'], ['writer', 'reviewer'], ['reviewer', 'jarvis'], ['school', 'planner'], ['coach', 'planner'], ['planner', 'jarvis'], ['wallet', 'jarvis'], ['career', 'planner'], ['career', 'jarvis'], ['writer', 'producer'], ['producer', 'planner'], ['producer', 'editor'], ['reviewer', 'editor'], ['maker', 'sales'], ['sales', 'money'], ['money', 'jarvis'], ['community', 'writer'], ['community', 'deals'], ['deals', 'money'], ['ads', 'money'], ['newsletter', 'sales'], ['rules', 'money']].filter(([f, t]) => by[f].live && by[t].live);

  /* ---------- where everyone sits ---------- */
  const D = Math.PI / 180;
  const seat = (a, th, R) => Object.assign(a, { x: R * Math.sin(th * D), z: R * Math.cos(th * D), th });
  // Working desks sit at the front of each side, where the camera arrives.
  ['trader', 'coach', 'planner', 'school', 'wallet', 'career'].forEach((id, i) => seat(by[id], -42 - i * 24, 14));
  ['writer', 'analyst', 'producer', 'editor', 'scout', 'community', 'maker', 'sales', 'money'].forEach((id, i) => seat(by[id], 30 + i * 15.5, 14));
  ['deals', 'newsletter', 'rules', 'ads'].forEach((id, i) => seat(by[id], 122 + i * 14.5, 21.5));
  seat(by.reviewer, -6, 9.5);
  seat(by.watchdog, -172, 22);
  Object.assign(by.jarvis, { x: 0, z: 0, th: 0 });
  Object.assign(by.librarian, { x: 0, z: 0, th: 0 });
  for (const a of AG) a.st = a.hire ? 'hire' : a.live ? 'on' : 'off';

  /* ---------- live facts from the other pages ---------- */
  const safe = (fn, fb) => {
    try {
      const v = fn();
      return v == null ? fb : v;
    } catch (e) {
      return fb;
    }
  };
  const health = (id) => safe(() => CM.panels[id].health(), { ok: null, text: 'Connecting' });
  const botStatus = (id) => safe(() => CM.panels[id].status(), '');
  let items = [];
  let itemMap = {};

  function collect() {
    const out = [];
    for (const id of BOT_IDS) {
      for (const w of safe(() => CM.panels[id].waiting(), [])) out.push({ ...w, desk: 'trader', bot: id });
    }
    for (const id of BOT_IDS) {
      const h = health(id);
      if (h.ok === false) out.push({ key: 'wd:' + id, desk: 'watchdog', bot: id, title: h.text, sub: 'Watchdog flagged this. Open the bot to see what happened.' });
    }
    // The content side: scripts Reviewer couldn't fix, and a content loop that stopped running.
    for (const w of safe(() => CM.panels.writer.waiting(), [])) out.push({ ...w, desk: 'writer', bot: 'writer' });
    const lh = health('writer');
    if (lh.ok === false) out.push({ key: 'wd:loop', desk: 'watchdog', bot: 'writer', title: lh.text, sub: 'The scheduled content run hasn’t written anything. Check the “Content loop” task in Claude.' });
    return out;
  }

  function facts() {
    items = collect();
    itemMap = Object.fromEntries(items.map((w) => [w.key, w]));
    const hs = BOT_IDS.map(health);
    const running = hs.filter((h) => h.running).length; // a bot with a problem can still be running; Watchdog shows the problem
    const bad = hs.filter((h) => h.ok === false).length + (health('writer').ok === false ? 1 : 0);
    const checking = hs.filter((h) => h.ok === null).length;
    const tk = CM.tiktok;
    const ideas = tk ? tk.ideas().length : 0;
    by.jarvis.head = items.length ? `${items.length} thing${items.length > 1 ? 's' : ''} need${items.length > 1 ? '' : 's'} you` : 'Talk or type';
    by.trader.head = `${running} of ${BOT_IDS.length} bots running`;
    by.coach.head = CM.coach ? CM.coach.status() : 'Check in today';
    by.planner.head = safe(() => CM.planner.status(), 'Today');
    by.school.head = safe(() => CM.school.status(), 'Add your classes');
    by.wallet.head = safe(() => CM.wallet.status(), 'Set a budget');
    by.career.head = safe(() => CM.career.status(), 'No matches yet');
    by.producer.head = safe(() => CM.producer.status(), 'Plan this week');
    by.editor.head = safe(() => CM.editor.status(), 'No posts planned');
    by.scout.head = safe(() => CM.scout.status(), 'No ideas yet');
    by.maker.head = safe(() => CM.maker.status(), 'No products yet');
    by.librarian.head = safe(() => CM.librarian.status(), 'Voice guide');
    by.reviewer.head = safe(() => CM.reviewer.status(), 'Paste a draft to check');
    by.community.head = safe(() => CM.community.status(), 'Nothing logged yet');
    by.sales.head = safe(() => CM.sales.status(), 'Not selling yet');
    by.money.head = safe(() => CM.moneyDesk.status(), 'No business money yet');
    by.deals.head = safe(() => CM.deals.status(), 'No deals yet');
    by.newsletter.head = safe(() => CM.newsletter.status(), 'No list yet');
    by.rules.head = safe(() => CM.rules.status(), 'Business setup');
    by.ads.head = safe(() => CM.ads.status(), 'Not yet');
    by.writer.head = safe(() => CM.writer.status(), `${ideas} idea${ideas === 1 ? '' : 's'} in the pipeline`);
    by.analyst.head = tk ? `${tk.compact(tk.stats().followers)} followers` : 'TikTok numbers';
    by.watchdog.head = bad ? `${bad} problem${bad > 1 ? 's' : ''}` : checking ? 'Checking the bots' : `All ${BOT_IDS.length} bots OK`;
    for (const a of AG) {
      if (!a.live) a.head = a.hire ? 'Not hired yet' : 'Not set up yet';
      else a.st = items.some((w) => w.desk === a.id) ? 'wait' : 'on';
    }
  }

  /* ---------- cards along the bottom ---------- */
  let opts = { open: () => {}, talk: () => {} };
  let sel = null;
  let panelMode = null;
  let lastStrip = '';
  let lastPanel = '';
  let focusOn = () => {};
  let syncLabels = () => {};

  function renderStrip() {
    const card = (a) => `<button class="st-card ${a.st}${sel === a.id ? ' sel' : ''}" type="button" data-id="${a.id}" style="--c:${a.col}"><span class="cn"><i></i>${esc(a.name)}</span><span class="ch">${esc(a.head)}</span></button>`;
    const html =
      ORDER.map((id) => card(by[id])).join('') +
      (LATER.length + HIRE.length
        ? `<span class="st-sep" aria-hidden="true"></span><button class="st-card later${panelMode === 'later' ? ' sel' : ''}" type="button" data-id="later" style="--c:#8b8a85"><span class="cn"><i></i>Coming later</span><span class="ch">${LATER.length + HIRE.length} desks to build</span></button>`
        : '');
    if (html !== lastStrip) {
      $('st-strip').innerHTML = html;
      lastStrip = html;
    }
    $('st-waitN').textContent = items.length;
    $('st-waitN').classList.toggle('zero', !items.length);
    const need = AG.filter((a) => a.st === 'wait').length;
    const later = LATER.length + HIRE.length;
    const counts = `${LIVE.length} working${need ? ` · ${need} need${need > 1 ? '' : 's'} you` : ''}${later ? `<span class="st-later"> · ${later} coming later</span>` : ''}`;
    if ($('st-counts').innerHTML !== counts) $('st-counts').innerHTML = counts;
  }

  /* ---------- the side panel ---------- */
  const head = (title, role, col) => `<div class="st-ph"${col ? ` style="--c:${col}"` : ''}><div><h2>${esc(title)}</h2><div class="rl">${esc(role)}</div></div><button class="st-x" type="button" data-act="close" aria-label="Close">×</button></div>`;
  const pill = (a) => `<span class="st-pill" style="--c:${a.st === 'on' || a.st === 'wait' ? a.col : 'transparent'}"><i></i>${{ on: 'Working', wait: 'Needs you', off: 'Not set up yet', hire: 'Not hired yet' }[a.st]}</span>`;

  function itemHTML(w) {
    const p = proj(w.bot);
    const acts = (w.acts || []).map((x, i) => `<button class="st-btn${x.primary ? ' pri' : ''}" type="button" data-run="${esc(w.key)}" data-i="${i}">${esc(x.label)}</button>`).join('');
    return `<div class="st-item" style="--c:${p.color}"><div class="from"><i></i>${esc(p.name)}</div><div class="it">${esc(w.title)}</div>${w.sub ? `<div class="is">${esc(w.sub)}</div>` : ''}<div class="st-acts">${acts}<button class="st-btn" type="button" data-open="${w.bot}">Open ${esc(p.name)}</button></div></div>`;
  }
  const itemsHTML = (list, empty) => (list.length ? list.map(itemHTML).join('') : `<p class="st-empty">${empty}</p>`);

  function botRows() {
    return `<div class="st-rows">${BOT_IDS.map((id) => {
      const p = proj(id);
      const h = health(id);
      return `<button class="st-row" type="button" data-open="${id}" style="--c:${p.color}"><i></i><div><b>${esc(p.name)}</b><span>${esc(botStatus(id))}</span></div><em class="${h.ok ? 'ok' : h.ok === false ? 'bad' : ''}">${esc(h.ok ? (/^Running/.test(h.text) ? 'running' : 'paused') : h.ok === false ? 'problem' : 'checking')}</em></button>`;
    }).join('')}</div>`;
  }

  // A checkbox row that ticks an item on its own desk (see CM.planner.check).
  const tick = (check, done, title, sub, col) =>
    `<label class="st-habit st-tick" style="--c:${col}"><input type="checkbox" data-check="${esc(check)}"${done ? ' checked' : ''}><span>${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`;
  const plain = (title, sub, openId) =>
    openId
      ? `<button class="st-habit st-go" type="button" data-open="${openId}"><span>${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</span><em>Open</em></button>`
      : `<div class="st-habit st-go"><span>${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></div>`;

  function deskBody(a) {
    const open = (id, label) => `<button class="st-btn" type="button" data-open="${id}">${esc(label)}</button>`;
    const D = CM.day;
    if (a.id === 'planner' && CM.planner) {
      const list = CM.planner.today();
      const rows = list.slice(0, 8).map((i) => (i.check ? tick(i.check, i.done, i.title, i.sub, a.col) : plain(i.title, i.sub, i.open))).join('');
      return `<p>${esc(a.job)}</p>${rows || '<p class="st-empty">Nothing on today. Add to-dos and work shifts in Planner.</p>'}${list.length > 8 ? `<p class="st-empty">And ${list.length - 8} more in Planner.</p>` : ''}<div class="st-acts">${open('planner', 'Open Planner')}</div>`;
    }
    if (a.id === 'school' && CM.school) {
      const S = CM.school;
      const due = [...S.overdue(), ...S.upcoming(6)].slice(0, 6);
      const study = S.studyOn(D.today());
      const rows = [
        ...study.map((x) => tick(`school|study|${x.item.id}|${D.today()}`, S.studied(x.item.id, D.today()), `Study: ${x.item.title}`, `session ${x.n} of ${x.of} · ${x.item.kind} ${D.rel(x.item.due)}`, a.col)),
        ...due.map((i) => tick(`school|done|${i.id}`, false, i.title, [S.className(i.cls), i.due < D.today() ? `late, was due ${D.rel(i.due)}` : `due ${D.rel(i.due)}`].filter(Boolean).join(' · '), a.col)),
      ].join('');
      return `<p>${esc(a.job)}</p>${rows || `<p class="st-empty">${S.breakUntil() ? `On break. Classes start ${esc(D.label(S.breakUntil()))}; add the new classes and due dates before then.` : S.classes().length ? 'Nothing due in the next 7 days.' : 'Add your classes and due dates to start.'}</p>`}<div class="st-acts">${open('school', S.classes().length ? 'Open School' : 'Add classes')}</div>`;
    }
    if (a.id === 'wallet' && CM.wallet) {
      const W = CM.wallet;
      const f = CM.fmt;
      const left = W.left();
      const g = W.goal();
      const bills = W.billsDue(7);
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>Spent</dt><dd>${f.usd0(W.spent())} this month</dd>${left != null ? `<dt>${left >= 0 ? 'Left' : 'Over'}</dt><dd>${f.usd0(Math.abs(left))} of a ${f.usd0(W.budget())} budget</dd>` : ''}<dt>Bills</dt><dd>${f.usd0(W.billsMonthly())} a month</dd>${g ? `<dt>Saving</dt><dd>${esc(g.name)}: ${f.usd0(g.saved)} of ${f.usd0(g.target)}</dd>` : ''}</dl>
        ${bills.length ? `<h3>Bills this week</h3>${bills.map((x) => tick(`wallet|bill|${x.bill.id}|${x.date}`, false, `Pay ${x.bill.name}`, `${f.usd(x.bill.amount)} · ${D.rel(x.date)}`, a.col)).join('')}` : ''}
        ${W.inbox && W.inbox().length ? `<h3>From your email</h3>${W.inbox().slice(0, 3).map((i) => plain(i.title, i.amount ? f.usd(i.amount) : i.date ? D.label(i.date) : '', 'wallet')).join('')}${W.inbox().length > 3 ? `<p class="st-empty">And ${W.inbox().length - 3} more in Wallet.</p>` : ''}` : ''}
        <div class="st-acts">${open('wallet', W.budget() == null && !W.tx().length ? 'Set a budget' : 'Open Wallet')}</div>`;
    }
    if (a.id === 'career' && CM.career) {
      const K = CM.career;
      const k = K.counts();
      const jobs = K.jobs();
      const ready = jobs.filter((j) => j.status === 'ready').slice(0, 3);
      const fu = K.plannerOn(D.today());
      const top = jobs.filter((j) => j.status === 'new').sort((x, y) => (y.score || 0) - (x.score || 0)).slice(0, 3);
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>This week</dt><dd>${k.appliedWeek} of ${k.weekly} applied</dd><dt>Proofread</dt><dd>${k.proofread} waiting</dd>${k.approved ? `<dt>Approved</dt><dd>${k.approved} to send</dd>` : ''}</dl>
        ${ready.length ? `<h3>To proofread</h3>${ready.map((j) => plain(j.title, j.org, 'career')).join('')}` : ''}
        ${fu.length ? `<h3>Today</h3>${fu.map((x) => (x.id.startsWith('fu-') ? tick(`career|followed|${x.job}`, false, x.title, x.sub, a.col) : plain(x.title, x.sub, 'career'))).join('')}` : ''}
        ${!ready.length && top.length ? `<h3>Best matches</h3>${top.map((j) => plain(j.title, `${j.org} · score ${j.score}`, 'career')).join('')}` : ''}
        <div class="st-acts">${open('career', 'Open Career')}</div>`;
    }
    if (a.id === 'producer' && CM.producer) {
      const P = CM.producer;
      const soon = P.posts().filter((p) => !p.posted && p.date >= D.add(D.today(), -2) && p.date <= D.add(D.today(), 6)).sort((x, y) => (x.date < y.date ? -1 : 1)).slice(0, 4);
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>This week</dt><dd>${P.doneThisWeek()} of ${P.target()} posted · ${P.plannedThisWeek()} more planned</dd></dl>${soon.map((p) => tick(`producer|post|${p.id}`, false, p.title, `${D.label(p.date)}${p.date < D.today() ? ' · missed' : ''} · tick when posted`, a.col)).join('')}
        <div class="st-acts"><button class="st-btn pri" type="button" data-act="plan-week">Plan this week</button>${open('producer', 'Shot lists')}</div>`;
    }
    if (a.id === 'editor' && CM.editor) {
      const E = CM.editor;
      const rs = E.rows();
      const n = E.counts();
      const ready = rs.filter((r) => r.status === 'ready').slice(0, 4);
      const rest = rs.filter((r) => r.status === 'edit' || r.status === 'wait').slice(0, Math.max(0, 4 - ready.length));
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>Ready</dt><dd>${n.ready} to schedule</dd><dt>Editing</dt><dd>${n.edit}</dd><dt>Waiting</dt><dd>${n.wait} for clips</dd><dt>Scheduled</dt><dd>${n.sched}</dd></dl>${ready.map((r) => tick(`editor|sched|${r.id}`, false, r.title, `${D.label(r.date)} · ${E.timeLabel(r.time)} · tick once it’s scheduled in TikTok`, a.col)).join('')}${rest.map((r) => plain(r.title, `${E.label(r.status)} · ${D.label(r.date)}`, 'editor')).join('')}${rs.length ? '' : '<p class="st-empty">No posts planned this week or next. Plan them in Producer first.</p>'}
        <div class="st-acts">${open('editor', 'Open Editor')}</div>`;
    }
    if (a.id === 'scout' && CM.scout) {
      const S = CM.scout;
      const list = S.ideas().slice(0, 5);
      const rows = list.map((i) => plain(`${i.rank ? i.rank + '. ' : ''}${i.title}`, i.scripted ? 'scripted' : S.inWriter(i) ? 'in Writer' : i.why || '', 'scout')).join('');
      return `<p>${esc(a.job)}</p>${rows || '<p class="st-empty">No research yet. The content loop adds ideas on its next run.</p>'}<div class="st-acts">${S.unsent().length ? '<button class="st-btn pri" type="button" data-act="scout-send">Send all to Writer</button>' : ''}${open('scout', 'Open Scout')}</div>`;
    }
    if (a.id === 'maker' && CM.maker) {
      const M = CM.maker;
      const p = M.current();
      if (!p) return `<p>${esc(a.job)}</p><p class="st-empty">No products yet.</p><div class="st-acts">${open('maker', 'Add a product')}</div>`;
      const left = p.steps.filter((s) => !s.done).slice(0, 4);
      return `<p>${esc(a.job)}</p><h3>${esc(p.name)}</h3>${left.map((s) => tick(`maker|step|${p.id}:${s.id}`, false, s.title, '', a.col)).join('') || '<p class="st-empty">Every launch step is done.</p>'}<div class="st-acts">${open('maker', 'Open Maker')}</div>`;
    }
    if (a.id === 'librarian' && CM.librarian) {
      const L = CM.librarian;
      const v = L.voice();
      const miss = L.missing();
      const recent = L.notes().slice(0, 3);
      return `<p>${esc(a.job)}</p><dl class="st-kv">${v.tone ? `<dt>Voice</dt><dd>${esc(v.tone)}</dd>` : ''}${v.audience ? `<dt>For</dt><dd>${esc(v.audience)}</dd>` : ''}${miss.length ? `<dt>To fill in</dt><dd>${esc(miss.join(', '))}</dd>` : ''}</dl>${recent.length ? `<h3>Remembered</h3>${recent.map((n) => plain(n.text, D.label(n.date), 'librarian')).join('')}` : ''}<div class="st-acts">${open('librarian', 'Open Librarian')}</div>`;
    }
    if (a.id === 'reviewer' && CM.reviewer) {
      const last = CM.reviewer.last().slice(0, 4);
      return `<p>${esc(a.job)}</p>${last.length ? `<h3>Recent checks</h3>${last.map((l) => plain(l.title, `${D.label(l.date)} · ${l.fix ? `${l.fix} to fix` : 'nothing to fix'}`, 'reviewer')).join('')}` : ''}<div class="st-acts"><button class="st-btn pri" type="button" data-open="reviewer">Check a draft</button></div>`;
    }
    if (a.id === 'community' && CM.community) {
      const waiting = CM.community.open().slice(0, 4);
      return `<p>${esc(a.job)}</p>${waiting.map((i) => tick(`community|done|${i.id}`, false, `${i.who ? '@' + i.who + ': ' : ''}${i.text}`, CM.community.draft(i) || 'skip it or answer in a video', a.col)).join('') || '<p class="st-empty">Nothing waiting. Add comments and DMs worth answering.</p>'}<div class="st-acts">${open('community', 'Open Community')}</div>`;
    }
    if (a.id === 'sales' && CM.sales) {
      const S = CM.sales;
      const f = CM.fmt;
      const m = D.today().slice(0, 7) + '-01';
      const qs = S.open().slice(0, 3);
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>This month</dt><dd>${S.count(m)} sale${S.count(m) === 1 ? '' : 's'} · ${f.usd0(S.gross(m))}</dd><dt>All time</dt><dd>${S.count()} · ${f.usd0(S.gross())}</dd></dl>${qs.length ? `<h3>Customer questions</h3>${qs.map((q) => tick(`sales|answered|${q.id}`, false, `${q.who || 'A customer'}: ${q.text}`, 'tick when answered', a.col)).join('')}` : ''}<div class="st-acts">${open('sales', 'Open Sales')}</div>`;
    }
    if (a.id === 'money' && CM.moneyDesk) {
      const M = CM.moneyDesk;
      const f = CM.fmt;
      const t = M.totals(D.today().slice(0, 7) + '-01');
      const y = M.totals(D.today().slice(0, 4) + '-01-01');
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>This month</dt><dd>${f.usd0(t.inc)} in · ${f.usd0(t.out)} out</dd><dt>This year</dt><dd>${f.usd0(y.profit)} profit</dd><dt>Set aside</dt><dd>${f.usd0(y.aside)} (${M.setAside()}%)</dd></dl><div class="st-acts">${open('money', 'Open Money')}</div>`;
    }
    if (a.id === 'deals' && CM.deals) {
      const X = CM.deals;
      const f = CM.fmt;
      const act = X.active();
      const due = act.filter((d) => d.stage === 'signed' && d.due).sort((p, q) => (p.due < q.due ? -1 : 1));
      return `<p>${esc(a.job)}</p>${act.length ? `<h3>Active</h3>${act.map((d) => (d.stage === 'signed' && d.due ? tick(`deals|posted|${d.id}`, false, `Post for ${d.brand}`, `due ${D.rel(d.due)} · #ad and the paid partnership label`, a.col) : plain(d.brand, [d.what, d.pay != null ? f.usd0(d.pay) : '', d.stage === 'posted' ? 'posted, not paid yet' : ''].filter(Boolean).join(' · '), 'deals'))).join('')}` : ''}${X.pipeline().length ? `<dl class="st-kv"><dt>In talks</dt><dd>${esc(X.pipeline().map((d) => d.brand).join(', '))}</dd></dl>` : ''}${!act.length && !X.pipeline().length && !due.length ? '<p class="st-empty">No brands yet.</p>' : ''}<div class="st-acts">${open('deals', 'Media kit and brands')}</div>`;
    }
    if (a.id === 'newsletter' && CM.newsletter) {
      const N = CM.newsletter;
      const n = N.subscribers();
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>Subscribers</dt><dd>${n != null ? n.toLocaleString('en-US') : 'None logged yet'}</dd><dt>This week</dt><dd>${N.sentThisWeek() ? 'Sent' : 'Not sent yet'}</dd></dl><div class="st-acts">${open('newsletter', N.status() === 'No list yet' ? 'Set it up' : 'This week’s email')}</div>`;
    }
    if (a.id === 'rules' && CM.rules) {
      const next = CM.rules.todo().slice(0, 4);
      return `<p>${esc(a.job)}</p>${next.map((i) => tick(`rules|done|${i.id}`, false, i.title, i.group, a.col)).join('') || '<p class="st-empty">Everything on the list is done.</p>'}<div class="st-acts">${open('rules', 'See all')}</div>`;
    }
    if (a.id === 'ads' && CM.ads) {
      const A = CM.ads;
      const f = CM.fmt;
      const c = A.caps();
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>Ready</dt><dd>${A.ready() ? 'Yes' : 'Not yet: sell without ads first'}</dd><dt>Caps</dt><dd>${c.daily != null ? `${f.usd0(c.daily)} a day · ${f.usd0(c.total)} total` : 'Not set'}</dd><dt>Spent</dt><dd>${f.usd0(A.spent())}</dd></dl><div class="st-acts">${open('ads', 'Open Ads')}</div>`;
    }
    if (a.id === 'jarvis') {
      const voice = CM.voice && CM.voice.canSpeak ? `<button class="st-btn" type="button" data-act="voice">${CM.voice.enabled ? 'Voice on' : 'Voice off'}</button>` : '';
      return `<p>${esc(a.job)}</p><div class="st-acts"><button class="st-btn pri" type="button" data-act="talk">${CM.voice && CM.voice.canListen ? 'Talk' : 'Type to Jarvis'}</button>${open('jarvis', 'Open the console')}${voice}</div>
        <dl class="st-kv" style="margin-top:14px"><dt>Answers</dt><dd>${CM.server && CM.server.claude ? 'Anything, with Claude on the server' : 'Status, bots and TikTok. Open questions need an Anthropic key on the server.'}</dd></dl>
        ${items.length ? `<h3>Waiting on you</h3>${itemsHTML(items.slice(0, 3), '')}${items.length > 3 ? `<button class="st-btn" type="button" data-act="wait">See all ${items.length}</button>` : ''}` : ''}`;
    }
    if (a.id === 'trader') {
      const mine = items.filter((w) => w.desk === 'trader');
      return `<p>${esc(a.job)}</p>${botRows()}${mine.length ? `<h3>Waiting on you</h3>${itemsHTML(mine, '')}` : ''}`;
    }
    if (a.id === 'watchdog') {
      const srv = CM.server ? 'Connected' : 'Not running: this page was opened without the Jarvis server';
      const rows = BOT_IDS.map((id) => {
        const p = proj(id);
        const h = health(id);
        return `<button class="st-row" type="button" data-open="${id}" style="--c:${h.ok ? 'var(--up)' : h.ok === false ? 'var(--down)' : 'var(--faint)'}"><i></i><div><b>${esc(p.name)}</b><span>${esc(h.text)}</span></div><em class="${h.ok ? 'ok' : h.ok === false ? 'bad' : ''}">${h.ok ? 'OK' : h.ok === false ? 'problem' : '…'}</em></button>`;
      }).join('');
      const lh = health('writer');
      const loopRow = `<button class="st-row" type="button" data-open="writer" style="--c:${lh.ok ? 'var(--up)' : lh.ok === false ? 'var(--down)' : 'var(--faint)'}"><i></i><div><b>Content loop</b><span>${esc(lh.text)}</span></div><em class="${lh.ok ? 'ok' : lh.ok === false ? 'bad' : ''}">${lh.ok ? 'OK' : lh.ok === false ? 'problem' : '…'}</em></button>`;
      return `<p>${esc(a.job)}</p><div class="st-rows">${rows}${loopRow}</div><h3>Server</h3><dl class="st-kv"><dt>Jarvis server</dt><dd>${esc(srv)}</dd><dt>Claude answers</dt><dd>${CM.server && CM.server.claude ? 'On' : 'Off: no Anthropic key on the server'}</dd></dl>`;
    }
    if (a.id === 'coach') {
      const C = CM.coach;
      const t = C.today();
      const streak = C.streak();
      return `<p>${esc(a.job)}</p><div class="st-seg" role="group" aria-label="Training today">${['trained', 'rest'].map((v) => `<button type="button" data-train="${v}" aria-pressed="${t.train === v}">${v === 'trained' ? 'Trained' : 'Rest day'}</button>`).join('')}</div>
        ${C.habits().map((h) => `<label class="st-habit"><input type="checkbox" data-habit="${h.id}"${t.done.includes(h.id) ? ' checked' : ''}><span>${esc(h.name)}</span></label>`).join('')}
        <dl class="st-kv" style="margin-top:12px"><dt>This week</dt><dd>Trained ${C.trainedThisWeek()} of the last 7 days</dd><dt>Streak</dt><dd>${streak} day${streak === 1 ? '' : 's'} checked in</dd></dl>
        <div class="st-acts">${open('coach', 'History and habits')}</div>`;
    }
    if (a.id === 'writer' && CM.writer) {
      const W = CM.writer;
      const n = W.counts();
      const from = D.add(D.today(), -1);
      const soon = W.items().filter((s) => s.status !== 'asked' && (!s.date || s.date >= from)).sort((x, y) => ((x.date || '9') < (y.date || '9') ? -1 : 1)).slice(0, 5);
      const label = (s) => (s.status === 'ok' ? (s.okBy === 'auto' ? 'Approved by Reviewer' : 'Ready to film') : { draft: 'Draft', fix: 'Being rewritten', stuck: 'Needs you' }[s.status]);
      const mine = items.filter((w) => w.desk === 'writer');
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>Ready</dt><dd>${n.ok} to film</dd><dt>Rewriting</dt><dd>${n.fix}</dd><dt>Need you</dt><dd>${n.need}</dd><dt>Asked</dt><dd>${n.asked} waiting</dd></dl>${mine.length ? `<h3>Waiting on you</h3>${itemsHTML(mine, '')}` : ''}${soon.map((s) => plain(s.title, [s.date ? D.label(s.date) : '', label(s)].filter(Boolean).join(' · '), 'writer')).join('')}${soon.length ? '' : `<p class="st-empty">No scripts yet. ${W.unscripted().length ? 'Ask for one on any idea.' : 'The content loop keeps the next 14 days written.'}</p>`}
        <div class="st-acts">${open('writer', 'Open scripts')}${open('content', 'Ideas board')}</div>`;
    }
    if (a.id === 'analyst') {
      const tk = CM.tiktok;
      const s = tk ? tk.stats() : {};
      const top = tk ? tk.top() : null;
      return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>Followers</dt><dd>${tk ? tk.compact(s.followers) : '—'}</dd><dt>Likes</dt><dd>${tk ? tk.compact(s.likes) : '—'}</dd>${top ? `<dt>Biggest</dt><dd>${esc(top.title)} · ${tk.compact(top.views)} views</dd>` : ''}</dl><div class="st-acts">${open('content', 'Open TikTok')}</div>`;
    }
    return `<p>${esc(a.job)}</p><dl class="st-kv"><dt>Needs</dt><dd>${esc(a.needs || '')}</dd></dl>`;
  }

  function renderPanel() {
    const P = $('st-panel');
    let html = '';
    if (panelMode === 'wait') html = `${head('Waiting on you', 'Only what needs your call')}<div style="height:12px"></div>${itemsHTML(items, 'Nothing waiting. Bot proposals and problems land here.')}`;
    else if (panelMode === 'later') {
      const row = (a) => `<div class="st-item later" style="--c:${a.col}"><div class="from"><i></i>${esc(a.role)}</div><div class="it">${esc(a.name)}</div><div class="is">${esc(a.job)}</div><div class="is" style="margin:0">Needs: ${esc(a.needs)}</div></div>`;
      html = `${head('Coming later', 'Planned desks, built one at a time')}<h3>Not set up yet</h3>${LATER.map(row).join('')}<h3>Not hired yet</h3>${HIRE.map(row).join('')}`;
    } else if (panelMode && by[panelMode]) {
      const a = by[panelMode];
      html = `${head(a.name, a.role, a.col)}${pill(a)}<div class="st-big">${esc(a.head)}</div>${deskBody(a)}`;
    }
    $('st-waitBtn').setAttribute('aria-expanded', String(panelMode === 'wait'));
    if (!html) {
      P.hidden = true;
      lastPanel = '';
      return;
    }
    P.hidden = false;
    // Only touch the DOM when something changed, so buttons and checkboxes don't flicker under the finger.
    if (html !== lastPanel) {
      P.innerHTML = html;
      lastPanel = html;
    }
  }

  function select(id) {
    sel = id && by[id] ? id : null;
    panelMode = id;
    refresh();
    focusOn(sel);
    if (sel) {
      const c = document.querySelector(`.st-card[data-id="${sel}"]`);
      if (c) c.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
    }
  }

  function refresh() {
    facts();
    renderStrip();
    renderPanel();
    syncLabels();
  }

  function bindUI() {
    $('st-strip').addEventListener('click', (e) => {
      const c = e.target.closest('.st-card');
      if (!c) return;
      if (c.dataset.id === 'later') return select(panelMode === 'later' ? null : 'later');
      select(sel === c.dataset.id ? null : c.dataset.id);
    });
    $('st-waitBtn').addEventListener('click', () => select(panelMode === 'wait' ? null : 'wait'));
    const P = $('st-panel');
    P.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.open) return opts.open(b.dataset.open);
      if (b.dataset.train) {
        CM.coach.setTrain(b.dataset.train);
        return refresh();
      }
      if (b.dataset.run) {
        const w = itemMap[b.dataset.run];
        const act = w && w.acts && w.acts[+b.dataset.i];
        if (!act) return;
        P.querySelectorAll(`[data-run="${CSS.escape(b.dataset.run)}"]`).forEach((x) => (x.disabled = true));
        try {
          await act.run();
        } finally {
          lastPanel = '';
          refresh();
        }
        return;
      }
      const act = b.dataset.act;
      if (act === 'close') select(null);
      else if (act === 'talk') opts.talk();
      else if (act === 'wait') select('wait');
      else if (act === 'plan-week' && CM.producer) {
        CM.producer.planWeek();
        refresh();
      }
      else if (act === 'scout-send' && CM.scout) {
        CM.scout.sendAll();
        refresh();
      }
      else if (act === 'voice') {
        CM.voice.setEnabled(!CM.voice.enabled);
        refresh();
      }
    });
    P.addEventListener('change', (e) => {
      const ck = e.target.closest('[data-check]');
      if (ck && CM.planner) {
        CM.planner.check(ck.dataset.check);
        return refresh();
      }
      const cb = e.target.closest('[data-habit]');
      if (!cb) return;
      CM.coach.toggleHabit(cb.dataset.habit);
      refresh();
    });
  }

  /* ---------- the room ---------- */
  let paused = false;
  let kick = () => {};
  let replay = () => {};

  function buildRoom() {
    const T = window.THREE;
    let ok = false;
    try {
      ok = !!T && !!document.createElement('canvas').getContext('webgl');
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      $('st-nogl').hidden = false;
      $('st-gl').hidden = true;
      return;
    }
    const canvas = $('st-gl');
    const renderer = new T.WebGLRenderer({ canvas, antialias: true });
    renderer.setClearColor(0x050506, 1);
    const scene = new T.Scene();
    const cam = new T.PerspectiveCamera(50, 1, 0.1, 600);
    const uni = { uTime: { value: 0 }, uPx: { value: 1 } };
    const DOT_FRAG = 'varying vec3 vC; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c,c); if (d > 0.25) discard; float a = 1.0 - d*4.0; gl_FragColor = vec4(vC, a*a*vA); }';
    const FLOOR_VERT = `uniform float uTime, uPx; attribute float aRand; varying vec3 vC; varying float vA;
      void main(){ vec3 p = position; float r = length(p.xz);
        p.y = sin(p.x*0.16 + uTime*0.25)*0.25 + sin(p.z*0.21 + p.x*0.07 - uTime*0.18)*0.2 - 0.05;
        vec4 mv = modelViewMatrix * vec4(p,1.0); gl_Position = projectionMatrix * mv;
        float warm = exp(-r*0.11); float ring = exp(-pow(r-14.0,2.0)*1.6)*0.9 + exp(-pow(r-9.5,2.0)*3.0)*0.25;
        vec3 side = p.x < 0.0 ? vec3(1.0,0.82,0.55) : vec3(0.62,0.8,1.0);
        vC = mix(mix(vec3(0.6,0.63,0.7), side, 0.18 + ring*0.4), vec3(1.0,0.86,0.58), warm);
        float tw = 0.5 + 0.5*sin(uTime*1.5 + aRand*60.0);
        vA = (0.13 + 1.1*warm + ring + 0.25*tw*step(0.9,aRand)) * smoothstep(36.0, 24.0, r);
        gl_PointSize = clamp(uPx*(0.8 + aRand*1.1)*24.0/-mv.z, 0.0, 5.0*uPx); }`;
    const GLOW_VERT = `uniform float uTime, uPx; attribute vec3 aCol; attribute float aSize; attribute float aRand; varying vec3 vC; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
        vC = aCol; vA = 0.65 + 0.35*sin(uTime*(0.6 + aRand*2.0) + aRand*50.0);
        gl_PointSize = clamp(uPx*aSize*(40.0/-mv.z), uPx*0.8, uPx*aSize*3.0); }`;
    const pmat = (vert) => new T.ShaderMaterial({ uniforms: uni, vertexShader: vert, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
    const glowPoints = (list) => {
      const n = list.length;
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      const size = new Float32Array(n);
      const rnd = new Float32Array(n);
      list.forEach((p, i) => {
        pos.set(p.pos, i * 3);
        col.set(p.col, i * 3);
        size[i] = p.size;
        rnd[i] = Math.random();
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('aCol', new T.BufferAttribute(col, 3));
      g.setAttribute('aSize', new T.BufferAttribute(size, 1));
      g.setAttribute('aRand', new T.BufferAttribute(rnd, 1));
      const pts = new T.Points(g, pmat(GLOW_VERT));
      pts.frustumCulled = false;
      return pts;
    };
    const randDir = () => {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      return [s * Math.cos(t), u, s * Math.sin(t)];
    };
    const glowTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      gr.addColorStop(0, 'rgba(255,250,235,1)');
      gr.addColorStop(0.12, 'rgba(255,236,190,0.85)');
      gr.addColorStop(0.35, 'rgba(255,205,130,0.3)');
      gr.addColorStop(0.7, 'rgba(255,170,90,0.05)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 256);
      return new T.CanvasTexture(c);
    })();
    const sprite = (col, sx, sy, op) => {
      const s = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: new T.Color(col), blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: op }));
      s.scale.set(sx, sy, 1);
      return s;
    };

    // floor: a disc of points, warm at the core, brighter along the ring of desks
    {
      const pos = [];
      const rnd = [];
      const step = reduced ? 0.7 : 0.48;
      for (let x = -36; x <= 36; x += step) {
        for (let z = -36; z <= 36; z += step) {
          const px = x + (Math.random() - 0.5) * step * 0.8;
          const pz = z + (Math.random() - 0.5) * step * 0.8;
          if (px * px + pz * pz > 36 * 36) continue;
          pos.push(px, 0, pz);
          rnd.push(Math.random());
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('aRand', new T.Float32BufferAttribute(rnd, 1));
      const pts = new T.Points(g, pmat(FLOOR_VERT));
      pts.frustumCulled = false;
      scene.add(pts);
    }
    // sky
    {
      const stars = [];
      for (let i = 0; i < (reduced ? 900 : 2000); i++) {
        const d = randDir();
        d[1] = Math.abs(d[1]) * 0.9 + 0.04;
        const r = 220 + Math.random() * 40;
        const b = 0.3 + Math.random() * 0.6;
        stars.push({ pos: [d[0] * r, d[1] * r - 20, d[2] * r], col: [b * 0.9, b * 0.93, b], size: 1 + Math.random() * 1.4 });
      }
      scene.add(glowPoints(stars));
    }
    // core glow under Jarvis
    [[22, 5, 0.55], [8, 2, 0.8], [3, 1, 1]].forEach(([sx, sy, op]) => {
      const s = sprite('#ffd98f', sx, sy, op);
      s.position.set(0, 0.3, 0);
      scene.add(s);
    });

    // the Librarian's brain: two lobes of folded light, a stem down to Jarvis
    const BRAIN_Y = 7.4;
    const brain = new T.Group();
    {
      const pts = [];
      const N = reduced ? 4000 : 7000;
      for (let i = 0; i < N; i++) {
        const h = i % 2 ? 1 : -1;
        const d = randDir();
        const fold = 1 + 0.08 * Math.sin(d[1] * 13 + d[2] * 9 + h) * Math.sin(d[0] * 7 + d[2] * 11);
        const shell = Math.random() < 0.78;
        const r = (shell ? 0.88 + Math.random() * 0.12 : Math.pow(Math.random(), 0.6) * 0.85) * fold;
        const x = h * 0.8 + d[0] * 1.25 * r * 1.2;
        const y = d[1] * 1.15 * r * 1.2;
        const z = d[2] * 1.7 * r * 1.2;
        if (h * x < 0.12) continue;
        const w = Math.random();
        const c = w > 0.97 ? [1, 0.82, 0.55] : w > 0.8 ? [0.92, 0.97, 1] : [0.45, 0.85, 1];
        const k = shell ? 0.45 : 0.3;
        pts.push({ pos: [x, y, z], col: c.map((v) => v * k), size: shell ? 1.2 + Math.random() * 1.1 : 1 + Math.random() });
      }
      for (let i = 0; i < 700; i++) {
        const t = Math.random();
        const j = 0.12 + (1 - t) * 0.05;
        pts.push({ pos: [(Math.random() - 0.5) * j, -1.1 - t * (BRAIN_Y - 2.9), (Math.random() - 0.5) * j], col: [0.4 * (1 - t * 0.5), 0.75, 0.95].map((v) => v * 0.5), size: 1.1 });
      }
      brain.add(glowPoints(pts));
      brain.add(sprite('#9ff0ff', 7, 5.5, 0.1));
      brain.position.set(0, BRAIN_Y, 0);
      scene.add(brain);
    }

    // figures, desks, beams
    const black = new T.MeshBasicMaterial({ color: 0x020203 });
    const figure = () => {
      const g = new T.Group();
      const body = new T.Mesh(new T.CylinderGeometry(0.15, 0.24, 0.95, 10), black);
      body.position.y = 0.6;
      const hd = new T.Mesh(new T.SphereGeometry(0.16, 12, 10), black);
      hd.position.y = 1.26;
      g.add(body, hd);
      return g;
    };
    const hits = [];
    for (const a of AG) {
      if (a.brain) {
        const hit = new T.Mesh(new T.SphereGeometry(3, 8, 6), new T.MeshBasicMaterial({ visible: false }));
        hit.position.set(0, BRAIN_Y, 0);
        hit.userData.id = a.id;
        scene.add(hit);
        hits.push(hit);
        a.ly = BRAIN_Y + 3;
        continue;
      }
      const col = new T.Color(a.col);
      const g = new T.Group();
      g.position.set(a.x, 0, a.z);
      if (a.id !== 'jarvis') g.lookAt(0, 0, 0);
      const v = {};
      if (!a.hire) g.add(figure());
      const tall = a.id === 'watchdog' ? 9 : a.id === 'jarvis' || !a.live ? 0 : 6.5;
      if (tall) {
        const bg = new T.BufferGeometry();
        bg.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, tall, 0], 3));
        bg.setAttribute('color', new T.Float32BufferAttribute([col.r, col.g, col.b, 0, 0, 0], 3));
        v.beam = new T.Line(bg, new T.LineBasicMaterial({ vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false }));
        g.add(v.beam);
      }
      v.foot = sprite(a.col, 3.4, 1.1, 0.8);
      v.foot.position.y = 0.08;
      g.add(v.foot);
      if (a.id !== 'jarvis') {
        // desk: top, legs and a little screen facing the figure
        const w = 0.8;
        const dz = 0.75;
        const y = 0.82;
        const L = [-w, y, dz - 0.3, w, y, dz - 0.3, w, y, dz - 0.3, w, y, dz + 0.3, w, y, dz + 0.3, -w, y, dz + 0.3, -w, y, dz + 0.3, -w, y, dz - 0.3,
          -w, y, dz - 0.3, -w, 0, dz - 0.3, w, y, dz - 0.3, w, 0, dz - 0.3, w, y, dz + 0.3, w, 0, dz + 0.3, -w, y, dz + 0.3, -w, 0, dz + 0.3];
        const dg = new T.BufferGeometry();
        dg.setAttribute('position', new T.Float32BufferAttribute(L, 3));
        v.desk = new T.LineSegments(dg, new T.LineBasicMaterial({ color: col, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
        g.add(v.desk);
        v.screen = new T.Mesh(new T.PlaneGeometry(0.8, 0.44), new T.MeshBasicMaterial({ color: col, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
        v.screen.position.set(0, 1.18, dz + 0.12);
        v.screen.rotation.x = -0.18;
        g.add(v.screen);
        const ring = [];
        for (let i = 0; i <= 48; i++) ring.push(Math.cos((i / 48) * Math.PI * 2), 0.06, Math.sin((i / 48) * Math.PI * 2));
        const rg = new T.BufferGeometry();
        rg.setAttribute('position', new T.Float32BufferAttribute(ring, 3));
        v.pulse = new T.Line(rg, new T.LineBasicMaterial({ color: col, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0 }));
        g.add(v.pulse);
      }
      const hit = new T.Mesh(new T.SphereGeometry(1.7, 8, 6), new T.MeshBasicMaterial({ visible: false }));
      hit.position.y = 1;
      hit.userData.id = a.id;
      g.add(hit);
      hits.push(hit);
      scene.add(g);
      a.v = v;
      a.ly = 1.95;
    }
    // the doorway posts either side of Reviewer
    {
      const r = by.reviewer;
      const c = new T.Color(r.col);
      const p = [];
      const cl = [];
      [-1, 1].forEach((s) => {
        const th = (r.th + s * 9) * D;
        p.push(9.5 * Math.sin(th), 0, 9.5 * Math.cos(th), 9.5 * Math.sin(th), 3.2, 9.5 * Math.cos(th));
        cl.push(c.r * 0.4, c.g * 0.4, c.b * 0.4, 0, 0, 0);
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(cl, 3));
      scene.add(new T.LineSegments(g, new T.LineBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false })));
    }
    // Watchdog's sweep around the edge of the room
    const SW = 360;
    const swCol = new Float32Array(SW * 3);
    const swGeo = new T.BufferGeometry();
    {
      const swPos = new Float32Array(SW * 3);
      for (let i = 0; i < SW; i++) {
        const t = (i / SW) * Math.PI * 2;
        swPos.set([25 * Math.sin(t), 0.1, 25 * Math.cos(t)], i * 3);
      }
      swGeo.setAttribute('position', new T.BufferAttribute(swPos, 3));
      swGeo.setAttribute('aCol', new T.BufferAttribute(swCol, 3));
      swGeo.setAttribute('aSize', new T.BufferAttribute(new Float32Array(SW).fill(2.2), 1));
      swGeo.setAttribute('aRand', new T.BufferAttribute(new Float32Array(SW).map(() => Math.random()), 1));
      const pts = new T.Points(swGeo, pmat(GLOW_VERT));
      pts.frustumCulled = false;
      scene.add(pts);
    }
    // hand-offs: arcs of light between working desks, with packets travelling along them
    const anchor = (a) => new T.Vector3(a.x, a.id === 'jarvis' ? 1.3 : 1.45, a.z);
    const arcs = LINKS.map(([f, t]) => {
      const A = anchor(by[f]);
      const B = anchor(by[t]);
      const mid = A.clone().add(B).multiplyScalar(0.5);
      mid.y += 1.5 + A.distanceTo(B) * 0.22;
      const curve = new T.QuadraticBezierCurve3(A, mid, B);
      const line = new T.Line(new T.BufferGeometry().setFromPoints(curve.getPoints(40)), new T.LineBasicMaterial({ color: new T.Color(by[f].col), transparent: true, opacity: 0.13, blending: T.AdditiveBlending, depthWrite: false }));
      scene.add(line);
      return { f, curve, off: Math.random(), c: new T.Color(by[f].col) };
    });
    const PK = arcs.length * 2;
    const pkPos = new Float32Array(PK * 3);
    const pkCol = new Float32Array(PK * 3);
    const pkGeo = new T.BufferGeometry();
    pkGeo.setAttribute('position', new T.BufferAttribute(pkPos, 3));
    pkGeo.setAttribute('aCol', new T.BufferAttribute(pkCol, 3));
    pkGeo.setAttribute('aSize', new T.BufferAttribute(new Float32Array(PK).fill(3.2), 1));
    pkGeo.setAttribute('aRand', new T.BufferAttribute(new Float32Array(PK).map(() => Math.random()), 1));
    const pkPts = new T.Points(pkGeo, pmat(GLOW_VERT));
    pkPts.frustumCulled = false;
    scene.add(pkPts);

    /* ---------- labels ---------- */
    let hover = null;
    const labelsEl = $('st-labels');
    for (const a of AG) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-lab';
      b.style.setProperty('--c', a.col);
      b.innerHTML = `<span class="nm">${esc(a.name)}</span><span class="mt"></span>`;
      b.addEventListener('click', () => select(sel === a.id ? null : a.id));
      b.addEventListener('pointerenter', () => (hover = a.id));
      b.addEventListener('pointerleave', () => (hover = null));
      labelsEl.appendChild(b);
      a.lab = b;
    }
    const floorLabs = [['Life', -95, 8.6], ['Business', 92, 8.6]].map(([t, th, R]) => {
      const s = document.createElement('span');
      s.className = 'st-floorlab';
      s.textContent = t;
      labelsEl.appendChild(s);
      return { s, p: new T.Vector3(R * Math.sin(th * D), 0.2, R * Math.cos(th * D)) };
    });
    syncLabels = () => {
      for (const a of AG) {
        const cls = `st-lab ${a.st}${hover === a.id ? ' hov' : ''}${sel === a.id ? ' sel' : ''}`;
        const mt = a.lab.lastChild;
        if (a.lab.className !== cls || mt.textContent !== (a.head || '')) {
          a.lab.className = cls;
          mt.textContent = a.head || '';
          a.w = 0;
        }
      }
    };

    /* ---------- camera ---------- */
    let W = 1;
    let H = 1;
    const view = { yaw: 0.12, pitch: 0.5, r: 40 };
    const camPos = new T.Vector3(-30, 70, 95);
    const look = new T.Vector3(0, 2, 0);
    const wantPos = new T.Vector3();
    const wantLook = new T.Vector3(0, 2, 0);
    let focus = null;
    let ease = 1.6;
    const portrait = () => W / H < 0.8;
    function resize() {
      W = innerWidth;
      H = innerHeight;
      const px = Math.min(devicePixelRatio || 1, 2);
      renderer.setPixelRatio(px);
      uni.uPx.value = px;
      renderer.setSize(W, H, false);
      cam.aspect = W / H;
      cam.fov = portrait() ? 66 : 48;
      cam.updateProjectionMatrix();
      for (const a of AG) a.w = 0;
    }
    addEventListener('resize', resize);
    resize();
    if (portrait()) view.r = 62;
    focusOn = (id) => {
      focus = id;
      ease = 2.4;
    };
    function wanted() {
      if (focus) {
        const a = by[focus];
        if (a.brain) {
          wantLook.set(0, BRAIN_Y - 0.5, 0);
          wantPos.set(0, BRAIN_Y + 3, 13);
        } else if (a.id === 'jarvis') {
          wantLook.set(0, 2.5, 0);
          wantPos.set(0, 6, 12);
        } else {
          const out = new T.Vector3(a.x, 0, a.z).normalize();
          wantLook.set(a.x, 1.2, a.z);
          wantPos.set(a.x - out.x * 12, 6, a.z - out.z * 12);
        }
        // keep the desk clear of the panel: right side on wide screens, bottom sheet on phones
        const right = new T.Vector3().subVectors(wantLook, wantPos).cross(new T.Vector3(0, 1, 0)).normalize();
        if (portrait() || W < 640) wantLook.y -= 4.4;
        else wantLook.addScaledVector(right, 2.6);
        return;
      }
      const cp = Math.cos(view.pitch);
      wantLook.set(0, portrait() ? 11 : 2, 0);
      wantPos.set(Math.sin(view.yaw) * view.r * cp, Math.sin(view.pitch) * view.r + 2, Math.cos(view.yaw) * view.r * cp);
    }
    replay = () => {
      select(null);
      camPos.set(-30, 70, 95);
      look.set(0, 2, 0);
      ease = 1.2;
      view.yaw = 0.12;
      view.pitch = 0.5;
      view.r = portrait() ? 62 : 40;
    };

    /* ---------- input ---------- */
    const ray = new T.Raycaster();
    const mouse = new T.Vector2(-9, -9);
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, moved: 0 };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        /* ignore */
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      mouse.set((e.clientX / W) * 2 - 1, -(e.clientY / H) * 2 + 1);
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.moved > 6) {
        if (focus) select(null);
        view.yaw -= dx * 0.005;
        view.pitch = Math.min(1.2, Math.max(0.16, view.pitch + dy * 0.003));
        canvas.style.cursor = 'grabbing';
      }
    });
    canvas.addEventListener('pointerup', () => {
      if (drag && drag.moved < 6) {
        ray.setFromCamera(mouse, cam);
        const h = ray.intersectObjects(hits, false);
        if (h.length) select(h[0].object.userData.id);
        else if (panelMode) select(null);
      }
      drag = null;
      canvas.style.cursor = hover ? 'pointer' : 'grab';
    });
    canvas.addEventListener('pointercancel', () => (drag = null));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (focus) select(null);
      view.r = Math.min(80, Math.max(20, view.r + e.deltaY * 0.03));
    }, { passive: false });

    /* ---------- frame ---------- */
    const v3 = new T.Vector3();
    let last = performance.now();
    let t = 0;
    let raf = 0;
    function frame(now) {
      raf = 0;
      if (paused) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      uni.uTime.value = t;
      if (!drag && !focus && !reduced) view.yaw += dt * 0.018;
      wanted();
      const k = reduced ? 1 : 1 - Math.exp(-dt * ease);
      camPos.lerp(wantPos, k);
      look.lerp(wantLook, k);
      if (ease < 3.2) ease += dt * 0.6;
      cam.position.copy(camPos);
      cam.lookAt(look);

      if (!drag) {
        ray.setFromCamera(mouse, cam);
        const h = ray.intersectObjects(hits, false);
        const hv = h.length ? h[0].object.userData.id : null;
        if (hv !== hover && !document.querySelector('.st-lab:hover')) hover = hv;
        canvas.style.cursor = hover ? 'pointer' : 'grab';
      }

      for (const a of AG) {
        const v = a.v;
        if (!v) continue;
        const s = a.st;
        const lit = s === 'on' ? 1 : s === 'wait' ? 0.6 + 0.4 * Math.sin(t * 4) : 0;
        const boost = hover === a.id || sel === a.id ? 1.25 : 1;
        if (v.beam) v.beam.material.opacity = Math.min(1, lit * 0.85 * boost);
        v.foot.material.opacity = s === 'hire' ? 0 : s === 'off' ? 0.1 : Math.min(1, (0.25 + 0.6 * lit) * boost);
        if (v.desk) v.desk.material.opacity = s === 'hire' ? 0.1 : s === 'off' ? 0.18 : 0.5;
        if (v.screen) v.screen.material.opacity = s === 'hire' || s === 'off' ? 0.02 : 0.2 + 0.1 * Math.sin(t * 6.3 + a.x) * Math.sin(t * 2.7 + a.z);
        if (v.pulse) {
          const f = (t * 0.6 + (a.x + 20) * 0.03) % 1;
          v.pulse.scale.setScalar(0.6 + f * 2.6);
          v.pulse.material.opacity = s === 'wait' ? (1 - f) * 0.8 : 0;
        }
      }
      arcs.forEach((r, i) => {
        for (let j = 0; j < 2; j++) {
          const q = i * 2 + j;
          const u = (t * 0.16 + r.off + j * 0.5) % 1;
          const p = r.curve.getPoint(u);
          pkPos.set([p.x, p.y, p.z], q * 3);
          const b = Math.sin(u * Math.PI);
          pkCol.set([r.c.r * b, r.c.g * b, r.c.b * b], q * 3);
        }
      });
      pkGeo.attributes.position.needsUpdate = true;
      pkGeo.attributes.aCol.needsUpdate = true;
      const sweep = (t * 0.5) % (Math.PI * 2);
      for (let i = 0; i < SW; i++) {
        let d = (i / SW) * Math.PI * 2 - sweep;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const b = d < 0 ? Math.exp(d * 2.2) * 0.9 : Math.exp(-d * 30) * 0.9;
        swCol.set([b * 0.5, b * 0.19, b * 0.17], i * 3);
      }
      swGeo.attributes.aCol.needsUpdate = true;
      brain.rotation.y = t * 0.12;
      brain.position.y = BRAIN_Y + Math.sin(t * 0.8) * 0.15;

      // labels: project, then nudge overlapping ones upward (nearest keep their spot)
      const shown = [];
      for (const a of AG) {
        v3.set(a.x, a.ly, a.z).project(cam);
        const on = v3.z < 1 && Math.abs(v3.x) < 1.15 && Math.abs(v3.y) < 1.15;
        a.lab.style.visibility = on ? 'visible' : 'hidden';
        a.lab.style.opacity = focus && focus !== a.id ? 0.35 : '';
        const hv = hover === a.id;
        const sl = sel === a.id;
        if (a.lab.classList.contains('hov') !== hv || a.lab.classList.contains('sel') !== sl) {
          a.lab.classList.toggle('hov', hv);
          a.lab.classList.toggle('sel', sl);
          a.w = 0;
        }
        if (a.hire && !hv && !sl) continue;
        if (on) shown.push({ a, x: (v3.x * 0.5 + 0.5) * W, y: (-v3.y * 0.5 + 0.5) * H, z: v3.z });
      }
      shown.sort((p, q) => (p.a.id === focus ? -1 : q.a.id === focus ? 1 : p.z - q.z));
      const boxes = [];
      for (const L of shown) {
        if (!L.a.w) {
          L.a.w = L.a.lab.offsetWidth;
          L.a.h = L.a.lab.offsetHeight;
        }
        const w = L.a.w;
        const h = L.a.h;
        for (let n = 0; n < 10; n++) {
          const hit = boxes.find((b) => Math.abs(b.x - L.x) < (b.w + w) / 2 + 2 && L.y - h < b.y + 1 && L.y > b.y - b.h - 1);
          if (!hit) break;
          L.y = hit.y - hit.h - 3;
        }
        boxes.push({ x: L.x, y: L.y, w, h });
        L.a.lab.style.transform = `translate(${L.x.toFixed(1)}px,${L.y.toFixed(1)}px) translate(-50%,-100%)`;
      }
      for (const f of floorLabs) {
        v3.copy(f.p).project(cam);
        f.s.style.visibility = v3.z < 1 ? 'visible' : 'hidden';
        f.s.style.transform = `translate(${((v3.x * 0.5 + 0.5) * W).toFixed(1)}px,${((-v3.y * 0.5 + 0.5) * H).toFixed(1)}px) translate(-50%,-50%)`;
        f.s.style.opacity = focus ? 0 : 1;
      }
      renderer.render(scene, cam);
      raf = requestAnimationFrame(frame);
    }
    kick = () => {
      if (raf || paused) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    kick();
  }

  CM.studio = {
    init(o) {
      opts = { ...opts, ...o };
      bindUI();
      // Replay entry plays the intro again (or, with no intro to play, just the camera's way in).
      $('st-replay').addEventListener('click', () => (opts.replay && opts.replay()) || replay());
      buildRoom();
      refresh();
    },
    refresh,
    /** The camera's way into the room, as the intro fades. */
    arrive: () => replay(),
    /** How many things are waiting on the owner (for the spoken welcome). */
    count: () => {
      facts();
      return items.length;
    },
    /** Stop drawing while a full page covers the room (saves the phone's battery). */
    setPaused(p) {
      paused = !!p;
      if (!paused) kick();
    },
    /** Esc: close the side panel if one is open. Returns true if it closed something. */
    escape() {
      if (!panelMode) return false;
      select(null);
      return true;
    },
  };
})();
