/* Shared helpers: storage, formatting, math, and a small canvas line chart. */
(function () {
  'use strict';
  const CM = (window.CM = window.CM || {});
  CM.panels = CM.panels || {};

  /*
   * Storage. In the browser alone, data lives in localStorage. When the page is served by
   * server/server.mjs, the server injects window.__JARVIS_SERVER__ with the saved data and
   * every write is also sent back to the server, so phone and computer share one record.
   */
  const SERVER = window.__JARVIS_SERVER__ || null;
  CM.server = SERVER;
  const pushTimers = {};
  const edits = {}; // bumped on every set or send, so a read that raced a local change is thrown away
  const sending = {}; // changes still on their way to the server, per key
  CM.store = {
    get(key, fallback) {
      if (SERVER && SERVER.data && Object.prototype.hasOwnProperty.call(SERVER.data, key)) return SERVER.data[key];
      try {
        const raw = localStorage.getItem('cm:' + key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      edits[key] = (edits[key] || 0) + 1;
      try {
        localStorage.setItem('cm:' + key, JSON.stringify(value));
      } catch (e) {
        /* storage unavailable: keep running in memory */
      }
      if (!SERVER) return;
      SERVER.data = SERVER.data || {};
      SERVER.data[key] = value;
      clearTimeout(pushTimers[key]);
      pushTimers[key] = setTimeout(() => {
        delete pushTimers[key];
        fetch('/api/kv/' + encodeURIComponent(key), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(value),
        }).catch(() => {});
      }, 800);
    },
    /**
     * Fetch the server's current copy of one key, for records a scheduled job can add to while a
     * page is open. Resolves to null (keep what you have) without a server, while a local change is
     * still waiting to be sent, or if one is made before the answer comes back.
     */
    pull(key) {
      if (!SERVER || pushTimers[key] || sending[key]) return Promise.resolve(null);
      const at = edits[key] || 0;
      return fetch('/api/kv/' + encodeURIComponent(key))
        .then((r) => (r.ok ? r.json() : null))
        .then((v) => {
          if (v == null || pushTimers[key] || sending[key] || (edits[key] || 0) !== at) return null;
          CM.store.keep(key, v);
          return v;
        })
        .catch(() => null);
    },
    /**
     * Send one change to a record the server keeps (POST url with body). Resolves to the server's answer
     * plus `last`: true when no other change to this key is still on its way, so the page should take
     * the copy it sent back (an earlier answer would undo a change the page already shows).
     */
    send(key, url, body) {
      if (!SERVER) return Promise.resolve({ ok: false, error: 'This needs the Jarvis server. Open Jarvis from its web address.', last: true });
      sending[key] = (sending[key] || 0) + 1;
      edits[key] = (edits[key] || 0) + 1;
      return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        .then((r) => r.json().catch(() => ({})).then((j) => ({ ...j, ok: r.ok && j.ok !== false, error: j.error || (r.ok ? '' : 'Couldn’t save. Check your connection and try again.') })))
        .catch(() => ({ ok: false, error: 'Couldn’t reach Jarvis. Try again in a moment.' }))
        .then((j) => {
          sending[key]--;
          edits[key]++;
          return { ...j, last: !sending[key] };
        });
    },
    /** Remember a copy the server sent back, without sending it again (for keys the server owns). */
    keep(key, v) {
      if (SERVER) {
        SERVER.data = SERVER.data || {};
        SERVER.data[key] = v;
      }
      try {
        localStorage.setItem('cm:' + key, JSON.stringify(v));
      } catch (e) {
        /* storage unavailable */
      }
    },
  };

  const pad = (n) => String(n).padStart(2, '0');
  const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

  CM.fmt = {
    pad,
    usd: (n) => (n < 0 ? '-$' : '$') + nf2.format(Math.abs(n)),
    usd0: (n) => (n < 0 ? '-$' : '$') + nf0.format(Math.abs(n)),
    signed: (n) => (n >= 0 ? '+$' : '-$') + nf2.format(Math.abs(n)),
    pct: (n, d = 1) => (n >= 0 ? '+' : '') + (n * 100).toFixed(d) + '%',
    hm: (ts) => {
      const d = new Date(ts);
      return pad(d.getHours()) + ':' + pad(d.getMinutes());
    },
    hms: (ts) => {
      const d = new Date(ts);
      return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    },
    mmss: (s) => {
      s = Math.max(0, Math.round(s));
      return Math.floor(s / 60) + ':' + pad(s % 60);
    },
    dur: (s) => {
      s = Math.max(0, Math.round(s));
      return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + pad(s % 60) + 's';
    },
  };

  CM.esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  CM.clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  /* Calendar days as 'YYYY-MM-DD' in local time, for the desks that plan days (School, Planner, Producer, Wallet). */
  const dkey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dparse = (k) => {
    const [y, m, d] = String(k).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  };
  CM.day = {
    key: dkey,
    today: () => dkey(),
    parse: dparse,
    add: (k, n) => {
      const d = dparse(k);
      d.setDate(d.getDate() + n);
      return dkey(d);
    },
    /** Whole days from a to b (b later is positive). */
    diff: (a, b) => Math.round((dparse(b) - dparse(a)) / 864e5),
    valid: (k) => /^\d{4}-\d{2}-\d{2}$/.test(String(k)) && !isNaN(dparse(k)),
    /** 'Today', 'Tomorrow', 'Yesterday', 'Thu', or 'Thu Dec 18' further out. */
    label(k) {
      const n = CM.day.diff(dkey(), k);
      if (n === 0) return 'Today';
      if (n === 1) return 'Tomorrow';
      if (n === -1) return 'Yesterday';
      const d = dparse(k);
      const wd = d.toLocaleDateString('en-US', { weekday: 'short' });
      return n > 1 && n < 7 ? wd : `${wd} ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
    },
    /** Like label, but lower case for today/tomorrow/yesterday, for use mid-sentence. */
    rel(k) {
      const l = CM.day.label(k);
      return /^(Today|Tomorrow|Yesterday)$/.test(l) ? l.toLowerCase() : l;
    },
    /** Monday of the week holding k. */
    weekStart(k = dkey()) {
      const d = dparse(k);
      return CM.day.add(k, -((d.getDay() + 6) % 7));
    },
  };
  CM.uid = () => Math.random().toString(36).slice(2, 9);
  /** Copy text to the clipboard. Resolves true when it worked. */
  CM.copy = (text) =>
    navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(String(text)).then(() => true, () => false) : Promise.resolve(false);
  /** Save text as a file on this device (for CSV exports). */
  CM.download = (name, text, type = 'text/csv') => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  /** A dollar amount typed by hand ('$1,200.50', '25') as a number, or null. */
  CM.money = (v) => {
    const n = parseFloat(String(v == null ? '' : v).replace(/[$,\s]/g, ''));
    return isFinite(n) ? Math.round(n * 100) / 100 : null;
  };
  /** The link if it is a plain https:// address, else ''. */
  CM.https = (u) => {
    u = String(u || '').trim();
    return /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : '';
  };

  CM.gauss = () => {
    let u = 0;
    let v = 0;
    while (!u) u = Math.random();
    while (!v) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  function erf(x) {
    const s = Math.sign(x);
    x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  CM.normCdf = (x) => 0.5 * (1 + erf(x / Math.SQRT2));

  CM.hexA = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };

  /** Size a canvas to its CSS box at device pixel ratio and return a ready context. */
  CM.canvas = (cv) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = cv.getBoundingClientRect();
    const w = Math.max(1, r.width);
    const h = Math.max(1, r.height);
    const W = Math.round(w * dpr);
    const H = Math.round(h * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  };

  const MONO = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
  const UI = '"Instrument Sans", "Helvetica Neue", Arial, sans-serif';
  CM.FONTS = { MONO, UI };

  /**
   * Area line chart. pts: [{x, y}]. Options: color, yFmt, xFmt, xMin, xMax, yMin, yMax,
   * ref (horizontal reference value), refFrom (x where ref starts), refColor, refLabel,
   * shade ([x0, x1] highlighted band), empty (message when fewer than two points).
   */
  CM.lineChart = (cv, pts, o = {}) => {
    const { ctx, w, h } = CM.canvas(cv);
    ctx.clearRect(0, 0, w, h);
    const color = o.color || '#5fe0c8';
    if (!pts || pts.length < 2) {
      ctx.fillStyle = '#8b8a85';
      ctx.font = '13px ' + UI;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(o.empty || 'No data yet', w / 2, h / 2);
      return;
    }
    const padL = 6;
    const padR = o.yFmt ? 70 : 8;
    const padT = 10;
    const padB = o.xFmt ? 24 : 8;
    const x0 = o.xMin != null ? o.xMin : pts[0].x;
    const x1 = o.xMax != null ? o.xMax : pts[pts.length - 1].x;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of pts) {
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
    if (o.ref != null) {
      y0 = Math.min(y0, o.ref);
      y1 = Math.max(y1, o.ref);
    }
    // Flat data (like a follower count that hasn't moved) gets a visible band instead of
    // a hairline range whose axis labels would all round to the same number.
    const minSpan = Math.max(2, Math.abs(y1) * 0.004);
    if (y1 - y0 < minSpan) {
      const c = (y0 + y1) / 2;
      y0 = c - minSpan / 2;
      y1 = c + minSpan / 2;
    }
    const pad = (y1 - y0) * 0.14;
    y0 = o.yMin != null ? o.yMin : y0 - pad;
    y1 = o.yMax != null ? o.yMax : y1 + pad;
    const X = (x) => padL + ((x - x0) / (x1 - x0 || 1)) * (w - padL - padR);
    const Y = (y) => padT + (1 - (y - y0) / (y1 - y0)) * (h - padT - padB);

    ctx.font = '10px ' + MONO;
    ctx.lineWidth = 1;
    if (o.shade) {
      const a = Math.max(padL, X(o.shade[0]));
      const b = Math.min(w - padR, X(o.shade[1]));
      ctx.fillStyle = 'rgba(255,176,59,0.045)';
      ctx.fillRect(a, padT, b - a, h - padT - padB);
    }
    const ticks = o.yTicks || 4;
    for (let i = 0; i <= ticks; i++) {
      const v = y0 + ((y1 - y0) * i) / ticks;
      const yy = Math.round(Y(v)) + 0.5;
      ctx.strokeStyle = 'rgba(236,232,223,0.07)';
      ctx.beginPath();
      ctx.moveTo(padL, yy);
      ctx.lineTo(w - padR, yy);
      ctx.stroke();
      if (o.yFmt) {
        ctx.fillStyle = '#6f6e69';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(o.yFmt(v), w - padR + 8, yy);
      }
    }
    if (o.xFmt) {
      ctx.fillStyle = '#6f6e69';
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'center';
      for (let i = 0; i <= 3; i++) {
        const v = x0 + ((x1 - x0) * i) / 3;
        const xx = CM.clamp(X(v), padL + 18, w - padR - 18);
        ctx.fillText(o.xFmt(v), xx, h - 6);
      }
    }

    const path = () => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const xx = X(pts[i].x);
        const yy = Y(pts[i].y);
        if (i) ctx.lineTo(xx, yy);
        else ctx.moveTo(xx, yy);
      }
    };
    const g = ctx.createLinearGradient(0, padT, 0, h - padB);
    g.addColorStop(0, CM.hexA(color, 0.26));
    g.addColorStop(1, CM.hexA(color, 0));
    path();
    ctx.lineTo(X(pts[pts.length - 1].x), h - padB);
    ctx.lineTo(X(pts[0].x), h - padB);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    path();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    if (o.ref != null) {
      const rc = o.refColor || '#ffb03b';
      const yy = Math.round(Y(o.ref)) + 0.5;
      ctx.strokeStyle = rc;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(o.refFrom != null ? Math.max(padL, X(o.refFrom)) : padL, yy);
      ctx.lineTo(w - padR, yy);
      ctx.stroke();
      ctx.setLineDash([]);
      if (o.refLabel && o.yFmt) {
        const txt = o.refLabel;
        ctx.font = '600 10px ' + MONO;
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillStyle = rc;
        ctx.fillRect(w - padR + 2, yy - 8, tw, 16);
        ctx.fillStyle = '#0b0b0d';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, w - padR + 7, yy);
      }
    }
    const L = pts[pts.length - 1];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(X(L.x), Y(L.y), 3.2, 0, Math.PI * 2);
    ctx.fill();
  };
})();
