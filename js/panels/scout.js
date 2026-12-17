/*
 * Scout: ranked video ideas from research, each with a hook, why it should work and where it came from,
 * plus research notes. The content loop (six runs a day, POST /api/scout) adds ideas, re-ranks the list,
 * retires stale ones to the archive (the runs read it so they never repeat an idea) and writes scripts
 * from the top ideas on its own; those show as "Scripted". One tap also sends an idea to the TikTok
 * pipeline board.
 *
 * The server owns the 'scout' key. This page changes it with POST /api/scout ops ({ op: 'sent', id,
 * sent }, { op: 'del', id }, or { ideas: [...] } to add), never as a whole-key save, so a page left open
 * can't wipe research a run added.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'scout';

  const okState = (v) => v && v.v === 1 && Array.isArray(v.ideas);
  let st = CM.store.get(KEY, null);
  if (!okState(st)) st = { v: 1, updated: '', ideas: [], notes: [] };
  st.notes = Array.isArray(st.notes) ? st.notes : [];
  let root = null;
  let msg = '';
  const take = (v) => {
    st = v;
    st.notes = Array.isArray(st.notes) ? st.notes : [];
    CM.store.keep(KEY, st);
  };
  /** Show a change now and send it; the server's copy replaces ours once nothing else is on its way. */
  function change(body, done) {
    CM.store.keep(KEY, st);
    if (root) render();
    if (!CM.server) return Promise.resolve();
    return CM.store.send(KEY, '/api/scout', body).then((j) => {
      if (j.last && okState(j.scout)) take(j.scout);
      if (j.error) msg = j.error;
      else if (done) msg = done(j);
      if (root) render();
    });
  }

  /** Pick up ideas a scheduled run added while this page was open. */
  function pull() {
    if (!CM.store.pull) return;
    CM.store.pull(KEY).then((v) => {
      if (!okState(v)) return;
      take(v);
      if (root) render();
    });
  }
  pull();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pull();
  });
  /** Research notes can carry a link (the Sunday run links its scripts doc). */
  const linked = (text) =>
    esc(text).replace(/https:\/\/[^\s<>"']+/g, (u) => {
      const tail = (u.match(/[.,;:)]+$/) || [''])[0];
      const url = tail ? u.slice(0, -tail.length) : u;
      const label = /^https:\/\/docs\.google\.com\//.test(url) ? 'Open the doc' : 'Open link';
      return `<a href="${url}" target="_blank" rel="noopener">${label}</a>${tail}`;
    });
  const tk = () => CM.tiktok || null;
  const byRank = (a, b) => (a.rank || 99) - (b.rank || 99) || (a.added < b.added ? 1 : -1);
  /** An idea counts as sent while it is still in Writer's pipeline (or posted from it). */
  const inWriter = (i) => !!(i.sent && tk() && tk().idea(i.sent));

  const S = (CM.scout = {
    ideas: () => st.ideas.slice().sort(byRank),
    notes: () => st.notes.slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
    updated: () => st.updated,
    /** Ideas that are neither in Writer's pipeline nor already scripted by the content loop. */
    unsent: () => S.ideas().filter((i) => !inWriter(i) && !i.scripted),
    inWriter,
    /** Send one idea to Writer. Returns the Writer idea, or null. */
    send(id) {
      const i = st.ideas.find((x) => x.id === id);
      const t = tk();
      if (!i || !t) return null;
      if (inWriter(i)) return t.idea(i.sent);
      const w = t.addIdea(i.title, i.hook);
      if (!w) return null;
      i.sent = w.id;
      change({ op: 'sent', id: i.id, sent: w.id });
      return w;
    },
    sendAll() {
      let n = 0;
      for (const i of S.unsent()) if (S.send(i.id)) n++;
      return n;
    },
    /** Add your own idea. The server ranks it first and skips it if it's already on the list or archived. */
    add(title, hook) {
      title = String(title || '').trim().slice(0, 140);
      if (!title) return false;
      if (!CM.server) {
        const rank = st.ideas.reduce((m, x) => Math.max(m, x.rank || 0), 0) + 1;
        st.ideas.push({ id: CM.uid(), title, hook: String(hook || '').trim().slice(0, 200), why: '', rank, added: D.today(), sent: '' });
        change({});
        return true;
      }
      change({ ideas: [{ title, hook: String(hook || '').trim().slice(0, 200) }] }, (j) => (j.added ? 'Added to the top of the list.' : 'That idea is already on the list or in the archive.'));
      return true;
    },
    remove(id) {
      st.ideas = st.ideas.filter((i) => i.id !== id);
      return change({ op: 'del', id }, () => 'Removed. It’s archived so the runs won’t suggest it again.');
    },
    archived: () => (Array.isArray(st.archive) ? st.archive.length : 0),
    status() {
      const n = st.ideas.length;
      if (!n) return 'No ideas yet';
      const scripted = st.ideas.filter((i) => i.scripted).length;
      return `${n} ranked idea${n > 1 ? 's' : ''}${scripted ? ` · ${scripted} scripted` : ''}`;
    },
  });

  function ideaRow(i) {
    const sent = inWriter(i);
    const src = /^https:\/\//.test(String(i.source || '')) ? `<a class="sx-src" href="${esc(i.source)}" target="_blank" rel="noopener">Source</a>` : '';
    return `<li class="w-mail${sent || i.scripted ? ' sx-sent' : ''}">
      <div><b><span class="sx-rank num">${esc(String(i.rank || '·'))}</span>${esc(i.title)}</b>
        ${i.hook ? `<small>Hook: “${esc(i.hook)}”</small>` : ''}
        ${i.why || src ? `<small class="w-src">${esc(i.why || '')}${i.why && src ? ' · ' : ''}${src}</small>` : ''}</div>
      <div class="row" style="margin:0;gap:6px">${i.scripted ? '<span class="wr-flag ok">Scripted</span>' : ''}${sent ? `<span class="fine" style="margin:0">In Writer · ${esc(tk().stage(tk().idea(i.sent)))}</span>` : i.scripted ? '' : `<button class="btn small primary" type="button" data-send="${i.id}">Send to Writer</button>`}
        <button class="icon" type="button" data-del="${i.id}" aria-label="Remove">×</button></div>
    </li>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const ideas = S.ideas();
    $('sxList').innerHTML = ideas.length ? ideas.map(ideaRow).join('') : '<li class="empty">No research yet. The content loop adds ideas on its next run, or add one below.</li>';
    const arch = S.archived();
    $('sxWhen').textContent = [st.updated ? `Research from ${D.label(st.updated)}` : '', arch ? `${arch} archived` : ''].filter(Boolean).join(' · ');
    $('sxAll').hidden = !S.unsent().length;
    const notes = S.notes();
    $('sxNotes').innerHTML = notes.length ? notes.map((n) => `<li class="w-mail"><div><b>${linked(n.text)}</b>${n.date ? `<small class="w-src">${esc(D.label(n.date))}</small>` : ''}</div></li>`).join('') : '<li class="empty">Nothing yet.</li>';
    $('sxMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.send) {
      const w = S.send(b.dataset.send);
      msg = w ? 'Sent to Writer. Plan it in Producer.' : 'Writer isn’t loaded, so nothing was sent.';
      return render();
    }
    if (b.dataset.del) return S.remove(b.dataset.del);
    if (b.id === 'sxAll') {
      const n = S.sendAll();
      msg = n ? `Sent ${n} idea${n > 1 ? 's' : ''} to Writer. Next: “Plan this week” in Producer.` : 'Nothing new to send.';
      render();
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const i = S.add($('sxTitle').value, $('sxHook').value);
    msg = i ? (CM.server ? 'Adding…' : 'Added to the list.') : 'Type the idea first.';
    if (i) {
      $('sxTitle').value = '';
      $('sxHook').value = '';
    }
    render();
  }

  CM.panels.scout = {
    eyebrow: 'Scout · research and trends',
    sub: 'Ranked video ideas from research, with the hook, why each should work and where it came from. The top ones get scripted on their own.',
    status: () => S.status(),
    summary: () => {
      const top = S.unsent().slice(0, 3).map((i) => i.title);
      return `Scout: ${S.status()}.${top.length ? ` Top: ${top.join('; ')}.` : ''}`;
    },
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s8"><header class="card-h"><h3>Ranked ideas</h3><span class="fine" id="sxWhen"></span></header>
          <ul class="pr-list" id="sxList"></ul>
          <div class="row"><button class="btn primary" type="button" id="sxAll">Send all to Writer</button><span class="fine" id="sxMsg" aria-live="polite" style="margin:0"></span></div>
        </article>
        <article class="card s4"><header class="card-h"><h3>Research notes</h3></header><ul class="pr-list" id="sxNotes"></ul>
          <p class="fine mt">The content loop researches six times a day: it adds ideas, re-ranks the list, archives stale ones and writes scripts from the top ideas on its own.</p></article>
        <article class="card s12"><header class="card-h"><h3>Add an idea</h3></header>
          <form class="row" id="sxAdd">
            <label class="field" style="flex-basis:260px">Idea<input id="sxTitle" maxlength="140" placeholder="What a meet actually looks like" autocomplete="off"></label>
            <label class="field" style="flex-basis:260px">Hook (optional)<input id="sxHook" maxlength="200" placeholder="The first line people hear" autocomplete="off"></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('submit', onSubmit);
      render();
      pull();
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('submit', onSubmit);
      }
      root = null;
    },
  };
})();
