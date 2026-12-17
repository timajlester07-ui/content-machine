# Always-on Content Network Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scout, Writer, Reviewer, Producer and Editor hand work to each other with no taps: scheduled runs research and write, the server reviews, approves, fills the calendar, marks posts as posted, learns and sends one daily phone message.

**Architecture:** New `server/content.mjs` holds the loop's rules as plain functions over the `store` object (testable without a server). `server/server.mjs` wires them to routes, the TikTok poll and an 8 AM timer. Reviewer's checks move to `js/review-rules.js`, used by the page and loaded by the server with `node:vm`. Producer joins Writer as a server-owned key changed only through ops. A new scheduled task "Content loop" does research, writing, rewrites and lessons.

**Tech Stack:** Node 22 ESM, no new dependencies; browser panels are plain scripts on `window.CM`; tests are plain `node:assert` scripts in the session scratchpad (the repo has no test runner), plus Playwright for a page smoke test.

**Spec:** `docs/superpowers/specs/2026-12-17-always-on-content-design.md` (Phase 1). Phase 2 (School from CougarVIEW, Wallet from email, dimmed desks, old tasks) gets its own short plan after this ships.

## Global Constraints

- Nothing posts to TikTok; no TikTok logins or automation. Posting stays manual in TikTok Studio.
- Job token routes stay narrow: add only `POST /api/lessons` (add-only) to the allow-list.
- Never overwrite a script he approved himself or edited (`status === 'ok' && okBy === 'you'`, or `edited` set).
- Blanks in [brackets] never block approval. Blockers: every other Reviewer `fix` item.
- A script goes `stuck` after its 3rd failed check (first try + 2 rewrites).
- 14-day horizon, starting tomorrow (New York date). One post a day, capped by Producer's weekly target.
- Scout: 60 active ideas, archive 1,000; notes 30 active, archive 500; the brief sends the last 200 archived titles.
- Lessons: at most 3 per call, add-only by job, undo by owner; never re-add a dropped lesson.
- Digest: 8:00 AM New York, once a day (persisted), only if there's something to say, through the existing `NTFY_TOPIC`; click opens `PUBLIC_URL + '/#producer'`.
- Watchdog flags the loop when it hasn't written for 7 hours between 7 AM and 11 PM New York.
- Public repo: no personal data in code, tests or docs.
- No model identifiers in commits; commit trailer as in the session's attribution reminder.

## Review Focus

1. A phone still running the old page sends a whole-key PUT for `producer` or `scripts`: the server refuses it (409) and the record is unchanged.
2. TikTok returns no numbers (captcha) or the video count drops (a deleted video): nothing is marked posted, and a drop resets the baseline.
3. The server restarts at 8:05 AM: the digest is not sent twice, and the startup review pass doesn't add duplicate Producer posts.
4. A script with no date passes review: it's approved, gets no Producer post, and doesn't change `openDays`.
5. A run re-sends a script for a date where he edited the script: his version stays, the run's copy is skipped.

---

### Task 1: Shared Reviewer rules

**Files:**
- Create: `js/review-rules.js`
- Modify: `js/panels/reviewer.js` (its `check()` becomes a wrapper), `index.html`, `classic.html` (add the script tag before `js/panels/reviewer.js`)
- Test: `<scratchpad>/content/rules.mjs`

**Interfaces:**
- Produces: `CM.reviewRules(text: string, ctx: { nums: {squat,bench,deadlift,bw}, brands: string[], never: string, followers: number|null, topViews: number|null, sponsored: boolean }) -> { fix: string[], check: string[], blanks: string[], blockers: string[], words: number, seconds: number, sponsored: boolean }`. `fix` keeps the page's current messages (including "Fill in before posting: …"); `blockers` is `fix` without the blanks message. The file is a classic script: `(function (CM) { … })(typeof window !== 'undefined' ? (window.CM = window.CM || {}) : CM)`, so in a `vm` sandbox `{ CM: {} }` it sets `sandbox.CM.reviewRules`. It formats numbers itself (`2.3M`, `2K`).
- Reviewer page: `check(text, opts)` builds ctx from `st.nums`, `CM.deals.brands()`, `CM.librarian.voice().never`, `CM.tiktok.stats().followers`, `CM.tiktok.top().views`, and returns `CM.reviewRules(...)`, so Writer's existing calls keep working.

