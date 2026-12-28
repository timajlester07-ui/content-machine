// Jarvis server: serves the app and gives it what a browser page can't do on its own.
//   - Saves your data (ideas, settings) in data/store.json so every device shares it.
//   - Pulls live TikTok stats from your public profile, and per-video stats from TikTok's
//     official API once you connect it.
//   - Answers open questions to Jarvis with Claude, using your Anthropic API key.
//
// Run: npm start   (then open http://localhost:3000)
// Settings live in a .env file next to package.json. See .env.example.

import './env.mjs'; // must stay first: loads .env before the bots read their settings
import http from 'node:http';
import { readFile, writeFile, mkdir, stat, rename } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createTrader } from './trader.mjs';
import { createCopyBot } from './copybot.mjs';
import { createPaBot } from './pabot.mjs';
import { createFxCalls } from './fxcalls.mjs';
import * as Loop from './content.mjs';
import * as Tube from './tube.mjs';
import { tubeFiles, SIZE as TUBE_SIZE } from './tubefiles.mjs';
import { createYouTube } from './youtube.mjs';
import { loadMoney } from './money.mjs';
import { loadCareer, resumeHtml, applyHtml } from './career.mjs';
import { createLinked } from './linked.mjs';
import { loadFood, photoBytes, photoStore } from './food.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// DATA_DIR lets a cloud host keep the records on a disk that survives redeploys (e.g. /data).
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const HANDLE = process.env.TIKTOK_HANDLE || 'timajlester';
const PASSCODE = process.env.JARVIS_PASSCODE || '';
const TIKTOK_KEY = process.env.TIKTOK_CLIENT_KEY || '';
const TIKTOK_SECRET = process.env.TIKTOK_CLIENT_SECRET || '';
const MODEL = process.env.JARVIS_MODEL || 'claude-opus-5-5';
const LOCAL_ONLY = HOST === '127.0.0.1' || HOST === 'localhost';

if (!LOCAL_ONLY && !PASSCODE) {
  console.error('Refusing to listen on the network without JARVIS_PASSCODE set in .env (your data and Claude usage would be open to anyone on the network).');
  process.exit(1);
}

// ---- JSON files ----
await mkdir(DATA, { recursive: true });
async function readJSON(name, fallback) {
  try {
    return JSON.parse(await readFile(path.join(DATA, name), 'utf8'));
  } catch {
    return fallback;
  }
}
// Set while an import replaces the records, so a bot's next save can't overwrite them before the restart.
let frozen = false;
async function writeJSON(name, value) {
  if (frozen) return;
  return saveFile(name, value);
}
// Saves of the same file run one after another. Two at once (say, Scout and Writer saving
// together) used to share one .tmp file: the second rename failed and returned a 500.
const saving = new Map();
function saveFile(name, value) {
  const file = path.join(DATA, name);
  const text = JSON.stringify(value, null, 2);
  const run = (saving.get(file) || Promise.resolve())
    .catch(() => {})
    .then(async () => {
      await writeFile(file + '.tmp', text);
      await rename(file + '.tmp', file);
    });
  saving.set(file, run);
  return run;
}
let store = await readJSON('store.json', {});
// Wallet's rules (js/money-rules.js, shared with the page). The record is brought to the current version
// at startup; old data is kept.
const Money = loadMoney();
store.wallet = Money.migrate(store.wallet);
const walletId = () => crypto.randomBytes(5).toString('hex');
// Career's rules (js/career-rules.js, shared with the page), loaded and migrated the same way.
const Career = loadCareer();
store.career = Career.migrate(store.career);
// Coach's food log (js/food-rules.js, shared with the page). Photos are files in DATA/food; meals older than 30 days go.
const Food = loadFood();
const photos = photoStore(DATA);
const cartoons = tubeFiles(DATA);
store.food = Food.migrate(store.food);
await photos.remove(Food.tidy(store.food, new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())));

// ---- Email inbox: what the daily email check found, for Wallet, Sales or Deals ----
// A scheduled job reads your email (read-only) and posts what it found here. Wallet findings (purchases,
// bill payments, new or changed bills, cancellations, payouts, savings rates) apply themselves to Wallet
// at once, each kept 30 days with an Undo; a payment for a bill Wallet doesn't know waits for you. To-dos,
// notes, sales, questions and brands wait for your tap, as before.
// The scheduled jobs use their own token (INBOX_TOKEN). It opens GET and POST /api/inbox, GET /api/brief
// (a read-only summary for writing next week's scripts), POST /api/scout (adds ideas and notes to
// Scout, never removes anything), POST /api/scripts (adds or fills in Writer's scripts, never
// changes one you approved or edited, never deletes), GET /api/tube/brief and POST /api/tube/run (the
// YouTube floor: adds ideas and scripts, rewrites only ones you sent back), POST /api/lessons (adds what the content loop
// learned, never removes anything) and GET /api/fx/week (the PO Bot's weekly results for the Friday
// phone report, read-only), and nothing else.
const INBOX_TOKEN = process.env.INBOX_TOKEN || '';
// sale, question and brand show up in Sales and Deals instead of Wallet.
// applied, interview, rejected and offer are job emails: they move Career's tracker by themselves, with Undo.
const CAREER_KINDS = Career.EMAIL_KINDS;
const INBOX_KINDS = ['bill', 'sub', 'cancel', 'paid', 'change', 'todo', 'note', 'sale', 'question', 'brand', 'spend', 'income', 'apy', 'rates', ...CAREER_KINDS];
// The kinds that change Wallet by themselves (through Money.applyEmail). The token can't undo or change Wallet otherwise.
const WALLET_KINDS = ['spend', 'income', 'paid', 'change', 'bill', 'sub', 'cancel', 'apy', 'rates'];
const MONTH = 30 * 864e5;
const TOPICS = ['download', 'refund', 'howto', 'other'];
let inbox = await readJSON('inbox.json', { v: 1, items: [], keys: [], lastRun: null });

// ---- Link page taps: your public link-in-bio page (the links/ service) counts visits and taps ----
// and sends the totals here with its own key (LINKS_KEY), which opens POST /api/taps and nothing else.
// Saved in the store under 'taps': { v: 1, days: { 'YYYY-MM-DD': { view, raw, playbook, tiktok } } }.
const LINKS_KEY = process.env.LINKS_KEY || '';
const TAP_NAMES = ['view', 'raw', 'playbook', 'tiktok'];
function bearerIs(req, secret) {
  if (secret.length < 24) return false;
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i);
  if (!m) return false;
  const hash = (x) => crypto.createHash('sha256').update(x).digest();
  return crypto.timingSafeEqual(hash(m[1]), hash(secret));
}
async function tapsAdd(body) {
  const t = store.taps && store.taps.v === 1 && store.taps.days && typeof store.taps.days === 'object' ? store.taps : { v: 1, days: {} };
  let added = 0;
  for (const [day, counts] of Object.entries((body && body.days) || {}).slice(0, 10)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !counts || typeof counts !== 'object') continue;
    const row = (t.days[day] = t.days[day] || {});
    for (const k of TAP_NAMES) {
      const n = Math.floor(Number(counts[k]));
      if (n > 0 && n <= 100000) {
        row[k] = (row[k] || 0) + n;
        added += n;
      }
    }
  }
  const keep = Object.keys(t.days).sort().slice(-180);
  t.days = Object.fromEntries(keep.map((k) => [k, t.days[k]]));
  store.taps = t;
  if (added) await writeJSON('store.json', store);
  return { ok: true, added };
}

function inboxAuthed(req) {
  if (INBOX_TOKEN.length < 24) return false;
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i);
  if (!m) return false;
  const hash = (x) => crypto.createHash('sha256').update(x).digest();
  return crypto.timingSafeEqual(hash(m[1]), hash(INBOX_TOKEN));
}

const clip = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const isDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
/** One finding from the email job, checked and trimmed. Returns null if it is incomplete. */
function cleanInboxItem(x) {
  if (!x || typeof x !== 'object' || !INBOX_KINDS.includes(x.kind)) return null;
  const it = { id: crypto.randomBytes(5).toString('hex'), kind: x.kind, title: clip(x.title, 140), status: 'new', added: new Date().toISOString() };
  if (!it.title) return null;
  const wallet = WALLET_KINDS.includes(it.kind);
  // No card or account numbers in Wallet: every run of 4 or more digits goes from names and notes.
  const noDigits = (v) => (wallet ? String(v ?? '').replace(/\d{4,}/g, ' ') : v);
  const name = clip(noDigits(x.name), it.kind === 'spend' || it.kind === 'income' || CAREER_KINDS.includes(it.kind) ? 80 : 40);
  if (name) it.name = name;
  const amount = Number(x.amount);
  if (isFinite(amount) && amount > 0 && amount < 100000) it.amount = Math.round(amount * 100) / 100;
  const day = parseInt(x.day, 10);
  if (day >= 1 && day <= 31) it.day = day;
  if (isDate(x.date)) it.date = x.date;
  if (/^\d{4}-\d{2}$/.test(String(x.month || ''))) it.month = x.month;
  if (/^[a-z0-9]{1,20}$/i.test(String(x.billId || ''))) it.billId = x.billId;
  const note = clip(noDigits(x.note), 300);
  if (note) it.note = note;
  if (wallet) {
    if (Money.CATS.includes(x.cat)) it.cat = x.cat;
    if (/^[a-z0-9_-]{1,24}$/i.test(String(x.source || ''))) it.source = x.source;
    const trip = clip(x.trip, 40);
    if (trip) it.trip = trip;
    if (x.varies === true) it.varies = true;
  }
  const email = { from: clip(x.from, 80), subject: clip(x.subject, 140), date: isDate(x.emailDate) ? x.emailDate : '' };
  if (email.from || email.subject) it.email = email;
  const fee = Number(x.fee);
  if (it.kind === 'sale' && isFinite(fee) && fee > 0 && fee < 10000) it.fee = Math.round(fee * 100) / 100;
  if (it.kind === 'question') it.topic = TOPICS.includes(x.topic) ? x.topic : 'other';
  if (it.kind === 'sale' && !it.amount) return null;
  if (CAREER_KINDS.includes(it.kind) && !it.name) return null; // a job email has to name the company
  if (it.kind === 'brand' && !it.name) return null;
  if ((it.kind === 'bill' || it.kind === 'sub') && !(it.name && it.amount)) return null;
  if (['cancel', 'paid', 'change'].includes(it.kind) && !(it.name || it.billId)) return null;
  if (it.kind === 'change' && !it.amount) return null;
  if (it.kind === 'spend' && !it.amount) return null;
  if ((it.kind === 'apy' || it.kind === 'rates') && !(it.amount < 20)) return null;
  return it;
}

