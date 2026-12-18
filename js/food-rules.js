/*
 * Coach food log rules, shared by the page (js/panels/coach.js) and the server (loaded in a vm sandbox by
 * server/food.mjs), so a change works the same in both places.
 *
 * The record (store.food, v 1), kept by the server:
 *   targets { cal, protein, carbs, fat }: his daily targets, typed in (0 = not set)
 *   meals   [{ id, day 'YYYY-MM-DD', at ISO, kind 'photo'|'text'|'manual', text, note, photo bool,
 *              status 'waiting'|'estimated'|'manual', by 'you'|'job', edited, estNote,
 *              items [{ name, portion, cal, protein, carbs, fat }] }]
 *   lastRun { at, filled } from the content loop
 *
 * A photo or typed meal waits until the content loop looks at it and posts an estimate. Estimates fill only
 * meals that are still waiting and that he hasn't edited. Meals older than 30 days are dropped.
 */
(function (CM) {
  'use strict';
  const KINDS = ['photo', 'text', 'manual'];
  const MAX_ITEMS = 12;
  const PER_DAY = 30;
  const KEEP_DAYS = 30;
  const clip = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const num = (x, max) => {
    const v = Math.round(Number(x) || 0);
    return Math.min(max, Math.max(0, v));
  };
  const isDay = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
  const okId = (x) => /^[a-z0-9]{1,20}$/i.test(String(x || ''));

  /** One food item, trimmed and clamped. Null if it has no name. */
  function cleanItem(x) {
    if (!x || typeof x !== 'object') return null;
    const name = clip(x.name, 60);
    if (!name) return null;
    return { name, portion: clip(x.portion, 40), cal: num(x.cal, 5000), protein: num(x.protein, 1000), carbs: num(x.carbs, 1000), fat: num(x.fat, 1000) };
  }
  const cleanItems = (list) => (Array.isArray(list) ? list.map(cleanItem).filter(Boolean).slice(0, MAX_ITEMS) : []);

  function migrate(v) {
    const st = v && typeof v === 'object' && v.v === 1 ? v : { v: 1 };
    const t = st.targets && typeof st.targets === 'object' ? st.targets : {};
    st.targets = { cal: num(t.cal, 20000), protein: num(t.protein, 2000), carbs: num(t.carbs, 2000), fat: num(t.fat, 2000) };
    st.meals = Array.isArray(st.meals) ? st.meals.filter((m) => m && okId(m.id) && isDay(m.day)) : [];
    for (const m of st.meals) m.items = cleanItems(m.items);
    if (!st.lastRun || typeof st.lastRun !== 'object') st.lastRun = null;
    return st;
  }

  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
  /** Drops meals older than 30 days. Returns the ids dropped that had photos (the server deletes those files). */
  function tidy(st, today) {
    const gone = st.meals.filter((m) => daysBetween(m.day, today) > KEEP_DAYS);
    st.meals = st.meals.filter((m) => !gone.includes(m));
    return gone.filter((m) => m.photo).map((m) => m.id);
  }

  /** His changes. body.op: targets.set | meal.add | meal.items | meal.del. */
  function op(st, body, today, newId) {
    const b = body || {};
    if (b.op === 'targets.set') {
      st.targets = { cal: num(b.cal, 20000), protein: num(b.protein, 2000), carbs: num(b.carbs, 2000), fat: num(b.fat, 2000) };
      return { ok: true };
    }
    if (b.op === 'meal.add') {
      const kind = KINDS.includes(b.kind) ? b.kind : null;
      if (!kind) return { ok: false, error: 'Pick a photo, type what you ate, or enter numbers.' };
      const id = okId(b.id) ? b.id : newId();
      if (st.meals.some((m) => m.id === id)) return { ok: false, error: 'That meal is already logged.' };
      if (st.meals.filter((m) => m.day === today).length >= PER_DAY) return { ok: false, error: 'That’s 30 meals today. Delete one first.' };
      const text = clip(b.text, 300);
      const items = kind === 'manual' ? cleanItems(b.items) : [];
      if (kind === 'text' && !text) return { ok: false, error: 'Type what you ate.' };
      if (kind === 'manual' && !items.length) return { ok: false, error: 'Add a food with its calories.' };
      st.meals.push({ id, day: today, at: new Date().toISOString(), kind, text, note: clip(b.note, 200), photo: kind === 'photo', status: kind === 'manual' ? 'manual' : 'waiting', by: 'you', edited: false, estNote: '', items });
      return { ok: true, id };
    }
    const m = st.meals.find((x) => x.id === b.id);
    if (b.op === 'meal.items') {
      if (!m) return { ok: false, error: 'That meal is gone. Reload the page.' };
      const items = cleanItems(b.items);
      if (!items.length) return { ok: false, error: 'Keep at least one food, or delete the meal.' };
      m.items = items;
      m.edited = true;
      if (m.status === 'waiting') m.status = 'manual';
      return { ok: true };
    }
    if (b.op === 'meal.del') {
      if (!m) return { ok: true, removed: null };
      st.meals = st.meals.filter((x) => x !== m);
      return { ok: true, removed: m.photo ? m.id : null };
    }
    return { ok: false, error: 'Unknown change.' };
  }

  /** The meals waiting for an estimate, oldest first (at most 10 a run). */
  const pending = (st) => st.meals.filter((m) => m.status === 'waiting' && !m.edited).sort((a, b) => (a.at < b.at ? -1 : 1)).slice(0, 10);

  /** The content loop's estimates: [{ id, items, note }]. Fills only waiting, unedited meals. */
  function addEstimates(st, list, at) {
    let filled = 0;
    let skipped = 0;
    for (const e of Array.isArray(list) ? list.slice(0, 20) : []) {
      const m = e && st.meals.find((x) => x.id === e.id);
      const items = cleanItems(e && e.items);
      if (!m || m.status !== 'waiting' || m.edited || !items.length) {
        skipped++;
        continue;
      }
      m.items = items;
      m.status = 'estimated';
      m.by = 'job';
      m.estNote = clip(e.note, 200);
      filled++;
    }
    st.lastRun = { at: at || new Date().toISOString(), filled };
    return { filled, skipped };
  }

  const sum = (items, k) => items.reduce((s, i) => s + (i[k] || 0), 0);
  const mealTotals = (m) => ({ cal: sum(m.items, 'cal'), protein: sum(m.items, 'protein'), carbs: sum(m.items, 'carbs'), fat: sum(m.items, 'fat') });
  /** One day's totals. */
  function day(st, d) {
    const ms = st.meals.filter((m) => m.day === d);
    const t = { cal: 0, protein: 0, carbs: 0, fat: 0, meals: ms.length, waiting: ms.filter((m) => m.status === 'waiting').length };
    for (const m of ms) {
      const x = mealTotals(m);
      for (const k of ['cal', 'protein', 'carbs', 'fat']) t[k] += x[k];
    }
    return t;
  }
  const n = (x) => Number(x).toLocaleString('en-US');
  /** "1,450 of 3,000 cal · 120 of 190 g protein", plus how many are still waiting. */
  function status(st, today) {
    const d = day(st, today);
    if (!d.meals) return 'No food logged today';
    const cal = st.targets.cal ? `${n(d.cal)} of ${n(st.targets.cal)} cal` : `${n(d.cal)} cal`;
    const pro = st.targets.protein ? `${n(d.protein)} of ${n(st.targets.protein)} g protein` : `${n(d.protein)} g protein`;
    return [cal, pro, d.waiting ? `${d.waiting} waiting for an estimate` : ''].filter(Boolean).join(' · ');
  }

  CM.foodRules = { migrate, op, pending, addEstimates, day, mealTotals, status, tidy, cleanItems, MAX_ITEMS };
})(typeof window !== 'undefined' ? (window.CM = window.CM || {}) : CM);
