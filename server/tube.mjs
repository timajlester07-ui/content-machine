/*
 * The YouTube floor's rules: Idea Dump and Cartoon Scout → Cartoon Writer, with no approvals.
 * The Content loop's runs do the thinking (see the README's "YouTube floor"); everything here is plain
 * rules the server applies when data arrives. Every function works on the `store` object passed in and
 * changes `store.tube` in place. Dates are New York days, 'YYYY-MM-DD'.
 *
 * store.tube: { v: 1,
 *   dumps   [{ id, text, at, day, scripts: [script ids] }]          his raw ideas; waiting while scripts is empty
 *   ideas   [{ id, title, gag, why, source, day, script }]          Scout's ideas; script = the id it became
 *   nah     [title]                                                 ideas he removed, never suggested again
 *   scripts [{ id, title, from, dump, idea, lines [{ who, voice: 'guy'|'girl', say }], shots [], twist,
 *              yt { title, description, tags [] }, day, status: 'ready'|'redo'|'made', note, love, made }]
 *   tossed  [title], past [titles of ideas that aged off the list], lastRun }
 */
import crypto from 'node:crypto';

const arr = (x) => (Array.isArray(x) ? x : []);
const clip = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const clipLines = (x, n) => String(x ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const uid = () => crypto.randomBytes(5).toString('hex');
const same = (x, n = 200) => clip(x, n).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const url = (x) => (/^https:\/\/[^\s<>"']+$/.test(String(x || '')) ? String(x).slice(0, 400) : '');

/** Scout's ideas a day, how many of them become scripts a day, and the pile of unmade scripts that pauses that. */
export const LIMITS = { ideas: 10, scoutScripts: 3, pile: 20 };
const KEEP = { dumps: 200, ideas: 60, scripts: 300, titles: 300 };
const MIN_WORDS = 25;

export function rec(store) {
  if (!store.tube || store.tube.v !== 1) store.tube = { v: 1 };
  const t = store.tube;
  for (const k of ['dumps', 'ideas', 'nah', 'past', 'scripts', 'tossed']) t[k] = arr(t[k]);
  return t;
}

/** Names a cartoon must never say: the employers on his Career desk, his sponsor brands, and any extra (his handle). */
function names(store, extra) {
  const all = [...arr(store.career && store.career.experience).map((e) => e && e.org), ...arr(store.deals && store.deals.deals).map((d) => d && d.brand), ...arr(extra)];
  return [...new Set(all.map((x) => clip(x, 100).replace(/^the\s+/i, '').replace(/^@/, '')).filter((x) => same(x).length > 2))];
}
const named = (text, list) => {
  const t = ` ${same(text, Infinity)} `;
  return list.find((n) => t.includes(` ${same(n)} `));
};

const scoutToday = (t, day) => t.scripts.filter((s) => s.from === 'scout' && s.day === day).length;
const pile = (t) => t.scripts.filter((s) => s.status !== 'made').length;
/** How many of Scout's ideas may still become scripts today. Tossed ones count, so a toss doesn't trigger another. */
const scoutLeft = (t, day) => (pile(t) >= LIMITS.pile ? 0 : Math.max(0, LIMITS.scoutScripts - Math.max(scoutToday(t, day), t.scoutDay === day ? t.scoutCount || 0 : 0)));
const full = (s) => ({ id: s.id, title: s.title, lines: s.lines, shots: s.shots, twist: s.twist, yt: s.yt });

/** What a run reads: what to write now, what to stay away from, and what he liked. */
export function brief(store, today, extra = []) {
  const t = rec(store);
  const open = t.ideas.filter((i) => !i.script);
  return {
    today,
    dumps: t.dumps.filter((d) => !d.scripts.length).map(({ id, text, day }) => ({ id, text, day })),
    redo: t.scripts.filter((s) => s.status === 'redo').map((s) => ({ ...full(s), note: s.note })),
    scoutDue: t.ideas.filter((i) => i.day === today).length === 0 && t.scoutIdeasDay !== today,
    ideas: open.map(({ id, title, gag, why, day }) => ({ id, title, gag, why, day })),
    scoutScripts: scoutLeft(t, today),
    nah: t.nah.slice(-100),
    tossed: t.tossed.slice(-50),
    used: t.scripts.slice(-80).map((s) => s.title),
    loved: t.scripts.filter((s) => s.love).slice(-5).map(full),
    neverSay: names(store, extra),
  };
}

/** Clean one script from a run. Returns { script } or { why }. */
function clean(x, avoid) {
  const title = clip(x.title, 100);
  if (!title) return { why: 'It needs a title.' };
  const raw = arr(x.lines).slice(0, 60).map((l) => ({ who: clip(l && l.who, 40), voice: l && l.voice, say: clip(l && l.say, 600) })).filter((l) => l.say);
  if (!raw.length) return { why: 'It has no spoken lines.' };
  if (raw.some((l) => l.voice !== 'guy' && l.voice !== 'girl')) return { why: 'Every line needs a voice: "guy" or "girl".' };
  if (raw.map((l) => l.say).join(' ').split(/\s+/).length < MIN_WORDS) return { why: `Too short: write at least ${MIN_WORDS} spoken words.` };
  const shots = arr(x.shots).map((s) => clip(s, 300)).filter(Boolean).slice(0, 40);
  if (!shots.length) return { why: 'It has no shots.' };
  const twist = clip(x.twist, 300);
  if (!twist) return { why: 'It has no twist.' };
  const y = x.yt || {};
  const yt = { title: clip(y.title, 100) || title, description: clipLines(y.description, 1500), tags: arr(y.tags).map((g) => clip(g, 40).replace(/^#/, '')).filter(Boolean).slice(0, 15) };
  const lines = raw.map((l) => ({ ...l, who: l.who || (l.voice === 'girl' ? 'Her' : 'Him') }));
  // One name per piece of text, so a phrase can't form across two lines.
  const hit = [title, twist, yt.title, yt.description, ...yt.tags, ...shots, ...lines.flatMap((l) => [l.who, l.say])].map((s) => named(s, avoid)).find(Boolean);
  if (hit) return { why: `It names ${hit}. Leave real workplaces, brands and his handle out and send it again.` };
  return { script: { title, lines, shots, twist, yt } };
}

/** A run's work: { ideas: [{ title, gag, why, source }], scripts: [{ dump | idea | redo: id, title, lines, shots, twist, yt }] }. */
export function run(store, body, today, extra = []) {
  const t = rec(store);
  const b = body && typeof body === 'object' ? body : {};
  const out = { ok: true, ideas: 0, added: 0, redone: 0, reasons: [] };
  const known = new Set([...t.ideas.map((i) => i.title), ...t.nah, ...t.tossed, ...t.past, ...t.scripts.map((s) => s.title)].map((x) => same(x)));
  let had = t.scoutIdeasDay === today ? t.scoutIdeasCount : 0;
  for (const i of arr(b.ideas)) {
    const title = clip(i && i.title, 120);
    if (!title || known.has(same(title))) continue;
    if (had >= LIMITS.ideas) break;
    known.add(same(title));
    t.ideas.push({ id: uid(), title, gag: clip(i.gag, 400), why: clip(i.why, 300), source: url(i.source), day: today, script: '' });
    had++;
    out.ideas++;
  }
  if (out.ideas) {
    t.scoutIdeasDay = today;
    t.scoutIdeasCount = had;
  }
  const avoid = names(store, extra);
  const no = (x, why) => out.reasons.push({ title: clip(x && x.title, 100), why });
  for (const x of arr(b.scripts).slice(0, 20)) {
    if (!x || typeof x !== 'object') continue;
    const old = x.redo && t.scripts.find((s) => s.id === x.redo);
    const dump = x.dump && t.dumps.find((d) => d.id === x.dump);
    const idea = x.idea && t.ideas.find((i) => i.id === x.idea);
    if (x.redo ? !old || old.status !== 'redo' : !dump && !idea) {
      no(x, 'It isn’t for a dump, an idea or a redo that is still waiting.');
      continue;
    }
    if (idea && !dump && idea.script) {
      no(x, 'That idea already has a script.');
      continue;
    }
    if (idea && !dump && !scoutLeft(t, today)) {
      no(x, pile(t) >= LIMITS.pile ? `Paused: ${LIMITS.pile} scripts are waiting to be made.` : `Scout’s ideas become ${LIMITS.scoutScripts} a day at most.`);
      continue;
    }
    const c = clean(x, avoid);
    if (c.why) {
      no(x, c.why);
      continue;
    }
    if (old) {
      Object.assign(old, c.script, { status: 'ready', note: '', day: today });
      out.redone++;
      continue;
    }
    // The same call sent twice (a network retry) adds nothing the second time.
    if (t.scripts.some((s) => same(s.title) === same(c.script.title) && (dump ? s.dump === dump.id : true))) {
      no(x, 'A script with that title is already there.');
      continue;
    }
    const s = { id: uid(), ...c.script, from: dump ? 'dump' : 'scout', dump: dump ? dump.id : '', idea: dump ? '' : idea.id, day: today, status: 'ready', note: '', love: false, made: '' };
    t.scripts.push(s);
    if (dump) dump.scripts.push(s.id);
    else {
      idea.script = s.id;
      t.scoutCount = (t.scoutDay === today ? t.scoutCount || 0 : 0) + 1;
      t.scoutDay = today;
    }
    out.added++;
  }
  t.lastRun = new Date().toISOString();
  trim(t);
  return out;
}

/** Keep the record small: old finished things go first, and a waiting dump or an unmade script is never dropped. */
function trim(t) {
  const drop = (list, max, done) => {
    let over = list.length - max;
    return over > 0 ? list.filter((x) => !(over > 0 && done(x) && over--)) : list;
  };
  t.dumps = drop(t.dumps, KEEP.dumps, (d) => d.scripts.length > 0);
  t.past = [...t.past, ...t.ideas.slice(0, -KEEP.ideas).map((i) => i.title)].slice(-KEEP.titles);
  t.ideas = t.ideas.slice(-KEEP.ideas);
  t.scripts = drop(t.scripts, KEEP.scripts, (s) => s.status === 'made');
  t.nah = t.nah.slice(-KEEP.titles);
  t.tossed = t.tossed.slice(-KEEP.titles);
}

/** One change from the page: { op: 'dump', text } | { op: 'undump' | 'nah' | 'toss', id } | { op: 'redo', id, note } | { op: 'love' | 'made', id, on }. */
export function op(store, body, today) {
  const t = rec(store);
  const b = body && typeof body === 'object' ? body : {};
  const gone = { ok: false, error: 'That one is gone. Reload the page.' };
  if (b.op === 'dump') {
    const text = clipLines(b.text, 5000);
    if (!text) return { ok: false, error: 'Type or say something first.' };
    if (t.dumps.some((d) => !d.scripts.length && d.text === text)) return { ok: false, error: 'That one is already waiting.' };
    t.dumps.push({ id: uid(), text, at: new Date().toISOString(), day: today, scripts: [] });
    trim(t);
    return { ok: true };
  }
  const id = String(b.id || '');
  if (b.op === 'undump') {
    if (!t.dumps.some((d) => d.id === id)) return gone;
    t.dumps = t.dumps.filter((d) => d.id !== id);
    return { ok: true };
  }
  if (b.op === 'nah') {
    const i = t.ideas.find((x) => x.id === id);
    if (!i) return gone;
    t.ideas = t.ideas.filter((x) => x !== i);
    t.nah.push(i.title);
    trim(t);
    return { ok: true };
  }
  const s = t.scripts.find((x) => x.id === id);
  if (!['redo', 'love', 'made', 'toss'].includes(b.op)) return { ok: false, error: 'Unknown change' };
  if (!s) return gone;
  if (b.op === 'redo') {
    if (s.status === 'made') return { ok: false, error: 'That one is already made.' };
    s.status = 'redo';
    s.note = clip(b.note, 500);
  } else if (b.op === 'love') s.love = b.on !== false;
  else if (b.op === 'made') {
    s.status = b.on === false ? 'ready' : 'made';
    s.made = b.on === false ? '' : today;
  } else {
    t.scripts = t.scripts.filter((x) => x !== s);
    t.tossed.push(s.title);
    trim(t);
  }
  return { ok: true };
}
