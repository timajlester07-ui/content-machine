/*
 * Community: comments and DMs worth answering. Jarvis can't read your TikTok comments, so you log the
 * ones that matter (people asking to buy, for coaching, brands, good questions) and it drafts a reply
 * in your voice to copy. One tap turns a question into a video idea in Writer or a brand into a lead
 * in Deals. Nothing is posted or sent.
 * Saved in the store under 'community'.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const D = CM.day;
  const f = CM.fmt;
  const KEY = 'community';

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, items: [] };
  const save = () => CM.store.set(KEY, st);
  let root = null;
  let msg = '';
  const changed = () => {
    save();
    if (root) render();
  };

  const KINDS = { buyer: 'Wants to buy', coaching: 'Wants coaching', collab: 'Brand or collab', question: 'Question', hater: 'Hater' };
  function guess(text) {
    const t = String(text).toLowerCase();
    if (/collab|brand|partner|sponsor|ambassador|promo|pr package|work with you/.test(t)) return 'collab';
    if (/coach|train me|online coaching|program for me|write me a/.test(t)) return 'coaching';
    if (/\bbuy\b|price|how much|cost|\blink\b|where (can|do) i get|selling|your program|the playbook/.test(t)) return 'buyer';
    if (/fake|\bcap\b|cringe|weak|steroid|juice|natty|\bnatural\?|\blight\b|half rep|high ?hips/.test(t)) return 'hater';
    return 'question';
  }
  const product = () => {
    try {
      const all = CM.maker.products();
      return all.find((p) => p.status === 'live') || all.find((p) => p.status === 'ready') || null;
    } catch (e) {
      return null;
    }
  };

  /** A short reply in your voice. Edit before you send it. */
  function draft(i) {
    const p = product();
    const live = p && p.status === 'live';
    if (i.kind === 'buyer') return live ? `It’s the ${p.name}${p.price != null ? `, ${f.usd0(p.price)}` : ''}. Link’s in my bio.` : p ? `${p.name} drops soon. Follow so you catch it.` : `Nothing for sale yet. It’s coming, so follow and you’ll see it first.`;
    if (i.kind === 'coaching') return live ? `Not taking clients right now. The ${p.name} is the exact plan I’m running for my own meet. Link’s in my bio.` : `Not taking clients right now. Drop your question here and I might answer it in a video.`;
    if (i.kind === 'collab') return `Appreciate it. Send me the details: what you have in mind, timing and budget.`;
    if (i.kind === 'question') return `Good question. Answering this one in a video.`;
    return '';
  }

  const C = (CM.community = {
    items: () => st.items.slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
    open: () => C.items().filter((i) => i.status === 'open'),
    draft,
    add(who, text, where, kind) {
      text = String(text || '').trim().slice(0, 500);
      if (!text) return null;
      const i = { id: CM.uid(), who: String(who || '').trim().replace(/^@/, '').slice(0, 40), text, where: where === 'dm' ? 'dm' : 'comment', kind: KINDS[kind] ? kind : guess(text), status: 'open', date: D.today(), doneOn: '', video: '', deal: '' };
      st.items.push(i);
      changed();
      return i;
    },
    done(id) {
      const i = st.items.find((x) => x.id === id);
      if (!i) return;
      i.status = i.status === 'open' ? 'done' : 'open';
      i.doneOn = i.status === 'done' ? D.today() : '';
      changed();
    },
    /** Turn a comment into a video idea in Writer (a reply video). */
    toVideo(id) {
      const i = st.items.find((x) => x.id === id);
      if (!i || !CM.tiktok) return null;
      const w = CM.tiktok.addIdea(`Reply: ${i.text.slice(0, 120)}`, i.who ? `@${i.who} asked…` : '');
      if (w) {
        i.video = w.id;
        changed();
      }
      return w;
    },
    /** Turn a brand message into a lead in Deals. */
    toDeal(id) {
      const i = st.items.find((x) => x.id === id);
      if (!i || !CM.deals) return null;
      const d = CM.deals.add(i.who || 'New brand', `They reached out: ${i.text.slice(0, 120)}`, null, 'talking');
      if (d) {
        i.deal = d.id;
        changed();
      }
      return d;
    },
    /** Studio checkboxes: tick('done', id). */
    tick(kind, id) {
      if (kind === 'done') C.done(id);
    },
    status() {
      const n = C.open().length;
      if (!st.items.length) return 'Nothing logged yet';
      const buy = C.open().filter((i) => i.kind === 'buyer' || i.kind === 'collab').length;
      return n ? `${n} to answer${buy ? ` · ${buy} from buyers or brands` : ''}` : 'All answered';
    },
  });

  function itemRow(i) {
    const d = draft(i);
    const acts = [
      d ? `<button class="btn small primary" type="button" data-copy="${i.id}">Copy reply</button>` : '',
      (i.kind === 'question' || i.kind === 'hater') && !i.video ? `<button class="btn small" type="button" data-video="${i.id}">Make it a video</button>` : '',
      i.video ? '<span class="fine" style="margin:0">In Writer</span>' : '',
      i.kind === 'collab' && !i.deal ? `<button class="btn small" type="button" data-deal="${i.id}">Add to Deals</button>` : '',
      i.deal ? '<span class="fine" style="margin:0">In Deals</span>' : '',
      `<button class="btn small" type="button" data-done="${i.id}">${i.status === 'open' ? 'Done' : 'Reopen'}</button>`,
      `<button class="icon" type="button" data-del="${i.id}" aria-label="Remove">×</button>`,
    ].join('');
    return `<li class="w-mail w-card${i.status === 'done' ? ' sx-sent' : ''}"><div class="w-head"><b>${i.who ? `@${esc(i.who)}: ` : ''}“${esc(i.text)}”</b><span class="tag">${esc(KINDS[i.kind])} · ${i.where === 'dm' ? 'DM' : 'comment'}</span></div>
      ${i.status === 'open' ? (d ? `<p class="dr-draft">${esc(d)}</p>` : '<small class="w-src">Skip it, or stitch it in a video if the argument is worth answering.</small>') : ''}
      <div class="row" style="margin:8px 0 0;gap:6px">${acts}</div></li>`;
  }

  function render() {
    if (!root) return;
    const $ = (id) => root.querySelector('#' + id);
    const open = C.open();
    $('cmOpen').innerHTML = open.length ? open.map(itemRow).join('') : '<li class="empty">Nothing waiting. When a comment or DM is worth answering, add it below.</li>';
    const done = C.items().filter((i) => i.status === 'done').slice(0, 8);
    $('cmDone').innerHTML = done.map(itemRow).join('');
    $('cmDoneH').hidden = !done.length;
    $('cmMsg').textContent = msg;
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.done) return C.done(b.dataset.done);
    if (b.dataset.del) {
      st.items = st.items.filter((i) => i.id !== b.dataset.del);
      return changed();
    }
    if (b.dataset.video) {
      msg = C.toVideo(b.dataset.video) ? 'Added to Writer as a reply video.' : 'Writer isn’t loaded, so nothing was added.';
      return render();
    }
    if (b.dataset.deal) {
      msg = C.toDeal(b.dataset.deal) ? 'Added to Deals as “Talking”.' : 'Deals isn’t loaded, so nothing was added.';
      return render();
    }
    if (b.dataset.copy) {
      const i = st.items.find((x) => x.id === b.dataset.copy);
      if (i)
        CM.copy(draft(i)).then((ok) => {
          msg = ok ? 'Copied. Paste it into TikTok and change anything that doesn’t sound like you.' : 'Couldn’t copy here. Select the text and copy it.';
          render();
        });
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const $ = (id) => root.querySelector('#' + id);
    const i = C.add($('cmWho').value, $('cmText').value, $('cmWhere').value, $('cmKind').value);
    msg = i ? `Added as “${KINDS[i.kind]}”.` : 'Type what they said first.';
    if (i) {
      $('cmWho').value = '';
      $('cmText').value = '';
      $('cmKind').value = '';
    }
    render();
  }

  CM.panels.community = {
    eyebrow: 'Community · comments, DMs and collabs',
    sub: 'The comments and DMs worth answering, with a reply drafted in your voice. Questions become videos and brands become deals with one tap. Nothing is posted or sent.',
    status: () => C.status(),
    summary: () => {
      const open = C.open();
      return `Community: ${C.status()}.${open.length ? ` Waiting: ${open.slice(0, 3).map((i) => `${i.who ? '@' + i.who : 'someone'} (${KINDS[i.kind].toLowerCase()})`).join('; ')}.` : ''}`;
    },
    mount(el) {
      root = el;
      msg = '';
      el.innerHTML = `
      <div class="grid">
        <article class="card s12"><header class="card-h"><h3>To answer</h3><span class="fine" id="cmMsg" aria-live="polite"></span></header>
          <ul class="pr-list" id="cmOpen"></ul>
          <form class="row mt" id="cmAdd">
            <label class="field" style="flex-basis:130px">Who<input id="cmWho" maxlength="40" placeholder="@handle" autocomplete="off"></label>
            <label class="field" style="flex-basis:320px">What they said<input id="cmText" maxlength="500" placeholder="Where can I get your program?" autocomplete="off"></label>
            <label class="field" style="flex-basis:110px">Where<select id="cmWhere"><option value="comment">Comment</option><option value="dm">DM</option></select></label>
            <label class="field" style="flex-basis:150px">Kind<select id="cmKind"><option value="">Guess for me</option>${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
            <button class="btn" type="submit" style="align-self:flex-end">Add</button>
          </form>
          <p class="fine mt">Jarvis can’t read your TikTok comments, so add the ones worth answering: people asking to buy or for coaching, brands, and questions that would make a good video.</p></article>
        <article class="card s12" id="cmDoneH"><header class="card-h"><h3>Answered</h3></header><ul class="pr-list" id="cmDone"></ul></article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('submit', onSubmit);
      render();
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