- [ ] **Step 1: Write `rules.mjs`** loading the file with `vm.runInNewContext(src, sb)` and asserting:
  - `580 squat` passes, `600 squat` → a blocker containing `585`, with nums `{squat:585, bench:340, deadlift:575, bw:180}`;
  - `use code TimajLester` with brands `['RAW Nutrition']` and no `#ad` → a blocker containing `#ad`; the same with `#ad` at the start → no blocker;
  - `[your split]` → `blanks.length === 1`, `blockers.length === 0`, `fix.length === 1`;
  - `guaranteed results` → a blocker; `never: 'steroids'` with text `steroids` → a blocker;
  - `5M followers` with followers 2000 → a blocker; `2K followers` → none.
- [ ] **Step 2: Run it** — `node <scratchpad>/content/rules.mjs` → fails (file missing).
- [ ] **Step 3: Implement** `js/review-rules.js` by moving the body of `check()` out of `reviewer.js`, reading every input from `ctx`. Rewire `reviewer.js`. Add the script tag to both HTML files.
- [ ] **Step 4: Run it** → `RULES OK`.
- [ ] **Step 5: Commit** — `Reviewer rules in one file the server can use too`.

### Task 2: The loop's rules (`server/content.mjs`)

**Files:**
- Create: `server/content.mjs`
- Test: `<scratchpad>/content/unit.mjs`

**Interfaces:**
- Consumes: `js/review-rules.js` (Task 1).
- Produces (all mutate the `store` passed in; `today` is a New York `YYYY-MM-DD`):
  - `loadRules(file = <repo>/js/review-rules.js) -> (text, ctx) => result`
  - `reviewCtx(store, tiktok: {profile, videos}|null) -> ctx` (nums from `store.reviewer.nums`; brands from `store.deals.deals` where stage ≠ `no`; never from `store.library.voice.never`; followers from `tiktok.profile.followers`; topViews = max `views` in `tiktok.videos`, else null)
  - `settleScripts(store, rules, ctx, today, ids?: string[]) -> { approved: number, fix: number, stuck: number }`: checks every `draft` script (or only `ids`). Clean → `status 'ok'`, `okBy 'auto'`, `review`, then `ensurePost`. Blocked → `tries += 1`, `review = { blockers, check, blanks, at: today }`, and `status` is `fix`, or `stuck` once `tries >= 3`.
  - `ensurePost(store, script, today) -> post|null`: no date, or date < today → null. A post already linked (`script.postId`), or with the same date and title → link and return it. An unposted post that day not linked to another script → link it. Otherwise push `{ id, date, title, idea: '', shots: script.shots → [{t, done:false}], posted: false, postedBy: '', script: script.id }` and set `script.postId`.
  - `openDays(store, today, horizon = 14) -> string[]`: dates from tomorrow through today+horizon with no unposted post and no `ok` script; a Mon–Sun week takes no more days than `producer.target` minus its posts already planned.
  - `producerOp(store, body, today) -> { ok: boolean, error?: string }`, ops: `add {date,title,idea,shots}`, `posted {id,on}` (sets `postedOn` today and `postedBy 'you'`, or clears both), `shot {id,n}`, `del {id}`, `move {id,date}`, `target {n}` (1–14).
  - `markPosted(store, prev: number|null, next: number|null, today, yesterday) -> number`: only if both are numbers and `next > prev`; marks up to `next - prev` of the oldest unposted posts dated `yesterday` or `today` (`posted`, `postedOn: today`, `postedBy: 'auto'`).
  - `addLessons(store, list, today) -> { added, skipped }` and `dropLesson(store, id) -> boolean` on key `lessons = { v: 1, items: [{id, text ≤300, evidence ≤300, date, by: 'auto'}], dropped: [{text, date}] }`. Duplicates (case-insensitive, also against `dropped`) are skipped; max 3 per call; keep 200.
  - `digest(store, today) -> {title, message}|null`: title `Today: <post title>` or `No post planned today`. Lines: shots to film; ideas added and scripts approved since yesterday (`added`/`written` dates); stuck count; loop silent for 7+ hours. Null when there's no post today and nothing new or stuck.
  - `loopStale(store, now: Date) -> string|null`: the Watchdog text, or null.

