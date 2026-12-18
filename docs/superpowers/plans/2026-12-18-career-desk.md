# Career Desk Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Career desk that lists scored job matches, holds applications the owner proofreads and approves, gives Claude in Chrome an apply page for approved ones, and keeps a tracker that moves itself from emails.

**Architecture:** One shared rules file (`js/career-rules.js`, a classic script like `js/money-rules.js`) holds the record, page changes, job adds, email moves, the brief and the morning line. The server loads it in a vm sandbox, owns `store.career`, opens two routes to the scheduled job's token, and renders two plain pages (the résumé print page and the apply page) from `server/career.mjs`. The page (`js/panels/career.js`) sends one change at a time to `POST /api/career`, the same way Wallet does.

**Tech Stack:** Plain JS (browser classic scripts), Node 18+ ESM server, `node:vm`, `node:assert` tests, and Playwright for the page test.

**Spec:** `docs/superpowers/specs/2026-12-18-career-desk-design.md`

Tests live outside the public repo in the session scratchpad, like the Wallet tests:
`S=/tmp/claude-0/-home-user-content-machine/d578c492-403d-59ca-802e-252171b5b46e/scratchpad`. They use made-up people and companies only.

## Global Constraints

- The repo is public. No owner contact details, résumé text, employers, city or job data in code, tests or docs. Those go in the live record only.
- `career` is server-owned. A whole-key PUT gets 409 ("The server keeps this record. Reload the page.").
- The job token (INBOX_TOKEN) opens only `GET /api/career/brief`, `POST /api/career/jobs` and the career kinds on `POST /api/inbox`. `POST /api/career`, `/career/resume/*` and `/career/apply/*` need the passcode cookie.
- Honesty: a pack's bullets, skills and coursework must come from the master file, or the server refuses the pack. Only the owner (passcode) can reword a bullet.
- Nothing is submitted without Approve. The apply page shows `APPROVED` only for status `approved`.
- Untrusted text (titles, orgs, answers from the job) is escaped everywhere it is shown.
- Kinds: `intern`, `parttime`, `fulltime`. Full-time includes jobs he could start now.
- Defaults: targets.perDay 3, targets.weekly 5, follow-up 5 days after applying, archive after 30 days.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01Uhu3zbUwFMHNvW9kMQba1r`. No model names in commits.

## Review Focus

1. **The same posting arrives twice,** for example "Acme Inc." on LinkedIn and "ACME, LLC" on Indeed with the same title. It must be one job (Task 2 test `dedupe-suffix`).
2. **He edits an application, then the next run sends a pack for the same job.** His edit stays (Task 2 test `edited-pack-kept`).
3. **An email names a company with two tracked jobs.** "Acme" Staff Accountant and "Acme" Teller: the rejection for Teller moves only Teller. If no title fits, nothing moves and the email waits (Task 3 test `two-jobs-one-org`).
4. **Undo after he moved the job by hand.** Undo must not overwrite his later move. It marks the item undone and leaves the job (Task 3 test `undo-after-hand-move`).
5. **Hostile text.** A posting title like `<img src=x onerror=alert(1)>` shows as text on the desk, the résumé page and the apply page. The apply page says NOT APPROVED for anything not approved, and the job token gets 401 there (Task 4 test `apply-page-guard`, Task 5 test `escaped-title`).

---

### Task 1: The record and page changes (`js/career-rules.js`)

**Files:**
- Create: `js/career-rules.js`
- Test: `$S/career/rules.mjs`

**Interfaces:**
- Produces: `CM.careerRules` with
  - `KINDS = ['intern','parttime','fulltime']`
  - `STATUSES = ['new','ready','approved','applied','interview','offer','no','skipped','closed']`
  - `SOURCES = ['linkedin','indeed','handshake','company','web']`
  - `APPLY_ON = ['company','linkedin','indeed','handshake']`
  - `EMAIL_KINDS = ['applied','interview','rejected','offer']`
  - `migrate(v) -> record`
  - `op(c, body, today, newId) -> { ok, error? }`. It changes `c` in place, the same contract as `moneyRules.op`.
  - `normOrg(s) -> string` and `keyOf({ org, title, kind, where }) -> string`
  - `addDays(day, n) -> 'YYYY-MM-DD'`

**The record (v1), as `migrate(undefined)` returns it:**
- `profile` { name, city, phone, email, linkedin }, all ''
- `school` { name, place, degree, grad, gpa, coursework: [] }
- `experience`: []
- `skills`: [], `wins`: []
- `answers`:
  - authorized, sponsorship, startIntern, startPart, startFull, hours, relocate and howHeard, all ''
  - selfId: "I don't wish to answer"
- `targets`:
  - kinds: [...KINDS]
  - where: { city: '', remote: true }
  - fields: ['accounting','finance','banking']
  - companies: [], never: []
  - perDay: 3, weekly: 5
- `jobs`: [], `seen`: { keys: [], urls: [] }, `lastRun`: null

`migrate` keeps every valid field of an existing v1 record. Migrating twice gives the same JSON.

**Ops:** every id is `/^[a-z0-9]{1,20}$/i`, and `.add` ops take the id in `body.id` or from `newId()`.
- **Master file:**
  - `profile.set` takes name, city, phone, email and linkedin.
  - `school.set` takes name, place, degree, grad (YYYY-MM), gpa (0–4.0 or '') and coursework (array or comma string).
  - `exp.add` takes { section: 'work' | 'venture', title, org, place, from, to }. `exp.set` takes the same plus the id. `exp.drop` also removes its bullets from every unlocked pack.
  - `bullet.add` takes { expId, text ≤ 300 }. There are also `bullet.set` and `bullet.drop`.
  - `skill.add` and `skill.drop` take { text ≤ 60 }. `win.add` and `win.drop` take { text ≤ 300 }.
  - `answers.set` takes any answers field, each ≤ 300 characters.
  - `targets.set` takes kinds (a subset of KINDS, at least 1), city, remote, companies (array or comma string, ≤ 40), perDay (1–10) and weekly (1–30).
  - `never.add` takes { org }. It adds normOrg(org) once and moves that org's `new`/`ready`/`approved` jobs to `skipped`. `never.drop` takes { org }.
- **Jobs:** every job change pushes history `{ at: today, from, to, by: 'you' }`.
  - `job.status` takes { id, to }. Allowed moves:
    - to `skipped`/`closed` from new, ready or approved;
    - to `new` from skipped or closed, which becomes `ready` if the job has a pack;
    - to `ready` from approved (Edit);
    - to `interview`/`offer`/`no` from applied, interview, offer or no.

    Anything else returns `{ ok:false, error:"Can't move that job there." }`.
  - `job.want` takes { id }. Status must be new. Sets want: true.
  - `job.approve` takes { id }. Status must be ready and it needs a pack. Moves it to approved.
  - `job.applied` takes { id, date? }. From new, ready or approved: status applied, applied = date or today, followUp = { due: addDays(applied, 5), done: false }.
  - `job.followed` takes { id }. Sets followUp.done = true.
  - `job.applyOn` takes { id, applyOn }, which must be in APPLY_ON.
- **Packs:** only on status `ready`. Each sets `pack.edited = true`, and any other status returns "Tap Edit first."
  - `pack.set` takes { id, summary?, answers?, note?, followUp? }.
  - `pack.bullets` takes { id, bullets }. Every id must exist in the master file and there can be at most 9.
  - `pack.reword` takes { id, bullet, text }. `edits[bullet] = text`, and empty text deletes it.

- [ ] **Step 1: Write the failing test `$S/career/rules.mjs`.** Load the file in a vm like `wallet/rules.mjs`, use `plain()` before deepEqual, and assert:

```js
const c = R.migrate(undefined);
assert.deepEqual(plain(R.migrate(plain(c))), plain(c));                 // idempotent
assert.equal(c.targets.perDay, 3); assert.equal(c.targets.weekly, 5);
assert.deepEqual(plain(c.targets.kinds), ['intern','parttime','fulltime']);
assert.equal(c.answers.selfId, "I don't wish to answer");
assert.equal(R.normOrg('ACME, Inc.'), R.normOrg('Acme LLC'));             // 'acme'
assert.equal(R.keyOf({ org:'Acme Corp', title:'Staff Accountant!', kind:'fulltime', where:'city' }),
             R.keyOf({ org:'acme', title:'staff accountant', kind:'fulltime', where:'city' }));
