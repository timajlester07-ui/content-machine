/*
 * The content loop's rules: Scout → Writer → Reviewer → Producer → Editor with no taps.
 * Scheduled Claude runs do the research and writing (see the README's "Content loop"); everything
 * here is plain rules the server applies the moment data arrives. Every function works on the
 * `store` object passed in (the same object server.mjs saves as store.json) and changes it in place.
 * Dates are New York days, 'YYYY-MM-DD'.
 */
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import vm from 'node:vm';

const arr = (x) => (Array.isArray(x) ? x : []);
const clip = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const isDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
const uid = () => crypto.randomBytes(5).toString('hex');
const TZ = 'America/New_York';

/** 'YYYY-MM-DD' plus n days. */
export function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** The Monday of that day's week. */
const weekOf = (day) => addDays(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7));

/** The same standard shot list the Producer page uses when a post has none of its own. */
export const SHOTS = [
  'Hook: the first 2 seconds, bar loaded or face to camera',
  'The main set, side angle, whole body in frame',
  'Close-up of the cue you’re teaching',
  'On-screen text with the one point',
  'Ending: the takeaway, or a question for the comments',
];

/** Load Reviewer's shared rules (js/review-rules.js) in a sandbox. Returns (text, ctx) => result. */
export function loadRules(file = new URL('../js/review-rules.js', import.meta.url)) {
  const sb = { CM: {} };
  vm.runInNewContext(readFileSync(file, 'utf8'), sb, { filename: 'review-rules.js' });
  return sb.CM.reviewRules;
}

/** What Reviewer checks against: real lifts, sponsor brands, the never list, followers and the biggest video. */
export function reviewCtx(store, tiktok) {
  const views = arr(tiktok && tiktok.videos).map((v) => Number(v && v.views)).filter((n) => n > 0);
  return {
    nums: (store.reviewer && store.reviewer.nums) || {},
    brands: arr(store.deals && store.deals.deals).filter((d) => d && d.stage !== 'no' && d.brand).map((d) => d.brand),
    never: String((store.library && store.library.voice && store.library.voice.never) || ''),
    followers: (tiktok && tiktok.profile && Number(tiktok.profile.followers)) || null,
    topViews: views.length ? Math.max(...views) : null,
    sponsored: false,
  };
}

const scripts = (store) => (store.scripts && store.scripts.v === 1 ? arr(store.scripts.items) : []);
function producer(store) {
  if (!store.producer || store.producer.v !== 1) store.producer = { v: 1, target: 7, posts: [] };
  store.producer.posts = arr(store.producer.posts);
  return store.producer;
}

/**
 * Check drafts with Reviewer's rules. Clean ones are approved and go on Producer's calendar;
 * blocked ones go back to be rewritten, and after the third failed check they're stuck (they need you).
 */
export function settleScripts(store, rules, ctx, today, ids) {
  const want = ids ? new Set(ids) : null;
  const out = { approved: 0, fix: 0, stuck: 0 };
  for (const s of scripts(store)) {
    if (s.status !== 'draft' || s.held || (want && !want.has(s.id))) continue; // held: he moved it back to draft himself
    const r = rules([s.onScreen, s.say, s.caption].filter(Boolean).join('\n'), { ...ctx, sponsored: !!s.ad });
    s.review = { blockers: r.blockers, check: r.check, blanks: r.blanks, at: today };
    if (!r.blockers.length) {
      s.status = 'ok';
      s.okBy = 'auto';
      ensurePost(store, s, today);
      out.approved++;
    } else {
      s.tries = (Number(s.tries) || 0) + 1;
      s.status = s.tries >= 3 ? 'stuck' : 'fix';
      out[s.status]++;
    }
  }
  return out;
}

/** Put an approved script on Producer's calendar (or link the post already there). Null for undated or past ones. */
export function ensurePost(store, s, today) {
  if (!isDate(s.date) || s.date < today) return null;
  const pr = producer(store);
  const low = (x) => String(x || '').toLowerCase();
  let p = pr.posts.find((x) => s.postId && x.id === s.postId) || pr.posts.find((x) => x.date === s.date && low(x.title) === low(s.title));
  if (!p) {
    const linked = new Set(scripts(store).filter((x) => x.id !== s.id && x.postId).map((x) => x.postId));
    p = pr.posts.find((x) => x.date === s.date && !x.posted && !linked.has(x.id) && (!x.script || x.script === s.id));
  }
  if (!p) {
    const shots = arr(s.shots).length ? arr(s.shots) : SHOTS;
    p = { id: uid(), date: s.date, title: clip(s.title, 120), idea: '', shots: shots.slice(0, 10).map((t) => ({ t: clip(t, 200), done: false })), posted: false, postedBy: '' };
    pr.posts.push(p);
  }
  p.script = s.id;
  s.postId = p.id;
  return p;
}

