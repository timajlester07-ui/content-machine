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

// ---- Email inbox: what the daily email check found, waiting for you in Wallet, Sales or Deals ----
// A scheduled job reads your email (read-only) and posts new bills, cancellations, payments and
// due dates here. Nothing changes your bills or Planner until you tap Add in Wallet.
// The scheduled jobs use their own token (INBOX_TOKEN). It opens GET and POST /api/inbox, GET /api/brief
// (a read-only summary for writing next week's scripts), POST /api/scout (adds ideas and notes to
// Scout, never removes anything), POST /api/scripts (adds or fills in Writer's scripts, never
// changes one you approved or edited, never deletes) and GET /api/fx/week (the PO Bot's weekly
// results for the Friday phone report, read-only), and nothing else.
const INBOX_TOKEN = process.env.INBOX_TOKEN || '';
// sale, question and brand show up in Sales and Deals instead of Wallet.
const INBOX_KINDS = ['bill', 'sub', 'cancel', 'paid', 'change', 'todo', 'note', 'sale', 'question', 'brand'];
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
  const name = clip(x.name, 40);
  if (name) it.name = name;
  const amount = Number(x.amount);
  if (isFinite(amount) && amount > 0 && amount < 100000) it.amount = Math.round(amount * 100) / 100;
  const day = parseInt(x.day, 10);
  if (day >= 1 && day <= 31) it.day = day;
  if (isDate(x.date)) it.date = x.date;
  if (/^\d{4}-\d{2}$/.test(String(x.month || ''))) it.month = x.month;
  if (/^[a-z0-9]{1,20}$/i.test(String(x.billId || ''))) it.billId = x.billId;
  const note = clip(x.note, 300);
  if (note) it.note = note;
  const email = { from: clip(x.from, 80), subject: clip(x.subject, 140), date: isDate(x.emailDate) ? x.emailDate : '' };
  if (email.from || email.subject) it.email = email;
  const fee = Number(x.fee);
  if (it.kind === 'sale' && isFinite(fee) && fee > 0 && fee < 10000) it.fee = Math.round(fee * 100) / 100;
  if (it.kind === 'question') it.topic = TOPICS.includes(x.topic) ? x.topic : 'other';
  if (it.kind === 'sale' && !it.amount) return null;
  if (it.kind === 'brand' && !it.name) return null;
  if ((it.kind === 'bill' || it.kind === 'sub') && !(it.name && it.amount)) return null;
  if (['cancel', 'paid', 'change'].includes(it.kind) && !(it.name || it.billId)) return null;
  if (it.kind === 'change' && !it.amount) return null;
  return it;
}

