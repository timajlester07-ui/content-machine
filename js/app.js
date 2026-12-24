/* Wiring: greeting, voice, dashboards over the room, keyboard and #hash routing.
   index.html is the Studio (js/studio.js); classic.html is the old particle world (js/scene.js). */
(function () {
  'use strict';
  const CM = window.CM;

  /* Every page Jarvis can open. pos is [x, z] in the old world (the core sits at z = -40). */
  CM.config = { owner: 'sir' };
  CM.projects = [
    { id: 'jarvis', name: 'Jarvis', pos: [-10, -22], color: '#9fc4ff', aliases: ['assistant'] },
    { id: 'coach', name: 'Coach', pos: [-3.5, -28], color: '#ffb03b', aliases: ['habits', 'check in', 'check-in', 'training', 'gym'] },
    { id: 'planner', name: 'Planner', pos: [1, -33], color: '#f2d06b', aliases: ['plan', 'today', 'my day', 'schedule', 'to-do', 'todo', 'to do', 'shifts', 'work'] },
    { id: 'school', name: 'School', pos: [13, -29], color: '#7aa7ff', aliases: ['classes', 'homework', 'assignments', 'exams', 'tests', 'study'] },
    { id: 'wallet', name: 'Wallet', pos: [-30, -31], color: '#43d99a', aliases: ['budget', 'money', 'bills', 'spending', 'subscriptions', 'savings'] },
    { id: 'career', name: 'Career', pos: [-36, -33], color: '#8fd0a0', aliases: ['jobs', 'job search', 'internship', 'internships', 'applications', 'resume', 'career desk'] },
    { id: 'producer', name: 'Producer', pos: [-12, -45], color: '#ff4f7b', aliases: ['posting', 'posting plan', 'shot list', 'shot lists', 'posts'] },
    { id: 'editor', name: 'Editor', pos: [-6, -56], color: '#ff7ad9', aliases: ['edit', 'editing', 'edits', 'clips', 'my clips', 'video edits', 'edit queue', 'ready to post'] },
    { id: 'writer', name: 'Writer', pos: [-16, -61], color: '#ff8fb1', aliases: ['scripts', 'script', 'my scripts', 'full scripts', 'write a script', 'writer desk'] },
    { id: 'content', name: 'TikTok', pos: [-16, -33], color: '#ff4f7b', aliases: ['content', 'videos', 'make powerlifting fly'] },
    { id: 'scout', name: 'Scout', pos: [17, -41], color: '#4fc3ff', aliases: ['research', 'trends', 'ranked ideas', 'video ideas'] },
    { id: 'maker', name: 'Maker', pos: [2, -50], color: '#e3b8ff', aliases: ['product', 'products', 'playbook', 'meet prep playbook', 'launch', 'store'] },
    { id: 'librarian', name: 'Librarian', pos: [21, -27], color: '#9ff0ff', aliases: ['library', 'memory', 'voice guide', 'my voice', 'decisions'] },
    { id: 'reviewer', name: 'Reviewer', pos: [-5, -39], color: '#c9b8ff', aliases: ['review', 'check my script', 'check a script', 'check my caption', 'drafts'] },
    { id: 'community', name: 'Community', pos: [-20, -51], color: '#ffa36c', aliases: ['comments', 'dms', 'dm', 'collabs', 'replies'] },
    { id: 'sales', name: 'Sales & Support', pos: [12, -52], color: '#f7c873', aliases: ['sales', 'orders', 'customers', 'support', 'customer questions'] },
    { id: 'money', name: 'Business Money', pos: [24, -50], color: '#3ddc84', aliases: ['money desk', 'business money', 'profit', 'revenue', 'set aside', 'taxes'] },
    { id: 'deals', name: 'Deals', pos: [28, -38], color: '#ffd98f', aliases: ['sponsors', 'sponsorships', 'sponsorship', 'media kit', 'brands', 'brand deals'] },
    { id: 'newsletter', name: 'Newsletter', pos: [-32, -46], color: '#9fd3ff', aliases: ['email list', 'subscribers', 'weekly email'] },
    { id: 'rules', name: 'Rules', pos: [-34, -20], color: '#d8d2c4', aliases: ['business setup', 'llc', 'ein', 'disclosures', 'legal'] },
    { id: 'ads', name: 'Ads', pos: [30, -25], color: '#ff9e6d', aliases: ['paid ads', 'ad budget', 'ad spend', 'ad tests'] },
    { id: 'ytdump', name: 'Idea Dump', pos: [34, -44], color: '#ffc94d', aliases: ['youtube', 'youtube floor', 'idea dump', 'dump', 'dump an idea', 'cartoons'] },
    { id: 'ytscout', name: 'Cartoon Scout', pos: [36, -34], color: '#5ec8f2', aliases: ['youtube scout', 'youtube ideas', 'cartoon ideas'] },
    { id: 'ytwriter', name: 'Cartoon Writer', pos: [32, -54], color: '#ff7f6e', aliases: ['youtube writer', 'youtube scripts', 'cartoon scripts'] },
    { id: 'ytreviewer', name: 'Cartoon Reviewer', pos: [40, -48], color: '#b79bf0', aliases: ['youtube reviewer'] },
    { id: 'ytproducer', name: 'Cartoon Producer', pos: [40, -40], color: '#7ed39a', aliases: ['youtube producer', 'youtube schedule', 'upload days'] },
    { id: 'yteditor', name: 'Cartoon Editor', pos: [38, -58], color: '#ff9ec4', aliases: ['youtube editor', 'cartoon videos'] },
    { id: 'trading-bots', name: 'Coin Bot', pos: [5.5, -24], color: '#43d99a', aliases: ['trading bots', 'trader', 'coins', 'crypto', 'solana'] },
    { id: 'copy-bot', name: 'Copy Bot', pos: [9, -37], color: '#ffb347', aliases: ['copy', 'copy trading', 'wallets', 'copy bot'] },
    { id: 'pa-bot', name: 'Price Action Bot', pos: [-22, -25], color: '#4fc3ff', aliases: ['price action', 'price action bot', 'chart bot', 'swing', 'day trades', 'pa bot'] },
    { id: 'fx-bot', name: 'PO Bot', pos: [-25, -38], color: '#7ee787', aliases: ['po bot', 'po', 'pocket option', 'calls and puts', 'forex', 'fx', 'forex bot', 'currency', 'currencies', 'oanda', 'eur/usd', 'london breakout'] },
  ];

  const $ = (id) => document.getElementById(id);
  const STUDIO = !!$('st-gl');
  let current = null;
  let glOk = false;
  let greetTimer = 0;
  let inWorld = false;
  let spokeGreeting = false;

  function greeting(now = new Date()) {
    const h = now.getHours();
    const d = now.getDay();
    const o = CM.config.owner;
    if (h < 5) return `Up late again, ${o}. The world is quiet.`;
    if (d === 0 || d === 6) return `The weekend, ${o}. Still building, I see.`;
    if (h < 12) return `Good morning, ${o}. Everything is running.`;
    if (h < 17) return `Good afternoon, ${o}. Back at it.`;
    return `Good evening, ${o}. Still building, I see.`;
  }

  /* The spoken welcome. Needs a click or key press first (browser rule). */
  function speakWelcome() {
    if (spokeGreeting) return;
    spokeGreeting = true;
    const n = STUDIO && CM.studio ? CM.studio.count() : 0;
    const line = greeting() + (n ? ` ${n} thing${n > 1 ? 's' : ''} need${n > 1 ? '' : 's'} you.` : '');
    CM.voice.speak(line);
    caption(line);
  }

  function typeGreeting() {
    const el = $('greet');
    const txt = greeting();
    el.setAttribute('aria-label', txt);
    let i = 0;
    clearTimeout(greetTimer);
    const step = () => {
      el.textContent = txt.slice(0, ++i);
      if (i < txt.length) greetTimer = setTimeout(step, 44);
      else $('enterBtn').hidden = false;
    };
    step();
  }

  function onLeave() {
    $('intro').classList.add('is-leaving');
    speakWelcome();
  }

  function onWorld() {
    if (inWorld) return;
    inWorld = true;
    $('intro').hidden = true;
    $('dock').hidden = false;
    $('hint').hidden = false;
    $('talk').hidden = false;
    document.body.classList.add('in-world');
  }

  /* ---------- captions + talk button ---------- */
  let capTimer = 0;
  function caption(text, who) {
    const el = $('caption');
    if (!text) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.innerHTML = `<span class="who">${who === 'you' ? 'You' : 'Jarvis'}</span>${CM.esc(text)}`;
    clearTimeout(capTimer);
    capTimer = setTimeout(() => (el.hidden = true), Math.min(14000, 3000 + text.length * 55));
  }

  async function talk() {
    if (!CM.voice.canListen) return go('jarvis');
    const btn = $('talkBtn');
    btn.setAttribute('aria-pressed', 'true');
    caption('Listening…', 'you');
    try {
      const said = await CM.voice.listen((partial) => partial && caption(partial, 'you'));
      if (!said) {
        caption('');
        return;
      }
      caption(said, 'you');
      const r = await CM.jarvis.ask(said);
      if (r.text) {
        caption(r.text);
        CM.voice.speak(r.text);
      }
    } catch (e) {
      caption(e.message);
    } finally {
      btn.setAttribute('aria-pressed', 'false');
    }
  }

  function syncVoiceBtn() {
    const b = $('voiceBtn');
    b.setAttribute('aria-pressed', String(CM.voice.enabled));
    b.title = CM.voice.enabled ? 'Jarvis speaks replies. Click to mute.' : 'Jarvis is muted. Click to unmute.';
    b.querySelector('span').textContent = CM.voice.enabled ? 'Voice on' : 'Muted';
  }

  /* ---------- dock + meta ---------- */
  function buildDock() {
    $('dock').innerHTML = CM.projects
      .map((p) => `<button type="button" class="dock-btn" data-id="${p.id}" style="--c:${p.color}"><i aria-hidden="true"></i><span>${CM.esc(p.name)}</span><small class="num"></small></button>`)
      .join('');
    // Keep the talk button above the dock however many rows the dock wraps to.
    const dock = $('dock');
    const fit = () => document.documentElement.style.setProperty('--dock-h', dock.offsetHeight + 'px');
    if (window.ResizeObserver) new ResizeObserver(fit).observe(dock);
    fit();
    $('dock').querySelectorAll('.dock-btn').forEach((b) => {
      b.addEventListener('click', () => go(b.dataset.id));
      b.addEventListener('pointerenter', () => glOk && CM.scene.setHover(b.dataset.id));
      b.addEventListener('pointerleave', () => glOk && CM.scene.setHover(null));
    });
  }

  function refreshMeta() {
    if (STUDIO) return CM.studio.refresh();
    for (const p of CM.projects) {
      const mod = CM.panels[p.id];
      let meta = '';
      try {
        meta = mod && mod.status ? mod.status() : '';
      } catch (e) {
        meta = '';
      }
      if (glOk) CM.scene.setMeta(p.id, meta);
      const small = $('dock').querySelector(`[data-id="${p.id}"] small`);
      if (small && small.textContent !== meta) small.textContent = meta;
    }
    const d = new Date();
    $('clock').textContent = d.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + CM.fmt.hm(d);
  }

  /* ---------- dashboards ---------- */
  function setHash(id) {
    try {
      history.replaceState(null, '', id ? '#' + id : location.pathname + location.search);
    } catch (e) {
      if (id) location.hash = id;
    }
  }

  function open(id) {
    const mod = CM.panels[id];
    const p = CM.projects.find((x) => x.id === id);
    if (!mod || !p) return;
    if (current && CM.panels[current].unmount) CM.panels[current].unmount();
    current = id;
    onWorld();
    $('sheetEyebrow').textContent = mod.eyebrow || 'Dashboard';
    $('sheetTitle').textContent = p.name;
    $('sheetSub').textContent = mod.sub || '';
    const sheet = $('sheet');
    sheet.style.setProperty('--accent', p.color);
    sheet.hidden = false;
    sheet.querySelector('.sheet-scroll').scrollTop = 0;
    requestAnimationFrame(() => sheet.classList.add('is-open'));
    const body = $('sheetBody');
    body.innerHTML = '';
    mod.mount(body);
    document.body.classList.add('sheet-open');
    setTimeout(() => {
      if (current !== id) return;
      if (STUDIO) CM.studio.setPaused(true);
      else if (glOk) CM.scene.setPaused(true);
    }, 400);
    setHash(id);
    if (!document.activeElement || document.activeElement === document.body || !sheet.contains(document.activeElement)) {
      $('backBtn').focus({ preventScroll: true });
    }
  }

  function close() {
    if (!current) return;
    const mod = CM.panels[current];
    if (mod.unmount) mod.unmount();
    current = null;
    document.body.classList.remove('sheet-open');
    const sheet = $('sheet');
    sheet.classList.remove('is-open');
    setTimeout(() => {
      if (!current) {
        sheet.hidden = true;
        $('sheetBody').innerHTML = '';
      }
    }, 320);
    setHash(null);
    if (STUDIO) CM.studio.setPaused(false);
    else if (glOk) {
      CM.scene.setPaused(false);
      CM.scene.unfocus();
    }
  }

  /* Fly to the figure first when the world is showing, then open its dashboard. */
  function go(id) {
    if (current || STUDIO) return open(id);
    if (glOk) CM.scene.focus(id);
    else open(id);
  }

  CM.app = { open: go, close, greeting, talk };

  /* The original particle intro over the Studio: the greeting types out, Enter (or a tap) goes in. */
  function playIntro() {
    if (!CM.intro || CM.intro.active()) return false;
    clearTimeout(greetTimer);
    $('greet').textContent = '';
    $('enterBtn').hidden = true;
    const played = CM.intro.play({
      canvas: $('st-introgl'),
      wrap: $('st-intro'),
      onGreet: typeGreeting,
      onLeave: () => {
        speakWelcome();
        CM.studio.setPaused(!!current);
        CM.studio.arrive();
      },
    });
    if (played) CM.studio.setPaused(true);
    return played;
  }

  function bootStudio() {
    inWorld = true;
    CM.studio.init({ open: go, talk, replay: playIntro });
    setInterval(refreshMeta, 1000);
    $('enterBtn').addEventListener('click', () => CM.intro.enter());
    $('skipBtn').addEventListener('click', () => CM.intro.skip());
    const h = location.hash.slice(1);
    if (!(h && CM.panels[h]) && playIntro()) return;
    $('st-intro').hidden = true;
    setTimeout(() => caption(greeting()), 900);
    // Browsers only let a page speak after a click or key press: say the welcome on the first one
    // (not when that first tap is the talk button, so Jarvis doesn't talk over you).
    const first = (e) => {
      removeEventListener('pointerdown', first, true);
      removeEventListener('keydown', first, true);
      if (e.target && e.target.closest && e.target.closest('#talkBtn')) spokeGreeting = true;
      else speakWelcome();
    };
    addEventListener('pointerdown', first, true);
    addEventListener('keydown', first, true);
  }

  function bootWorld() {
    buildDock();
    glOk = CM.scene.init({
      canvas: $('gl'),
      labelsEl: $('labels'),
      projects: CM.projects,
      onGreet: typeGreeting,
      onLeave,
      onWorld,
      onPick: open,
    });
    if (!glOk) {
      document.body.classList.add('no-gl');
      typeGreeting();
      setTimeout(onWorld, 2600);
    }
    refreshMeta();
    setInterval(refreshMeta, 1000);
    $('enterBtn').addEventListener('click', () => (glOk ? CM.scene.enter() : onWorld()));
    $('skipBtn').addEventListener('click', () => {
      if (glOk) CM.scene.skipIntro();
      else onWorld();
      speakWelcome();
    });
  }

  function boot() {
    if (STUDIO) bootStudio();
    else bootWorld();
    $('backBtn').addEventListener('click', close);
    $('talkBtn').addEventListener('click', talk);
    $('talkBtn').title = CM.voice.canListen ? 'Talk to Jarvis' : 'Open Jarvis (this browser can’t take voice input, so type)';
    if ($('voiceBtn')) {
      $('voiceBtn').addEventListener('click', () => {
        CM.voice.setEnabled(!CM.voice.enabled);
        syncVoiceBtn();
      });
      $('voiceBtn').hidden = !CM.voice.canSpeak;
      syncVoiceBtn();
    }

    document.addEventListener('keydown', (e) => {
      const typing = e.target.closest && e.target.closest('input, textarea, select');
      if (STUDIO && CM.intro && CM.intro.active()) {
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.target.closest('button'))) CM.intro.enter();
        return;
      }
      if (e.key === 'Escape') {
        if (current) close();
        else if (STUDIO) CM.studio.escape();
        else if (glOk && CM.scene.mode() === 'intro') CM.scene.enter();
        return;
      }
      if (e.key === 'Enter' && !current && glOk && CM.scene.mode() === 'intro' && !e.target.closest('button')) {
        CM.scene.enter();
        return;
      }
      // Hold-free shortcut: press J in the world to talk to Jarvis.
      if (!typing && !current && inWorld && (e.key === 'j' || e.key === 'J') && !e.metaKey && !e.ctrlKey) talk();
    });

    let rt = 0;
    window.addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(() => {
        const mod = current && CM.panels[current];
        if (mod && mod.resize) mod.resize();
      }, 120);
    });

    const fromHash = () => {
      const h = location.hash.slice(1);
      if (h && CM.panels[h] && h !== current) {
        if (glOk && !STUDIO) CM.scene.skipIntro();
        if (STUDIO && CM.intro && CM.intro.active()) CM.intro.skip();
        open(h);
      } else if (!h && current) close();
    };
    window.addEventListener('hashchange', fromHash);
    fromHash();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
