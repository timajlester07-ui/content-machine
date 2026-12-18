/*
 * Career desk rules, shared by the page (js/panels/career.js) and the server (loaded in a vm sandbox by
 * server/career.mjs), so a change works the same in both places.
 *
 * The record (store.career, v 1):
 *   profile    { name, city, phone, email, linkedin }: only on the résumé print page and the apply page
 *   school     { name, place, degree, grad 'YYYY-MM', gpa, coursework[] }
 *   experience [{ id, section 'work'|'venture', title, org, place, from, to, bullets [{ id, text }] }]
 *   skills, wins [{ id, text }]: wins are true facts that aren't on the résumé yet
 *   answers    his standard answers (work authorization, start dates, hours, self-ID ...), filled once
 *   targets    { kinds, where { city, remote }, fields, companies[], never[] (normalized orgs), perDay, weekly }
 *   jobs       [{ id, key, title, org, place, where 'city'|'remote', kind, url, source, applyOn, posted, deadline,
 *                 pay, score, why[], gaps[], status, want, pack, prep, applied, followUp { due, done },
 *                 interview { date, note }, history [{ at, from, to, by 'you'|'job'|'email' }] }]
 *   seen       { keys[], urls[] }: every job ever added, so a skipped or archived one never comes back
 *   lastRun    { at, found, drafted, summary } from the daily Career check
 *
 * A pack's résumé bullets, skills and coursework must come from the master file; only he rewords a bullet.
 * Nothing here submits anything: Approve is his tap, and the apply page shows APPROVED only after it.
 */