/**
 * Days that still need a script: tomorrow through `horizon` days out, without a planned post or a
 * script that holds the day (approved, waiting or being rewritten; a stuck one gives its day back),
 * and no more days a week than Producer's weekly target.
 */
export function openDays(store, today, horizon = 14) {
  const pr = store.producer && store.producer.v === 1 ? store.producer : { target: 7, posts: [] };
  const target = Math.min(14, Math.max(1, Number(pr.target) || 7));
  const taken = new Set(arr(pr.posts).map((p) => p.date));
  for (const s of scripts(store)) if (['ok', 'draft', 'fix'].includes(s.status) && isDate(s.date)) taken.add(s.date);
  const inWeek = (w) => [...taken].filter((d) => weekOf(d) === w).length;
  const out = [];
  for (let i = 1; i <= horizon; i++) {
    const d = addDays(today, i);
    if (taken.has(d) || inWeek(weekOf(d)) >= target) continue;
    taken.add(d);
    out.push(d);
  }
  return out;
}

/** The Producer page's changes, done here so a page left open can't save over posts the server added. */
export function producerOp(store, body, today) {
  const pr = producer(store);
  const b = body || {};
  const find = () => pr.posts.find((p) => p.id === String(b.id || ''));
  const gone = { ok: false, error: 'That post is gone. Reload the page.' };
  switch (b.op) {
    case 'add': {
      const title = clip(b.title, 120);
      if (!isDate(b.date) || !title) return { ok: false, error: 'Pick an idea or type one, and a day.' };
      const shots = arr(b.shots).length ? arr(b.shots) : SHOTS;
      // The page shows the post before this answers, so keep the page's id when it's usable and free.
      const want = String(b.id || '');
      const id = /^[A-Za-z0-9_-]{4,40}$/.test(want) && !pr.posts.some((p) => p.id === want) ? want : uid();
      const p = { id, date: b.date, title, idea: clip(b.idea, 40), shots: shots.slice(0, 10).map((t) => ({ t: clip(t, 200), done: false })), posted: false, postedBy: '' };
      pr.posts.push(p);
      return { ok: true, id: p.id };
    }
    case 'posted': {
      const p = find();
      if (!p) return gone;
      p.posted = b.on !== false;
      p.postedOn = p.posted ? today : '';
      p.postedBy = p.posted ? 'you' : '';
      return { ok: true };
    }
    case 'shot': {
      const p = find();
      const s = p && arr(p.shots)[Number(b.n)];
      if (!s) return gone;
      s.done = typeof b.done === 'boolean' ? b.done : !s.done;
      return { ok: true };
    }
    case 'move': {
      const p = find();
      if (!p) return gone;
      if (!isDate(b.date)) return { ok: false, error: 'Pick a day.' };
      p.date = b.date;
      return { ok: true };
    }
    case 'del': {
      const p = find();
      if (!p) return gone;
      pr.posts.splice(pr.posts.indexOf(p), 1);
      return { ok: true };
    }
    case 'target':
      pr.target = Math.min(14, Math.max(1, parseInt(b.n, 10) || 1));
      return { ok: true };
    default:
      return { ok: false, error: 'Unknown change.' };
  }
}

