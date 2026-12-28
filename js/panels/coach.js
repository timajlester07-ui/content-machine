/*
 * Coach: a simple daily check-in. Did you train or rest today, and which habits did you hit.
 * Saved in the store under 'coach' (shared by every device through the server).
 * The Studio's Coach desk shows today's check-in inline; this page adds the last 14 days and
 * lets you change the habit list.
 *
 * Body scans (an InBody sheet or similar) live in the same record under `scans`, oldest first, only the boxes he filled.
 *
 * Food: snap a meal, type it, or enter numbers. Photos and typed meals wait on the server until the content loop
 * (six runs a day) posts an estimate; any number can be fixed. The server keeps the record under 'food'
 * (js/food-rules.js, shared with it): the page sends one change at a time to POST /api/food and takes the copy back.
 */
(function () {
  'use strict';
  const CM = window.CM;
  const esc = CM.esc;
  const KEY = 'coach';
  const DEFAULT_HABITS = ['Hit protein', 'Sleep 8 hours', 'Mobility or stretching'];
  const uid = () => Math.random().toString(36).slice(2, 9);

  let st = CM.store.get(KEY, null);
  if (!st || st.v !== 1) st = { v: 1, habits: DEFAULT_HABITS.map((name) => ({ id: uid(), name })), days: {} };
  const save = () => CM.store.set(KEY, st);
  let root = null;

  const dayKey = (d = new Date()) => `${d.getFullYear()}-${CM.fmt.pad(d.getMonth() + 1)}-${CM.fmt.pad(d.getDate())}`;
  const back = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d;
  };
  const day = (k = dayKey()) => st.days[k] || { train: null, done: [], note: '' };
  const put = (k, rec) => {
    // Drop habit ids that no longer exist so counts stay honest.
    rec.done = rec.done.filter((id) => st.habits.some((h) => h.id === id));
    st.days[k] = rec;
    save();
    if (root) render();
  };

  const C = (CM.coach = {
    habits: () => st.habits.slice(),
    today: () => day(),
    setTrain(val) {
      const rec = { ...day() };
      rec.train = rec.train === val ? null : val;
      put(dayKey(), rec);
    },
    toggleHabit(id) {
      const rec = { ...day(), done: day().done.slice() };
      const i = rec.done.indexOf(id);
      if (i >= 0) rec.done.splice(i, 1);
      else rec.done.push(id);
      put(dayKey(), rec);
    },
    setNote(text) {
      put(dayKey(), { ...day(), note: String(text).slice(0, 300) });
    },
    /** Days in a row with a check-in (trained or rest), counting back from today, or from yesterday if today is still open. */
    streak() {
      let n = 0;
      let i = day().train ? 0 : 1;
      while (day(dayKey(back(i))).train) {
        n++;
        i++;
      }
      return n;
    },
    trainedThisWeek: () => [0, 1, 2, 3, 4, 5, 6].filter((i) => day(dayKey(back(i))).train === 'trained').length,
    status() {
      const t = day();
      const hit = t.done.filter((id) => st.habits.some((h) => h.id === id)).length;
      const habits = st.habits.length ? `${hit} of ${st.habits.length} habits` : '';
      if (!t.train) return hit ? `Not checked in · ${habits}` : 'Not checked in today';
      return [t.train === 'trained' ? 'Trained' : 'Rest day', habits].filter(Boolean).join(' · ');
    },
  });

  /* ---------- Body scans ---------- */
  // key, label, unit
  const SCAN = [['weight', 'Weight', 'lb'], ['smm', 'Muscle', 'lb'], ['fat', 'Body fat', 'lb'], ['pbf', 'Body fat', '%'], ['score', 'InBody score', ''], ['visceral', 'Visceral level', ''], ['bmr', 'Resting burn', 'cal'], ['ecw', 'Water ratio', '']];
  const unit = (u) => (u === '%' ? '%' : u ? ` ${u}` : '');
  function scansHtml() {
    const list = st.scans || [];
    if (!list.length) return '<p class="fine">No scans yet.</p>';
    const last = list[list.length - 1];
    const prev = list[list.length - 2] || {};
    const change = (k, u) => {
      if (prev[k] == null || last[k] == null) return '';
      const d = Math.round((last[k] - prev[k]) * 1000) / 1000;
      return d ? `<small>${d > 0 ? '+' : ''}${d}${unit(u)}</small>` : '<small>no change</small>';
    };
    const now = SCAN.filter(([k]) => last[k] != null)
      .map(([k, label, u]) => `<li><span>${label}</span><b>${last[k]}${unit(u)}</b>${change(k, u)}</li>`)
      .join('');
    const older = list.slice(0, -1).reverse()
      .map((x) => `<li>${esc([x.date, x.weight != null && `${x.weight} lb`, x.smm != null && `${x.smm} lb muscle`, x.pbf != null && `${x.pbf}% fat`].filter(Boolean).join(' · '))}</li>`)
      .join('');
    return `<p class="fine">Latest: ${esc(last.date)}${list.length > 1 ? ' · change since the scan before' : ''}</p><ul class="co-scan-now">${now}</ul>${older ? `<ul class="co-scan-old">${older}</ul>` : ''}`;
  }
  function addScan(form) {
    const date = form.elements.date.value;
    const rec = { date };
    for (const [k] of SCAN) {
      const raw = form.elements[k].value;
      const n = Number(raw);
      if (raw !== '' && Number.isFinite(n) && n >= 0) rec[k] = n;
    }
    if (!date || Object.keys(rec).length < 2) return;
    st.scans = [...(st.scans || []).filter((x) => x.date !== date), rec].sort((a, b) => a.date.localeCompare(b.date));
    save();
    form.reset();
    form.closest('details').open = false;
    render();
  }

  /* ---------- Food log ---------- */
  const R = CM.foodRules;
  const FKEY = 'food';
  let food = R.migrate(CM.store.get(FKEY, null));
  let fmsg = '';
  let editing = null;
  const fToday = () => (CM.day && CM.day.today ? CM.day.today() : dayKey());
  const n = (x) => Number(x || 0).toLocaleString('en-US');
  const takeFood = (v) => {
    food = R.migrate(v);
    CM.store.keep(FKEY, food);
  };
  function foodChange(body) {
    if (!CM.server) {
      const r = R.op(food, body, fToday(), uid);
      fmsg = r.ok ? '' : r.error;
      if (r.ok) CM.store.keep(FKEY, food);
      render();
      return Promise.resolve(r);
    }
    fmsg = 'Saving…';
    render();
    return CM.store.send(FKEY, '/api/food', body).then((j) => {
      if (j.last && j.food) takeFood(j.food);
      fmsg = j.ok ? '' : j.error || 'Couldn’t save that.';
      render();
      return j;
    });
  }
  /** The phone's photo, shrunk to 800 px on its longest side, as a JPEG data URL. */
  function shrink(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        let q = 0.8;
        let d = c.toDataURL('image/jpeg', q);
        while (d.length > 900000 && q > 0.35) d = c.toDataURL('image/jpeg', (q -= 0.15));
        res(d);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        rej(new Error('That file isn’t a photo the browser can open.'));
      };
      img.src = url;
    });
  }
  const F = (CM.food = {
    status: () => R.status(food, fToday()),
    today: () => R.day(food, fToday()),
    targets: () => ({ ...food.targets }),
  });
  const FIELDS = [['name', 'Food', 'text', 60], ['portion', 'Portion', 'text', 40], ['cal', 'Cal', 'number'], ['protein', 'Protein g', 'number'], ['carbs', 'Carbs g', 'number'], ['fat', 'Fat g', 'number']];
  function mealHtml(m) {
    const x = R.mealTotals(m);
    const title = m.text || m.note || (m.kind === 'photo' ? 'Photo meal' : (m.items[0] && m.items[0].name) || 'Meal');
    const time = new Date(m.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const badge = m.status === 'waiting' ? 'Waiting for an estimate' : m.status === 'estimated' ? (m.edited ? 'Estimated, you edited' : 'Estimated') : 'Your numbers';
    const thumb = m.photo && CM.server ? `<img class="fd-thumb" src="/api/food/photo/${esc(m.id)}" alt="Meal photo" loading="lazy">` : '';
    let body;
    if (editing === m.id) {
      const rows = m.items.concat([{ name: '', portion: '', cal: '', protein: '', carbs: '', fat: '' }]);
      body = `<div class="fd-edit">${rows.map((it, i) => `<div class="fd-er">${FIELDS.map(([f, label, type, max]) => `<label><span>${label}</span><input data-f="${f}" data-i="${i}" type="${type}"${type === 'number' ? ' inputmode="numeric" min="0"' : ` maxlength="${max}"`} value="${esc(it[f] ?? '')}"></label>`).join('')}</div>`).join('')}</div>
        <div class="row"><button class="btn small" type="button" data-save="${esc(m.id)}">Save</button><button class="btn small ghost" type="button" data-cancel>Cancel</button></div>`;
    } else if (m.status === 'waiting') {
      body = '<p class="fine">Waiting for an estimate. The content loop checks about every 3 hours, 7 AM to 10 PM.</p>';
    } else {
      body = `<ul class="fd-items">${m.items.map((i) => `<li><span>${esc(i.name)}${i.portion ? ` · ${esc(i.portion)}` : ''}</span><b>${n(i.cal)} cal · ${n(i.protein)}g P</b></li>`).join('')}</ul>${m.estNote ? `<p class="fine">${esc(m.estNote)}</p>` : ''}`;
    }
    const tools = editing === m.id ? '' : `<div class="row"><button class="btn small ghost" type="button" data-edit="${esc(m.id)}">${m.status === 'waiting' ? 'Enter numbers' : 'Edit'}</button><button class="btn small ghost" type="button" data-delmeal="${esc(m.id)}">Delete</button></div>`;
    return `<div class="fd-meal" data-id="${esc(m.id)}">${thumb}<div class="fd-mb"><header><b>${esc(title)}</b><span class="fine">${time} · ${badge}${m.status === 'waiting' ? '' : ` · ${n(x.cal)} cal · ${n(x.protein)}g protein`}</span></header>${body}${tools}</div></div>`;
  }
  function renderFood() {
    const $ = (id) => root.querySelector('#' + id);
    if (!$('fdCard')) return;
    const t = food.targets;
    const d = R.day(food, fToday());
    const bar = (label, v, goal, unit) => `<div class="fd-bar"><div><span>${label}</span><b>${n(v)}${goal ? ` of ${n(goal)}` : ''}${unit}</b></div><i><u style="width:${goal ? Math.min(100, Math.round((v / goal) * 100)) : 0}%"></u></i></div>`;
    $('fdToday').innerHTML = bar('Calories', d.cal, t.cal, ' cal') + bar('Protein', d.protein, t.protein, ' g protein') + bar('Carbs', d.carbs, t.carbs, ' g carbs') + bar('Fat', d.fat, t.fat, ' g fat');
    for (const [id, k] of [['fdCal', 'cal'], ['fdPro', 'protein'], ['fdCarb', 'carbs'], ['fdFat', 'fat']]) if (document.activeElement !== $(id)) $(id).value = t[k] || '';
    $('fdMsg').textContent = fmsg;
    const ms = food.meals.filter((m) => m.day === fToday()).sort((a, b) => (a.at < b.at ? 1 : -1));
    $('fdList').innerHTML = ms.length ? ms.map(mealHtml).join('') : '<p class="empty">Nothing logged today. Snap a meal, type it, or add numbers.</p>';
    $('fdWeek').innerHTML = Array.from({ length: 7 }, (_, i) => {
      const k = dayKey(back(6 - i));
      const x = R.day(food, k);
      const over = t.cal && x.cal > t.cal * 1.1 ? ' over' : t.cal && x.cal >= t.cal * 0.9 ? ' hit' : '';
      return `<div class="fd-day${over}"><span>${back(6 - i).toLocaleDateString('en-US', { weekday: 'short' })}</span><b>${x.meals ? n(x.cal) : '·'}</b><small>${x.meals ? `${n(x.protein)}g P` : ''}</small></div>`;
    }).join('');
  }

  function render() {
    if (!root) return;
    renderFood();
    root.querySelector('#coScans').innerHTML = scansHtml();
    const t = C.today();
    const $ = (id) => root.querySelector('#' + id);
    $('coTrain').innerHTML = ['trained', 'rest']
      .map((v) => `<button type="button" data-train="${v}" aria-pressed="${t.train === v}">${v === 'trained' ? 'Trained' : 'Rest day'}</button>`)
      .join('');
    $('coHabits').innerHTML = st.habits.length
      ? st.habits.map((h) => `<label class="co-habit"><input type="checkbox" data-habit="${h.id}"${t.done.includes(h.id) ? ' checked' : ''}><span>${esc(h.name)}</span></label>`).join('')
      : '<p class="empty">No habits yet. Add one below.</p>';
    const note = $('coNote');
    if (document.activeElement !== note) note.value = t.note || '';
    const streak = C.streak();
    $('coSum').textContent = `Trained ${C.trainedThisWeek()} of the last 7 days · check-in streak ${streak} day${streak === 1 ? '' : 's'}`;
    $('coDays').innerHTML = Array.from({ length: 14 }, (_, i) => {
      const d = back(13 - i);
      const r = day(dayKey(d));
      const hit = r.done.length;
      const cls = r.train === 'trained' ? 'tr' : r.train === 'rest' ? 'rs' : '';
      return `<div class="co-day ${cls}" title="${esc(r.note || '')}"><span>${d.toLocaleDateString('en-US', { weekday: 'narrow' })}<br>${d.getDate()}</span><b>${r.train === 'trained' ? 'T' : r.train === 'rest' ? 'R' : '·'}</b><small>${st.habits.length ? `${hit}/${st.habits.length}` : ''}</small></div>`;
    }).join('');
    $('coList').innerHTML = st.habits.map((h) => `<li><span>${esc(h.name)}</span><button class="icon" type="button" data-del="${h.id}" aria-label="Remove ${esc(h.name)}">×</button></li>`).join('');
  }

  function onClick(e) {
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      editing = ed.dataset.edit;
      return render();
    }
    if (e.target.closest('[data-cancel]')) {
      editing = null;
      return render();
    }
    const sv = e.target.closest('[data-save]');
    if (sv) {
      const box = root.querySelector(`.fd-meal[data-id="${sv.dataset.save}"]`);
      const rows = {};
      box.querySelectorAll('input[data-f]').forEach((inp) => ((rows[inp.dataset.i] ||= {})[inp.dataset.f] = inp.value));
      const items = Object.keys(rows).sort((a, b) => a - b).map((i) => rows[i]).filter((it) => it.name && it.name.trim());
      editing = null;
      return foodChange({ op: 'meal.items', id: sv.dataset.save, items });
    }
    const dm = e.target.closest('[data-delmeal]');
    if (dm) return foodChange({ op: 'meal.del', id: dm.dataset.delmeal });
    const tb = e.target.closest('[data-train]');
    if (tb) return C.setTrain(tb.dataset.train);
    const del = e.target.closest('[data-del]');
    if (del) {
      st.habits = st.habits.filter((h) => h.id !== del.dataset.del);
      save();
      render();
    }
  }
  function onChange(e) {
    if (e.target.id === 'fdPhoto' && e.target.files && e.target.files[0]) {
      const inp = e.target;
      const note = root.querySelector('#fdNote');
      fmsg = 'Sending photo…';
      render();
      shrink(inp.files[0])
        .then((photo) => foodChange({ op: 'meal.add', kind: 'photo', photo, note: note.value }).then((j) => j.ok && (note.value = '')))
        .catch((err) => {
          fmsg = err.message;
          render();
        })
        .finally(() => (inp.value = ''));
      return;
    }
    const cb = e.target.closest('[data-habit]');
    if (cb) C.toggleHabit(cb.dataset.habit);
    if (e.target.id === 'coNote') C.setNote(e.target.value);
  }
  function onSubmit(e) {
    e.preventDefault();
    const v = (id) => root.querySelector('#' + id).value;
    if (e.target.id === 'coScanForm') return addScan(e.target);
    if (e.target.id === 'fdTargets') return foodChange({ op: 'targets.set', cal: v('fdCal'), protein: v('fdPro'), carbs: v('fdCarb'), fat: v('fdFat') });
    if (e.target.id === 'fdText') {
      if (!v('fdTextIn').trim()) return;
      return foodChange({ op: 'meal.add', kind: 'text', text: v('fdTextIn') }).then((j) => j.ok && (root.querySelector('#fdTextIn').value = ''));
    }
    if (e.target.id === 'fdManual') {
      if (!v('fdmName').trim()) return;
      return foodChange({ op: 'meal.add', kind: 'manual', items: [{ name: v('fdmName'), cal: v('fdmCal'), protein: v('fdmPro') }] }).then((j) => j.ok && e.target.reset());
    }
    const inp = root.querySelector('#coNew');
    const name = inp.value.trim().slice(0, 40);
    if (!name) return;
    st.habits.push({ id: uid(), name });
    save();
    inp.value = '';
    render();
    inp.focus();
  }

  CM.panels.coach = {
    eyebrow: 'Coach · food and check-in',
    sub: 'Snap or type what you eat and see it against your targets. Then one tap: did you train or rest, and which habits did you hit.',
    status: () => C.status(),
    summary: () => `Coach: ${C.status()}. Trained ${C.trainedThisWeek()} of the last 7 days. Food today: ${F.status()}.`,
    mount(el) {
      root = el;
      el.innerHTML = `
      <div class="grid">
        <article class="card s12" id="fdCard"><header class="card-h"><h3>Food</h3><span class="fine" id="fdMsg" role="status"></span></header>
          <div class="fd-today" id="fdToday"></div>
          <div class="fd-add">
            <label class="btn fd-snap" for="fdPhoto">Snap a meal</label><input id="fdPhoto" class="sr" type="file" accept="image/*" capture="environment">
            <label class="sr" for="fdNote">Note for the photo</label><input id="fdNote" class="grow" maxlength="200" placeholder="Optional note, like “large bowl”" autocomplete="off">
          </div>
          <form class="row" id="fdText"><label class="sr" for="fdTextIn">What you ate</label><input id="fdTextIn" class="grow" maxlength="300" placeholder="Or type it: 2 eggs, toast, a protein shake" autocomplete="off"><button class="btn" type="submit">Log it</button></form>
          <p class="fine">Photos and typed meals are estimated by the content loop within about 3 hours. Estimates are guesses, so fix any number.</p>
          <div class="fd-list" id="fdList"></div>
          <form class="row fd-man" id="fdManual"><label class="sr" for="fdmName">Food</label><input id="fdmName" class="grow" maxlength="60" placeholder="Add numbers yourself: food" autocomplete="off"><label class="sr" for="fdmCal">Calories</label><input id="fdmCal" type="number" inputmode="numeric" min="0" placeholder="cal"><label class="sr" for="fdmPro">Protein</label><input id="fdmPro" type="number" inputmode="numeric" min="0" placeholder="protein g"><button class="btn" type="submit">Add</button></form>
          <form class="fd-targets" id="fdTargets"><span class="fine">Daily targets</span>
            <label><span>Calories</span><input id="fdCal" type="number" inputmode="numeric" min="0"></label><label><span>Protein g</span><input id="fdPro" type="number" inputmode="numeric" min="0"></label><label><span>Carbs g</span><input id="fdCarb" type="number" inputmode="numeric" min="0"></label><label><span>Fat g</span><input id="fdFat" type="number" inputmode="numeric" min="0"></label>
            <button class="btn" type="submit">Save targets</button></form>
          <h4 class="fd-h">Last 7 days</h4><div class="fd-week" id="fdWeek"></div>
        </article>
        <article class="card s6"><header class="card-h"><h3>Today</h3><span class="fine" id="coSum"></span></header>
          <div class="seg co-seg" id="coTrain" role="group" aria-label="Training today"></div>
          <div class="co-habits" id="coHabits"></div>
          <label class="field mt">Note<input id="coNote" maxlength="300" placeholder="Optional: what you did, how it felt" autocomplete="off"></label>
        </article>
        <article class="card s6"><header class="card-h"><h3>Habits</h3><span class="fine">checked each day</span></header>
          <ul class="co-list" id="coList"></ul>
          <form class="row" id="coAdd"><label class="sr" for="coNew">New habit</label><input id="coNew" class="grow" maxlength="40" placeholder="Add a habit, like 10k steps" autocomplete="off"><button class="btn" type="submit">Add</button></form>
        </article>
        <article class="card s12"><header class="card-h"><h3>Body scans</h3><span class="fine">InBody or similar</span></header>
          <div id="coScans"></div>
          <details class="co-scan-add" id="coScanBox"><summary class="btn small">Add a scan</summary><form class="fd-targets" id="coScanForm">
            <label><span>Date</span><input name="date" type="date" required></label>${SCAN.map(([k, label, u]) => `<label><span>${label}${u ? ` (${u})` : ''}</span><input name="${k}" type="number" inputmode="decimal" step="any" min="0"></label>`).join('')}
            <button class="btn" type="submit">Save scan</button></form></details>
        </article>
        <article class="card s12"><header class="card-h"><h3>Last 14 days</h3><span class="fine">T trained · R rest · habits hit</span></header>
          <div class="co-days" id="coDays"></div>
        </article>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('submit', onSubmit);
      render();
      if (CM.server && CM.store.pull) {
        CM.store.pull(FKEY).then((v) => {
          if (v && root) {
            takeFood(v);
            render();
          }
        });
      }
    },
    unmount() {
      if (root) {
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
        root.removeEventListener('submit', onSubmit);
      }
      root = null;
    },
  };
})();