- [ ] **Step 1: Write `unit.mjs`** with a fake store and fake rules, asserting each function above. It must include these cases:
  - Review Focus 4: an undated clean script is approved, `ensurePost` returns null and `openDays` is unchanged.
  - Review Focus 2: `markPosted(s, 335, null)`, `(335, 334)` and `(null, 336)` each return 0.
  - Review Focus 3: running `settleScripts` twice adds one post.
  - A blocked script goes `fix` (tries 1), `fix` (2), then `stuck` (3).
  - `openDays` with target 7 and 3 posts planned returns 11 dates for a 14-day horizon starting tomorrow, when no week is over target.
- [ ] **Step 2: Run** → fails (module missing).
- [ ] **Step 3: Implement** `server/content.mjs`.
- [ ] **Step 4: Run** → `UNIT OK`.
- [ ] **Step 5: Commit** — `Content loop rules: review, approve, calendar, posted, lessons, digest`.

### Task 3: Server wiring

**Files:**
- Modify: `server/server.mjs`
- Test: `<scratchpad>/content/e2e.mjs` (spawns the server with a temp `DATA_DIR`, `JARVIS_PASSCODE`, `INBOX_TOKEN`, `HOST=127.0.0.1`, a free `PORT`, and `NTFY_URL` pointing at a local mock)

**Interfaces:**
- Consumes: everything in Task 2.
- Changes:
  - `scriptsPost`:
    - Every script a job adds, updates or fills is settled right after (ids).
    - A rewrite is sent as `for: <id>` of a `fix` script and keeps its `tries`.
    - Scripts carry `scoutId`, which marks that Scout idea `sent: today`.
    - `op 'ok'` sets `okBy 'you'` and calls `ensurePost`.
    - `op 'edit'` saves `draft0` before the first edit; on a `fix` or `stuck` script it re-checks and approves it if clean.
    - `op 'del'` adds `{title, scoutId, date}` to `scripts.rejected` (keep 100).
    - The record keeps `rejected`.
  - `brief()` adds:
    - `goal` (`library.voice.goal`) and `openDays`;
    - `toFix` (id, title, date, tries, blockers, onScreen, say, caption, shots);
    - `scoutIdeas` with `id`, `rank`, `hook`, `why`;
    - `scoutArchive` (last 200 titles) and `rejected` titles;
    - `learn`: posted posts in the last 14 days with followers and likes from `tiktok.json` history the day before vs 2 days after; edited scripts' `draft0` vs current; dropped lesson texts.
    - `remembered` starts with lessons.
  - `scoutAdd`:
    - caps of 60 and 30, with overflow moved to `scout.archive` / `scout.notesArchive`;
    - accepts `rerank: [{id, rank}]`, `retire: [id]` and `source` on ideas;
    - dedupes against archive titles too.
  - Routes:
    - `POST /api/producer` (passcode) → `producerOp`, returns `{ok, error, producer}`;
    - `POST /api/lessons` (job: `{lessons}` add; passcode: `{op:'drop', id}`);
    - `POST /api/loop` (passcode: `{digest: boolean}`).
  - `PUT /api/kv/<key>` returns 409 for `scripts`, `producer`, `lessons`, `loop`.
  - `loop = { v: 1, digest: true, lastDigest: '', lastRun: '', videos: null }`; `lastRun` is set on every job POST to scout, scripts or lessons.
  - Timers: every 15 minutes, `getTikTok()` → `markPosted(prev = loop.videos, next = profile.videos)`, then `loop.videos = next` when it's a number. Every minute, after 8:00 New York, if `loop.digest` and `lastDigest !== today`: send `digest()` and set `lastDigest`, even when null.
  - At startup: `settleScripts` over drafts.

- [ ] **Step 1: Write `e2e.mjs`** asserting over HTTP:
  - A job POST of 2 scripts (one clean, one with `600 squat`) → `ok` with a Producer post, and `fix`.
  - The brief's `toFix` has the failed script; a rewrite `for` it that's clean → `ok`.
  - `openDays` shrinks by the approved dates.
  - A whole-key `PUT /api/kv/producer` → 409 and the record is unchanged (Review Focus 1).
  - `POST /api/producer {op:'posted'}` works with the cookie and gives 401 with the job token.
  - Job `POST /api/lessons` adds; passcode `drop` removes; re-adding a dropped lesson is skipped.
  - Scout: posting 70 ideas leaves 60 active and 10 archived.
  - An edited script survives a run re-sending the same title and date (Review Focus 5).
  - A job `PUT` or `GET /api/kv/scripts` → 401.
