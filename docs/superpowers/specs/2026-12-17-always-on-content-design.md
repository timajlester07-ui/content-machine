# Always-on content network (Scout → Writer → Reviewer → Producer → Editor)

Date: 2026-12-17. Status: design, waiting for the owner's OK.

## Why

The owner works about 40 hours a week and is in school. He wants the content side of Jarvis to run by itself, with no taps and no pauses. Scout keeps finding ideas and trends, Writer keeps writing, Reviewer keeps checking and sending back, and each desk hands its work to the next. The idea bank keeps growing. His only jobs are filming, AirDropping clips and posting in TikTok Studio.

Today every handoff waits on him. This week the desks wrote 7 scripts. None were approved, none of the 7 planned posts was marked as posted, and all 7 edits were waiting for clips.

## Goals

- Ideas, scripts, review and the posting calendar flow from desk to desk with no tap from the owner.
- At least 14 days of finished, checked scripts are on the calendar at all times (target 7 a week, one a day), plus a few spares.
- Scout researches several times a day. Its idea bank and trend notes grow, with an archive instead of deletes.
- The system learns from what gets posted and from the owner's edits, writes what it learned into the Librarian by itself, and every later run reads it.
- If the loop stops (a failed run, a missing key), Watchdog says so.

## Non-goals

- Posting, scheduling or touching TikTok in any way. Posting stays manual in TikTok Studio (house rule: no TikTok automation, official APIs only).
- Reading TikTok comments or DMs (no official access). Community stays manual.
- Editing video. Editor keeps its current flow: clips come to the Mac and a Claude session edits them.

## Anti-goals (a failure even if it runs)

- Scripts with made-up lift, follower or view numbers, or a sponsored post without #ad, reaching the calendar. Reviewer's hard checks must hold with no human in the loop.
- Runs piling up duplicate ideas or scripts, or overwriting anything the owner edited.
- A page left open on his phone saving over what the server added (the race Writer already fixed for scripts).
- Burning through his Claude plan for little gain.

## Constraints

- The server has no Claude key (`ANTHROPIC_API_KEY` is optional and not set). Research and writing happen in scheduled Claude Code runs, which can run at most once an hour and count against the owner's Claude plan.
- Scheduled runs reach Jarvis only through the job token (`INBOX_TOKEN`, added to their requests by the environment). Each new route they need must be added to the job allow-list in `server/server.mjs` and kept as narrow as the current ones.
- The repo is public. No personal data in code or docs.
- Data is stored in `store.json` on the Railway disk. Producer (`producer`) and Editor (`editor`) are saved today with whole-key PUTs from the page.

## Approaches considered

1. **Scheduled runs think; the server does the plumbing (picked).** A "Content loop" scheduled task runs every 3 hours from 7 AM to 10 PM New York (6 runs a day). It does the research and writing. The server does everything rule-based the moment data arrives: Reviewer, approval, calendar, marking posts as posted, the daily phone message. No new keys or bills. It runs about 6 times a day instead of 2 a week. If plan usage runs high, cut it to 3 a day.
2. **The server runs Claude itself.** Add an Anthropic API key and the server loops on its own, as often as wanted. It's truly constant, but it's a separate pay-per-use bill, web research costs extra through the API, and the owner hasn't chosen to add a key. It can be added later on top of approach 1.
3. **Keep the loop in the browser.** Rejected: it only runs while a page is open, which is the "pause" he wants gone.

The owner accepted approach 1 on Dec 17 ("if I were designing this myself…"), and asked for the earlier recommendations to follow (Phase 2).

## Design (Phase 1: the content loop)

### 1. Scout: research several times a day, a growing bank

