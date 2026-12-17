/*
 * Writer: a full script in your voice for every post. What to say, the first-frame text, the shots
 * and the caption, with Reviewer's check on each one.
 * The content loop (Claude, in the cloud, 6 times a day) keeps 14 days of scripts written and sends them
 * here. Reviewer checks each one on the server: a clean script is approved on its own and put on
 * Producer's calendar with its shot list; one with a problem goes back to the next run to rewrite, and
 * after 3 tries it waits for you. Ask for one on any idea or topic and the next run writes it.
 * Nothing is posted from here.
 *
 * The server owns the 'scripts' key: { v: 1, items: [{ id, title, date, postId, ideaId, status, okBy,
 * tries, review, ask, onScreen, say, shots, caption, notes, length, ad, by, asked, written, edited }] }.
 * status: 'asked' (waiting to be written), 'draft' (written, or one you sent back to draft), 'ok'
 * (ready to film; okBy 'auto' when Reviewer approved it, 'you' when you did), 'fix' (Reviewer found a
 * problem, the next run rewrites it), 'stuck' (3 rewrites didn't fix it: it needs you).
 * This page changes it through POST /api/scripts and never with a whole-key save, so a page left
 * open can't wipe scripts a run added.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'scripts';
  const LABEL = { asked: 'Asked', draft: 'Draft', ok: 'Ready to film', fix: 'Being rewritten', stuck: 'Needs you' };
  const label = (s) => (s.status === 'ok' && s.okBy === 'auto' ? 'Approved by Reviewer' : LABEL[s.status] || s.status);
  /** What Reviewer (on the server) says has to change before this script can go out. */
  const blockers = (s) => ((s.status === 'fix' || s.status === 'stuck') && s.review && Array.isArray(s.review.blockers) ? s.review.blockers : []);

  const okState = (v) => v && v.v === 1 && Array.isArray(v.items);
  let st = CM.store.get(KEY, null);
  if (!okState(st)) st = { v: 1, items: [] };
  let root = null;
  let msg = '';
  let editing = '';
  let busy = false;
  const open = new Set(); // scripts you opened (or closed) on this visit

  const items = () => st.items.filter((i) => i && i.id && i.title);
  const posts = () => (CM.producer ? CM.producer.posts() : []);
  const ideas = () => (CM.tiktok ? CM.tiktok.ideas() : []);
  const low = (s) => String(s || '').toLowerCase();

  /** The Producer post a script belongs to: the one it was linked to, or the same title on the same day. */
  function postFor(s) {
    const all = posts();
    return all.find((p) => s.postId && p.id === s.postId) || (s.date ? all.find((p) => p.date === s.date && low(p.title) === low(s.title)) : null) || null;
  }
  /** Scripts for this week and later, oldest day first; undated ones after them; past ones apart. */
  function lists() {
    const from = D.add(D.today(), -1);
    const all = items();
    const asked = all.filter((s) => s.status === 'asked');
    const done = all.filter((s) => s.status !== 'asked');
    const byDay = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    const upcoming = done.filter((s) => s.date && s.date >= from).sort(byDay);
    const undated = done.filter((s) => !s.date);
    const past = done.filter((s) => s.date && s.date < from).sort(byDay).reverse();
    return { asked, upcoming, undated, past };
  }
  const current = () => {
    const l = lists();
    return [...l.upcoming, ...l.undated];
  };

  function fullText(s) {
    return [
      s.title,
      s.onScreen ? `On screen: ${s.onScreen}` : '',
      s.say ? `Say:\n${s.say}` : '',
      s.shots && s.shots.length ? `Shots:\n${s.shots.map((x) => `- ${x}`).join('\n')}` : '',
      s.caption ? `Caption: ${s.caption}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  /** Reviewer's check on what you'd say, show and write (it is not saved to Reviewer's history). */
  function review(s) {
    if (!CM.reviewer || s.status === 'asked') return null;
    try {
      return CM.reviewer.check([s.onScreen, s.say, s.caption].filter(Boolean).join('\n'), { sponsored: !!s.ad });
    } catch (e) {
      return null;
    }
  }

  /** Pick up scripts a run added while this page was open. */
  function pull() {
    if (!CM.store.pull) return;
    CM.store.pull(KEY).then((v) => {
      if (!okState(v)) return;
      st = v;
      if (root) render();
    });
  }
  pull();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    pull();
    if (CM.store.pull) CM.store.pull('loop');
  });

  /** Every change goes to the server, which sends back the whole list (and may add or remove a Producer post). */
  async function send(body, done) {
    if (!CM.server) {
      msg = 'Scripts need the Jarvis server. Open Jarvis from its web address.';
      return render();
    }
    if (busy) return;
    busy = true;
    try {
      const r = await fetch('/api/scripts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (j && okState(j.scripts)) {
        st = j.scripts;
        CM.store.keep(KEY, st);
      }
      msg = !r.ok ? 'Couldn’t save. Check your connection and try again.' : j.error || (done ? done(j) : '');
      if (r.ok && CM.producer && CM.producer.pull) CM.producer.pull();
    } catch (e) {
      msg = 'Couldn’t reach Jarvis. Try again in a moment.';
    }
    busy = false;
    render();
  }

  const W = (CM.writer = {
    items,
    /** ok: ready to film; fix: being rewritten; need: waiting for you (stuck, or sent back to draft); asked. */
    counts() {
      const n = { ok: 0, draft: 0, fix: 0, stuck: 0, asked: 0 };
      for (const s of current()) n[s.status] = (n[s.status] || 0) + 1;
      n.asked = lists().asked.length;
      n.need = n.stuck + n.draft;
      return n;
    },
    /** For a Producer post: "script ready", "script being rewritten" and so on, or '' if there is none. */
    statusOf(p) {
      const s = items().find((x) => x.status !== 'asked' && postFor(x) === p);
      return s ? { ok: 'script ready', fix: 'script being rewritten', stuck: 'script needs you' }[s.status] || 'script draft' : '';
    },
    /** Editor uses the script's caption until you write your own there. */
    captionFor(postId) {
      const p = posts().find((x) => x.id === postId);
      const s = p ? items().find((x) => x.status !== 'asked' && x.caption && postFor(x) === p) : null;
      return s ? s.caption : '';
    },
    /** Ideas in the pipeline that have no script and haven't been asked for. */
    unscripted() {
      const all = items();
      return ideas().filter((i) => !all.some((s) => s.ideaId === i.id || low(s.title) === low(i.title)));
    },
    status() {
      const n = W.counts();
      const parts = [];
      if (n.ok) parts.push(`${n.ok} ready to film`);
      if (n.fix) parts.push(`${n.fix} being rewritten`);
      if (n.need) parts.push(`${n.need} need${n.need === 1 ? 's' : ''} you`);
      if (n.asked) parts.push(`${n.asked} asked for`);
      return parts.length ? parts.join(' · ') : 'No scripts yet';
    },
    /** Studio's "Waiting on you": scripts Reviewer couldn't get right in 3 rewrites. */
    waiting() {
      return items()
        .filter((s) => s.status === 'stuck')
        .map((s) => ({
          key: 'wr:' + s.id,
          title: `Script needs you: ${s.title}`,
          sub: blockers(s)[0] || 'Reviewer couldn’t fix it in 3 rewrites.',
          acts: [{ label: 'Use it anyway', primary: true, run: () => send({ op: 'ok', id: s.id }, () => 'Ready to film.') }],
        }));
    },
    /** Watchdog: the content loop should write something at least every 7 hours between 7 AM and 11 PM. */
    health() {
      const L = CM.store.get('loop', null);
      if (!CM.server || !L) return { ok: null, text: 'Content loop: waiting for the server' };
      const ref = Date.parse(L.lastRun || L.since || '');
      if (!isFinite(ref)) return { ok: null, text: 'Content loop: waiting for its first run' };
      const ny = (o) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...o });
      const hour = Number(ny({ hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
      const when = ny({ weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(ref));
      if (hour >= 7 && hour < 23 && Date.now() - ref >= 7 * 3600e3) return { ok: false, text: L.lastRun ? `Content loop hasn’t run since ${when}` : `Content loop hasn’t run since the server started (${when})` };
      return { ok: true, text: L.lastRun ? `Content loop last ran ${when}` : 'Content loop: waiting for its first run' };
    },
  });

  function scriptCard(s, isNext) {
    const r = review(s);
    const p = postFor(s);
    const isOpen = open.has(s.id) ? true : open.has('-' + s.id) ? false : isNext;
    const meta = [s.date ? D.label(s.date) : 'No day yet', s.length, s.ad ? '#ad' : '', label(s), p ? 'in Producer' : ''].filter(Boolean).join(' · ');
    const must = [...new Set([...blockers(s), ...(r ? r.fix : [])])];
    const flag =
      s.status === 'stuck'
        ? '<span class="wr-flag need">Needs you</span>'
        : s.status === 'fix'
          ? '<span class="wr-flag work">Being rewritten</span>'
          : r
            ? r.fix.length
              ? `<span class="wr-flag fix">${r.fix.length} to fix</span>`
              : '<span class="wr-flag ok">Reviewer: OK</span>'
            : '';
    const okLabel = s.status === 'ok' ? 'Back to draft' : s.status === 'fix' || s.status === 'stuck' ? 'Use it anyway' : 'Sounds like me';
    const edit = editing === s.id;
    const body = edit
      ? `<label class="field">On screen<input data-f="onScreen" maxlength="200" value="${esc(s.onScreen || '')}"></label>
         <label class="field">Say<textarea data-f="say" rows="9" maxlength="3000">${esc(s.say || '')}</textarea></label>
         <label class="field">Caption<textarea data-f="caption" rows="2" maxlength="600">${esc(s.caption || '')}</textarea></label>
         <div class="row wr-acts"><button class="btn primary" type="button" data-save="${esc(s.id)}">Save</button><button class="btn" type="button" data-cancel="1">Cancel</button></div>`
      : `${s.onScreen ? `<div class="wr-sec"><h4>On screen</h4><p class="wr-screen">${esc(s.onScreen)}</p></div>` : ''}
         <div class="wr-sec"><h4>Say</h4><p class="wr-say">${esc(s.say)}</p></div>
         ${s.shots && s.shots.length ? `<div class="wr-sec"><h4>Shots</h4><ul>${s.shots.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
         ${s.caption ? `<div class="wr-sec"><h4>Caption</h4><p>${esc(s.caption)}</p></div>` : ''}
         ${s.notes && s.notes.length ? `<div class="wr-sec"><h4>Notes</h4><ul>${s.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
         ${must.length || (r && r.check.length) ? `<div class="wr-sec wr-rev"><h4>Reviewer${s.status === 'fix' ? ' · the next run rewrites this' : s.status === 'stuck' ? ` · ${s.tries || 3} rewrites didn’t fix it` : ''}</h4><ul>${must.map((x) => `<li class="fix">${esc(x)}</li>`).join('')}${(r ? r.check : []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
         <div class="row wr-acts">
           <button class="btn${s.status === 'ok' ? '' : ' primary'}" type="button" data-ok="${esc(s.id)}">${okLabel}</button>
           <button class="btn" type="button" data-copyall="${esc(s.id)}">Copy script</button>
           ${s.caption ? `<button class="btn" type="button" data-copycap="${esc(s.id)}">Copy caption</button>` : ''}
           <button class="btn" type="button" data-edit="${esc(s.id)}">Edit</button>
           <button class="icon" type="button" data-del="${esc(s.id)}" aria-label="Delete script">×</button>
         </div>`;
    return `<li class="pr-post wr-row wr-${s.status}">
      <details data-id="${esc(s.id)}"${isOpen || edit ? ' open' : ''}>
        <summary><span class="wr-sum"><b>${esc(s.title)}</b><small>${esc(meta)}</small></span>${flag}</summary>
        ${body}
      </details>
    </li>`;
  }
  const askedCard = (s) => `<li class="pr-post wr-row wr-asked"><div class="wr-sum"><b>${esc(s.title)}</b><small>Asked ${esc(D.rel(s.asked || D.today()))}${s.ask ? ` · ${esc(s.ask)}` : ''} · written within half a day</small></div><button class="icon" type="button" data-del="${esc(s.id)}" aria-label="Cancel this request">×</button></li>`;

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const l = lists();
    const n = W.counts();
    const all = [...l.upcoming, ...l.undated];
    const next = all.find((s) => s.status === 'stuck' || s.status === 'draft') || l.upcoming[0];
    $('wrCounts').innerHTML = [
      ['ok', 'ready to film'],
      ['fix', 'being rewritten'],
      ['need', 'need you'],
      ['asked', 'asked for'],
    ]
      .map(([k, t]) => `<div class="ed-count wr-c-${k}"><b class="num">${n[k] || 0}</b><span>${t}</span></div>`)
      .join('');
    $('wrMsg').textContent = msg;
    const cur = [...l.upcoming, ...l.undated];
    $('wrList').innerHTML =
      (cur.length ? cur.map((s) => scriptCard(s, next && s.id === next.id)).join('') : '<li class="empty">No scripts yet. The content loop keeps the next 14 days written, or ask for one on the right.</li>') + l.asked.map(askedCard).join('');
    $('wrPast').hidden = !l.past.length;
    $('wrPastList').innerHTML = l.past.map((s) => scriptCard(s, false)).join('');
    $('wrPastN').textContent = `Earlier scripts (${l.past.length})`;
    const un = W.unscripted().slice(0, 8);
    $('wrIdeas').innerHTML = un.length
      ? un.map((i) => `<li class="w-mail"><div><b>${esc(i.title)}</b>${i.hook ? `<small class="w-src">${esc(i.hook)}</small>` : ''}</div><button class="btn small" type="button" data-askidea="${esc(i.id)}">Get script</button></li>`).join('')
      : '<li class="empty">Every idea in the pipeline has a script.</li>';
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    const find = (id) => items().find((s) => s.id === id);
    if (b.dataset.askidea) {
      const i = CM.tiktok && CM.tiktok.idea(b.dataset.askidea);
      if (!i) return;
      return send({ op: 'ask', title: i.title, ideaId: i.id, ask: i.hook || '' }, () => `Asked for “${i.title.slice(0, 50)}”. It’ll be here within half a day.`);
    }
    if (b.dataset.copyall || b.dataset.copycap) {
      const s = find(b.dataset.copyall || b.dataset.copycap);
      if (!s) return;
      CM.copy(b.dataset.copyall ? fullText(s) : s.caption).then((ok) => {
        msg = ok ? (b.dataset.copyall ? 'Script copied.' : 'Caption copied.') : 'Couldn’t copy. Select the text and copy it by hand.';
        render();
      });
      return;
    }
    if (b.dataset.ok) {
      const s = find(b.dataset.ok);
      if (!s) return;
      if (s.status === 'ok') return send({ op: 'ok', id: s.id, on: false }, () => 'Back to draft. The runs leave it alone until you approve it again.');
      // The server puts it on Producer's calendar with the script's shots, unless it's there already.
      return send({ op: 'ok', id: s.id }, () => (s.date && s.date >= D.today() ? `Ready to film. It’s on Producer’s calendar for ${D.label(s.date)} with its shot list.` : 'Ready to film. Give it a day in Producer when you plan the week.'));
    }
    if (b.dataset.edit) {
      editing = b.dataset.edit;
      open.add(editing);
      msg = '';
      return render();
    }
    if (b.dataset.cancel) {
      editing = '';
      return render();
    }
    if (b.dataset.save) {
      const box = b.closest('details');
      const val = (f) => (box.querySelector(`[data-f="${f}"]`) || {}).value;
      const id = b.dataset.save;
      editing = '';
      return send({ op: 'edit', id, onScreen: val('onScreen'), say: val('say'), caption: val('caption') }, () => 'Saved. The script runs won’t write over your version.');
    }
    if (b.dataset.del) {
      const s = find(b.dataset.del);
      if (!s) return;
      if (s.status !== 'asked' && !window.confirm(`Delete the script for “${s.title.slice(0, 60)}”?`)) return;
      return send({ op: 'del', id: s.id }, () => (s.status === 'asked' ? 'Request canceled.' : 'Script deleted.'));
    }
  }
  // Remember which scripts you opened or closed, so a redraw keeps them that way.
  function onToggle(e) {
    const d = e.target;
    if (!d.dataset || !d.dataset.id) return;
    open.delete(d.dataset.id);
    open.delete('-' + d.dataset.id);
    open.add(d.open ? d.dataset.id : '-' + d.dataset.id);
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const title = $('wrTitle').value.trim();
    if (!title) {
      msg = 'Say what the video is about first.';
      return render();
    }
    send({ op: 'ask', title, ask: $('wrAsk').value.trim(), date: $('wrDate').value }, () => {
      $('wrTitle').value = '';
      $('wrAsk').value = '';
      return `Asked for “${title.slice(0, 50)}”. It’ll be here within half a day.`;
    });
  }

  CM.panels.writer = {
    eyebrow: 'Writer · full scripts',
    sub: 'A full script in your voice for every post: what to say, the first-frame text, the shots and the caption. Reviewer approves the clean ones; change anything that doesn’t sound like you, then film it.',
    status: () => W.status(),
    waiting: () => W.waiting(),
    health: () => W.health(),
    summary: () => {
      const l = lists();
      const nx = [...l.upcoming, ...l.undated][0];
      return `Writer: ${W.status()}.${nx ? ` Next up: ${nx.title}${nx.date ? `, ${D.rel(nx.date)}` : ''}.` : ''}`;
    },
    mount(el) {
      root = el;
      msg = '';
      editing = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s8"><header class="card-h"><h3>Scripts</h3><span class="fine">this week and on</span></header>
          <div class="ed-counts wr-counts" id="wrCounts"></div>
          <p class="fine" id="wrMsg" aria-live="polite"></p>
          <ul class="pr-list" id="wrList"></ul>
          <details class="wr-past" id="wrPast" hidden><summary id="wrPastN"></summary><ul class="pr-list" id="wrPastList"></ul></details>
        </article>
        <div class="s4 wr-side">
          <article class="card"><header class="card-h"><h3>Ask for a script</h3></header>
            <form id="wrAskForm" class="wr-form">
              <label class="field">What’s the video?<input id="wrTitle" maxlength="140" placeholder="Bench lockout: the one cue that fixed mine" autocomplete="off"></label>
              <label class="field">Anything to know? (optional)<textarea id="wrAsk" rows="2" maxlength="300" placeholder="30 seconds, funny, film it at work"></textarea></label>
              <label class="field">Day (optional)<input id="wrDate" type="date"></label>
              <button class="btn primary" type="submit">Ask</button>
            </form>
            <p class="fine">The next content run writes it in your voice, usually within 3 hours.</p>
          </article>
          <article class="card"><header class="card-h"><h3>Ideas without a script</h3></header>
            <ul class="pr-list" id="wrIdeas"></ul>
          </article>
          <article class="card"><header class="card-h"><h3>How it works</h3></header>
            <ol class="ed-steps">
              <li>Six times a day Claude keeps the <b>next 14 days</b> of scripts written, from Scout’s research and your voice guide.</li>
              <li>Reviewer checks each one for wrong numbers, brand mentions without #ad and lines you’d never say. A clean one is <b>approved on its own</b> and goes on Producer’s calendar with its shot list.</li>
              <li>One with a problem goes back to be rewritten. After 3 tries it waits for you here and in Studio.</li>
              <li>Edit anything that doesn’t sound like you: runs never write over your version. <b>Back to draft</b> stops Reviewer approving it again until you do.</li>
            </ol>
          </article>
        </div>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('submit', onSubmit);
      el.addEventListener('toggle', onToggle, true);
      pull();
      render();
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('submit', onSubmit);
        root.removeEventListener('toggle', onToggle, true);
      }
      root = null;
    },
  };
})();