/** Wallet findings applied by themselves (or undone) in the last 30 days, newest first, without their undo data. */
function loggedItems() {
  const cut = new Date(Date.now() - MONTH).toISOString();
  return inbox.items
    .filter((i) => (i.status === 'auto' || i.status === 'undone') && (i.resolved || '') > cut)
    .sort((a, b) => (a.resolved < b.resolved ? 1 : a.resolved > b.resolved ? -1 : 0))
    .map(({ undo, ...rest }) => rest);
}
/** Handled items are kept 30 days, then dropped (their keys stay, so they don't come back). */
function trimInbox() {
  const cut = new Date(Date.now() - MONTH).toISOString();
  inbox.items = inbox.items.filter((i) => i.status === 'new' || (i.resolved || '') > cut);
}

/** What the email job needs to avoid repeats: waiting and logged items, your bills, trips, set-aside sources, open to-dos and the brands already in Deals. */
function inboxView() {
  const wal = store.wallet;
  const w = arr(wal.bills);
  const pl = store.planner && Array.isArray(store.planner.todos) ? store.planner.todos : [];
  const sav = (wal.accounts && wal.accounts.savings) || {};
  return {
    items: inbox.items.filter((i) => i.status === 'new'),
    logged: loggedItems(),
    lastRun: inbox.lastRun,
    bills: w.map((b) => ({ id: b.id, name: b.name, amount: b.amount, day: b.day, kind: b.kind, varies: !!b.varies, payLater: !!b.payLater, paid: Object.keys(b.paid || {}).sort().slice(-3) })),
    trips: arr(wal.trips).map((t) => ({ name: t.name, date: t.date })),
    sources: arr(wal.sources).map((x) => ({ id: x.id, name: x.name })),
    savingsApy: sav.apy ?? null,
    rateCheckAt: (sav.rateCheck && sav.rateCheck.at) || '',
    todos: pl.filter((t) => !t.done).map((t) => ({ title: t.title, date: t.date || '' })),
    brands: (store.deals && Array.isArray(store.deals.deals) ? store.deals.deals : []).map((d) => ({ brand: d.brand, stage: d.stage })),
  };
}

async function inboxAdd(body, by) {
  const list = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
  const keys = new Set(inbox.keys);
  const waiting = inbox.items.filter((i) => i.status === 'new');
  const same = (a, b) => a.kind === b.kind && (a.name || a.title).toLowerCase() === (b.name || b.title).toLowerCase() && (a.date || '') === (b.date || '');
  let added = 0;
  let skipped = 0;
  let logged = 0;
  let touched = false;
  const now = new Date().toISOString();
  const today = nyDay();
  for (const x of list) {
    const it = cleanInboxItem(x);
    const key = clip(x && x.key, 120);
    // Job emails move Career's tracker by themselves. A repeat is skipped; one for a job the tracker
    // doesn't have (and that isn't an application) waits for him like any other item.
    if (it && CAREER_KINDS.includes(it.kind) && !(key && keys.has(key))) {
      const r = Career.applyEmail(store.career, it, today, walletId);
      if (r.ok || r.reason === 'dupe') {
        if (key) {
          it.key = key;
          keys.add(key);
        }
        if (r.ok) {
          Object.assign(it, { status: 'auto', undo: r.undo, resolved: now });
          inbox.items.push(it);
          logged++;
        } else skipped++;
        continue;
      }
    }
    // Wallet findings apply themselves. A repeat (same email key, or the same purchase already logged) is skipped;
    // a payment for a bill Wallet doesn't know waits for him like any other item.
    if (it && WALLET_KINDS.includes(it.kind) && !(key && keys.has(key))) {
      const r = Money.applyEmail(store.wallet, it, today, walletId);
      if (r.changed) touched = true; // a repeat of a bank CSV row marks that row
      if (r.ok || r.reason !== 'nobill') {
        if (key) {
          it.key = key;
          keys.add(key);
        }
        if (r.ok) {
          Object.assign(it, { status: 'auto', undo: r.undo, resolved: now });
          inbox.items.push(it);
          logged++;
        } else skipped++;
        continue;
      }
    }
    // Two sales or two questions on the same day are usually different emails, so those match by email key only.
    const loose = !key || !['sale', 'question'].includes(it && it.kind);
    if (!it || (key && keys.has(key)) || (loose && waiting.some((w) => same(w, it))) || waiting.length >= 100) {
      skipped++;
      continue;
    }
    if (key) {
      it.key = key;
      keys.add(key);
    }
    inbox.items.push(it);
    waiting.push(it);
    added++;
  }
  inbox.keys = [...keys].slice(-1000);
  inbox.lastRun = { at: now, added, logged, by, summary: clip(body.summary, 300) };
  trimInbox();
  if (logged || touched) await writeJSON('store.json', store);
  await writeJSON('inbox.json', inbox);
  return { ok: true, added, skipped, logged };
}

// ---- Weekly content run: what it reads, and how it hands ideas to Scout ----
const nyDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);
const arr = (x) => (Array.isArray(x) ? x : []);

/** A read-only summary of what the weekly run needs to write next week's scripts. No money, school or bot data. */
async function brief() {
  const s = store;
  const today = nyDay();
  const lib = s.library || {};
  const t = tiktokCache.body || (await readJSON('tiktok.json', { history: SEED_HISTORY, videos: [] }));
  const hist = arr(t.history);
  const prof = t.profile || hist[hist.length - 1] || {}; // the last saved numbers if TikTok can't be reached
  const top = arr(t.videos).slice().sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
  const pr = s.producer || {};
  const since = nyDay(new Date(Date.now() - 14 * 864e5)); // the last two weeks and anything planned ahead
  const lessons = arr(s.lessons && s.lessons.items);
  return {
    today,
    goal: clip(lib.voice && lib.voice.goal, 300),
    voice: lib.voice || {},
    // What the content loop learned comes first, then his own notes.
    remembered: [...lessons.slice(-20).reverse().map((n) => ({ kind: 'lesson', text: n.text, date: n.date })), ...arr(lib.notes).slice(-40).map((n) => ({ kind: n.kind, text: n.text, date: n.date }))],
    numbers: (s.reviewer && s.reviewer.nums) || {},
    tiktok: { followers: prof.followers ?? null, likes: prof.likes ?? null, asOf: prof.date || (prof.fetchedAt || '').slice(0, 10) || null, topVideos: top.map((v) => ({ title: v.title, views: v.views })) },
    postingTarget: pr.target || null,
    posts: arr(pr.posts).filter((p) => String(p.date) >= since).map((p) => ({ date: p.date, title: p.title, posted: !!p.posted })),
    writerIdeas: arr(s.content && s.content.items).slice(-60).map((i) => ({ title: i.title, stage: ['idea', 'filming', 'edited', 'posted'][i.stage] || 'idea' })),
    scoutIdeas: arr(s.scout && s.scout.ideas).map((i) => ({ id: i.id, title: i.title, hook: i.hook, why: i.why, rank: i.rank, source: i.source, added: i.added, scripted: !!i.scripted, inWriter: !!i.sent })),
    scoutArchive: arr(s.scout && s.scout.archive).slice(-200).map((i) => i.title), // never suggest these again
    rejected: arr(s.scripts && s.scripts.rejected).map((r) => r.title), // scripts he deleted: don't bring them back
    products: arr(s.maker && s.maker.products).map((p) => ({ name: p.name, status: p.status, price: p.price })),
    sponsors: arr(s.deals && s.deals.deals).filter((d) => ['signed', 'posted', 'paid'].includes(d.stage)).map((d) => ({ brand: d.brand, what: d.what, stage: d.stage, due: d.due, code: d.code })),
    // Scripts he asked Writer for (write these and send them back with `for` set to the id), and the ones already written.
    scriptRequests: scriptItems().filter((i) => i.status === 'asked').map((i) => ({ id: i.id, title: i.title, ask: i.ask, date: i.date, hook: i.ideaId ? ideaHook(i.ideaId) : '' })),
    scripts: scriptItems().filter((i) => i.status !== 'asked').map((i) => ({ title: i.title, date: i.date, status: i.status, approved: i.status === 'ok' })),
    // The content loop: days that still need a script, and scripts Reviewer sent back to be rewritten (send each with `for`).
    openDays: Loop.openDays(s, today),
    toFix: scriptItems().filter((i) => i.status === 'fix').map((i) => ({ id: i.id, title: i.title, date: i.date, tries: i.tries || 0, blockers: (i.review && i.review.blockers) || [], onScreen: i.onScreen, say: i.say, caption: i.caption, shots: i.shots })),
    learn: learnBlock(s, hist, today),
  };
}

