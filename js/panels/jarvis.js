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
    q = q.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().replace(/^the\s+/, '');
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

    if (/^(help|\?|commands|what can you do)/.test(l)) {
      return say('Ask me what’s on today, what’s due for school, your budget, your posting plan, your TikTok numbers, or how a bot is doing. Say "open" and a name to go there.');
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
    // The life desks answer from their own records first.
    const notOpen = !/^(open|show|go to|launch|take me to)\b/.test(l) && !/\b(bots?|coins?|trading|trader|copy|forex|crypto|price action|po)\b/.test(l);
    if (notOpen && CM.tube && /\b(youtube|cartoons?|idea dump)\b/.test(l)) return say(CM.tube.summary());
    if (notOpen && CM.panels.money && /\b(business money|profit|revenue|set aside|taxes?)\b/.test(l)) return say(CM.panels.money.summary());
    if (notOpen && CM.panels.deals && /\b(deals?|sponsors?|sponsorships?|sponsored|media kit|brands?)\b/.test(l)) return say(CM.panels.deals.summary());
    if (notOpen && CM.panels.sales && /\b(sales|orders?|customers?|support)\b/.test(l)) return say(CM.panels.sales.summary());
    if (notOpen && CM.panels.community && /\b(comments?|dms?|collabs?|community|replies)\b/.test(l)) return say(CM.panels.community.summary());
    if (notOpen && CM.panels.reviewer && /\b(reviewer|review|drafts?)\b/.test(l)) return say(CM.panels.reviewer.summary());
    if (notOpen && CM.panels.newsletter && /\b(newsletter|email list|subscribers?|weekly email)\b/.test(l)) return say(CM.panels.newsletter.summary());
    if (notOpen && CM.panels.rules && /\b(rules|llc|ein|disclosures?|legal)\b/.test(l)) return say(CM.panels.rules.summary());
    if (notOpen && CM.panels.ads && /\b(ads|ad budget|ad spend|paid ads)\b/.test(l)) return say(CM.panels.ads.summary());
    if (notOpen && CM.panels.career && /\b(jobs?|career|internships?|applications?|resume|interviews?)\b/.test(l)) return say(CM.panels.career.summary());
    if (notOpen && CM.panels.writer && /\b(writer|scripts?)\b/.test(l)) return say(CM.panels.writer.summary());
    if (notOpen && CM.panels.editor && /\b(editor|edit|edits|editing|edited|clips?|ready to post|schedule (my |the )?(posts?|videos?))\b/.test(l)) return say(CM.panels.editor.summary());
    if (notOpen && CM.panels.producer && /\b(post|posts|posting|producer|shot list|film)\b/.test(l)) return say(CM.panels.producer.summary());
    if (notOpen && CM.panels.planner && /\b(today|my day|plan|schedule|to-?dos?|shifts?|this week)\b/.test(l)) return say(CM.panels.planner.summary());
    if (notOpen && CM.panels.school && /\b(school|class|classes|homework|assignments?|exams?|quiz|quizzes|tests?|study)\b/.test(l)) return say(CM.panels.school.summary());
    if (notOpen && CM.panels.wallet && /\b(budget|bills?|spent|spending|money|wallet|subscriptions?|savings?)\b/.test(l)) return say(CM.panels.wallet.summary());
    if (notOpen && CM.panels.scout && /\b(scout|ideas?|research|trends?|trending)\b/.test(l)) return say(CM.panels.scout.summary());
    if (notOpen && CM.panels.maker && /\b(maker|products?|playbook|launch|selling)\b/.test(l)) return say(CM.panels.maker.summary());
    if (notOpen && CM.panels.librarian && /\b(librarian|voice guide|my voice|remember|decisions?)\b/.test(l)) return say(CM.panels.librarian.summary());
    if (CM.tiktok && /\b(tiktok|followers|likes|views|content)\b/.test(l) && !/^open/.test(l)) {
      return say(CM.tiktok.describe());
    }
    if (/\b(copy|copying|wallets)\b/.test(l) && !/^open/.test(l) && CM.panels['copy-bot']) return say(CM.panels['copy-bot'].summary());
    if (/\b(price action|chart bot|swing trades?|day trades?)\b/.test(l) && !/^open/.test(l) && CM.panels['pa-bot']) return say(CM.panels['pa-bot'].summary());
    if (/\b(trading|bots?|paper|coins?|crypto)\b/.test(l) && !/^open/.test(l) && CM.panels['trading-bots']) {
      return say(CM.panels['trading-bots'].summary());
    }
    if (/\b(time|date|what day)\b/.test(l) && l.length < 30) {
      const d = new Date();
      return say(`It's ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} on ${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}.`);
    }
    if (/\b(status|report|everything|how are we|summary|brief me|briefing)\b/.test(l)) {
      const parts = [CM.app.greeting()];
      if (CM.planner) parts.push(`Today: ${CM.planner.status()}.`);
      if (CM.tiktok) parts.push(CM.tiktok.describe());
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
    sub: 'Talk or type. Jarvis knows your TikTok and your bots, and answers out loud.',
    status: () => (CM.voice && CM.voice.enabled ? 'voice on' : 'online'),
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s12 console">
          <ol class="msgs" id="jvLog" aria-live="polite"></ol>
          <div class="chips" role="group" aria-label="Suggestions">
            ${['status', 'what\'s today', 'school', 'budget', 'how many followers', 'help'].map((s) => `<button type="button" class="chip-btn" data-say="${s}">${s}</button>`).join('')}
          </div>
          <form class="row" id="jvForm">
            ${CM.voice.canListen ? '<button class="mic" type="button" id="jvMic" aria-label="Talk to Jarvis">🎙</button>' : ''}
            <label class="sr" for="jvInput">Message Jarvis</label>
            <input id="jvInput" class="grow" placeholder="Ask Jarvis… (try “status”)" autocomplete="off" maxlength="300">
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
