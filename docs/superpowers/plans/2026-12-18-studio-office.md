# Studio Office Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Studio's ring of 23 desks with two office floors (Main and Social) in the look of the owner's reference, and open with the original particle intro.

**Architecture:** `js/intro.js` (new) carries the classic world's intro shader and timing onto an overlay canvas and reports greet / leave / done. `js/studio.js` keeps its desk list, live facts, panels and camera easing, and swaps the ring for two office groups built from simple meshes, one visible at a time. `js/app.js` wires the intro before the Studio's welcome.

**Tech Stack:** three.js r128 (CDN), plain browser JS, Node server; tests with Playwright against a local server.

**Spec:** `docs/superpowers/specs/2026-12-18-studio-office-design.md`

## Global Constraints

- Desk pages, data and rules do not change. `classic.html` and `js/scene.js` do not change.
- Main office rooms, in this order: planner, coach, school, wallet, career, trader, watchdog, maker, sales, money, rules, and the door `social`; hub `jarvis`.
- Social office rooms: scout, writer, reviewer, editor, producer, analyst, community, newsletter, deals, ads, and the door `main`; hub `librarian`.
- The repo is public: no personal data in code, tests or docs. Tests use made-up data.
- `npm run build` regenerates `dist/`; commit it with the change.

## Review Focus

- A link straight to a desk (`/#career`) must skip the intro and open the desk.
- On a phone (iPhone 13 size) nothing scrolls sideways and the overview's name tags don't sit on top of each other.
- Switching offices while a panel is open closes the panel and never leaves the other office's tags showing.
- Esc during the intro enters; Esc in the office closes the panel.
- No WebGL: the intro is skipped and the cards still work.

---

### Task 1: The original intro opens the Studio

**Files:**
- Create: `js/intro.js`
- Modify: `index.html` (overlay canvas `#st-intro`, greeting `#greet`, `#enterBtn`, `#skipBtn`, script tag), `js/app.js` (bootStudio), `css/studio.css`
- Test: `$S/studio/office.cjs` (scratchpad; added to `run-all.sh`)

**Interfaces:**
- Produces: `CM.intro.play({ canvas, onGreet, onLeave, onDone }) → boolean` (false = no WebGL, nothing shown), `CM.intro.enter()`, `CM.intro.skip()`, `CM.intro.active() → boolean`.

- [ ] **Step 1: Write the failing test** (`office.cjs`, part 1, wide 1440×900 and iPhone 13):
  - Load `/`: `#st-intro` visible; within 9 s `#greet` text equals the app greeting and `#enterBtn` is visible.
  - Click `#enterBtn`: within 4 s `#st-intro` is hidden and `CM.intro.active()` is false.
  - Fresh load, click `#skipBtn`: `#st-intro` hidden within 1 s.
  - Load `/#career`: `#st-intro` hidden within 1 s and the Career sheet is open.
  - No page errors.
- [ ] **Step 2: Run it.** Expected: FAIL (`#st-intro` not found).
- [ ] **Step 3: Implement.** Copy `INTRO_VERT`, the dot fragment shader, `buildIntro` and `stepIntro` timing from `js/scene.js` into `js/intro.js` with its own renderer on `#st-intro`; on done, stop the loop, release the WebGL context and hide the canvas. In `app.js` bootStudio: play the intro unless a desk hash is set; `onGreet` types the greeting (existing `typeGreeting`), `onLeave` speaks the welcome, Enter key / Esc / Enter button enter, Skip skips; "Replay entry" replays the intro.
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit** `Studio: the original particle intro opens Jarvis again`.

### Task 2: Two office floors

**Files:**
- Modify: `js/studio.js` (office lists, room layout, buildRoom, labels, camera, office switching, strip filter), `index.html` (office tabs `#st-tabs`), `css/studio.css` (tabs, two-row cards, light-room labels)
- Test: `$S/studio/office.cjs` part 2

**Interfaces:**
- Consumes: `CM.intro.active()` (camera holds its fly-in until the intro leaves).
- Produces: `CM.studio.office() → 'main'|'social'`, `CM.studio.goOffice(id)`; existing `init/refresh/count/setPaused/escape` unchanged.

- [ ] **Step 1: Write the failing test** (`office.cjs` part 2, after Skip):
  - `CM.studio.office() === 'main'`; `.st-card` ids in order equal the main list (11 desks + `social`) and `jarvis` first.
  - Visible `.st-lab` names are exactly the main office's 13; none of `writer`, `scout`.
  - Click the `social` card: office becomes `social`; cards equal the social list plus `main`, `librarian` first; no main-office tag visible.
  - Click `#st-tabs [data-office="main"]`: back to main.
  - In social, click the `writer` card: panel shows "Open Writer"; then `goOffice('main')` closes the panel.
  - iPhone 13: `scrollWidth - innerWidth <= 1`; in the overview, no two visible tags overlap by more than 4 px.
  - Esc with a panel open closes it.
- [ ] **Step 2: Run it.** Expected: FAIL (`CM.studio.office is not a function`).
- [ ] **Step 3: Implement** the floors: rectangular floor, window walls with a drawn night skyline, aisle stream (flowing shader) with plants, glass rooms (pale panes plus frame lines) with desk, chair, screen in the desk color, plant and an original chunky figure; the hub room at the far end (Jarvis's big screen in Main, the Librarian's particle brain in Social); the door rooms marked with a big sign; arcs within the office, cross-office links ending at the door; pulse ring and blinking tag for desks that need him; overview camera per aspect (portrait looks down the aisle), tap to zoom; office switch = quick fade, swap groups, camera to the entrance.
- [ ] **Step 4: Run it.** Expected: PASS. Look at the phone and wide screenshots and adjust until it reads like the reference.
- [ ] **Step 5: Commit** `Studio: a main office and a social office in place of the ring`.

### Task 3: Suite, docs, deploy

**Files:**
- Modify: `$S/career/ui.cjs` (click `#skipBtn` before using the Studio), `index.html` meta description, `README.md` Studio section, `dist/*`
- [ ] Run `$S/run-all.sh`. Expected: `ALL SUITES OK`.
- [ ] Commit, push, deploy from the Mac with the hash check, and check the live page loads with no errors.