/** What the nightly lessons step reads: posts that went out and how the numbers moved, his edits, and lessons he undid. */
function learnBlock(s, hist, today) {
  const since = nyDay(new Date(Date.now() - 14 * 864e5));
  const at = (day, after) => {
    const rows = hist.filter((h) => (after ? h.date > day && h.date <= Loop.addDays(day, 2) : h.date < day));
    return rows.length ? rows[rows.length - 1] : null;
  };
  const posted = arr(s.producer && s.producer.posts)
    .filter((p) => p.posted && String(p.postedOn || p.date) >= since)
    .map((p) => {
      const on = p.postedOn || p.date;
      const a = at(on, false);
      const b = at(on, true);
      return { date: p.date, title: p.title, postedOn: on, postedBy: p.postedBy || 'you', followers: { before: a ? a.followers : null, after: b ? b.followers : null }, likes: { before: a ? a.likes : null, after: b ? b.likes : null } };
    });
  const edited = scriptItems()
    .filter((i) => i.draft0 && String(i.edited || '') >= since)
    .slice(-10)
    .map((i) => ({ title: i.title, before: { onScreen: i.draft0.onScreen, say: clipLines(i.draft0.say, 1500), caption: i.draft0.caption }, after: { onScreen: i.onScreen, say: clipLines(i.say, 1500), caption: i.caption } }));
  return { posted, edited, dropped: arr(s.lessons && s.lessons.dropped).slice(-50).map((d) => d.text) };
}