assert.ok(R.op(c, { op:'exp.add', id:'e1', section:'work', title:'Shift Lead', org:'Made Up Store', place:'Town', from:'2025-01', to:'2025-12' }, today, newId).ok);
assert.ok(R.op(c, { op:'bullet.add', id:'b1', expId:'e1', text:'Balanced the safe every night' }, today, newId).ok);
assert.equal(R.op(c, { op:'bullet.add', expId:'nope', text:'x' }, today, newId).ok, false);
assert.equal(R.op(c, { op:'targets.set', kinds:[] }, today, newId).ok, false);
// a job put in by hand for the flow checks
c.jobs.push({ id:'j1', key:'k', title:'Teller', org:'Acme', status:'new', history:[] });
assert.equal(R.op(c, { op:'job.approve', id:'j1' }, today, newId).ok, false);  // no pack
assert.ok(R.op(c, { op:'job.applied', id:'j1' }, today, newId).ok);
assert.equal(c.jobs[0].followUp.due, R.addDays(today, 5));
assert.equal(R.op(c, { op:'job.status', id:'j1', to:'ready' }, today, newId).ok, false);
assert.ok(R.op(c, { op:'job.status', id:'j1', to:'interview' }, today, newId).ok);
assert.equal(c.jobs[0].history.at(-1).by, 'you');
R.op(c, { op:'never.add', org:'Acme Inc' }, today, newId);                // applied job not skipped
assert.equal(c.jobs[0].status, 'interview'); assert.deepEqual(plain(c.targets.never), ['acme']);
```

Also check that `pack.set` on a job that isn't `ready` returns `error: 'Tap Edit first.'`, and that `exp.drop` removes its bullet ids from an unlocked pack.

- [ ] **Step 2: Run it and watch it fail.** Run `node $S/career/rules.mjs`. Expected: ENOENT for `js/career-rules.js`.
- [ ] **Step 3: Implement `js/career-rules.js`.** Wrap it like money-rules: `(function (CM) { ... CM.careerRules = {...} })(typeof window !== 'undefined' ? (window.CM = window.CM || {}) : CM)`. `normOrg` lowercases, removes punctuation and drops the trailing words inc, llc, corp, corporation, co, company, ltd and plc. `keyOf` joins normOrg, the lowercased title without punctuation, the kind and where with `|`. Add a header comment describing the record.
- [ ] **Step 4: Run it and watch it pass.** Run `node $S/career/rules.mjs`. Expected: it prints `career rules OK`.
- [ ] **Step 5: Commit** `js/career-rules.js` with the message "Career: the record and page changes".

### Task 2: Job adds, packs and the brief

**Files:**
- Modify: `js/career-rules.js`
- Test: `$S/career/jobs.mjs`

**Interfaces:**
- Consumes: Task 1's record, `keyOf`, `normOrg`, `addDays`.
- Produces:
  - `addJobs(c, list, today, newId, by) -> { added, filled, skipped, reasons: [{ title, why }] }`, where `by` is 'job' or 'you'.
  - `checkPack(c, pack) -> { ok, pack?, error? }`
  - `brief(c, today) -> object`
  - `tidy(c, today) -> number` (how many were archived)

**What `addJobs` checks.** It takes at most 20 items per call. For each item:
- **Known job?** It's known if its key or URL is in `seen`, or `x.id` names a job. A known job can only fill in what's missing:
  - a `pack`, if the job is `new` and has no pack. The pack must pass checkPack. The job becomes `ready`, want is cleared, `filled++`.
  - a `prep`, if the job is in `interview` and has no prep. `filled++`.
  - Anything else is skipped with why `known`. A pack is never put on a job whose pack exists, which is how his edits stay.
- **New job checks.** In order, each failure gives its why:
  - title (≤ 120) and org (≤ 80) both present, else `incomplete`;
  - url matches `^https://` (≤ 500), else `nourl`;
  - kind is in targets.kinds, else `kind`;
  - where is 'city' or 'remote', else `where`;
  - normOrg(org) is not in never, else `never`;
  - score is an integer 0–100, else `score`;
  - why has 1–3 strings (≤ 200), else `why`;
  - fewer than 100 jobs are open with status new, else `full`.
