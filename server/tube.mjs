/*
 * The YouTube floor's rules: Idea Dump and Cartoon Scout → Writer → Producer → Editor → Reviewer. Nothing needs an
 * approval until the finished video reaches him: he says what to fix, posts it to YouTube with a tap, or saves the file.
 * The Content loop writes the scripts and the Cartoon maker makes the videos (see the README's "YouTube floor"): two
 * Shorts a day, plus one long widescreen episode a week, filmed a sketch at a time and then joined;
 * everything here is plain rules the server applies when data arrives. Every function works on the `store` object passed in and
 * changes `store.tube` in place. Dates are New York days, 'YYYY-MM-DD'.
 *
 * store.tube: { v: 1,
 *   dumps   [{ id, text, at, day, scripts: [script ids] }]          his raw ideas; waiting while scripts is empty
 *   ideas   [{ id, title, gag, why, source, day, script }]          Scout's ideas; script = the id it became
 *   nah     [title]                                                 ideas he removed, never suggested again
 *   scripts [{ id, title, from, dump, idea, lines [{ who, voice: 'guy'|'girl', say }], shots [], twist,
 *              yt { title, description, tags [] }, day, note (what to change in the script), love, bump (moved up),
 *              status: 'ready' (to make) | 'redo' (back to Writer) | 'making' | 'stuck' (failed twice, see why) |
 *                      'review' (he watches it) | 'fix' (he said what to change) | 'made' (he saved it) | 'posted',
 *              making { take, step: 'making'|'editing', pct, at, beat } while a run has it, tries, why,
 *              cut (how many videos were made of it), secs, proof [{ name, ok, note }] (Editor's checks),
 *              fix (his open note), fixes [{ note, day, cut }] (the ones already done),
 *              done (when the video last came in, ISO), made (day), posted (day), link (https),
 *              up { state: 'sending'|'done'|'failed', privacy, pct, link, why } once he tapped Post to YouTube }]
 *              An episode's sketch also has ep (the episode's id) and wide, and ends at status 'part'. The episode
 *              itself is a script too: long, wide, theme, parts [sketch ids], status 'wait' until they're joined.
 *   checks  [{ title, ok, why, script, day }]                       the script checks: what passed, what went back and why
 *   tossed  [title], past [titles of ideas that aged off the list], lastRun,
 *   full (true while the disk has no room for another video), tight (true while it's too small for the episode) }
 */
import crypto from 'node:crypto';