// ---- Writer's full scripts ----
// Saved under 'scripts': { v: 1, items: [{ id, title, date, postId, ideaId, scoutId, status, ask, onScreen, say, shots, caption, notes,
//   length, ad, by, asked, written, edited, draft0, review, tries, okBy, held }], rejected: [{ title, scoutId, date }] }.
// status: 'asked' (he asked for it, not written yet), 'draft' (written, not checked yet), 'ok' (approved: by Reviewer
// when okBy is 'auto', by him when 'you'), 'fix' (Reviewer sent it back to be rewritten), 'stuck' (failed 3 checks; needs him).
// The content loop's runs send scripts here with the job token; each one is checked at once (server/content.mjs).
// The page changes them here too (never with a whole-key PUT), so a page left open can't wipe scripts a run added.
const scriptItems = () => (store.scripts && store.scripts.v === 1 ? arr(store.scripts.items) : []);
const ideaHook = (id) => clip((arr(store.content && store.content.items).find((i) => i.id === id) || {}).hook, 200);
/** Like clip, but keeps line breaks (a spoken script reads better in short lines). */
const clipLines = (x, n) => String(x ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const clipList = (x, max, n) => arr(x).slice(0, max).map((s) => clip(s, n)).filter(Boolean);
function scriptBody(x) {
  return { onScreen: clip(x.onScreen, 200), say: clipLines(x.say, 3000), shots: clipList(x.shots, 8, 200), caption: clip(x.caption, 600), notes: clipList(x.notes, 8, 300), length: clip(x.length, 20), ad: x.ad === true };
}
const rules = Loop.loadRules();
const reviewNow = () => Loop.reviewCtx(store, tiktokCache.body || tiktokSaved);

async function scriptsPost(body, job) {
  const items = scriptItems();
  const rejected = arr(store.scripts && store.scripts.rejected);
  const today = nyDay();
  const rid = () => crypto.randomBytes(6).toString('base64url').slice(0, 7);
  const find = (id) => items.find((i) => i.id === id);
  const scoutIdeas = arr(store.scout && store.scout.ideas);
  const touched = [];
  let added = 0;
  let updated = 0;
  let filled = 0;
  let skipped = 0;
  let err = '';
  let review;

  for (const x of arr(body.scripts).slice(0, 14)) {
    const title = clip(x && x.title, 140);
    const b = x ? scriptBody(x) : null;
    if (!title || !b || !b.say) {
      skipped++;
      continue;
    }
    const date = isDate(x.date) ? x.date : '';
    const postId = clip(x.postId, 20);
    const scoutId = clip(x.scoutId, 20);
    const asked = x.for ? find(clip(x.for, 20)) : null;
    const same = asked || items.find((i) => i.status !== 'asked' && ((postId && i.postId === postId) || (i.title.toLowerCase() === title.toLowerCase() && i.date === date)));
    if (same && same.status !== 'asked' && (same.status === 'ok' || same.edited || same.held)) {
      skipped++; // never write over one that's approved, or that he changed or held back
      continue;
    }
    if (same) {
      Object.assign(same, b, { title, status: 'draft', written: today, by: job ? 'claude' : 'you' });
      if (date) same.date = date;
      if (postId) same.postId = postId;
      if (scoutId) same.scoutId = scoutId;
      touched.push(same.id);
      asked ? filled++ : updated++;
    } else {
      const it = { id: rid(), title, date, postId, ideaId: clip(x.ideaId, 20), scoutId, status: 'draft', ask: '', ...b, by: job ? 'claude' : 'you', asked: '', written: today, edited: '', tries: 0 };
      items.push(it);
      touched.push(it.id);
      added++;
    }
    const idea = scoutId && scoutIdeas.find((i) => i.id === scoutId);
    if (idea && !idea.scripted) idea.scripted = touched[touched.length - 1]; // the script written from it ('sent' is the page's Writer-pipeline link)
  }
  if (touched.length) {
    store.scripts = { v: 1, items, rejected };
    review = Loop.settleScripts(store, rules, reviewNow(), today, touched);
  }

  // The page's own changes. The job token can only add and fill scripts.
  const op = !job && body.op;
  const it = op && body.id ? find(clip(body.id, 20)) : null;
  if (op === 'ask') {
    const title = clip(body.title, 140);
    const ideaId = clip(body.ideaId, 20);
    const dupe = items.find((i) => (ideaId && i.ideaId === ideaId) || i.title.toLowerCase() === title.toLowerCase());
    if (!title) err = 'Say what the video is about.';
    else if (dupe) err = dupe.status === 'asked' ? 'Already asked for.' : 'There’s already a script for that.';
    else if (items.filter((i) => i.status === 'asked').length >= 10) err = 'Ten are already waiting. Give the script run a few hours.';
    else {
      items.push({ id: rid(), title, date: isDate(body.date) ? body.date : '', postId: '', ideaId, status: 'asked', ask: clip(body.ask, 300), onScreen: '', say: '', shots: [], caption: '', notes: [], length: '', ad: false, by: '', asked: today, written: '', edited: '' });
      added++;
    }
  } else if (op === 'ok' && it && it.status !== 'asked') {
    if (body.on === false) {
      it.status = 'draft';
      it.held = true; // he took it back: the loop won't approve it again by itself
      it.okBy = '';
    } else {
      it.status = 'ok';
      it.okBy = 'you';
      it.held = false;
      if (body.postId) it.postId = clip(body.postId, 20);
      store.scripts = { v: 1, items, rejected };
      Loop.ensurePost(store, it, today);
    }
  } else if (op === 'edit' && it && it.status !== 'asked') {
    if (!it.draft0) it.draft0 = { onScreen: it.onScreen, say: it.say, caption: it.caption }; // the first version, for the lessons step
    if (typeof body.onScreen === 'string') it.onScreen = clip(body.onScreen, 200);
    if (typeof body.say === 'string') it.say = clipLines(body.say, 3000);
    if (typeof body.caption === 'string') it.caption = clip(body.caption, 600);
    it.edited = today;
    if (it.status === 'fix' || it.status === 'stuck') {
      it.status = 'draft'; // his fix gets checked like any other
      store.scripts = { v: 1, items, rejected };
      review = Loop.settleScripts(store, rules, reviewNow(), today, [it.id]);
    }
  } else if (op === 'del' && it) {
    items.splice(items.indexOf(it), 1);
    if (it.status !== 'asked') rejected.push({ title: it.title, scoutId: it.scoutId || '', date: today });
    const pr = store.producer && store.producer.v === 1 ? store.producer : null;
    if (pr) pr.posts = arr(pr.posts).filter((p) => p.posted || !(p.script === it.id || (it.postId && p.id === it.postId)));
  } else if (op && op !== 'ask') err = it ? 'That one isn’t written yet.' : 'That script is gone. Reload the page.';

  // Keep three weeks back; undated ones go 30 days after they were written or asked for.
  const keepDated = nyDay(new Date(Date.now() - 21 * 864e5));
  const keepUndated = nyDay(new Date(Date.now() - 30 * 864e5));
  const kept = items.filter((i) => (i.date ? i.date >= keepDated : (i.written || i.asked || today) >= keepUndated)).slice(-80);
  store.scripts = { v: 1, items: kept, rejected: rejected.slice(-100) };
  if (job) loopRec().lastRun = new Date().toISOString();
  await writeJSON('store.json', store);
  return { ok: !err, error: err || undefined, added, updated, filled, skipped, review, scripts: store.scripts };
}

/**
 * New research goes on top of Scout's list. Repeats (same title, also against the archive) are skipped.
 * A run can also re-rank ideas and retire stale ones. Nothing is deleted: past 60 ideas (30 notes) the
 * extras move to an archive (1,000 ideas, 500 notes), which the brief sends so runs don't repeat them.
 */
async function scoutAdd(body, job) {
  const sc = store.scout && store.scout.v === 1 ? store.scout : { v: 1, updated: '', ideas: [], notes: [] };
  sc.ideas = arr(sc.ideas);
  sc.notes = arr(sc.notes);
  sc.archive = arr(sc.archive);
  sc.notesArchive = arr(sc.notesArchive);
  const today = nyDay();
  // The page's own changes (passcode only): link an idea to the Writer pipeline, or remove one (it's archived).
  if (!job && (body.op === 'sent' || body.op === 'del')) {
    const i = sc.ideas.find((x) => x.id === String(body.id || ''));
    if (!i) return { ok: false, error: 'That idea is gone. Reload the page.', scout: sc };
    if (body.op === 'sent') i.sent = clip(body.sent, 40);
    else {
      sc.ideas.splice(sc.ideas.indexOf(i), 1);
      sc.archive = [...sc.archive, { ...i, archived: today, retired: true }].slice(-1000);
    }
    store.scout = sc;
    await writeJSON('store.json', store);
    return { ok: true, scout: sc };
  }
  const rid = () => crypto.randomBytes(6).toString('base64url').slice(0, 7);
  const retire = new Set(arr(body.retire).map((x) => String(x)));
  for (const i of sc.ideas.filter((x) => retire.has(x.id))) sc.archive.push({ ...i, archived: today, retired: true });
  sc.ideas = sc.ideas.filter((x) => !retire.has(x.id));
  for (const r of arr(body.rerank)) {
    const i = r && sc.ideas.find((x) => x.id === String(r.id));
    const n = Number(r && r.rank);
    if (i && n >= 1 && n <= 1000) i.rank = n - 0.5; // ahead of whatever held that rank
  }
  const have = new Set([...sc.ideas, ...sc.archive].map((i) => String(i.title).toLowerCase()));
  const fresh = [];
  for (const x of arr(body.ideas).slice(0, 12)) {
    const title = clip(x && x.title, 140);
    if (!title || have.has(title.toLowerCase())) continue;
    have.add(title.toLowerCase());
    const source = /^https:\/\//.test(String((x && x.source) || '')) ? clip(x.source, 300) : '';
    fresh.push({ id: rid(), title, hook: clip(x.hook, 200), why: clip(x.why, 300), source, rank: fresh.length + 1, added: today, sent: '' });
  }
  for (const i of sc.ideas) i.rank = (Number(i.rank) || 0) + fresh.length;
  sc.ideas = [...fresh, ...sc.ideas].sort((a, b) => a.rank - b.rank);
  sc.ideas.forEach((i, n) => (i.rank = n + 1));
  // Keep 60 active: move the oldest ideas already sent to Writer out first, then the lowest-ranked.
  while (sc.ideas.length > 60) {
    const sent = sc.ideas.map((i, n) => [i, n]).filter(([i]) => i.sent || i.scripted);
    const [, n] = sent.length ? sent[sent.length - 1] : [null, sc.ideas.length - 1];
    sc.archive.push({ ...sc.ideas[n], archived: today });
    sc.ideas.splice(n, 1);
  }
  sc.archive = sc.archive.slice(-1000);
  const notes = arr(body.notes).slice(0, 6).map((n) => clip(n && (n.text || n), 400)).filter(Boolean);
  const allNotes = [...sc.notes, ...notes.map((text) => ({ id: rid(), date: today, text }))];
  sc.notesArchive = [...sc.notesArchive, ...allNotes.slice(0, Math.max(0, allNotes.length - 30))].slice(-500);
  sc.notes = allNotes.slice(-30);
  if (fresh.length || notes.length || retire.size) sc.updated = today;
  store.scout = sc;
  await writeJSON('store.json', store);
  return { ok: true, added: fresh.length, skipped: arr(body.ideas).slice(0, 12).length - fresh.length, notes: notes.length, retired: retire.size, scout: sc };
}

// ---- The content loop's own record: when it last ran, the morning message, the last TikTok video count ----
function loopRec() {
  if (!store.loop || store.loop.v !== 1) store.loop = { v: 1, digest: true, lastDigest: '', lastRun: '', videos: null, since: new Date().toISOString() };
  return store.loop;
}
// Records only the server changes; a whole-key save from a page would wipe what a run or the server added.
const SERVER_OWNED = new Set(['scripts', 'producer', 'lessons', 'loop', 'scout', 'wallet', 'career', 'food', 'tube']);

const trader = createTrader({ readJSON, writeJSON });
await trader.start();

// ---- Copy bot: paper copy-trading of Solana wallets under the owner's rules ----
const copyBot = createCopyBot({ readJSON, writeJSON });
await copyBot.start();

// ---- Price Action Bot: calls and puts on chart structure, its own Alpaca paper account ----
const paBot = createPaBot({ readJSON, writeJSON });
await paBot.start();

// ---- Forex calls & puts: paper signals on the 7 major pairs, prices from an OANDA practice account ----
// (The stop/target trend and London bot in fxbot.mjs lost money in its backtest and is not started.)
const fxBot = createFxCalls({ readJSON, writeJSON });
await fxBot.start();

// ---- His YouTube channel: finished cartoons go up when he taps Post (see youtube.mjs) ----
const youtube = createYouTube({ readJSON, writeJSON, publicUrl: PUBLIC_URL });
await youtube.load();
/** The upload itself, after the tap has been answered. Also run at start for one a restart cut off: it carries on. */
async function postCartoon(id) {
  const s = store.tube.scripts.find((x) => x.id === id);
  let r;
  try {
    r = await youtube.upload({ id, cut: s.cut, file: cartoons.path(id), privacy: s.up.privacy, video: Tube.forYouTube(s) }, (pct) => (s.up.pct = pct));
  } catch (e) {
    r = { error: e.message };
  }
  Tube.endPost(store, id, r, nyDay());
  await writeJSON('store.json', store);
  if (r.error) await phone('A cartoon didn’t post', `“${s.title}”: ${r.error}`, 'warning', '/#ytreviewer');
  else await cartoons.prune(Tube.keep(store));
}
const posting = (id) => postCartoon(id).catch((e) => console.warn('YouTube:', e.message));

// ---- Linked balances: savings and investing, read through Plaid (look-only; see linked.mjs) ----
const linked = createLinked({
  readJSON,
  writeJSON,
  publicUrl: PUBLIC_URL,
  onBalances: async (sums) => {
    const body = { op: 'accounts' };
    for (const k of ['savings', 'investing']) if (sums[k] >= 0) body[k] = { balance: sums[k] };
    if (Object.keys(body).length > 1 && Money.op(store.wallet, body, nyDay(), walletId).ok) await writeJSON('store.json', store);
  },
});
await linked.start();
let linkedAt = 0;
async function linkedTick() {
  if (Date.now() - linkedAt < 6 * 3600_000) return; // Wallet also asks each time it opens
  linkedAt = Date.now();
  await linked.refresh().catch((e) => console.error('Linked balances:', e.message));
}
setTimeout(linkedTick, 90_000).unref();
setInterval(linkedTick, 15 * 60_000).unref();

// ---- Claude (optional) ----
let claude = null;
if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) {
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    claude = new Anthropic();
  } catch {
    console.warn('ANTHROPIC_API_KEY is set but @anthropic-ai/sdk is not installed. Run `npm install` to turn on Claude answers.');
  }
}

const JARVIS_SYSTEM = `You are Jarvis, Timaj's personal assistant, with a calm, dry, British butler manner. Address him as "sir".
Your replies are spoken aloud by a text-to-speech voice, so answer in one to three short sentences of plain speech: no lists, markdown, emoji or URLs.
Each question comes with live data from his dashboards (training program, TikTok, trading bot, BTC recorder). Use it when it helps, and never invent numbers that are not in it.
He is a competitive powerlifter in the 181 lb class, training for USPA Nationals. For training advice, be practical and conservative; for anything medical, suggest he check with a professional.
If he asks you to do something you cannot do from here, say so in one sentence.`;

async function askJarvis({ context, turns }) {
  const msgs = [];
  for (const t of Array.isArray(turns) ? turns.slice(-12) : []) {
    const role = t && t.role === 'assistant' ? 'assistant' : 'user';
    const content = String((t && t.content) || '').slice(0, 4000);
    if (!content) continue;
    if (msgs.length && msgs[msgs.length - 1].role === role) msgs[msgs.length - 1].content += '\n' + content;
    else msgs.push({ role, content });
  }
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') throw Object.assign(new Error('No question to answer.'), { status: 400 });
  const last = msgs[msgs.length - 1];
  last.content = `Live data:\n${String(context || '').slice(0, 12000)}\n\nHe says: ${last.content}`;

  const res = await claude.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    system: JARVIS_SYSTEM,
    messages: msgs,
  });
  if (res.stop_reason === 'refusal') return "I'm afraid I can't help with that one, sir.";
  const text = res.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join(' ')
    .trim();
  return text || 'I have nothing useful to add there, sir.';
}

