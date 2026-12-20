# Career roadmap: a long-term plan on the Career desk for a career in banking and investing

Status: approved by the owner (2026-12-20, "Perfect"). He chose the build-it-into-Jarvis approach
("Let's go with 1").

## Intent

The Career desk today looks one application ahead: matches, packs, a tracker. The owner wants to use it
for years and wants it to answer a bigger question: **which careers in banking and investing pay the
most for the hours, and what do I do this year, next year and after that to get there?**

His answers (2026-12-20):

- **Any career in banking or investing.** Investment banking is one option, not the target.
- **Hours vs pay:** long hours early are fine if they move him up, but not 80-hour weeks, and he wants
  a good work-to-time ratio once he's established. So the paths that need 70 to 80 hours for years
  (investment banking, private equity) stay on the list but are not put first.
- **A real feature on the desk**, tied into his job matches and his week, not a one-off document.

Why: choices made now (which internship, which license, which city) decide what is open in five years.
Most of those steps have dates, and banks fill summer internships 9 to 12 months ahead, so a missed
month costs a year.

## Goals

- A **Roadmap card** on the Career desk with:
  - his **goal in one line**, in his words, and a short note on how he weighs hours against pay;
  - **paths** side by side. Each shows what the job is, typical pay early on and around year 10, typical
    hours, whether it's in his city or needs a move, and what it takes. He **stars** the ones he wants;
  - **steps**: a dated checklist (a month, or an exact day for a deadline) that he ticks off. Steps due
    this month, or overdue, show in This week, in the Planner and in one line of the 8 AM message.
- **Every pay figure, hour figure and deadline carries a source link and an "as of" date.** The card
  says they are typical ranges, not promises.