- The new scheduled task "Content loop" (`CRON_TZ=America/New_York 7 7-22/3 * * *`) replaces "Script requests" (twice a day) and folds in the Sunday run. The Sunday 7 AM run also writes the week's Google Doc as before.
- Each run: `GET /api/brief`. Web research covers powerlifting news and meets, gym TikTok trends (public pages through web search, no TikTok logins), questions beginners keep asking, and seasonal angles. Then `POST /api/scout` with up to 12 new ranked ideas (title, hook, why, source link) and up to 6 trend notes with links.
- The run re-ranks too: the brief gives the current bank, and the run may send `rerank: [{id, rank}]` and `retire: [id]` for stale trends.
- Server: active ideas cap goes from 40 to 60. Ideas pushed out, or retired, move to `scout.archive` instead of being deleted (cap 1,000, oldest out). Notes work the same way (active 30, archive 500). The brief sends the last 200 archived titles so runs don't repeat them.
- Ranking follows the owner's goal, read from a new Librarian field `voice.goal` (from the survey). Until he answers: growth first, then Playbook buyers and sponsors.

### 2. Writer: always 14 days ahead

- Same run. The brief gets a new `openDays` list: the dates from tomorrow through 14 days out with no approved script and no planned post (today is left out, since a script written at 4 PM is too late to film today; builder's call). The run writes one script per open day from the top unused ideas, plus any `scriptRequests`, up to 14 per run (the current limit).
- Each script sent carries `scoutId` (the Scout idea it came from), so the idea is marked as used. It's a new field because `ideaId` already means a TikTok pipeline item (builder's call).
- The run also rewrites scripts that Reviewer sent back (`brief.toFix`, below).

### 3. Reviewer: on the server, on arrival

- Move Reviewer's checks (`check()` in `js/panels/reviewer.js`) into one rules file that both the page and the server use, so they can't drift. The builder picks how to share it: a plain script that sets `window.CM.reviewRules` in the browser and `module.exports` for the server, or the server reading the same file.
- The server needs the same inputs the page uses: real lift numbers (`reviewer.nums`), sponsor brands (`deals`), the voice guide's never list (`library.voice.never`), and TikTok followers and top views (`tiktokCache`).
- Every script that arrives through `POST /api/scripts` is checked right away:
  - **Blockers:** any `fix` item except blanks in [brackets]. This covers wrong lift or follower numbers, missing #ad on a sponsored script, risky claims and voice "never" words. The script gets `status: 'fix'` and keeps the reasons in `review`.
  - **Blanks** don't block, because scripts use [brackets] on purpose for things only he knows. They show on the post so he fills them in while filming.
  - `check` items (hook length, hashtag count, length) are kept as notes and don't block.
- `brief.toFix` lists scripts with `status: 'fix'` and their reasons. The next run rewrites them, and they are checked again. After 2 failed rewrites a script gets `status: 'stuck'`. It stays off the calendar, shows on Writer, and goes into Waiting on you. That is the only case that asks him for anything.

### 4. Approval and the calendar: no "Sounds like me"

- A script that passes gets `status: 'ok'` with `by: 'auto'`. The server then adds a Producer post for its date with its shot list, unless that date already has a post (one a day, the posting target). Editor's queue follows Producer by itself (rows come from posts), so the edit shows up as "Waiting for clips".
- Producer becomes server-owned like Writer: a `POST /api/producer` with ops (`add`, `posted`, `shot`, `del`, `move`) that the page uses instead of a whole-key PUT, so an open page can't save over posts the server added. The page re-reads the record when it comes back into view (like Scout does now).
- "Plan this week" stays as a button but isn't needed.
- He can still edit, move or delete any script or post. Rules for edits:
  - An edited script is never overwritten (current rule).
  - Writer keeps the first version (`draft0`) when he edits, for the learning step.
  - A deleted script's title and idea go on a `rejected` list (last 100), so the loop doesn't bring it back.

### 5. Posted, by itself