// ---- TikTok ----
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const SEED_HISTORY = [
  { date: '2026-09-22', followers: 1997, likes: 471900 },
  { date: '2026-11-30', followers: 1997, likes: 472500 },
];
let tiktokCache = { at: 0, body: null };
let tiktokSaved = await readJSON('tiktok.json', null); // the last numbers on disk, for Reviewer before the first fetch

async function fetchPublicProfile() {
  const r = await fetch(`https://www.tiktok.com/@${encodeURIComponent(HANDLE)}`, {
    headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html' },
  }).catch(() => {
    throw new Error("couldn't reach tiktok.com from this computer");
  });
  const html = await r.text();
  const m = html.match(/<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (m) {
    try {
      const info = JSON.parse(m[1]).__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo;
      if (info && info.stats) {
        return {
          followers: info.stats.followerCount,
          following: info.stats.followingCount,
          likes: info.stats.heartCount ?? info.stats.heart,
          videos: info.stats.videoCount,
          bio: info.user?.signature || '',
        };
      }
    } catch {
      /* fall through to the plain search below */
    }
  }
  const num = (k) => {
    const x = html.match(new RegExp(`"${k}":(\\d+)`));
    return x ? Number(x[1]) : null;
  };
  const followers = num('followerCount');
  if (followers == null) throw new Error('TikTok did not return profile numbers (it may be showing a login or captcha page). Try again later.');
  return { followers, following: num('followingCount'), likes: num('heartCount'), videos: num('videoCount') };
}

async function tiktokToken() {
  const tok = await readJSON('tiktok-token.json', null);
  if (!tok) return null;
  if (Date.now() < tok.expires_at - 60_000) return tok;
  if (!tok.refresh_token || !TIKTOK_KEY) return null;
  const r = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: TIKTOK_KEY, client_secret: TIKTOK_SECRET, grant_type: 'refresh_token', refresh_token: tok.refresh_token }),
  });
  const j = await r.json();
  if (!j.access_token) return null;
  const next = { ...j, expires_at: Date.now() + j.expires_in * 1000 };
  await writeJSON('tiktok-token.json', next);
  return next;
}

async function fetchFromApi(tok) {
  const auth = { authorization: `Bearer ${tok.access_token}` };
  const u = await fetch('https://open.tiktokapis.com/v2/user/info/?fields=display_name,bio_description,follower_count,following_count,likes_count,video_count', { headers: auth }).then((r) => r.json());
  const v = await fetch('https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,create_time,share_url,view_count,like_count,comment_count,share_count', {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ max_count: 20 }),
  }).then((r) => r.json());
  const user = u?.data?.user;
  const videos = (v?.data?.videos || []).map((x) => ({
    title: x.title || (x.video_description || '').slice(0, 90) || 'Untitled',
    posted: new Date(x.create_time * 1000).toISOString().slice(0, 10),
    views: x.view_count, likes: x.like_count, comments: x.comment_count, shares: x.share_count,
    url: x.share_url, source: 'api',
  }));
  return { user, videos };
}

async function getTikTok(force) {
  if (!force && tiktokCache.body && Date.now() - tiktokCache.at < 15 * 60 * 1000) return tiktokCache.body;
  const saved = await readJSON('tiktok.json', { history: SEED_HISTORY, videos: [] });
  let profile = null;
  let videos = saved.videos || [];
  let apiConnected = false;
  const tok = await tiktokToken().catch(() => null);
  if (tok) {
    try {
      const api = await fetchFromApi(tok);
      if (api.user) {
        apiConnected = true;
        profile = { followers: api.user.follower_count, following: api.user.following_count, likes: api.user.likes_count, videos: api.user.video_count, bio: api.user.bio_description, source: 'api' };
        if (api.videos.length) videos = api.videos;
      }
    } catch (e) {
      console.warn('TikTok API failed, falling back to the public profile:', e.message);
    }
  }
  if (!profile) profile = { ...(await fetchPublicProfile()), source: 'live' };
  profile.fetchedAt = new Date().toISOString();

  const today = new Date().toISOString().slice(0, 10);
  const history = (saved.history && saved.history.length ? saved.history : SEED_HISTORY).filter((h) => h.date !== today);
  history.push({ date: today, followers: profile.followers, likes: profile.likes });
  history.sort((a, b) => a.date.localeCompare(b.date));
  await writeJSON('tiktok.json', { profile, history, videos });

  const body = { profile, history, videos, apiConfigured: !!(TIKTOK_KEY && TIKTOK_SECRET), apiConnected };
  tiktokCache = { at: Date.now(), body };
  return body;
}

// ---- HTTP ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const PUBLIC = new Set(['index.html', 'css', 'js']);

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'content-type': isObj ? 'application/json' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}

async function readBody(req, limit = 1_000_000) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function authed(req) {
  if (!PASSCODE) return true;
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)jarvis=([^;]+)/);
  if (!m) return false;
  const hash = (x) => crypto.createHash('sha256').update(x).digest();
  return crypto.timingSafeEqual(hash(decodeURIComponent(m[1])), hash(PASSCODE));
}

