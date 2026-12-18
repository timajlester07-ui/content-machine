# Wallet: spending that logs itself, a money plan, and trip funds

Status: draft for the owner's approval (2026-12-18)

## Intent

The owner wants Wallet to keep his money in order with no typing and no taps:

1. **Spending logs itself.** The daily email check already reads his email (read-only). It should now log
   every purchase and every bill payment it finds straight into Wallet, with Undo, instead of leaving
   items waiting for a tap.
2. **Money gets put to work.** Wallet should show where each month's leftover money should go: a savings
   cushion, paying off pay-later plans, trip funds and investing. It should also check once a month
   whether his savings account still pays a competitive rate.
3. **Trips get planned.** He has several trips coming up in 2027. Each one needs a cost, a date, how much
   is saved toward it, and "put aside $X a month".

Why: he wants to stop tracking money by hand and be sure his money is used well, while saving for trips
on fixed dates.

## Goals

- Purchases from his debit card's per-purchase alert emails land in Wallet within a day, already
  categorized, with no tap.
- Bill payments, price changes, new bills and cancellations found in email apply themselves, with Undo.
- Nothing is counted twice: a debit payment to a tracked bill or card is that bill, not a new purchase.
- A money plan in a fixed rule-of-thumb order, with this month's split of the leftover money.
- Trip funds with a monthly amount each, paid for out of his savings in date order.
- A monthly savings-rate check.
- One money line in the 8 AM phone message.

## Non-goals

- Connecting to any bank, card or brokerage (no Plaid, no logins, no APIs). Wallet stays look-only.
- Moving money, buying investments or opening accounts. The plan only says what it would do; he decides.
- Picking stocks or funds, or giving tax advice.
- Reading merchant receipts as spending (they double count with the card emails; see Rules).
- Adding email due dates to Planner automatically. Those stay as they are: one tap.

## Anti-goals (failure even if it "works")

- Double-counted spending, such as a debit payment to a pay-later plan logged as a purchase *and*
  counted as the bill.
- A purchase the server logged getting wiped out because a Wallet page left open saved an old copy.
- Anything that reads as personal investment advice or pushes a product. Every plan screen says
  "rules of thumb, not advice".
- Account or card numbers, verification codes or email addresses stored in Jarvis.
- **His financial details in the repo.** The repo is public. Bank names, amounts, trips and balances
  live only in the live Wallet record (set through the API after deploy) and in the scheduled task's
  prompt. Tests use made-up numbers.

## Constraints

- Server-kept records follow the existing pattern. The key goes in `SERVER_OWNED`, so a whole-key
  `PUT /api/kv/wallet` gets 409. The page changes it through `POST /api/wallet` operations, the same way
  Producer uses `/api/producer`.
- Rules that both the page and the server need live in one shared file. The precedent is
  `js/review-rules.js`, which `server/content.mjs` loads in a `vm` sandbox.
- The offline build (`dist/artifact.html`, no server) keeps working on local data, as Producer does.
- The scheduled job's token (`INBOX_TOKEN`) still opens only what it opens today, plus nothing new. Email
  findings still arrive through `POST /api/inbox`.
- The other desks read `CM.wallet`: Studio, Planner and Jarvis's summary. They use `tx`, `bills`,
  `billsDue`, `billsOn`, `status`, `tick` and `inbox`, and those keep their meaning.

## Approaches considered

1. **Server keeps Wallet (chosen).** `wallet` becomes server-owned. Email findings are applied by the
   server when they arrive, and the page sends each change as an operation. This rules out lost updates,
   and the pattern has already been proven twice (Scripts, Producer). Cost: every write in `wallet.js`
   moves to operations.
2. **A separate email ledger.** The server keeps auto-logged purchases in their own record and the page
   merges them with `wallet.tx`. Writes stay small, but bill changes from email still have to edit
   `wallet.bills`, so the lost-update risk comes back for bills, or bills grow override layers. Messy.
3. **The server writes into `wallet` directly** with no ownership change. Cheapest, but any open page can
   silently undo the server's writes. Rejected: it is anti-goal 2.

The owner talks about outcomes, not the how. Approach 1 is the builder's call, stated to the owner.