const arr = (x) => (Array.isArray(x) ? x : []);
const clip = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const clipLines = (x, n) => String(x ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const uid = () => crypto.randomBytes(5).toString('hex');
const same = (x, n = 200) => clip(x, n).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const url = (x) => (/^https:\/\/[^\s<>"']+$/.test(String(x || '')) ? String(x).slice(0, 400) : '');

/** Scout's ideas a day, how many of them become scripts a day (one for each daily video run), and the pile of unmade
 *  scripts that pauses the writing. */
export const LIMITS = { ideas: 10, scoutScripts: 4, pile: 20 };
const KEEP = { dumps: 200, ideas: 60, scripts: 300, titles: 300, checks: 60 };
const MIN_WORDS = 25;
const MAX_WORDS = 480; // about 3 minutes, the longest a YouTube Short can be
const TOO_CLOSE = 0.6; // share of the longer words two scripts have in common
/** A run that goes quiet this long is over; this many tries, then it's parked; how many posted videos stay on the disk.
 *  Nothing here counts unwatched videos: making never waits for him (his call, Dec 26). */
export const MAKE = { quietHours: 3, tries: 2, posted: 5 };
/** The weekly long video: how many sketches are asked for and the fewest that still make one, the fewest words each (about
 *  a minute), days between episodes, and how many Shorts come first each day. */
export const EPISODE = { sketches: 8, least: 6, words: 140, days: 7, shorts: 2 };

export function rec(store) {
  if (!store.tube || store.tube.v !== 1) store.tube = { v: 1 };
  const t = store.tube;
  for (const k of ['dumps', 'ideas', 'nah', 'past', 'scripts', 'tossed', 'checks']) t[k] = arr(t[k]);
  delete t.days; // upload days, from before he saved and posted them himself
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
const pile = (t) => t.scripts.filter((s) => !s.ep && !s.long && ['ready', 'redo', 'stuck'].includes(s.status)).length;
/** One a week, never while the last one is still being made, and only with the disk space for it. */
const episodeDue = (t, today, big) => !!big && t.scripts.filter((s) => s.long).every((s) => ['review', 'made', 'posted'].includes(s.status) && Date.parse(today) - Date.parse(s.day) >= EPISODE.days * 864e5);
/** How many of Scout's ideas may still become scripts today. Tossed ones count, so a toss doesn't trigger another. */
const scoutLeft = (t, day) => (pile(t) >= LIMITS.pile ? 0 : Math.max(0, LIMITS.scoutScripts - Math.max(scoutToday(t, day), t.scoutDay === day ? t.scoutCount || 0 : 0)));
const full = (s) => ({ id: s.id, title: s.title, lines: s.lines, shots: s.shots, twist: s.twist, yt: s.yt });

/** What a run reads: what to write now, what to stay away from, and what he liked. */
export function brief(store, today, extra = [], room = {}) {
  const t = rec(store);
  const open = t.ideas.filter((i) => !i.script);
  return {
    today,
    dumps: t.dumps.filter((d) => !d.scripts.length).map(({ id, text, day }) => ({ id, text, day })),
    redo: t.scripts.filter((s) => s.status === 'redo').map((s) => ({ ...full(s), note: s.note })),
    scoutDue: t.ideas.filter((i) => i.day === today).length === 0 && t.scoutIdeasDay !== today,
    ideas: open.map(({ id, title, gag, why, day }) => ({ id, title, gag, why, day })),
    scoutScripts: scoutLeft(t, today),
    episode: episodeDue(t, today, room.big) ? { sketches: EPISODE.sketches, minWords: EPISODE.words } : null,
    nah: t.nah.slice(-100),
    tossed: t.tossed.slice(-50),
    used: t.scripts.slice(-80).map((s) => s.title),
    loved: t.scripts.filter((s) => s.love).slice(-5).map(full),
    neverSay: names(store, extra),
  };
}

/** The script this one nearly repeats, or undefined. YouTube doesn't pay for videos stamped out of one template. */
function closeTo(lines, others) {
  const words = (l) => new Set(l.flatMap((q) => same(q.say, Infinity).split(' ')).filter((w) => w.length > 3));
  const a = words(lines);
  return others.find((s) => {
    const b = words(s.lines);
    const both = [...a].filter((w) => b.has(w)).length;
    return both / (a.size + b.size - both || 1) >= TOO_CLOSE;
  });
}

/** The script check: clean and check one script from a run against the others he has. Returns { script } or { why }. */
function clean(x, avoid, others, least = MIN_WORDS) {
  const title = clip(x.title, 100);
  if (!title) return { why: 'It needs a title.' };
  const raw = arr(x.lines).slice(0, 60).map((l) => ({ who: clip(l && l.who, 40), voice: l && l.voice, say: clip(l && l.say, 600) })).filter((l) => l.say);
  if (!raw.length) return { why: 'It has no spoken lines.' };
  if (raw.some((l) => l.voice !== 'guy' && l.voice !== 'girl')) return { why: 'Every line needs a voice: "guy" or "girl".' };
  const count = raw.map((l) => l.say).join(' ').split(/\s+/).length;
  if (count < least) return { why: `Too short: write at least ${least} spoken words.` };
  if (count > MAX_WORDS) return { why: `Too long: ${count} spoken words. Keep it under ${MAX_WORDS} (3 minutes).` };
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
  const twin = closeTo(raw, others);
  if (twin) return { why: `Too close to “${twin.title}”. Tell a different story.` };
  return { script: { title, lines, shots, twist, yt } };
}

/** What every new script starts with. */
const blank = () => ({ note: '', love: false, bump: 0, making: null, tries: 0, why: '', cut: 0, secs: 0, proof: [], fix: '', fixes: [], made: '', posted: '', link: '' });

/** The weekly episode from a run: { title, theme, yt, sketches: [{ title, lines, shots, twist }] }. All of it or nothing. */
function addEpisode(t, x, today, avoid, big, out) {
  const no = (title, why) => out.reasons.push({ title: clip(title, 100), why });
  const title = clip(x.title, 100);
  if (!big) return no(title, 'The disk is too small for an episode.');
  if (!episodeDue(t, today, big)) return no(title, 'This week’s episode is already there.');
  const theme = clip(x.theme, 200);
  const y = x.yt || {};
  const yt = { title: clip(y.title, 100) || title, description: clipLines(y.description, 1500), tags: arr(y.tags).map((g) => clip(g, 40).replace(/^#/, '')).filter(Boolean).slice(0, 15) };
  if (!title || !theme) return no(title, 'The episode needs a title and a theme.');
  const hit = [title, theme, yt.title, yt.description, ...yt.tags].map((s) => named(s, avoid)).find(Boolean);
  if (hit) return no(title, `It names ${hit}. Leave real workplaces, brands and his handle out and send it again.`);
  const good = [];
  for (const k of arr(x.sketches).slice(0, EPISODE.sketches)) {
    const c = clean(k || {}, avoid, [...t.scripts, ...good], EPISODE.words);
    t.checks.push({ title: clip(k && k.title, 100) || 'No title', ok: !c.why, why: c.why || '', script: '', day: today });
    if (c.why) no(k && k.title, c.why);
    else good.push(c.script);
  }
  if (good.length < EPISODE.least) return no(title, `An episode needs at least ${EPISODE.least} good sketches. Fix the others and send the whole episode again.`);
  const id = uid();
  const sketches = good.map((g) => ({ id: uid(), ...g, from: 'episode', dump: '', idea: '', day: today, status: 'ready', ep: id, wide: true, ...blank() }));
  t.scripts.push({ id, title, theme, lines: [], shots: [], twist: '', yt, from: 'episode', dump: '', idea: '', day: today, status: 'wait', long: true, wide: true, parts: sketches.map((s) => s.id), ...blank() }, ...sketches);
  out.added += 1 + sketches.length;
}

/** A run's work: { ideas: [{ title, gag, why, source }], scripts: [{ dump | idea | redo: id, title, lines, shots, twist, yt }], episode }. */
export function run(store, body, today, extra = [], room = {}) {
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
    // The same call sent twice (a network retry) adds nothing the second time.
    if (!old && t.scripts.some((s) => same(s.title) === same(x.title) && (dump ? s.dump === dump.id : true))) {
      no(x, 'A script with that title is already there.');
      continue;
    }
    const c = clean(x, avoid, t.scripts.filter((s) => s !== old), old && old.ep ? EPISODE.words : MIN_WORDS);
    const log = { title: clip(x.title, 100) || 'No title', ok: !c.why, why: c.why || '', script: '', day: today };
    t.checks.push(log);
    if (c.why) {
      no(x, c.why);
      continue;
    }
    if (old) {
      Object.assign(old, c.script, { status: 'ready', note: '', day: today, tries: 0, why: '' });
      log.script = old.id;
      out.redone++;
      continue;
    }
    const s = { id: uid(), ...c.script, from: dump ? 'dump' : 'scout', dump: dump ? dump.id : '', idea: dump ? '' : idea.id, day: today, status: 'ready', ...blank() };
    t.scripts.push(s);
    log.script = s.id;
    if (dump) dump.scripts.push(s.id);
    else {
      idea.script = s.id;
      t.scoutCount = (t.scoutDay === today ? t.scoutCount || 0 : 0) + 1;
      t.scoutDay = today;
    }
    out.added++;
  }
  if (b.episode && typeof b.episode === 'object') addEpisode(t, b.episode, today, avoid, room.big, out);
  t.lastRun = new Date().toISOString();
  trim(t);
  return out;
}

/** An episode that hasn't been posted yet: its sketches still matter. */
const living = (t, id) => t.scripts.some((s) => s.id === id && s.status !== 'posted');

/** Keep the record small: old finished things go first, and a waiting dump or an unmade script is never dropped. */
function trim(t) {
  const drop = (list, max, done) => {
    let over = list.length - max;
    return over > 0 ? list.filter((x) => !(over > 0 && done(x) && over--)) : list;
  };
  t.dumps = drop(t.dumps, KEEP.dumps, (d) => d.scripts.length > 0);
  t.past = [...t.past, ...t.ideas.slice(0, -KEEP.ideas).map((i) => i.title)].slice(-KEEP.titles);
  t.ideas = t.ideas.slice(-KEEP.ideas);
  t.scripts = drop(t.scripts, KEEP.scripts, (s) => (s.ep ? !living(t, s.ep) : s.status === 'posted'));
  t.checks = t.checks.slice(-KEEP.checks);
  t.nah = t.nah.slice(-KEEP.titles);
  t.tossed = t.tossed.slice(-KEEP.titles);
}

/** One change from the page: { op: 'dump', text } | { op: 'undump' | 'nah' | 'toss', id } | { op: 'redo', id, note } | { op: 'love', id, on }
 *  | { op: 'next' | 'retry', id } | { op: 'fix', id, note } | { op: 'save', id, on } | { op: 'posted', id, on, link }. */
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
  if (!['redo', 'love', 'next', 'retry', 'fix', 'save', 'posted', 'toss'].includes(b.op)) return { ok: false, error: 'Unknown change' };
  if (!s) return gone;
  const no = (error) => ({ ok: false, error });
  if (sending(s) && !['love', 'next'].includes(b.op)) return no(UPLOADING);
  if (b.op === 'redo') {
    if (s.status === 'making') return no('It’s being made right now.');
    if (s.long) return no('Toss the episode, or say what to fix once it’s made.');
    if (!['ready', 'redo', 'stuck'].includes(s.status)) return no('That one already has a video. Say what to fix on the Reviewer desk.');
    s.status = 'redo';
    s.note = clip(b.note, 500);
  } else if (b.op === 'love') s.love = b.on !== false;
  else if (b.op === 'next') {
    s.bump = Math.max(Date.now(), ...t.scripts.map((q) => (q.bump || 0) + 1));
  } else if (b.op === 'retry') {
    if (s.status !== 'stuck') return no('That one isn’t stuck.');
    Object.assign(s, { status: waiting(s), tries: 0, why: '' });
  } else if (b.op === 'fix') {
    if (!['review', 'made', 'fix'].includes(s.status)) return no('There’s no finished video for that one yet.');
    const note = clipLines(b.note, 1000);
    if (!note) return no('Say what to fix first.');
    Object.assign(s, { status: 'fix', fix: note, made: '', tries: 0, why: '', up: null });
  } else if (b.op === 'save') {
    if (s.status !== 'review' && s.status !== 'made') return no('There’s no finished video for that one yet.');
    s.status = b.on === false ? 'review' : 'made';
    s.made = b.on === false ? '' : today;
  } else if (b.op === 'posted') {
    if (s.status !== 'made' && s.status !== 'posted') return no('Save the video first.');
    s.status = b.on === false ? 'made' : 'posted';
    s.posted = b.on === false ? '' : today;
    s.link = b.on === false ? '' : url(b.link) || (s.up && s.up.link) || '';
    if (b.on === false) s.up = null;
  } else {
    const whole = t.scripts.find((x) => x.id === s.ep);
    if (whole) whole.parts = whole.parts.filter((id) => id !== s.id);
    const gone = [s, ...(s.long ? t.scripts.filter((x) => x.ep === s.id) : []), ...(whole && !whole.parts.length ? [whole] : [])];
    t.scripts = t.scripts.filter((x) => !gone.includes(x));
    t.tossed.push(...gone.map((x) => x.title));
    trim(t);
  }
  return { ok: true };
}

/* ---------- Posting to YouTube, on his tap (the upload itself is in youtube.mjs) ---------- */
const UPLOADING = 'It’s uploading to YouTube right now.';
const sending = (s) => !!s.up && s.up.state === 'sending';

/** He tapped Post: mark it uploading, if there's a finished video that isn't up yet. */
export function startPost(store, id, privacy, today) {
  const s = rec(store).scripts.find((x) => x.id === String(id || ''));
  const no = (error) => ({ ok: false, error });
  if (!s) return no('That one is gone. Reload the page.');
  if (privacy !== 'private' && privacy !== 'public') return no('Pick private or public.');
  if (sending(s)) return no(UPLOADING);
  if (s.status === 'posted' || (s.up && s.up.state === 'done')) return no('That one is already on YouTube.');
  if (s.status !== 'review' && s.status !== 'made') return no('There’s no finished video for that one yet.');
  Object.assign(s, { status: 'made', made: s.made || today, up: { state: 'sending', privacy, pct: 0, link: '', why: '' } });
  return { ok: true };
}

/** The upload ended: `r` is { video, privacy } or { error }. A public one is posted; a private one waits in Saved. */
export function endPost(store, id, r, today) {
  const s = rec(store).scripts.find((x) => x.id === id);
  if (!s) return;
  if (r.error) {
    s.up = { ...s.up, state: 'failed', why: clip(r.error, 300) };
    return;
  }
  const link = `https://www.youtube.com/watch?v=${encodeURIComponent(r.video)}`;
  s.up = { state: 'done', privacy: r.privacy, pct: 100, link, why: '' };
  if (r.privacy === 'public') Object.assign(s, { status: 'posted', posted: today, link });
}

/** What YouTube gets: the Writer's title, description and tags (as hashtags too), inside YouTube's limits. The page shows
 *  the same text to copy. */
export function forYouTube(s) {
  const y = s.yt || {};
  const ok = (x) => String(x || '').replace(/[<>]/g, '').replace(/ {2,}/g, ' ');
  const hash = [...new Set(arr(y.tags).map((g) => g.replace(/[^\p{L}\p{N}_]+/gu, '').toLowerCase()).filter(Boolean))].map((g) => '#' + g).join(' ');
  let room = 500; // YouTube counts every tag, its comma, and quotes around ones with spaces
  const tags = arr(y.tags).map((g) => clip(ok(g).replace(/,/g, ' '), 40)).filter((g) => g && (room -= g.length + 3) >= 0);
  let text = [ok(y.description).trim(), hash].filter(Boolean).join('\n\n');
  while (Buffer.byteLength(text) > 5000) text = text.slice(0, -50);
  return { title: clip(ok(y.title), 100) || clip(ok(s.title), 100), description: text, tags };
}

/* ---------- Producer and Editor: the run that makes the videos ---------- */
const nyDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now));

/** The status of one that's waiting for a run. */
const waiting = (s) => (s.fix ? 'fix' : s.long ? 'wait' : 'ready');

/** Back in line after a failed try, or parked after the last one. */
function backOff(s, why) {
  s.tries = (s.tries || 0) + 1;
  s.making = null;
  s.why = clip(why, 300);
  s.status = s.tries >= MAKE.tries ? 'stuck' : waiting(s);
}

/** The next video to make: his fixes first, then two Shorts a day, then the episode (a sketch at a time, then the join).
 *  Within each: ones he moved up, his own ideas, then the oldest. `full` means the disk has no room for another video; a
 *  fix still goes, since it takes the place of its own file. `big` means there's room for an episode. */
export function nextUp(store, now = Date.now(), { full: noRoom = false, big = false } = {}) {
  const t = rec(store);
  t.full = noRoom;
  for (const s of t.scripts) if (s.status === 'making' && now - Date.parse(s.making.beat) > MAKE.quietHours * 3600e3) backOff(s, 'The run making it stopped partway.');
  const taste = t.scripts.flatMap((s) => arr(s.fixes)).slice(-20).map((f) => f.note);
  const part = (id) => t.scripts.find((x) => x.id === id);
  const joinable = (x) => x.long && x.status === 'wait' && x.parts.every((id) => part(id)?.status === 'part');
  const sketch = (x) => x.ep && x.status === 'ready';
  t.tight = !big && t.scripts.some((x) => sketch(x) || (x.long && (x.status === 'fix' || joinable(x))));
  const none = (why) => ({ job: null, why, taste });
  if (t.scripts.some((s) => s.status === 'making')) return none('One is being made right now.');
  const first = (ok) => {
    const rank = (s) => [-(s.bump || 0), s.from === 'dump' ? 0 : 1, t.scripts.indexOf(s)];
    return t.scripts.filter(ok).sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    })[0];
  };
  let s = first((x) => x.status === 'fix' && (big || !(x.ep || x.long)));
  if (!s && noRoom) return none('The disk is full of videos he hasn’t posted yet.');
  if (!s) {
    const short = first((x) => x.status === 'ready' && !x.ep);
    const long = big ? first(joinable) || first(sketch) : undefined;
    const enough = t.scripts.filter((x) => x.born === nyDay(now)).length >= EPISODE.shorts;
    s = enough ? long || short : short || long;
  }
  if (!s) return none(t.tight ? 'The disk is too small for the episode.' : 'Nothing to make.');
  const state = { fix: s.fix || '', fixes: arr(s.fixes), cut: s.cut || 0, tries: s.tries || 0, why: s.why || '' };
  if (s.long) {
    const parts = s.parts.map((id) => part(id)).map((x) => ({ id: x.id, title: x.title, lines: x.lines, shots: x.shots, twist: x.twist, secs: x.secs, cut: x.cut }));
    return { job: { id: s.id, title: s.title, theme: s.theme, yt: s.yt, kind: 'join', long: true, wide: true, parts, ...state }, taste };
  }
  const whole = s.ep && part(s.ep);
  const episode = whole && { wide: true, episode: { title: whole.title, theme: whole.theme, n: whole.parts.indexOf(s.id) + 1, of: whole.parts.length } };
  return { job: { ...full(s), kind: s.fix ? 'fix' : 'new', ...episode, ...state }, taste };
}

const mine = (t, id, take) => t.scripts.find((s) => s.id === String(id || '') && s.status === 'making' && take && s.making.take === take);
const notYours = { ok: false, error: 'This run doesn’t have that video.' };

/** The run's side: { op: 'take', id } → { take }, { op: 'stage', id, take, step, pct }, { op: 'fail', id, take, why },
 *  and for an episode he wants changed, { op: 'reopen', id, take, parts: [sketch ids] }: film those again, then join. */
export function make(store, body, now = Date.now(), room = {}) {
  const t = rec(store);
  const b = body && typeof body === 'object' ? body : {};
  if (b.op === 'take') {
    const n = nextUp(store, now, room);
    const s = n.job && n.job.id === b.id && t.scripts.find((x) => x.id === b.id);
    if (!s) return { ok: false, error: n.why || 'That one isn’t next.' };
    const at = new Date(now).toISOString();
    s.making = { take: uid(), step: 'making', pct: 0, at, beat: at };
    s.status = 'making';
    return { ok: true, take: s.making.take };
  }
  const s = mine(t, b.id, b.take);
  if (!s) return notYours;
  if (b.op === 'stage') {
    if (b.step === 'making' || b.step === 'editing') s.making.step = b.step;
    if (Number.isFinite(b.pct)) s.making.pct = Math.max(0, Math.min(100, Math.round(b.pct)));
    s.making.beat = new Date(now).toISOString();
    return { ok: true };
  }
  if (b.op === 'reopen') {
    const again = arr(s.parts).filter((id) => arr(b.parts).includes(id)).map((id) => t.scripts.find((x) => x.id === id && x.status === 'part')).filter(Boolean);
    if (!s.fix || !again.length) return { ok: false, error: 'Name at least one of this episode’s sketches, for a fix he asked for.' };
    for (const x of again) Object.assign(x, { status: 'fix', fix: s.fix, tries: 0, why: '' });
    s.fixes = [...arr(s.fixes), { note: s.fix, day: nyDay(now), cut: s.cut || 0 }].slice(-20);
    Object.assign(s, { status: 'wait', fix: '', making: null, tries: 0, why: '' });
    return { ok: true };
  }
  if (b.op === 'fail') {
    backOff(s, b.why || 'It didn’t say why.');
    return { ok: true };
  }
  return { ok: false, error: 'Unknown change' };
}

export const canFinish = (store, id, take) => !!mine(rec(store), id, take);

/** The finished video is on the disk: Reviewer's turn. `done` is { secs, proof: [{ name, ok, note }] }. */
export function finish(store, id, take, done, now = Date.now()) {
  const s = mine(rec(store), id, take);
  if (!s) return notYours;
  if (s.fix) s.fixes = [...arr(s.fixes), { note: s.fix, day: nyDay(now), cut: s.cut || 0 }].slice(-20);
  const proof = arr(done && done.proof).filter((p) => p && p.name).slice(0, 12).map((p) => ({ name: clip(p.name, 60), ok: p.ok !== false, note: clip(p.note, 200) }));
  if (!s.ep && !s.long && !s.born) s.born = nyDay(now); // one of the day's two Shorts
  Object.assign(s, { status: s.ep ? 'part' : 'review', making: null, tries: 0, why: '', fix: '', done: new Date(now).toISOString(), cut: (s.cut || 0) + 1, secs: Math.max(0, Math.min(600, Math.round(Number(done && done.secs) || 0))), proof });
  return { ok: true, title: s.title, sketch: !!s.ep };
}

/** Whose files stay on the disk: everything not posted yet (an episode's sketches until the episode is), the last few
 *  posted Shorts and the last posted episode. `last` is 0 when the disk is tight. */
export function keep(store, last = MAKE.posted) {
  const t = rec(store);
  const posted = t.scripts.filter((s) => s.status === 'posted').sort((a, b) => (a.posted < b.posted ? -1 : a.posted > b.posted ? 1 : 0));
  const old = last ? [...posted.filter((s) => !s.long).slice(-last), ...posted.filter((s) => s.long).slice(-1)] : [];
  return [...t.scripts.filter((s) => s.status !== 'posted' && (!s.ep || living(t, s.ep))), ...old].map((s) => s.id);
}
