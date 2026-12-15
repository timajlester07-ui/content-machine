/*
 * Deals: sponsorships. A media kit built from your real TikTok numbers, your rate, and every brand
 * from first idea to paid. Pitch emails are drafted for you to copy; nothing is sent.
 * Pay marked paid goes to Money. Sponsored posts with a due date show up in Planner.
 * Brand emails the daily email check found wait at the top until you tap Add.
 * Saved in the store under 'deals'.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const f = CM.fmt;
  const KEY = 'deals';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, rate: null, deals: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  const changed = () => {
    save();
    if (root) render();
  };

  /** Visits and taps on your public link page. The links/ service sends them to the server (POST /api/taps). */
  let taps = CM.store.get('taps', null);
  const tapSum = (n) => {
    const out = { view: 0, raw: 0, playbook: 0, tiktok: 0 };
    const from = D.add(D.today(), -(n - 1));
    for (const [k, row] of Object.entries((taps && taps.days) || {})) if (k >= from && row) for (const x in out) out[x] += Number(row[x]) || 0;
    return out;
  };
  CM.taps = { sum: tapSum };
  function pullTaps() {
    if (!CM.store.pull) return;
    CM.store.pull('taps').then((v) => {
      if (!v || v.v !== 1) return;
      taps = v;
      if (root) render();
    });
  }

  /** Brand emails the daily check found (see CM.inbox in wallet.js). */
  const mail = () => (CM.inbox ? CM.inbox.items('deals') : []);
  let unwatch = null;
  const STAGES = { lead: 'Idea', pitched: 'Pitched', talking: 'Talking', signed: 'Signed', posted: 'Posted', paid: 'Paid', no: 'Said no' };
  const ACTIVE = ['signed', 'posted'];
  const OPEN = ['lead', 'pitched', 'talking'];
  const safe = (fn, fb) => {
    try {
      const v = fn();
      return v == null ? fb : v;
    } catch (e) {
      return fb;
    }
  };

  /** The numbers a brand asks for, all from the other desks. Nothing is made up: missing numbers are left out. */
  function kit() {
    const tk = CM.tiktok;
    const s = safe(() => tk.stats(), {});
    const top = safe(() => tk.top(), null);
    const lines = [];
    const handle = safe(() => tk.handle, '');
    lines.push(handle ? `@${handle} on TikTok` : 'TikTok');
    if (s.followers != null) lines.push(`Followers: ${tk.compact(s.followers)}`);
    if (s.likes != null) lines.push(`Likes: ${tk.compact(s.likes)}`);
    if (top && top.views) lines.push(`Biggest video: ${tk.compact(top.views)} views`);
    const target = safe(() => CM.producer.target(), null);
    if (target) lines.push(`Posting: ${target} times a week`);
    const aud = safe(() => CM.librarian.voice().audience, '');
    if (aud) lines.push(`Audience: ${aud}`);
    const partners = st.deals.filter((d) => ['signed', 'posted', 'paid'].includes(d.stage)).map((d) => d.brand);
    if (partners.length) lines.push(`Brands I work with: ${[...new Set(partners)].join(', ')}`);
    if (st.rate) lines.push(`Rate: ${f.usd0(st.rate)} per video`);
    return lines.join('\n');
  }

  function pitch(d) {
    const tk = CM.tiktok;
    const s = safe(() => tk.stats(), {});
    const top = safe(() => tk.top(), null);
    const aud = safe(() => CM.librarian.voice().audience, '');
    const nums = [s.followers != null ? `${tk.compact(s.followers)} followers` : '', top && top.views ? `my biggest video reached ${tk.compact(top.views)} views` : ''].filter(Boolean).join(', and ');
    return `Hi ${d.brand} team,\n\nI make lifting videos on TikTok${aud ? ` for ${aud.charAt(0).toLowerCase() + aud.slice(1)}` : ''}.${nums ? ` ${nums.charAt(0).toUpperCase() + nums.slice(1)}.` : ''}\n\nI’d like to work with ${d.brand}: ${d.what || '[what you’d make for them, like one video a month showing how you use their product]'}.\n\n[One line on why ${d.brand} fits you.]\n\n${kit()}\n\nThanks,\n[Your name]`;
  }

  const X = (CM.deals = {
    deals: () => st.deals.slice().sort((a, b) => Object.keys(STAGES).indexOf(a.stage) - Object.keys(STAGES).indexOf(b.stage) || (a.due || '9') .localeCompare(b.due || '9')),
    active: () => st.deals.filter((d) => ACTIVE.includes(d.stage)),
    pipeline: () => st.deals.filter((d) => OPEN.includes(d.stage)),
    brands: () => st.deals.filter((d) => d.stage !== 'no').map((d) => d.brand),
    rate: () => st.rate,
    kit,
    pitch,
    /** Paid deals as income for Money: { date, what, amount }. */
    payments: () => st.deals.filter((d) => d.stage === 'paid' && d.pay && d.paidOn).map((d) => ({ date: d.paidOn, what: `${d.brand} sponsorship`, amount: d.pay })),
    /** Sponsored posts due on day k (for Planner). */
    dueOn: (k) => st.deals.filter((d) => d.due === k && d.stage === 'signed'),
    add(brand, what, pay, stage) {
      brand = String(brand || '').trim().slice(0, 60);
      if (!brand) return null;
      const d = { id: CM.uid(), brand, what: String(what || '').trim().slice(0, 160), pay: CM.money(pay), stage: STAGES[stage] ? stage : 'lead', code: '', due: '', paidOn: '', note: '', added: D.today() };
      st.deals.push(d);
      changed();
      return d;
    },
    setStage(id, stage) {
      const d = st.deals.find((x) => x.id === id);
      if (!d || !STAGES[stage]) return;
      d.stage = stage;
      if (stage === 'paid' && !d.paidOn) d.paidOn = D.today();
      if (stage !== 'paid') d.paidOn = '';
      changed();
    },
    /** Studio and Planner checkboxes: tick('posted', id). */
    tick(kind, id) {
      const d = st.deals.find((x) => x.id === id);
      if (kind === 'posted' && d) X.setStage(id, d.stage === 'posted' ? 'signed' : 'posted');
    },
    mail,
    status() {
      const n = mail().length;
      const fromMail = n ? `${n} brand email${n > 1 ? 's' : ''} to review` : '';
      const s = X.dealStatus();
      return fromMail ? (st.deals.length ? `${fromMail} · ${s}` : fromMail) : s;
    },
    dealStatus() {
      const a = X.active();
      const p = X.pipeline();
      if (!st.deals.length) return 'No deals yet';
      const next = a.filter((d) => d.due && d.stage === 'signed').sort((x, y) => (x.due < y.due ? -1 : 1))[0];
      return [a.length ? `${a.length} active deal${a.length > 1 ? 's' : ''}` : '', p.length ? `${p.length} in talks` : '', next ? `next post ${D.rel(next.due)}` : ''].filter(Boolean).join(' · ') || `${st.deals.length} deal${st.deals.length > 1 ? 's' : ''}, none active`;
    },
  });

  function dealRow(d) {
    const sel = `<select data-stage="${d.id}" aria-label="Stage">${Object.entries(STAGES).map(([k, v]) => `<option value="${k}"${d.stage === k ? ' selected' : ''}>${v}</option>`).join('')}</select>`;
    const facts = [d.what, d.pay != null ? `${f.usd0(d.pay)}` : '', d.code ? `code ${d.code}` : '', d.due ? `post due ${D.label(d.due)}` : '', d.paidOn ? `paid ${D.label(d.paidOn)}` : ''].filter(Boolean).join(' · ');
    const remind = ACTIVE.includes(d.stage) ? '<small class="w-src">Say they sponsor you, #ad on screen and at the start of the caption, paid partnership label on.</small>' : '';
    return `<li class="w-mail w-card"><div class="w-head"><b>${esc(d.brand)}</b><span class="row" style="margin:0;gap:6px">${sel}<button class="icon" type="button" data-del="${d.id}" aria-label="Remove">×</button></span></div>
      ${facts ? `<small>${esc(facts)}</small>` : ''}${remind}
      <div class="row" style="margin:8px 0 0;gap:6px">${OPEN.includes(d.stage) ? `<button class="btn small primary" type="button" data-pitch="${d.id}">Copy pitch email</button>` : ''}
        <label class="field" style="flex:0 1 120px">Pay<input data-f="pay" data-id="${d.id}" inputmode="decimal" value="${d.pay != null ? d.pay : ''}" placeholder="$"></label>
        <label class="field" style="flex:0 1 120px">Code<input data-f="code" data-id="${d.id}" maxlength="30" value="${esc(d.code || '')}"></label>
        <label class="field" style="flex:0 1 150px">Post due<input data-f="due" data-id="${d.id}" type="date" value="${esc(d.due || '')}"></label></div></li>`;
  }

  const known = (name) => st.deals.find((d) => d.brand.toLowerCase() === String(name || '').toLowerCase());
  function mailRow(it) {
    const have = known(it.name);
    const src = CM.inbox.source(it);
    const facts = [it.note, it.amount ? `offering ${f.usd0(it.amount)}` : '', have ? `already in your list (${STAGES[have.stage].toLowerCase()})` : ''].filter(Boolean).join(' · ');
    return `<li class="w-mail w-card"><div class="w-head"><b>${esc(it.name)}</b><span class="tag">Brand email</span></div>
      ${facts ? `<small>${esc(facts)}</small>` : ''}${src ? `<small class="w-src">From ${esc(src)}</small>` : ''}
      <div class="row" style="margin:8px 0 0;gap:6px"><button class="btn small primary" type="button" data-mail-add="${it.id}">${have ? `Add to ${esc(have.brand)}` : 'Add to Deals'}</button><button class="btn small" type="button" data-mail-skip="${it.id}">Dismiss</button></div></li>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const inbox = mail();
    $('dlMailCard').hidden = !inbox.length;
    $('dlMail').innerHTML = inbox.map(mailRow).join('');
    $('dlKit').textContent = kit();
    const w = tapSum(7);
    const m = tapSum(30);
    $('dlTaps').innerHTML = [['view', 'visits'], ['raw', 'RAW code taps'], ['playbook', 'Playbook taps']].map(([k, t]) => `<div class="ed-count"><b class="num">${m[k]}</b><span>${t} · ${w[k]} this week</span></div>`).join('');
    $('dlRate').value = st.rate != null ? st.rate : '';
    const list = X.deals();
    $('dlList').innerHTML = list.length ? list.map(dealRow).join('') : '<li class="empty">No brands yet. Add the ones you already use first; they’re the easiest yes.</li>';
    $('dlMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mailAdd || b.dataset.mailSkip) {
      const id = b.dataset.mailAdd || b.dataset.mailSkip;
      const it = mail().find((x) => x.id === id);
      if (!it) return;
      if (b.dataset.mailAdd) {
        const have = known(it.name);
        const what = String(it.note || it.title || '').slice(0, 160);
        if (have) {
          if (have.pay == null && it.amount) have.pay = it.amount;
          have.note = [have.note, what].filter(Boolean).join(' / ').slice(0, 300);
          save();
          msg = `Added the email to ${have.brand}.`;
        } else {
          const d = X.add(it.name, what, it.amount, 'talking');
          if (!d) return;
          msg = `Added ${d.brand} as Talking. Reply from your own email.`;
        }
      }
      return CM.inbox.resolve(id, b.dataset.mailAdd ? 'done' : 'dismissed');
    }
    if (b.dataset.del) {
      st.deals = st.deals.filter((d) => d.id !== b.dataset.del);
      return changed();
    }
    const copy = (text, what) =>
      CM.copy(text).then((ok) => {
        msg = ok ? `Copied the ${what}. Fill in anything in [brackets].` : 'Couldn’t copy here. Select the text and copy it.';
        render();
      });
    if (b.dataset.pitch) {
      const d = st.deals.find((x) => x.id === b.dataset.pitch);
      if (d) copy(pitch(d), 'pitch email');
    }
    if (b.id === 'dlCopyKit') copy(kit(), 'media kit');
  }
  function onChange(e) {
    const t = e.target;
    if (t.dataset.stage) return X.setStage(t.dataset.stage, t.value);
    if (t.dataset.f) {
      const d = st.deals.find((x) => x.id === t.dataset.id);
      if (!d) return;
      if (t.dataset.f === 'pay') d.pay = CM.money(t.value);
      if (t.dataset.f === 'code') d.code = t.value.trim().slice(0, 30);
      if (t.dataset.f === 'due') d.due = D.valid(t.value) ? t.value : '';
      changed();
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    if (e.target.id === 'dlRateForm') {
      const n = CM.money($('dlRate').value);
      st.rate = n && n > 0 ? n : null;
      save();
      msg = st.rate ? `Rate saved: ${f.usd0(st.rate)} per video.` : 'Rate cleared.';
    } else {
      const d = X.add($('dlBrand').value, $('dlWhat').value, $('dlPay').value);
      msg = d ? `Added ${d.brand}. Copy the pitch when you’re ready.` : 'Type the brand first.';
      if (d) ['dlBrand', 'dlWhat', 'dlPay'].forEach((id) => ($(id).value = ''));
    }
    render();
  }

  CM.panels.deals = {
    eyebrow: 'Deals · sponsorships',
    sub: 'Your media kit from real numbers, your rate, and every brand from idea to paid. Pitches are drafted for you to send yourself.',
    status: () => X.status(),
    summary: () => {
      const a = X.active().map((d) => `${d.brand} (${STAGES[d.stage].toLowerCase()}${d.due ? `, post due ${D.rel(d.due)}` : ''})`);
      const m = mail();
      return `Deals: ${X.status()}.${m.length ? ` Brand emails waiting for review: ${m.slice(0, 3).map((i) => i.name).join('; ')}.` : ''}${a.length ? ` Active: ${a.join('; ')}.` : ''}`;
    },
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s12" id="dlMailCard" hidden><header class="card-h"><h3>From your email</h3><span class="fine">Nothing is added until you tap</span></header>
          <ul class="pr-list" id="dlMail"></ul>
        </article>
        <article class="card s12"><header class="card-h"><h3>Your link page</h3><span class="fine">last 30 days</span></header>
          <div class="ed-counts dl-taps" id="dlTaps"></div>
          <p class="fine">People who opened the link in your TikTok bio, and how many tapped your RAW code or the Playbook. Good numbers to show a brand.</p></article>
        <article class="card s5"><header class="card-h"><h3>Media kit</h3><button class="btn small" type="button" id="dlCopyKit">Copy</button></header>
          <p class="dr-draft" id="dlKit"></p>
          <form class="row mt" id="dlRateForm"><label class="field" style="flex-basis:140px">Your rate per video<input id="dlRate" inputmode="decimal" placeholder="$" autocomplete="off"></label><button class="btn small" type="submit" style="align-self:flex-end">Save</button></form>
          <p class="fine">Built from Analyst, Producer and Librarian, so it updates as your numbers grow.</p></article>
        <article class="card s7"><header class="card-h"><h3>Brands</h3><span class="fine" id="dlMsg" aria-live="polite"></span></header>
          <ul class="pr-list" id="dlList"></ul>
          <form class="row mt" id="dlAdd">
            <label class="field" style="flex-basis:140px">Brand<input id="dlBrand" maxlength="60" placeholder="Brand name" autocomplete="off"></label>
            <label class="field" style="flex-basis:220px">What you’d make<input id="dlWhat" maxlength="160" placeholder="1 video a month" autocomplete="off"></label>
            <label class="field" style="flex-basis:90px">Pay<input id="dlPay" inputmode="decimal" placeholder="$" autocomplete="off"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form></article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      render();
      pullTaps();
      if (CM.inbox) {
        unwatch = CM.inbox.watch(render);
        CM.inbox.refresh();
      }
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