## Design

### 1. Email findings apply themselves

New inbox kinds, in addition to today's:

- `spend`: one purchase from the debit card's per-purchase alert. Fields: `amount` (positive = money
  out; stored as a negative tx like every other purchase), `name` (merchant, max 60), `date`, optional
  `cat` (one of Wallet's categories).
- `income`: money in that an email shows, such as a refund, a transfer received or a paycheck alert.
  Fields: `amount`, `name`, `date`.
- `apy`: his savings account's rate changed. Fields: `amount` (the new APY in percent), `date`.
- `rates`: the monthly market check. Fields: `amount` (best APY found), `note` (up to 3 entries like
  "Bank name 4.40%"), `date`.

`paid` gains an optional `amount`: what was actually paid, used for statement payments whose amount
changes. New bills and subs gain an optional `varies: true` for card statements.

When `POST /api/inbox` arrives, the server applies the Wallet kinds at once: `spend`, `income`, `paid`,
`change`, `bill`, `sub`, `cancel`, `apy` and `rates`. It stores each item with status `auto` and the
exact data needed to reverse it (`undo`). `todo`, `note`, `sale`, `question` and `brand` behave as
today.

Applying:

- `spend`: add a tx (`src: 'email'`). The category is `cat` if valid, else the shared guess list. Skip it
  if a bank CSV (or he) already brought the same purchase in: same amount, store names that contain one
  another, at most 3 days apart, each row matched once. Two bank alerts are two purchases, even at the
  same store for the same amount on the same day; a rerun of the same email is stopped by its key.
- `income`: add a positive tx, category Income.
- `paid`: mark the bill paid for `month`, and record `amount` in `bill.paidAmt[month]`. If the item
  matches no bill and carries `varies: true` (the check sets it for a card statement payment), add the
  bill (`name`, `amount`, `day` = the email date's day, `varies: true`) and mark it paid. A `paid` that
  matches nothing and has no `varies` is kept as a note.
- `change`, `bill`, `sub`, `cancel`: what the page's tap does today (`applyMail`), done by the server.
- `apy`: set `accounts.savings.apy` and `apyAsOf`.
- `rates`: set `accounts.savings.rateCheck = { at, best, note }`.

**Undo.** Wallet shows a "Logged from email" list with the last 30 days of `auto` items, newest first.
Each line has Undo, which reverses exactly what was applied:

- a spend or income: remove that tx;
- a payment: unmark the month and drop the paid amount;
- a price change: restore the old amount;
- a new bill: remove it;
- a cancel: put the bill back;
- a rate: restore the previous value.

An undone item shows as undone. The same Gmail key never applies twice (today's `keys` list).
`GET /api/inbox` (and the page's boot data) gains `logged`: the `auto` items from the last 30 days.
`items` stays the waiting ones.

As a backstop against card numbers, the server removes any run of 4 or more digits from the `name` and
`note` of Wallet items before storing them.

**Matching bills** uses today's rule: by `billId`, else either name contains the other. It moves into
the shared file so the page and the server agree.

### 2. Rules for the email check (no double counting)

These go in the scheduled task's prompt. The private specifics (which bank, which cards) live only
there.

- `spend` comes **only** from the debit card's per-purchase alerts.
- A debit purchase whose merchant is a tracked bill (a pay-later plan, phone, a subscription) is sent as
  `paid` for that bill, not `spend`.
- Card statement payment emails are `paid` with the amount.
- Merchant receipts and order confirmations are never `spend`. The card covers them.
- Personal resale income (Vinted, eBay and so on) is `income` only when the payout email shows money
  arriving.
- An email stating the savings APY changed is `apy`.
- On the first run on or after the 1st of each month, the check searches the web for the current top
  high-yield savings APYs and sends one `rates` item. That search is the only web lookup it makes. It
  still never opens links in emails.

### 3. Money plan (shared rules, `js/money-rules.js`)

`CM.moneyRules.plan(wallet, today)` returns this month's plan. It is pure: same input, same output. The
page renders it, and the server uses it for the morning line.

Inputs, all in the Wallet record:

- `takeHome`: monthly take-home, typed. While income tx exist for the last two full months, Wallet
  suggests their average.
- Bills: monthly total. For `varies` bills, the average of the last 3 recorded `paidAmt`, else the stored
  amount.
- Everyday spending: last full month's outflow tx, excluding category Bills. In the first month, this
  month's pace.
- `accounts`: `savings { balance, asOf, apy, apyAsOf, rateCheck }`, `investing { balance, asOf }`,
  `roth` (boolean: has one).
- Pay-later bills can carry optional `apr` and `balance`.
- `trips[]`: `{ id, name, date (YYYY-MM or YYYY-MM-DD), cost|null }`.

Leftover = take-home − bills − everyday spending.

**Savings pot.** One savings balance (unknown counts as 0, with "Add your savings balance") is split in
plan order:

1. the cushion gets the first $1,000;
2. then trips by date, soonest first, each up to its cost;
3. then the cushion gets the rest, up to its full target.

That split gives each trip its "saved $X of $Y". He never types per-trip amounts. The cushion total is
both of its parts.

Steps, in order. Each step takes what it needs from what's left this month:

1. **Bills**: shown, already counted.
2. **Starter cushion**: takes $1,000 − the cushion's first part.
3. **Pay-later plans with interest** (`apr > 0` with a known `balance`): takes up to the balance. A plan
   with an unknown APR shows "Check the rate in the app", and nothing is held for it. 0% plans just stay
   on schedule.
4. **Trips**: each trip's monthly need is (cost − saved for it) ÷ months left. Months left =
   (trip year × 12 + trip month) − (this year × 12 + this month), at least 1, so a June trip seen in
   December has 6. The step takes the sum. A trip with no cost shows "Add a cost" and needs nothing. A
   past trip is hidden from the plan.
5. **Full cushion**: the target is 3 × (bills + last full month's Groceries + Gas and transport). It
   takes target − cushion total.
6. **Investing**: the rest. If `roth` is false, it shows the Roth IRA option once, in plain words. The
   owner chose to show it "as an option".

**Shortfalls.** If the leftover can't cover a step, the plan says which trip or step is short and by
how much this month.

**Rate check.** If `rateCheck.best − apy ≥ 0.50`, the plan shows the gap and what it's worth: balance ×
gap, a year, rounded. A savings balance older than 35 days shows "Update your savings balance".

Every plan screen carries: "Rules of thumb, not financial advice. Wallet never moves money."

### 3b. Income set aside for trips (added 2026-12-18, at the owner's request)

He has a side income he wants spent on trips, not mixed into his pay. In code it stays generic: a
"source" of income marked for trips. Which source it is, and how the email check spots it, lives only
in the live record and the scheduled task's prompt.

- `wallet.sources[]`: `{ id (slug), name, forTrips: true, usual: amount|null }`, typed in Wallet. The
  owner sets the usual payout.
- `income` items gain an optional `source` (a source id). If the item has no `amount` and the source
  has `usual`, the server uses `usual` and marks the tx `estimate: true`. Wallet shows "estimated · tap
  to fix" so he can type the real amount (an operation).
- The email check may also send an `income` item for a payout it can only infer from a confirmation
  email (one per calendar day per source). The server enforces that rule: a second `income` for the
  same source and date is skipped.
- Income from a `forTrips` source is **not** take-home. It goes to the **trip fund**:
  trip fund = all such income − what he has paid toward trips from it.
- Trips gain `paid`, the money already paid toward the trip (deposits, tickets). Two ways it grows:
  - "Paid $X from the trip fund" on a trip (an operation): the fund goes down and the trip's `paid`
    goes up.
  - A debit purchase the email check tags with `trip` (the trip's name): it is logged as a tx in the
    new category **Trips** and added to that trip's `paid`. Category Trips is left out of everyday
    spending.
- Filling trips: what each trip still needs = cost − `paid`. The trip fund covers trips first (soonest
  first, each up to what it still needs), then the savings pot (section 3).
- Monthly trip need from pay, per trip = max(0, still needed − covered so far − expected set-aside
  income before the trip) ÷ months left. Expected set-aside income per month = the average of the last
  two full months of `forTrips` income (this month's pace while there is less history). It is spread
  over the trips by date.
- The Trips card shows how much set-aside income covers each month and how much his pay covers, and the
  fund balance.

### 3c. Checking balance and a typed monthly average (added 2026-12-18, approved by the owner)

- `accounts.checking { balance, asOf }`, typed on the Accounts card (`accounts` op with `checking`).
- The plan keeps one month of spending in checking: `keep` = bills + everyday, rounded. Anything above
  (`extra`) counts toward the savings pot with the savings balance, so it fills the cushion and trips
  the same way. The rate gap's "a year more" still uses the savings balance alone.
- The plan shows: "Checking $B: keep about $K for a month of bills and spending. The other $E counts
  with your savings; moved there at A% it would earn about $Y a year." (the last part only when the
  savings APY is known). A checking balance older than 35 days gets the same nudge as savings.
- `sources[].monthly`: his average per month, typed on the source row ("About per month"). Expected
  set-aside income per month is that average until there are 2 complete months of logged payouts
  after the month of the first one (the first month is usually partial); then the average of the last
  2 complete months. With no typed average, the rule in 3b stands. The Trips card says which it uses.

### 4. Wallet page

Kept: This month, Spending (typed and CSV), Bills, the CSV help and the savings goal card. New cards:

- **Logged from email** (replaces "From your email" for Wallet kinds): the auto lines with Undo. Notes
  and due dates still show with their buttons.
- **Money plan**: take-home (editable), the step list with this month's dollars per step, the pot split
  and the rate line.
- **Trips**: name, date, cost (editable), "saved $X of $Y", and "$Z a month". Add, edit and remove.
- **Accounts**: savings balance, APY and as-of date; investing balance; "I have a Roth IRA" checkbox.
- Each spending row can change its category (an operation), and email rows say "from email".

All writes go through `POST /api/wallet { op, ... }`. The operations cover: add, delete or re-categorize
a tx; import CSV rows; undo an import; add, delete or edit a bill; toggle paid; set the budget; goal
create, add and drop; add, edit or delete a trip; set accounts, take-home or roth; and undo an email
item. The server answers with the whole record, and the page replaces its copy. The page re-reads the
record on mount and on window focus, so what the morning check logged shows up.

### 5. Morning message

`Loop.digest` gains money lines from `moneyLine(store, today)`:

(The numbers below are made up.)

- "Dec: $250 everyday · next bill Phone $45 Fri" (the next unpaid bill within 7 days, if any);
- "Trips: $120 a month, on track" when this month's leftover covers the trips step, else "Short $40 for
  <trip> this month";
- on the day a new `rates` item lands with a gap ≥ 0.50: "Your savings pays 3.10%; top accounts pay
  4.20%".

If the content part has nothing to say, the message still goes out with the title "Money today". It is
the same on/off switch as today (`loop.digest`).

### 6. One-time setup after deploy (through the API, not the repo)

- Seed the trips he named (names and months are in the conversation, not here). Costs stay blank unless
  he gives them.
- Add his set-aside source (`forTrips: true`) with the usual payout he gives.
- Set the savings APY from the latest rate email. Set take-home to the midpoint of the range he gave.
- Update the Daily email check prompt with section 2's rules and the new kinds.

## Left to the builder

- Exact operation names and payload shapes, and how `server/wallet.mjs` (or similar) is split from
  `server.mjs`.
- Migrating the stored record from v1 to v2 (add `accounts`, `trips`, `takeHome`, `paidAmt`). Existing
  data must survive. Migration happens on server start.
- Card and table layout, following the existing Wallet styles.
- How many auto items to keep (at least 30 days) and the trim policy for `tx`, which stays about a year
  as today.

## Calls made by the designer (owner may overrule)

- New bills and cancels apply themselves too, with Undo. He asked for no taps on expenses.
- Everyday spending excludes category Bills, so bills are counted once, from the bills list.
- Trips are funded before the full cushion, matching the order he approved.
- Take-home starts at the midpoint of his range until income tx can suggest better.
- The savings pot is split automatically instead of per-trip amounts he'd have to type.