- **Optional fields:**
  - place ≤ 80
  - source in SOURCES (default 'web')
  - applyOn in APPLY_ON (default 'company')
  - posted and deadline (YYYY-MM-DD)
  - pay ≤ 60
  - gaps: ≤ 3 strings
- **Pack on a new job:** with a valid pack the job is `ready`. With an invalid one it's `new`, and the reasons list `pack: <error>`.
- **Bookkeeping:** history gets `{ at: today, from: null, to: status, by }`. The key and URL go into `seen`, each capped to its last 2,000.

**checkPack** returns these errors:
- summary is 1–300 chars, else "summary";
- bullets is a unique list of 6 to 9 master bullet ids, else "bullets";
- skills are ≤ 12 master skill ids, else "skills";
- coursework is a subset of school.coursework, else "coursework";
- answers are ≤ 6 of { q ≤ 200, a 1–1,200 }, else "answers";
- note and followUp are { subject ≤ 120, body 1–600 }, else "note" / "followUp".

The returned pack also has edits: {} and edited: false.

**prep:** questions are ≤ 10 of { q, a }, and ask is ≤ 5 strings.

**brief(c, today)** returns:
- today and targets. never goes as its list of org names.
- school, experience with bullet ids, skills and wins with ids, and answers.
- keys and urls (from seen).
- want: jobs with status new and want set, as { id, key, title, org, url }.
- needPrep: jobs in interview with no prep, as { id, title, org, url }.
- tracker: jobs in applied, interview or offer, as { title, org, status }.
- appliedThisWeek: applications from Monday of today's week through today.