- Jarvis already reads the public profile every 15 minutes (`videos`, the video count). When the count goes up from the last known count (a failed or empty fetch never counts as a change; builder's call), the server marks the oldest unposted post dated today or yesterday as posted, with `postedBy: 'auto'` and `postedOn`. It does the same for the TikTok pipeline item. If there's no such post, nothing changes. Producer shows "marked posted automatically" with one tap to undo.

### 6. Learning: nightly, written by itself

- The 10 PM run also does the day's learning. The brief gets a `learn` block:
  - posts marked posted in the last 14 days, with follower and like changes in the 48 hours after each;
  - scripts he edited, with `draft0` and the final version;
  - scripts he deleted (`rejected`);
  - per-video views, only once TikTok's official API is connected (not required for launch).
- The run sends up to 3 lessons to a new `POST /api/library/lessons` (job token, add-only), for example "Hot takes in the style of the bench video got posted; explainers sat unfilmed."
- The server saves each lesson as a Librarian note with `kind: 'lesson'`, `by: 'auto'` and the evidence line. Lessons apply at once (no approval, per the owner) and show in a "What it learned" log on Librarian with one tap to undo. Undoing a lesson moves it to `library.dropped`, and runs are told not to re-learn it.
- `brief.remembered` already sends the last 40 notes. Lessons come first in it.

### 7. One phone message a day

- At 8 AM New York the server sends one ntfy message on the existing topic (`NTFY_TOPIC`): today's post and how many shots it has, what came in since yesterday (ideas, scripts ready), and anything stuck. Tapping it opens Jarvis on Producer. There's an on/off switch on Producer. Nothing is sent if there's nothing to say.

### 8. Watchdog

- The server records when the loop last wrote (`scout.updated` time, and the last scripts POST from the job). Watchdog flags "Content loop hasn't run since <time>" after 7 hours between 7 AM and 11 PM. The scheduled run's own failure notice already reaches his phone.

### 9. Survey answers (the owner offered)

- The Librarian fields `voice.goal` (new), `voice.phrases`, `voice.opinions` and `voice.never` are filled from his answers. Phrases and opinions shape writing. The never list feeds Reviewer's blockers.

## Phase 2 (after Phase 1 ships, same session)

- **School from CougarVIEW, before Jan 11.** A daily read-only scheduled check of his CougarVIEW calendar (Google Calendar connector) sends deadlines and exams to a new `POST /api/school` (job token, add or update by calendar event id, never deletes his own entries). School plans study time back from each test as it does now.
- **Wallet spending from email.** The daily email check also reports card receipts and purchase alerts as a new inbox kind `spend`. Following the no-taps direction, email findings apply themselves with one tap to undo, for spending, new bills, price changes, cancellations and paid marks. Look-only stays: nothing logs in to a bank or moves money.
- **Dim the empty desks.** Sales, Money, Newsletter and Ads show dimmed until the Playbook is on Payhip (a Maker product with a store link).
- **Old scheduled tasks.** Turn off "NVDA hourly price check" (no runs until next November). For "Jarvis: Morning" (from Nov 12, writes to the old dashboard with out-of-date facts, overlaps the daily email check), wait for the owner's answer: keep it and update its facts, or turn it off.

## Left to the builder

- How the Reviewer rules file is shared between page and server.
- Field names beyond the ones above, and the exact brief shape (keep it small: the brief is read 6 times a day).
- Whether the Content loop's research and writing are one run or two back-to-back steps in the same run.
- Tests: extend the scratch end-to-end test (mock job token) to cover script arrives → checked → approved → on the calendar; a blocked script → rewritten → approved; stuck after 2 tries; the video count rising → posted; an open page not saving over server posts; the archive cap; lesson add and undo.

## Done when

- With no tap from the owner for 3 days, Producer always shows 14 days of approved posts, Scout's bank has grown, and nothing fake or undisclosed got through (checked against the Reviewer rules).
- His edits survive every run. A deleted script doesn't come back.
- The 8 AM message arrives, and Watchdog flags a stopped loop.
