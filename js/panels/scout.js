/*
 * Scout: ranked video ideas from research, each with a hook and why it should work, plus research notes.
 * One tap sends an idea to Writer (the TikTok pipeline). New research arrives every Sunday from the
 * scheduled content run (POST /api/scout), or when you ask Claude for it: it is written to this desk's
 * record, and nothing posts or changes anywhere else until you tap. An open page re-reads the record
 * when you come back to it, so it never saves over ideas that arrived while it was open.
 * Saved in the store under 'scout' (shared by every device through the server).
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const KEY = 'scout';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, updated: '', ideas: [], notes: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  const changed = () => {
    save();
    if (root) render();
  };

  /** Pick up ideas a scheduled run added while this page was open. */
  function pull() {
    if (!CM.store.pull) return;
    CM.store.pull(KEY).then((v) => {
      if (!v || v.v !== 1 || !Array.isArray(v.ideas)) return;
      st = v;
      st.notes = Array.isArray(st.notes) ? st.notes : [];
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
    unsent: () => S.ideas().filter((i) => !inWriter(i)),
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
      changed();
      return w;
    },
    sendAll() {
      let n = 0;
      for (const i of S.unsent()) if (S.send(i.id)) n++;
      return n;
    },
    add(title, hook, why) {
      title = String(title || '').trim().slice(0, 140);
      if (!title) return null;
      const rank = st.ideas.reduce((m, x) => Math.max(m, x.rank || 0), 0) + 1;
      const i = { id: CM.uid(), title, hook: String(hook || '').trim().slice(0, 200), why: String(why || '').trim().slice(0, 300), rank, added: D.today(), sent: '' };
      st.ideas.push(i);
      changed();
      return i;
    },
    status() {
      const n = st.ideas.length;
      if (!n) return 'No ideas yet';
      const left = S.unsent().length;
      return left ? `${left} idea${left > 1 ? 's' : ''} to send to Writer` : `${n} ideas, all in Writer`;
    },
  });

  function ideaRow(i) {
    const sent = inWriter(i);
    return `<li class="w-mail${sent ? ' sx-sent' : ''}">
      <div><b><span class="sx-rank num">${esc(String(i.rank || '·'))}</span>${esc(i.title)}</b>
        ${i.hook ? `<small>Hook: “${esc(i.hook)}”</small>` : ''}
        ${i.why ? `<small class="w-src">${esc(i.why)}</small>` : ''}</div>
      <div class="row" style="margin:0;gap:6px">${sent ? `<span class="fine" style="margin:0">In Writer · ${esc(tk().stage(tk().idea(i.sent)))}</span>` : `<button class="btn small primary" type="button" data-send="${i.id}">Send to Writer</button>`}
        <button class="icon" type="button" data-del="${i.id}" aria-label="Remove">×</button></div>
    </li>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const ideas = S.ideas();
    $('sxList').innerHTML = ideas.length ? ideas.map(ideaRow).join('') : '<li class="empty">No research yet. Ask Claude to run Scout, or add an idea below.</li>';
    $('sxWhen').textContent = st.updated ? `Research from ${D.label(st.updated)}` : '';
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
    if (b.dataset.del) {
      st.ideas = st.ideas.filter((i) => i.id !== b.dataset.del);
      return changed();
    }
    if (b.id === 'sxAll') {
      const n = S.sendAll();
      msg = n ? `Sent ${n} idea${n > 1 ? 's' : ''} to Writer. Next: “Plan this week” in Producer.` : 'Nothing new to send.';
      render();
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const i = S.add($('sxTitle').value, $('sxHook').value, '');
    msg = i ? 'Added to the list.' : 'Type the idea first.';
    if (i) {
      $('sxTitle').value = '';
      $('sxHook').value = '';
    }
    render();
  }

  CM.panels.scout = {
    eyebrow: 'Scout · research and trends',
    sub: 'Ranked video ideas from research, with the hook and why each should work. One tap sends an idea to Writer.',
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
          <p class="fine mt">New research comes in every Sunday morning, or when you ask Claude to run Scout. It lands here first; nothing goes to Writer until you tap.</p></article>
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