It never includes `profile`.

**tidy(c, today):**
- Jobs in new or ready past their deadline become `closed`, with history by 'job'.
- Jobs in new, skipped or closed whose last history date is more than 30 days before today are removed. Their keys stay in seen.

- [ ] **Step 1: Write the failing test `$S/career/jobs.mjs`.** Build a master file through ops: 1 experience with 8 bullets b1–b8, 3 skills, and coursework ['Accounting I']. Then assert:

```js
const pack = { summary:'Detail-minded student.', bullets:['b1','b2','b3','b4','b5','b6'], skills:[sk1],
  coursework:['Accounting I'], answers:[{ q:'Why us?', a:'Because.' }],
  note:{ subject:'Hello', body:'Three lines.' }, followUp:{ subject:'Checking in', body:'Hi again.' } };
const job = (o) => Object.assign({ title:'Staff Accountant', org:'Acme Inc.', url:'https://jobs.example/1',
  kind:'fulltime', where:'city', score:80, why:['Matches cash handling'] }, o);
let r = R.addJobs(c, [job({ pack })], today, newId, 'job');
assert.equal(r.added, 1); assert.equal(c.jobs[0].status, 'ready');
// dedupe-suffix
r = R.addJobs(c, [job({ org:'ACME, LLC', url:'https://other.example/9' })], today, newId, 'job');
assert.equal(r.added, 0); assert.equal(r.reasons[0].why, 'known');
// honesty
r = R.addJobs(c, [job({ title:'Teller', url:'https://jobs.example/2', pack:{ ...pack, bullets:['b1','b2','b3','b4','b5','zz'] } })], today, newId, 'job');
assert.equal(c.jobs[1].status, 'new'); assert.match(r.reasons[0].why, /^pack: bullets/);
// filters
for (const [o, why] of [[{ kind:'contract' }, 'kind'], [{ where:'Ohio' }, 'where'], [{ url:'http://x' }, 'nourl'], [{ score:101 }, 'score'], [{ why:[] }, 'why']])
  assert.equal(R.addJobs(c, [job({ title:'T'+why, url:'https://u.example/'+why, ...o })], today, newId, 'job').reasons[0].why, why);
R.op(c, { op:'never.add', org:'Bad Co' }, today, newId);
assert.equal(R.addJobs(c, [job({ org:'Bad Co', url:'https://b.example' })], today, newId, 'job').reasons[0].why, 'never');
// edited-pack-kept
R.op(c, { op:'pack.set', id:c.jobs[0].id, summary:'Mine.' }, today, newId);
r = R.addJobs(c, [{ id:c.jobs[0].id, pack }], today, newId, 'job');
assert.equal(c.jobs[0].pack.summary, 'Mine.'); assert.equal(r.filled, 0);
// fill a wanted job
R.op(c, { op:'job.want', id:c.jobs[1].id }, today, newId);
assert.equal(R.brief(c, today).want.length, 1);
assert.equal(R.addJobs(c, [{ id:c.jobs[1].id, pack }], today, newId, 'job').filled, 1);
assert.equal(c.jobs[1].status, 'ready'); assert.equal(c.jobs[1].want, false);
// brief has no contact details
R.op(c, { op:'profile.set', phone:'555-0100', email:'a@example.com' }, today, newId);
assert.ok(!JSON.stringify(R.brief(c, today)).includes('555-0100'));
// tidy
c.jobs.push({ id:'old', key:'o', title:'Old', org:'Z', status:'skipped', history:[{ at:R.addDays(today,-31) }] });
assert.equal(R.tidy(c, today), 1); assert.ok(!c.jobs.some((j) => j.id === 'old'));
```

