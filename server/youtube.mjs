// Posting finished cartoons to his YouTube channel, through Google's own sign-in and YouTube's official API.
// He signs in on Google's page, so Jarvis never sees a password. It asks for two things only: uploading videos, and
// reading the channel's name. It can't delete, edit or comment. It uploads only when he taps Post (see server.mjs).
// The key Google gives back stays in youtube.json on the server; the page only ever gets state().
import crypto from 'node:crypto';
import { open } from 'node:fs/promises';

const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];
const SIGN_IN = 15 * 60_000; // how long a sign-in page stays good
const TRIES = 5; // failures in a row, with nothing new arriving, before an upload gives up
const COMEDY = '23';
const RECONNECT = 'YouTube signed Jarvis out. Tap Connect YouTube and sign in again.';

const problem = (message, more) => Object.assign(new Error(message), more);
function words(reason) {
  if (reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED') return 'Google says YouTube isn’t turned on for your keys. In Google Cloud, enable “YouTube Data API v3”, wait 5 minutes, then try again.';
  if (reason === 'invalid_client' || reason === 'unauthorized_client') return 'Google didn’t accept the keys. Check YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in Railway.';
  if (reason === 'uploadLimitExceeded') return 'YouTube says this channel hit its upload limit. Try again tomorrow.';
  if (/quota|rateLimit/i.test(reason)) return 'That’s all the uploads Google allows for today. Try again tomorrow.';
  if (reason === 'youtubeSignupRequired') return 'That Google account has no YouTube channel yet. Make one, then connect again.';
  return `YouTube said no (${/^[\w ]{1,60}$/.test(reason) ? reason : 'no reason given'}).`;
}

export function createYouTube({ clientId = process.env.YOUTUBE_CLIENT_ID || '', secret = process.env.YOUTUBE_CLIENT_SECRET || '', publicUrl = '', base = process.env.YOUTUBE_API_URL || '', readJSON, writeJSON, fetchImpl = fetch, now = Date.now, chunk = 8 * 1024 * 1024, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const on = !!(clientId && secret);
  const at = (host, p) => (base || `https://${host}`) + p;
  // jobs: uploads under way, { [script id]: { url, cut, privacy } }, so one that was cut off carries on instead of posting twice.
  let rec = { v: 1, key: null, channel: null, asked: null, jobs: {}, posted: 0, error: '' };
  const save = () => writeJSON('youtube.json', rec);

  async function ask(url, opts = {}, ms = 45_000) {
    try {
      return await fetchImpl(url, { ...opts, signal: AbortSignal.timeout(ms) });
    } catch {
      throw problem('Couldn’t reach YouTube. Try again in a few minutes.', { down: true });
    }
  }
  /** Google's own word for what went wrong; its longer message is never shown. */
  async function why(r) {
    const e = ((await r.json().catch(() => null)) || {}).error;
    if (typeof e === 'string') return e;
    return String((e && ((e.errors && e.errors[0] && e.errors[0].reason) || e.status)) || `HTTP ${r.status}`);
  }
  async function trade(fields) {
    const r = await ask(at('oauth2.googleapis.com', '/token'), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: secret, ...fields }) });
    if (!r.ok) {
      const reason = await why(r);
      throw problem(words(reason), { reason });
    }
    return r.json();
  }

  /** A key that works right now; Google's run out after an hour and are renewed here. */
  async function key() {
    if (!rec.key) throw problem(rec.error || 'Tap Connect YouTube first.');
    if (now() < rec.key.until - 60_000) return rec.key.access;
    try {
      const j = await trade({ grant_type: 'refresh_token', refresh_token: rec.key.refresh });
      rec.key = { refresh: j.refresh_token || rec.key.refresh, access: j.access_token, until: now() + j.expires_in * 1000 };
    } catch (e) {
      if (e.reason !== 'invalid_grant') throw e;
      rec.key = null;
      rec.error = RECONNECT;
      await save();
      throw problem(RECONNECT);
    }
    await save();
    return rec.key.access;
  }

  /** Ask YouTube how much of an upload it has: { video } when it's finished, { next } when it isn't, { gone } when the link ran out. */
  async function answer(r) {
    if (r.status === 200 || r.status === 201) return { video: (await r.json()).id };
    if (r.status === 308) {
      const m = /-(\d+)$/.exec(r.headers.get('range') || '');
      return { next: m ? Number(m[1]) + 1 : 0 };
    }
    if (r.status === 404 || r.status === 410) return { gone: true };
    if (r.status >= 500 || r.status === 429) return { busy: true };
    throw problem(words(await why(r)), { final: true });
  }
  const send = async (url, headers, body) => ask(url, { method: 'PUT', headers: { authorization: `Bearer ${await key()}`, ...headers }, body }, 5 * 60_000).then(answer);
  const got = (url, size) => send(url, { 'content-range': `bytes */${size}`, 'content-length': '0' });

  /** Is this the answer to the sign-in he started, and still in time? */
  const asked = (params) => !!rec.asked && params.get('state') === rec.asked.state && now() - rec.asked.at <= SIGN_IN;

  return {
    async load() {
      const saved = await readJSON('youtube.json', null);
      if (saved && saved.v === 1) rec = { ...rec, ...saved, jobs: saved.jobs || {} };
    },

    /** What the page may know. */
    state: () => ({ on, connected: on && !!rec.key, channel: (rec.channel && rec.channel.title) || '', posted: rec.posted, error: rec.error }),

    /** Google's sign-in page, for him to open. */
    async start() {
      rec.asked = { state: crypto.randomBytes(32).toString('base64url'), at: now() };
      await save();
      const q = new URLSearchParams({ client_id: clientId, redirect_uri: `${publicUrl}/api/youtube/callback`, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'select_account consent', state: rec.asked.state });
      return `${at('accounts.google.com', '/o/oauth2/v2/auth')}?${q}`;
    },

    asked,

    /** Google sent him back. Only the sign-in he started counts, once. */
    async finish(params) {
      if (!asked(params)) return { ok: false, error: 'That sign-in page is too old. Tap Connect YouTube again.' };
      rec.asked = null;
      try {
        if (!params.get('code')) throw problem('The YouTube sign-in didn’t finish. Tap Connect YouTube to try again.');
        const j = await trade({ grant_type: 'authorization_code', code: params.get('code'), redirect_uri: `${publicUrl}/api/youtube/callback` });
        const may = String(j.scope || '').split(' ');
        if (!j.refresh_token || SCOPES.some((s) => !may.includes(s))) throw problem('Google didn’t give Jarvis permission. Connect again and leave both YouTube boxes ticked.');
        const r = await ask(at('www.googleapis.com', '/youtube/v3/channels?part=snippet&mine=true'), { headers: { authorization: `Bearer ${j.access_token}` } });
        if (!r.ok) throw problem(words(await why(r)));
        const c = ((await r.json()).items || [])[0];
        if (!c) throw problem(words('youtubeSignupRequired'));
        const same = rec.channel && rec.channel.id === c.id;
        Object.assign(rec, { key: { refresh: j.refresh_token, access: j.access_token, until: now() + j.expires_in * 1000 }, channel: { id: c.id, title: String((c.snippet && c.snippet.title) || 'your channel').slice(0, 100) }, error: '' });
        if (!same) Object.assign(rec, { jobs: {}, posted: 0 }); // another channel starts clean
      } catch (e) {
        rec.error = e.message;
      }
      await save();
      return { ok: !rec.error, error: rec.error };
    },

    /** Sign out here, and tell Google to cancel the key. */
    async disconnect() {
      const old = rec.key;
      Object.assign(rec, { key: null, error: '', jobs: {} });
      await save();
      if (old) await ask(at('oauth2.googleapis.com', '/revoke'), { method: 'POST', body: new URLSearchParams({ token: old.refresh }) }).catch(() => {});
    },

    /** Upload one video, in pieces: { id, cut, file, privacy: 'private'|'public', video: { title, description, tags } } → { video, privacy }.
     *  Called again after a failure or a restart, it carries on with the same upload. */
    async upload({ id, cut, file, privacy, video }, tell = () => {}) {
      if (privacy !== 'private' && privacy !== 'public') throw problem('Pick private or public.');
      const f = await open(file).catch(() => null);
      if (!f) throw problem('The video file isn’t here anymore.');
      const done = async (v, as) => {
        delete rec.jobs[id];
        rec.posted++;
        await save();
        tell(100);
        return { video: v, privacy: as };
      };
      const drop = async () => {
        delete rec.jobs[id];
        await save();
      };
      try {
        const { size } = await f.stat();
        let job = rec.jobs[id];
        let next = 0;
        if (job && job.cut === cut) {
          const g = await got(job.url, size); // it may have finished without us hearing
          if (g.video) return await done(g.video, job.privacy);
          if (g.gone) {
            await drop();
            throw problem('That upload ran out. Tap Try again to start it over.');
          }
          next = g.next || 0;
        }
        if (!job || job.cut !== cut || job.privacy !== privacy) {
          const body = JSON.stringify({ snippet: { ...video, categoryId: COMEDY }, status: { privacyStatus: privacy, selfDeclaredMadeForKids: false } });
          const r = await ask(at('www.googleapis.com', '/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status'), { method: 'POST', headers: { authorization: `Bearer ${await key()}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(size), 'x-upload-content-type': 'video/mp4' }, body });
          if (!r.ok) throw problem(words(await why(r)));
          const url = r.headers.get('location');
          if (!url) throw problem('YouTube didn’t start the upload. Try again.');
          job = rec.jobs[id] = { url, cut, privacy };
          next = 0;
          await save();
        }
        for (let bad = 0; ; ) {
          const buf = Buffer.alloc(Math.min(chunk, size - next));
          await f.read(buf, 0, buf.length, next);
          let a = await send(job.url, { 'content-type': 'video/mp4', 'content-range': `bytes ${next}-${next + buf.length - 1}/${size}` }, buf).catch((e) => {
            if (e.down) return { busy: true };
            throw e;
          });
          if (a.busy) {
            if (++bad >= TRIES) throw problem('YouTube isn’t answering right now. Tap Try again in a few minutes; it carries on where it stopped.');
            await wait(1000 * 2 ** bad);
            a = await got(job.url, size).catch((e) => {
              if (e.down) return { next };
              throw e;
            });
          }
          if (a.video) return await done(a.video, privacy);
          if (a.gone) {
            await drop();
            throw problem('That upload ran out. Tap Try again to start it over.');
          }
          if (a.next > next) bad = 0;
          next = a.next ?? next;
          tell(Math.min(99, Math.round((next / size) * 100)));
        }
      } catch (e) {
        if (e.final) await drop();
        throw e;
      } finally {
        await f.close();
      }
    },
  };
}
