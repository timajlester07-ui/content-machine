# YouTube Floor Implementation Plan

> Executed inline (superpowers:executing-plans), as the owner has chosen for earlier plans.

**Goal:** A third Studio floor whose Idea Dump, Cartoon Scout and Cartoon Writer turn ideas into cartoon scripts with no approvals.
**Architecture:** `server/tube.mjs` holds plain rules over `store.tube` (server-owned). Two job-token routes feed it from the Content loop; one passcode route takes the page's changes. `js/panels/tube.js` draws three pages from that record; `js/studio.js` gets a third office.
**Spec:** docs/superpowers/specs/2026-12-24-youtube-floor-design.md

## Global constraints

- Public repo: no employer, person, handle-specific or personal text in code, tests or docs.
- `tube` is server-owned: a whole-key save gets 409. The job token can only read the brief and add.
- Limits: 10 Scout ideas a day, 3 Scout scripts a day, pause at 20 unmade; dumps and redos are never limited.

## Record

`tube: { v: 1, dumps: [{ id, text, at, day, scripts: [] }], ideas: [{ id, title, gag, why, source, day, script }],
nah: [title], scripts: [{ id, title, from: 'dump'|'scout', dump, idea, lines: [{ who, voice, say }], shots: [],
twist, yt: { title, description, tags }, day, status: 'ready'|'redo'|'made', note, love, made }], tossed: [title], lastRun }`

## Tasks

1. **Rules** `server/tube.mjs`: `brief(store, today)`, `run(store, body, today)`, `op(store, body, today)`. Tests: unit.
2. **Routes** in `server/server.mjs`: `GET /api/tube/brief`, `POST /api/tube/run` (job token), `POST /api/tube` (passcode); `tube` in `SERVER_OWNED`. Tests: e2e.
3. **Pages** `js/panels/tube.js`, `index.html`, `classic.html`, `js/app.js`, `js/panels/jarvis.js`, `css/style.css`. Tests: ui.
4. **Floor** in `js/studio.js`, `css/studio.css`: third office, doors, tab, store props, desk panels. Tests: office suite updated.
5. **Docs, build, full suite, deploy, Content loop prompt.**

## Review focus

- A dump sent while a run is writing is not marked done by that run.
- A script for a tossed or already-written idea is skipped, not duplicated.
- Pasted markup in a dump or script shows as text.
- An old page left open can't wipe the record.
- A run that repeats itself (network retry) adds nothing twice.