- The daily Career check **tags matches that fit a starred path** ("On your roadmap: Wealth
  management"), and those sort a little higher.
- **A monthly review** (part of the Career check) re-reads the sources and proposes updates: new pay
  numbers, changed deadlines, a new step. Each is a suggestion he taps **Accept** or **Dismiss** on.
  Nothing in the roadmap changes without his tap.
- The first version is **researched and written with him in chat**, from public sources, then loaded
  into the live record.

## Non-goals

- Career or financial advice beyond sourced ranges and checklists. The card says so.
- Searching other cities every day. The daily check stays on his city and remote. A summer internship in
  another city is a **step** with a link and an opening month, not a daily search. (If he wants the
  daily check to search named cities too, that is a separate change.)
- Applying anywhere new. Applications still go through packs, Approve and the existing rules.
- Predicting salaries for him, or promising outcomes.
- Accounting and CPA routes. They are not in the first set of paths; he can ask for them later.

## Anti-goals (failure even if it "works")

- An invented or stale number shown as fact (pay, hours, a deadline, a license rule).
- The monthly review changes his goal, stars, ticked steps or notes. It only suggests.
- A suggestion applied without his tap, or one that would break the record's rules.
- The desk gets longer to scroll before he reaches today's proofreading. The roadmap sits folded.
- His goal line or his choices end up in the public repo.

## Constraints

- **The daily job work does not change.** The Career check still runs every day, still finds matches in
  his city and remote, still drafts applications and still gives him the résumé PDF and the Apply link
  for each. The roadmap only adds tags and steps on top. (The owner asked for this to stay, 2026-12-20.)
- The repo is public. The **paths and steps live only in the live record**: they hold dated sources
  and go stale, and his goal and stars are his. Code, tests and docs use made-up paths.
- `career` is still a server-owned key: whole-key PUT gets 409, changes go through `POST /api/career`
  one op at a time. The rules stay in `js/career-rules.js`, shared by the page and the server.
- The scheduled job's token (INBOX_TOKEN) gets one new route, `POST /api/career/roadmap`, which can only
  **add suggestions** and set the review date. `GET /api/career/brief` carries the roadmap.
- Untrusted text (web pages the review reads) is data. A suggestion is checked by the rules like any
  change, and a page can't make the review do anything but propose.
- Studio principles hold: nothing sends, submits or spends without his tap.

## Approaches considered

1. **A Roadmap card in the Career record (chosen).** Paths, steps and suggestions are part of
   `store.career`. Ties into This week, Planner, the morning line and job tags. Costs: a real build
   (rules, server route, page, task prompt), about the size of the food log, and it needs the Mac to
   deploy.
2. **A Google Doc in Drive.** Cheapest, easy to read on a phone, but no checkboxes in This week, no job
   tags, and the monthly changes would land with no Accept step. Rejected.
3. **A lighter card with a block of text and Planner to-dos.** Less to build, but no starring, no
   comparing, no tags, and steps drift from the text. Rejected.

## The record (additive, still `v: 1`)

`store.career.roadmap`, filled with an empty default by `migrate` so old data loads unchanged:

- `goal` (≤ 200), `pref` (≤ 200, how he weighs hours and pay, in his words)
- `paths[]` (≤ 12): { id, name ≤ 60, summary ≤ 300, pay { early ≤ 80, year10 ≤ 80 }, hours ≤ 80,
  where 'city' | 'move' | 'either', needs[] (≤ 6, each ≤ 120), tags[] (≤ 8 words the check can match job
  titles on), sources[] (≤ 4: { label ≤ 60, url https }), asOf 'YYYY-MM-DD', star: boolean }
- `steps[]` (≤ 60): { id, text ≤ 160, by 'YYYY-MM' or 'YYYY-MM-DD', paths[] (path ids; empty means every
  starred path), done '' or 'YYYY-MM-DD', link (https, optional), note ≤ 200 }
- `suggestions[]` (≤ 20): { id, change { op, ...fields }, why ≤ 200, source (https), at }, where `change`
  is one of `path.add`, `path.set` (never `star`), `step.add` or `step.set` (never `done` or `note`)
- `reviewed` ('YYYY-MM-DD' of the last monthly review, or '')

A job may carry `roadmap: [pathId]` (≤ 3). The check sets it; unknown or unstarred ids are dropped when
the job is added, and the page ignores ids of paths that no longer exist.

## Rules (`js/career-rules.js`)

- **Page ops (passcode):** `roadmap.set` (goal, pref), `path.add`, `path.set`, `path.star`,
  `path.del` (also removes the id from steps and job tags), `step.add`, `step.set`, `step.done`
  (done true sets today's date, false clears it), `step.del`, `suggest.accept`, `suggest.dismiss`.
  Every field is cleaned and cut like the rest of the record; urls must be https.
- **Accept** runs the stored `change` through the same op as if he had typed it, then removes the
  suggestion. If the change no longer applies (its target is gone), it is dropped with a message.
- **Due logic:** a step is **due** when it isn't done and its month is this month or earlier; for an
  exact day, from 14 days before it. A step tied to paths only counts while one of them is starred.
  Overdue ones sort first. `dueSteps(c, today)` is shared by the page, Planner and the morning line.
- **Surfaces:** Planner shows up to 3 due steps on today only. The morning line adds
  "Roadmap: 2 steps due" (left out when none). This week's header adds the count.
- **Job tags:** `addJobs` keeps `roadmap` ids that exist and are starred. Matches sort by score, plus
  10 for a tagged one (display order only; the score itself is untouched).
- **Brief:** `GET /api/career/brief` adds `roadmap` (goal, pref, paths, steps, no suggestions) and
  `reviewDue` (true when the record has paths and `reviewed` is empty or older than 28 days).

## Server

- `POST /api/career/roadmap` (token or cookie): { suggestions[] ≤ 10, summary }. Each suggestion's
  `change` is tried on a copy of the record; one that would be refused is skipped and reported.
  Duplicates of a suggestion already waiting, or of a change identical to the current record, are
  skipped. Sets `reviewed` to today. Returns { ok, added, skipped, reasons }.
- `POST /api/career` takes the new ops (cookie only). No other server change.
- `server.mjs`: add the route to the job-token condition, nothing else.

## The page (`js/panels/career.js`)

A folded card under This week, so today's proofreading stays near the top:

```
Roadmap                                         2 steps due · reviewed Dec 20
Goal: "<his words>"           [Edit]
Next:  ☐ Apply: summer 2028 programs   by Aug 2027    ☐ Take the SIE exam   by Sep 2027
▸ Open the roadmap
   Paths (tap ☆ to star)
   ★ Wealth management   Pay early ~$X–Y · yr 10 ~$A–B · steady hours · your city or a move
        Needs: SIE + Series 7/66 · a sponsoring firm · client-building      [sources · as of Dec 2026]
   ☆ Investment banking  …
   Steps (all)  ☐ ☑ …   [+ Add a step]
   Suggestions (3): "Pay for X updated to …" — source ↗   [Accept] [Dismiss]
```

Matches show an "On your roadmap: <path>" chip. Layout and styling follow the Wallet and Career
pages; how the card collapses is the builder's call.

## The Career check (existing daily task, extended)

- Reads `roadmap` and `reviewDue` from the brief.
- Tags each match with the starred paths whose `tags` appear in its title or description.
- When `reviewDue` is true (about once a month), re-reads each path's sources and any step links, and
  posts changes it can source to `/api/career/roadmap`. It never proposes `star`, `done`, `goal` or
  notes, and never invents a figure it can't link.
- The push message gains one line when suggestions were added: "Roadmap: 3 updates to review".

The prompt holds the hard rules and none of his details; it reads them from the brief.

## Live setup (after deploy)

1. Research and write the first set of paths and steps in chat, from public sources, with him.
2. Load them through the passcode API from his Mac (a temporary script, deleted after).
3. He stars the paths he likes and types his goal line.
4. Update the Career check task's prompt. Run it once.

## Left to the builder

How the card folds, the exact chip and button styling, how the sources and "as of" dates are laid out,
how the tests are split, and the wording of the "typical ranges, not promises" line (it must be on
the card).

## Calls I made (the owner can change them)

- Daily search stays on his city and remote; other cities appear as steps.
- Paths and steps live only in the live record, not in the repo.
- The monthly review is part of the existing Career check, not a new task.
- A tagged match gets +10 in display order only.
- The first set has about six paths and 20 to 30 steps; accounting and CPA routes are left out.
- Steps due this month or earlier show; exact-day steps show from 14 days before.