(function (CM) {
  'use strict';
  const KINDS = ['intern', 'parttime', 'fulltime'];
  const STATUSES = ['new', 'ready', 'approved', 'applied', 'interview', 'offer', 'no', 'skipped', 'closed'];
  const SOURCES = ['linkedin', 'indeed', 'handshake', 'company', 'web'];
  const APPLY_ON = ['company', 'linkedin', 'indeed', 'handshake'];
  const EMAIL_KINDS = ['applied', 'interview', 'rejected', 'offer'];
  const FIELDS = ['accounting', 'finance', 'banking'];
  const SECTIONS = ['work', 'venture'];
  const ANSWER_KEYS = ['authorized', 'sponsorship', 'startIntern', 'startPart', 'startFull', 'hours', 'relocate', 'howHeard', 'selfId'];
  const SELF_ID = "I don't wish to answer";
  const FOLLOW_DAYS = 5;
  const ID = /^[a-z0-9]{1,20}$/i;
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const MONTH = /^\d{4}-\d{2}$/;

  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const arr = (x) => (Array.isArray(x) ? x : []);
  const has = (b, k) => Object.prototype.hasOwnProperty.call(b, k);
  /** One line of text: no control characters, single spaces, trimmed and cut to n. */
  const str = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  /** Text that may keep its line breaks (answers, notes). */
  const para = (x, n) =>
    String(x ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, n);
  /** A list from an array or a comma string, each item cleaned and cut. */
  const list = (x, max, each) => (Array.isArray(x) ? x : typeof x === 'string' ? x.split(',') : []).map((s) => str(s, each)).filter(Boolean).slice(0, max);
  const uniq = (xs) => [...new Set(xs)];
  const ok = () => ({ ok: true });
  const fail = (error) => ({ ok: false, error });

  function addDays(day, n) {
    const [y, m, d] = String(day).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  const words = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const SUFFIX = new Set(['inc', 'llc', 'corp', 'corporation', 'co', 'company', 'ltd', 'plc']);
  /** A company name for matching: lowercase, no punctuation, without Inc, LLC, Corp and the like at the end. */
  function normOrg(s) {
    const w = words(s);
    while (w.length > 1 && SUFFIX.has(w[w.length - 1])) w.pop();
    return w.join(' ');
  }
  /** One posting, whichever site it came from: company, title, kind of work and where. */
  const keyOf = (j) => [normOrg(j.org), words(j.title).join(' '), j.kind || '', j.where || ''].join('|');

  const gpaOk = (g) => g === '' || (isFinite(Number(g)) && Number(g) >= 0 && Number(g) <= 4);
  const intIn = (x, lo, hi) => Number.isInteger(Number(x)) && Number(x) >= lo && Number(x) <= hi && String(x).trim() !== '';
  const cleanItem = (x, n) => (ID.test(obj(x).id) && str(x.text, n) ? { id: x.id, text: str(x.text, n) } : null);
  function cleanExp(x) {
    const e = obj(x);
    if (!ID.test(e.id) || !str(e.title, 80) || !str(e.org, 80)) return null;
    return {
      id: e.id,
      section: SECTIONS.includes(e.section) ? e.section : 'work',
      title: str(e.title, 80),
      org: str(e.org, 80),
      place: str(e.place, 80),
      from: str(e.from, 20),
      to: str(e.to, 20),
      bullets: arr(e.bullets).map((b) => cleanItem(b, 300)).filter(Boolean),
    };
  }
  function cleanTargets(x) {
    const t = obj(x);
    const kinds = arr(t.kinds).filter((k) => KINDS.includes(k));
    const fields = list(t.fields, 10, 30);
    const where = obj(t.where);
    return {
      kinds: kinds.length ? uniq(kinds) : KINDS.slice(),
      where: { city: str(where.city, 80), remote: where.remote !== false },
      fields: fields.length ? fields : FIELDS.slice(),
      companies: list(t.companies, 40, 80),
      never: uniq(list(t.never, 200, 80).map(normOrg).filter(Boolean)),
      perDay: intIn(t.perDay, 1, 10) ? Number(t.perDay) : 3,
      weekly: intIn(t.weekly, 1, 30) ? Number(t.weekly) : 5,
    };
  }

  /** Any saved value to a v1 record; old valid data is kept, junk is dropped. */
  function migrate(v) {
    const o = obj(v);
    const p = obj(o.profile);
    const s = obj(o.school);
    const a = obj(o.answers);
    const seen = obj(o.seen);
    const answers = {};
    for (const k of ANSWER_KEYS) answers[k] = str(a[k], 300);
    if (!answers.selfId) answers.selfId = SELF_ID;
    return {
      v: 1,
      profile: { name: str(p.name, 120), city: str(p.city, 120), phone: str(p.phone, 120), email: str(p.email, 120), linkedin: str(p.linkedin, 120) },
      school: { name: str(s.name, 80), place: str(s.place, 80), degree: str(s.degree, 80), grad: MONTH.test(s.grad) ? s.grad : '', gpa: gpaOk(str(s.gpa, 5)) ? str(s.gpa, 5) : '', coursework: list(s.coursework, 12, 60) },
      experience: arr(o.experience).map(cleanExp).filter(Boolean),
      skills: arr(o.skills).map((x) => cleanItem(x, 60)).filter(Boolean),
      wins: arr(o.wins).map((x) => cleanItem(x, 300)).filter(Boolean),
      answers,
      targets: cleanTargets(o.targets),
      jobs: arr(o.jobs)
        .filter((j) => ID.test(obj(j).id) && str(j.title, 120) && STATUSES.includes(j.status))
        .map((j) => Object.assign({}, j, { history: arr(j.history) })),
      seen: { keys: arr(seen.keys).filter((k) => typeof k === 'string').slice(-2000), urls: arr(seen.urls).filter((k) => typeof k === 'string').slice(-2000) },
      lastRun: o.lastRun && typeof o.lastRun === 'object' ? o.lastRun : null,
    };
  }

  // ---------- helpers on a record ----------
  const bulletIds = (c) => c.experience.flatMap((e) => e.bullets.map((b) => b.id));
  const findBullet = (c, id) => {
    for (const e of c.experience) for (const b of e.bullets) if (b.id === id) return b;
    return null;
  };
  const takenId = (c, id) => c.experience.some((e) => e.id === id) || bulletIds(c).includes(id) || c.skills.some((x) => x.id === id) || c.wins.some((x) => x.id === id);
  const pickId = (c, b, newId) => {
    if (b.id != null && !ID.test(b.id)) return null;
    const id = b.id || newId();
    return ID.test(id) && !takenId(c, id) ? id : null;
  };
  const unlocked = (j) => j.status === 'new' || j.status === 'ready';
  /** Take bullet ids out of every pack he hasn't approved or sent. */
  function dropFromPacks(c, ids) {
    for (const j of c.jobs) {
      if (!j.pack || !unlocked(j)) continue;
      j.pack.bullets = arr(j.pack.bullets).filter((x) => !ids.includes(x));
      for (const id of ids) if (j.pack.edits) delete j.pack.edits[id];
    }
  }
  function move(j, to, by, today) {
    j.history = arr(j.history);
    j.history.push({ at: today, from: j.status, to, by });
    j.status = to;
  }
  /** Answers from the job or from him: up to 6 of { q, a }. Null if any is malformed. */
  function cleanAnswers(x) {
    if (!Array.isArray(x) || x.length > 6) return null;
    const out = [];
    for (const it of x) {
      const q = str(obj(it).q, 200);
      const a = para(obj(it).a, 1200);
      if (!q || !a) return null;
      out.push({ q, a });
    }
    return out;
  }
  /** A note: { subject ≤ 120, body 1–600 }. Null if malformed. */
  function cleanMsg(x) {
    const m = obj(x);
    const body = para(m.body, 600);
    return body ? { subject: str(m.subject, 120), body } : null;
  }

  // ---------- the page's changes ----------
  const job = (c, b) => c.jobs.find((j) => j.id === b.id);
  const GONE = 'That job is gone. Reload the page.';
  const NOPE = 'Can’t move that job there.';
  const EDIT_FIRST = 'Tap Edit first.';
  function canMove(from, to) {
    if (to === 'skipped' || to === 'closed') return ['new', 'ready', 'approved'].includes(from);
    if (to === 'new') return ['skipped', 'closed'].includes(from);
    if (to === 'ready') return from === 'approved';
    if (['interview', 'offer', 'no'].includes(to)) return ['applied', 'interview', 'offer', 'no'].includes(from) && from !== to;
    return false;
  }
  const withJob = (fn) => (c, b, today, newId) => {
    const j = job(c, b);
    return j ? fn(c, b, today, j, newId) : fail(GONE);
  };
  const withPack = (fn) =>
    withJob((c, b, today, j) => {
      if (j.status !== 'ready' || !j.pack) return fail(EDIT_FIRST);
      const r = fn(c, b, today, j);
      if (r.ok) j.pack.edited = true;
      return r;
    });

  const OPS = {
    'profile.set'(c, b) {
      if (has(b, 'linkedin') && str(b.linkedin, 120) && !/^https:\/\//.test(str(b.linkedin, 120))) return fail('The LinkedIn link needs to start with https://');
      for (const k of ['name', 'city', 'phone', 'email', 'linkedin']) if (has(b, k)) c.profile[k] = str(b[k], 120);
      return ok();
    },
    'school.set'(c, b) {
      if (has(b, 'grad') && str(b.grad, 7) && !MONTH.test(str(b.grad, 7))) return fail('Graduation needs a month, like 2027-12.');
      if (has(b, 'gpa') && !gpaOk(str(b.gpa, 5))) return fail('GPA must be between 0 and 4.0.');
      for (const k of ['name', 'place', 'degree']) if (has(b, k)) c.school[k] = str(b[k], 80);
      if (has(b, 'grad')) c.school.grad = str(b.grad, 7);
      if (has(b, 'gpa')) c.school.gpa = str(b.gpa, 5);
      if (has(b, 'coursework')) c.school.coursework = list(b.coursework, 12, 60);
      return ok();
    },
    'exp.add'(c, b, today, newId) {
      if (has(b, 'section') && !SECTIONS.includes(b.section)) return fail('Pick work or a venture.');
      const id = pickId(c, b, newId);
      const e = cleanExp(Object.assign({}, b, { id, bullets: [] }));
      if (!id || !e) return fail('Needs a title and an employer.');
      c.experience.push(e);
      return ok();
    },
    'exp.set'(c, b) {
      const e = c.experience.find((x) => x.id === b.id);
      if (!e) return fail('That entry is gone. Reload the page.');
      if (has(b, 'section') && !SECTIONS.includes(b.section)) return fail('Pick work or a venture.');
      if ((has(b, 'title') && !str(b.title, 80)) || (has(b, 'org') && !str(b.org, 80))) return fail('Needs a title and an employer.');
      if (has(b, 'section')) e.section = b.section;
      for (const k of ['title', 'org', 'place']) if (has(b, k)) e[k] = str(b[k], 80);
      for (const k of ['from', 'to']) if (has(b, k)) e[k] = str(b[k], 20);
      return ok();
    },
    'exp.drop'(c, b) {
      const e = c.experience.find((x) => x.id === b.id);
      if (!e) return fail('That entry is gone. Reload the page.');
      dropFromPacks(c, e.bullets.map((x) => x.id));
      c.experience = c.experience.filter((x) => x !== e);
      return ok();
    },
    'bullet.add'(c, b, today, newId) {
      const e = c.experience.find((x) => x.id === b.expId);
      if (!e) return fail('That job isn’t in your master file.');
      const text = str(b.text, 300);
      const id = pickId(c, b, newId);
      if (!text || !id) return fail('Type the bullet first.');
      e.bullets.push({ id, text });
      return ok();
    },
    'bullet.set'(c, b) {
      const x = findBullet(c, b.id);
      if (!x) return fail('That bullet is gone. Reload the page.');
      if (!str(b.text, 300)) return fail('Type the bullet first.');
      x.text = str(b.text, 300);
      return ok();
    },
    'bullet.drop'(c, b) {
      if (!findBullet(c, b.id)) return fail('That bullet is gone. Reload the page.');
      for (const e of c.experience) e.bullets = e.bullets.filter((x) => x.id !== b.id);
      dropFromPacks(c, [b.id]);
      return ok();
    },
    'skill.add'(c, b, today, newId) {
      const id = pickId(c, b, newId);
      if (!id || !str(b.text, 60)) return fail('Type the skill first.');
      c.skills.push({ id, text: str(b.text, 60) });
      return ok();
    },
    'skill.drop'(c, b) {
      c.skills = c.skills.filter((x) => x.id !== b.id);
      for (const j of c.jobs) if (j.pack && unlocked(j)) j.pack.skills = arr(j.pack.skills).filter((x) => x !== b.id);
      return ok();
    },
    'win.add'(c, b, today, newId) {
      const id = pickId(c, b, newId);
      if (!id || !str(b.text, 300)) return fail('Type the win first.');
      c.wins.push({ id, text: str(b.text, 300) });
      return ok();
    },
    'win.drop'(c, b) {
      c.wins = c.wins.filter((x) => x.id !== b.id);
      return ok();
    },
    'answers.set'(c, b) {
      for (const k of ANSWER_KEYS) if (has(b, k)) c.answers[k] = str(b[k], 300);
      if (!c.answers.selfId) c.answers.selfId = SELF_ID;
      return ok();
    },
    'targets.set'(c, b) {
      const t = c.targets;
      let kinds = null;
      if (has(b, 'kinds')) {
        kinds = uniq(arr(b.kinds).filter((k) => KINDS.includes(k)));
        if (!kinds.length) return fail('Pick at least one kind of work.');
      }
      if (has(b, 'perDay') && !intIn(b.perDay, 1, 10)) return fail('Applications a day must be 1 to 10.');
      if (has(b, 'weekly') && !intIn(b.weekly, 1, 30)) return fail('The weekly goal must be 1 to 30.');
      if (kinds) t.kinds = kinds;
      if (has(b, 'city')) t.where.city = str(b.city, 80);
      if (has(b, 'remote')) t.where.remote = !!b.remote;
      if (has(b, 'companies')) t.companies = list(b.companies, 40, 80);
      if (has(b, 'perDay')) t.perDay = Number(b.perDay);
      if (has(b, 'weekly')) t.weekly = Number(b.weekly);
      return ok();
    },
    'never.add'(c, b, today) {
      const n = normOrg(b.org);
      if (!n) return fail('Which company?');
      if (!c.targets.never.includes(n)) c.targets.never.push(n);
      for (const j of c.jobs) if (normOrg(j.org) === n && ['new', 'ready', 'approved'].includes(j.status)) move(j, 'skipped', 'you', today);
      return ok();
    },
    'never.drop'(c, b) {
      const n = normOrg(b.org);
      c.targets.never = c.targets.never.filter((x) => x !== n);
      return ok();
    },
    'job.status': withJob((c, b, today, j) => {
      if (!STATUSES.includes(b.to) || !canMove(j.status, b.to)) return fail(NOPE);
      move(j, b.to === 'new' && j.pack ? 'ready' : b.to, 'you', today);
      return ok();
    }),
    'job.want': withJob((c, b, today, j) => {
      if (j.status !== 'new') return fail('Only a new match can ask for an application.');
      j.want = true;
      return ok();
    }),
    'job.approve': withJob((c, b, today, j) => {
      if (j.status !== 'ready' || !j.pack) return fail('Approve needs an application to proofread.');
      move(j, 'approved', 'you', today);
      return ok();
    }),
    'job.applied': withJob((c, b, today, j) => {
      if (!['new', 'ready', 'approved'].includes(j.status)) return fail(NOPE);
      const day = DAY.test(b.date) ? b.date : today;
      move(j, 'applied', 'you', today);
      j.applied = day;
      j.followUp = { due: addDays(day, FOLLOW_DAYS), done: false };
      return ok();
    }),
    'job.followed': withJob((c, b, today, j) => {
      if (!j.followUp) return fail('There’s no follow-up on that one.');
      j.followUp.done = true;
      return ok();
    }),
    'job.applyOn': withJob((c, b, today, j) => {
      if (!APPLY_ON.includes(b.applyOn)) return fail('Pick where the Apply button leads.');
      j.applyOn = b.applyOn;
      return ok();
    }),
    'pack.set': withPack((c, b, today, j) => {
      const next = {};
      if (has(b, 'summary')) next.summary = str(b.summary, 300);
      if (has(b, 'answers')) {
        next.answers = cleanAnswers(b.answers);
        if (!next.answers) return fail('Each answer needs a question and an answer.');
      }
      for (const k of ['note', 'followUp']) {
        if (!has(b, k)) continue;
        next[k] = cleanMsg(b[k]);
        if (!next[k]) return fail('The note needs a message.');
      }
      Object.assign(j.pack, next);
      return ok();
    }),
    'pack.bullets': withPack((c, b, today, j) => {
      const ids = arr(b.bullets);
      const all = bulletIds(c);
      if (ids.length > 9 || uniq(ids).length !== ids.length || !ids.every((x) => all.includes(x))) return fail('Those bullets aren’t all in your master file.');
      j.pack.bullets = ids.slice();
      return ok();
    }),
    'pack.reword': withPack((c, b, today, j) => {
      if (!findBullet(c, b.bullet)) return fail('That bullet is gone. Reload the page.');
      j.pack.edits = obj(j.pack.edits);
      const text = str(b.text, 300);
      if (text) j.pack.edits[b.bullet] = text;
      else delete j.pack.edits[b.bullet];
      return ok();
    }),
  };

  /** One change from the page. Changes c in place; { ok } or { ok: false, error }. */
  function op(c, body, today, newId) {
    const b = obj(body);
    const fn = has(OPS, b.op) ? OPS[b.op] : null;
    return fn ? fn(c, b, today, newId) : fail('Unknown change.');
  }

  CM.careerRules = { KINDS, STATUSES, SOURCES, APPLY_ON, EMAIL_KINDS, migrate, op, normOrg, keyOf, addDays };
})(typeof window !== 'undefined' ? (window.CM = window.CM || {}) : CM);