async function serveIndex(res, page = 'index.html') {
  const html = await readFile(path.join(ROOT, page), 'utf8');
  const boot = { data: store, claude: !!claude, handle: HANDLE, trader: true, copy: true, pa: true, fx: true, inbox: { items: inbox.items.filter((i) => i.status === 'new'), lastRun: inbox.lastRun, logged: loggedItems() } };
  const inject = `<script>window.__JARVIS_SERVER__=${JSON.stringify(boot).replace(/</g, '\\u003c')};</script>\n`;
  send(res, 200, html.replace('<script src="js/core.js"></script>', inject + '<script src="js/core.js"></script>'), { 'content-type': TYPES['.html'] });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, PUBLIC_URL);
    const p = url.pathname;

    if (PASSCODE && url.searchParams.get('key') === PASSCODE) {
      res.writeHead(302, { 'set-cookie': `jarvis=${encodeURIComponent(PASSCODE)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`, location: '/' });
      return res.end();
    }
    // The scheduled jobs' token opens only /api/inbox, GET /api/brief, GET /api/fx/week (the PO Bot's weekly results, read-only),
    // POST /api/scout, POST /api/scripts and POST /api/lessons (add only), GET /api/career/brief (the master file and
    // targets and roadmap, never his contact details) and POST /api/career/jobs (adds jobs, fills missing applications and prep) and
    // POST /api/career/roadmap (adds suggestions only; he taps Accept);
    // everything else needs the passcode cookie (including /api/wallet and /api/career: the token can't undo or change
    // Wallet or Career beyond what /api/inbox applies, and it can't open the résumé or apply pages).
    // The YouTube floor: GET /api/tube/brief (look) and POST /api/tube/run (adds ideas and scripts, rewrites only ones he sent back);
    // GET /api/tube/next, POST /api/tube/make, PUT /api/tube/video/<id> and /api/tube/work/<id> (makes the next video; it can't
    // watch, save or post one). The one video it may fetch is an episode's sketch, to join them.
    // Coach's food log: GET /api/food/pending and /api/food/photo/<id> (look) and POST /api/food/estimates (fills waiting meals only).
    const job = (p === '/api/inbox' || ((p === '/api/brief' || p === '/api/fx/week' || p === '/api/career/brief' || p === '/api/food/pending' || p === '/api/tube/brief' || p.startsWith('/api/food/photo/')) && req.method === 'GET') || ((p === '/api/scout' || p === '/api/scripts' || p === '/api/lessons' || p === '/api/career/jobs' || p === '/api/career/roadmap' || p === '/api/food/estimates' || p === '/api/tube/run' || p === '/api/tube/make') && req.method === 'POST') || (p === '/api/tube/next' && req.method === 'GET') || (p.startsWith('/api/tube/video/') && (req.method === 'PUT' || (req.method === 'GET' && isSketch(p)))) || (p.startsWith('/api/tube/work/') && (req.method === 'GET' || req.method === 'PUT'))) && inboxAuthed(req);
    if (p === '/api/taps' && req.method === 'POST' && bearerIs(req, LINKS_KEY)) return send(res, 200, await tapsAdd(JSON.parse((await readBody(req, 5000)) || '{}')));
    // Google sends him back here. A phone may open Google in a browser without his passcode, so the one-time code Jarvis
    // made for this sign-in is what counts; without it this is locked like everything else.
    if (p === '/api/youtube/callback' && youtube.asked(url.searchParams)) {
      const r = await youtube.finish(url.searchParams);
      if (authed(req)) {
        res.writeHead(302, { location: '/#ytreviewer' });
        return res.end();
      }
      const text = r.ok ? 'YouTube is connected. Go back to Jarvis and open the Reviewer desk.' : r.error;
      return send(res, 200, `<!doctype html><meta name="viewport" content="width=device-width"><title>Jarvis</title><p style="font:20px/1.5 system-ui;max-width:26em;margin:20vh auto;padding:0 20px">${text}</p>`, { 'content-type': TYPES['.html'] });
    }
    if (!job && !authed(req)) return send(res, 401, 'Locked. Open this address with ?key=<your JARVIS_PASSCODE> once on this device.');

    if (p === '/api/brief' && req.method === 'GET') return send(res, 200, await brief());
    if (p === '/api/scout' && req.method === 'POST') {
      const r = await scoutAdd(JSON.parse((await readBody(req, 100_000)) || '{}'), job);
      if (job) {
        loopRec().lastRun = new Date().toISOString();
        await writeJSON('store.json', store);
      }
      return send(res, 200, r);
    }
    if (p === '/api/scripts' && req.method === 'POST') return send(res, 200, await scriptsPost(JSON.parse((await readBody(req, 200_000)) || '{}'), job));
    // What the content loop learned: the nightly run adds (job token), you undo (passcode).
    if (p === '/api/lessons' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 20_000)) || '{}');
      if (job) {
        const r = Loop.addLessons(store, b.lessons, nyDay());
        loopRec().lastRun = new Date().toISOString();
        await writeJSON('store.json', store);
        return send(res, 200, { ok: true, ...r });
      }
      if (b.op !== 'drop') return send(res, 400, { error: 'Send { op: "drop", id }' });
      const ok = Loop.dropLesson(store, String(b.id || ''));
      if (ok) await writeJSON('store.json', store);
      return send(res, ok ? 200 : 404, { ok, error: ok ? undefined : 'That lesson is gone. Reload the page.', lessons: store.lessons });
    }
    // Producer's posts: the page changes them here, never with a whole-key save.
    if (p === '/api/producer' && req.method === 'POST') {
      const r = Loop.producerOp(store, JSON.parse((await readBody(req, 50_000)) || '{}'), nyDay());
      if (r.ok) await writeJSON('store.json', store);
      return send(res, r.ok ? 200 : 400, { ...r, producer: store.producer });
    }
    if (p === '/api/loop' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 2000)) || '{}');
      const L = loopRec();
      if (typeof b.digest === 'boolean') L.digest = b.digest;
      await writeJSON('store.json', store);
      return send(res, 200, { ok: true, loop: L });
    }
    // Read one store key (so an open page can pick up what a scheduled job wrote).
    if (p.startsWith('/api/kv/') && req.method === 'GET') {
      const key = decodeURIComponent(p.slice(8));
      if (!/^[a-z0-9_-]{1,40}$/i.test(key)) return send(res, 400, { error: 'Bad key' });
      return send(res, 200, Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null);
    }

    if (p === '/api/inbox' && req.method === 'GET') return send(res, 200, inboxView());
    if (p === '/api/inbox' && req.method === 'POST') return send(res, 200, await inboxAdd(JSON.parse((await readBody(req, 100_000)) || '{}'), job ? 'email job' : 'you'));
    if (p === '/api/inbox/resolve' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 2000)) || '{}');
      const it = inbox.items.find((i) => i.id === b.id);
      if (!it) return send(res, 404, { error: 'Not found' });
      it.status = b.status === 'done' ? 'done' : 'dismissed';
      it.resolved = new Date().toISOString();
      trimInbox();
      await writeJSON('inbox.json', inbox);
      return send(res, 200, { ok: true });
    }
    // Wallet: the page changes it here, one change at a time (never with a whole-key save), and gets the whole record back.
    // { op: 'email.undo', id } reverses one finding the email check applied; if what it changed is already gone, it is just marked undone.
    if (p === '/api/wallet' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 500_000)) || '{}');
      let r;
      if (b && b.op === 'email.undo') {
        const it = inbox.items.find((i) => i.id === b.id && i.status === 'auto' && WALLET_KINDS.includes(i.kind));
        if (!it) r = { ok: false, error: 'That item is gone. Reload the page.' };
        else {
          const undone = Money.undoEmail(store.wallet, it.undo);
          it.status = 'undone';
          await writeJSON('inbox.json', inbox);
          r = { ok: true, gone: !undone };
        }
      } else r = Money.op(store.wallet, b || {}, nyDay(), walletId);
      if (r.ok) await writeJSON('store.json', store);
      return send(res, r.ok ? 200 : 400, { ...r, wallet: store.wallet });
    }

    // Linked balances (passcode only): what's linked, and { op: 'refresh', force } | { op: 'link', kind, id } | { op: 'remove', id }.
    // /linked is where the bank's sign-in sends you back.
    if (p === '/linked') {
      res.writeHead(302, { location: '/#wallet' });
      return res.end();
    }
    if (p === '/api/linked' && req.method === 'GET') return send(res, 200, linked.state());
    if (p === '/api/linked' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 2000)) || '{}') || {};
      const r = b.op === 'refresh' ? await linked.refresh(b.force === true) : b.op === 'link' ? await linked.link(String(b.kind || ''), String(b.id || '')) : b.op === 'remove' ? await linked.remove(String(b.id || '')) : { ok: false, error: 'Unknown change' };
      return send(res, r.ok ? 200 : 400, { ...r, linked: linked.state(), wallet: store.wallet });
    }

    // Coach's food log. His changes (passcode) come one at a time and get the record back; a photo meal saves its
    // picture as a file. The content loop reads what's waiting and posts estimates (job token or passcode).
    if (p === '/api/food' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 1_000_000)) || '{}') || {};
      const today = nyDay();
      let buf = null;
      if (b.op === 'meal.add' && b.kind === 'photo') {
        buf = photoBytes(b.photo);
        if (!buf) return send(res, 400, { ok: false, error: 'That photo didn’t come through. Try again.', food: store.food });
      }
      const r = Food.op(store.food, { ...b, photo: undefined }, today, walletId);
      if (r.ok && buf) await photos.save(r.id, buf);
      if (r.ok) {
        await photos.remove([r.removed, ...Food.tidy(store.food, today)].filter(Boolean));
        await writeJSON('store.json', store);
      }
      return send(res, r.ok ? 200 : 400, { ...r, food: store.food });
    }
    if (p === '/api/food/pending' && req.method === 'GET') {
      const meals = Food.pending(store.food).map((m) => ({ id: m.id, day: m.day, at: m.at, kind: m.kind, text: m.text, note: m.note, photo: m.photo ? `${PUBLIC_URL}/api/food/photo/${m.id}` : null }));
      return send(res, 200, { meals, targets: store.food.targets, how: 'Estimate each meal: items [{ name, portion, cal, protein, carbs, fat }] and a short note; POST { estimates: [{ id, items, note }] } to /api/food/estimates.' });
    }
    if (p === '/api/food/estimates' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 100_000)) || '{}') || {};
      const r = Food.addEstimates(store.food, b.estimates);
      await writeJSON('store.json', store);
      return send(res, 200, { ok: true, ...r });
    }
    const fp = p.match(/^\/api\/food\/photo\/([a-z0-9]{1,20})$/i);
    if (fp && req.method === 'GET') {
      const img = store.food.meals.some((m) => m.id === fp[1] && m.photo) ? await photos.read(fp[1]) : null;
      return img ? send(res, 200, img, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' }) : send(res, 404, 'Not found');
    }

    // The YouTube floor: a content loop run reads the brief and sends ideas and scripts (job token or passcode); the page
    // makes one change at a time (passcode only) and gets the whole record back. See tube.mjs.
    if (p === '/api/tube/brief' && req.method === 'GET') return send(res, 200, Tube.brief(store, nyDay(), [HANDLE], { big: await cartoons.hasEpisodeRoom() }));
    if (p === '/api/tube/run' && req.method === 'POST') {
      const r = Tube.run(store, JSON.parse((await readBody(req, 400_000)) || '{}'), nyDay(), [HANDLE], { big: await cartoons.hasEpisodeRoom() });
      if (job) loopRec().lastRun = new Date().toISOString();
      await writeJSON('store.json', store);
      return send(res, 200, r);
    }
    if (p === '/api/tube' && req.method === 'POST') {
      const r = Tube.op(store, JSON.parse((await readBody(req, 20_000)) || '{}'), nyDay());
      if (r.ok) {
        await writeJSON('store.json', store);
        cartoons.prune(Tube.keep(store)).catch((e) => console.warn('Cartoons:', e.message));
      }
      return send(res, r.ok ? 200 : 400, { ...r, tube: store.tube });
    }
    // His YouTube channel (passcode only): what's connected, Google's sign-in, and { op: 'post', id, privacy } | { op: 'disconnect' }.
    if (p === '/api/youtube' && req.method === 'GET') return send(res, 200, youtube.state());
    if (p === '/api/youtube/connect' && req.method === 'GET') {
      if (!youtube.state().on) return send(res, 400, 'Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET first. See the README.');
      res.writeHead(302, { location: await youtube.start(), 'cache-control': 'no-store' });
      return res.end();
    }
    if (p === '/api/youtube' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 2000)) || '{}') || {};
      let r = { ok: false, error: 'Unknown change' };
      if (b.op === 'disconnect') {
        await youtube.disconnect();
        r = { ok: true };
      } else if (b.op === 'post') r = youtube.state().connected ? Tube.startPost(store, b.id, b.privacy, nyDay()) : { ok: false, error: 'Tap Connect YouTube first.' };
      if (r.ok && b.op === 'post') {
        await writeJSON('store.json', store);
        posting(String(b.id));
      }
      return send(res, r.ok ? 200 : 400, { ...r, tube: store.tube, youtube: youtube.state() });
    }
    // Making the videos: the Cartoon maker asks what's next, takes it, reports in, and hands in the MP4 and its scene file.
    if (p === '/api/tube/next' && req.method === 'GET') {
      const was = store.tube && store.tube.full;
      const n = Tube.nextUp(store, Date.now(), await cartoonRoom());
      await tellFull(was);
      if (n.job) n.job.work = await cartoons.hasWork(n.job.id);
      return send(res, 200, n);
    }
    if (p === '/api/tube/make' && req.method === 'POST') {
      const r = Tube.make(store, JSON.parse((await readBody(req, 5000)) || '{}'), Date.now(), await cartoonRoom());
      if (r.ok) await writeJSON('store.json', store);
      return send(res, r.ok ? 200 : 400, r);
    }
    const tf = p.match(/^\/api\/tube\/(video|work)\/([a-z0-9]{1,20})$/i);
    const cartoon = tf && store.tube && store.tube.scripts.find((s) => s.id === tf[2]);
    if (tf && !cartoon) return send(res, 404, 'Not found');
    if (tf && tf[1] === 'work') {
      if (req.method === 'PUT') {
        await cartoons.saveWork(cartoon.id, await readBody(req, TUBE_SIZE.work));
        return send(res, 200, { ok: true });
      }
      const text = await cartoons.readWork(cartoon.id);
      return text === null ? send(res, 404, 'Not found') : send(res, 200, text);
    }
    if (tf && req.method === 'PUT') {
      const take = url.searchParams.get('take');
      if (!Tube.canFinish(store, cartoon.id, take)) return send(res, 400, { ok: false, error: 'This run doesn’t have that video.' });
      let proof;
      try {
        proof = JSON.parse(url.searchParams.get('proof') || '[]');
      } catch {
        return send(res, 400, { ok: false, error: 'proof isn’t JSON' });
      }
      await cartoons.saveVideo(cartoon.id, req, cartoon.long ? TUBE_SIZE.episode : TUBE_SIZE.video);
      const r = Tube.finish(store, cartoon.id, take, { secs: url.searchParams.get('secs'), proof });
      if (r.ok) {
        await writeJSON('store.json', store);
        if (!r.sketch) phone(cartoon.cut > 1 ? 'Fixed and ready to watch' : 'New cartoon ready to watch', `“${cartoon.title}” is done. Save it, or say what to fix.`, 'clapper', '/#ytreviewer').catch((e) => console.warn('Cartoon message:', e.message));
      }
      return send(res, r.ok ? 200 : 400, r);
    }
    if (tf && (req.method === 'GET' || req.method === 'HEAD')) {
      const name = url.searchParams.get('save') && (cartoon.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'cartoon');
      return (await cartoons.sendVideo(cartoon.id, req, res, name)) || send(res, 404, 'Not found');
    }

    // Career: the daily Career check reads the brief and adds jobs (job token or passcode); the page changes the
    // record one change at a time (passcode only) and gets the whole record back.
    if (p === '/api/career/brief' && req.method === 'GET') return send(res, 200, Career.brief(store.career, nyDay()));
    if (p === '/api/career/jobs' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 500_000)) || '{}');
      const today = nyDay();
      const ready = () => store.career.jobs.filter((j) => j.status === 'ready').length;
      const before = ready();
      const r = Career.addJobs(store.career, b && b.jobs, today, walletId, job ? 'job' : 'you');
      const drafted = Math.max(0, ready() - before);
      Career.tidy(store.career, today);
      if (job) store.career.lastRun = { at: new Date().toISOString(), found: r.added, drafted, summary: clip(b && b.summary, 300) };
      await writeJSON('store.json', store);
      return send(res, 200, { ok: true, ...r });
    }
    // The monthly roadmap review's proposals (job token or passcode): each is checked on a copy, none is applied.
    if (p === '/api/career/roadmap' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 200_000)) || '{}');
      const r = Career.addSuggestions(store.career, b && b.suggestions, nyDay(), walletId);
      await writeJSON('store.json', store);
      return send(res, 200, { ok: true, ...r });
    }
    // { op: 'email.undo', id } reverses one job email the check applied; if he has moved that job since, it is just marked undone.
    if (p === '/api/career' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req, 200_000)) || '{}');
      let r;
      if (b && b.op === 'email.undo') {
        const it = inbox.items.find((i) => i.id === b.id && i.status === 'auto' && CAREER_KINDS.includes(i.kind));
        if (!it) r = { ok: false, error: 'That item is gone. Reload the page.' };
        else {
          const undone = Career.undoEmail(store.career, it.undo);
          it.status = 'undone';
          await writeJSON('inbox.json', inbox);
          r = { ok: true, gone: !undone };
        }
      } else r = Career.op(store.career, b || {}, nyDay(), walletId);
      if (r.ok) await writeJSON('store.json', store);
      return send(res, r.ok ? 200 : 400, { ...r, career: store.career });
    }
    // The one-page résumé (base, or one application's) and the apply page Claude in Chrome follows. Passcode only.
    const cp = p.match(/^\/career\/(resume|apply)\/([a-z0-9]{1,20})$/i);
    if (cp && req.method === 'GET') {
      const j = store.career.jobs.find((x) => x.id === cp[2]);
      const base = cp[1] === 'resume' && cp[2] === 'base';
      if (!j && !base) return send(res, 404, 'Not found');
      return send(res, 200, cp[1] === 'resume' ? resumeHtml(store.career, base ? null : j) : applyHtml(store.career, j), { 'content-type': TYPES['.html'] });
    }

    if (p === '/api/health') return send(res, 200, { ok: true, claude: !!claude, trader: true, tiktokApi: !!(TIKTOK_KEY && TIKTOK_SECRET) });

    if (p === '/api/trader') return send(res, 200, trader.state());
    if (p === '/api/trader/running' && req.method === 'POST') {
      trader.setRunning(JSON.parse(await readBody(req)).running);
      return send(res, 200, trader.state());
    }
    if (p === '/api/trader/sell' && req.method === 'POST') {
      const r = await trader.sellNow(String(JSON.parse(await readBody(req, 5000)).addr || ''));
      return send(res, r.error ? 409 : 200, { ...r, state: trader.state() });
    }
    if (p === '/api/trader/proposal' && req.method === 'POST') {
      const b = JSON.parse(await readBody(req, 5000));
      const r = trader.decideProposal(b.id, !!b.approve);
      return send(res, r.error ? 409 : 200, { ...r, state: trader.state() });
    }
    if (p === '/api/trader/reset' && req.method === 'POST') {
      trader.reset();
      return send(res, 200, trader.state());
    }
    if (p === '/api/copy') return send(res, 200, copyBot.state());
    if (p.startsWith('/api/copy/') && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 10_000)) || '{}');
      if (p === '/api/copy/running') copyBot.setRunning(body.running);
      else if (p === '/api/copy/resume') copyBot.resumeAfterBreak();
      else if (p === '/api/copy/proposal') copyBot.decideProposal(String(body.id), !!body.approve);
      else if (p === '/api/copy/approve-wallet') copyBot.approveWallet(String(body.addr));
      else if (p === '/api/copy/review') await copyBot.reviewNow();
      else return send(res, 404, { error: 'unknown' });
      return send(res, 200, copyBot.state());
    }
    if (p === '/api/pa') return send(res, 200, paBot.state());
    if (p === '/api/pa/running' && req.method === 'POST') {
      paBot.setRunning(JSON.parse(await readBody(req)).running);
      return send(res, 200, paBot.state());
    }
    if (p === '/api/pa/reset' && req.method === 'POST') {
      paBot.reset();
      return send(res, 200, paBot.state());
    }
    if (p === '/api/fx') return send(res, 200, fxBot.state());
    if (p === '/api/fx/week' && req.method === 'GET') return send(res, 200, fxBot.weekly());
    if (p === '/api/fx/running' && req.method === 'POST') {
      fxBot.setRunning(JSON.parse(await readBody(req)).running);
      return send(res, 200, fxBot.state());
    }
    if (p === '/api/fx/reset' && req.method === 'POST') {
      fxBot.reset();
      return send(res, 200, fxBot.state());
    }
    // Phone alerts for the jump bets (owner, Dec 17): on/off and which version, plus a test push.
    if (p === '/api/fx/alerts' && req.method === 'POST') {
      fxBot.setAlerts(JSON.parse((await readBody(req)) || '{}'));
      return send(res, 200, fxBot.state());
    }
    if (p === '/api/fx/alerts/test' && req.method === 'POST') return send(res, 200, await fxBot.testAlert());
    if (p === '/api/fx/jumps' && req.method === 'GET') return send(res, 200, fxBot.jumpsExport());

    // Moving to a new computer: replace the saved records with the old computer's, then restart
    // so every bot loads them. Needs the passcode like everything else.
    if (p === '/api/admin/import' && req.method === 'POST') {
      const files = JSON.parse(await readBody(req, 20_000_000)).files || {};
      const names = Object.keys(files);
      if (!names.length || names.some((n) => !/^[a-z0-9_-]{1,40}\.json$/i.test(n))) return send(res, 400, { error: 'Send { files: { "trader.json": {...}, ... } }' });
      frozen = true;
      for (const n of names) await saveFile(n, files[n]);
      console.log(`Imported ${names.join(', ')}. Restarting to load them.`);
      res.on('finish', () => process.exit(1));
      return send(res, 200, { ok: true, imported: names, restarting: true });
    }

    if (p.startsWith('/api/kv/') && req.method === 'PUT') {
      const key = decodeURIComponent(p.slice(8));
      if (!/^[a-z0-9_-]{1,40}$/i.test(key)) return send(res, 400, { error: 'Bad key' });
      if (SERVER_OWNED.has(key)) return send(res, 409, { error: 'The server keeps this record. Reload the page.' });
      store[key] = JSON.parse(await readBody(req));
      await writeJSON('store.json', store);
      return send(res, 200, { ok: true });
    }

    if (p === '/api/tiktok') {
      try {
        return send(res, 200, await getTikTok(url.searchParams.get('force') === '1'));
      } catch (e) {
        return send(res, 502, { error: e.message });
      }
    }

    if (p === '/api/tiktok/connect') {
      if (!TIKTOK_KEY) return send(res, 400, 'Set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in .env first. See the README.');
      const state = crypto.randomBytes(16).toString('hex');
      await writeJSON('tiktok-state.json', { state, at: Date.now() });
      const q = new URLSearchParams({ client_key: TIKTOK_KEY, scope: 'user.info.basic,user.info.stats,video.list', response_type: 'code', redirect_uri: `${PUBLIC_URL}/api/tiktok/callback`, state });
      res.writeHead(302, { location: `https://www.tiktok.com/v2/auth/authorize/?${q}` });
      return res.end();
    }

    if (p === '/api/tiktok/callback') {
      const saved = await readJSON('tiktok-state.json', {});
      if (!url.searchParams.get('code') || url.searchParams.get('state') !== saved.state) return send(res, 400, 'TikTok sign-in did not complete. Try Connect again.');
      const r = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_key: TIKTOK_KEY, client_secret: TIKTOK_SECRET, code: url.searchParams.get('code'), grant_type: 'authorization_code', redirect_uri: `${PUBLIC_URL}/api/tiktok/callback` }),
      });
      const j = await r.json();
      if (!j.access_token) return send(res, 502, `TikTok refused the sign-in: ${j.error_description || j.error || 'unknown error'}`);
      await writeJSON('tiktok-token.json', { ...j, expires_at: Date.now() + j.expires_in * 1000 });
      tiktokCache = { at: 0, body: null };
      res.writeHead(302, { location: '/#content' });
      return res.end();
    }

    if (p === '/api/jarvis' && req.method === 'POST') {
      if (!claude) return send(res, 503, { error: 'Add ANTHROPIC_API_KEY to .env and run npm install to turn on Claude answers.' });
      try {
        const text = await askJarvis(JSON.parse(await readBody(req, 200_000)));
        return send(res, 200, { text });
      } catch (e) {
        console.error('Jarvis:', e.status || '', e.message);
        return send(res, e.status === 400 ? 400 : 502, { error: e.status === 429 ? 'Claude is rate limited right now' : e.message });
      }
    }

    // Static files: index.html, css/, js/ only.
    if (p === '/' || p === '/index.html') return serveIndex(res);
    if (p === '/classic.html' || p === '/classic') return serveIndex(res, 'classic.html');
    const rel = path.normalize(decodeURIComponent(p)).replace(/^[/\\]+/, '');
    if (!PUBLIC.has(rel.split(/[/\\]/)[0]) || rel.includes('..')) return send(res, 404, 'Not found');
    const file = path.join(ROOT, rel);
    const s = await stat(file).catch(() => null);
    if (!s || !s.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(await readFile(file));
  } catch (e) {
    console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
  }
});

