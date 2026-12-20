# Career Roadmap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A folded Roadmap card on the Career desk: the owner's goal, starred career paths with sourced pay and hours, a dated step checklist that feeds This week, the Planner and the morning message, job tags on matches, and a monthly review that only proposes changes he accepts.

**Architecture:** The roadmap is one more section of `store.career`, handled by the same shared rules file (`js/career-rules.js`) the page and the server already run. New page ops change it one at a time through `POST /api/career`. The daily Career check gets the roadmap in its brief and a new token route, `POST /api/career/roadmap`, that can only add validated suggestions. The page (`js/panels/career.js`) draws the card and sends ops; Planner, Studio and the morning line read two new rule helpers.

**Tech Stack:** Plain JS (browser classic scripts), Node 18+ ESM server, `node:vm`, `node:assert` tests, Playwright for the page test.

**Spec:** `docs/superpowers/specs/2026-12-20-career-roadmap-design.md` (read it first; the earlier `2026-12-18-career-desk-design.md` describes the record and rules this extends)

Tests live outside the public repo in the session scratchpad, like the other Career tests:
`S=/tmp/claude-0/-home-user-content-machine/d578c492-403d-59ca-802e-252171b5b46e/scratchpad`. They use made-up paths, people and companies only. Run Playwright tests with `NODE_PATH=/opt/node22/lib/node_modules`.

## Global Constraints

- **The daily job work does not change.** The Career check still runs every day, still finds matches in his city and remote, still drafts applications and still gives him the résumé PDF and the Apply link for each. The roadmap only adds tags and steps on top.
- The repo is public. **Paths and steps live only in the live record.** Code, tests and docs use made-up paths. Nothing about his goal or choices goes in the repo.
- `career` is server-owned: a whole-key PUT gets 409; changes go through `POST /api/career`, one op at a time. The rules stay in `js/career-rules.js`, shared by page and server.
- The record stays `v: 1`; `roadmap` is additive and `migrate` fills a default, so old data loads unchanged.
- The job token (INBOX_TOKEN) gets exactly one new route, `POST /api/career/roadmap`, which can only add suggestions and set the review date. `POST /api/career` stays cookie-only.
- The review never changes his goal, stars, ticked steps or notes. Suggestions are one of `path.add`, `path.set` (never `star`), `step.add`, `step.set` (never `done` or `note`).
- Limits: paths ≤ 12; steps ≤ 60; suggestions waiting ≤ 20; ≤ 10 suggestions per call; sources ≤ 4 per path; needs ≤ 6 (each ≤ 120); tags ≤ 8 (each ≤ 40); a job's `roadmap` ≤ 3 ids.
- Field cuts: goal ≤ 200, pref ≤ 200, path name ≤ 60, summary ≤ 300, pay.early and pay.year10 ≤ 80, hours ≤ 80, source label ≤ 60, step text ≤ 160, step note ≤ 200, suggestion why ≤ 200. URLs must start with `https://` (≤ 300). Dates are `YYYY-MM-DD`; a step's `by` is `YYYY-MM` or `YYYY-MM-DD`.
- Untrusted text (path names, sources, suggestion text from web pages) is escaped everywhere it is shown. A suggestion is checked by the rules like any change.
- The card must say, verbatim: `Pay and hours are typical ranges from the sources shown, not promises.`
- Nothing sends, submits or spends without his tap; Accept and Dismiss are his taps.
- Commit trailer: the attribution lines the session's attribution note gives (currently `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01Uhu3zbUwFMHNvW9kMQba1r`). No model names anywhere else.

## Calls this plan makes beyond the spec