- [ ] **Step 2: Run** → fails.
- [ ] **Step 3: Implement** the changes above; update the job-token comment block.
- [ ] **Step 4: Run** `e2e.mjs`, `unit.mjs`, `rules.mjs`, and the existing `<scratchpad>/alerts/e2e2.mjs` (PO Bot still passes) → all OK.
- [ ] **Step 5: Commit** — `Server: scripts approve themselves, Producer server-owned, lessons, digest, posted from video count`.

### Task 4: Pages

**Files:**
- Modify: `js/panels/producer.js`, `js/panels/writer.js`, `js/panels/librarian.js`, `js/panels/scout.js`, `js/studio.js`
- Test: `<scratchpad>/content/ui.cjs` (Playwright against the Task 3 test server: open `#producer`, `#writer`, `#librarian`, `#scout` at phone and desktop width; no page errors; screenshots)

**Interfaces:**
- Consumes: Task 3 routes and record shapes.
- Producer:
  - every change goes through `POST /api/producer`, taking the returned `producer` with `CM.store.keep`;
  - pulls on mount and on `visibilitychange`;
  - a post with `postedBy 'auto'` shows "marked posted automatically" and an Undo;
  - a posted post whose idea isn't at stage 3 moves it there;
  - a "Morning message" on/off switch → `POST /api/loop`;
  - "Plan this week" sends `add` ops.
- Writer:
  - labels `ok` + `okBy auto` as "Approved by Reviewer", `fix` as "Being rewritten", `stuck` as "Needs you";
  - shows blockers on `fix`/`stuck`;
  - approving only sends `op 'ok'` (the server adds the post);
  - `CM.panels.writer.waiting()` returns stuck scripts (`acts`: Use it anyway → `op ok`);
  - `CM.panels.writer.health()` returns `{ ok: false, text }` from the loop's last run when stale.
- Studio: `collect()` also takes `waiting()` and `health()` from `writer` (desk `writer`).
- Librarian: a "What it learned" card from `lessons`, each with Undo → `POST /api/lessons {op:'drop'}`, plus a Goal field (`voice.goal`) in the voice guide.
- Scout: shows "N archived" and the source link on each idea.

- [ ] **Step 1: Write `ui.cjs`.**
- [ ] **Step 2: Run** → fails on the missing labels or switch.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → `UI OK` with no console errors. Look at the screenshots.
- [ ] **Step 5: Commit** — `Pages: auto-approved scripts, auto-posted undo, lessons, morning message switch`.

### Task 5: Docs, build, deploy, scheduled task

**Files:**
- Modify: `README.md` (Writer, Scout, Reviewer, Producer, Librarian rows; a "Content loop" section), `dist/jarvis.html` (`npm run build`)

- [ ] **Step 1:** Update the README and run `npm run build`. Commit and push.
- [ ] **Step 2:** Deploy with the usual flow: on the Mac, check the deployed files' hashes, fetch the commit's files from raw.githubusercontent.com by full SHA into a staging folder, check their hashes, copy, then `railway up --service jarvis --ci`.
- [ ] **Step 3:** Verify live with the passcode:
  - `/api/health` is OK;
  - `/api/kv/scripts` shows this week's drafts settled (`ok` or `fix`);
  - `/api/kv/loop` exists;
  - the brief has `openDays` and `toFix`;
  - the PO Bot still reports running.
- [ ] **Step 4:** Create the scheduled task "Content loop":
  - `CRON_TZ=America/New_York 7 7-22/3 * * *`, a fresh session each run, in the same environment as the current Sunday run, with the Google Drive connector, and no push (the 8 AM message replaces it);
  - its prompt: brief → research → `POST /api/scout` → write `openDays` + `toFix` + `scriptRequests` (≤14 per call) → `POST /api/scripts`; the 10 PM run adds ≤3 lessons; the Sunday 7 AM run also writes the week's Google Doc. Same hard rules as today's runs.
  - Disable "Script requests" and "Sunday content run" (kept for rollback).
- [ ] **Step 5:** Fire the new task once; check that Scout grew and scripts arrived and settled. Report.
