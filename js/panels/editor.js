/*
 * Editor: the edit queue for every post Producer has planned this week and next.
 * You film, AirDrop the clips to the Mac (Jarvis Clips > Raw), Claude edits them in your style and
 * puts the finished video in Jarvis Clips > Ready to post. This page then shows each video with its
 * caption and posting time, ready to schedule in TikTok Studio. Nothing is posted from here.
 *
 * Saved in the store under 'editor':
 *   { v: 1, time: '18:00', clips: { <id>: { status, caption, time, file, thumb, note, title?, date? } } }
 * <id> is a Producer post id, or its own id for a clip that isn't in Producer (then it has title and date).
 * status: 'wait' (waiting for clips), 'edit' (editing), 'ready' (ready to schedule), 'sched' (scheduled in TikTok).
 * thumb is a small JPEG data URL made on the Mac. The Mac writes this key too, so the page pulls it fresh.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'editor';
  const LABEL = { wait: 'Waiting for clips', edit: 'Editing', ready: 'Ready to schedule', sched: 'Scheduled in TikTok' };
  const STATUSES = Object.keys(LABEL);
  const THUMB = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

  const fresh = () => ({ v: 1, time: '18:00', clips: {} });
  const okState = (v) => v && v.v === 1 && v.clips && typeof v.clips === 'object' && !Array.isArray(v.clips);
  let st = CM.store.get(KEY, null);
  if (!okState(st)) st = fresh();
  let root = null;
  let msg = '';

  const posts = () => (CM.producer ? CM.producer.posts() : []);
  const postOf = (id) => posts().find((p) => p.id === id) || null;

  /** Forget clips whose post day is three weeks gone, so the key stays small. */
  function prune() {
    const old = D.add(D.today(), -21);
    for (const [id, c] of Object.entries(st.clips)) {
      const p = postOf(id);
      const day = p ? p.date : c.date;
      if (!day || day < old) delete st.clips[id];
    }
  }
  const save = () => {
    prune();
    CM.store.set(KEY, st);
  };
  const changed = () => {
    save();
    if (root) render();
  };

  /** Pick up edits Claude finished on the Mac while this page was open. */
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
    if (document.visibilityState === 'visible') pull();
  });

  const timeLabel = (t) => {
    if (!TIME.test(t || '')) return '';
    const [h, m] = t.split(':').map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };

  function row(id, p) {
    const c = st.clips[id] || {};
    return {
      id,
      post: p || null,
      title: p ? p.title : String(c.title || ''),
      date: p ? p.date : String(c.date || ''),
      status: STATUSES.includes(c.status) ? c.status : 'wait',
      caption: String(c.caption || (p && CM.writer ? CM.writer.captionFor(id) : '') || ''), // the script's caption until you write your own
      time: TIME.test(c.time || '') ? c.time : TIME.test(st.time || '') ? st.time : '18:00',
      file: String(c.file || ''),
      thumb: THUMB.test(c.thumb || '') && c.thumb.length < 80000 ? c.thumb : '',
      note: String(c.note || ''),
    };
  }

  /** Producer's unposted posts this week and next (and any older one with a clip still in progress), plus clips not in Producer. */
  function rows() {
    const from = D.add(D.today(), -3);
    const to = D.add(D.weekStart(D.today()), 13);
    const all = posts();
    const ids = new Set(all.map((p) => p.id));
    const out = [];
    for (const p of all) {
      if (p.posted) continue;
      const c = st.clips[p.id];
      const inWindow = p.date >= from && p.date <= to;
      if (inWindow || (c && c.status && c.status !== 'sched' && c.status !== 'wait')) out.push(row(p.id, p));
    }
    for (const [id, c] of Object.entries(st.clips)) {
      if (ids.has(id) || !c.title || !D.valid(c.date)) continue;
      if (c.status === 'sched' && c.date < D.today()) continue;
      out.push(row(id, null));
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.time < b.time ? -1 : 1));
  }

  function set(id, patch) {
    const c = st.clips[id] || (st.clips[id] = { status: 'wait' });
    Object.assign(c, patch);
  }

  const E = (CM.editor = {
    rows,
    label: (s) => LABEL[s] || LABEL.wait,
    timeLabel,
    /** The edit status of a Producer post, or '' when nothing has happened yet. */
    statusOf(id) {
      const c = st.clips[id];
      return c && STATUSES.includes(c.status) && c.status !== 'wait' ? LABEL[c.status] : '';
    },
    counts() {
      const n = { wait: 0, edit: 0, ready: 0, sched: 0 };
      for (const r of rows()) n[r.status]++;
      return n;
    },
    setStatus(id, s) {
      if (!STATUSES.includes(s)) return;
      set(id, { status: s });
      changed();
    },
    /** Studio checkboxes: tick('sched', id) marks a ready video as scheduled (or back to ready). */
    tick(kind, id) {
      if (kind !== 'sched') return;
      const c = st.clips[id];
      E.setStatus(id, c && c.status === 'sched' ? 'ready' : 'sched');
    },
    add(title, date) {
      title = String(title || '').trim().slice(0, 120);
      if (!title || !D.valid(date)) return null;
      const id = CM.uid();
      st.clips[id] = { status: 'wait', title, date };
      changed();
      return id;
    },
    status() {
      const n = E.counts();
      const parts = [];
      if (n.ready) parts.push(`${n.ready} ready to schedule`);
      if (n.edit) parts.push(`${n.edit} editing`);
      if (n.wait) parts.push(`${n.wait} waiting for clips`);
      if (parts.length) return parts.join(' · ');
      return n.sched ? `${n.sched} scheduled` : 'No posts planned';
    },
  });

  function card(r) {
    const late = r.date < D.today() && r.status !== 'sched';
    const wentOut = r.post && r.status === 'sched' && r.date <= D.today();
    return `<li class="pr-post ed-row ed-${r.status}">
      <div class="ed-main">
        ${r.thumb ? `<img class="ed-thumb" src="${esc(r.thumb)}" alt="">` : '<div class="ed-thumb ed-none" aria-hidden="true">no video yet</div>'}
        <div class="ed-body">
          <b>${esc(r.title)}</b>
          <small>${esc(D.label(r.date))} · ${esc(timeLabel(r.time))}${late ? ' · late' : ''}${r.post ? '' : ' · not in Producer'}</small>
          <label class="field ed-status">Status<select data-status="${esc(r.id)}">${STATUSES.map((s) => `<option value="${s}"${s === r.status ? ' selected' : ''}>${LABEL[s]}</option>`).join('')}</select></label>
          ${r.file ? `<small class="ed-file">Video: Jarvis Clips › Ready to post › ${esc(r.file)}</small>` : ''}
          ${r.note ? `<small class="ed-note">${esc(r.note)}</small>` : ''}
          ${wentOut ? `<div class="row ed-out"><button class="btn" type="button" data-out="${esc(r.id)}">It went out</button><small>marks it posted in Producer</small></div>` : ''}
        </div>
        ${r.post ? '' : `<button class="icon" type="button" data-del="${esc(r.id)}" aria-label="Remove">×</button>`}
      </div>
      <details${r.status === 'ready' ? ' open' : ''}><summary>Caption and time</summary>
        <label class="field">Caption<textarea data-cap="${esc(r.id)}" rows="3" maxlength="4000" placeholder="Claude fills this in when it edits the video. You can change it.">${esc(r.caption)}</textarea></label>
        <div class="row ed-acts">
          <label class="field">Post at<input type="time" data-time="${esc(r.id)}" value="${esc(r.time)}"></label>
          <button class="btn" type="button" data-copy="${esc(r.id)}"${r.caption ? '' : ' disabled'}>Copy caption</button>
        </div>
      </details>
    </li>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const rs = rows();
    const n = E.counts();
    $('edCounts').innerHTML = [
      ['ready', 'ready to schedule'],
      ['edit', 'editing'],
      ['wait', 'waiting for clips'],
      ['sched', 'scheduled'],
    ]
      .map(([k, t]) => `<div class="ed-count ed-${k}"><b class="num">${n[k]}</b><span>${t}</span></div>`)
      .join('');
    $('edList').innerHTML = rs.length ? rs.map(card).join('') : '<li class="empty">No posts planned for this week or next. Plan them in Producer, or add a clip below.</li>';
    $('edTime').value = TIME.test(st.time || '') ? st.time : '18:00';
    $('edMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.del) {
      delete st.clips[b.dataset.del];
      return changed();
    }
    if (b.dataset.copy) {
      const r = rows().find((x) => x.id === b.dataset.copy);
      if (!r || !r.caption) return;
      CM.copy(r.caption).then((ok) => {
        msg = ok ? `Caption copied for “${r.title.slice(0, 40)}”. Paste it in TikTok Studio.` : 'Couldn’t copy. Select the caption and copy it by hand.';
        render();
      });
      return;
    }
    if (b.dataset.out && CM.producer) {
      CM.producer.togglePosted(b.dataset.out);
      msg = 'Marked as posted in Producer.';
      return render();
    }
  }
  function onChange(e) {
    const t = e.target;
    if (t.dataset.status) return E.setStatus(t.dataset.status, t.value);
    if (t.dataset.cap) {
      // Saved without redrawing, so the next field you click keeps its focus.
      set(t.dataset.cap, { caption: t.value.slice(0, 4000) });
      save();
      const btn = root.querySelector(`[data-copy="${CSS.escape(t.dataset.cap)}"]`);
      if (btn) btn.disabled = !t.value.trim();
      return;
    }
    if (t.dataset.time) {
      if (!TIME.test(t.value)) return;
      set(t.dataset.time, { time: t.value });
      return changed();
    }
    if (t.id === 'edTime' && TIME.test(t.value)) {
      st.time = t.value;
      return changed();
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const id = E.add($('edTitle').value, $('edDate').value);
    msg = id ? 'Added. Drop its clips in Jarvis Clips › Raw and tell Claude which video they’re for.' : 'Type what the video is and pick a day.';
    if (id) $('edTitle').value = '';
    render();
  }

  CM.panels.editor = {
    eyebrow: 'Editor · clips to finished videos',
    sub: 'Every planned post, from raw clips to a finished video with its caption and time, ready to schedule in TikTok Studio.',
    status: () => E.status(),
    summary: () => {
      const r = rows().find((x) => x.status === 'ready');
      return `Editor: ${E.status()}.${r ? ` Next to schedule: ${r.title}, ${D.rel(r.date)} at ${timeLabel(r.time)}.` : ''}`;
    },
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s8"><header class="card-h"><h3>Every planned post</h3><span class="fine">this week and next</span></header>
          <div class="ed-counts" id="edCounts"></div>
          <p class="fine" id="edMsg" aria-live="polite"></p>
          <ul class="pr-list" id="edList"></ul>
          <form class="row" id="edAdd">
            <label class="field" style="flex-basis:220px">A video that isn’t in Producer<input id="edTitle" maxlength="120" placeholder="Meet day vlog" autocomplete="off"></label>
            <label class="field">Day<input id="edDate" type="date" value="${D.today()}"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
        </article>
        <article class="card s4"><header class="card-h"><h3>How it works</h3></header>
          <ol class="ed-steps">
            <li>Film from the post’s shot list in Producer.</li>
            <li>AirDrop the clips to the Mac and put them in <b>Jarvis Clips › Raw</b>. Tell Claude which post they’re for.</li>
            <li>Claude edits them in your style. The finished video goes in <b>Jarvis Clips › Ready to post</b> and shows here as Ready to schedule.</li>
            <li>Copy the caption, schedule the video in TikTok Studio for the time shown, then set it to Scheduled.</li>
          </ol>
          <p class="fine">Nothing posts from here. TikTok posts it at the time you pick.</p>
          <label class="field mt">Your usual posting time<input id="edTime" type="time"></label>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      pull();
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
