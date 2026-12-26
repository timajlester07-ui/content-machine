/*
 * The Studio: Jarvis's home page. Three floors, one on screen at a time: the Main office
 * (Jarvis's Central Intel at the far end, the life and business desks in glass rooms down both
 * sides of an aisle with a stream), the Social office (the Librarian's hub and every social
 * desk) and the YouTube floor (Idea Dump and the cartoon desks, in a cartoon store).
 * Door rooms lead between them. Every desk works and reads real data from its page:
 *   Jarvis (talk or type), Planner (today from every desk), Trader (the four paper bots),
 *   Coach (daily check-in), School, Wallet, Writer and Analyst (TikTok), Scout (ranked ideas),
 *   Producer (posting plan), Reviewer (checks drafts), Community (comments and DMs),
 *   Maker (what you sell), Sales & Support, Money (business money), Deals (sponsors),
 *   Newsletter, Rules (business setup), Ads (capped tests), Librarian (voice guide and memory),
 *   Watchdog (bot health). Nothing here invents numbers, and nothing posts, sends, sells or spends.
 *
 * CM.studio.init({ open, talk, replay }) builds the room; app.js calls refresh() every second.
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
    { id: 'coach', name: 'Coach', role: 'Training and habits', col: '#ffb03b', live: true, open: 'coach', job: 'Food by photo or text against your targets, and one tap a day: trained or rest, and which habits you hit.' },
    { id: 'wallet', name: 'Wallet', role: 'Personal money', col: '#43d99a', live: true, open: 'wallet', job: 'Logs spending from your email, plans savings and trips. Look-only: it never connects to your bank or moves money.' },
    { id: 'career', name: 'Career', role: 'Jobs and internships', col: '#8fd0a0', live: true, open: 'career', job: 'Banking, finance and accounting jobs and internships, with each application written for you to proofread. Nothing is sent until you tap Approve; then Claude in Chrome applies on company sites and you tap Submit on LinkedIn, Indeed and Handshake.' },
    { id: 'trader', name: 'Trader', role: 'The trading desk', col: '#b48cff', live: true, job: 'Your four paper bots in one place. Tap a bot to open its full page. Paper money only.' },
    { id: 'writer', name: 'Writer', role: 'Full scripts', col: '#ff8fb1', live: true, open: 'writer', job: 'A full script for every post: what to say, the first-frame text, shots and caption, in your voice. The content loop keeps the next 14 days written, six runs a day. Reviewer approves the clean ones on its own and sends the rest back to be rewritten; after 3 tries one waits for you.' },
    { id: 'scout', name: 'Scout', role: 'Research and trends', col: '#4fc3ff', live: true, open: 'scout', job: 'Ranked video ideas from research, with the hook and why each should work. The content loop researches six times a day, re-ranks the list and writes scripts from the top ideas.' },
    { id: 'analyst', name: 'TikTok', role: 'Your numbers', col: '#8be37a', live: true, open: 'content', job: 'Your TikTok numbers: followers, likes and your best videos. Later: a weekly report on what worked.' },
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
    { id: 'ytdump', name: 'Idea Dump', role: 'Where your ideas go', col: '#ffc94d', live: true, open: 'ytdump', job: 'Type or say anything funny that happened. Every dump becomes a cartoon script on its own; a rant can become a few.' },
    { id: 'ytscout', name: 'Cartoon Scout', role: 'Finds what annoys everybody', col: '#5ec8f2', live: true, open: 'ytscout', job: 'About ten new relatable ideas a day for the YouTube cartoons. The best ones become scripts on their own; Nah means never again.' },
    { id: 'ytwriter', name: 'Cartoon Writer', role: 'Cartoon scripts', col: '#ff7f6e', live: true, open: 'ytwriter', job: 'Turns every idea into a finished script: who says what, every shot, the twist, and the YouTube title and description. It checks its own work and hands it to Producer.' },
    { id: 'ytproducer', name: 'Cartoon Producer', role: 'Makes the videos', col: '#7ed39a', live: true, open: 'ytproducer', job: 'Takes the next script and makes the whole video by itself: voices, set, animation. Your fixes go first, and it never waits for you: finished ones line up at Reviewer.' },
    { id: 'yteditor', name: 'Cartoon Editor', role: 'Captions, sound, checks', col: '#ff9ec4', live: true, open: 'yteditor', job: 'Puts the captions and sound on, checks the finished video, and sends it to Reviewer. What you want fixed comes back here.' },
    { id: 'ytreviewer', name: 'Cartoon Reviewer', role: 'You watch, then save or fix', col: '#b79bf0', live: true, open: 'ytreviewer', job: 'Finished videos wait here for you. Like it? Save it and post it. Don’t? Say what to fix and it comes back redone.' },
    // The doors between the offices
    { id: 'social', name: 'Social Media', role: 'The social office', col: '#ff5fa2', live: true, door: 'social', job: 'Scout, Writer, Reviewer, Editor, Producer, TikTok, Community, Newsletter, Deals and Ads work on their own floor.' },
    { id: 'youtube', name: 'YouTube', role: 'The cartoon floor', col: '#ffc94d', live: true, door: 'youtube', job: 'The faceless YouTube channel: ideas go in, finished cartoons come out. Scout, Writer, Producer, Editor, then you on the Reviewer desk.' },
    { id: 'ytback', name: 'Social Media', role: 'Back to the social office', col: '#ff5fa2', live: true, door: 'social', job: 'Scout, Writer, Reviewer, Editor, Producer, TikTok, Community, Newsletter, Deals and Ads.' },
    { id: 'main', name: 'Main office', role: 'Back to the main office', col: '#9fc4ff', live: true, door: 'main', job: 'Jarvis, Planner, Coach, School, Wallet, Career, Trader, Watchdog and the business desks.' },
  ];
  const by = Object.fromEntries(AG.map((a) => [a.id, a]));

  /* ---------- the offices ---------- */
  // Each office: a hub room at the far end and glass rooms down both sides of the aisle, the doors to the other offices last.
  // slots: which of the 12 rooms each desk takes (left, right, left…, far end first), when it isn't just the first ones.
  const OFFICES = {
    main: { label: 'Main office', hub: 'jarvis', rooms: ['planner', 'coach', 'school', 'wallet', 'career', 'trader', 'watchdog', 'maker', 'sales', 'money', 'rules', 'social'] },
    social: { label: 'Social', hub: 'librarian', rooms: ['scout', 'writer', 'reviewer', 'editor', 'producer', 'analyst', 'community', 'newsletter', 'deals', 'ads', 'main', 'youtube'] },
    youtube: { label: 'YouTube', hub: 'ytdump', rooms: ['ytscout', 'ytwriter', 'ytproducer', 'yteditor', 'ytreviewer', 'ytback'], slots: [2, 3, 4, 5, 6, 10] },
  };
  for (const [o, f] of Object.entries(OFFICES)) for (const id of [f.hub, ...f.rooms]) by[id].office = o;
  // The door you take in each office to get to another one (Main and YouTube are both next to Social).
  const DOOR = { main: { social: 'social', youtube: 'social' }, social: { main: 'main', youtube: 'youtube' }, youtube: { social: 'ytback', main: 'ytback' } };
  const DESKS = AG.filter((a) => !a.door);
  const LIVE = DESKS.filter((a) => a.live).map((a) => a.id);
  const LATER = AG.filter((a) => !a.live && !a.hire);
  const HIRE = AG.filter((a) => a.hire);
  let office = 'main';
  const orderOf = (o) => [OFFICES[o].hub, ...OFFICES[o].rooms];
  // Hand-offs: arcs between desks. A hand-off to another office ends at this office's door.
  const LINKS = [['analyst', 'writer'], ['writer', 'jarvis'], ['analyst', 'jarvis'], ['coach', 'jarvis'], ['trader', 'jarvis'], ['watchdog', 'jarvis'], ['watchdog', 'trader'], ['scout', 'writer'], ['writer', 'reviewer'], ['reviewer', 'jarvis'], ['school', 'planner'], ['coach', 'planner'], ['planner', 'jarvis'], ['wallet', 'jarvis'], ['career', 'planner'], ['career', 'jarvis'], ['writer', 'producer'], ['producer', 'planner'], ['producer', 'editor'], ['reviewer', 'editor'], ['maker', 'sales'], ['sales', 'money'], ['money', 'jarvis'], ['community', 'writer'], ['community', 'deals'], ['deals', 'money'], ['ads', 'money'], ['newsletter', 'sales'], ['rules', 'money'], ['librarian', 'writer'], ['librarian', 'scout'], ['ytdump', 'ytwriter'], ['ytscout', 'ytwriter'], ['ytwriter', 'ytproducer'], ['ytproducer', 'yteditor'], ['yteditor', 'ytreviewer'], ['ytreviewer', 'jarvis']].filter(([f, t]) => by[f].live && by[t].live);
  const linksIn = (o) => {
    const seen = new Set();
    const out = [];
    for (const [f, t] of LINKS) {
      const a = by[f].office === o ? f : DOOR[o][by[f].office];
      const b = by[t].office === o ? t : DOOR[o][by[t].office];
      const k = a + '>' + b;
      if (a === b || seen.has(k) || (by[f].office !== o && by[t].office !== o)) continue;
      seen.add(k);
      out.push([a, b]);
    }
    return out;
  };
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
    by.ytdump.head = safe(() => CM.tube.dumpStatus(), 'Type or say anything funny');
    by.ytscout.head = safe(() => CM.tube.scoutStatus(), 'No ideas yet');
    by.ytwriter.head = safe(() => CM.tube.writerStatus(), 'No scripts yet');
    by.ytreviewer.head = safe(() => CM.tube.reviewerStatus(), 'Nothing to watch yet');
    by.ytproducer.head = safe(() => CM.tube.producerStatus(), 'Nothing in line');
    by.yteditor.head = safe(() => CM.tube.editorStatus(), 'No videos yet');
    by.analyst.head = tk ? `${tk.compact(tk.stats().followers)} followers` : 'TikTok numbers';
    by.watchdog.head = bad ? `${bad} problem${bad > 1 ? 's' : ''}` : checking ? 'Checking the bots' : `All ${BOT_IDS.length} bots OK`;
    for (const a of AG) {
      if (!a.live) a.head = a.hire ? 'Not hired yet' : 'Not set up yet';
      else a.st = items.some((w) => w.desk === a.id) ? 'wait' : 'on';
    }
    // Each door says how the office behind it is doing, and blinks when a desk there needs you.
    for (const d of AG.filter((a) => a.door)) {
      const there = orderOf(d.door).filter((id) => !by[id].door);
      const need = there.filter((id) => by[id].st === 'wait').length;
      d.st = need ? 'wait' : 'on';
      d.head = need ? `${need} desk${need > 1 ? 's' : ''} need${need > 1 ? '' : 's'} you` : `${there.length} desks · tap to go in`;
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
  let stripH = 160; // the two rows of cards; the room is framed in the space above them

  function renderStrip() {
    const card = (a) => `<button class="st-card ${a.st}${a.door ? ' door' : ''}${sel === a.id ? ' sel' : ''}" type="button" data-id="${a.id}" style="--c:${a.col}"><span class="cn"><i></i>${esc(a.name)}${a.door ? ' <b aria-hidden="true">→</b>' : ''}</span><span class="ch">${esc(a.head)}</span></button>`;
    const html =
      orderOf(office).map((id) => card(by[id])).join('') +
      (LATER.length + HIRE.length
        ? `<span class="st-sep" aria-hidden="true"></span><button class="st-card later${panelMode === 'later' ? ' sel' : ''}" type="button" data-id="later" style="--c:#8b8a85"><span class="cn"><i></i>Coming later</span><span class="ch">${LATER.length + HIRE.length} desks to build</span></button>`
        : '');
    if (html !== lastStrip) {
      $('st-strip').innerHTML = html;
      lastStrip = html;
    }
    // The side panel and caption sit just above the cards, however tall the two rows end up.
    const sh = $('st-strip').offsetHeight;
    if (sh) stripH = sh;
    if (sh && document.documentElement.style.getPropertyValue('--st-strip') !== sh + 'px') document.documentElement.style.setProperty('--st-strip', sh + 'px');
    $('st-waitN').textContent = items.length;
    $('st-waitN').classList.toggle('zero', !items.length);
    const need = DESKS.filter((a) => a.st === 'wait').length;
    document.querySelectorAll('#st-tabs [data-office]').forEach((t) => {
      const on = t.dataset.office === office;
      if (t.getAttribute('aria-pressed') !== String(on)) t.setAttribute('aria-pressed', String(on));
      const n = orderOf(t.dataset.office).filter((id) => !by[id].door && by[id].st === 'wait').length;
      const nEl = t.querySelector('.n');
      if (nEl && nEl.textContent !== (n ? String(n) : '')) nEl.textContent = n ? String(n) : '';
    });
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
        ${fu.length ? `<h3>Today</h3>${fu.map((x) => (x.id.startsWith('fu-') ? tick(`career|followed|${x.job}`, false, x.title, x.sub, a.col) : x.id.startsWith('rs-') ? tick(`career|step|${x.step}`, false, x.title, x.sub, a.col) : plain(x.title, x.sub, 'career'))).join('')}` : ''}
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
    if (/^yt/.test(a.id) && CM.tube) {
      const T = CM.tube;
      const list =
        a.id === 'ytdump' ? T.dumps().slice(0, 5).map((d) => plain(d.text.slice(0, 120), d.scripts.length ? 'script ready' : `waiting for the ${T.nextRun()} run`, 'ytdump'))
        : a.id === 'ytscout' ? T.ideas().slice(0, 6).map((i) => plain(i.title, i.script ? 'script ready' : i.gag, 'ytscout'))
        : a.id === 'ytreviewer' ? [...T.toWatch().map((s) => plain(s.title, 'ready to watch', 'ytreviewer')), ...T.saved().map((s) => plain(s.title, 'saved, ready to post', 'ytreviewer'))].slice(0, 6)
        : a.id === 'ytproducer' ? [...(T.making() ? [plain(T.making().title, `being made · ${T.making().making.pct}%`, 'ytproducer')] : []), ...T.plan().map((s) => plain(s.title, s.status === 'fix' ? 'your fix' : 'in line', 'ytproducer'))].slice(0, 6)
        : a.id === 'yteditor' ? T.edited().slice(0, 6).map((s) => plain(s.title, `version ${s.cut} · ${(s.proof || []).filter((q) => q.ok).length} checks passed`, 'yteditor'))
        : T.ready().slice(-6).reverse().map((s) => plain(s.title, `about ${T.secs(s)} seconds`, 'ytwriter'));
      const [none, label] = { ytdump: ['Nothing dumped yet.', 'Dump an idea'], ytscout: ['No ideas yet. Scout’s first list comes with the next morning run.', 'Open Scout'], ytwriter: ['No scripts yet. Dump an idea to get one.', 'Open scripts'], ytreviewer: ['No finished videos yet.', 'Watch videos'], ytproducer: ['Every new script lands here by itself.', 'Open Producer'], yteditor: ['No videos yet.', 'Open Editor'] }[a.id];
      return `<p>${esc(a.job)}</p>${list.join('') || `<p class="st-empty">${none}</p>`}<div class="st-acts"><button class="st-btn pri" type="button" data-open="${a.id}">${label}</button></div>`;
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
        ${CM.food ? `<h3>Food today</h3><p class="st-food">${esc(CM.food.status())}</p>` : ''}
        <div class="st-acts">${open('coach', CM.food ? 'Log food, history and habits' : 'History and habits')}</div>`;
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

  /** Go to another floor: the panel closes, the cards and tags change, the room fades across. */
  let onOffice = () => {};
  function goOffice(o) {
    if (!OFFICES[o]) return;
    const changed = o !== office;
    office = o;
    sel = null;
    panelMode = null;
    refresh();
    focusOn(null);
    if (changed) onOffice(o);
  }

  function select(id) {
    if (id && by[id] && by[id].door) return goOffice(by[id].door);
    if (id && by[id] && by[id].office && by[id].office !== office) goOffice(by[id].office);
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
    $('st-tabs').addEventListener('click', (e) => {
      const t = e.target.closest('[data-office]');
      if (t) goOffice(t.dataset.office);
    });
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

  // The floor plan, in metres. The aisle runs down the middle; the hub room sits at the far end (−z);
  // the near end (+z) is the open entrance the camera looks in from. Six glass rooms down each side.
  const PLAN = { aisle: 4.5, wall: 14.5, depth: 5.6, z0: -15, h: 2.6, hubZ: -16, back: -25, front: 21.5 };
  function layout() {
    for (const f of Object.values(OFFICES)) {
      Object.assign(by[f.hub], { side: 0, cx: 0, cz: -20.4, fx: 0, fz: -18.8, lx: 0, ly: 2.75, lz: -18.8 });
      f.rooms.forEach((id, n) => {
        const i = f.slots ? f.slots[n] : n;
        const side = i % 2 ? 1 : -1;
        const row = Math.floor(i / 2);
        const cx = (side * (PLAN.aisle + PLAN.wall)) / 2;
        const cz = PLAN.z0 + PLAN.depth * (row + 0.5);
        const a = by[id];
        Object.assign(a, { side, row, cx, cz, fx: cx - side * 1.6, fz: cz, lx: a.door ? cx + side * 2.6 : cx - side * 1.6, ly: a.door ? 3.5 : 2.6, lz: cz });
      });
    }
  }
  layout();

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
    renderer.setClearColor(0x0b1220, 1);
    const scene = new T.Scene();
    const cam = new T.PerspectiveCamera(50, 1, 0.5, 400);
    const uni = { uTime: { value: 0 }, uPx: { value: 1 } };
    scene.add(new T.HemisphereLight(0xffffff, 0xaab4c3, 0.8));
    const sun = new T.DirectionalLight(0xffffff, 0.55);
    sun.position.set(10, 24, 14);
    scene.add(sun);

    /* --- small helpers --- */
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; // the same city every visit
    const lam = (color, extra) => new T.MeshLambertMaterial({ color, ...extra });
    const flat = (color, extra) => new T.MeshBasicMaterial({ color, ...extra });
    const box = (w, h, d, x, y, z) => new T.BoxGeometry(w, h, d).translate(x, y, z);
    // Many boxes in one material, drawn as one mesh.
    const merge = (geos, mat) => {
      const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
      const n = parts.reduce((s, g) => s + g.attributes.position.count, 0);
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      let o = 0;
      for (const g of parts) {
        pos.set(g.attributes.position.array, o * 3);
        nor.set(g.attributes.normal.array, o * 3);
        o += g.attributes.position.count;
      }
      const out = new T.BufferGeometry();
      out.setAttribute('position', new T.BufferAttribute(pos, 3));
      out.setAttribute('normal', new T.BufferAttribute(nor, 3));
      return new T.Mesh(out, mat);
    };
    const canvasTex = (w, h, draw) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new T.CanvasTexture(c);
      t.anisotropy = 4;
      return t;
    };
    const soft = canvasTex(128, 128, (g) => {
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(20,28,45,0.55)');
      gr.addColorStop(0.6, 'rgba(20,28,45,0.18)');
      gr.addColorStop(1, 'rgba(20,28,45,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    });
    const shadow = (w, d, x, z) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, d), flat(0xffffff, { map: soft, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.02, z);
      return m;
    };
    const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

    /* --- the shell both offices share: floor, window walls, glass rooms, the stream and its trees --- */
    const shell = new T.Group();
    scene.add(shell);
    const W2 = PLAN.wall;
    const L = PLAN.front - PLAN.back;
    const midZ = (PLAN.front + PLAN.back) / 2;
    const grid = canvasTex(256, 256, (g) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(120,135,160,0.12)';
      g.lineWidth = 3;
      g.strokeRect(0, 0, 256, 256);
    });
    grid.wrapS = grid.wrapT = T.RepeatWrapping;
    grid.repeat.set((W2 * 2) / 2, L / 2);
    const floorMat = lam(0xe9edf2, { map: grid });
    const floor = new T.Mesh(new T.PlaneGeometry(W2 * 2, L), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, midZ);
    shell.add(floor);
    shell.add(merge([box(W2 * 2 + 0.3, 0.6, L + 0.3, 0, -0.33, midZ)], lam(0x9aa6b8)));

    // the city outside the windows
    const city = canvasTex(2048, 512, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#081028');
      sky.addColorStop(0.65, '#16285a');
      sky.addColorStop(1, '#2c4680');
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) {
        g.fillStyle = `rgba(255,255,255,${0.3 + rnd() * 0.5})`;
        g.fillRect(rnd() * w, rnd() * h * 0.4, 2, 2);
      }
      let x = 0;
      while (x < w) {
        const bw = 50 + rnd() * 110;
        const bh = 140 + rnd() * 240;
        g.fillStyle = '#1a2b58';
        g.fillRect(x, h - bh, bw, bh);
        x += bw + 3;
      }
      x = -20;
      while (x < w) {
        const bw = 70 + rnd() * 130;
        const bh = 90 + rnd() * 300;
        g.fillStyle = '#0c1734';
        g.fillRect(x, h - bh, bw, bh);
        for (let wy = h - bh + 12; wy < h - 8; wy += 15) {
          for (let wx = x + 8; wx < x + bw - 10; wx += 13) {
            if (rnd() < 0.42) {
              g.fillStyle = rnd() < 0.82 ? '#ffd27a' : '#a9dcff';
              g.globalAlpha = 0.45 + rnd() * 0.55;
              g.fillRect(wx, wy, 6, 8);
              g.globalAlpha = 1;
            }
          }
        }
        x += bw + 6;
      }
    });
    city.wrapS = T.RepeatWrapping;
    const WALL_H = 5.2;
    const frameMat = lam(0xdfe5ec);
    // A window wall shows only from inside, so the camera always sees into the room over it.
    const walls = [];
    const windowWall = (len, pos, rotY, normal) => {
      const g = new T.Group();
      const tex = city.clone();
      tex.needsUpdate = true;
      tex.repeat.set(len / 26, 1);
      tex.offset.x = rnd();
      const pane = new T.Mesh(new T.PlaneGeometry(len, WALL_H), flat(0xffffff, { map: tex }));
      pane.position.y = WALL_H / 2;
      g.add(pane);
      const bars = [box(len, 0.16, 0.16, 0, WALL_H, 0.08), box(len, 0.5, 0.2, 0, 0.25, 0.1)];
      for (let u = -len / 2; u <= len / 2 + 0.01; u += len / Math.round(len / 2.6)) bars.push(box(0.12, WALL_H, 0.12, u, WALL_H / 2, 0.06));
      g.add(merge(bars, frameMat));
      g.position.copy(pos);
      g.rotation.y = rotY;
      shell.add(g);
      walls.push({ g, p: pos.clone(), n: normal });
    };
    windowWall(L, new T.Vector3(-W2, 0, midZ), Math.PI / 2, new T.Vector3(1, 0, 0));
    windowWall(L, new T.Vector3(W2, 0, midZ), -Math.PI / 2, new T.Vector3(-1, 0, 0));
    windowWall(W2 * 2, new T.Vector3(0, 0, PLAN.back), 0, new T.Vector3(0, 0, 1));

    // glass rooms: pale panes with a frame, a door gap on the aisle side of each room
    {
      const glass = flat(0xcfe6ff, { transparent: true, opacity: 0.2, depthWrite: false, side: T.DoubleSide });
      const panes = [];
      const rails = [];
      const H = PLAN.h;
      const run = (x0, z0, x1, z1) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const g = new T.PlaneGeometry(len, H);
        g.rotateY(-Math.atan2(z1 - z0, x1 - x0));
        g.translate((x0 + x1) / 2, H / 2, (z0 + z1) / 2);
        panes.push(g);
        const r = new T.BoxGeometry(len, 0.08, 0.08);
        r.rotateY(-Math.atan2(z1 - z0, x1 - x0));
        r.translate((x0 + x1) / 2, H, (z0 + z1) / 2);
        rails.push(r);
        rails.push(box(0.08, H, 0.08, x0, H / 2, z0), box(0.08, H, 0.08, x1, H / 2, z1));
      };
      for (const s of [-1, 1]) {
        const xa = s * PLAN.aisle;
        for (let r = 0; r < 6; r++) {
          const z0 = PLAN.z0 + r * PLAN.depth;
          run(xa, z0, xa, z0 + 3.5);
          run(xa, z0 + 4.9, xa, z0 + PLAN.depth);
          run(xa, z0, s * W2, z0);
        }
        run(xa, PLAN.z0 + 6 * PLAN.depth, s * W2, PLAN.z0 + 6 * PLAN.depth);
        // the hub room's front and side
        run(s * 2.6, PLAN.hubZ, s * 10, PLAN.hubZ);
        run(s * 10, PLAN.hubZ, s * 10, PLAN.back);
      }
      const pm = merge(panes, glass);
      pm.renderOrder = 2;
      shell.add(pm, merge(rails, lam(0x8293ab)));
    }

    // the stream down the aisle, with a pool at the hub end
    {
      const water = new T.ShaderMaterial({
        uniforms: { uTime: uni.uTime },
        vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: 'uniform float uTime; varying vec2 vUv; varying vec3 vW; void main(){ float a = sin(vW.z*2.6 - uTime*2.4 + sin(vW.x*5.0 + vW.z*0.7)*1.3)*0.5+0.5; float b = sin(vW.z*1.1 + vW.x*3.0 - uTime*1.2)*0.5+0.5; vec3 deep = vec3(0.13,0.46,0.92); vec3 lite = vec3(0.62,0.88,1.0); gl_FragColor = vec4(mix(deep, lite, a*b*0.75), 1.0); }',
      });
      const s0 = -13.2;
      const s1 = 17.2;
      const st = new T.Mesh(new T.PlaneGeometry(1.4, s1 - s0), water);
      st.rotation.x = -Math.PI / 2;
      st.position.set(0, 0.04, (s0 + s1) / 2);
      const pool = new T.Mesh(new T.CircleGeometry(1.7, 40), water);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, 0.05, -13.9);
      shell.add(st, pool);
      const stone = lam(0xc9d0da);
      const rim = new T.Mesh(new T.CylinderGeometry(1.95, 1.95, 0.14, 40), stone);
      rim.position.set(0, 0.03, -13.9);
      shell.add(rim, merge([box(0.24, 0.14, s1 - s0, -0.82, 0.07, (s0 + s1) / 2), box(0.24, 0.14, s1 - s0, 0.82, 0.07, (s0 + s1) / 2)], stone));
    }

    // trees and plants (low-poly, original)
    const leaf = [lam(0x58b368, { flatShading: true }), lam(0x3f9a57, { flatShading: true }), lam(0x7cc576, { flatShading: true })];
    const potMat = lam(0xf4f5f7);
    const trunkMat = lam(0x8a6a4c);
    const tree = (x, z, s = 1) => {
      const g = new T.Group();
      const pot = new T.Mesh(new T.CylinderGeometry(0.42 * s, 0.34 * s, 0.5 * s, 12), potMat);
      pot.position.y = 0.25 * s;
      const tr = new T.Mesh(new T.CylinderGeometry(0.07 * s, 0.1 * s, 1.2 * s, 6), trunkMat);
      tr.position.y = 1 * s;
      const c1 = new T.Mesh(new T.IcosahedronGeometry(0.75 * s, 0), leaf[Math.floor(rnd() * 3)]);
      c1.position.y = 1.85 * s;
      c1.rotation.y = rnd() * 3;
      const c2 = new T.Mesh(new T.IcosahedronGeometry(0.5 * s, 0), leaf[Math.floor(rnd() * 3)]);
      c2.position.set(0.25 * s, 2.35 * s, 0.1 * s);
      g.add(pot, tr, c1, c2);
      g.position.set(x, 0, z);
      return g;
    };
    const plant = (x, z, s = 1) => {
      const g = new T.Group();
      const pot = new T.Mesh(new T.CylinderGeometry(0.24 * s, 0.19 * s, 0.42 * s, 10), potMat);
      pot.position.y = 0.21 * s;
      const f = new T.Mesh(new T.IcosahedronGeometry(0.42 * s, 0), leaf[Math.floor(rnd() * 3)]);
      f.scale.y = 1.35;
      f.position.y = 0.85 * s;
      g.add(pot, f);
      g.position.set(x, 0, z);
      return g;
    };
    for (let z = -11; z < 17; z += 4.6) {
      shell.add(tree(-2.55, z + 1.2, 0.9), tree(2.55, z + 3.4, 0.9));
      shell.add(plant(-2.55, z + 3.5, 0.8), plant(2.55, z + 1.1, 0.8));
    }
    [[-12.2, -23], [12.2, -23], [-12.2, -18], [12.2, -18]].forEach(([x, z]) => shell.add(tree(x, z, 1.15)));

    /* --- a desk room's furniture and its person --- */
    const bodyMat = lam(0x232838);
    const chairMat = lam(0x3b4356);
    const woodMat = lam(0xd8bb8e);
    const legMat = lam(0x2c3140);
    const mix = (hex, k) => new T.Color(hex).lerp(new T.Color(0xffffff), k);
    // An original seated figure: a chunky dark body, a round head and a glowing band in the desk's colour.
    const person = (col) => {
      const g = new T.Group();
      const torso = new T.Mesh(new T.SphereGeometry(0.5, 20, 14), bodyMat);
      torso.scale.set(0.86, 1.06, 0.78);
      torso.position.y = 1.06;
      const head = new T.Mesh(new T.SphereGeometry(0.31, 20, 14), bodyMat);
      head.position.y = 1.9;
      const band = new T.Mesh(new T.CylinderGeometry(0.318, 0.318, 0.11, 28, 1, true), flat(col));
      band.position.y = 1.93;
      g.add(torso, head, band);
      for (const s of [-1, 1]) {
        const arm = new T.Mesh(new T.CylinderGeometry(0.09, 0.11, 0.62, 8), bodyMat);
        arm.position.set(0.32, 0.98, s * 0.4);
        arm.rotation.z = -1.15;
        g.add(arm);
      }
      return g;
    };
    const screenFace = (col) => flat(col);
    // A desk with a monitor facing the person, who sits on the −x side and faces +x.
    const deskSet = (col, opt = {}) => {
      const g = new T.Group();
      const wide = opt.wide || 1.9;
      g.add(merge([box(0.95, 0.07, wide, -0.7, 0.78, 0)], woodMat));
      g.add(merge([box(0.07, 0.75, 0.07, -1.1, 0.375, -wide / 2 + 0.1), box(0.07, 0.75, 0.07, -1.1, 0.375, wide / 2 - 0.1), box(0.07, 0.75, 0.07, -0.3, 0.375, -wide / 2 + 0.1), box(0.07, 0.75, 0.07, -0.3, 0.375, wide / 2 - 0.1)], legMat));
      g.add(merge([box(0.5, 0.1, 0.55, -1.75, 0.58, 0), box(0.1, 0.55, 0.55, -2.02, 0.86, 0), box(0.07, 0.5, 0.07, -1.75, 0.27, 0), box(0.5, 0.05, 0.5, -1.75, 0.03, 0)], chairMat));
      const screens = [];
      const n = opt.screens || 1;
      for (let i = 0; i < n; i++) {
        const z = (i - (n - 1) / 2) * 1.05;
        const yaw = (i - (n - 1) / 2) * -0.35;
        const m = new T.Group();
        const face = screenFace(col);
        const mon = new T.Mesh(new T.BoxGeometry(0.06, 0.58, 0.98), [legMat, face, legMat, legMat, legMat, legMat]);
        mon.position.y = 1.22;
        const stand = new T.Mesh(new T.BoxGeometry(0.05, 0.36, 0.06), legMat);
        stand.position.y = 0.97;
        m.add(mon, stand);
        m.position.set(-0.45, 0, z);
        m.rotation.y = yaw;
        g.add(m);
        screens.push(face);
      }
      const who = person(col);
      who.position.x = -1.6;
      g.add(who, shadow(3.2, 2.6, -1.1, 0));
      return { g, screens, who };
    };
    const textTex = (w, h, draw) => canvasTex(w, h, draw);
    const bigScreen = (title, sub, col) =>
      textTex(1024, 400, (g, w, h) => {
        g.fillStyle = '#0c1631';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = col;
        g.lineWidth = 8;
        g.strokeRect(10, 10, w - 20, h - 20);
        g.fillStyle = '#ffffff';
        g.font = `700 92px ${FONT}`;
        g.textAlign = 'center';
        g.fillText(title, w / 2, 150);
        g.fillStyle = col;
        g.font = `600 34px ${FONT}`;
        g.fillText(sub, w / 2, 210);
        for (let i = 0; i < 14; i++) {
          const bh = 30 + ((i * 37) % 90);
          g.globalAlpha = 0.85;
          g.fillRect(150 + i * 52, 350 - bh, 30, bh);
        }
        g.globalAlpha = 1;
      });
    const signTex = (text, bg, fg) =>
      textTex(1024, 256, (g, w, h) => {
        g.fillStyle = bg;
        g.beginPath();
        if (g.roundRect) g.roundRect(8, 8, w - 16, h - 16, 60);
        else g.rect(8, 8, w - 16, h - 16);
        g.fill();
        g.fillStyle = fg;
        g.font = `800 104px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, w / 2, h / 2 + 4);
      });

    /* --- the cartoon store: shelves, clothes racks, a register and a clock, some with faces --- */
    function store(grp, rooms) {
      const bins = {}; // boxes by colour, each colour drawn as one mesh
      const put = (col, ...b) => (bins[col] = bins[col] || []).push(box(...b));
      const GOODS = ['#ff7f6e', '#ffc94d', '#5ec8f2', '#7ed39a', '#b79bf0', '#ff9ec4'];
      const pick = () => GOODS[Math.floor(rnd() * GOODS.length)];
      const eye = flat(0xffffff);
      const ink = flat(0x1b2233);
      // Two round eyes and a flat little mouth on the side of a thing that faces the aisle (dir -1 or 1 along x).
      const face = (x, y, z, dir, s = 1) => {
        for (const k of [-1, 1]) {
          const w = new T.Mesh(new T.SphereGeometry(0.17 * s, 14, 10), eye);
          w.position.set(x, y, z + k * 0.22 * s);
          const p = new T.Mesh(new T.SphereGeometry(0.085 * s, 10, 8), ink);
          p.position.set(x + dir * 0.12 * s, y, z + k * 0.2 * s);
          grp.add(w, p);
        }
        const m = new T.Mesh(new T.BoxGeometry(0.05, 0.05 * s, 0.26 * s), ink);
        m.position.set(x + dir * 0.02, y - 0.3 * s, z);
        grp.add(m);
      };
      rooms.forEach((i, n) => {
        const side = i % 2 ? 1 : -1;
        const cx = (side * (PLAN.aisle + PLAN.wall)) / 2;
        const cz = PLAN.z0 + PLAN.depth * (Math.floor(i / 2) + 0.5);
        const kind = ['shelf', 'rack', 'register'][n % 3];
        if (kind === 'shelf') {
          for (const x of [cx - 2, cx + 2]) {
            put('#f7f4ec', 1.1, 0.16, 4.4, x, 0.08, cz);
            put('#f7f4ec', 0.08, 2, 4.4, x, 1, cz);
            for (const y of [0.16, 0.8, 1.44]) {
              if (y > 0.2) put('#f7f4ec', 1.1, 0.06, 4.4, x, y - 0.03, cz);
              for (const s of [-1, 1]) {
                for (let z = cz - 2; z < cz + 1.8; z += 0.52) {
                  const h = 0.28 + rnd() * 0.24;
                  if (rnd() > 0.12) put(pick(), 0.34, h, 0.4, x + s * 0.3, y + h / 2, z + 0.24);
                }
              }
            }
          }
        } else if (kind === 'rack') {
          for (const x of [cx - 2, cx + 2]) {
            put('#8b93a6', 0.06, 0.06, 4, x, 1.62, cz);
            for (const s of [-1, 1]) {
              put('#8b93a6', 0.06, 1.62, 0.06, x, 0.81, cz + s * 2);
              put('#8b93a6', 0.8, 0.06, 0.06, x, 0.03, cz + s * 2);
            }
            for (let z = cz - 1.75; z < cz + 1.8; z += 0.29) {
              const c = pick();
              put(c, 0.62, 0.78, 0.1, x, 1.12, z); // the shirt
              put(c, 1, 0.24, 0.1, x, 1.38, z); // its sleeves
            }
          }
        } else {
          const x = cx - side * 1.6;
          put('#ffffff', 1.1, 1, 4, x, 0.5, cz);
          put('#ff7f6e', 1.2, 0.1, 4.1, x, 1.05, cz);
          put('#3b4356', 0.7, 0.5, 0.9, x, 1.35, cz + 0.6);
          put('#5ec8f2', 0.12, 0.7, 0.95, x - side * 0.1, 1.95, cz + 0.6);
          face(x - side * 0.2, 2.02, cz + 0.6, -side);
          for (const [k, z] of [[0, -1.3], [1, -0.8]]) put(GOODS[k * 3 + 1], 0.5, 0.55 - k * 0.12, 0.36, x, 1.38 - k * 0.06, cz + z); // shopping bags
          put('#7ed39a', 1.4, 0.05, 2.2, cx + side * 2.4, 0.03, cz);
        }
      });
      for (const [c, geos] of Object.entries(bins)) grp.add(merge(geos, lam(c)));
      // the wall clock, forever two minutes to close
      const dial = canvasTex(256, 256, (g) => {
        g.translate(128, 128);
        g.fillStyle = '#ff7f6e';
        g.beginPath();
        g.arc(0, 0, 126, 0, 7);
        g.fill();
        g.fillStyle = '#fffdf6';
        g.beginPath();
        g.arc(0, 0, 106, 0, 7);
        g.fill();
        g.strokeStyle = '#1b2233';
        g.lineCap = 'round';
        const hand = (turn, len, w) => {
          g.lineWidth = w;
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(Math.sin(turn * 2 * Math.PI) * len, -Math.cos(turn * 2 * Math.PI) * len);
          g.stroke();
        };
        for (let i = 0; i < 12; i++) {
          g.lineWidth = 8;
          g.beginPath();
          g.moveTo(Math.sin((i * Math.PI) / 6) * 84, -Math.cos((i * Math.PI) / 6) * 84);
          g.lineTo(Math.sin((i * Math.PI) / 6) * 94, -Math.cos((i * Math.PI) / 6) * 94);
          g.stroke();
        }
        hand((8 + 58 / 60) / 12, 50, 14);
        hand(58 / 60, 76, 9);
      });
      const clock = new T.Mesh(new T.CircleGeometry(1.5, 40), flat(0xffffff, { map: dial, transparent: true }));
      clock.position.set(6.6, 3.4, PLAN.back + 0.6);
      grp.add(clock, merge([box(0.2, 2.2, 0.2, 6.6, 1.1, PLAN.back + 0.4)], legMat));
    }

    /* --- the offices --- */
    const offices = {};
    const hitsBy = {};
    let brain = null;
    const BRAIN = new T.Vector3(0, 5.6, -20.6);
    for (const [o, f] of Object.entries(OFFICES)) {
      const grp = new T.Group();
      const hits = [];
      scene.add(grp);
      offices[o] = grp;
      hitsBy[o] = hits;
      const hitBox = (id, w, h, d, x, y, z) => {
        const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ visible: false }));
        m.position.set(x, y, z);
        m.userData.id = id;
        grp.add(m);
        hits.push(m);
      };
      // the side rooms
      f.rooms.forEach((id) => {
        const a = by[id];
        const room = new T.Group();
        room.position.set(a.cx, 0, a.cz);
        room.rotation.y = a.side > 0 ? 0 : Math.PI; // local +x points out to the window
        const v = { screens: [] };
        if (a.door) {
          // the door to the other office: a glowing doorway on the window wall and a big sign
          const dm = flat(a.col);
          room.add(merge([box(0.3, 3.3, 0.3, 4.6, 1.65, -1.35), box(0.3, 3.3, 0.3, 4.6, 1.65, 1.35), box(0.3, 0.3, 3, 4.6, 3.3, 0)], dm));
          const glow = new T.Mesh(new T.PlaneGeometry(2.4, 3.1), flat(a.col, { transparent: true, opacity: 0.35, side: T.DoubleSide, depthWrite: false }));
          glow.rotation.y = -Math.PI / 2;
          glow.position.set(4.55, 1.55, 0);
          room.add(glow);
          v.glow = glow;
          const rug = new T.Mesh(new T.PlaneGeometry(8.6, 4.6), lam(mix(a.col, 0.55)));
          rug.rotation.x = -Math.PI / 2;
          rug.position.y = 0.012;
          room.add(rug);
          const sign = new T.Mesh(new T.PlaneGeometry(5.2, 1.3), flat(0xffffff, { map: signTex({ social: 'SOCIAL MEDIA  →', main: 'MAIN OFFICE  →', youtube: 'YOUTUBE  →' }[a.door], a.col, a.door === 'social' ? '#ffffff' : '#0b1220'), transparent: true }));
          sign.position.set(a.cx, 2.1, a.cz + 1.9);
          grp.add(sign);
          room.add(plant(-3.6, -2, 1), plant(-3.6, 2, 1));
        } else {
          const extra = a.id === 'trader' ? { screens: 3, wide: 2.9 } : {};
          const d = deskSet(a.col, extra);
          v.screens = d.screens;
          v.who = d.who;
          room.add(d.g);
          const rug = new T.Mesh(new T.PlaneGeometry(4.8, 4.2), lam(mix(a.col, 0.6)));
          rug.rotation.x = -Math.PI / 2;
          rug.position.set(-0.9, 0.012, 0);
          room.add(rug);
          room.add(plant(4.0, -2.1, 1));
          if (a.row % 2 === 0) room.add(plant(4.0, 2.1, 0.85));
          if (a.id === 'watchdog') {
            const beacon = new T.Mesh(new T.SphereGeometry(0.16, 12, 10), flat(0xff4b4b));
            beacon.position.set(-0.45, 1.65, 0);
            room.add(beacon);
            v.beacon = beacon;
          }
          const ring = new T.Mesh(new T.RingGeometry(0.95, 1.12, 48), flat(a.col, { transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(-1.6, 0.03, 0);
          room.add(ring);
          v.pulse = ring;
        }
        // a strip of the desk's colour along the top of the glass, aisle side
        room.add(merge([box(0.1, 0.1, PLAN.depth - 0.2, -(PLAN.wall - PLAN.aisle) / 2, PLAN.h + 0.05, 0)], flat(a.col)));
        grp.add(room);
        hitBox(id, PLAN.wall - PLAN.aisle - 0.4, 3.2, PLAN.depth - 0.4, a.cx, 1.6, a.cz);
        a.v = v;
      });
      // an empty room becomes a small lounge (or, on the YouTube floor, a corner of the cartoon store)
      const taken = new Set(f.slots || f.rooms.map((id, n) => n));
      if (o === 'youtube') store(grp, [...Array(12).keys()].filter((i) => !taken.has(i)));
      else for (let i = 0; i < 12; i++) {
        if (taken.has(i)) continue;
        const side = i % 2 ? 1 : -1;
        const cz = PLAN.z0 + PLAN.depth * (Math.floor(i / 2) + 0.5);
        const cx = (side * (PLAN.aisle + PLAN.wall)) / 2;
        const sofa = merge([box(1.1, 0.5, 3.2, side * 3.4, 0.25, 0), box(0.35, 0.9, 3.2, side * 3.95, 0.45, 0), box(1.1, 0.7, 0.3, side * 3.4, 0.35, -1.6), box(1.1, 0.7, 0.3, side * 3.4, 0.35, 1.6)], lam(0x7e8db0));
        const table = merge([box(0.9, 0.06, 1.4, side * 1.6, 0.45, 0), box(0.08, 0.42, 0.08, side * 1.6, 0.21, 0)], woodMat);
        const g = new T.Group();
        g.position.set(cx, 0, cz);
        g.add(sofa, table, plant(-side * 3.6, -2, 1), plant(-side * 3.6, 2, 0.9));
        grp.add(g);
      }
      // the hub room at the far end
      {
        const a = by[f.hub];
        const hub = new T.Group();
        hub.position.set(0, 0, a.cz);
        hub.rotation.y = Math.PI / 2; // the person faces the big screen at the back
        const d = deskSet(a.col, { screens: 3, wide: 3.2 });
        hub.add(d.g);
        a.v = { screens: d.screens, who: d.who };
        grp.add(hub);
        const rug = new T.Mesh(new T.CircleGeometry(3.6, 48), lam(mix(a.col, 0.6)));
        rug.rotation.x = -Math.PI / 2;
        rug.position.set(0, 0.012, -20);
        grp.add(rug);
        const ring = new T.Mesh(new T.RingGeometry(0.95, 1.12, 48), flat(a.col, { transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(a.fx, 0.03, a.fz);
        grp.add(ring);
        a.v.pulse = ring;
        const tex = bigScreen(...{ main: ['CENTRAL INTEL', 'JARVIS · CHIEF OF STAFF'], social: ['SHARED MEMORY', 'LIBRARIAN · VOICE GUIDE'], youtube: ['IDEA DUMP', 'SAY IT · IT BECOMES A CARTOON'] }[o], a.col);
        const scr = new T.Mesh(new T.PlaneGeometry(8.4, 3.28), flat(0xffffff, { map: tex }));
        scr.position.set(0, 2.75, PLAN.back + 0.5);
        grp.add(scr, merge([box(8.8, 3.6, 0.2, 0, 2.75, PLAN.back + 0.38), box(0.25, 1.0, 0.25, -3, 0.5, PLAN.back + 0.4), box(0.25, 1.0, 0.25, 3, 0.5, PLAN.back + 0.4)], legMat));
        hitBox(f.hub, 19.4, 6.5, 8.6, 0, 3.25, -20.6);
      }
      // the floor sign at the entrance
      {
        const tex = textTex(1024, 220, (g, w, h) => {
          g.fillStyle = 'rgba(11,18,32,0.78)';
          g.font = `800 120px ${FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText({ main: 'MAIN OFFICE', social: 'SOCIAL MEDIA', youtube: 'YOUTUBE' }[o], w / 2, h / 2);
        });
        const m = new T.Mesh(new T.PlaneGeometry(7, 1.5), flat(0xffffff, { map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
        m.rotation.x = -Math.PI / 2;
        m.position.set(0, 0.03, 19.6);
        grp.add(m);
      }
      // the Librarian's brain: two lobes of folded light above the hub
      if (f.hub === 'librarian') {
        const DOT_FRAG = 'varying vec3 vC; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c,c); if (d > 0.25) discard; float a = 1.0 - d*4.0; gl_FragColor = vec4(vC, a*a*vA); }';
        const GLOW_VERT = `uniform float uTime, uPx; attribute vec3 aCol; attribute float aSize; attribute float aRand; varying vec3 vC; varying float vA;
          void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
            vC = aCol; vA = 0.7 + 0.3*sin(uTime*(0.6 + aRand*2.0) + aRand*50.0);
            gl_PointSize = clamp(uPx*aSize*(26.0/-mv.z), uPx*0.8, uPx*aSize*3.0); }`;
        const pos = [];
        const col = [];
        const size = [];
        const rr = [];
        const N = reduced ? 3000 : 5500;
        for (let i = 0; i < N; i++) {
          const h = i % 2 ? 1 : -1;
          const u = rnd() * 2 - 1;
          const th = rnd() * Math.PI * 2;
          const sq = Math.sqrt(1 - u * u);
          const dv = [sq * Math.cos(th), u, sq * Math.sin(th)];
          const fold = 1 + 0.08 * Math.sin(dv[1] * 13 + dv[2] * 9 + h) * Math.sin(dv[0] * 7 + dv[2] * 11);
          const outer = rnd() < 0.78;
          const r = (outer ? 0.88 + rnd() * 0.12 : Math.pow(rnd(), 0.6) * 0.85) * fold;
          const x = h * 0.8 + dv[0] * 1.25 * r * 1.2;
          if (h * x < 0.12) continue;
          const w = rnd();
          const c = w > 0.97 ? [1, 0.82, 0.55] : w > 0.8 ? [0.92, 0.97, 1] : [0.45, 0.85, 1];
          pos.push(x, dv[1] * 1.15 * r * 1.2, dv[2] * 1.7 * r * 1.2);
          col.push(...c.map((q) => q * (outer ? 0.7 : 0.45)));
          size.push(outer ? 1.2 + rnd() * 1.1 : 1 + rnd());
          rr.push(rnd());
        }
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        g.setAttribute('aCol', new T.Float32BufferAttribute(col, 3));
        g.setAttribute('aSize', new T.Float32BufferAttribute(size, 1));
        g.setAttribute('aRand', new T.Float32BufferAttribute(rr, 1));
        const pts = new T.Points(g, new T.ShaderMaterial({ uniforms: uni, vertexShader: GLOW_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
        pts.frustumCulled = false;
        brain = new T.Group();
        brain.add(pts);
        brain.scale.setScalar(0.8);
        brain.position.copy(BRAIN);
        grp.add(brain);
      }
      // hand-offs: arcs over the rooms, coloured from one desk to the other, with packets travelling along
      const anchor = (a) => (a.door ? new T.Vector3(a.cx + a.side * 3.6, 2.6, a.cz) : new T.Vector3(a.fx, 2.3, a.fz));
      grp.userData.arcs = linksIn(o).map(([fa, ta]) => {
        const A = anchor(by[fa]);
        const B = anchor(by[ta]);
        const mid = A.clone().add(B).multiplyScalar(0.5);
        mid.y += 2.6 + A.distanceTo(B) * 0.2;
        const curve = new T.QuadraticBezierCurve3(A, mid, B);
        const tg = new T.TubeGeometry(curve, 48, 0.055, 6, false);
        const ca = new T.Color(by[fa].col);
        const cb = new T.Color(by[ta].col);
        const n = tg.attributes.position.count;
        const cs = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const k = Math.floor(i / 7) / 48;
          const c = ca.clone().lerp(cb, k);
          cs.set([c.r, c.g, c.b], i * 3);
        }
        tg.setAttribute('color', new T.BufferAttribute(cs, 3));
        const tube = new T.Mesh(tg, new T.MeshBasicMaterial({ vertexColors: true }));
        grp.add(tube);
        const dots = [0, 0.5].map(() => {
          const m = new T.Mesh(new T.SphereGeometry(0.13, 10, 8), flat(0xffffff));
          grp.add(m);
          return m;
        });
        return { curve, tube, dots, off: rnd() };
      });
    }
    function showOffice(o) {
      for (const [k, g] of Object.entries(offices)) g.visible = k === o;
      floorMat.color.set({ main: 0xe9edf2, social: 0xf3e9ec, youtube: 0xecd9a6 }[o]);
    }
    showOffice(office);

    /* ---------- labels ---------- */
    let hover = null;
    const labelsEl = $('st-labels');
    for (const a of AG) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-lab';
      b.dataset.id = a.id;
      b.style.setProperty('--c', a.col);
      b.innerHTML = `<span class="nm">${esc(a.name)}</span><span class="mt"></span>`;
      b.addEventListener('click', () => select(sel === a.id ? null : a.id));
      b.addEventListener('pointerenter', () => (hover = a.id));
      b.addEventListener('pointerleave', () => (hover = null));
      labelsEl.appendChild(b);
      a.lab = b;
    }
    syncLabels = () => {
      for (const a of AG) {
        const here = a.office === office;
        if (a.lab.style.display !== (here ? '' : 'none')) a.lab.style.display = here ? '' : 'none';
        const cls = `st-lab ${a.st}${a.door ? ' door' : ''}${hover === a.id ? ' hov' : ''}${sel === a.id ? ' sel' : ''}`;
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
    const portrait = () => W / H < 0.8;
    // Wide screens look in from the corner across from the door, so the door room stays in view.
    const home = () => (portrait() ? { yaw: 0, pitch: 1.02, r: 65, look: [0, 0, -1.5] } : { yaw: office === 'main' ? -0.5 : 0.5, pitch: 0.86, r: 61, look: [0, 0, 0.8] });
    const view = { yaw: 0, pitch: 0.9, r: 50 };
    const resetView = () => Object.assign(view, home());
    const ENTRY = () => new T.Vector3(0, 46, 78);
    const camPos = ENTRY();
    const look = new T.Vector3(0, 0, 0);
    const wantPos = new T.Vector3();
    const wantLook = new T.Vector3();
    let focus = null;
    let ease = 1.6;
    let wasPortrait = null;
    function resize() {
      W = innerWidth;
      H = innerHeight;
      const px = Math.min(devicePixelRatio || 1, 2);
      renderer.setPixelRatio(px);
      uni.uPx.value = px;
      renderer.setSize(W, H, false);
      cam.aspect = W / H;
      cam.fov = portrait() ? 58 : 42;
      cam.updateProjectionMatrix();
      if (wasPortrait !== portrait()) resetView();
      wasPortrait = portrait();
      for (const a of AG) a.w = 0;
      if (cam.view) cam.setViewOffset(W, H, offX, offY, W, H);
    }
    // Centre the picture in the free space: between the header and the cards, and beside (wide) or
    // above (phone) an open desk panel, sliding there smoothly.
    let offX = 0;
    let offY = 0;
    const frameBand = (k) => {
      const hud = document.querySelector('.st-hud');
      const hb = hud ? hud.getBoundingClientRect().bottom : 0;
      let top = hb * 0.5;
      let bottom = H - stripH;
      let right = W;
      const P = $('st-panel');
      if (focus && !P.hidden) {
        const r = P.getBoundingClientRect();
        if (portrait() || W < 640) {
          top = hb;
          bottom = Math.min(bottom, r.top);
        } else right = Math.min(right, r.left);
      }
      const tx = W / 2 - right / 2;
      const ty = H / 2 - (top + bottom) / 2;
      const nx = offX + (tx - offX) * k;
      const ny = offY + (ty - offY) * k;
      if (Math.abs(nx - offX) > 0.2 || Math.abs(ny - offY) > 0.2 || !cam.view) {
        offX = nx;
        offY = ny;
        cam.setViewOffset(W, H, offX, offY, W, H);
      }
    };
    addEventListener('resize', resize);
    resize();
    focusOn = (id) => {
      focus = id;
      ease = 2.4;
    };
    function wanted(t) {
      const a = focus && by[focus];
      if (a && a.office === office) {
        if (!a.side) {
          // the hub: the person at the desk, the big screen behind, the Librarian's brain above
          wantLook.set(0, a.brain ? 3 : 2, -20.6);
          wantPos.set(0, a.brain ? 7.4 : 6.8, -8.6);
          if (portrait() || W < 640) {
            // phones have a short strip above the panel: aim at the person and stand further back
            wantLook.set(0, 1.5, -19.4);
            wantPos.sub(wantLook).multiplyScalar(1.3).add(wantLook);
          }
        } else {
          wantLook.set(a.fx + a.side * 1.1, 1.2, a.fz);
          wantPos.set(a.fx - a.side * 6.2, 5.4, a.fz + 6.0);
        }
        return;
      }
      const sway = drag || reduced ? 0 : Math.sin(t * 0.11) * 0.05;
      const cp = Math.cos(view.pitch);
      const h = home();
      wantLook.set(h.look[0], h.look[1], h.look[2]);
      wantPos.set(wantLook.x + Math.sin(view.yaw + sway) * view.r * cp, Math.sin(view.pitch) * view.r, wantLook.z + Math.cos(view.yaw + sway) * view.r * cp);
    }
    replay = () => {
      select(null);
      camPos.copy(ENTRY());
      look.set(0, 0, -4);
      ease = 1.1;
      resetView();
    };
    // Switching offices: a quick fade, the other floor, and the camera back at the entrance.
    onOffice = (o) => {
      canvas.style.transition = 'opacity 0.18s ease';
      canvas.style.opacity = '0';
      setTimeout(() => {
        showOffice(o);
        resetView();
        camPos.set(0, 30, 60);
        look.set(0, 0, -4);
        ease = 1.8;
        canvas.style.opacity = '1';
        kick();
      }, reduced ? 0 : 180);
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
        view.yaw = Math.max(-1.4, Math.min(1.4, view.yaw - dx * 0.005));
        view.pitch = Math.min(1.35, Math.max(0.35, view.pitch + dy * 0.003));
        canvas.style.cursor = 'grabbing';
      }
    });
    canvas.addEventListener('pointerup', () => {
      if (drag && drag.moved < 6) {
        ray.setFromCamera(mouse, cam);
        const h = ray.intersectObjects(hitsBy[office], false);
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
      view.r = Math.min(90, Math.max(22, view.r + e.deltaY * 0.03));
    }, { passive: false });

    /* ---------- frame ---------- */
    const v3 = new T.Vector3();
    const tmp = new T.Vector3();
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
      wanted(t);
      const k = reduced ? 1 : 1 - Math.exp(-dt * ease);
      frameBand(reduced ? 1 : 1 - Math.exp(-dt * 4));
      camPos.lerp(wantPos, k);
      look.lerp(wantLook, k);
      if (ease < 3.2) ease += dt * 0.6;
      cam.position.copy(camPos);
      cam.lookAt(look);
      for (const w of walls) w.g.visible = tmp.subVectors(camPos, w.p).dot(w.n) > 0;

      if (!drag) {
        ray.setFromCamera(mouse, cam);
        const h = ray.intersectObjects(hitsBy[office], false);
        const hv = h.length ? h[0].object.userData.id : null;
        if (hv !== hover && !document.querySelector('.st-lab:hover')) hover = hv;
        canvas.style.cursor = hover ? 'pointer' : 'grab';
      }

      const here = orderOf(office);
      for (const id of here) {
        const a = by[id];
        const v = a.v;
        if (!v) continue;
        const hot = hover === id || sel === id;
        v.screens.forEach((m, i) => {
          const b = a.st === 'wait' ? 0.75 + 0.25 * Math.sin(t * 5) : 0.9 + 0.1 * Math.sin(t * 3.1 + i + a.cz);
          m.color.set(a.col).multiplyScalar(hot ? 1.15 : b);
        });
        if (v.pulse) {
          const f = (t * 0.7 + a.cz * 0.05) % 1;
          if (a.st === 'wait') {
            v.pulse.scale.setScalar(0.7 + f * 1.9);
            v.pulse.material.opacity = (1 - f) * 0.9;
          } else {
            v.pulse.scale.setScalar(1);
            v.pulse.material.opacity = hot ? 0.7 : 0;
          }
        }
        if (v.glow) v.glow.material.opacity = (a.st === 'wait' ? 0.35 + 0.3 * Math.sin(t * 4) : 0.3 + 0.08 * Math.sin(t * 2)) * (hot ? 1.5 : 1);
        if (v.beacon) v.beacon.material.color.setHSL(0, 1, 0.45 + 0.2 * Math.max(0, Math.sin(t * 6)));
        if (v.who) v.who.position.y = a.st === 'wait' ? Math.abs(Math.sin(t * 3)) * 0.08 : 0;
      }
      for (const r of offices[office].userData.arcs) {
        r.tube.visible = !focus; // zoomed in on a desk, the web of hand-offs steps aside
        r.dots.forEach((m, j) => {
          m.visible = !focus;
          const u = (t * 0.14 + r.off + j * 0.5) % 1;
          m.position.copy(r.curve.getPoint(u));
        });
      }
      if (brain && office === 'social') {
        brain.rotation.y = t * 0.12;
        brain.position.y = BRAIN.y + Math.sin(t * 0.8) * 0.12;
      }

      // labels: project, then nudge overlapping ones upward (nearest keep their spot)
      const shown = [];
      for (const id of here) {
        const a = by[id];
        v3.set(a.lx, a.ly, a.lz).project(cam);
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
        if (on) shown.push({ a, x: (v3.x * 0.5 + 0.5) * W, y: (-v3.y * 0.5 + 0.5) * H, z: v3.z });
      }
      shown.sort((p, q) => (p.a.id === focus ? -1 : q.a.id === focus ? 1 : p.z - q.z));
      const boxes = [];
      for (const Lb of shown) {
        if (!Lb.a.w) {
          Lb.a.w = Lb.a.lab.offsetWidth;
          Lb.a.h = Lb.a.lab.offsetHeight;
        }
        const w = Lb.a.w;
        const h = Lb.a.h;
        for (let n = 0; n < 10; n++) {
          const hit = boxes.find((b) => Math.abs(b.x - Lb.x) < (b.w + w) / 2 + 2 && Lb.y - h < b.y + 1 && Lb.y > b.y - b.h - 1);
          if (!hit) break;
          Lb.y = hit.y - hit.h - 3;
        }
        boxes.push({ x: Lb.x, y: Lb.y, w, h });
        Lb.a.lab.style.transform = `translate(${Lb.x.toFixed(1)}px,${Lb.y.toFixed(1)}px) translate(-50%,-100%)`;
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
    /** Which floor is showing: 'main', 'social' or 'youtube'. */
    office: () => office,
    /** Go to one of the floors (closes any open panel). */
    goOffice,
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
