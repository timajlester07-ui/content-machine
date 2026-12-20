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
 *   roadmap    { goal, pref, paths, steps, suggestions, reviewed }: the long-term plan.
 *              paths       [{ id, name, summary, pay { early, year10 }, hours, where 'city'|'move'|'either', needs[],
 *                             tags[], sources [{ label, url }], asOf, star }]
 *              steps       [{ id, text, by 'YYYY-MM'|'YYYY-MM-DD', paths[], done, link, note }]
 *              suggestions [{ id, change { op, ... }, why, source, at }]: the monthly review only proposes; he taps Accept
 *              A job may carry roadmap: [pathId] (set by the daily check; only starred paths are kept).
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
  const PATH_WHERE = ['city', 'move', 'either'];
  const SUGGEST_OPS = ['path.add', 'path.set', 'step.add', 'step.set'];
  const MAX_PATHS = 12;
  const MAX_STEPS = 60;
  const MAX_SUGGESTIONS = 20;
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

  // ---------- the roadmap ----------
  const isId = (x) => typeof x === 'string' && ID.test(x);
  const httpsUrl = (x) => {
    const u = str(x, 300);
    return /^https:\/\/\S+$/.test(u) ? u : '';
  };
  function validDay(s) {
    if (typeof s !== 'string' || !DAY.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  const validMonth = (s) => typeof s === 'string' && MONTH.test(s) && Number(s.slice(5)) >= 1 && Number(s.slice(5)) <= 12;
  const validBy = (s) => validDay(s) || validMonth(s);
  function cleanSource(x) {
    const url = httpsUrl(obj(x).url);
    return url ? { label: str(obj(x).label, 60) || 'Source', url } : null;
  }
  function cleanPath(x) {
    const p = obj(x);
    const name = str(p.name, 60);
    if (!isId(p.id) || !name) return null;
    const pay = obj(p.pay);
    return {
      id: p.id,
      name,
      summary: str(p.summary, 300),
      pay: { early: str(pay.early, 80), year10: str(pay.year10, 80) },
      hours: str(p.hours, 80),
      where: PATH_WHERE.includes(p.where) ? p.where : 'either',
      needs: list(p.needs, 6, 120),
      tags: uniq(list(p.tags, 8, 40).map((t) => t.toLowerCase())),
      sources: arr(p.sources).map(cleanSource).filter(Boolean).slice(0, 4),
      asOf: validDay(p.asOf) ? p.asOf : '',
      star: p.star === true,
    };
  }
  function cleanStep(x) {
    const s = obj(x);
    const text = str(s.text, 160);
    if (!isId(s.id) || !text || !validBy(s.by)) return null;
    return { id: s.id, text, by: s.by, paths: uniq(arr(s.paths).filter(isId)).slice(0, MAX_PATHS), done: validDay(s.done) ? s.done : '', link: httpsUrl(s.link), note: str(s.note, 200) };
  }
  function cleanSuggestion(x) {
    const s = obj(x);
    const change = obj(s.change);
    const why = str(s.why, 200);
    const source = httpsUrl(s.source);
    if (!isId(s.id) || !SUGGEST_OPS.includes(change.op) || !why || !source || !validDay(s.at) || JSON.stringify(change).length > 4000) return null;
    return { id: s.id, change: JSON.parse(JSON.stringify(change)), why, source, at: s.at };
  }
  function cleanRoadmap(x) {
    const r = obj(x);
    const once = (items) => {
      const seen = new Set();
      return items.filter((i) => i && !seen.has(i.id) && seen.add(i.id));
    };
    return {
      goal: str(r.goal, 200),
      pref: str(r.pref, 200),
      paths: once(arr(r.paths).map(cleanPath)).slice(0, MAX_PATHS),
      steps: once(arr(r.steps).map(cleanStep)).slice(0, MAX_STEPS),
      suggestions: once(arr(r.suggestions).map(cleanSuggestion)).slice(0, MAX_SUGGESTIONS),
      reviewed: validDay(r.reviewed) ? r.reviewed : '',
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
      roadmap: cleanRoadmap(o.roadmap),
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
  /** Answers from the job or from him: up to max (6) of { q, a }. Null if any is malformed. */
  function cleanAnswers(x, max = 6) {
    if (!Array.isArray(x) || x.length > max) return null;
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
  /** True when the job's last move was his own "I applied" (not an email, not a later step). */
  function canUnapply(j) {
    const last = arr(j.history).at(-1);
    return j.status === 'applied' && !!last && last.to === 'applied' && last.by === 'you';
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

  // The roadmap's changes: his own taps, and (through suggest.accept) the monthly review's proposals.
  const PATH_GONE = 'That path is gone. Reload the page.';
  const STEP_GONE = 'That step is gone. Reload the page.';
  const SUGGEST_GONE = 'That suggestion is gone. Reload the page.';
  const PATH_FIELDS = ['name', 'summary', 'hours', 'where', 'needs', 'tags', 'sources', 'asOf'];
  const STEP_FIELDS = ['text', 'by', 'paths', 'link', 'note'];
  const pathOf = (c, b) => c.roadmap.paths.find((x) => x.id === b.id);
  const stepOf = (c, b) => c.roadmap.steps.find((x) => x.id === b.id);
  /** An id for a new path or step: the one given, or a fresh one; null if it's malformed or taken. */
  function listId(items, b, newId) {
    if (b.id != null && !isId(b.id)) return null;
    const id = b.id || newId();
    return isId(id) && !items.some((x) => x.id === id) ? id : null;
  }
  /** The path ids a step names, if every one exists. */
  const stepPaths = (c, want) => {
    const ids = uniq(arr(want).filter(isId));
    return ids.length === arr(want).length && ids.every((id) => c.roadmap.paths.some((p) => p.id === id)) ? ids : null;
  };
  const fieldsOf = (b, keys) => Object.fromEntries(keys.filter((k) => has(b, k)).map((k) => [k, b[k]]));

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
    // ----- roadmap -----
    'roadmap.set'(c, b) {
      if (has(b, 'goal')) c.roadmap.goal = str(b.goal, 200);
      if (has(b, 'pref')) c.roadmap.pref = str(b.pref, 200);
      return ok();
    },
    'path.add'(c, b, today, newId) {
      if (!str(b.name, 60)) return fail('Add a name.');
      if (c.roadmap.paths.length >= MAX_PATHS) return fail('The roadmap holds 12 paths. Remove one first.');
      const id = listId(c.roadmap.paths, b, newId);
      if (!id) return fail('That path already exists.');
      c.roadmap.paths.push(cleanPath(Object.assign({}, b, { id, star: false })));
      return ok();
    },
    'path.set'(c, b) {
      const p = pathOf(c, b);
      if (!p) return fail(PATH_GONE);
      const next = cleanPath(Object.assign({}, p, fieldsOf(b, PATH_FIELDS), { id: p.id, star: p.star, pay: Object.assign({}, p.pay, obj(b.pay)) }));
      if (!next) return fail('Add a name.');
      Object.assign(p, next);
      return ok();
    },
    'path.star'(c, b) {
      const p = pathOf(c, b);
      if (!p) return fail(PATH_GONE);
      p.star = b.star === true;
      return ok();
    },
    'path.del'(c, b) {
      const p = pathOf(c, b);
      if (!p) return fail(PATH_GONE);
      c.roadmap.paths = c.roadmap.paths.filter((x) => x !== p);
      // A step tied only to this path goes with it; otherwise it would turn into a step for every path.
      c.roadmap.steps = c.roadmap.steps.filter((s) => {
        if (!s.paths.includes(p.id)) return true;
        s.paths = s.paths.filter((x) => x !== p.id);
        return s.paths.length > 0;
      });
      for (const j of c.jobs) if (Array.isArray(j.roadmap)) j.roadmap = j.roadmap.filter((x) => x !== p.id);
      return ok();
    },
    'step.add'(c, b, today, newId) {
      if (!str(b.text, 160) || !validBy(b.by)) return fail('Add the step and a month.');
      if (c.roadmap.steps.length >= MAX_STEPS) return fail('The roadmap holds 60 steps. Remove one first.');
      const paths = has(b, 'paths') ? stepPaths(c, b.paths) : [];
      if (!paths) return fail(PATH_GONE);
      const id = listId(c.roadmap.steps, b, newId);
      if (!id) return fail('That step already exists.');
      c.roadmap.steps.push(cleanStep(Object.assign({}, b, { id, paths, done: '' })));
      return ok();
    },
    'step.set'(c, b) {
      const s = stepOf(c, b);
      if (!s) return fail(STEP_GONE);
      const paths = has(b, 'paths') ? stepPaths(c, b.paths) : s.paths;
      if (!paths) return fail(PATH_GONE);
      const next = cleanStep(Object.assign({}, s, fieldsOf(b, STEP_FIELDS), { id: s.id, paths, done: s.done }));
      if (!next) return fail('Add the step and a month.');
      Object.assign(s, next);
      return ok();
    },
    'step.done'(c, b, today) {
      const s = stepOf(c, b);
      if (!s) return fail(STEP_GONE);
      s.done = b.done === true ? today : '';
      return ok();
    },
    'step.del'(c, b) {
      if (!stepOf(c, b)) return fail(STEP_GONE);
      c.roadmap.steps = c.roadmap.steps.filter((x) => x.id !== b.id);
      return ok();
    },
    // His tap on a suggestion runs its change like one he typed, minus anything that is only his to change.
    'suggest.accept'(c, b, today, newId) {
      const s = c.roadmap.suggestions.find((x) => x.id === b.id);
      if (!s) return fail(SUGGEST_GONE);
      c.roadmap.suggestions = c.roadmap.suggestions.filter((x) => x !== s);
      const change = clone(s.change);
      for (const k of ['star', 'done', 'note']) delete change[k];
      const r = SUGGEST_OPS.includes(change.op) ? op(c, change, today, newId) : fail('');
      return r.ok ? { ok: true, applied: true } : { ok: true, applied: false, note: 'That suggestion no longer applies, so it was dropped.' };
    },
    'suggest.dismiss'(c, b) {
      if (!c.roadmap.suggestions.some((x) => x.id === b.id)) return fail(SUGGEST_GONE);
      c.roadmap.suggestions = c.roadmap.suggestions.filter((x) => x.id !== b.id);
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
    // Undo a mis-tapped "I applied": back to where it was, with no applied date or follow-up.
    'job.unapply': withJob((c, b, today, j) => {
      if (!canUnapply(j)) return fail('Only a job you marked applied can go back.');
      const from = j.history.at(-1).from;
      move(j, ['new', 'ready', 'approved'].includes(from) ? from : j.pack ? 'ready' : 'new', 'you', today);
      delete j.applied;
      delete j.followUp;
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
    'job.url': withJob((c, b, today, j) => {
      const url = str(b.url, 500);
      if (!/^https:\/\/\S+$/.test(url)) return fail('The apply link needs to start with https://');
      j.url = url;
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

  /** The name a saved résumé PDF gets: "His Name - Position" (or "His Name - Resume"), safe as a file name. */
  function pdfName(c, j) {
    const name = str(obj(obj(c).profile).name, 120) || 'Resume';
    const what = j ? str(j.title, 200) : 'Resume';
    return [name, what]
      .filter(Boolean)
      .join(' - ')
      .replace(/[\\/:*?"<>|=]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120)
      .trim();
  }

  /** One change from the page. Changes c in place; { ok } or { ok: false, error }. */
  function op(c, body, today, newId) {
    const b = obj(body);
    const fn = has(OPS, b.op) ? OPS[b.op] : null;
    return fn ? fn(c, b, today, newId) : fail('Unknown change.');
  }

  // ---------- what the daily Career check adds ----------
  /**
   * An application from the job, checked against the master file. The résumé's bullets, skills and
   * coursework must all be his; the summary, answers and notes are new text he proofreads.
   */
  function checkPack(c, pack) {
    const p = obj(pack);
    const bad = (error) => ({ ok: false, error });
    const summary = str(p.summary, 300);
    if (!summary) return bad('summary');
    const all = bulletIds(c);
    const bl = arr(p.bullets);
    if (bl.length < 6 || bl.length > 9 || uniq(bl).length !== bl.length || !bl.every((x) => all.includes(x))) return bad('bullets');
    const skillIds = c.skills.map((s) => s.id);
    const sk = arr(p.skills);
    if (sk.length > 12 || uniq(sk).length !== sk.length || !sk.every((x) => skillIds.includes(x))) return bad('skills');
    const cw = arr(p.coursework);
    if (!cw.every((x) => c.school.coursework.includes(x))) return bad('coursework');
    const answers = cleanAnswers(p.answers == null ? [] : p.answers);
    if (!answers) return bad('answers');
    const note = cleanMsg(p.note);
    if (!note) return bad('note');
    const followUp = cleanMsg(p.followUp);
    if (!followUp) return bad('followUp');
    return { ok: true, pack: { summary, bullets: bl.slice(), skills: sk.slice(), coursework: uniq(cw), answers, note, followUp, edits: {}, edited: false } };
  }
  /** Interview prep: up to 10 questions with his answers, and up to 5 questions to ask them. Null if malformed. */
  function cleanPrep(x) {
    const p = obj(x);
    const questions = cleanAnswers(p.questions, 10);
    const ask = arr(p.ask).map((s) => str(s, 200)).filter(Boolean);
    if (!questions || !questions.length || arr(p.ask).length > 5) return null;
    return { questions, ask };
  }
  const capSeen = (c) => {
    c.seen.keys = c.seen.keys.slice(-2000);
    c.seen.urls = c.seen.urls.slice(-2000);
  };
  const OPEN_CAP = 100;

  /**
   * Jobs from the daily check (by 'job') or typed in (by 'you'), at most 20 a call. A new job passes the
   * filters or is refused with a reason; one already known can only get what it's missing (a pack while
   * it's a new match without one, or prep while it's in interview without it), so his edits stay his.
   */
  function addJobs(c, items, today, newId, by) {
    const out = { added: 0, filled: 0, skipped: 0, reasons: [] };
    for (const raw of Array.isArray(items) ? items.slice(0, 20) : []) {
      const x = obj(raw);
      const url = str(x.url, 500);
      const known = (x.id && c.jobs.find((j) => j.id === x.id)) || c.jobs.find((j) => j.key === keyOf(x) || (url && j.url === url));
      const say = (why) => {
        out.skipped++;
        out.reasons.push({ title: str(x.title, 120) || (known ? known.title : ''), why });
      };
      if (known) {
        if (x.pack !== undefined && known.status === 'new' && !known.pack) {
          const p = checkPack(c, x.pack);
          if (!p.ok) {
            say('pack: ' + p.error);
            continue;
          }
          known.pack = p.pack;
          known.want = false;
          move(known, 'ready', by, today);
          out.filled++;
        } else if (x.prep !== undefined && known.status === 'interview' && !known.prep) {
          const pr = cleanPrep(x.prep);
          if (!pr) {
            say('prep');
            continue;
          }
          known.prep = pr;
          out.filled++;
        } else say('known');
        continue;
      }
      const key = keyOf(x);
      if (c.seen.keys.includes(key) || (url && c.seen.urls.includes(url))) {
        say('known');
        continue;
      }
      const title = str(x.title, 120);
      const org = str(x.org, 80);
      const why = arr(x.why).map((s) => str(s, 200)).filter(Boolean).slice(0, 3);
      const fault = !title || !org ? 'incomplete'
        : !/^https:\/\/\S+$/.test(url) ? 'nourl'
        : !c.targets.kinds.includes(x.kind) ? 'kind'
        : x.where !== 'city' && x.where !== 'remote' ? 'where'
        : c.targets.never.includes(normOrg(org)) ? 'never'
        : !(typeof x.score === 'number' && Number.isInteger(x.score) && x.score >= 0 && x.score <= 100) ? 'score'
        : !why.length ? 'why'
        : c.jobs.filter((j) => j.status === 'new').length >= OPEN_CAP ? 'full'
        : '';
      if (fault) {
        say(fault);
        continue;
      }
      let id = newId();
      for (let i = 0; i < 5 && (!ID.test(id) || c.jobs.some((j) => j.id === id)); i++) id = newId();
      if (!ID.test(id) || c.jobs.some((j) => j.id === id)) {
        say('id');
        continue;
      }
      const j = {
        id,
        key,
        title,
        org,
        place: str(x.place, 80),
        where: x.where,
        kind: x.kind,
        url,
        source: SOURCES.includes(x.source) ? x.source : 'web',
        applyOn: APPLY_ON.includes(x.applyOn) ? x.applyOn : 'company',
        posted: DAY.test(x.posted) ? x.posted : '',
        deadline: DAY.test(x.deadline) ? x.deadline : '',
        pay: str(x.pay, 60),
        score: x.score,
        why,
        gaps: arr(x.gaps).map((s) => str(s, 200)).filter(Boolean).slice(0, 3),
        status: 'new',
        want: false,
        found: today,
        history: [],
      };
      // Tags from the daily check: only starred paths that exist, so a stale or invented id never shows.
      const tags = uniq(arr(x.roadmap).filter(isId)).filter((id) => c.roadmap.paths.some((p) => p.id === id && p.star)).slice(0, 3);
      if (tags.length) j.roadmap = tags;
      if (x.pack !== undefined) {
        const p = checkPack(c, x.pack);
        if (p.ok) {
          j.pack = p.pack;
          j.status = 'ready';
        } else out.reasons.push({ title, why: 'pack: ' + p.error });
      }
      j.history.push({ at: today, from: null, to: j.status, by });
      c.jobs.push(j);
      c.seen.keys.push(key);
      c.seen.urls.push(url);
      capSeen(c);
      out.added++;
    }
    return out;
  }

  const weekday = (day) => {
    const [y, m, d] = String(day).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  };
  /** Monday of the week that holds this day. */
  const monday = (day) => addDays(day, -((weekday(day) + 6) % 7));
  const appliedWeek = (c, today) => c.jobs.filter((j) => j.applied && j.applied >= monday(today) && j.applied <= today).length;

  /** What the daily Career check reads: the master file and targets, never his contact details. */
  function brief(c, today) {
    const copy = (x) => JSON.parse(JSON.stringify(x));
    return copy({
      today,
      targets: c.targets,
      school: c.school,
      experience: c.experience,
      skills: c.skills,
      wins: c.wins,
      answers: c.answers,
      keys: c.seen.keys,
      urls: c.seen.urls,
      want: c.jobs.filter((j) => j.status === 'new' && j.want).map((j) => ({ id: j.id, key: j.key, title: j.title, org: j.org, url: j.url })),
      needPrep: c.jobs.filter((j) => j.status === 'interview' && !j.prep).map((j) => ({ id: j.id, title: j.title, org: j.org, url: j.url || '' })),
      tracker: c.jobs.filter((j) => ['applied', 'interview', 'offer'].includes(j.status)).map((j) => ({ title: j.title, org: j.org, status: j.status })),
      appliedThisWeek: appliedWeek(c, today),
      roadmap: { goal: c.roadmap.goal, pref: c.roadmap.pref, paths: c.roadmap.paths, steps: c.roadmap.steps },
      reviewDue: reviewDue(c, today),
    });
  }

  const lastDay = (j) => {
    const h = arr(j.history);
    return (h.length && h[h.length - 1].at) || j.found || '';
  };
  /**
   * Matches past their deadline close. New, skipped and closed jobs untouched for more than 30 days drop
   * off the list; their keys stay in seen so they never come back. Returns how many dropped off.
   */
  function tidy(c, today) {
    for (const j of c.jobs) if ((j.status === 'new' || j.status === 'ready') && DAY.test(j.deadline || '') && j.deadline < today) move(j, 'closed', 'job', today);
    const cut = addDays(today, -30);
    const before = c.jobs.length;
    c.jobs = c.jobs.filter((j) => !(['new', 'skipped', 'closed'].includes(j.status) && lastDay(j) && lastDay(j) < cut));
    return before - c.jobs.length;
  }

  // ---------- what the email check finds: the tracker moves itself, with Undo ----------
  const overlap = (a, b) => {
    const x = new Set(words(a));
    const y = new Set(words(b));
    if (!x.size || !y.size) return 0;
    let both = 0;
    for (const w of x) if (y.has(w)) both++;
    return both / (x.size + y.size - both);
  };
  /** The job a title names among this company's jobs: the one clear best title, or the only job there (when allowed). */
  function pick(cands, title, single) {
    if (single && cands.length === 1) return cands[0];
    const scored = cands.map((j) => [overlap(j.title, title), j]).sort((a, b) => b[0] - a[0]);
    if (!scored.length || scored[0][0] === 0 || (scored[1] && scored[1][0] === scored[0][0])) return null;
    return scored[0][1];
  }
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const LATER = ['applied', 'interview', 'offer', 'no'];
  const TO = { interview: 'interview', rejected: 'no', offer: 'offer' };

  /**
   * One email finding: { kind 'applied'|'interview'|'rejected'|'offer', name (the company), title, date?, note? }.
   * 'applied' moves his new, ready or approved job for that title (a title has to match: the only job at a
   * company may be a different one), and adds a tracker entry when he applied somewhere Jarvis didn't list.
   * The others move his applied job; when the email doesn't name the job and the company has only one,
   * it's that one. Returns { ok, undo } or { ok: false, reason: 'dupe'|'nojob'|'kind' }.
   */
  function applyEmail(c, it, today, newId) {
    const x = obj(it);
    const org = normOrg(x.name);
    const title = str(x.title, 120);
    if (!EMAIL_KINDS.includes(x.kind) || !org) return { ok: false, reason: 'kind' };
    const at = c.jobs.filter((j) => normOrg(j.org) === org);
    const day = DAY.test(x.date) ? x.date : today;
    if (x.kind === 'applied') {
      const j = pick(at.filter((j) => ['new', 'ready', 'approved'].includes(j.status)), title, false);
      if (!j) {
        if (pick(at.filter((j) => LATER.includes(j.status)), title, false)) return { ok: false, reason: 'dupe' };
        let id = newId();
        for (let i = 0; i < 5 && c.jobs.some((y) => y.id === id); i++) id = newId();
        c.jobs.push({
          id,
          key: keyOf({ org: x.name, title, kind: '', where: '' }),
          title: title || str(x.name, 80),
          org: str(x.name, 80),
          place: '',
          where: '',
          kind: '',
          url: '',
          source: 'web',
          applyOn: 'company',
          status: 'applied',
          byEmail: true,
          found: today,
          applied: day,
          followUp: { due: addDays(day, FOLLOW_DAYS), done: false },
          history: [{ at: today, from: null, to: 'applied', by: 'email' }],
        });
        return { ok: true, undo: { id, added: true } };
      }
      const undo = { id: j.id, set: 'applied', prev: { status: j.status, applied: clone(j.applied), followUp: clone(j.followUp), interview: clone(j.interview) }, histLen: arr(j.history).length };
      move(j, 'applied', 'email', today);
      j.applied = day;
      j.followUp = { due: addDays(day, FOLLOW_DAYS), done: false };
      return { ok: true, undo };
    }
    const j = pick(at.filter((j) => ['applied', 'interview', 'offer'].includes(j.status)), title, true);
    if (!j) return { ok: false, reason: 'nojob' };
    const to = TO[x.kind];
    const undo = { id: j.id, set: to, prev: { status: j.status, applied: clone(j.applied), followUp: clone(j.followUp), interview: clone(j.interview) }, histLen: arr(j.history).length };
    if (j.status !== to) move(j, to, 'email', today);
    if (to === 'interview') j.interview = { date: DAY.test(x.date) ? x.date : '', note: str(x.note, 200) };
    if (j.followUp) j.followUp.done = true;
    return { ok: true, undo };
  }

  /**
   * Reverse one email finding. Only while the job is still where the email put it: if he has moved it
   * since, or it's gone, nothing changes and this returns false.
   */
  function undoEmail(c, undo) {
    const u = obj(undo);
    const j = c.jobs.find((y) => y.id === u.id);
    if (!j) return false;
    if (u.added) {
      if (j.status !== 'applied') return false;
      c.jobs = c.jobs.filter((y) => y !== j);
      return true;
    }
    if (j.status !== u.set) return false;
    const prev = obj(u.prev);
    for (const k of ['status', 'applied', 'followUp', 'interview']) {
      if (prev[k] === undefined) delete j[k];
      else j[k] = clone(prev[k]);
    }
    j.history = arr(j.history).slice(0, Number(u.histLen) || 0);
    return true;
  }

  // ---------- what the other desks show ----------
  const followDue = (c, day) => c.jobs.filter((j) => j.status === 'applied' && j.followUp && !j.followUp.done && j.followUp.due <= day);
  /** How the desk is doing today. */
  function counts(c, today) {
    const by = (s) => c.jobs.filter((j) => j.status === s).length;
    const end = addDays(today, 6);
    return {
      proofread: by('ready'),
      approved: by('approved'),
      matches: by('new'),
      appliedWeek: appliedWeek(c, today),
      weekly: c.targets.weekly,
      followDue: followDue(c, today),
      interviews: c.jobs
        .filter((j) => j.status === 'interview' && j.interview && j.interview.date >= today && j.interview.date <= end)
        .sort((a, b) => (a.interview.date < b.interview.date ? -1 : 1)),
      stepsDue: dueSteps(c, today).length,
    };
  }
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const when = (day, today) => {
    if (day === today) return 'today';
    if (day === addDays(today, 1)) return 'tomorrow';
    const [, m, d] = day.split('-').map(Number);
    return `${DOW[weekday(day)]} ${m}/${d}`;
  };
  /** The career line in the 8 AM phone message, or nothing when there's nothing to say. */
  function line(c, today) {
    const k = counts(c, today);
    const parts = [];
    if (k.proofread) parts.push(`${k.proofread} to proofread`);
    const orgs = uniq(k.followDue.map((j) => j.org));
    if (orgs.length) parts.push(`follow up with ${orgs.slice(0, 3).join(', ')}${orgs.length > 3 ? ` and ${orgs.length - 3} more` : ''}`);
    for (const j of k.interviews) parts.push(`interview ${j.org} ${when(j.interview.date, today)}`);
    const out = parts.length ? [`Career: ${parts.join(' · ')}`] : [];
    if (k.stepsDue) out.push(`Roadmap: ${k.stepsDue} step${k.stepsDue === 1 ? '' : 's'} due`);
    return out;
  }
  /** Planner's items for one day: follow-ups due (overdue ones show today) and interviews. */
  function plannerOn(c, day, today) {
    const out = [];
    for (const j of c.jobs) {
      const f = j.followUp;
      if (j.status === 'applied' && f && !f.done && (f.due === day || (day === today && f.due < today))) out.push({ id: 'fu-' + j.id, job: j.id, title: `Follow up with ${j.org}`, sub: j.title });
      if (j.status === 'interview' && j.interview && j.interview.date === day) out.push({ id: 'iv-' + j.id, job: j.id, title: `Interview: ${j.org}`, sub: j.title, note: j.interview.note || '' });
    }
    // Roadmap steps that have come due show on today only, three at most, overdue first.
    if (day === today) for (const s of dueSteps(c, today).slice(0, 3)) out.push({ id: 'rs-' + s.id, step: s.id, title: s.text, sub: 'Roadmap · by ' + s.by, link: s.link });
    return out;
  }

  // ---------- the roadmap's due steps ----------
  const stepDate = (s) => (s.by.length === 7 ? s.by + '-01' : s.by);
  /**
   * Steps that have come due, overdue first: a month step from the first of that month, a day step from 14 days
   * before. A step tied to paths counts only while one of them is starred; a step with no paths always counts.
   */
  function dueSteps(c, today) {
    const paths = c.roadmap.paths;
    return c.roadmap.steps
      .filter((s) => {
        if (s.done) return false;
        const due = s.by.length === 7 ? s.by <= today.slice(0, 7) : addDays(s.by, -14) <= today;
        return due && (!s.paths.length || s.paths.some((id) => paths.some((p) => p.id === id && p.star)));
      })
      .sort((a, b) => (stepDate(a) < stepDate(b) ? -1 : stepDate(a) > stepDate(b) ? 1 : a.text.localeCompare(b.text)));
  }

  // ---------- the monthly review, and tags on matches ----------
  /** True about once a month: there are paths, and the last review is missing or 28 or more days old. */
  const reviewDue = (c, today) => c.roadmap.paths.length > 0 && (!c.roadmap.reviewed || addDays(c.roadmap.reviewed, 28) <= today);
  /** The starred paths a job is tagged with. */
  const tagged = (c, j) => arr(j.roadmap).map((id) => c.roadmap.paths.find((p) => p.id === id && p.star)).filter(Boolean);
  /** A match's place in the list: its score, plus 10 when it fits a starred path. Display order only. */
  const rank = (c, j) => (Number.isFinite(j.score) ? j.score : 0) + (tagged(c, j).length ? 10 : 0);
  const FORBIDDEN_KEYS = ['star', 'done', 'note'];
  /**
   * The monthly review's proposals, at most 10 a call. Each is tried on a copy of the record first; one the rules
   * would refuse, one that changes nothing and one already waiting are skipped with a reason. Nothing here touches
   * the roadmap itself: he taps Accept (or Dismiss) on each. Marks the review as done for today.
   */
  function addSuggestions(c, items, today, newId) {
    const out = { added: 0, skipped: 0, reasons: [] };
    const rm = c.roadmap;
    for (const raw of arr(items).slice(0, 10)) {
      const x = obj(raw);
      const change = obj(x.change);
      const why = str(x.why, 200);
      const source = httpsUrl(x.source);
      const fault = !SUGGEST_OPS.includes(change.op) ? 'op'
        : FORBIDDEN_KEYS.some((k) => has(change, k)) ? 'keys'
        : !why ? 'why'
        : !source ? 'source'
        : '';
      const say = (reason) => {
        out.skipped++;
        out.reasons.push({ why: reason });
      };
      if (fault) {
        say(fault);
        continue;
      }
      const body = clone(change);
      const text = JSON.stringify(body);
      if (rm.suggestions.some((s) => JSON.stringify(s.change) === text)) {
        say('waiting');
        continue;
      }
      if (rm.suggestions.length >= MAX_SUGGESTIONS) {
        say('full');
        continue;
      }
      if (body.op === 'path.add' && rm.paths.some((p) => p.name.toLowerCase() === str(body.name, 60).toLowerCase())) {
        say('nochange');
        continue;
      }
      const copy = clone(c);
      if (!op(copy, body, today, newId).ok) {
        say('refused');
        continue;
      }
      if (JSON.stringify([copy.roadmap.paths, copy.roadmap.steps]) === JSON.stringify([rm.paths, rm.steps])) {
        say('nochange');
        continue;
      }
      let id = newId();
      for (let i = 0; i < 5 && (!isId(id) || rm.suggestions.some((s) => s.id === id)); i++) id = newId();
      if (!isId(id) || rm.suggestions.some((s) => s.id === id)) {
        say('id');
        continue;
      }
      rm.suggestions.push({ id, change: body, why, source, at: today });
      out.added++;
    }
    rm.reviewed = today;
    return out;
  }

  CM.careerRules = { KINDS, STATUSES, SOURCES, APPLY_ON, EMAIL_KINDS, migrate, op, pdfName, normOrg, keyOf, addDays, checkPack, addJobs, brief, tidy, monday, applyEmail, undoEmail, counts, line, plannerOn, canUnapply, dueSteps, addSuggestions, reviewDue, tagged, rank };
})(typeof window !== 'undefined' ? (window.CM = window.CM || {}) : CM);
