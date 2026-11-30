/*
 * Lifting: Road to 1,700. The program, calendar, estimated-max and nutrition logic are carried
 * over from the Jarvis app: six 4-week Ramp blocks, a 7-week Peak, a Taper, then USPA Nationals.
 * Loads come from the maxes saved for each block; top singles feed the estimated total.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const KEY = 'lifting';

  /* ---------- dates (all in US Eastern, as in the original) ---------- */
  const DAY = 864e5;
  const etFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
  const todayET = (now = new Date()) => etFormat.format(now);
  const toUTC = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d, 12);
  };
  const fromUTC = (ms) => new Date(ms).toISOString().slice(0, 10);
  const addDays = (iso, n) => fromUTC(toUTC(iso) + n * DAY);
  const dayOfWeek = (iso) => new Date(toUTC(iso)).getUTCDay();
  const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);
  const fmtDay = (iso, opts = { weekday: 'short', month: 'short', day: 'numeric' }) =>
    new Date(toUTC(iso)).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
  const fmtNum = (n) => (n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('en-US'));

  /* ---------- calendar ---------- */
  const PROGRAM_START = '2026-11-30';
  const PEAK_START = '2027-05-10';
  const TAPER_START = '2027-06-28';
  const DEFAULT_LIFT_DAY = '2027-07-07';

  function phaseFor(iso, liftDay = DEFAULT_LIFT_DAY, start = PROGRAM_START) {
    const dow = dayOfWeek(iso);
    const base = { block: null, week: null, dow };
    const fromStart = daysBetween(start || PROGRAM_START, iso);
    if (fromStart < 0) return { ...base, phase: 'pre', label: 'Before Ramp 1' };
    if (iso === liftDay) return { ...base, phase: 'meet', label: 'Meet day' };
    if (daysBetween(liftDay, iso) > 0) return { ...base, phase: 'post', label: 'After Nationals' };
    if (daysBetween(TAPER_START, iso) >= 0) return { ...base, phase: 'taper', label: 'Taper' };
    const fromPeak = daysBetween(PEAK_START, iso);
    if (fromPeak >= 0) {
      const week = Math.floor(fromPeak / 7) + 1;
      return { ...base, phase: 'peak', week, label: `Peak · Week ${week}` };
    }
    const block = Math.floor(fromStart / 28) + 1;
    const week = Math.floor((fromStart % 28) / 7) + 1;
    return { phase: 'ramp', block, week, dow, label: `Ramp ${block} · Week ${week}` };
  }

  /* ---------- program ---------- */
  const PLATES = [45, 25, 10, 5, 2.5];
  const roundLoad = (lb) => Math.round(lb / 5) * 5;
  function platesPerSide(lb) {
    let side = (lb - 45) / 2;
    if (side <= 0) return 'bar only';
    const out = [];
    for (const p of PLATES) {
      const n = Math.floor(side / p + 1e-9);
      if (n > 0) {
        out.push(n > 1 ? `${n}×${p}` : String(p));
        side -= n * p;
      }
    }
    return out.join(' · ');
  }
  function maxesFor(profile, blockKey) {
    const maxes = (profile && profile.maxes) || {};
    for (let k = Number(blockKey); k >= 1; k--) {
      const m = maxes[String(k)];
      if (m && m.squat && m.bench && m.deadlift) return { squat: +m.squat, bench: +m.bench, deadlift: +m.deadlift };
    }
    return { squat: 585, bench: 345, deadlift: 575 };
  }
  const w = (a) => a.map(([s, r, p]) => ({ s, r, p }));
  const same = (s, r, p) => w([[s, r, p], [s, r, p], [s, r, p], [s, r, p]]);
  const singles = (ps) => ps.map((p) => ({ s: 1, r: 1, p }));
  const EX = {
    'pause-squat': { name: 'Pause squat', note: '2 sec pause at the bottom', lift: 'squat' },
    'bench-1': { name: 'Bench, primary', note: 'Competition pause', lift: 'bench' },
    'dl-1': { name: 'Deadlift, primary', note: 'Deadlift bar, hook grip', lift: 'deadlift' },
    'bench-2': { name: 'Bench, secondary', note: 'Close grip or pause', lift: 'bench' },
    'squat-mod': { name: 'Squat, moderate', note: 'Keep it moderate', lift: 'squat' },
    'speed-dl': { name: 'Deadlift, speed', note: 'Fast reps, no grinding', lift: 'deadlift' },
    'bench-3': { name: 'Bench, tertiary', note: 'Incline or close grip', lift: 'bench' },
    'squat-1': { name: 'Squat, heavy', note: 'Heaviest day', lift: 'squat' },
    'bench-4': { name: 'Bench, 4th day', note: 'Light and easy', lift: 'bench' },
  };
  const ACC = {
    1: [['acc-row', 'Chest-supported row', 3, '8–12', 'Squat forward lean'], ['acc-abwheel', 'Ab wheel', 3, '8–12', 'Bracing']],
    2: [['acc-rdl', 'Romanian deadlift', 3, '6–10', 'Deadlift at the knees'], ['acc-pulldown', 'Lat pulldown', 3, '8–12', 'Bar close on deadlift']],
    3: [['acc-upperback', 'Upper back (rows or pull-aparts)', 3, '10–12', 'All three lifts'], ['acc-jm', 'JM press', 3, '6–10', 'Bench lockout']],
    4: [['acc-pause-dl', 'Pause deadlift at the knee', 3, 3, 'Deadlift at the knees', 0.7, 'deadlift'], ['acc-backext', 'Back extension', 3, '10–15', 'Lockout, back endurance']],
    5: [['acc-pin', 'Pin press', 4, 3, 'Bench lockout'], ['acc-pushdown', 'Cable pushdown', 3, '10–20', 'Triceps']],
  };
  const PEAK_ACC = { 1: 'acc-row', 2: 'acc-rdl', 3: 'acc-jm', 4: 'acc-backext', 5: 'acc-pin' };
  const RAMP = {
    1: [
      ['pause-squat', [{ kind: 'work', weeks: w([[4, 4, 0.684], [4, 4, 0.718], [4, 3, 0.735], [3, 3, 0.761]]) }]],
      ['bench-1', [
        { kind: 'single', weeks: singles([0.87, 0.899, 0.928, 0.957]) },
        { kind: 'work', weeks: w([[3, 5, 0.783], [3, 4, 0.812], [3, 3, 0.855], [2, 2, 0.899]]) },
      ]],
    ],
    2: [
      ['dl-1', [
        { kind: 'single', weeks: singles([0.878, 0.913, 0.948, 0.974]) },
        { kind: 'work', weeks: w([[3, 4, 0.791], [3, 3, 0.817], [3, 3, 0.843], [2, 2, 0.878]]) },
      ]],
      ['bench-2', [{ kind: 'work', weeks: w([[4, 6, 0.681], [4, 5, 0.696], [4, 4, 0.71], [3, 4, 0.681]]) }]],
    ],
    3: [['squat-mod', [{ kind: 'work', weeks: w([[3, 5, 0.735], [3, 4, 0.744], [3, 4, 0.744], [3, 3, 0.726]]) }]]],
    4: [
      ['speed-dl', [{ kind: 'work', weeks: w([[5, 3, 0.635], [5, 3, 0.652], [5, 3, 0.652], [5, 3, 0.635]]) }]],
      ['bench-3', [{ kind: 'work', weeks: same(3, 8, 0.623) }]],
    ],
    5: [
      ['squat-1', [
        { kind: 'single', weeks: singles([0.889, 0.915, 0.949, 0.974]) },
        { kind: 'work', weeks: w([[3, 3, 0.838], [3, 3, 0.863], [3, 2, 0.897], [2, 2, 0.923]]) },
      ]],
      ['bench-4', [{ kind: 'work', weeks: same(3, 6, 0.652) }]],
    ],
  };
  const RAMP_TITLES = {
    1: 'Pause squat + primary bench',
    2: 'Primary deadlift + secondary bench',
    3: 'Moderate squat',
    4: 'Speed deadlift + tertiary bench',
    5: 'Heavy squat + 4th-day bench',
  };
  const PEAK_SINGLE = [0.9, 0.92, 0.94, 0.96, 0.93, 0.97, 1];
  const PEAK_BACKOFF = [[3, 3, 0.82], [3, 2, 0.85], [3, 2, 0.87], [2, 2, 0.88], [2, 2, 0.85], [2, 1, 0.9], [1, 1, 0.9]];
  function peakDay(dow, k) {
    const single = { s: 1, r: 1, p: PEAK_SINGLE[k - 1], rpeNote: k === 7 ? 'Stop at RPE 9, never grind' : 'RPE 8–9' };
    const [bs, br, bp] = PEAK_BACKOFF[k - 1];
    const backoff = { s: bs, r: br, p: bp };
    const drop = k >= 4 ? 1 : 0;
    const days = {
      1: [['pause-squat', [{ kind: 'work', s: 3 - drop, r: 3, p: 0.72 }]], ['bench-1', [{ kind: 'single', ...single }, { kind: 'work', ...backoff }]]],
      2: [['dl-1', [{ kind: 'single', ...single }, { kind: 'work', ...backoff }]], ['bench-2', [{ kind: 'work', s: 3 - drop, r: 4, p: 0.7 }]]],
      3: [['squat-mod', [{ kind: 'work', s: 3 - drop, r: 3, p: 0.72 }]]],
      4: [
        ...(k <= 4 ? [['speed-dl', [{ kind: 'work', s: 5, r: 3, p: 0.635 }]]] : []),
        ['bench-3', [k <= 4 ? { kind: 'work', s: 3, r: 8, p: 0.623 } : { kind: 'work', s: 2, r: 5, p: 0.6 }]],
      ],
      5: [['squat-1', [{ kind: 'single', ...single }, { kind: 'work', ...backoff }]], ...(k <= 4 ? [['bench-4', [{ kind: 'work', s: 3, r: 6, p: 0.652 }]]] : [])],
    };
    return days[dow];
  }
  function taperDay(iso, liftDay) {
    const fixed = {
      '2027-06-28': [['squat-1', [{ kind: 'single', s: 1, r: 1, p: 0.9, rpeNote: 'Opener' }]], ['bench-1', [{ kind: 'single', s: 1, r: 1, p: 0.9, rpeNote: 'Opener' }]]],
      '2027-06-29': [['dl-1', [{ kind: 'single', s: 1, r: 1, p: 0.85, rpeNote: 'Skip if anything feels off' }]]],
      '2027-06-30': [['bench-1', [{ kind: 'work', s: 3, r: 3, p: 0.6 }]]],
      '2027-07-02': [['squat-1', [{ kind: 'work', s: 2, r: 2, p: 0.65 }]], ['bench-1', [{ kind: 'work', s: 2, r: 2, p: 0.6 }]]],
    };
    if (iso === addDays(liftDay, -3)) return [['bench-1', [{ kind: 'work', s: 3, r: 2, p: 0.55 }]]];
    return fixed[iso] || null;
  }
  function buildExercise(exId, rows, maxes) {
    const meta = EX[exId];
    return {
      id: exId, name: meta.name, note: meta.note, lift: meta.lift, optional: false,
      rows: rows.map((r, i) => {
        const load = roundLoad(r.p * maxes[meta.lift]);
        const out = { key: `${exId}-${i}`, kind: r.kind, sets: r.s, reps: r.r, pct: r.p, load, plates: platesPerSide(load) };
        if (r.rpeNote) out.rpeNote = r.rpeNote;
        return out;
      }),
    };
  }
  function buildAccessory([id, name, sets, reps, note, pct, lift], maxes) {
    const row = { key: `${id}-0`, kind: 'acc', sets, reps };
    if (pct) {
      row.pct = pct;
      row.load = roundLoad(pct * maxes[lift]);
      row.plates = platesPerSide(row.load);
    }
    return { id, name, note, lift: null, optional: true, rows: [row] };
  }
  function resolveDay(iso, liftDay, start) {
    const ph = phaseFor(iso, liftDay, start);
    const dow = ph.dow;
    if (ph.phase === 'taper') return { ph, rows: taperDay(iso, liftDay), acc: [] };
    if (ph.phase === 'ramp' && dow >= 1 && dow <= 5) {
      const s0 = start || PROGRAM_START;
      const reentry = iso >= s0 && iso <= addDays(s0, 4);
      const rows = RAMP[dow].map(([exId, defs]) => [exId, defs.map((d) => {
        const r = { kind: d.kind, ...d.weeks[ph.week - 1] };
        if (reentry && d.kind === 'single') {
          r.p = Math.min(r.p, 0.85);
          r.rpeNote = 'RPE ≤7';
        } else if (d.kind === 'single') r.rpeNote = 'RPE 8–9';
        return r;
      })]);
      if (reentry) {
        for (const [, defs] of rows) {
          if (defs.some((d) => d.kind === 'single')) defs.forEach((d) => { if (d.kind === 'work') d.s -= 1; });
        }
      }
      return { ph, rows, acc: ACC[dow] };
    }
    if (ph.phase === 'peak' && dow >= 1 && dow <= 5) {
      const acc = ph.week <= 5 ? ACC[dow].filter((a) => a[0] === PEAK_ACC[dow]) : [];
      return { ph, rows: peakDay(dow, ph.week), acc };
    }
    return { ph, rows: null, acc: [] };
  }
  const isTrainingDay = (iso, liftDay, start) => !!resolveDay(iso, liftDay, start).rows;
  function getSession(iso, profile = {}) {
    const liftDay = profile.liftDay || DEFAULT_LIFT_DAY;
    const start = profile.programStart || PROGRAM_START;
    const { ph, rows, acc } = resolveDay(iso, liftDay, start);
    const base = { date: iso, phase: ph.phase, label: ph.label, block: ph.block, week: ph.week };
    if (!rows) {
      const title = ph.phase === 'meet' ? 'USPA Nationals' : ph.phase === 'pre' ? `Ramp 1 starts ${fmtDay(start, { weekday: 'long', month: 'short', day: 'numeric' })}` : 'Rest day';
      return { ...base, title, rest: true, exercises: [] };
    }
    const blockKey = ph.phase === 'ramp' ? String(ph.block) : '7';
    const maxes = maxesFor(profile, blockKey);
    const title = ph.phase === 'ramp' ? RAMP_TITLES[ph.dow] : ph.phase === 'peak' ? `Peak: ${RAMP_TITLES[ph.dow]}` : 'Taper';
    return { ...base, title, rest: false, maxes, exercises: [...rows.map(([id, r]) => buildExercise(id, r, maxes)), ...acc.map((a) => buildAccessory(a, maxes))] };
  }

  /* ---------- stats ---------- */
  function e1rm(wt, reps, rpe) {
    wt = Number(wt) || 0;
    reps = Number(reps) || 0;
    if (!wt || !reps) return 0;
    const rir = rpe ? Math.max(0, 10 - Number(rpe)) : 0;
    const total = reps + rir;
    return total <= 1 ? wt : wt * (1 + total / 30);
  }
  function estimatedTotal(profile, lifts, today) {
    const ph = today ? phaseFor(today, profile.liftDay, profile.programStart) : null;
    const key = ph && ph.phase === 'ramp' ? String(ph.block) : ph && ph.phase !== 'pre' ? '7' : '1';
    const best = { ...maxesFor(profile, key) };
    for (const [iso, doc] of Object.entries(lifts || {})) {
      const sg = (doc && doc.singles) || {};
      if (!Object.keys(sg).length) continue;
      for (const ex of getSession(iso, profile).exercises) {
        const s = sg[ex.id];
        if (!s || !ex.lift) continue;
        const est = Math.round(e1rm(s.w, 1, s.rpe));
        if (est > best[ex.lift]) best[ex.lift] = est;
      }
    }
    return { ...best, total: best.squat + best.bench + best.deadlift };
  }
  function bwAvg7(daily, iso) {
    const vals = [];
    for (let i = 0; i < 7; i++) {
      const d = daily && daily[addDays(iso, -i)];
      if (d && Number(d.bw) > 0) vals.push(Number(d.bw));
    }
    if (!vals.length) return null;
    return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
  }

  /* ---------- nutrition ---------- */
  const MEDICAL_LINE = 'General guidance, not medical advice. Rehearse and supervise any water cut.';
  const BASE = { water: '~3 L (more on training days)', creatine: 5 };
  function targetsFor(iso, bw7, liftDay, start) {
    const ph = phaseFor(iso, liftDay, start);
    const training = isTrainingDay(iso, liftDay, start);
    if (iso === addDays(liftDay, -4) || iso === addDays(liftDay, -3)) {
      return { ...BASE, phase: 'carbup', kcal: '~3,500', protein: 165, fat: 60, carbs: '500–660 g', cards: ['Carb-up: rice, potatoes, pasta, white bread, juice.', 'Low fiber, familiar foods. Nothing new.'] };
    }
    if (iso === addDays(liftDay, -1)) {
      return {
        ...BASE, phase: 'weighin', kcal: 'after weigh-in', protein: 165, fat: 'low', carbs: '6–10 g/kg over 24 h',
        cards: ['Weigh-in day. Target: under 181 lb on the scale.', 'Small water cut only if needed.', 'After weigh-in: drink 125–150% of the weight lost, spread over several hours, with sodium.', 'Steady carbs (6–10 g/kg) over the next 24 h. Keep fat and fiber low.', MEDICAL_LINE],
      };
    }
    if (ph.phase === 'meet') {
      return {
        ...BASE, phase: 'meet', kcal: 'as needed', protein: 'normal', fat: 'low', carbs: 'high',
        cards: ['Breakfast you have tested: carbs, a little protein, low fiber.', 'Light meal and fluids 2–3 h before squats.', 'Caffeine 45–60 min before squat warm-ups, if you use it.', 'Between lifts: fast carbs (bananas, rice cakes, gummies) and fluids with electrolytes.', MEDICAL_LINE],
      };
    }
    if (ph.phase === 'peak' && bw7 != null && bw7 > 183) {
      const trim = ['Slow trim toward 181: 7-day average is above 183.'];
      return training ? { ...BASE, phase: 'trim', kcal: 2700, protein: 180, fat: 65, carbs: 350, cards: trim } : { ...BASE, phase: 'trim', kcal: 2500, protein: 180, fat: 65, carbs: 300, cards: trim };
    }
    return training ? { ...BASE, phase: 'maintenance', kcal: 3000, protein: 165, fat: 75, carbs: 415, cards: [] } : { ...BASE, phase: 'maintenance', kcal: 2800, protein: 165, fat: 75, carbs: 365, cards: [] };
  }

  /* ---------- state ---------- */
  // Profile carried over from the Jarvis app on Nov 30, 2026.
  const SEED = { v: 1, profile: { goal: 1700, liftDay: '2027-07-07', programStart: '2026-11-30', maxes: { 1: { squat: 585, bench: 345, deadlift: 575 } } }, lift: {}, daily: {} };
  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = JSON.parse(JSON.stringify(SEED));
  const save = () => CM.store.set(KEY, st);
  const P = () => st.profile;
  const liftDay = () => P().liftDay || DEFAULT_LIFT_DAY;

  /* ---------- public API (Jarvis uses this) ---------- */
  const LIFT_NAMES = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };
  CM.lifting = {
    todayISO: todayET,
    session: (iso) => getSession(iso || todayET(), P()),
    daysToMeet: () => daysBetween(todayET(), liftDay()),
    estimate: () => estimatedTotal(P(), st.lift, todayET()),
    goal: () => Number(P().goal) || 1700,
    /** Log today's top single. Returns a sentence describing what happened. */
    logSingle(lift, weight, rpe) {
      const iso = todayET();
      const s = getSession(iso, P());
      const ex = s.exercises.find((e) => e.lift === lift && e.rows.some((r) => r.kind === 'single'));
      if (!ex) return `Today's session has no top single for ${LIFT_NAMES[lift] || lift}, sir.`;
      st.lift[iso] = st.lift[iso] || {};
      st.lift[iso].singles = st.lift[iso].singles || {};
      st.lift[iso].singles[ex.id] = { w: Number(weight), rpe: rpe != null && rpe !== '' ? Number(rpe) : null };
      save();
      if (root) render();
      const est = Math.round(e1rm(weight, 1, rpe));
      return `Logged a ${weight} ${LIFT_NAMES[lift].toLowerCase()} single${rpe ? ` at RPE ${rpe}` : ''}. That puts your estimated max at ${est}.`;
    },
    logBodyweight(v) {
      const iso = todayET();
      st.daily[iso] = st.daily[iso] || {};
      st.daily[iso].bw = Number(v);
      save();
      if (root) render();
      const avg = bwAvg7(st.daily, iso);
      return `Bodyweight ${v} logged. Seven-day average ${avg}. You compete at 181.`;
    },
    describeToday() {
      const s = getSession(todayET(), P());
      if (s.rest) return s.phase === 'meet' ? 'Meet day, sir. Execute the lifts you have already done.' : `${s.title}. No lifting today. Eat, sleep, recover.`;
      const main = s.exercises
        .filter((e) => !e.optional)
        .map((e) => {
          const top = e.rows.find((r) => r.kind === 'single');
          const work = e.rows.find((r) => r.kind === 'work');
          const parts = [];
          if (top) parts.push(`a top single at ${top.load}`);
          if (work) parts.push(`${work.sets} sets of ${work.reps} at ${work.load}`);
          return `${e.name}: ${parts.join(', then ')}`;
        });
      return `${s.label.replace(' · ', ', ')}. ${s.title}. ${main.join('. ')}.`;
    },
  };

  /* ---------- panel ---------- */
  let root = null;
  let day = todayET();
  const LIFTS = [['squat', 'Squat', '#ffc24a'], ['bench', 'Bench', '#40c8ff'], ['deadlift', 'Deadlift', '#ff9d2e']];
  const CHECKS = [['protein', 'Protein hit'], ['creatine', 'Creatine'], ['water', 'Water'], ['carbMeal', 'Pre-training carbs']];
  const esc = CM.esc;

  function multiChart(cv, series) {
    const { ctx, w, h } = CM.canvas(cv);
    ctx.clearRect(0, 0, w, h);
    const pts = series.flatMap((s) => s.points);
    if (!pts.length) {
      ctx.fillStyle = '#8b8a85';
      ctx.font = '13px ' + CM.FONTS.UI;
      ctx.textAlign = 'center';
      ctx.fillText('Log the weight and RPE of your top singles and the trend shows up here.', w / 2, h / 2);
      return;
    }
    const xs = pts.map((p) => toUTC(p.x));
    const ys = pts.map((p) => p.y);
    let x0 = Math.min(...xs);
    let x1 = Math.max(...xs);
    if (x1 - x0 < 7 * DAY) x1 = x0 + 7 * DAY;
    const lo = Math.floor((Math.min(...ys) - 20) / 20) * 20;
    const hi = Math.ceil((Math.max(...ys) + 20) / 20) * 20;
    const L = 8, R = 54, T = 10, B = 22;
    const X = (t) => L + ((t - x0) / (x1 - x0)) * (w - L - R);
    const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
    ctx.font = '10px ' + CM.FONTS.MONO;
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4;
      const yy = Math.round(Y(v)) + 0.5;
      ctx.strokeStyle = 'rgba(236,232,223,0.07)';
      ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(w - R, yy); ctx.stroke();
      ctx.fillStyle = '#6f6e69'; ctx.textAlign = 'left'; ctx.fillText(Math.round(v), w - R + 8, yy + 3);
    }
    for (const s of series) {
      const p = s.points.slice().sort((a, b) => a.x.localeCompare(b.x));
      if (!p.length) continue;
      ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = 2;
      ctx.beginPath();
      p.forEach((q, i) => (i ? ctx.lineTo(X(toUTC(q.x)), Y(q.y)) : ctx.moveTo(X(toUTC(q.x)), Y(q.y))));
      ctx.stroke();
      p.forEach((q, i) => { ctx.beginPath(); ctx.arc(X(toUTC(q.x)), Y(q.y), i === p.length - 1 ? 4 : 2.5, 0, 7); ctx.fill(); });
    }
  }

  function render() {
    if (!root) return;
    const today = todayET();
    const profile = P();
    const session = getSession(day, profile);
    const log = st.lift[day] || {};
    const dayDoc = st.daily[day] || {};
    const est = estimatedTotal(profile, st.lift, today);
    const goal = Number(profile.goal) || 1700;
    const left = daysBetween(today, liftDay());

    $('lfLabel').textContent = session.phase === 'pre' ? 'Before Ramp 1' : session.label;
    $('lfMeet').textContent = left > 0 ? `${left} days to USPA Nationals · ${fmtDay(liftDay())}` : left === 0 ? 'Meet day' : 'Nationals done';

    $('lfDate').value = day;
    $('lfToday').hidden = day === today;
    const required = session.exercises.filter((e) => !e.optional).flatMap((e) => e.rows.flatMap((r) => Array.from({ length: r.sets }, (_, i) => `${r.key}-${i}`)));
    const done = required.filter((k) => log.sets && log.sets[k]).length;
    $('lfDayTitle').innerHTML = `<span class="eyebrow">${esc(fmtDay(day))}${day === today ? ' · today' : ''}</span><span class="mid">${esc(session.title)}</span>`;
    $('lfDone').textContent = session.rest ? '' : `${done}/${required.length} sets`;
    $('lfDone').hidden = session.rest;

    $('lfSession').innerHTML = session.rest
      ? `<p class="empty">${session.phase === 'meet' ? 'Meet day. Execute the lifts you have already done.' : session.phase === 'pre' ? 'Use the arrows to preview Ramp 1, Week 1.' : 'No lifting today. Eat, sleep, recover.'}</p>`
      : session.exercises
          .map((ex) => {
            const rows = ex.rows
              .map((r) => {
                const scheme = r.load ? `${r.sets} × ${r.reps} @ ${r.load}` : `${r.sets} × ${r.reps}`;
                const sub = r.load ? `${Math.round(r.pct * 100)}% · per side ${r.plates}${r.rpeNote ? ` · ${r.rpeNote}` : ''}` : 'Add weight when every set hits the top of the range';
                const sg = (log.singles && log.singles[ex.id]) || {};
                const chips = Array.from({ length: r.sets }, (_, i) => {
                  const key = `${r.key}-${i}`;
                  return `<button type="button" class="chip-set" data-set="${key}" aria-pressed="${!!(log.sets && log.sets[key])}" aria-label="${esc(ex.name)} set ${i + 1} of ${r.sets}">${i + 1}</button>`;
                }).join('');
                const single = r.kind === 'single'
                  ? `<div class="logsingle"><label>Hit (lb)<input type="number" inputmode="decimal" step="2.5" data-single="${ex.id}" data-f="w" id="sg-${ex.id}-w" value="${sg.w ?? ''}"></label><label>RPE<input type="number" inputmode="decimal" step="0.5" min="5" max="10" data-single="${ex.id}" data-f="rpe" id="sg-${ex.id}-rpe" value="${sg.rpe ?? ''}"></label></div>`
                  : '';
                return `<div class="setrow ${r.kind}"><div class="rmain"><span class="eyebrow">${r.kind === 'single' ? 'Top single' : r.kind === 'acc' ? 'Accessory' : 'Working sets'}</span><span class="scheme num">${scheme}</span><span class="fine num">${esc(sub)}</span></div><div class="chips-set">${chips}</div>${single}</div>`;
              })
              .join('');
            return `<div class="ex"><div class="ex-h"><b>${esc(ex.name)}</b>${ex.optional ? '<span class="tag">optional</span>' : ''}<span class="fine">${esc(ex.note)}</span></div>${rows}</div>`;
          })
          .join('');

    const free = Array.isArray(log.free) ? log.free : [];
    $('lfFree').innerHTML =
      free
        .map(
          (r, i) => `<div class="freerow">
            <label class="grow">Exercise<input type="text" data-free="${i}" data-f="name" id="fr-${i}-name" value="${esc(r.name || '')}"></label>
            <label>Sets<input type="number" data-free="${i}" data-f="sets" id="fr-${i}-sets" value="${r.sets ?? ''}"></label>
            <label>Reps<input type="number" data-free="${i}" data-f="reps" id="fr-${i}-reps" value="${r.reps ?? ''}"></label>
            <label>lb<input type="number" data-free="${i}" data-f="weight" id="fr-${i}-weight" value="${r.weight ?? ''}"></label>
            <button type="button" class="icon" data-free-del="${i}" aria-label="Remove ${esc(r.name || 'exercise')}">✕</button></div>`
        )
        .join('') || '';
    $('lfFreeAdd').textContent = session.rest ? '+ Log an exercise' : '+ Extra exercise';
    $('lfNote').value = log.note || '';

    // New maxes, in the last week of each Ramp block.
    const ph = phaseFor(day, liftDay(), profile.programStart);
    const mbox = $('lfMaxes');
    if (ph.phase === 'ramp' && ph.week === 4) {
      const nextKey = ph.block === 6 ? '7' : String(ph.block + 1);
      const nextName = ph.block === 6 ? 'the Peak' : `Ramp ${ph.block + 1}`;
      const cur = maxesFor(profile, nextKey);
      const set = (profile.maxes || {})[nextKey];
      mbox.hidden = false;
      mbox.innerHTML = `<header class="card-h"><h3>New maxes for ${nextName}</h3></header>
        <p class="fine">${set ? 'Saved. Every load in the next block uses these.' : 'Use your top singles this week to set them. Leave as is to carry the current maxes forward.'}</p>
        <div class="row">${LIFTS.map(([k, n]) => `<label class="field">${n}<input type="number" step="5" id="nm-${k}" value="${cur[k]}"></label>`).join('')}
        <button class="btn primary" type="button" id="nmSave" data-next="${nextKey}">${set ? 'Update maxes' : 'Save maxes'}</button></div>`;
    } else mbox.hidden = true;

    renderSide();
  }

  /* Totals, bodyweight, nutrition and the chart. Safe to run while someone is typing in the session. */
  function renderSide() {
    if (!root) return;
    const today = todayET();
    const profile = P();
    const session = getSession(day, profile);
    const dayDoc = st.daily[day] || {};
    const est = estimatedTotal(profile, st.lift, today);
    const goal = Number(profile.goal) || 1700;
    const ph = phaseFor(day, liftDay(), profile.programStart);
    $('lfTotal').textContent = fmtNum(est.total);
    $('lfToGo').textContent = est.total >= goal ? 'Goal reached' : `${fmtNum(goal - est.total)} lb to ${fmtNum(goal)}`;
    $('lfBar').style.width = Math.min(100, (est.total / goal) * 100).toFixed(1) + '%';
    $('lfTiles').innerHTML = LIFTS.map(([k, n, c]) => `<div class="tile" style="--c:${c}"><span>${n}</span><b class="num">${fmtNum(est[k])}</b></div>`).join('');
    const avg = bwAvg7(st.daily, day);
    const t = targetsFor(day, avg, liftDay(), profile.programStart);
    const nut = dayDoc.nutrition || {};
    const training = !session.rest;
    let hits = 0;
    for (let i = 0; i < 7; i++) {
      const d = st.daily[addDays(day, -i)];
      if (d && d.nutrition && d.nutrition.protein) hits++;
    }
    if (document.activeElement !== $('lfBw')) $('lfBw').value = dayDoc.bw ?? '';
    $('lfBwAvg').textContent = avg == null ? 'No weigh-ins this week · class 181' : `7-day avg ${avg} · class 181`;
    $('lfNutLabel').textContent = t.phase === 'trim' ? 'Nutrition · slow trim' : t.phase === 'maintenance' ? `Nutrition · ${training ? 'training day' : 'rest day'}` : `Nutrition · ${{ carbup: 'carb-up', weighin: 'weigh-in day', meet: 'meet day' }[t.phase]}`;
    $('lfMacros').innerHTML = [
      [typeof t.kcal === 'number' ? `${fmtNum(t.kcal)} kcal` : t.kcal, 'Calories'],
      [typeof t.protein === 'number' ? `${t.protein} g` : t.protein, 'Protein'],
      [typeof t.carbs === 'number' ? `${t.carbs} g` : t.carbs, 'Carbs'],
      [typeof t.fat === 'number' ? `${t.fat} g` : t.fat, 'Fat'],
    ].map(([v, l]) => `<div><span class="eyebrow">${l}</span><b class="num">${esc(v)}</b></div>`).join('');
    $('lfNutNote').textContent = `Water ${t.water} · Creatine ${t.creatine} g · Protein hit ${hits}/7 days`;
    $('lfCards').innerHTML = t.cards.map((c) => `<li>${esc(c)}</li>`).join('');
    $('lfCards').hidden = !t.cards.length;
    $('lfChecks').innerHTML = CHECKS.filter(([k]) => k !== 'carbMeal' || training)
      .map(([k, l]) => `<label class="check"><input type="checkbox" id="nut-${k}" data-nut="${k}" ${nut[k] ? 'checked' : ''}>${l}</label>`)
      .join('');

    const series = LIFTS.map(([k, name, color]) => ({ k, name, color, points: [] }));
    for (const [iso, doc] of Object.entries(st.lift)) {
      if (!doc.singles) continue;
      for (const ex of getSession(iso, profile).exercises) {
        const got = doc.singles[ex.id];
        if (!got || !got.w || !ex.lift) continue;
        series.find((x) => x.k === ex.lift).points.push({ x: iso, y: Math.round(e1rm(got.w, 1, got.rpe)) });
      }
    }
    multiChart($('lfChart'), series);

    $('lfGoal').value = goal;
    $('lfMeetDate').value = liftDay();
    $('lfAttempts').hidden = !['peak', 'taper'].includes(ph.phase);
  }

  const $ = (id) => root.querySelector('#' + id);

  function onClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    const doc = (st.lift[day] = st.lift[day] || {});
    if (t.dataset.set) {
      doc.sets = doc.sets || {};
      doc.sets[t.dataset.set] = !doc.sets[t.dataset.set];
    } else if (t.id === 'lfPrev') day = addDays(day, -1);
    else if (t.id === 'lfNext') day = addDays(day, 1);
    else if (t.id === 'lfToday') day = todayET();
    else if (t.id === 'lfFreeAdd') doc.free = [...(doc.free || []), { name: '', sets: '', reps: '', weight: '' }];
    else if (t.dataset.freeDel != null) doc.free = (doc.free || []).filter((_, j) => j !== +t.dataset.freeDel);
    else if (t.id === 'nmSave') {
      const m = {};
      const cur = maxesFor(P(), t.dataset.next);
      for (const [k] of LIFTS) m[k] = Number(root.querySelector('#nm-' + k).value) || cur[k];
      P().maxes = { ...(P().maxes || {}), [t.dataset.next]: m };
    } else return;
    save();
    render();
  }

  function onChange(e) {
    const t = e.target;
    const doc = (st.lift[day] = st.lift[day] || {});
    const num = (v) => (v === '' ? null : Number(v));
    if (t.dataset.single) {
      doc.singles = doc.singles || {};
      doc.singles[t.dataset.single] = { ...(doc.singles[t.dataset.single] || {}), [t.dataset.f]: num(t.value) };
    } else if (t.dataset.free != null) {
      const i = +t.dataset.free;
      doc.free = doc.free || [];
      if (!doc.free[i]) return;
      doc.free[i] = { ...doc.free[i], [t.dataset.f]: t.type === 'number' ? num(t.value) : t.value };
    } else if (t.dataset.nut) {
      const d = (st.daily[day] = st.daily[day] || {});
      d.nutrition = { ...(d.nutrition || {}), [t.dataset.nut]: t.checked };
    } else if (t.id === 'lfBw') {
      const d = (st.daily[day] = st.daily[day] || {});
      d.bw = num(t.value);
    } else if (t.id === 'lfNote') doc.note = t.value;
    else if (t.id === 'lfDate' && t.value) day = t.value;
    else if (t.id === 'lfGoal') P().goal = Number(t.value) || 1700;
    else if (t.id === 'lfMeetDate' && t.value) P().liftDay = t.value;
    else return;
    save();
    // Re-render after the field the person is typing in loses focus, so their cursor stays put.
    if (t.type === 'date' || t.id === 'lfGoal') render();
    else if (t.type === 'checkbox' || t.dataset.single || t.id === 'lfBw') renderSide();
  }

  CM.panels.lifting = {
    eyebrow: 'Road to 1,700 · USPA Nationals',
    sub: 'Your program from Jarvis: six Ramp blocks, a 7-week Peak and a Taper. Loads come from your maxes; top singles update the estimated total.',
    status: () => {
      const s = getSession(todayET(), P());
      return `${fmtNum(estimatedTotal(P(), st.lift, todayET()).total)} est · ${s.rest ? 'rest day' : s.label}`;
    },
    summary: () => {
      const est = estimatedTotal(P(), st.lift, todayET());
      return `Estimated total ${fmtNum(est.total)} (squat ${est.squat}, bench ${est.bench}, deadlift ${est.deadlift}), goal ${fmtNum(CM.lifting.goal())}. ${CM.lifting.daysToMeet()} days to USPA Nationals. Today: ${CM.lifting.describeToday()}`;
    },
    mount(el) {
      root = el;
      day = todayET();
      el.innerHTML = `
      <div class="grid">
        <article class="card s8">
          <header class="card-h"><h3 id="lfLabel"></h3><span class="fine num" id="lfMeet"></span></header>
          <div class="row tight">
            <button class="icon big-i" type="button" id="lfPrev" aria-label="Previous day">‹</button>
            <label class="sr" for="lfDate">Session date</label><input type="date" id="lfDate" class="grow">
            <button class="icon big-i" type="button" id="lfNext" aria-label="Next day">›</button>
            <button class="btn" type="button" id="lfToday">Today</button>
          </div>
          <div class="day-h"><div id="lfDayTitle" class="stack"></div><span class="pill is-on" id="lfDone"></span></div>
          <div id="lfSession"></div>
          <div class="free">
            <div id="lfFree"></div>
            <button class="btn" type="button" id="lfFreeAdd"></button>
            <label class="field">Note<textarea id="lfNote" rows="2" placeholder="How it felt, anything to remember"></textarea></label>
          </div>
        </article>
        <div class="s4 stack">
          <article class="card">
            <header class="card-h"><h3>Estimated total</h3><span class="fine num" id="lfToGo"></span></header>
            <p class="big num" id="lfTotal"></p>
            <div class="bar goal" role="progressbar" aria-label="Progress to goal total"><i id="lfBar"></i></div>
            <div class="tiles" id="lfTiles"></div>
          </article>
          <article class="card" id="lfMaxes" hidden></article>
          <article class="card">
            <header class="card-h"><h3>Bodyweight</h3><span class="fine num" id="lfBwAvg"></span></header>
            <label class="sr" for="lfBw">Bodyweight in pounds</label>
            <input type="number" id="lfBw" inputmode="decimal" step="0.1" placeholder="lb this morning">
            <h3 class="mt" id="lfNutLabel"></h3>
            <div class="macros" id="lfMacros"></div>
            <p class="fine" id="lfNutNote"></p>
            <ul class="cardlist" id="lfCards"></ul>
            <div class="checks" id="lfChecks"></div>
          </article>
        </div>
        <article class="card s8"><header class="card-h"><h3>Top singles · estimated max</h3>
          <span class="legend">${LIFTS.map(([, n, c]) => `<i class="sw" style="--c:${c}"></i>${n}`).join(' ')}</span></header>
          <canvas class="chart" id="lfChart" style="height:220px"></canvas></article>
        <article class="card s4"><header class="card-h"><h3>Settings</h3></header>
          <div class="row tight">
            <label class="field">Goal total<input type="number" id="lfGoal" inputmode="decimal"></label>
            <label class="field">Nationals lifting day<input type="date" id="lfMeetDate"></label>
          </div>
          <p class="fine" id="lfAttempts" hidden>Attempts: opener about 90–93% (a fast triple), second 96–98%, third 100–103% of your best training single.</p>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      render();
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
      }
      root = null;
    },
    resize: render,
  };
})();
