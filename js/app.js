/* Wiring: greeting, intro → world, voice, dashboards over the world, keyboard and #hash routing. */
(function () {
  'use strict';
  const CM = window.CM;

  /* Edit these to make the world yours. pos is [x, z] on the ground; the core sits at z = -40. */
  CM.config = { owner: 'sir' };
  CM.projects = [
    { id: 'jarvis', name: 'Jarvis', pos: [-10, -22], color: '#9fc4ff', aliases: ['assistant'] },
    { id: 'lifting', name: 'Lifting', pos: [-3.5, -28], color: '#ffc24a', aliases: ['training', 'program', 'road to 1700', 'powerlifting', 'gym'] },
    { id: 'content', name: 'TikTok', pos: [-16, -33], color: '#ff4f7b', aliases: ['content', 'videos', 'make powerlifting fly'] },
    { id: 'trading-bots', name: 'Coin Bot', pos: [5.5, -24], color: '#43d99a', aliases: ['trading bots', 'trader', 'coins', 'crypto', 'solana'] },
    { id: 'copy-bot', name: 'Copy Bot', pos: [9, -37], color: '#ffb347', aliases: ['copy', 'copy trading', 'wallets', 'copy bot'] },
    { id: 'options-bot', name: 'Options Bot', pos: [19.5, -27], color: '#b48cff', aliases: ['options', 'spreads', 'alpaca', 'stocks'] },
    { id: 'pa-bot', name: 'Price Action Bot', pos: [-22, -25], color: '#4fc3ff', aliases: ['price action', 'price action bot', 'chart bot', 'swing', 'day trades', 'pa bot'] },
    { id: 'fx-bot', name: 'PO Bot', pos: [-25, -38], color: '#7ee787', aliases: ['po bot', 'po', 'pocket option', 'calls and puts', 'forex', 'fx', 'forex bot', 'currency', 'currencies', 'oanda', 'eur/usd', 'london breakout'] },
    { id: 'btc-15m', name: 'BTC 15m Recorder', pos: [13, -31], color: '#5fe0c8', aliases: ['btc', 'bitcoin', 'kalshi', 'recorder'] },
  ];

  const $ = (id) => document.getElementById(id);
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

  /* The spoken welcome: greeting plus today's training. Needs a click or key press first (browser rule). */
  function speakWelcome() {
    if (spokeGreeting) return;
    spokeGreeting = true;
    const L = CM.lifting;
    let line = greeting();
    if (L) {
      const s = L.session();
      line += s.rest ? ` Rest day today. ${L.daysToMeet()} days to Nationals.` : ` Today is ${s.label.replace(' · ', ', ')}: ${s.title}. ${L.daysToMeet()} days to Nationals.`;
    }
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
      if (current === id && glOk) CM.scene.setPaused(true);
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
    if (glOk) {
      CM.scene.setPaused(false);
      CM.scene.unfocus();
    }
  }

  /* Fly to the figure first when the world is showing, then open its dashboard. */
  function go(id) {
    if (current) return open(id);
    if (glOk) CM.scene.focus(id);
    else open(id);
  }

  CM.app = { open: go, close, greeting };

  function boot() {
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
    $('backBtn').addEventListener('click', close);
    $('talkBtn').addEventListener('click', talk);
    $('talkBtn').title = CM.voice.canListen ? 'Talk to Jarvis' : 'Open Jarvis (this browser can’t take voice input, so type)';
    $('voiceBtn').addEventListener('click', () => {
      CM.voice.setEnabled(!CM.voice.enabled);
      syncVoiceBtn();
    });
    $('voiceBtn').hidden = !CM.voice.canSpeak;
    syncVoiceBtn();

    document.addEventListener('keydown', (e) => {
      const typing = e.target.closest && e.target.closest('input, textarea, select');
      if (e.key === 'Escape') {
        if (current) close();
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
        if (glOk) CM.scene.skipIntro();
        open(h);
      } else if (!h && current) close();
    };
    window.addEventListener('hashchange', fromHash);
    fromHash();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
