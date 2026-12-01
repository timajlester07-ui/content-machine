/*
 * Jarvis: answers out loud. Known commands (today's session, logging a single or bodyweight,
 * TikTok, BTC, trading, opening any system) run instantly in the page. Anything else goes to
 * Claude: through the Jarvis server when it's running with an Anthropic key, or through
 * claude.ai when the page is open there. With neither, Jarvis says what it can do.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  let root = null;
  const history = [];
  let thinking = false;
  let samplePromise = null;

  const owner = () => CM.config.owner;

  function push(who, text) {
    history.push({ who, text, t: Date.now() });
    if (history.length > 80) history.shift();
    render();
  }

  function findProject(q) {
    q = q.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
    if (!q) return null;
    const words = q.split(/\s+/).filter((x) => x.length > 2);
    return (
      CM.projects.find((p) => p.id !== 'jarvis' && (p.name.toLowerCase() === q || p.id === q || (p.aliases || []).includes(q))) ||
      CM.projects.find((p) => p.id !== 'jarvis' && words.some((x) => p.name.toLowerCase().includes(x) || (p.aliases || []).some((a) => a.includes(x))))
    );
  }

  function context() {
    const now = new Date();
    const lines = [
      `Now: ${now.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}.`,
      'About the owner: Timaj Lester, 20-year-old competitive powerlifter (181 lb class), college student, TikTok creator @timajlester ("Make powerlifting fly"), training for USPA Nationals on the "Road to 1,700" program.',
    ];
    for (const p of CM.projects) {
      const mod = CM.panels[p.id];
      if (p.id !== 'jarvis' && mod && mod.summary) {
        try {
          lines.push(`${p.name}: ${mod.summary()}`);
        } catch (e) {
          /* skip a panel that can't summarize */
        }
      }
    }
    return lines.join('\n');
  }

  async function askClaude(question) {
    const turns = history
      .filter((m) => m.who === 'you' || m.who === 'jarvis')
      .slice(-10)
      .map((m) => ({ role: m.who === 'you' ? 'user' : 'assistant', content: m.text }));
    // The question itself is already the last turn in history.
    if (CM.server && CM.server.claude) {
      const r = await fetch('/api/jarvis', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ context: context(), turns }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Jarvis server error');
      return j.text;
    }
    if (!samplePromise) samplePromise = window.claude && window.claude.use ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
    const sample = await samplePromise;
    if (!sample) return null;
    const rules = `You are Jarvis, a personal assistant with a calm, dry, British butler manner. Address the user as "${owner()}". Your replies are read aloud, so answer in one to three short spoken sentences, with no lists, markdown or emoji. Use the live data below when it helps; never invent numbers that are not in it. If asked to do something you cannot do, say so briefly.\n\nLive data:\n${context()}`;
    const fixed = turns[0] && turns[0].role === 'assistant' ? turns.slice(1) : turns;
    try {
      const { text } = await sample([{ role: 'user', content: rules }, ...fixed], { cache: false, modelTier: 'quick' });
      return text;
    } catch (e) {
      if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(e.code)) {
        samplePromise = Promise.resolve(null);
        return null;
      }
      if (e.code === 'rate_limited') return `I'm being asked too much at once, ${owner()}. Try again in a moment.`;
      throw new Error(e.message || e.code);
    }
  }

  /** Answer one message. Resolves with { text, open? }. Also records both sides in the console. */
  async function ask(raw) {
    const q = String(raw || '').trim();
    if (!q) return { text: '' };
    push('you', q);
    const l = q.toLowerCase();
    const say = (text, open) => {
      push('jarvis', text);
      return { text, open };
    };
    const L = CM.lifting;

    if (/^(help|\?|commands|what can you do)/.test(l)) {
      return say('Ask me for a status report, today\'s workout, your TikTok numbers, or the BTC price. You can log a lift, like "log squat 520 at RPE 8", or your bodyweight. Say "open" and a name to go there.');
    }
    if (l === 'clear') {
      history.length = 0;
      render();
      return { text: '' };
    }
    if (/^(back|exit|close|go back|world)\b/.test(l)) {
      setTimeout(() => CM.app.close(), 400);
      return say(`Back to the world, ${owner()}.`);
    }
    // Logging a top single: "log squat 520 at 8", "I hit 340 on bench rpe 9"
    const lift = /\bsquat/.test(l) ? 'squat' : /\bbench/.test(l) ? 'bench' : /\bdead ?lift|\bdl\b/.test(l) ? 'deadlift' : null;
    if (L && lift && /\b(log|hit|did|got|pulled|made|top single)\b/.test(l)) {
      const nums = (l.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      const rpeM = l.match(/(?:rpe|at)\s*(\d+(?:\.\d+)?)/);
      const rpe = rpeM && +rpeM[1] <= 10 ? +rpeM[1] : null;
      const weight = nums.find((n) => n >= 45);
      if (weight) return say(L.logSingle(lift, weight, rpe), null);
    }
    const bw = l.match(/(?:body ?weight|weighed(?: in)?|weigh(?:-| )?in|\bbw\b)\D{0,12}(\d{2,3}(?:\.\d+)?)/);
    if (L && bw) return say(L.logBodyweight(+bw[1]));
    if (L && /\b(today|workout|training|session|what am i (lifting|doing))\b/.test(l) && !/tiktok|post|film/.test(l)) {
      return say(L.describeToday());
    }
    if (L && /\b(total|1,?700|estimate|maxes)\b/.test(l)) {
      const e = L.estimate();
      return say(`Your estimated total is ${e.total.toLocaleString('en-US')}: squat ${e.squat}, bench ${e.bench}, deadlift ${e.deadlift}. That leaves ${Math.max(0, L.goal() - e.total)} pounds to ${L.goal().toLocaleString('en-US')}.`);
    }
    if (L && /\b(nationals|meet|how long until|days (left|until|to))\b/.test(l)) {
      return say(`${L.daysToMeet()} days until USPA Nationals, ${owner()}.`);
    }
    if (CM.tiktok && /\b(tiktok|followers|likes|views|content)\b/.test(l) && !/^open/.test(l)) {
      return say(CM.tiktok.describe());
    }
    if (/\b(btc|bitcoin)\b/.test(l) && !/^open/.test(l) && CM.panels['btc-15m']) return say(CM.panels['btc-15m'].summary());
    if (/\b(copy|copying|wallets?)\b/.test(l) && !/^open/.test(l) && CM.panels['copy-bot']) return say(CM.panels['copy-bot'].summary());
    if (/\b(price action|chart bot|swing trades?|day trades?)\b/.test(l) && !/^open/.test(l) && CM.panels['pa-bot']) return say(CM.panels['pa-bot'].summary());
    if (/\b(options?|spreads?|alpaca)\b/.test(l) && !/^open/.test(l) && CM.panels['options-bot']) return say(CM.panels['options-bot'].summary());
    if (/\b(trading|bots?|paper|coins?|crypto)\b/.test(l) && !/^open/.test(l) && CM.panels['trading-bots']) {
      const parts = [CM.panels['trading-bots'].summary()];
      if (/\bbots\b|trading/.test(l) && CM.panels['options-bot']) parts.push(CM.panels['options-bot'].summary());
      return say(parts.join(' '));
    }
    if (/\b(time|date|what day)\b/.test(l) && l.length < 30) {
      const d = new Date();
      return say(`It's ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} on ${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}.`);
    }
    if (/\b(status|report|everything|how are we|summary|brief me|briefing)\b/.test(l)) {
      const parts = [CM.app.greeting()];
      if (L) parts.push(L.describeToday());
      if (CM.tiktok) parts.push(CM.tiktok.describe());
      if (CM.btc && CM.btc.price) parts.push(`Bitcoin is at ${f.usd0(CM.btc.price)}.`);
      return say(parts.join(' '));
    }
    const open = l.match(/^(?:jarvis,?\s*)?(open|show|go to|launch|take me to)\s+(.+)/);
    if (open) {
      const target = findProject(open[2]);
      if (target) {
        setTimeout(() => CM.app.open(target.id), 450);
        return say(`Opening ${target.name}.`, target.id);
      }
    }
    if (/^(hi|hello|hey|yo|good (morning|evening|afternoon)|jarvis\??$)/.test(l)) return say(CM.app.greeting());
    if (/thank/.test(l)) return say(`Anytime, ${owner()}.`);

    thinking = true;
    render();
    try {
      const text = await askClaude(q);
      thinking = false;
      if (text) return say(text);
      return say('I don\'t have a command for that yet. Run the Jarvis server with an Anthropic key, or open me on claude.ai, and I can answer anything. Say "help" to hear what I can do now.');
    } catch (e) {
      thinking = false;
      return say(`I couldn't reach Claude just now: ${e.message}.`);
    }
  }

  function render() {
    if (!root) return;
    const log = root.querySelector('#jvLog');
    log.innerHTML =
      history
        .map((m) => `<li class="msg ${m.who}"><span class="who">${m.who === 'you' ? 'You' : 'Jarvis'} · <time class="num">${f.hm(m.t)}</time></span><p>${CM.esc(m.text).replace(/\n/g, '<br>')}</p></li>`)
        .join('') + (thinking ? '<li class="msg jarvis"><span class="who">Jarvis</span><p class="fine">Thinking…</p></li>' : '');
    log.scrollTop = log.scrollHeight;
    const v = root.querySelector('#jvVoice');
    if (v) {
      v.setAttribute('aria-pressed', String(CM.voice.enabled));
      v.textContent = CM.voice.enabled ? 'Voice on' : 'Voice off';
    }
  }

  async function handle(text) {
    const r = await ask(text);
    if (r.text) CM.voice.speak(r.text);
  }

  CM.jarvis = { ask, context };

  CM.panels.jarvis = {
    eyebrow: 'Assistant',
    sub: 'Talk or type. Jarvis knows your training, your TikTok, your bots and the BTC rounds, and answers out loud.',
    status: () => (CM.voice && CM.voice.enabled ? 'voice on' : 'online'),
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s12 console">
          <ol class="msgs" id="jvLog" aria-live="polite"></ol>
          <div class="chips" role="group" aria-label="Suggestions">
            ${['status', "what's today's workout", 'how many followers', 'days to nationals', 'btc', 'help'].map((s) => `<button type="button" class="chip-btn" data-say="${s}">${s}</button>`).join('')}
          </div>
          <form class="row" id="jvForm">
            ${CM.voice.canListen ? '<button class="mic" type="button" id="jvMic" aria-label="Talk to Jarvis">🎙</button>' : ''}
            <label class="sr" for="jvInput">Message Jarvis</label>
            <input id="jvInput" class="grow" placeholder="Ask Jarvis… (try “log squat 520 at RPE 8”)" autocomplete="off" maxlength="300">
            <button class="btn primary" type="submit">Send</button>
            <button class="btn" type="button" id="jvVoice" aria-pressed="true"></button>
          </form>
        </article>
      </div>`;
      el.querySelector('#jvForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = el.querySelector('#jvInput');
        const v = inp.value;
        inp.value = '';
        handle(v);
      });
      el.querySelector('#jvVoice').addEventListener('click', () => {
        CM.voice.setEnabled(!CM.voice.enabled);
        render();
      });
      const mic = el.querySelector('#jvMic');
      if (mic) {
        mic.addEventListener('click', async () => {
          const inp = el.querySelector('#jvInput');
          mic.setAttribute('aria-pressed', 'true');
          try {
            const said = await CM.voice.listen((partial) => (inp.value = partial));
            inp.value = '';
            if (said) handle(said);
          } catch (e) {
            push('jarvis', e.message);
          }
          mic.setAttribute('aria-pressed', 'false');
        });
      }
      el.querySelectorAll('[data-say]').forEach((b) => b.addEventListener('click', () => handle(b.dataset.say)));
      if (!history.length) push('jarvis', `${CM.app.greeting()} Ask for a status report, or tell me what you lifted.`);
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
