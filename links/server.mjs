// Link page: the public page behind the link in your TikTok bio. No passcode, no cookies.
// It serves one page and counts visits and taps (no names, no cookies, just totals per day), then
// sends the totals to Jarvis (POST /api/taps with LINKS_KEY), where they show on the Deals desk.
//
// Settings (Railway variables on this service):
//   JARVIS_URL    where Jarvis runs, e.g. https://jarvis-production-xxxx.up.railway.app
//   LINKS_KEY     the same long random key as on the Jarvis service
//   PLAYBOOK_URL  the Payhip product link, once it's listed (until then the page says "coming soon")
//   PLAYBOOK_NOTE optional line under the price, e.g. "Launch week: $19 with code FIRSTMEET"
// Run: node server.mjs (PORT defaults to 3100)

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3100;
const JARVIS_URL = String(process.env.JARVIS_URL || '').replace(/\/$/, '');
const LINKS_KEY = process.env.LINKS_KEY || '';
const PLAYBOOK_URL = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>]*)?$/i.test(process.env.PLAYBOOK_URL || '') ? process.env.PLAYBOOK_URL : '';
const PLAYBOOK_NOTE = String(process.env.PLAYBOOK_NOTE || '').slice(0, 120);
const NAMES = ['raw', 'playbook', 'tiktok'];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nyDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);

const template = await readFile(path.join(DIR, 'index.html'), 'utf8');
const playbookBlock = PLAYBOOK_URL
  ? `<a class="btn" href="${esc(PLAYBOOK_URL)}" data-tap="playbook">Get the Playbook · $25</a>${PLAYBOOK_NOTE ? `<p class="note">${esc(PLAYBOOK_NOTE)}</p>` : ''}`
  : '<span class="btn off" aria-disabled="true">Coming soon</span><p class="note">Follow on TikTok so you catch the launch.</p>';
const page = template.replace('<!--PLAYBOOK-->', playbookBlock);

// ---- counting ----
let pending = {}; // { day: { view, raw, ... } } not yet sent to Jarvis
const recent = new Map(); // ip|name -> time, so one person tapping again doesn't count twice
const BOT = /bot|crawl|spider|preview|facebookexternalhit|slurp|curl|wget|python|headless|monitor/i;
function count(name, req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const k = ip + '|' + name;
  const now = Date.now();
  if (recent.has(k) && now - recent.get(k) < 10 * 60 * 1000) return;
  recent.set(k, now);
  if (recent.size > 20000) for (const [key, t] of recent) if (now - t > 10 * 60 * 1000) recent.delete(key);
  const day = nyDay();
  const row = (pending[day] = pending[day] || {});
  row[name] = (row[name] || 0) + 1;
}
async function flush() {
  if (!JARVIS_URL || LINKS_KEY.length < 24 || !Object.keys(pending).length) return;
  const batch = pending;
  pending = {};
  try {
    const r = await fetch(JARVIS_URL + '/api/taps', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + LINKS_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ days: batch }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
  } catch (e) {
    // Put the counts back to send next time (only the last few days, so it can't grow forever).
    for (const [day, row] of Object.entries(batch)) {
      const to = (pending[day] = pending[day] || {});
      for (const [n, v] of Object.entries(row)) to[n] = (to[n] || 0) + v;
    }
    const keep = Object.keys(pending).sort().slice(-7);
    pending = Object.fromEntries(keep.map((d) => [d, pending[d]]));
    console.error('Could not send counts to Jarvis:', e.message);
  }
}
setInterval(flush, 60 * 1000).unref();
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => flush().finally(() => process.exit(0)));

const HEADERS = {
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

http
  .createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/' && (req.method === 'GET' || req.method === 'HEAD')) {
      if (req.method === 'GET' && !BOT.test(req.headers['user-agent'] || '')) count('view', req);
      res.writeHead(200, { ...HEADERS, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(req.method === 'HEAD' ? undefined : page);
    }
    if (p === '/t' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => {
        body += c;
        if (body.length > 50) req.destroy();
      });
      req.on('end', () => {
        const name = body.trim();
        if (NAMES.includes(name) && !BOT.test(req.headers['user-agent'] || '')) count(name, req);
        res.writeHead(204, HEADERS);
        res.end();
      });
      return;
    }
    if (p === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('ok');
    }
    res.writeHead(302, { location: '/' });
    res.end();
  })
  .listen(PORT, () => console.log(`Link page on port ${PORT}${JARVIS_URL && LINKS_KEY ? ', sending counts to Jarvis' : ', counts not sent (JARVIS_URL or LINKS_KEY missing)'}`));
