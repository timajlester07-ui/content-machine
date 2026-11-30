/* Content Machine: ideas move through Scripting and Filmed to Posted, with a hook writer. */
(function () {
  'use strict';
  const CM = window.CM;
  const KEY = 'content';
  const STAGES = ['Ideas', 'Scripting', 'Filmed', 'Posted'];
  const HOOKS = [
    (t) => `I built ${t} over a weekend. Here's what broke.`,
    (t) => `Nobody talks about this part of ${t}.`,
    (t) => `${cap(t)} after 30 days: the real numbers.`,
    (t) => `Stop doing ${t} the hard way.`,
    (t) => `3 rules I follow for ${t}.`,
    (t) => `Watch me build ${t} from zero.`,
    (t) => `The ${t} setup I wish I had a year ago.`,
    (t) => `POV: you finally automate ${t}.`,
    (t) => `I let a bot handle ${t} for a week.`,
    (t) => `Just having fun. Building ${t}.`,
  ];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const uid = () => Math.random().toString(36).slice(2, 9);

  function seed() {
    const now = Date.now();
    const day = 864e5;
    return [
      { title: 'Build-in-public: a tour of my command center', stage: 2 },
      { title: 'BTC 15m recorder: what hundreds of rounds taught me', stage: 1 },
      { title: 'The four rules my paper-trading bot follows', stage: 0 },
      { title: 'Speaking drills: Point, Reason, Example, Close', stage: 0 },
      { title: 'Weekend build session, sped up', stage: 3, posted: now - day },
      { title: 'Why I paper trade before real money', stage: 3, posted: now - 3 * day },
    ].map((x, i) => ({ id: uid(), created: now - (10 - i) * day, example: true, ...x }));
  }

  let items = CM.store.get(KEY, null) || seed();
  let root = null;
  let hooks = [];
  const save = () => CM.store.set(KEY, items);

  function streak() {
    const days = new Set(items.filter((i) => i.posted).map((i) => new Date(i.posted).toDateString()));
    let n = 0;
    const d = new Date();
    if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
    while (days.has(d.toDateString())) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  const $ = (id) => root.querySelector('#' + id);

  function render() {
    if (!root) return;
    const pipeline = items.filter((i) => i.stage < 3).length;
    const week = items.filter((i) => i.posted && Date.now() - i.posted < 7 * 864e5).length;
    $('cmStats').innerHTML = [
      ['In the pipeline', pipeline, 'Not posted yet'],
      ['Posted this week', week, 'Last 7 days'],
      ['Posting streak', streak(), 'days in a row'],
      ['Total posted', items.filter((i) => i.stage === 3).length, 'All time'],
    ]
      .map(([k, v, n]) => `<article class="card stat"><h3>${k}</h3><p class="big num">${v}</p><p class="fine">${n}</p></article>`)
      .join('');

    $('cmBoard').innerHTML = STAGES.map((name, s) => {
      const list = items.filter((i) => i.stage === s);
      return `<section class="col" aria-label="${name}">
        <header class="col-h"><h3>${name}</h3><span class="fine num">${list.length}</span></header>
        ${s === 0 ? `<form class="add" id="cmAdd"><label class="sr" for="cmNew">New idea</label><input id="cmNew" placeholder="New idea…" autocomplete="off" maxlength="140"><button class="btn" type="submit">Add</button></form>` : ''}
        <ul class="cards">${
          list
            .map(
              (i) => `<li class="idea">
              <p>${CM.esc(i.title)}</p>
              <div class="idea-f">
                ${i.example ? '<span class="tag">Example</span>' : ''}
                ${i.posted ? `<span class="fine num">${new Date(i.posted).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>` : ''}
                <span class="spacer"></span>
                ${s > 0 ? `<button class="icon" type="button" data-act="back" data-id="${i.id}" aria-label="Move back to ${STAGES[s - 1]}">←</button>` : ''}
                ${s < 3 ? `<button class="icon" type="button" data-act="fwd" data-id="${i.id}" aria-label="Move to ${STAGES[s + 1]}">→</button>` : ''}
                <button class="icon" type="button" data-act="del" data-id="${i.id}" aria-label="Delete">✕</button>
              </div></li>`
            )
            .join('') || '<li class="empty">Nothing here.</li>'
        }</ul></section>`;
    }).join('');

    $('cmAdd').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('cmNew').value.trim();
      if (!v) return;
      items.push({ id: uid(), title: v, stage: 0, created: Date.now() });
      save();
      render();
      $('cmNew').focus();
    });

    $('cmHooks').innerHTML = hooks.length
      ? hooks.map((h, i) => `<li><span>${CM.esc(h)}</span><button class="btn small" type="button" data-hook="${i}">Add to ideas</button></li>`).join('')
      : '<li class="empty">Type a topic and the writer drafts five opening lines.</li>';
  }

  function onClick(e) {
    const b = e.target.closest('button[data-act], button[data-hook]');
    if (!b) return;
    if (b.dataset.hook != null) {
      items.push({ id: uid(), title: hooks[+b.dataset.hook], stage: 0, created: Date.now() });
      hooks.splice(+b.dataset.hook, 1);
    } else {
      const it = items.find((i) => i.id === b.dataset.id);
      if (!it) return;
      if (b.dataset.act === 'del') items = items.filter((i) => i !== it);
      if (b.dataset.act === 'fwd') it.stage = Math.min(3, it.stage + 1);
      if (b.dataset.act === 'back') it.stage = Math.max(0, it.stage - 1);
      if (it.stage === 3 && !it.posted) it.posted = Date.now();
      if (it.stage < 3) delete it.posted;
    }
    save();
    render();
  }

  CM.panels['content-machine'] = {
    eyebrow: 'Dashboard · pipeline',
    sub: 'Ideas in, posts out. Move each idea through the pipeline and keep the posting streak alive. Saved in this browser.',
    status: () => `${items.filter((i) => i.stage < 3).length} in pipeline`,
    summary: () => {
      const by = STAGES.map((s, i) => `${items.filter((x) => x.stage === i).length} ${s.toLowerCase()}`).join(', ');
      return `Content pipeline: ${by}. Posting streak ${streak()} days.`;
    },
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <div class="s12 stat-row four" id="cmStats"></div>
        <div class="s12 board" id="cmBoard"></div>
        <article class="card s12"><header class="card-h"><h3>Hook writer</h3></header>
          <form class="row" id="cmHookForm">
            <label class="sr" for="cmTopic">Topic</label>
            <input id="cmTopic" class="grow" placeholder="Topic, for example: a trading bot" maxlength="80" autocomplete="off" value="a personal command center">
            <button class="btn primary" type="submit">Write hooks</button>
          </form>
          <ul class="hooks" id="cmHooks"></ul></article>
      </div>`;
      el.addEventListener('click', onClick);
      $('cmHookForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const t = $('cmTopic').value.trim() || 'this';
        hooks = HOOKS.slice()
          .sort(() => Math.random() - 0.5)
          .slice(0, 5)
          .map((fn) => fn(t));
        render();
      });
      render();
    },
    unmount() {
      if (root) root.removeEventListener('click', onClick);
      root = null;
    },
  };
})();