/** What the email job needs to avoid repeats: waiting items, your bills, open to-dos and the brands already in Deals. */
function inboxView() {
  const w = store.wallet && Array.isArray(store.wallet.bills) ? store.wallet.bills : [];
  const pl = store.planner && Array.isArray(store.planner.todos) ? store.planner.todos : [];
  return {
    items: inbox.items.filter((i) => i.status === 'new'),
    lastRun: inbox.lastRun,
    bills: w.map((b) => ({ id: b.id, name: b.name, amount: b.amount, day: b.day, kind: b.kind, paid: Object.keys(b.paid || {}).sort().slice(-3) })),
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
  for (const x of list) {
    const it = cleanInboxItem(x);
    const key = clip(x && x.key, 120);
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
  inbox.lastRun = { at: new Date().toISOString(), added, by, summary: clip(body.summary, 300) };
  await writeJSON('inbox.json', inbox);
  return { ok: true, added, skipped };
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
  return {
    today,
    voice: lib.voice || {},
    remembered: arr(lib.notes).slice(-40).map((n) => ({ kind: n.kind, text: n.text, date: n.date })),
    numbers: (s.reviewer && s.reviewer.nums) || {},
    tiktok: { followers: prof.followers ?? null, likes: prof.likes ?? null, asOf: prof.date || (prof.fetchedAt || '').slice(0, 10) || null, topVideos: top.map((v) => ({ title: v.title, views: v.views })) },
    postingTarget: pr.target || null,
    posts: arr(pr.posts).filter((p) => String(p.date) >= since).map((p) => ({ date: p.date, title: p.title, posted: !!p.posted })),
    writerIdeas: arr(s.content && s.content.items).slice(-60).map((i) => ({ title: i.title, stage: ['idea', 'filming', 'edited', 'posted'][i.stage] || 'idea' })),
    scoutIdeas: arr(s.scout && s.scout.ideas).map((i) => ({ title: i.title, added: i.added, inWriter: !!i.sent })),
    products: arr(s.maker && s.maker.products).map((p) => ({ name: p.name, status: p.status, price: p.price })),
    sponsors: arr(s.deals && s.deals.deals).filter((d) => ['signed', 'posted', 'paid'].includes(d.stage)).map((d) => ({ brand: d.brand, what: d.what, stage: d.stage, due: d.due, code: d.code })),
    // Scripts he asked Writer for (write these and send them back with `for` set to the id), and the ones already written.
    scriptRequests: scriptItems().filter((i) => i.status === 'asked').map((i) => ({ id: i.id, title: i.title, ask: i.ask, date: i.date, hook: i.ideaId ? ideaHook(i.ideaId) : '' })),
    scripts: scriptItems().filter((i) => i.status !== 'asked').map((i) => ({ title: i.title, date: i.date, approved: i.status === 'ok' })),
  };
}

// ---- Writer's full scripts ----
// Saved under 'scripts': { v: 1, items: [{ id, title, date, postId, ideaId, status, ask, onScreen, say, shots, caption, notes, length, ad, by, asked, written, edited }] }.
// status: 'asked' (he asked for it, not written yet), 'draft' (written), 'ok' (he approved it).
// The weekly run and the script run send scripts here with the job token. The page changes them here too
// (never with a whole-key PUT), so a page left open can't wipe scripts a run added.
const scriptItems = () => (store.scripts && store.scripts.v === 1 ? arr(store.scripts.items) : []);
const ideaHook = (id) => clip((arr(store.content && store.content.items).find((i) => i.id === id) || {}).hook, 200);
/** Like clip, but keeps line breaks (a spoken script reads better in short lines). */
const clipLines = (x, n) => String(x ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const clipList = (x, max, n) => arr(x).slice(0, max).map((s) => clip(s, n)).filter(Boolean);
function scriptBody(x) {
  return { onScreen: clip(x.onScreen, 200), say: clipLines(x.say, 3000), shots: clipList(x.shots, 8, 200), caption: clip(x.caption, 600), notes: clipList(x.notes, 8, 300), length: clip(x.length, 20), ad: x.ad === true };
}

async function scriptsPost(body, job) {
  const items = scriptItems();
  const today = nyDay();
  const rid = () => crypto.randomBytes(6).toString('base64url').slice(0, 7);
  const find = (id) => items.find((i) => i.id === id);
  let added = 0;
  let updated = 0;
  let filled = 0;
  let skipped = 0;
  let err = '';

  for (const x of arr(body.scripts).slice(0, 14)) {
    const title = clip(x && x.title, 140);
    const b = x ? scriptBody(x) : null;
    if (!title || !b || !b.say) {
      skipped++;
      continue;
    }
    const date = isDate(x.date) ? x.date : '';
    const postId = clip(x.postId, 20);
    const asked = x.for ? find(clip(x.for, 20)) : null;
    const same = asked || items.find((i) => i.status !== 'asked' && ((postId && i.postId === postId) || (i.title.toLowerCase() === title.toLowerCase() && i.date === date)));
    if (same && same.status !== 'asked' && (same.status === 'ok' || same.edited)) {
      skipped++; // never write over one he approved or changed
      continue;
    }
    if (same) {
      Object.assign(same, b, { title, status: 'draft', written: today, by: job ? 'claude' : 'you' });
      if (date) same.date = date;
      if (postId) same.postId = postId;
      asked ? filled++ : updated++;
    } else {
      items.push({ id: rid(), title, date, postId, ideaId: clip(x.ideaId, 20), status: 'draft', ask: '', ...b, by: job ? 'claude' : 'you', asked: '', written: today, edited: '' });
      added++;
    }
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
    it.status = body.on === false ? 'draft' : 'ok';
    if (body.postId) it.postId = clip(body.postId, 20); // the Producer post approving it planned
  } else if (op === 'edit' && it && it.status !== 'asked') {
    if (typeof body.onScreen === 'string') it.onScreen = clip(body.onScreen, 200);
    if (typeof body.say === 'string') it.say = clipLines(body.say, 3000);
    if (typeof body.caption === 'string') it.caption = clip(body.caption, 600);
    it.edited = today;
  } else if (op === 'del' && it) items.splice(items.indexOf(it), 1);
  else if (op && op !== 'ask') err = it ? 'That one isn’t written yet.' : 'That script is gone. Reload the page.';

  // Keep three weeks back; undated ones go 30 days after they were written or asked for.
  const keepDated = nyDay(new Date(Date.now() - 21 * 864e5));
  const keepUndated = nyDay(new Date(Date.now() - 30 * 864e5));
  const kept = items.filter((i) => (i.date ? i.date >= keepDated : (i.written || i.asked || today) >= keepUndated)).slice(-80);
  store.scripts = { v: 1, items: kept };
  await writeJSON('store.json', store);
  return { ok: !err, error: err || undefined, added, updated, filled, skipped, scripts: store.scripts };
}

/** New research goes on top of Scout's list. Repeats (same title) are skipped; nothing is removed but the oldest extras. */
async function scoutAdd(body) {
  const sc = store.scout && store.scout.v === 1 ? store.scout : { v: 1, updated: '', ideas: [], notes: [] };
  sc.ideas = arr(sc.ideas);
  sc.notes = arr(sc.notes);
  const today = nyDay();
  const rid = () => crypto.randomBytes(6).toString('base64url').slice(0, 7);
  const have = new Set(sc.ideas.map((i) => String(i.title).toLowerCase()));
  const fresh = [];
  for (const x of arr(body.ideas).slice(0, 12)) {
    const title = clip(x && x.title, 140);
    if (!title || have.has(title.toLowerCase())) continue;
    have.add(title.toLowerCase());
    fresh.push({ id: rid(), title, hook: clip(x.hook, 200), why: clip(x.why, 300), rank: fresh.length + 1, added: today, sent: '' });
  }
  for (const i of sc.ideas) i.rank = (i.rank || 0) + fresh.length;
  sc.ideas = [...fresh, ...sc.ideas];
  // Keep 40 at most: drop the oldest ideas already sent to Writer first, then the oldest of the rest.
  while (sc.ideas.length > 40) {
    const sent = sc.ideas.map((i, n) => [i, n]).filter(([i]) => i.sent);
    const [, n] = sent.length ? sent[sent.length - 1] : [null, sc.ideas.length - 1];
    sc.ideas.splice(n, 1);
  }
  const notes = arr(body.notes).slice(0, 6).map((n) => clip(n && (n.text || n), 400)).filter(Boolean);
  sc.notes = [...sc.notes, ...notes.map((text) => ({ id: rid(), date: today, text }))].slice(-30);
  if (fresh.length || notes.length) sc.updated = today;
  store.scout = sc;
  await writeJSON('store.json', store);
  return { ok: true, added: fresh.length, skipped: arr(body.ideas).length - fresh.length, notes: notes.length };
}

// ---- Paper trader on real prices (runs as long as the server runs) ----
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
  const boot = { data: store, claude: !!claude, handle: HANDLE, trader: true, copy: true, pa: true, fx: true, inbox: { items: inbox.items.filter((i) => i.status === 'new'), lastRun: inbox.lastRun } };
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
    // POST /api/scout and POST /api/scripts; everything else needs the passcode cookie.
    const job = (p === '/api/inbox' || ((p === '/api/brief' || p === '/api/fx/week') && req.method === 'GET') || ((p === '/api/scout' || p === '/api/scripts') && req.method === 'POST')) && inboxAuthed(req);
    if (p === '/api/taps' && req.method === 'POST' && bearerIs(req, LINKS_KEY)) return send(res, 200, await tapsAdd(JSON.parse((await readBody(req, 5000)) || '{}')));
    if (!job && !authed(req)) return send(res, 401, 'Locked. Open this address with ?key=<your JARVIS_PASSCODE> once on this device.');

    if (p === '/api/brief' && req.method === 'GET') return send(res, 200, await brief());
    if (p === '/api/scout' && req.method === 'POST') return send(res, 200, await scoutAdd(JSON.parse((await readBody(req, 100_000)) || '{}')));
    if (p === '/api/scripts' && req.method === 'POST') return send(res, 200, await scriptsPost(JSON.parse((await readBody(req, 200_000)) || '{}'), job));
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
      // Keep handled items for 30 days, then drop them (their keys stay, so they don't come back).
      const cut = new Date(Date.now() - 30 * 864e5).toISOString();
      inbox.items = inbox.items.filter((i) => i.status === 'new' || (i.resolved || '') > cut);
      await writeJSON('inbox.json', inbox);
      return send(res, 200, { ok: true });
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

server.listen(PORT, HOST, () => {
  console.log(`Jarvis is running at ${LOCAL_ONLY ? `http://localhost:${PORT}` : PUBLIC_URL}`);
  console.log(`  Claude answers: ${claude ? `on (${MODEL})` : 'off (add ANTHROPIC_API_KEY to .env, then npm install)'}`);
  console.log(`  TikTok: live public stats for @${HANDLE}${TIKTOK_KEY ? ', official API configured' : ''}`);
  console.log('  Trading bot: paper money on real Solana prices (DexScreener + RugCheck)');
  console.log('  Copy bot: paper copy-trading of Solana wallets (finding and testing wallets first)');
  console.log(`  PO Bot: ${fxBot.state().configured ? 'paper calls and puts whenever the currency market is open, OANDA practice prices' : 'off (add OANDA_API_KEY and OANDA_ACCOUNT_ID)'}`);
  console.log(`  Price action bot: ${paBot.state().configured ? 'swing and day trades on its own Alpaca paper account' : 'off (add PA_ALPACA_API_KEY_ID and PA_ALPACA_API_SECRET_KEY)'}`);
});
