/* Wiring: greeting, intro → world, dashboards over the world, keyboard and #hash routing. */
(function () {
  'use strict';
  const CM = window.CM;

  /* Edit these to make the world yours. pos is [x, z] on the ground; the core sits at z = -40. */
  CM.config = { owner: 'sir' };
  CM.projects = [
    { id: 'jarvis', name: 'Jarvis', pos: [-10, -22], color: '#9fc4ff' },
    { id: 'speaking', name: 'Speaking', pos: [-16, -33], color: '#ff9db8' },
    { id: 'content-machine', name: 'Content Machine', pos: [-3.5, -28], color: '#ffd98f' },
    { id: 'trading-bots', name: 'Trading Bots', pos: [5.5, -24], color: '#43d99a' },
    { id: 'btc-15m', name: 'BTC 15m Recorder', pos: [13, -31], color: '#5fe0c8' },
  ];

  const $ = (id) => document.getElementById(id);
  let current = null;
  let glOk = false;
  let greetTimer = 0;
  let inWorld = false;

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
  }

  function onWorld() {
    if (inWorld) return;
    inWorld = true;
    $('intro').hidden = true;
    $('dock').hidden = false;
    $('hint').hidden = false;
    document.body.classList.add('in-world');
  }

  function buildDock() {
    $('dock').innerHTML = CM.projects
      .map((p) => `<button type="button" class="dock-btn" data-id="${p.id}" style="--c:${p.color}"><i aria-hidden="true"></i><span>${CM.esc(p.name)}</span><small class="num"></small></button>`)
      .join('');
    $('dock').querySelectorAll('.dock-btn').forEach((b) => {
      b.addEventListener('click', () => go(b.dataset.id));
      b.addEventListener('pointerenter', () => glOk && CM.scene.setHover(b.dataset.id));
      b.addEventListener('pointerleave', () => glOk && CM.scene.setHover(null));
    });
  }

  function refreshMeta() {
    for (const p of CM.projects) {
      const mod = CM.panels[p.id];
      const meta = mod && mod.status ? mod.status() : '';
      if (glOk) CM.scene.setMeta(p.id, meta);
      const small = $('dock').querySelector(`[data-id="${p.id}"] small`);
      if (small && small.textContent !== meta) small.textContent = meta;
    }
    const d = new Date();
    $('clock').textContent = d.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' + CM.fmt.hm(d);
  }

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
    $('skipBtn').addEventListener('click', () => (glOk ? CM.scene.skipIntro() : onWorld()));
    $('backBtn').addEventListener('click', close);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (current) close();
        else if (glOk && CM.scene.mode() === 'intro') CM.scene.enter();
        return;
      }
      if (e.key === 'Enter' && !current && glOk && CM.scene.mode() === 'intro' && !e.target.closest('button')) {
        CM.scene.enter();
      }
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
