# Wallet: Spending From Email, Money Plan and Trip Funds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The daily email check logs purchases, bill payments and set-aside income straight into Wallet with Undo. Wallet shows a rule-of-thumb money plan with trip funds, and the 8 AM message gets a money line.

**Architecture:**
- **Shared rules file.** A new classic script, `js/money-rules.js` (`CM.moneyRules`), holds every Wallet rule as plain functions over the wallet record: the record shape, its changes, applying and undoing email findings, the plan, and the morning lines.
- **One implementation for page and server.** The page applies changes with it at once. The server loads the same file in a `vm` sandbox, like `js/review-rules.js`, and applies the same changes.
- **Wallet becomes server-owned.** The page sends each change to `POST /api/wallet`. Email findings are applied inside `POST /api/inbox`.

**Tech Stack:** Node 22 ESM, no new dependencies. The browser panels are plain scripts on `window.CM`. Tests are plain `node:assert` scripts in the session scratchpad (the repo has no test runner), plus Playwright for the page.

**Spec:** `docs/superpowers/specs/2026-12-18-wallet-money-plan-design.md` (sections 1–6, including 3b).

## Global Constraints

- Look-only: no bank, card or brokerage connections, no moving money, no stock or fund picks.
- The job token's allow-list does not change. `POST /api/wallet` takes the passcode only.
- `wallet` joins `SERVER_OWNED`. A whole-key `PUT /api/kv/wallet` returns 409.
- `spend` amounts arrive positive and are stored as negative tx. Income tx are positive.
- Everyday spending = outflow tx excluding categories `Bills` and `Trips`.
- Starter cushion is $1,000. The full cushion is 3 × (bills + last full month's Groceries + Gas and transport).
- The rate gap that counts is ≥ 0.50 percentage points. A savings balance is stale after 35 days.
- Auto items are kept 30 days: they carry `resolved` = the time they were applied, so the existing trim keeps them.
- The server strips every run of 4 or more digits from the `name` and `note` of Wallet items.
- Plan copy, verbatim: "Rules of thumb, not financial advice. Wallet never moves money."
- **Public repo:** no personal data in code, tests or docs. His bank, cards, trips, side income, balances and amounts go only in the live record (set through the API) and the scheduled task's prompt. Tests use made-up numbers.
- No model identifiers in commits. Use the session's commit trailer.
- Ruling (set-aside income history): the expected set-aside income per month is the average of the last two full months *on or after the month of the first such income*. With only one full month, use that month. With none, use this month's pace (this month's sum ÷ today's day × days in month). The spec's "last two full months" would count months before he started as zero.

## Review Focus

1. A phone still running the old Wallet page sends a whole-key PUT: the server refuses it (409) and the record is unchanged. (Task 4 e2e)
2. A rerun of the email check, or a CSV import, brings a purchase already logged: no second tx. (Task 2 unit, Task 4 e2e)
3. A debit payment to a tracked pay-later plan arrives as `paid`: the plan is marked paid and no tx is added, so it isn't counted twice. (Task 2 unit)
4. He undoes a logged item after other changes were made: only that item's effect is reversed. A canceled bill comes back with its paid months intact. (Task 2 unit)
5. His existing v1 Wallet (bills with paid months, tx, goal, budget) survives migration unchanged, and migrating twice changes nothing. (Task 1 unit)

---

### Task 1: Shared money rules: the record and its changes

**Files:**
- Create: `js/money-rules.js`
- Modify: `index.html`, `classic.html` (add `<script src="js/money-rules.js"></script>` right before `js/panels/wallet.js`), `<scratchpad>/run-all.sh` (add each new suite as it lands)
- Test: `<scratchpad>/wallet/rules.mjs`

**Interfaces:**
- Produces `CM.moneyRules` (classic-script wrapper like `js/review-rules.js`, so `vm.runInNewContext(src, { CM: {} })` sets `sb.CM.moneyRules`):
  - `CATS`: Wallet's 10 categories plus `'Trips'` (before `'Other'`).
  - `guess(desc, amount) -> cat`: moved from `wallet.js` (`GUESS` list unchanged).
  - `matchBill(bills, it) -> bill|null`: moved from `wallet.js`. Matches by `billId`, else either normalized name containing the other (3+ chars).
  - `billDate(bill, ym) -> 'YYYY-MM-DD'`.
  - `migrate(w|null) -> v2 wallet`, in place when possible. v2 adds:
    - `takeHome: null`;
    - `accounts: { savings: { balance: null, asOf: '', apy: null, apyAsOf: '', rateCheck: null }, investing: { balance: null, asOf: '' }, roth: false }`;
    - `trips: []`, `sources: []`, `fundSpent: 0`;
    - on each bill, `paidAmt: {}` if missing.
    Everything v1 had is kept as is.
  - `op(w, body, today, newId) -> { ok, error?, added?, dupes? }`, which mutates `w`.
    - Adds use `body.id` when it matches `/^[a-z0-9]{4,24}$/i` and is unused, else `newId()`. This way the page's id and the server's id agree.
    - Ops:
      - `tx.add {date, amount, desc, cat}`;
      - `tx.del {id}` (a tx with `trip` takes `-amount` back off that trip's `paid`);
      - `tx.cat {id, cat}`;
      - `tx.amount {id, amount}` (clears `estimate`);
      - `tx.import {rows: [{date, amount, desc}], batch}` (dedupe on `date|amount|desc` lowercase; category from `guess`; returns `added`, `dupes`);
      - `tx.undoImport {batch}`;
      - `bill.add {name, amount, day, kind}`;
      - `bill.del {id}`;
      - `bill.set {id, amount?, day?, apr?, balance?, payLater?, varies?}`;
      - `bill.paid {id, ym}` (toggle; un-marking also drops `paidAmt[ym]`);
      - `budget {amount|null}`;
      - `goal.set {name, target}`, `goal.add {amount}`, `goal.drop`;
      - `trip.add {name, date, cost}`, `trip.set {id, name?, date?, cost?}`, `trip.del {id}`;
      - `trip.pay {id, amount, fromFund}` (`paid += amount`; `fundSpent += amount` when `fromFund`; a negative amount corrects);
      - `source.add {name, usual, forTrips}`, `source.set {id, name?, usual?}`, `source.del {id}`;
      - `accounts {savings?: {balance?, apy?}, investing?: {balance?}, roth?}` (a balance sets its `asOf` to `today`);
      - `takeHome {amount|null}`.
    - Unknown op → `{ ok: false, error: 'Unknown change.' }`. Missing id → `{ ok: false, error: 'That item is gone. Reload the page.' }`. Trip `date` is `YYYY-MM` or `YYYY-MM-DD`.

- [ ] **Step 1: Write `rules.mjs`.** Load the file in a sandbox and assert:
  - **Review Focus 5:** a v1 record `{v:1, budget:500, goal:{name:'G', target:100, saved:10}, bills:[{id:'b1', name:'Phone', amount:45, day:3, kind:'bill', paid:{'2026-12':true}}], tx:[{id:'t1', date:'2026-12-02', amount:-9.5, desc:'Cafe', cat:'Food', src:'typed', batch:''}]}` migrates to v2 with those fields deep-equal and the new defaults present. `migrate(migrate(x))` deep-equals `migrate(x)`.
  - `op(w, {op:'tx.add', id:'abcd1234', date:'2027-01-05', amount:-12, desc:'Shell'}, …)` adds a tx with id `abcd1234` and cat `Gas and transport`.
  - `tx.import` of 3 rows, one already present → `added 2, dupes 1`. `tx.undoImport` removes the 2.
  - `bill.paid` toggles on and off, and off drops `paidAmt`.
  - `trip.pay {fromFund:true, amount:50}` → trip `paid 50`, `fundSpent 50`.
  - Deleting a tx with `trip` lowers that trip's `paid`.
  - Unknown op → `ok:false`. Unknown id → the reload message.
- [ ] **Step 2: Run** `node <scratchpad>/wallet/rules.mjs` → fails (file missing).
- [ ] **Step 3: Implement** `js/money-rules.js` and add the script tags.
- [ ] **Step 4: Run** → `MONEY RULES OK`.
- [ ] **Step 5: Commit**: `Wallet rules in one file the server can use too`.

### Task 2: Email findings apply themselves, with Undo

**Files:**
- Modify: `js/money-rules.js`
- Test: `<scratchpad>/wallet/email.mjs`

**Interfaces:**
- Consumes: Task 1 (`migrate`, `matchBill`, `guess`, `op`).
- Produces:
  - `applyEmail(w, it, today, newId) -> { ok: true, undo } | { ok: false, reason: 'dupe'|'have'|'nobill'|'noamount'|'bad' }`. `it` is a cleaned inbox item: `kind`, `name`, `amount`, `date`, `month`, `billId`, `day`, `cat`, `source`, `trip`, `varies`, `note`, `email`.
    - `spend`: needs `amount` and a date (`date`, else `email.date`, else `today`). Adds tx `{amount: -amount, desc: name, cat: valid cat || guess, src: 'email'}`. A tx with the same date, amount and lowercase desc → `dupe`. If `trip` names a trip (case-insensitive, either name containing the other), set `cat 'Trips'` and `tx.trip`, and add the amount to that trip's `paid`.
    - `income`: needs `amount`, else the source's `usual` (then `estimate: true`), else `noamount`. Adds a positive tx with cat `Income` and `source` when the source exists. A second income for the same source and date → `dupe`.
    - `paid`: `ym = month || today`'s month. A matched bill → `paid[ym] = true`, `paidAmt[ym] = amount` when given. No match with `varies` and `amount` → add the bill `{name, amount, day: email date's day || 1, kind: 'bill', varies: true, paid: {[ym]: true}, paidAmt: {[ym]: amount}}`. Otherwise `nobill`.
    - `change` (needs a match) sets the amount. `bill`/`sub`: a match with the same amount → `have`; a match with a new amount → change; no match → add. `cancel` (needs a match) removes the bill.
    - `apy` sets `savings.apy` and `apyAsOf`. `rates` sets `savings.rateCheck = {at: today, best: amount, note}`.
    - Every `ok` returns `undo`: plain data that `undoEmail` needs (ids and previous values, a copy of a removed bill and its index).
  - `undoEmail(w, undo) -> boolean`: reverses one applied item. It returns false if what it would reverse is gone. A tx undo also takes a trip's `paid` back down.

- [ ] **Step 1: Write `email.mjs`** asserting:
  - A `spend` 23.99 'Store' → one tx of −23.99. The same again → `dupe` and still one tx (**Review Focus 2**).
  - **Review Focus 3:** `paid` for a tracked pay-later bill with amount 36.63 → bill paid this month, `paidAmt` 36.63, tx count unchanged.
  - **Review Focus 4:** cancel bill X, then add bill Y (op), then `undoEmail` → X is back with its `paid` months and Y is still there. Undo a spend after a later `tx.add` → only the spend is gone.
  - `paid` with `varies` and no matching bill adds a varying bill marked paid. Without `varies` → `nobill`.
  - `income` with `source` and no amount uses `usual` 60 and `estimate: true`. A second one the same day → `dupe`.
  - `spend` with `trip:'trip a'` against trip 'Trip A' → cat `Trips`, trip `paid` up. Its undo brings `paid` back.
  - `apy` and `rates` set and undo.
- [ ] **Step 2: Run** → fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `email.mjs` and `rules.mjs` → `EMAIL OK`, `MONEY RULES OK`.
- [ ] **Step 5: Commit**: `Wallet: email findings apply themselves, each with an undo`.

### Task 3: Money plan, trip funds and the morning lines

**Files:**
- Modify: `js/money-rules.js`
- Test: `<scratchpad>/wallet/plan.mjs`

**Interfaces:**
- Consumes: Task 1's record shape.
- Produces:
  - `plan(w, today) -> P`. `P` has these fields:
    - `takeHome`, `takeHomeSuggest` (average Income tx of the last two full months, excluding set-aside sources, when both months have income; else null);
    - `bills` (monthly; `varies` bills use the average of their last 3 `paidAmt`, else `amount`), `everyday`, `leftover`;
    - `steps: [{key, label, need, give}]`, with keys `starter`, `payLater`, `trips`, `cushion`, `invest`, in that order;
    - `trips: [{id, name, date, cost, paid, fromFund, fromSavings, fromSide, still, monthsLeft, monthly, status: 'needsCost'|'covered'|'saving'}]` (past trips left out);
    - `fund: {balance, perMonth}`, `pot: {balance, cushion}`, `cushionTarget`;
    - `rate: {apy, best, gap, worth}|null` (`gap` rounded to 2 decimals; `worth` = savings balance × gap ÷ 100, rounded to whole dollars);
    - `nudges: string[]`, `short: [{key, label, amount}]`;
    - `rothNote: string|null`.
  - Algorithm, per spec 3 and 3b:
    1. The trip fund fills trips first, soonest first.
    2. Then the savings pot: $1,000 to the cushion, then trips, then the rest to the cushion.
    3. Expected set-aside income (Global Constraints ruling) is spread soonest first over what each trip still needs.
    4. Pay covers the rest ÷ months left.
    5. Leftover goes through the steps in order. Each step gives `min(need, what's left)`; any gap goes in `short` (trips are named per trip).
  - `line(w, today) -> string[]`: the morning lines, per spec section 5.
    - Money is in whole dollars. The month is a short name (`Jan`), the weekday a short name (`Fri`).
    - It returns `[]` when the wallet has no bills, no tx and no trips.

- [ ] **Step 1: Write `plan.mjs`.** Build this fixture, with today `2027-01-15`:
  - **Money:** takeHome 2400.
  - **Bills:**
    - A 100;
    - B 50 (`payLater`, apr 0);
    - C `varies` (amount 80, `paidAmt` `{2026-11: 60, 2026-12: 90}`);
    - D 25 (`payLater`, apr 20, balance 200);
    - E 10 (`payLater`, apr null).
  - **December tx:**
    - spending: −300 Food, −100 Groceries, −50 Gas and transport, −40 Bills, −30 Trips;
    - income: +500 Income, and +120 Income from source `side` (`forTrips`, usual 60).
  - **January tx:** +60 from `side`.
  - **Savings:** balance 1500 (asOf `2026-12-01`), apy 3.1, `rateCheck {at:'2027-01-15', best:4.2}`.
  - **Trips:**
    - 'Trip A' `2027-03`, cost 900, paid 100;
    - 'Trip B' `2027-06-10`, no cost;
    - 'Trip C' `2027-07`, cost 1200;
    - a past trip `2026-12`.

  Assert:
  - `bills 260`, `everyday 450`, `leftover 1690`.
  - Fund 180, `perMonth 120`.
  - Trip A: `fromFund 180`, `fromSavings 500`, `monthsLeft 2`, `monthly 0`.
  - Trip C: `monthsLeft 6`, `monthly 100`.
  - Trip B `status 'needsCost'`. The past trip is absent.
  - Steps give: starter 0, payLater 200, trips 100, cushion 230 (`cushionTarget` 1230), invest 1160.
  - `rate.gap` 1.1 and `rate.worth` 17. `nudges` includes 'Update your savings balance'. `rothNote` is non-null.
  - With takeHome 800: `short` is `[{key:'payLater', amount:110}, {key:'trip', label:'Trip C', amount:100}, {key:'cushion', amount:230}]` (labels aside).
  - `line(w, '2027-01-15')` includes a `Jan: $` line and `Trips: $100 a month, on track`, and contains `3.1%` and `4.2%`. `line(migrate(null), …)` is `[]`.
- [ ] **Step 2: Run** → fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `plan.mjs`, `email.mjs`, `rules.mjs` → all OK.
- [ ] **Step 5: Commit**: `Wallet: money plan, trip funds from set-aside income and savings, morning lines`.

### Task 4: Server wiring

**Files:**
- Create: `server/money.mjs` (`loadMoney(file = <repo>/js/money-rules.js) -> CM.moneyRules`, the same `vm` loading as `loadRules`)
- Modify: `server/server.mjs`, `server/content.mjs` (`digest`)
- Test: `<scratchpad>/wallet/e2e.mjs` (spawns the server the same way `<scratchpad>/content/e2e.mjs` does); add one `digest` case to `<scratchpad>/content/unit.mjs`

**Interfaces:**
- Consumes: Tasks 1–3.
- Changes:
  - At startup: `store.wallet = M.migrate(store.wallet)`. `SERVER_OWNED` gains `'wallet'`.
  - `INBOX_KINDS` gains `spend`, `income`, `apy`, `rates`.
  - `cleanInboxItem`:
    - keeps `cat` (in `CATS`), `source` (slug ≤ 24), `trip` (≤ 40) and `varies` (boolean);
    - strips `/\d{4,}/g` from `name` and `note` of Wallet kinds;
    - `name` max 60 for `spend`/`income`;
    - `spend` needs `amount`; `apy` and `rates` need `amount` < 20.
  - `inboxAdd`: Wallet kinds (`spend`, `income`, `paid`, `change`, `bill`, `sub`, `cancel`, `apy`, `rates`) go through `M.applyEmail`.
    - `ok` → stored with `status 'auto'`, `undo`, `resolved: now`.
    - `dupe` or `have` → skipped.
    - `nobill` → kept waiting (`status 'new'`).
    - `noamount` or `bad` → skipped.
    - The store is saved when anything applied. The reply adds `logged`.
  - `inboxView()` and boot `inbox` add:
    - `logged`: auto and undone items of the last 30 days, newest first;
    - `trips: [{name, date}]` and `sources: [{id, name}]`;
    - `savingsApy`, `rateCheckAt`;
    - on each bill, `varies` and `payLater`.
  - `POST /api/wallet` (passcode):
    - `{op: 'email.undo', id}` finds an auto item, runs `M.undoEmail` and sets `status 'undone'`;
    - every other op runs `M.op(store.wallet, body, nyDay(), uid)`;
    - the reply is `{...r, wallet: store.wallet}` with 200 or 400.
  - `content.mjs` `digest(store, today, now, money = [])` appends the money lines. With no content lines and some money lines, it returns `{title: 'Money today', message}`. `morningMessage` passes `M.line(store.wallet, today)` and uses `/#wallet` as the click target for that title.

- [ ] **Step 1: Write `e2e.mjs`** asserting:
  - Job `POST /api/inbox` with a `spend` (name `'SHOP 123456'`), a `paid` for a seeded bill, and an `income` with a source → `logged 3`, and `/api/kv/wallet` has the tx (desc without the digits) and the bill paid.
  - The same POST again → `logged 0` (**Review Focus 2**).
  - `GET /api/inbox` `logged` has 3 items, and `items` doesn't include them.
  - `POST /api/wallet {op:'email.undo', id}` with the cookie → that tx is gone and the item is `undone`. The same with the job token → 401.
  - **Review Focus 1:** a whole-key `PUT /api/kv/wallet` → 409, record unchanged.
  - `POST /api/wallet {op:'trip.add', …}` → 200 with `wallet.trips` length 1.
  - A v1 `wallet` in the seed `store.json` comes back as v2 with its bills.
  - In `content/unit.mjs`: `digest` with no content and money `['x']` → title `Money today`.
- [ ] **Step 2: Run** → fails.
- [ ] **Step 3: Implement.** Update the job-token comment block (no new routes for the token).
- [ ] **Step 4: Run** all suites: `wallet/*.mjs`, `content/*.mjs`, `alerts/e2e2.mjs` → OK.
- [ ] **Step 5: Commit**: `Server: Wallet is server-owned; email findings apply themselves; money line in the morning message`.

### Task 5: Wallet page

**Files:**
- Modify: `js/panels/wallet.js`, `js/studio.js` (Wallet's `job` text: "Logs spending from your email, plans savings and trips. Look-only: it never connects to your bank or moves money.")
- Test: `<scratchpad>/wallet/ui.cjs` (Playwright against the Task 4 test server, seeded with made-up bills, trips and logged items; `#wallet` at 390 px and 1280 px; no page errors; screenshots)

**Interfaces:**
- Consumes: `CM.moneyRules` (Tasks 1–3), `POST /api/wallet`, `inbox.logged`.
- Page behavior:
  - `st = M.migrate(CM.store.get('wallet', null))`.
  - `change(body)`: give adds an id from `CM.uid()`, apply `M.op(st, body, D.today(), CM.uid)`, `CM.store.keep`, render, then `CM.store.send('wallet', '/api/wallet', body)`. When the answer is `last` and `v === 2`, take `wallet`. Errors show in the card.
  - Pull on mount and on `visibilitychange` (as Producer does).
  - Every write that used to call `save()` becomes an op, CSV import included: parse in the page, send `tx.import` rows.
- `CM.wallet` keeps its current functions and meanings, and adds `plan()`.
- Cards:
  - **Logged from email**: auto items with amount, date, source line and an Undo button (`email.undo`); undone items are greyed and labeled "Undone". Waiting items stay in "Needs a look" with today's buttons.
  - **Money plan**: take-home (editable, with "Use $X from your income" when `takeHomeSuggest`), steps with this month's dollars, the cushion and trip split, the rate line, nudges, short lines, the Roth note, and the verbatim disclaimer.
  - **Trips**: name, date and cost (editable), "saved $X of $Y", "$Z a month from pay", the set-aside share, the fund balance, "Paid from the trip fund" (amount → `trip.pay` with `fromFund`), add and remove.
  - **Accounts**: savings balance and APY (as-of dates), investing balance, "I have a Roth IRA" checkbox, and set-aside sources (name, usual payout).
  - Each spending row has a category select (`tx.cat`). An `estimate` row shows "estimated · tap to fix" (`tx.amount`).
- Copy in the "From your email" intro: "A daily check reads your email (read-only) and logs purchases, payments and bill changes here by itself. Undo anything that's wrong."

- [ ] **Step 1: Write `ui.cjs`.** It asserts:
  - the four cards render;
  - Undo on a logged item removes its row and the server copy has no such tx;
  - adding a trip shows it with "Add a cost";
  - the disclaimer text is present;
  - no console errors at either width.
- [ ] **Step 2: Run** → fails on the missing cards.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `ui.cjs` and the existing `content/ui.cjs` → `UI OK`. Look at the screenshots at both widths.
- [ ] **Step 5: Commit**: `Wallet page: logged from email with undo, money plan, trips, accounts`.

### Task 6: Docs, build, deploy, live setup, email check

**Files:**
- Modify: `README.md` (Wallet row: the email check now logs and applies with Undo; plan, trips, accounts; `POST /api/wallet`), `dist/jarvis.html` and `dist/artifact.html` (`npm run build`)

- [ ] **Step 1:** Update the README and run `npm run build`. Run `<scratchpad>/run-all.sh` → `ALL SUITES OK`. Commit and push.
- [ ] **Step 2:** Deploy with the usual flow:
  1. On the Mac, hash the deployed files.
  2. Fetch the commit's files by full SHA from raw.githubusercontent.com into a staging folder.
  3. Check their hashes, then copy them in.
  4. Run `railway up --service jarvis --ci`.
- [ ] **Step 3:** Verify live with the passcode:
  - `/api/kv/wallet` is v2 with all 6 bills and their paid months;
  - `PUT /api/kv/wallet` → 409;
  - `/api/inbox` has `logged: []`;
  - the PO Bot is still running.
- [ ] **Step 4:** Live setup through `POST /api/wallet`, from the Mac, using the owner's answers in the conversation. None of it goes in the repo.
  - Flag his pay-later bills `payLater` and his card-statement bill `varies`.
  - Set `takeHome`.
  - Set the savings APY from his latest rate email.
  - Add the trips he named.
  - Add his set-aside source (`forTrips`, usual payout from his answer, else null).
- [ ] **Step 5:** Update the "Daily email check" scheduled task's prompt with the spec's section 2 and 3b rules, plus the private specifics from the conversation:
  - which bank's purchase alerts become `spend`, and that a tracked-bill merchant becomes `paid`;
  - which card payment emails become `paid` with the amount (`varies` for a card not yet tracked);
  - the savings APY email becomes `apy`;
  - how a set-aside payout is recognized (one `income` per day, with the `source` id);
  - which merchants carry `trip`;
  - the monthly rates search on the first run on or after the 1st, unless `rateCheckAt` is already this month;
  - POST in batches of up to 30;
  - the summary says how much was logged.
  Same hard rules as today: no account numbers or codes.
- [ ] **Step 6:** Fire the email check once with run text "Backfill run: search `after:2026/11/01` instead of `newer_than:2d`, money items only, POST in batches of 30". Then check live:
  - last month's purchases are logged, and a pay-later payment shows as `paid`, not as a purchase;
  - the plan's `everyday` comes from the last full month;
  - the logged count matches the run's summary.
  Report back to the owner.