- [ ] **Step 2: Run it and watch it fail.** Run `node $S/career/jobs.mjs`. Expected: TypeError, `R.addJobs is not a function`.
- [ ] **Step 3: Implement** `addJobs`, `checkPack`, `brief` and `tidy` in `js/career-rules.js`.
- [ ] **Step 4: Run both test files.** Run `node $S/career/rules.mjs && node $S/career/jobs.mjs`. Expected: both print OK.
- [ ] **Step 5: Commit** with the message "Career: job adds, honest packs and the brief".

### Task 3: Email moves, follow-ups and the morning line

**Files:**
- Modify: `js/career-rules.js`
- Test: `$S/career/email.mjs`

**Interfaces:**
- Produces:
  - `applyEmail(c, it, today, newId) -> { ok, reason?, undo? }`. `it` is { kind in EMAIL_KINDS, name: org, title, date?, note? }. reason is 'dupe' or 'nojob'.
  - `undoEmail(c, undo) -> boolean`. It returns false when the job is gone or was moved since.
  - `counts(c, today) -> { proofread, approved, matches, appliedWeek, weekly, followDue: job[], interviews: job[] }`
  - `line(c, today) -> string[]`. Either [] or one line that starts `Career: `.
  - `plannerOn(c, day, today) -> [{ id, title, sub }]`

**Matching:**
- Candidates are jobs whose normOrg equals normOrg(it.name). For `applied`, those are jobs in new, ready or approved. For the other kinds, they're jobs in applied, interview or offer.
- Score each candidate by title-word overlap (words lowercased, punctuation removed, Jaccard). The best score above 0 wins. A single candidate wins even at 0.
- **applied:**
  - a match moves the job to applied, sets applied to the date or today, and sets followUp due +5;
  - if a job with that org and title is already applied or later, reason 'dupe';
  - with no candidates it adds a tracker job { title, org, status: 'applied', source: 'web', kind: '', where: '', url: '', byEmail: true } and returns undo { added: id }.
- **interview:** sets status interview, sets interview to { date: date or '', note: note or '' }, and marks followUp done.
- **rejected:** moves the job to `no`. **offer:** moves it to `offer`. Both mark followUp done.
- No match for a non-applied kind returns 'nojob'.
- History gets `by: 'email'`.
- **Undo data:** { id, set: newStatus, prev: { status, applied, followUp, interview }, histLen }.
- **undoEmail:**
  - With `added`, it removes that job if it's still `applied` and returns true.
  - Otherwise, if the job is missing or its status isn't `set`, it returns false and changes nothing.
  - Otherwise it restores prev and trims history to histLen.

**Line:**
- The parts, in order:
  - `N to proofread` (status ready)
  - `follow up with A, B` (followUp due ≤ today and not done; at most 3 orgs)
  - `interview A today` / `interview A tomorrow` / `interview A Mon 12/21` (interview date from today to today+6)
- They're joined with ` · `, prefixed `Career: `, and [] when there are no parts.

**plannerOn:**
- `Follow up with <org>` (sub: the title) for followUp due === day, or due < today when day === today;
- `Interview: <org>` (sub: the title) when interview.date === day.

- [ ] **Step 1: Write the failing test `$S/career/email.mjs`.** Set up three applied jobs at "Acme" (Staff Accountant, Teller and Credit Analyst) and one approved job at "Beta Bank". Assert:

```js
// two-jobs-one-org
let r = R.applyEmail(c, { kind:'rejected', name:'ACME Inc', title:'Teller' }, today, newId);
assert.ok(r.ok); assert.equal(byTitle('Teller').status, 'no'); assert.equal(byTitle('Staff Accountant').status, 'applied');
// two candidates left, and neither title shares a word: nothing moves
assert.equal(R.applyEmail(c, { kind:'interview', name:'Acme', title:'Branch Manager Trainee' }, today, newId).reason, 'nojob');
assert.equal(byTitle('Credit Analyst').status, 'applied');
// applied moves an approved job and sets the follow-up
r = R.applyEmail(c, { kind:'applied', name:'Beta Bank', title:'Analyst' }, today, newId);
assert.equal(byOrg('Beta Bank').status, 'applied'); assert.equal(byOrg('Beta Bank').followUp.due, R.addDays(today, 5));
assert.equal(R.applyEmail(c, { kind:'applied', name:'Beta Bank', title:'Analyst' }, today, newId).reason, 'dupe');
// applied with no job adds a tracker entry; undo removes it
const u = R.applyEmail(c, { kind:'applied', name:'Gamma Co', title:'AP Clerk' }, today, newId);
assert.ok(byOrg('Gamma Co').byEmail); assert.ok(R.undoEmail(c, u.undo)); assert.ok(!byOrg('Gamma Co'));
// undo-after-hand-move
const v = R.applyEmail(c, { kind:'interview', name:'Beta Bank', title:'Analyst' }, today, newId);
R.op(c, { op:'job.status', id:byOrg('Beta Bank').id, to:'offer' }, today, newId);
assert.equal(R.undoEmail(c, v.undo), false); assert.equal(byOrg('Beta Bank').status, 'offer');
// line and planner
assert.deepEqual(R.line(R.migrate(undefined), today), []);
assert.match(R.line(c, R.addDays(today, 5))[0], /^Career: .*follow up with /);
assert.equal(R.plannerOn(c, R.addDays(today, 5), today)[0].title.startsWith('Follow up with '), true);
```