// ---- Content loop: check waiting drafts at start, mark posts as posted from the video count, the morning message ----
{
  loopRec();
  const r = Loop.settleScripts(store, rules, reviewNow(), nyDay());
  await writeJSON('store.json', store);
  if (r.approved + r.fix + r.stuck) console.log(`Content loop: checked waiting scripts (${r.approved} approved, ${r.fix} sent back, ${r.stuck} need you)`);
}
const DIGEST_HOUR = Math.min(23, Math.max(0, Number(process.env.CONTENT_DIGEST_HOUR ?? 8) || 0));
const nyHourNow = () => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
/** Is the disk out of room for another cartoon? Posted videos are cleared first; ones he hasn't posted are never deleted. */
async function cartoonsFull() {
  if (await cartoons.hasRoom()) return false;
  await cartoons.prune(Tube.keep(store, 0));
  return !(await cartoons.hasRoom());
}
/** What the disk can take right now: `full` (not even one Short) and `big` (an episode). */
const cartoonRoom = async () => ({ full: await cartoonsFull(), big: await cartoons.hasEpisodeRoom() });
/** Is this the video of an episode's sketch? */
const isSketch = (p) => !!store.tube && store.tube.scripts.some((s) => s.ep && p === `/api/tube/video/${s.id}`);
/** A full disk is the one thing that stops the cartoons, so it's never silent: his phone hears once a day, the page all along. */
async function tellFull(was) {
  const t = store.tube;
  const today = nyDay();
  const tell = t.full && t.fullTold !== today;
  if (tell) t.fullTold = today;
  if (tell || t.full !== was) await writeJSON('store.json', store);
  if (tell) phone('Cartoons paused: no room left', 'The disk is full of videos you haven’t posted yet. Tap “I posted it” on the ones that are up, or make the disk bigger, and it starts again by itself.', 'warning', '/#ytreviewer').catch((e) => console.warn('Cartoon message:', e.message));
}
/** A message to his phone (the ntfy app); tapping it opens `hash` on the site. Quiet when no topic is set. */
async function phone(title, message, tag, hash) {
  const topic = process.env.NTFY_TOPIC || '';
  if (!topic) return;
  const body = { topic, title, message, tags: [tag] };
  if (/^https:\/\//.test(PUBLIC_URL)) body.click = PUBLIC_URL + hash;
  const r = await fetch((process.env.NTFY_URL || 'https://ntfy.sh').replace(/\/$/, ''), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (!r.ok) console.warn(`“${title}”: ntfy answered ${r.status}`);
}
async function morningMessage() {
  try {
    const L = loopRec();
    const today = nyDay();
    if (!L.digest || L.lastDigest === today || nyHourNow() < DIGEST_HOUR) return;
    L.lastDigest = today; // saved before sending, so a restart never sends it twice
    await writeJSON('store.json', store);
    let money = [];
    try {
      money = Money.line(store.wallet, today);
    } catch (e) {
      console.warn('Morning message: money lines:', e.message);
    }
    let career = [];
    try {
      career = Career.line(store.career, today);
    } catch (e) {
      console.warn('Morning message: career line:', e.message);
    }
    const d = Loop.digest(store, today, new Date(), money, career);
    if (!d) return;
    const moneyOnly = d.title === 'Money today';
    const careerOnly = d.title === 'Career today';
    await phone(d.title, d.message, moneyOnly ? 'moneybag' : careerOnly ? 'briefcase' : 'clapper', moneyOnly ? '/#wallet' : careerOnly ? '/#career' : '/#producer');
  } catch (e) {
    console.warn('Morning message:', e.message);
  }
}
async function pollVideos() {
  try {
    const t = await getTikTok(true);
    const v = t && t.profile && typeof t.profile.videos === 'number' ? t.profile.videos : null;
    const L = loopRec();
    const today = nyDay();
    const n = Loop.markPosted(store, typeof L.videos === 'number' ? L.videos : null, v, today, Loop.addDays(today, -1));
    if (v != null) L.videos = v; // a drop (a deleted video) just moves the baseline
    await writeJSON('store.json', store);
    if (n) console.log(`Content loop: marked ${n} post${n > 1 ? 's' : ''} as posted (TikTok video count ${v})`);
  } catch {
    /* TikTok unreachable: try again next time */
  }
}
for (const s of (store.tube && store.tube.scripts) || []) if (s.up && s.up.state === 'sending') posting(s.id); // a restart cut these off
setTimeout(morningMessage, 5000).unref();
setInterval(morningMessage, 60_000).unref();
setTimeout(pollVideos, 60_000).unref();
setInterval(pollVideos, 15 * 60_000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Jarvis is running at ${LOCAL_ONLY ? `http://localhost:${PORT}` : PUBLIC_URL}`);
  console.log(`  Claude answers: ${claude ? `on (${MODEL})` : 'off (add ANTHROPIC_API_KEY to .env, then npm install)'}`);
  console.log(`  TikTok: live public stats for @${HANDLE}${TIKTOK_KEY ? ', official API configured' : ''}`);
  console.log('  Trading bot: paper money on real Solana prices (DexScreener + RugCheck)');
  console.log('  Copy bot: paper copy-trading of Solana wallets (finding and testing wallets first)');
  console.log(`  PO Bot: ${fxBot.state().configured ? 'paper calls and puts whenever the currency market is open, OANDA practice prices' : 'off (add OANDA_API_KEY and OANDA_ACCOUNT_ID)'}`);
  console.log(`  Linked balances: ${linked.state().on ? 'on (Plaid, look-only)' : 'off (add PLAID_CLIENT_ID and PLAID_SECRET)'}`);
  console.log(`  YouTube: ${!youtube.state().on ? 'off (add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET)' : youtube.state().connected ? 'connected, posts when you tap Post' : 'ready to connect on the Reviewer desk'}`);
  console.log(`  Price action bot: ${paBot.state().configured ? 'swing and day trades on its own Alpaca paper account' : 'off (add PA_ALPACA_API_KEY_ID and PA_ALPACA_API_SECRET_KEY)'}`);
});
