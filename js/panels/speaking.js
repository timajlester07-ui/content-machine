/* Speaking: timed answer drills, self-scored on seven skills. Data stays in this browser. */
(function () {
  'use strict';
  const CM = window.CM;
  const f = CM.fmt;
  const KEY = 'speaking';
  const AXES = ['Point', 'Reason', 'Example', 'Close', 'Clarity', 'Confidence', 'Concision'];
  const TIPS = {
    Point: 'Say your answer in the first sentence. Everything after supports it.',
    Reason: 'Give one reason, out loud, starting with "because".',
    Example: 'Use one specific example: a number, a name, a day.',
    Close: 'End by repeating the point in fewer words, then stop talking.',
    Clarity: 'Use short sentences. One idea per sentence.',
    Confidence: 'Drop "kind of", "I think" and "probably". Say it as fact or not at all.',
    Concision: 'Cut the warm-up. Start with the point, not the context.',
  };
  const PROMPTS = [
    'Explain what you are building right now and why it matters.',
    'Convince a skeptic that paper trading before real money is worth the time.',
    'Describe a mistake you made this month and what changed after it.',
    'Pitch your content to someone who has never seen it.',
    'Explain how a 15-minute BTC up/down market works to a friend.',
    'Argue for or against working on weekends.',
    'Teach one rule you follow that most people ignore.',
    'Explain the best decision you made this year.',
    'Describe your morning routine and defend one part of it.',
    'Explain why most people quit side projects, and how you avoid it.',
  ];
  const GRADES = [
    [4.7, 'A+'], [4.4, 'A'], [4.1, 'A-'], [3.8, 'B+'], [3.5, 'B'], [3.2, 'B-'],
    [2.9, 'C+'], [2.6, 'C'], [2.3, 'C-'], [2.0, 'D'], [0, 'F'],
  ];
  const letter = (avg) => GRADES.find(([min]) => avg >= min)[1];

  let drills = CM.store.get(KEY, []) || [];
  let root = null;
  let phase = 'idle'; // idle | live | score
  let prompt = PROMPTS[0];
  let seconds = 60;
  let endsAt = 0;
  let timer = 0;
  let scores = {};

  const avgOf = (d) => AXES.reduce((a, k) => a + d.scores[k], 0) / AXES.length;
  const dayKey = (t) => new Date(t).toDateString();

  function streak() {
    const days = new Set(drills.map((d) => dayKey(d.t)));
    let n = 0;
    const d = new Date();
    if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
    while (days.has(d.toDateString())) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  function axisAverages(list) {
    if (!list.length) return null;
    const out = {};
    AXES.forEach((k) => (out[k] = list.reduce((a, d) => a + d.scores[k], 0) / list.length));
    return out;
  }

  function drawRadar(cv, vals) {
    const { ctx, w, h } = CM.canvas(cv);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2 + 4;
    const R = Math.max(30, Math.min(w, h) / 2 - 36);
    const n = AXES.length;
    const pt = (i, r) => {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    };
    ctx.strokeStyle = 'rgba(236,232,223,0.08)';
    ctx.lineWidth = 1;
    for (let ring = 1; ring <= 5; ring++) {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const [x, y] = pt(i % n, (R * ring) / 5);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.font = '11px ' + CM.FONTS.UI;
    ctx.fillStyle = '#a9a7a0';
    ctx.textBaseline = 'middle';
    AXES.forEach((k, i) => {
      const [x, y] = pt(i, R);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.stroke();
      const [lx, ly] = pt(i, R + 16);
      ctx.textAlign = Math.abs(lx - cx) < 4 ? 'center' : lx < cx ? 'right' : 'left';
      ctx.fillText(k, lx, ly);
    });
    if (!vals) {
      ctx.fillStyle = '#8b8a85';
      ctx.textAlign = 'center';
      ctx.font = '12px ' + CM.FONTS.UI;
      ctx.fillText('Fills in after your first drill', cx, cy);
      return;
    }
    ctx.beginPath();
    AXES.forEach((k, i) => {
      const [x, y] = pt(i, (R * vals[k]) / 5);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,157,184,0.18)';
    ctx.fill();
    ctx.strokeStyle = '#ff9db8';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    AXES.forEach((k, i) => {
      const [x, y] = pt(i, (R * vals[k]) / 5);
      ctx.fillStyle = '#ff9db8';
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const $ = (id) => root.querySelector('#' + id);

  function renderStats() {
    const last5 = drills.slice(-5);
    const lvl = last5.length ? letter(last5.reduce((a, d) => a + d.avg, 0) / last5.length) : '—';
    const week = drills.filter((d) => Date.now() - d.t < 7 * 864e5).length;
    const clean = drills.filter((d) => AXES.every((k) => d.scores[k] >= 4)).length;
    const best = drills.length ? letter(Math.max(...drills.map((d) => d.avg))) : '—';
    $('spStats').innerHTML = [
      ['Current level', lvl, 'Average of your last 5 drills'],
      ['Last 7 days', week, week === 1 ? 'drill' : 'drills'],
      ['Streak', streak(), 'days in a row'],
      ['Clean answers', clean, 'Every skill at 4 or higher'],
      ['Best grade', best, drills.length ? `${drills.length} drills total` : 'No drills yet'],
    ]
      .map(([k, v, n]) => `<article class="card stat"><h3>${k}</h3><p class="big num">${v}</p><p class="fine">${n}</p></article>`)
      .join('');

    const pts = drills.slice(-30).map((d, i) => ({ x: i + 1, y: d.avg }));
    CM.lineChart($('spChart'), pts, {
      color: '#ff9db8',
      yMin: 1,
      yMax: 5,
      yTicks: 4,
      yFmt: (v) => letter(v + 0.001),
      empty: drills.length === 1 ? 'One drill in. The line starts with your second.' : 'Your grades plot here after your first drill.',
    });
    const avgs = axisAverages(last5);
    drawRadar($('spRadar'), avgs);
    if (avgs) {
      const weakest = AXES.slice().sort((a, b) => avgs[a] - avgs[b])[0];
      const strongest = AXES.slice().sort((a, b) => avgs[b] - avgs[a])[0];
      $('spWeak').innerHTML = `<p class="mid">${weakest} <span class="fine num">${avgs[weakest].toFixed(1)} / 5</span></p><p class="prose">${TIPS[weakest]}</p>`;
      $('spStrong').innerHTML = `<p class="mid">${strongest} <span class="fine num">${avgs[strongest].toFixed(1)} / 5</span></p><p class="prose">Keep doing what you're doing here. Use it to carry the weaker parts.</p>`;
    } else {
      $('spWeak').innerHTML = '<p class="prose">Your lowest-scoring skill shows here, with one thing to try next time.</p>';
      $('spStrong').innerHTML = '<p class="prose">Your best skill shows here once you have a drill on record.</p>';
    }
    $('spHistory').innerHTML = drills.length
      ? `<table class="tbl"><thead><tr><th>Date</th><th>Prompt</th><th class="r">Grade</th></tr></thead><tbody>${drills
          .slice(-8)
          .reverse()
          .map((d) => `<tr><td class="num">${new Date(d.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</td><td>${CM.esc(d.prompt)}</td><td class="r num">${d.grade}</td></tr>`)
          .join('')}</tbody></table>`
      : '<p class="empty">Finished drills are listed here.</p>';
  }

  function renderDrill() {
    const box = $('spDrill');
    if (phase === 'idle') {
      box.innerHTML = `
        <p class="eyebrow">Next prompt</p>
        <p class="drill-prompt">${CM.esc(prompt)}</p>
        <div class="row">
          <button class="btn primary" id="spStart" type="button">Start ${seconds}-second drill</button>
          <button class="btn" id="spShuffle" type="button">Different prompt</button>
          <span class="seg" role="group" aria-label="Drill length">${[30, 60, 90]
            .map((s) => `<button type="button" data-sec="${s}" aria-pressed="${s === seconds}">${s}s</button>`)
            .join('')}</span>
        </div>
        <p class="fine">Answer out loud. Structure it: Point, Reason, Example, Close.</p>`;
      $('spStart').addEventListener('click', start);
      $('spShuffle').addEventListener('click', () => {
        let next = prompt;
        while (next === prompt) next = PROMPTS[(Math.random() * PROMPTS.length) | 0];
        prompt = next;
        renderDrill();
      });
      box.querySelectorAll('[data-sec]').forEach((b) =>
        b.addEventListener('click', () => {
          seconds = +b.dataset.sec;
          renderDrill();
        })
      );
    } else if (phase === 'live') {
      box.innerHTML = `
        <p class="eyebrow">Speak now</p>
        <p class="drill-prompt">${CM.esc(prompt)}</p>
        <div class="drill-live">
          <p class="timer num" id="spTimer" aria-live="off"></p>
          <ol class="steps"><li>Point</li><li>Reason</li><li>Example</li><li>Close</li></ol>
        </div>
        <div class="row"><button class="btn primary" id="spDone" type="button">I'm done</button><button class="btn" id="spCancel" type="button">Cancel</button></div>`;
      $('spDone').addEventListener('click', finish);
      $('spCancel').addEventListener('click', () => {
        clearInterval(timer);
        phase = 'idle';
        renderDrill();
      });
      tickTimer();
    } else {
      box.innerHTML = `
        <p class="eyebrow">Score yourself, 1 to 5</p>
        <p class="drill-prompt small">${CM.esc(prompt)}</p>
        <div class="scores">${AXES.map(
          (k) => `<div class="score-row"><span>${k}</span><span class="seg" role="group" aria-label="${k} score">${[1, 2, 3, 4, 5]
            .map((v) => `<button type="button" data-ax="${k}" data-v="${v}" aria-pressed="${scores[k] === v}">${v}</button>`)
            .join('')}</span></div>`
        ).join('')}</div>
        <div class="row"><button class="btn primary" id="spSave" type="button">Save drill</button><button class="btn" id="spDiscard" type="button">Discard</button>
        <span class="fine" id="spPreview"></span></div>`;
      box.querySelectorAll('[data-ax]').forEach((b) =>
        b.addEventListener('click', () => {
          scores[b.dataset.ax] = +b.dataset.v;
          box.querySelectorAll(`[data-ax="${b.dataset.ax}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          preview();
        })
      );
      $('spSave').addEventListener('click', saveDrill);
      $('spDiscard').addEventListener('click', () => {
        phase = 'idle';
        renderDrill();
      });
      preview();
    }
  }

  function preview() {
    const n = AXES.filter((k) => scores[k]).length;
    const el = $('spPreview');
    if (n < AXES.length) el.textContent = `${AXES.length - n} left to score`;
    else el.textContent = 'Grade: ' + letter(AXES.reduce((a, k) => a + scores[k], 0) / AXES.length);
    $('spSave').disabled = n < AXES.length;
  }

  function tickTimer() {
    const el = root && $('spTimer');
    if (!el) return;
    const left = (endsAt - Date.now()) / 1000;
    el.textContent = f.mmss(Math.ceil(Math.max(0, left)));
    el.classList.toggle('low', left < 10);
    if (left <= 0) finish();
  }

  function start() {
    phase = 'live';
    endsAt = Date.now() + seconds * 1000;
    clearInterval(timer);
    timer = setInterval(tickTimer, 200);
    renderDrill();
  }

  function finish() {
    clearInterval(timer);
    phase = 'score';
    scores = {};
    if (root) renderDrill();
  }

  function saveDrill() {
    const d = { t: Date.now(), prompt, scores: { ...scores } };
    d.avg = avgOf(d);
    d.grade = letter(d.avg);
    drills.push(d);
    CM.store.set(KEY, drills);
    phase = 'idle';
    let next = prompt;
    while (next === prompt) next = PROMPTS[(Math.random() * PROMPTS.length) | 0];
    prompt = next;
    renderDrill();
    renderStats();
  }

  prompt = PROMPTS[(Math.random() * PROMPTS.length) | 0];

  CM.panels.speaking = {
    eyebrow: 'Dashboard · practice',
    sub: 'Timed answer drills, scored on seven skills. Structure every answer: Point, Reason, Example, Close.',
    status: () => (drills.length ? `${drills.length} drills · ${letter(drills.slice(-5).reduce((a, d) => a + d.avg, 0) / Math.min(5, drills.length))}` : 'no drills yet'),
    summary: () =>
      drills.length
        ? `${drills.length} speaking drills on record, current level ${letter(drills.slice(-5).reduce((a, d) => a + d.avg, 0) / Math.min(5, drills.length))}, streak ${streak()} days.`
        : 'No speaking drills yet. Open Speaking to run the first one.',
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <div class="s12 stat-row" id="spStats"></div>
        <article class="card s7 drill" id="spDrill" aria-live="polite"></article>
        <article class="card s5"><header class="card-h"><h3>Skill shape</h3><span class="fine">Last 5 drills</span></header>
          <canvas id="spRadar" style="height:260px;width:100%"></canvas></article>
        <article class="card s12"><header class="card-h"><h3>Grade per drill</h3><span class="fine">Last 30</span></header>
          <canvas class="chart" id="spChart" style="height:200px"></canvas></article>
        <article class="card s4"><header class="card-h"><h3>Where you're weak</h3></header><div id="spWeak"></div></article>
        <article class="card s4"><header class="card-h"><h3>Where you're strong</h3></header><div id="spStrong"></div></article>
        <article class="card s4"><header class="card-h"><h3>History</h3></header><div class="tbl-wrap" id="spHistory"></div></article>
      </div>`;
      renderDrill();
      renderStats();
    },
    unmount() {
      root = null;
    },
    resize() {
      if (root) renderStats();
    },
  };
})();