- [ ] **Step 2: Run it and watch it fail.** Run `node $S/career/email.mjs`. Expected: TypeError, `R.applyEmail is not a function`.
- [ ] **Step 3: Implement** `applyEmail`, `undoEmail`, `counts`, `line` and `plannerOn`.
- [ ] **Step 4: Run all three test files.** Run `node $S/career/rules.mjs && node $S/career/jobs.mjs && node $S/career/email.mjs`. Expected: all print OK.
- [ ] **Step 5: Commit** with the message "Career: emails move the tracker, follow-ups and the morning line".

### Task 4: Server wiring

**Files:**
- Create: `server/career.mjs`
- Modify: `server/server.mjs` and `server/content.mjs` (`digest`)
- Test: `$S/career/e2e.mjs`. It starts the real server on a temp data folder with a fake ntfy, like `wallet/e2e.mjs`.

**Interfaces:**
- Consumes: everything in `CM.careerRules`.
- `server/career.mjs` produces:
  - `loadCareer(file?) -> CM.careerRules`
  - `resumeHtml(c, job | null) -> string`
  - `applyHtml(c, job, base) -> string`
- **Routes:**
  - `GET /api/career/brief` (token or cookie)
  - `POST /api/career/jobs` (token or cookie): { jobs, summary } → { ok, added, filled, skipped, reasons }. It runs `tidy` and sets `lastRun = { at: ISO, found: added, drafted: new ready count, summary ≤ 300 }`.
  - `POST /api/career` (cookie): `{ op:'email.undo', id }` or any `op` → `{ ok, error?, career }`
  - `GET /career/resume/<id|base>` and `GET /career/apply/<id>` (cookie)
- **Inbox:** `CAREER_KINDS = ['applied','interview','rejected','offer']` are added to INBOX_KINDS.
  - cleanInboxItem requires `name` (the org) for them and keeps `title`, `date` and `note`.
  - inboxAdd applies them through `Career.applyEmail` with status 'auto' and undo, the same way Wallet kinds work.
  - 'dupe' counts as skipped and remembers the key. 'nojob' waits as a new item.
- **Morning message:** `digest(store, today, now, money, career = [])` takes career lines.
  - With nothing from content: the title is 'Money today' with money lines only, 'Career today' with career lines only, and 'Today' with both.
  - morningMessage sets click to `/#career` for 'Career today'.
- `SERVER_OWNED` adds 'career'. Startup runs `store.career = Career.migrate(store.career)`.