- A step tied only to a path that gets deleted is removed with it (otherwise it would turn into a step for "every path" and show forever). Steps that never had paths stay.
- A step with no paths always counts as due when its date comes, whether or not any path is starred.
- The route's `summary` field from the spec is dropped; nothing would read it. Task 5 fixes the spec line.
- The seed step sets `reviewed` by posting an empty `suggestions` list to the new route, so the first monthly review is 28 days out.
- No add-path or delete-path form on the page in this version (the spec's sketch has none). Paths arrive from the seed and from accepted suggestions.

## Review Focus

1. **A suggestion whose target is gone** (a path or step he deleted, or an id that never existed) is skipped at intake with a reason, and one that goes stale before he taps Accept is dropped without changing anything (Task 2 test `suggest-target-gone`, Task 1 test `accept-stale`).
2. **A suggestion that tries to change `star`, `done`, `note`, the goal, or carries hostile text** is refused at intake, over the token route too, and hostile text shows as text on the card (Task 2 test `suggest-forbidden`, Task 3 test `token-boundary`, Task 4 test `escaped-path`).
3. **Accepting twice** (a double tap, or two tabs) applies once; the second tap says it's gone (Task 1 test `accept-twice`).
4. **Deleting a path that steps and tagged jobs point to.** A step tied only to that path is removed with it instead of silently becoming "every path"; steps with no paths stay; job tags drop the id (Task 1 test `path-del-cascade`).
5. **Due-date edges:** a step due `2027-01` is not due on `2026-12-31` and is due on `2027-01-01`; an exact-day step shows 14 days before; done steps and steps for an unstarred path never show (Task 1 test `due-window`).

---

### Task 1: The roadmap record, page ops and due steps (`js/career-rules.js`)

**Files:**
- Modify: `js/career-rules.js`
- Test: `$S/career/roadmap.mjs` (new; same vm harness as `$S/career/rules.mjs`; `today = '2027-01-05'`)

**Interfaces:**
- Consumes: the file's existing `obj, arr, has, str, list, uniq, ok, fail, ID, DAY, MONTH, addDays, OPS, op, migrate`.
- Produces on `CM.careerRules` (add to the export object):
  - `migrate(v)` now also returns `roadmap: { goal, pref, paths, steps, suggestions, reviewed }` (defaults `'' '' [] [] [] ''`).
  - Page ops through `op(c, body, today, newId)`:
    - `roadmap.set { goal?, pref? }`
    - `path.add { id?, name, summary?, pay?: { early?, year10? }, hours?, where?: 'city'|'move'|'either', needs?, tags?, sources?: [{label,url}], asOf? }` (id from `newId`; `star` starts false)
    - `path.set { id, ...same optional fields }` (never changes `star`; `pay` merges the keys it carries)
    - `path.star { id, star: boolean }`, `path.del { id }`
    - `step.add { id?, text, by, paths?: [pathId], link?, note? }`, `step.set { id, text?, by?, paths?, link?, note? }`, `step.done { id, done: boolean }` (true sets `today`, false sets `''`), `step.del { id }`
    - `suggest.accept { id }` → `{ ok: true, applied: true }`, or `{ ok: true, applied: false, note: 'That suggestion no longer applies, so it was dropped.' }` when its change is refused (the suggestion is removed either way); an unknown id → `fail('That suggestion is gone. Reload the page.')`
    - `suggest.dismiss { id }`
  - `dueSteps(c, today) -> step[]`: steps not done whose date has come, overdue first. A step's date is `by` for a day, or `by + '-01'` for a month. A month step is due when `by <= today.slice(0, 7)`; a day step when `addDays(by, -14) <= today`. A step with paths counts only while one of them exists and is starred; a step with no paths always counts. Sorted by that date, then text.

- [ ] **Step 1: Write the failing tests** in `$S/career/roadmap.mjs`. Fixtures: paths `p1` ("Wealth management", starred) and `p2` ("Credit analyst", not starred) added through `path.add`; steps added through `step.add`. Tests (each prints nothing on success; the file ends with `console.log('roadmap rules OK')`):
  - `migrate-default`: `plain(R.migrate(undefined).roadmap)` deep-equals `{ goal:'', pref:'', paths:[], steps:[], suggestions:[], reviewed:'' }`; migrating twice changes nothing; `R.migrate({ v:1, roadmap:{ paths:[{id:'a1'},{id:'a2',name:'Credit analyst',where:'mars',sources:[{label:'Src',url:'http://x'},{label:'Ok',url:'https://example.com/a'}]}] } }).roadmap.paths` has one path with `where === 'either'`, `star === false` and one source.
  - `ops-basic`: `roadmap.set` cuts goal to 200 chars; `path.add` with no name fails; `path.add` twice with the same id fails; `path.star` flips the star and `path.set` with `{ star: true }` does not; `pay` merge: after `path.set { id:'p1', pay:{ early:'$55k' } }` then `{ pay:{ year10:'$120k' } }` both keys are kept; `step.add` with `by:'2027-13'` fails and with `'2027-02'` works; `step.done` true sets `done === today`, false sets `''`; the 13th path and the 61st step fail.
  - `path-del-cascade`: steps `sa` (paths `['p1']`), `sb` (paths `['p1','p2']`), `sc` (paths `[]`) and a job with `roadmap:['p1','p2']`; after `path.del p1`: `sa` is gone, `sb.paths` is `['p2']`, `sc` stays, the job's `roadmap` is `['p2']`.
  - `accept-twice`: a suggestion `{ id:'s1', change:{ op:'path.set', id:'p1', pay:{ early:'$60k' } }, why:'Newer figure', source:'https://example.com/pay', at: today }` placed in `c.roadmap.suggestions`; first `suggest.accept` gives `{ ok:true, applied:true }` and the pay changes; the second gives `ok === false` and the pay stays.
  - `accept-stale`: a suggestion whose change is `step.set` on a missing id: accept returns `applied === false` with the note, and `c.roadmap.suggestions` is empty after. `suggest.dismiss` removes one and fails on an unknown id.
  - `accept-add`: an `path.add` suggestion (no id in `change`) gets an id from `newId` when accepted.
  - `due-window` (steps with `paths:[]` unless noted; paths unstarred where stated): `by:'2027-01'` is not due at `'2026-12-31'` and is due at `'2027-01-01'`; `by:'2027-01-20'` is not due at `'2027-01-05'` and is due at `'2027-01-06'`; a done step never; a step tied only to unstarred `p2` never, and due once `p2` is starred; overdue (`'2026-11'`) sorts before `'2027-01'`.

- [ ] **Step 2: Run to verify it fails:** `node $S/career/roadmap.mjs`. Expected: AssertionError on `migrate-default` (`roadmap` is undefined).

- [ ] **Step 3: Implement.** In `js/career-rules.js`: add `cleanPath(x)`, `cleanStep(x)`, `cleanSuggestion(x)` and `cleanRoadmap(x)` next to `cleanTargets` (bad entries are dropped, `where` falls back to `'either'`, non-https URLs dropped); call `cleanRoadmap(o.roadmap)` from `migrate`; add the ops to `OPS` using `pickId`-style id checks scoped to their own list; `dueSteps`; update the file header comment's record list. A step's `by` must be a real month (01 to 12) or a real calendar day. `path.del` follows the cascade the test pins. `suggest.accept` copies `change`, deletes `star` (path ops) and `done` (step ops) from it, runs it through `op` on the live record, and removes the suggestion whatever happens. Export `dueSteps`.

- [ ] **Step 4: Run to verify it passes:** `node $S/career/roadmap.mjs` prints `roadmap rules OK`; then `node $S/career/rules.mjs` still prints `career rules OK`.

- [ ] **Step 5: Commit**

```bash
git add js/career-rules.js
git commit -m "Career roadmap: record, page ops and due steps in the shared rules"
```

---

### Task 2: Suggestions, job tags and the brief (`js/career-rules.js`)

**Files:**
- Modify: `js/career-rules.js`
- Test: `$S/career/roadmap.mjs` (append)

**Interfaces:**
- Consumes: Task 1's record and ops, `clone`, `addJobs`, `brief`.
- Produces on `CM.careerRules`:
  - `addSuggestions(c, items, today, newId) -> { added, skipped, reasons: [{ why }] }`. Takes at most 10 items. Each `{ change, why, source }`. Skip reasons: `'op'` (not one of the four allowed ops), `'keys'` (change carries `star`, `done` or `note`), `'why'` (empty after cutting), `'source'` (not https), `'refused'` (the op fails on a copy of the record, which covers a missing target), `'nochange'` (applying it leaves paths and steps unchanged, or a `path.add` whose name already exists, case-insensitive), `'waiting'` (an identical `change` is already waiting), `'full'` (20 already waiting). A kept suggestion gets an id from `newId` and `at: today`. Sets `c.roadmap.reviewed = today` on every call, even when nothing was added.
  - `reviewDue(c, today) -> boolean`: true when `c.roadmap.paths.length > 0` and `reviewed` is `''` or `addDays(reviewed, 28) <= today`.
  - `tagged(c, j) -> path[]`: the starred paths whose ids are in `j.roadmap`.
  - `rank(c, j) -> number`: `j.score` (0 when missing) plus 10 when `tagged(c, j)` is not empty. Display order only.
  - `addJobs` keeps `roadmap` on a new job: only ids of paths that exist and are starred, unique, at most 3. A known job's `roadmap` is never changed.
  - `brief(c, today)` adds `roadmap: { goal, pref, paths, steps }` (a copy; no suggestions) and `reviewDue`.

- [ ] **Step 1: Write the failing tests** (append):
  - `suggest-ok`: a `path.set` change on `p1` is added; `added === 1`, the suggestion has an id and `at`, `reviewed === today`.
  - `suggest-target-gone`: `step.set` on id `nope` → reason `'refused'`; a `path.set` on a deleted path → `'refused'`; record unchanged.
  - `suggest-forbidden`: changes with `star: true`, `done: '2027-01-01'`, or `note: 'x'` → `'keys'`; `{ op:'roadmap.set', goal:'Be rich' }` and `{ op:'path.del', id:'p1' }` → `'op'`; none touch the record.
  - `suggest-dupes`: the same change twice in one call → one added, one `'waiting'`; a `path.set` that sets the value the path already has → `'nochange'`; a `path.add` named "wealth MANAGEMENT" → `'nochange'`; with 20 waiting, the next → `'full'`; 12 items in one call → only the first 10 are looked at.
  - `suggest-hostile`: `why: '<img src=x onerror=alert(1)>'` is stored as that text (cut to 200) and a `source` of `javascript:alert(1)` → `'source'`.
  - `review-due`: no paths → false; paths and `reviewed === ''` → true; `reviewed:'2026-12-10'` at `'2027-01-06'` → false and at `'2027-01-07'` → true.
  - `job-tags`: `addJobs` with `roadmap:['p1','p2','zzz','p1']` (p1 starred, p2 not) stores `['p1']`; `tagged` returns p1; `rank` is score + 10 for that job and the plain score for an untagged one; re-adding the same job with other tags changes nothing.
  - `brief-roadmap`: `brief` has `roadmap.paths` and `reviewDue`, has no `suggestions`, and contains none of the profile's contact fields.

- [ ] **Step 2: Run to verify it fails:** `node $S/career/roadmap.mjs`. Expected: `R.addSuggestions is not a function`.

- [ ] **Step 3: Implement** `addSuggestions`, `reviewDue`, `tagged`, `rank` and the `addJobs` and `brief` changes in `js/career-rules.js`; export the four helpers. `addSuggestions` runs each change on `clone(c)` through `op`.

- [ ] **Step 4: Run to verify it passes:** `node $S/career/roadmap.mjs` → `roadmap rules OK`; `node $S/career/rules.mjs`, `jobs.mjs` and `email.mjs` still pass.

- [ ] **Step 5: Commit**

```bash
git add js/career-rules.js
git commit -m "Career roadmap: suggestions intake, job tags, rank and brief"
```

---

### Task 3: Surfaces and the server route (`js/career-rules.js`, `server/server.mjs`)

**Files:**
- Modify: `js/career-rules.js`, `server/server.mjs`
- Test: `$S/career/roadmap.mjs` (append surface tests), `$S/career/roadmap-e2e.mjs` (new; same real-server harness as `$S/career/e2e.mjs`: temp data dir, made-up record, token and passcode)

**Interfaces:**
- Consumes: `dueSteps`, `addSuggestions`, `Career.line`, `Career.brief`.
- Produces:
  - `counts(c, today)` adds `stepsDue: number`.
  - `line(c, today)` returns, in order, the existing `Career: …` string (if any) and then `Roadmap: N step(s) due` (`1 step`, `2 steps`) when `dueSteps` is not empty.
  - `plannerOn(c, day, today)`: on `day === today`, up to 3 due steps as `{ id: 'rs-' + step.id, step: step.id, title: step.text, sub: 'Roadmap · by <by>', link: step.link }` after the existing items.
  - `POST /api/career/roadmap` (token or cookie): body `{ suggestions }`, runs `Career.addSuggestions(store.career, b.suggestions, nyDay(), walletId)`, saves, returns `{ ok: true, added, skipped, reasons }`. The token condition in `server.mjs` lists this route among the POST routes. (The spec's `summary` field is dropped: nothing reads it.)

- [ ] **Step 1: Write the failing tests.**
  - In `roadmap.mjs`, `surfaces`: with one due step and nothing else, `R.line(c, today)` deep-equals `['Roadmap: 1 step due']`; with a proofread job as well it is two strings; with none it is `[]`; `R.counts(c, today).stepsDue`; `plannerOn` on today returns the `rs-` items (max 3, overdue first) and on another day returns none.
  - In `roadmap-e2e.mjs`:
    - `token-boundary`: with the token, `POST /api/career/roadmap` with one valid `path.set` suggestion → 200 `added: 1`; one carrying `star: true` → `skipped: 1`, reason `'keys'`; `POST /api/career` with the token → 401; `GET /api/career/brief` with the token has `roadmap` and no contact details or suggestions; the same route with no auth → 401.
    - `accept-via-cookie`: `POST /api/career` with the cookie and `{ op:'suggest.accept', id }` → 200, `career.roadmap.paths[0].pay.early` changed, `suggestions` empty.
    - `morning-line`: the morning message (use the same fake-ntfy trigger the existing e2e uses) includes a line starting `Roadmap:` when a step is due.
    - `old-record`: a store whose `career` has no `roadmap` starts and serves `career.roadmap.paths` as `[]`.

- [ ] **Step 2: Run to verify it fails:** `node $S/career/roadmap.mjs` (surfaces) and `node $S/career/roadmap-e2e.mjs`. Expected: `stepsDue` undefined; the route answers 404.

- [ ] **Step 3: Implement** the three rule changes in `js/career-rules.js` and the route in `server/server.mjs` (add `p === '/api/career/roadmap'` to the POST list of the `job` condition; update the comment above it; the handler goes beside `/api/career/jobs`). No morning-message change is needed: `Career.line` already feeds it.

- [ ] **Step 4: Run to verify it passes:** `roadmap.mjs` → `roadmap rules OK`; `roadmap-e2e.mjs` prints its OK line; `$S/career/e2e.mjs` still passes.

- [ ] **Step 5: Commit**

```bash
git add js/career-rules.js server/server.mjs
git commit -m "Career roadmap: morning line, planner items and the suggestions route"
```

---

### Task 4: The Roadmap card, tags and Planner ticks (`js/panels/career.js`, `js/panels/planner.js`, `js/studio.js`)

**Files:**
- Modify: `js/panels/career.js`, `js/panels/planner.js`, `js/studio.js`; `css/` only if the existing Career styles don't cover a class you add
- Test: `$S/career/ui.cjs` (extend; the seeded record gains a `roadmap`)

**Interfaces:**
- Consumes: `R.dueSteps`, `R.tagged`, `R.rank`, the roadmap ops, `change(body)`, `link(u)`, `esc`, `D.label`, `plural`.
- Produces:
  - `CM.career.tick('step', id)` runs `change({ op: 'step.done', id, done: true })`.
  - A card `#crRoadmapCard` directly under `#crHeadCard`, built by a `roadmapHTML()` helper called from `render()`.

**The card:**
- Always visible: title "Roadmap", the due count and "reviewed <date>" (or "not reviewed yet"), his goal (an input that sends `roadmap.set`), and the next 3 due steps with a checkbox that sends `step.done`. A `<details>` folds the rest (it starts closed).
- Inside: the hours/pay note field (`pref`); each path with a star button (`path.star`), name, summary, pay early and year 10, hours, where ("Columbus", "Needs a move", "Either"), needs, and its sources as links with "as of <asOf>"; all steps grouped by month with a checkbox, text, the path names it belongs to, a link when it has one, and a remove button (`step.del`); an add-step form (`step.add`: text, month, optional path); and Suggestions when any exist, each showing what changes (path name or step text and the new values in plain words), `why`, a source link, and Accept / Dismiss buttons (`suggest.accept`, `suggest.dismiss`; show `r.note` when Accept returns one).
- The verbatim copy line from Global Constraints sits under the path list.
- This week's line (`#crLine`) gains "· N roadmap steps due" when `stepsDue > 0`.
- Every string from the record goes through `esc`; links only through `link()`.
- Matches: sorted by `R.rank` (descending), and a match with `R.tagged(st, j)` shows a chip "On your roadmap: <names>".
- No add-path or delete-path form in this version.

**Planner and Studio:** in `planner.js`, an item whose id starts `rs-` becomes `{ key: 'c' + c.id, src: 'career', title: c.title, sub: c.sub, done: false, check: 'career|step|' + c.step }`, handled the same way the follow-up `career|followed|…` check is. In `studio.js`'s Career card, due steps appear under Today with the same tick helper as follow-ups.

- [ ] **Step 1: Write the failing UI tests** (extend `ui.cjs`; seed `roadmap` with paths `p1` "Wealth management" (starred, pay `$50k–$60k` early) and `p2` named `<img src=x onerror=alert(1)>` unstarred, a step due this month tied to `p1`, one due in three months, one overdue, a `path.set` suggestion for `p1` and a stale suggestion; one `new` job tagged `['p1']` score 60 and one untagged score 65). Expect:
  - `roadmap-card`: `#crRoadmapCard` exists under the This week card, its `<details>` is closed, the header says "2 steps due" (the overdue and the this-month one), and `#crLine` contains "2 roadmap steps due".
  - `goal-edit`: typing a goal and blurring sends the op; after a reload the goal is still there.
  - `tick-step`: ticking the overdue step in "Next" removes it from Next and the header says "1 step due".
  - `star`: opening the card and starring `p2` flips its button; the step tied only to `p2` (if seeded) now counts.
  - `escaped-path`: no `img` element exists inside `#crRoadmapCard`, and the path name text is shown literally.
  - `suggestions`: Accept on the `p1` pay suggestion changes the pay text and removes it; Accept on the stale one shows the "no longer applies" note; Dismiss removes one.
  - `chip-and-rank`: the tagged job (60) is listed above the untagged job (65) and shows "On your roadmap: Wealth management"; the untagged one has no chip.
  - `add-step`: the form adds a step that appears under its month.
  - `planner-item`: `CM.career.plannerOn(today)` includes an `rs-` item and `CM.career.tick('step', id)` marks it done.
  - `copy-line`: the card text contains `Pay and hours are typical ranges from the sources shown, not promises.`
  - The existing assertions (Undo, tracker, master file) still pass.

- [ ] **Step 2: Run to verify it fails:** `NODE_PATH=/opt/node22/lib/node_modules node $S/career/ui.cjs`. Expected: `#crRoadmapCard` not found.

- [ ] **Step 3: Implement** the card, handlers (extend the existing `onClick`, `onChange` and `onSubmit`), the chip and sort, the Planner and Studio changes. Follow the Wallet and Career pages' classes and spacing; the fold, chip and button styling are the builder's call.

- [ ] **Step 4: Run to verify it passes:** `ui.cjs` prints `CAREER UI OK`; `$S/career/fit.cjs` (phone width) passes; `$S/studio/office.cjs all` passes.

- [ ] **Step 5: Commit**

```bash
git add js/panels/career.js js/panels/planner.js js/studio.js css
git commit -m "Career roadmap: the card, job tags, and Planner and Studio steps"
```

---

### Task 5: Docs, build and the full suite

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-12-20-career-roadmap-design.md` (drop `summary` from the route description; set Status to approved), `dist/jarvis.html`, `dist/artifact.html`
- Modify (scratchpad): `$S/run-all.sh` (add `roadmap.mjs`, `roadmap-e2e.mjs` after the other Career tests)

**Interfaces:** none new.

- [ ] **Step 1:** Add a "Roadmap" paragraph to the README's Career section: what the card holds, the token's new route (suggestions only), and that paths and steps live in the live record.
- [ ] **Step 2:** `npm run build`. Expected: `dist/jarvis.html` and `dist/artifact.html` change.
- [ ] **Step 3:** Run `bash $S/run-all.sh`. Expected: last line `ALL SUITES OK (rules, unit, e2e, PO Bot, UI, Studio, Food, build)`.
- [ ] **Step 4: Commit and push**

```bash
git add README.md docs/superpowers/specs/2026-12-20-career-roadmap-design.md dist
git commit -m "Career roadmap: docs and build"
git push -u origin claude/ecstatic-dirac-cpkxd4
```

---

### Task 6: First roadmap content, deploy and the Career check (live; needs his Mac)

**Files:** none in the repo. Working files go in `$S/career/` and the Mac's `jarvis-tmp/`, and are deleted after.

- [ ] **Step 1: Research (can start before the build; needs no Mac).** From public sources only (BLS Occupational Outlook Handbook for pay and outlook, FINRA for licenses, CFA Institute, and the banks' own program pages for internship timelines), write about six paths (commercial banking and credit, wealth management, corporate finance, asset management and research, investment banking, and one that bridges banking to the owner's stated aims) and 20 to 30 steps. Every pay figure, hours claim and deadline gets a source URL and `asOf`. Save as `$S/career/roadmap-seed.json` in the shape of the Task 1 ops. Show him a readable summary in chat and get his OK on the content before loading; it is his career, and the spec says it's written with him.
- [ ] **Step 2: Deploy.** After Task 5 is pushed and the Mac is online: the existing flow (fingerprint the Mac's files against the last deployed commit, stage the changed files from `raw.githubusercontent.com/…/<full SHA>/…`, verify `shasum`, copy, `railway up --service jarvis --ci`, live check, delete temp files). Expected: "Deploy complete", live `GET /api/career/brief` (with the token) has `roadmap` and `reviewDue`.
- [ ] **Step 3: Load.** A temporary script on the Mac (passcode pattern, never printed) POSTs each path then each step to `/api/career`, then `POST /api/career/roadmap` with `{ "suggestions": [] }` so `reviewed` is today. Expected: each op 200; a live read shows the paths and steps; the script is deleted.
- [ ] **Step 4: Update the Career check task** (`trig_0173FovMnLBg9uZmVRnBQiDG`) with `update_trigger`: read the current prompt first, then add, without any personal details: read `roadmap` and `reviewDue` from the brief; for each match add `roadmap: [ids]` of starred paths whose `tags` appear in its title or description (at most 3); when `reviewDue`, re-read each path's sources and step links and POST only sourced changes to `/api/career/roadmap` as `path.add`, `path.set`, `step.add` or `step.set` (never `star`, `done`, `note` or the goal), each with `why` and an https `source`; never invent a figure it can't link; add "Roadmap: N updates to review" to the push when any were added; everything else about the daily run is unchanged.
- [ ] **Step 5: Verify.** Run the check once (`fire_trigger`, after he's OK'd it today). Expected: the day's normal output plus tagged matches; the live record's `lastRun` updated; no suggestion changes `star`, `done` or notes. He stars his paths and types his goal.
