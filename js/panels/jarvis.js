/* Jarvis: a command console over every system in the world. Runs entirely in the page. */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  let root = null;
  const history = [];

  function say(who, text) {
    history.push({ who, text, t: Date.now() });
    if (history.length > 80) history.shift();
    render();
  }

  function findProject(q) {
    q = q.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
    if (!q) return null;
    return (
      CM.projects.find((p) => p.id !== 'jarvis' && (p.name.toLowerCase() === q || p.id === q)) ||
      CM.projects.find((p) => p.id !== 'jarvis' && (p.name.toLowerCase().includes(q) || q.split(' ').some((w) => w.length > 2 && p.name.toLowerCase().includes(w))))
    );
  }

  function answer(raw) {
    const q = raw.trim();
    const l = q.toLowerCase();
    const owner = CM.config.owner;
    if (!q) return;
    say('you', q);
    if (/^(help|\?|commands)/.test(l)) {
      return say('jarvis', 'Try: "status", "open trading bots", "btc", "speaking", "content", "time", "back", or "clear".');
    }
    if (l === 'clear') {
      history.length = 0;
      return render();
    }
    if (/^(back|exit|close|world)/.test(l)) {
      say('jarvis', `Back to the world, ${owner}.`);
      return setTimeout(() => CM.app.close(), 400);
    }
    if (/time|date|day/.test(l) && l.length < 30) {
      const d = new Date();
      return say('jarvis', `It's ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} on ${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}.`);
    }
    if (/status|report|everything|how are we|summary/.test(l)) {
      const lines = CM.projects
        .filter((p) => p.id !== 'jarvis' && CM.panels[p.id] && CM.panels[p.id].summary)
        .map((p) => `${p.name}: ${CM.panels[p.id].summary()}`);
      return say('jarvis', `Here's where things stand, ${owner}.\n` + lines.join('\n'));
    }
    const open = l.match(/^(open|show|go to|launch)\s+(.+)/);
    const target = findProject(open ? open[2] : l);
    if (target) {
      const panel = CM.panels[target.id];
      if (!open && panel && panel.summary) return say('jarvis', panel.summary() + ` Say "open ${target.name.toLowerCase()}" to go there.`);
      say('jarvis', `Opening ${target.name}.`);
      return setTimeout(() => CM.app.open(target.id), 350);
    }
    if (/^(hi|hello|hey|yo|good (morning|evening|afternoon))/.test(l)) return say('jarvis', CM.app.greeting());
    if (/thank/.test(l)) return say('jarvis', `Anytime, ${owner}.`);
    say('jarvis', `I don't have a command for that yet. Type "help" to see what I can do.`);
  }

  function render() {
    if (!root) return;
    const log = root.querySelector('#jvLog');
    log.innerHTML = history
      .map((m) => `<li class="msg ${m.who}"><span class="who">${m.who === 'you' ? 'You' : 'Jarvis'} · <time class="num">${f.hm(m.t)}</time></span><p>${CM.esc(m.text).replace(/\n/g, '<br>')}</p></li>`)
      .join('');
    log.scrollTop = log.scrollHeight;
  }

  CM.panels.jarvis = {
    eyebrow: 'Assistant',
    sub: 'Ask for a status report, open any system, or check the time. Everything runs inside this page.',
    status: () => 'online',
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s12 console">
          <ol class="msgs" id="jvLog" aria-live="polite"></ol>
          <div class="chips" role="group" aria-label="Suggestions">
            ${['status', 'btc', 'open trading bots', 'open speaking', 'time', 'help'].map((s) => `<button type="button" class="chip-btn" data-say="${s}">${s}</button>`).join('')}
          </div>
          <form class="row" id="jvForm">
            <label class="sr" for="jvInput">Message Jarvis</label>
            <input id="jvInput" class="grow" placeholder="Ask Jarvis…" autocomplete="off" maxlength="200">
            <button class="btn primary" type="submit">Send</button>
          </form>
        </article>
      </div>`;
      el.querySelector('#jvForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = el.querySelector('#jvInput');
        const v = inp.value;
        inp.value = '';
        answer(v);
      });
      el.querySelectorAll('[data-say]').forEach((b) => b.addEventListener('click', () => answer(b.dataset.say)));
      if (!history.length) say('jarvis', `${CM.app.greeting()} Ask for "status" to hear how everything is running.`);
      render();
      setTimeout(() => {
        const inp = el.querySelector('#jvInput');
        if (inp && matchMedia('(pointer: fine)').matches) inp.focus({ preventScroll: true });
      }, 50);
    },
    unmount() {
      root = null;
    },
  };
})();