/** The TikTok video count went up: mark that many of the oldest unposted posts from yesterday or today as posted. */
export function markPosted(store, prev, next, today, yesterday) {
  if (typeof prev !== 'number' || typeof next !== 'number' || !(next > prev)) return 0;
  const pr = producer(store);
  const due = pr.posts.filter((p) => !p.posted && (p.date === today || p.date === yesterday)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const marked = due.slice(0, next - prev);
  for (const p of marked) Object.assign(p, { posted: true, postedOn: today, postedBy: 'auto' });
  return marked.length;
}

function lessons(store) {
  if (!store.lessons || store.lessons.v !== 1) store.lessons = { v: 1, items: [], dropped: [] };
  store.lessons.items = arr(store.lessons.items);
  store.lessons.dropped = arr(store.lessons.dropped);
  return store.lessons;
}
/** What the nightly run learned. Applied at once (the owner asked for no taps); dropped ones never come back. */
export function addLessons(store, list, today) {
  const L = lessons(store);
  const norm = (t) => String(t || '').trim().toLowerCase();
  const have = new Set([...L.items, ...L.dropped].map((x) => norm(x.text)));
  let added = 0;
  let skipped = 0;
  for (const x of arr(list).slice(0, 3)) {
    const text = clip(x && x.text, 300);
    if (!text || have.has(norm(text))) {
      skipped++;
      continue;
    }
    have.add(norm(text));
    L.items.push({ id: uid(), text, evidence: clip(x.evidence, 300), date: today, by: 'auto' });
    added++;
  }
  L.items = L.items.slice(-200);
  return { added, skipped };
}
export function dropLesson(store, id) {
  const L = lessons(store);
  const x = L.items.find((i) => i.id === id);
  if (!x) return false;
  L.items.splice(L.items.indexOf(x), 1);
  L.dropped = [...L.dropped, { text: x.text, date: new Date().toISOString().slice(0, 10) }].slice(-200);
  return true;
}

const nyHour = (d) => Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(d));
const nyLabel = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(d);

/** Watchdog's line when the loop hasn't written for 7 hours between 7 AM and 11 PM New York, else null. */
export function loopStale(store, now = new Date()) {
  const L = store.loop || {};
  const ref = Date.parse(L.lastRun || L.since || '');
  if (!isFinite(ref)) return null;
  const h = nyHour(now);
  if (h < 7 || h >= 23 || now - ref < 7 * 3600e3) return null;
  return L.lastRun ? `Content loop hasn’t run since ${nyLabel(new Date(ref))}` : `Content loop hasn’t run since the server started (${nyLabel(new Date(ref))})`;
}

/**
 * The 8 AM phone message: today's post, what changed since yesterday, then Wallet's money lines and Career's line.
 * With nothing from the content side it is titled "Money today", "Career today" or, with both, "Today";
 * null when there's nothing at all.
 */
export function digest(store, today, now = new Date(), money = [], career = []) {
  const lines0 = (x) => arr(x).filter((y) => typeof y === 'string' && y);
  const extra = [...lines0(money), ...lines0(career)];
  const hasMoney = lines0(money).length > 0;
  const hasCareer = lines0(career).length > 0;
  const yesterday = addDays(today, -1);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const posts = arr(store.producer && store.producer.posts).filter((p) => p.date === today && !p.posted);
  const ideas = arr(store.scout && store.scout.ideas).filter((i) => String(i.added || '') >= yesterday).length;
  const approved = scripts(store).filter((s) => s.status === 'ok' && s.okBy === 'auto' && String(s.written || '') >= yesterday).length;
  const stuck = scripts(store).filter((s) => s.status === 'stuck').length;
  const stale = loopStale(store, now);
  if (!posts.length && !ideas && !approved && !stuck && !stale) return extra.length ? { title: hasMoney && hasCareer ? 'Today' : hasMoney ? 'Money today' : 'Career today', message: extra.join('\n') } : null;
  const lines = [];
  for (const p of posts) {
    const n = arr(p.shots).length;
    const left = arr(p.shots).filter((s) => !s.done).length;
    if (n) lines.push(left ? `${left} of ${n} shots left to film${posts.length > 1 ? ` (${clip(p.title, 40)})` : ''}` : `All shots filmed${posts.length > 1 ? ` (${clip(p.title, 40)})` : ''}. Post it in TikTok Studio.`);
  }
  if (ideas) lines.push(`${plural(ideas, 'new idea')} in Scout`);
  if (approved) lines.push(`${plural(approved, 'script')} approved and on the calendar`);
  if (stuck) lines.push(`${plural(stuck, 'script')} need${stuck === 1 ? 's' : ''} you in Writer`);
  if (stale) lines.push(stale);
  lines.push(...extra);
  const title = posts.length ? clip(`Today: ${posts.map((p) => p.title).join(' + ')}`, 120) : 'No post planned today';
  return { title, message: lines.join('\n') };
}