**resumeHtml:**
- One Letter page with `@page { size: Letter; margin: 0.5in }`. The `<title>` is `<First>_<Last>_Resume`.
- Header: name, then city · phone · email · linkedin.
- Sections, in order:
  - Summary: pack.summary, left out for base;
  - Education: school, degree, grad, GPA and coursework (the pack's coursework, or all of it for base);
  - Experience (section work) and Entrepreneurship (section venture). Each entry shows only the pack's bullets, in pack order, with `edits` applied. Base shows all bullets in master order, and entries with no chosen bullets are left out;
  - Skills (the pack's skill ids, or all for base).
- Every value is escaped.

**applyHtml:**
- A big banner: `APPROVED: OK to submit` when status is approved, else `NOT APPROVED: do not submit`.
- The job's title, org and posting link.
- His name, phone, email, city and LinkedIn.
- His standard answers and the pack's answers.
- The résumé file name and a link to `/career/resume/<id>`.
- The 7 rules from the spec, verbatim.
- An "I submitted it" button that POSTs `{ op:'job.applied', id }` to `/api/career` and shows "Marked applied." It appears only when approved.
- Every value is escaped.

- [ ] **Step 1: Write the failing test `$S/career/e2e.mjs`.** Seed the store with a made-up career record: master file, coursework, and the targets kinds. Assert:

```js
assert.equal((await call('/api/career/brief', { as:'job' })).status, 200);
assert.ok(!JSON.stringify(await (await call('/api/career/brief', { as:'job' })).json()).includes(PHONE));
let r = await (await call('/api/career/jobs', { method:'POST', as:'job', body:{ jobs:[job({ pack })], summary:'1 new' } })).json();
assert.equal(r.added, 1);
assert.equal((await call('/api/career', { method:'POST', as:'job', body:{ op:'job.approve', id } })).status, 401);
assert.equal((await call('/api/kv/career', { method:'PUT', body:{} })).status, 409);
// apply-page-guard
let html = await (await call('/career/apply/' + id)).text();
assert.match(html, /NOT APPROVED/); assert.ok(!html.includes('I submitted it'));
assert.equal((await call('/career/apply/' + id, { as:'job' })).status, 401);
await call('/api/career', { method:'POST', body:{ op:'job.approve', id } });
html = await (await call('/career/apply/' + id)).text();
assert.match(html, /APPROVED: OK to submit/); assert.ok(html.includes(PHONE)); assert.ok(html.includes('I submitted it'));
// escaped-title on the server pages
await call('/api/career/jobs', { method:'POST', as:'job', body:{ jobs:[job({ title:'<img src=x onerror=alert(1)>', url:'https://x.example/2', pack })] } });
assert.ok(!(await (await call('/career/resume/' + id2)).text()).includes('<img src=x'));
// resume page: chosen bullets only, his rewording, title is the file name
// email kinds through /api/inbox, then undo through /api/career
r = await (await call('/api/inbox', { method:'POST', as:'job', body:{ items:[{ kind:'applied', name:'Acme', title:'Staff Accountant', key:'m1' }] } })).json();
assert.equal(r.logged, 1);
const item = (await (await call('/api/inbox')).json()).logged.find((i) => i.kind === 'applied');
assert.ok((await (await call('/api/career', { method:'POST', body:{ op:'email.undo', id:item.id } })).json()).ok);
// morning message: with only career lines, the title is 'Career today' and click ends with '/#career'
```

  For the morning message, set CONTENT_DIGEST_HOUR=0, turn the digest on through `/api/loop`, then restart. Wallet and content are empty, so the only line is career's.
- [ ] **Step 2: Run it and watch it fail.** Run `node $S/career/e2e.mjs`. Expected: the brief request returns 401 or 404.
- [ ] **Step 3: Implement** `server/career.mjs` and the `server.mjs`/`content.mjs` wiring. Update the job-token comment block to list the new routes.
- [ ] **Step 4: Run the career tests and the whole suite.** Run `node $S/career/e2e.mjs && bash $S/run-all.sh`. Expected: OK, then `ALL SUITES OK`. The content unit test still passes 'Money today'.
- [ ] **Step 5: Commit** with the message "Career: server routes, apply and résumé pages, email moves, morning line".

### Task 5: The page, Studio, Planner and chat

**Files:**
- Create: `js/panels/career.js`
- Modify:
  - `index.html` (scripts: `js/career-rules.js` before the panels, then `js/panels/career.js`)
  - `js/app.js` (a project with aliases career, jobs, job search, internship, internships, applications, resume)
  - `js/studio.js` (a desk on the Life side, LINKS career→planner and career→jarvis, head, card)
  - `js/panels/planner.js` (career items, color `#8fd0a0`)
  - `js/panels/jarvis.js` (chat regex `\b(jobs?|career|internships?|applications?|resume)\b`)
  - `js/panels/wallet.js` (Logged-from-email and Needs-a-look leave out CAREER kinds)
  - `css/style.css`
- Test: `$S/career/ui.cjs` (Playwright, `NODE_PATH=/opt/node22/lib/node_modules`)

**Interfaces:**
- Consumes: `CM.careerRules` and the routes from Task 4.
- Produces:
  - `CM.career = { status() -> string, counts() -> object, plannerOn(day) -> items }`
  - `CM.panels.career = { eyebrow, sub, status, summary, mount }`

**The page.** Cards, top to bottom:
- Header line: `N to proofread · A of W applied this week · follow up with X today`.
- **To proofread**, one card per ready job:
  - the facts (title, org, place, pay, deadline, source, score, why, gaps) and Open posting;
  - the summary textarea;
  - the bullets with a checkbox and a Reword field each;
  - skills;
  - the answers and the note textareas, which save on change;
  - Find the hiring manager. It opens `https://www.linkedin.com/search/results/people/?keywords=` + encodeURIComponent(`${org} finance manager OR controller OR recruiter`) in a new tab;
  - Save PDF (opens `/career/resume/<id>`), Approve, Skip and Never this company.
- **Approved:**
  - for applyOn `company`: Apply with Claude. It copies `Open ${location.origin}/career/apply/${id} and follow it to apply for ${title} at ${org}.` and opens the posting;
  - otherwise: "Tap Submit yourself", a Copy button per answer, and I applied;
  - both: Edit.
- **Matches:** best score first, with Write the application, Skip and Never this company.
- **Tracker:**
  - applied and later, with the date and follow-up due;
  - Followed up, and a status select for interview, offer and no;
  - interview prep, with Practice with Claude, which copies a mock-interview prompt naming the job and the prep questions;
  - Logged from email with Undo (CAREER kinds from `/api/inbox` logged).
- **Master file:** profile, school, experience with bullets, skills, wins, standard answers and targets, each editable.
  - The "Fill these once" card shows while `answers.authorized` is ''.
  - The `never` list has remove buttons.

It uses the same `change(body)` → `CM.store.send('career','/api/career',body)` pattern and the same pull-on-visible as Wallet.

- [ ] **Step 1: Write the failing test `$S/career/ui.cjs`.** Seed a made-up record with one ready job (title `<img src=x onerror=alert(1)>`) and one new match. Then:
  - Open `/#career` and assert there are no page errors.
  - Assert the hostile title shows as text (`escaped-title`): `textContent` includes `<img src=x` and no `img[src="x"]` element exists.
  - Edit the summary, then check the server copy has `pack.edited === true` and the new summary.
  - Untick a bullet, then check the server pack has one fewer bullet.
  - Approve, then check the card moves to Approved.
  - Click Apply with Claude with clipboard permissions granted, then check the clipboard holds `/career/apply/`.
  - Click Write the application on the match, then check `want` on the server.
  - Fill the authorized answer, then check the "Fill these once" card hides.
  - Open the Studio at `/` and check `.st-desk` or the desk label includes "Career".
  - Open Planner after setting a follow-up due today on a job through the API, then check "Follow up with" shows.
  - Check that Wallet's logged list shows no career kinds.
- [ ] **Step 2: Run it and watch it fail.** Run `NODE_PATH=/opt/node22/lib/node_modules node $S/career/ui.cjs`. Expected: it fails waiting for the career page.
- [ ] **Step 3: Implement** the page and the wiring.
- [ ] **Step 4: Run it, then the whole suite.** Run the UI test, then `bash $S/run-all.sh` with the five career tests added to it. Expected: `ALL SUITES OK`.
- [ ] **Step 5: Commit** with the message "Career: the desk, Studio, Planner and chat", including the rebuilt `dist/`.

### Task 6: Docs, deploy, live setup and the Career check

**Files:**
- Modify: `README.md` (the Career desk: what it does, the routes, the token scope, and that nothing is submitted without Approve) and `dist/*` (`npm run build`)

- [ ] **Step 1: Run the privacy grep** on the branch diff: `git diff <base>..HEAD | grep -niE '<the owner's phone digits>|@gmail|his city|employer names'`. Run it in the shell with the real values held in variables, never written to a file. Expected: no matches.
- [ ] **Step 2: Update the README, build, run `bash $S/run-all.sh`, commit and push.** Expected: `ALL SUITES OK`, and the push succeeds.
- [ ] **Step 3: Deploy from the Mac** using the usual hash-check flow: Mac files equal the previous commit, staged files equal the new one, then `railway up --service jarvis --ci`. Expected: "Deploy complete", and the served `js/career-rules.js` contains `checkPack`.
- [ ] **Step 4: Live setup** through the passcode cookie from the Mac. Fill the profile, school, experience, bullets, skills and targets from the owner's résumé (kinds all, city, remote true, and the companies the owner named plus the large banking and finance employers in his city). Then read it back. Expected: the brief has 3 experience entries, and `/career/resume/base` renders one page.
- [ ] **Step 5: Create the "Career check" scheduled task.** Daily `CRON_TZ=America/New_York 23 7 * * *`, a fresh session each fire, Gmail connector, push on. The prompt follows the spec's six steps and hard rules and holds no personal details. Fire it once. Expected: lastRun is set and matches appear, or the summary says why none did.
- [ ] **Step 6: Tell the owner what only he can do:**
  - fill his standard answers in the desk;
  - turn on job alerts on LinkedIn, Indeed and Handshake (give the exact searches);
  - install Claude in Chrome.
