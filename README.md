# Jarvis

A personal command center. It opens with the original particle intro: a swirl of light that forms a glowing ring while Jarvis types a greeting ("Good evening, sir. Still building, I see."); press **Enter** or **Skip intro**. Then comes the home page, **the Studio**: three bright floors seen from above at night, one at a time.

- **Main office:** Jarvis's Central Intel screen at the far end, and glass rooms down both sides of an aisle with a stream and trees: Planner, Coach, School, Wallet, Career, Trader, Watchdog, Maker, Sales & Support, Money and Rules.
- **Social office:** the Librarian's hub with its brain of light, then Scout, Writer, Reviewer, Editor, Producer, TikTok, Community, Newsletter, Deals and Ads.
- **YouTube floor:** styled like the cartoon store, for the faceless YouTube channel: Idea Dump, then its own Scout, Writer, Reviewer, Producer and Editor.

Door rooms (or the **Main office / Social / YouTube** tabs at the top) take you between floors. Arcs over the rooms show who hands work to whom; a desk that needs you pulses. Tap a desk, its name tag or its card and the camera zooms to it at its desk, with the city outside the window, and opens its panel; **Esc** closes it. Jarvis greets you out loud on your first tap. Press **J** or **Talk** to talk. A link straight to a desk (for example `/#career`) skips the intro.

All twenty-nine desks work, all on real data. None of them posts, sends, sells or spends anything without your tap (on the YouTube floor, ideas, scripts and videos are made with no taps, but nothing goes on YouTube until you tap Post):

| Desk | What it does |
| --- | --- |
| **Jarvis** | Talk or type (below), and a short list of what needs you. |
| **Planner** | Today and the next 6 days in one list: work shifts and to-dos you add, plus School due dates and study sessions, the Coach check-in, Producer's posts, Wallet's bills and Career's follow-ups and interviews. Ticking an item ticks it on its own desk (`store.json` key `planner`). |
| **Trader** | The four paper bots below in one list with each one's status. Tap a bot to open its full page. |
| **Coach** | **Food:** snap a meal (the phone shrinks the photo), type what you ate, or enter numbers. Photos and typed meals wait until the next content loop run looks at them and fills in each food's portion, calories, protein, carbs and fat; you can fix any number, and a later run never overwrites a meal you edited. Today's totals show against the daily targets you type, with the last 7 days. The server keeps this record (`food`, rules in `js/food-rules.js`, shared with the server); photos are files in `DATA/food`, never in `store.json`, and meals older than 30 days are dropped with their photos. **Check-in:** one tap a day, trained or rest day, and which habits you hit (editable, saved in `store.json` under `coach`). Its page shows the last 14 days. **Body scans:** add the numbers from an InBody sheet or similar; it shows the latest, the change since the one before and the history, kept in the live `coach` record. |
| **School** | Classes, assignments, quizzes and exams you type in from the syllabus, with study sessions planned back from each test (5, 3 and 1 days before an exam; the day before a quiz). It helps you study and never writes graded work (`school`). |
| **Wallet** | Look-only personal money. It never sees a bank password and can't move money (`wallet`, kept by the server: the page sends one change at a time to `POST /api/wallet` and takes the record back, so a page left open can't wipe what the email check logged; a whole-key save gets a 409). **Logged from email**: a daily scheduled check reads your email (read-only) and posts what it finds to `/api/inbox` (saved in `data/inbox.json`). Wallet findings apply themselves at once, each kept 30 days with an Undo: purchases from debit-card alerts, bill and card payments (with the amount), new or changed bills, cancellations and savings rates. Runs of 4 or more digits are stripped from names and notes, and a purchase already logged (same day, amount and store) is never added twice. A payment for a bill Wallet doesn't know waits under **Needs a look**, with due dates and notes. **Money plan** (`js/money-rules.js`, shared with the server): take-home minus bills and last month's everyday spending, then a starter cushion ($1,000), paying off plans that charge interest, trips, a 3-month cushion and investing, with shortfalls named, a savings-rate check and nudges. Rules of thumb, not financial advice. **Trips**: each trip's month and cost, what's saved for it (paid already, the trip fund, then savings), what's left a month from pay, and income set aside for trips (payouts you log go to the trip fund, not take-home). **Accounts**: savings balance and APY, checking balance (a month of spending stays there; the rest counts with savings), investing balance and a Roth IRA checkbox, as you type them. **Linked balances** (`server/linked.mjs`, `/api/linked`, passcode only): savings and investing balances read live through [Plaid](https://plaid.com)'s free Trial plan. You sign in on the bank's or broker's own page, and the balance fills in the matching account. The code can make six Plaid calls (open a sign-in, collect it, read balances, disconnect), none of which can move money, trade or read account numbers. Plaid's keys for the links stay in `linked.json` on the server; balances are checked when Wallet opens (at most every 10 minutes), on Refresh and every 6 hours. When a sign-in runs out, the last balance stays with its age and a Sign in again button. Set `PLAID_CLIENT_ID` and `PLAID_SECRET` (Production) in Railway to turn it on. Set-aside income can carry your average per month, used until two full months of logged payouts. Also a budget, bills and subscriptions (pay-later plans with APR and balance, bills whose amount varies), spending typed in or imported from a bank CSV, and a savings goal. The 8 AM phone message adds a money line (this month's everyday spending, the next bill, whether trips are on track, and a better savings rate the day it's found); with no content news it's titled "Money today". Store sales and customer questions from the same email check show in Sales & Support instead, and brand emails in Deals. The job's `INBOX_TOKEN` opens only `/api/inbox` and the content loop's routes (`GET /api/brief`, `POST /api/scout`, `POST /api/scripts`, `POST /api/lessons`, and Coach's `GET /api/food/pending`, `GET /api/food/photo/<id>` and `POST /api/food/estimates`; see **Content loop** below); it can't undo or change Wallet otherwise. |
| **Career** | Banking, finance and accounting jobs and internships (internships, part-time during school, and full-time you could start now). A daily Career check finds matches on LinkedIn, Indeed, Handshake and company sites and writes an application for the best ones from your master file; you proofread, edit and tap **Approve**. Nothing is submitted without Approve. See **Career desk** below (`career`). |
| **Writer** | A full script for every post: the first-frame text, what to say, the shots, the caption and a before-you-post list. The content loop keeps the next 14 days written and writes any you ask for (on an idea, or a topic you type), through `POST /api/scripts` (adds or fills in, never changes one you approved or edited, never deletes). Reviewer checks each one on the server as it lands: a clean one is **Approved by Reviewer** and put on Producer's calendar with its shot list; one with a problem is **Being rewritten** by the next run; after 3 failed checks it **Needs you** (it shows in Waiting on you with "Use it anyway"). "Back to draft" stops Reviewer approving it again until you do; Editor uses its caption. The server owns this record and the page changes it through the same endpoint, so an open page can't save over new scripts (`scripts`). The TikTok idea pipeline and hook writer stay on the TikTok page. |
| **Scout** | Ranked video ideas from research, each with a hook, why it should work and a source link, plus research notes. The content loop adds ideas, re-ranks and retires them through `POST /api/scout` (skips any title already on the list or in the archive; keeps 60 active ideas and 1,000 archived, 30 notes and 500 archived), and writes scripts from the top ones on its own ("Scripted"). "Send to Writer" also adds an idea to the TikTok pipeline. The server owns this record and the page changes it with small ops (send, remove, add), so an open page can't save over new research (`scout`). |
| **Reviewer** | Paste a script or caption and it flags lift numbers above your real ones, follower or view claims above Analyst's, a sponsor mention without #ad, blanks left in [brackets], risky claims ("guaranteed") and anything the Librarian's voice guide says never to post. Plain rules (`js/review-rules.js`), so it works without Claude; the server runs the same file on every script the content loop sends. Blanks never block approval; everything else it must fix does (`reviewer`). |
| **Editor** | The edit queue for every post Producer has planned this week and next: Waiting for clips, Editing, Ready to schedule, Scheduled in TikTok. Clips go to the Mac (`Jarvis Clips/Raw`), Claude edits them and writes the finished video's file name, caption, time and a thumbnail here; you copy the caption and schedule it in TikTok Studio. Nothing posts from Jarvis (`editor`). |
| **Producer** | A weekly posting target, a plan of which idea goes out which day ("Plan this week" fills it), and a shot list per post. Scripts Reviewer approves land here on their own (one post a day, up to the weekly target). Every 15 minutes the server reads your TikTok video count; when it goes up, that many of today's and yesterday's planned posts are marked posted automatically, with Undo (a drop, say from a deleted video, only resets the count). Ticking a post as posted moves its idea to Posted in the TikTok pipeline. The **Morning message** switch turns the 8 AM phone message on or off. The server owns this record (`POST /api/producer`), so an open page can't save over posts it added (`producer`). |
| **Analyst** | Followers, likes and your biggest video. |
| **Community** | The comments and DMs worth answering (Jarvis can't read TikTok comments, so you add them). Each gets a reply drafted in your voice to copy; questions become reply videos in Writer and brands become leads in Deals with one tap (`community`). |
| **Maker** | What you sell: each product's status, price, links to its files and a launch checklist. It never lists, prices or sells anything; you tick the steps as you do them (`maker`). |
| **Sales & Support** | Sales you log (one tap per product), refunds, your store link, and customer questions with answers drafted to copy into your own email. Store sale emails and customer emails the daily email check finds wait at the top with one tap to log or add. It never sells, refunds or emails anyone (`sales`). |
| **Money** | Business money, separate from Wallet. Sales, paid sponsor deals and ad spend come in by themselves; add other income and costs. Shows profit, what to set aside for taxes (you pick the %), and downloads the year as a CSV (`money`). |
| **Deals** | A media kit built from Analyst, Producer and Librarian, your rate, and every brand from idea to paid, with pitch emails drafted to copy. Sponsored posts with a due date show in Planner; paid deals go to Money. Brand emails the daily email check finds wait at the top with one tap to add (`deals`). |
| **Link page** (`links/`) | The public page behind the link in your TikTok bio: your lifts, a countdown to the meet, the Meet Prep Playbook and your RAW Nutrition code (its button adds the code at checkout). It runs as its own Railway service with no passcode, counts visits and taps per day (no cookies, no names) and sends the totals to Jarvis (`POST /api/taps` with `LINKS_KEY`), where they show on the Deals desk (`taps`). Set `PLAYBOOK_URL` on that service once the Playbook is on Payhip. |
| **Newsletter** | Setup checklist, signup link, subscriber counts you log, and each week's email drafted from what you posted and trained. Planner reminds you on your send day. It never sends email (`newsletter`). |
| **Ads** | Daily and total caps, and small ad tests it refuses to plan past them. Type in spend and sales to see whether each sale cost less than it made. It never touches an ad account; spend goes to Money (`ads`). |
| **Rules** | A plain-language business setup checklist: records and taxes, EIN, sponsor disclosure, music on paid posts, refunds, sales tax and claims. Reminders, not legal or tax advice (`rules`). |
| **Librarian** | Shared memory: your voice guide (your 6-month goal, how you sound, who it's for, phrases, opinions, what you'd never post), what worked, decisions and notes. Jarvis reads it with every other desk's summary (`library`). The content loop ranks Scout's ideas by your goal (growth first when it's empty) and writes in your voice. **What it learned** lists the lessons the nightly run took from your posts and your edits; they apply at once, and Undo drops one for good (`lessons`). |
| **Watchdog** | Health of the four bots, the content loop (flagged when it hasn't written anything for 7 hours between 7 AM and 11 PM New York) and the server, and whether Claude answers are on. |

**Waiting on you** (top right) collects every bot proposal that needs your OK, with Approve and Reject buttons that do the same thing as on the bot's own page, scripts Reviewer couldn't fix in 3 tries, plus anything Watchdog flags.

### Content loop

Scout → Writer → Reviewer → Producer → Editor, with no taps. Nothing posts to TikTok: you still film and schedule in TikTok Studio.

- **Runs.** A scheduled Claude task, "Content loop", runs at 7:07 AM, 10:07 AM, 1:07 PM, 4:07 PM, 7:07 PM and 10:07 PM New York. Each run reads `GET /api/brief` (your voice and goal, real numbers, TikTok stats, Scout's ideas and archive, scripts with their status, `openDays`: the days in the next 14 that still need a script, `toFix`: scripts Reviewer sent back, and `learn`: what happened to recent posts and your edits). It researches, sends ideas to `POST /api/scout`, and writes scripts for the open days, the ones to fix and the ones you asked for to `POST /api/scripts`. The 10 PM run also sends up to 3 lessons to `POST /api/lessons`. Every run also estimates Coach's waiting meals: `GET /api/food/pending`, a look at each photo (`GET /api/food/photo/<id>`), then `POST /api/food/estimates` (fills only meals still waiting that you haven't edited). The Sunday 7 AM run also writes the week's scripts to a Google Doc.
- **Review and approval.** The server checks every script it receives with Reviewer's rules (`server/content.mjs`): clean → approved and on Producer's calendar; a problem → rewritten next run; 3 failed checks → waits for you. It never touches a script you approved or edited.
- **Posted.** The TikTok video count going up marks today's and yesterday's planned posts as posted, with Undo on Producer.
- **Morning message.** At 8 AM New York the server sends one phone message (through `NTFY_TOPIC`) with today's post, shots left, new ideas, scripts approved and anything that needs you. Once a day; nothing is sent when there's nothing to say. Switch it off on Producer.
- **Records.** `scripts`, `producer`, `scout`, `lessons` and `loop` belong to the server: a page sends small changes and a whole-record save is refused (409), so an old page left open on a phone can't wipe what the loop added. `CONTENT_DIGEST_HOUR` (default 8) moves the morning message. **Old world** (`classic.html`) is the earlier particle world, kept for a couple of weeks.

### YouTube floor

Idea → script → finished video, each desk handing to the next by itself. The first thing that needs you is watching the finished cartoon. For the faceless channel of short, funny, relatable 3D cartoons; separate from the TikTok desks.

- **Idea Dump** (`/#ytdump`). Type or talk, one line or a rant. Every dump is written up on the next content loop run (never limited); a rant can become several scripts. It shows Waiting, then Script ready.
- **Cartoon Scout** (`/#ytscout`). Up to 10 new everyday annoyances a day. The best 4 a day (one for each video run) become scripts on their own, pausing while 20 unmade scripts are waiting. **Nah** removes an idea and it never comes back.
- **Cartoon Writer** (`/#ytwriter`). Each script has who says what (voice `guy` is Michael, `girl` is Bella), every shot, the twist, and the YouTube title, description and tags. The server checks each one on arrival (a real name, no twist or shots, too short or over 3 minutes, a line with no voice, too close to one you already have) and a bad one is rewritten. Optional buttons: **More like this**, **Redo** (with a note), **Copy**, **Toss**.
- **Cartoon Producer** (`/#ytproducer`). Makes the next video, one at a time, with how far along it is: your fixes first, then ones you moved up, then your own ideas. It never waits for you: however many are unwatched, it keeps making them. Only a full disk stops it, and then the page and your phone say so. One that fails twice is parked with the reason and a **Try again** button.
- **Cartoon Editor** (`/#yteditor`). Captions, sound and checks on the finished file (it lists what it checked), and the fixes you asked for.
- **Cartoon Reviewer** (`/#ytreviewer`). You watch it here; your phone buzzes when one is ready. The newest is on top, six at a time. **Save video** opens the phone's share sheet (Save Video, or straight to the YouTube app) or downloads it on a computer. **Fix something** takes a note and the video comes back redone, with the old notes kept. Under every video is the title and description for YouTube, TikTok and Instagram, each with a **Copy** button, made from what the Writer wrote. **Post to YouTube** puts it on your channel, for everyone or as private (see below); the other apps are still by hand. Saved ones wait there until they're posted or you tap **I posted it**.
- **Posting to YouTube.** Set `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` (a Google Cloud web app with **YouTube Data API v3** enabled and `<PUBLIC_URL>/api/youtube/callback` as its redirect address), then tap **Connect YouTube** on the Reviewer desk and sign in on Google's page. Jarvis gets two permissions: upload videos and read the channel's name. It can't delete, edit or comment. Nothing goes up without your tap: **Post to YouTube** asks for everyone or private, and the first one suggests private. Each video is marked not made for kids. An upload that gets cut off, even by a restart, carries on where it stopped and never posts twice; one YouTube refuses says why on the desk and on your phone. Google's key stays in `youtube.json` on the server, and **Disconnect** cancels it. The rules are in `server/youtube.mjs`.
- **How it runs.** The Content loop runs read `GET /api/tube/brief` (waiting dumps, redos with their notes, whether Scout is due, how many of its ideas may be scripted today, titles to stay away from, liked scripts, and `neverSay`) and send `POST /api/tube/run` with `{ ideas, scripts }`; each script names the `dump`, `idea` or `redo` it is for. The rules are in `server/tube.mjs`.
- **Never names him or real people.** The server refuses a script that names an employer on the Career desk, a sponsor brand or the TikTok handle, says why, and the run sends it again. The names come from the live record, never from this repo.
- **Records.** `tube` belongs to the server: the page sends one change at a time to `POST /api/tube` (passcode only) and a whole-record save is refused (409). The job token opens only the brief and the run. It also opens the maker's routes below, but it can't watch, save, fix or post a video.
- **The weekly episode.** Besides two Shorts a day, one widescreen video of 8 to 10 minutes a week. A small daily task ("Episode writer") writes it when the brief's `episode` isn't null: a theme and eight sketches of at least 140 words, sent as `{ episode }` to `POST /api/tube/run`. The Cartoon maker films one sketch a run, then joins them (`make.py join`); only the joined video reaches Reviewer, for YouTube. A fix on it reopens just the sketches the note is about. The order each day: your fixes, two Shorts, then the episode; with no episode work, a Short. It waits until the disk has 1 GB free (make `jarvis-volume` 5 GB in Railway). The rules are `EPISODE` and `nextUp` in `server/tube.mjs`.
- **How the videos are made.** A scheduled Claude task, "Cartoon maker", runs at 7:37 AM, 1:37 PM, 6:37 PM and 10:37 PM New York and makes one video with the kit in `cartoon/` (see `cartoon/GUIDE.md`). It asks `GET /api/tube/next`, takes the job and reports in with `POST /api/tube/make` (`take`, `stage`, `fail`), and hands in the MP4 with `PUT /api/tube/video/<id>?take=…` and its scene file with `PUT /api/tube/work/<id>`. A run that goes quiet for 3 hours loses the job. Files live in `DATA_DIR/tube`, up to 60 MB a video, and may use the whole disk except 50 MB kept for everything else (the server asks the disk, so growing the Railway volume is all it takes to fit more). A run only starts with 60 MB free. Posted videos are cleared except the newest 5, and those go too when space is short; one you haven't posted is never deleted.

### Career desk

Matches → an application you proofread → Approve → apply → a tracker that moves itself from your email.

- **The Career check.** A scheduled Claude task runs every morning. It reads `GET /api/career/brief` (your master file, targets, standard answers, what it has already seen, and the matches you asked it to write up; never your contact details), turns job-alert emails from LinkedIn, Indeed and Handshake into candidates, searches the web for fresh postings there and on the target companies' career pages (it never signs in to any site), drops closed, unpaid, commission-only and scam postings, scores the rest, and posts up to 20 jobs to `POST /api/career/jobs`, with an application for the best few (`targets.perDay`, default 3) and interview prep for jobs at the interview stage.
- **Honest applications.** An application (`pack`) has a summary, 6–9 résumé bullets, skills and coursework, answers to the posting's questions, a note to the hiring manager and a follow-up. The server refuses one whose bullets, skills or coursework aren't in your master file (`js/career-rules.js`, shared by the page and the server). Only you reword a bullet, and only for that job. Once you edit an application, a later run never overwrites it. The same posting from two sites is one job.
- **Approve, then apply.** **Save PDF** opens a one-page résumé (`/career/resume/<id>`, or `/career/resume/base`) to print or save. After **Approve**: on a company site, **Apply with Claude** copies one line for Claude in Chrome, which follows `/career/apply/<id>` (your answers, the job's answers and the rules; it says APPROVED only after you approve, and Claude submits only then). On LinkedIn Easy Apply, Indeed Apply and Handshake you tap Submit yourself; nothing automates those sites.
- **Tracker.** The daily email check sends job emails (`applied`, `interview`, `rejected`, `offer`) to `/api/inbox`. Each moves the matching job by itself, with Undo; Undo never overwrites a move you made by hand. One it can't match waits on the desk. A follow-up is due 5 days after you apply and shows in Planner; interviews show there too. The 8 AM phone message adds a Career line (to proofread, follow-ups, interviews); with no content news it's titled "Career today".
- **Roadmap.** A folded card under *This week* holds a long-term plan toward the best-paying banking or investing career that fits the hours he wants: his goal in his words, career **paths** he stars (each with typical early and year-10 pay, typical hours, what it takes, and the public sources and "as of" date they came from), and dated **steps** he ticks off. Due steps show on the card, in the *This week* line, in Planner and the Studio's Career card, and in the 8 AM message ("Roadmap: N steps due"); a match that fits a starred path gets an "On your roadmap" chip and sorts 10 points higher. The daily job search is unchanged. About once a month the Career check re-reads its sources and posts **suggestions** to `POST /api/career/roadmap` (suggestions only: add or change a path or step, each with a reason and an https source); nothing changes until he taps Accept, and the check can never change his goal, stars, ticks or notes. Pay and hours are typical ranges from the sources shown, not promises. Paths, steps and the goal live only in the live record, never in this repo (`roadmap` in `career`).
- **Records.** `career` belongs to the server: the page sends one change at a time to `POST /api/career` and a whole-record save is refused (409). The job's `INBOX_TOKEN` opens only `GET /api/career/brief`, `POST /api/career/jobs` and `POST /api/career/roadmap` here; changes, Undo, the résumé page and the apply page need the passcode. New, skipped and closed jobs leave the list after 30 days untouched, and never come back.

| Page | What it does |
| --- | --- |
| **Jarvis** | Talk or type. Jarvis answers out loud. It reads you your TikTok numbers and how the bots are doing, and opens any system by name. Anything else goes to Claude when the server has an Anthropic key, or when the page is opened on claude.ai. |
| **TikTok** | @timajlester: followers, likes, following and videos, a follower history, and your top videos with engagement. Below that is a content pipeline (Ideas → Filming → Edited → Posted) seeded from your training idea bank, and a hook writer that drafts hooks for a topic. |
| **Coin Bot** | A $250 paper trader on **real Solana prices** (with the server running). It finds new coins on DexScreener (new profiles, latest and top boosts) and GeckoTerminal (new and trending Solana pools), checks each with RugCheck, and buys with paper money when a coin passes every rule. Fees and slippage come from each coin's real liquidity. It re-checks every coin it skipped an hour later, to show how accurate the filters are. A live-trading gate has to pass before real money. No real orders are ever sent. |
| **Copy Bot** | Paper copy-trading of Solana wallets under the owner's written rules (`server/copybot.mjs`). It finds wallets that bought early in tokens that later pumped, and scores each one only by what a **copier** would have made: its last 50 buys replayed 10 seconds late with our size, exits and fees, per token tier. It copies a buy only when every entry check passes, manages tiered stops, half-at-target and trailing exits itself, reviews every loss, and runs a weekly review that may tighten (never loosen) its own entry rules with out-of-sample evidence. Owner limits: $1,000 paper, 1% risk per trade (SMALL 0.5%), 5 open, 20% max in SMALL, 3% daily loss. |
| **Price Action Bot** | Calls and puts on SPY, QQQ, AAPL, NVDA, TSLA, MSFT, AMZN, META, GOOGL, AMD, NFLX and JPM from chart structure: trend, breaks of structure, and supply and demand zones. Two strategies run side by side and are scored separately: **Swing** (daily trend, 4-hour zones, 1-hour entries, options 2–4 weeks out, up to 5 days) and **Day** (1-hour trend, 15-minute zones, 5-minute entries, out by 3:30). Runs on its own Alpaca paper account. |

## Run it (recommended: with the server)

**On a Mac, the easy way:** double-click `start-jarvis.command`. It installs what's needed the first time, opens Jarvis in your browser, and keeps your Mac awake while the bots run. Leave its window open; closing it stops Jarvis.


Needs [Node.js](https://nodejs.org) 18 or newer.

```sh
npm install
cp .env.example .env      # then fill in what you want (all optional)
npm start                 # open http://localhost:3000
```

The server is what makes the data real and shared:

- **Your data is saved on your computer** in `data/store.json`: ideas and settings. Every device that opens Jarvis through the server sees the same record. `data/` is git-ignored, so it never gets pushed.
- **Live TikTok stats** come from your public profile every 15 minutes, and a follower history point is recorded each day.
- **The trading bot runs on real prices** around the clock while the server is up, and its record is saved in `data/trader.json`. Without the server, the dashboard runs a clearly labelled simulation instead.
- **Claude answers** open questions to Jarvis once `ANTHROPIC_API_KEY` is in `.env`. It uses `claude-opus-5-5` at low effort so replies are quick enough to speak. Change it with `JARVIS_MODEL`.

### Run it in the cloud (bots keep going with your computer off)

Jarvis runs on [Railway](https://railway.com) as one service with a disk mounted at `/data`. From the project folder, with the Railway CLI signed in:

```sh
railway init --name jarvis && railway add --service jarvis && railway service link jarvis
railway volume add --mount-path /data
railway variable set HOST=0.0.0.0 DATA_DIR=/data JARVIS_PASSCODE=<choose one>   # plus your .env keys
railway up --ci && railway domain
railway variable set PUBLIC_URL=<the domain it printed>
```

To move records from another computer, stop Jarvis there and POST its `data/*.json` files as `{ "files": { "trader.json": {...}, ... } }` to `/api/admin/import` (with the passcode cookie). The server saves them and restarts. To ship code changes later, run `railway up --ci` again; records on the disk are kept. Only run one copy of the bots at a time, or two records will drift apart.

### Use it from your phone

Put `HOST=0.0.0.0` and a `JARVIS_PASSCODE` in `.env`, restart, then on your phone (same Wi-Fi) open `http://<your computer's IP>:3000/?key=<passcode>` once. The server refuses to listen on the network without a passcode.

### Connect TikTok for per-video stats

Public profile numbers work with no setup. For views, likes, comments and shares on every video, Jarvis uses TikTok's official API:

1. Create an app at [developers.tiktok.com](https://developers.tiktok.com) and add **Login Kit** with the scopes `user.info.basic`, `user.info.stats` and `video.list`.
2. Add `http://localhost:3000/api/tiktok/callback` as a redirect URI. If TikTok requires https, run Jarvis behind a tunnel and set `PUBLIC_URL` to that address.
3. Put `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET` in `.env`, restart, open the TikTok dashboard and click **Connect TikTok**.

Until your app is approved, TikTok's sandbox mode lets your own account sign in.

## Run it without the server

Open `index.html`, or the single-file `dist/jarvis.html`. Everything works and saves in that browser. TikTok then shows the last pulled snapshot (marked "Snapshot"), and Jarvis answers its built-in commands but not open questions.

Rebuild the single file after changes with `npm run build`.

## Trading bot rules

All of these are paper trades: real prices, fake money, nothing sent to any exchange.

| Rule | Default | `.env` setting |
| --- | --- | --- |
| Size per trade | $25 | `TRADER_SIZE` |
| Max open positions | 3 | `TRADER_MAX_OPEN` |
| Exits | stop −20%; once up 20% the stop moves to break-even, then trails 20% below the peak; no fixed take-profit (owner approved, Dec 2) | `TRADER_STOP_LOSS` (-0.2) |
| Time stop | none (owner removed it, Dec 2) | `TRADER_MAX_HOLD_MIN` (minutes, 0 = none) |
| Min pool liquidity | $50,000 (was $10,000) | `TRADER_MIN_LIQUIDITY` |
| Max pool age | 72 h | `TRADER_MAX_AGE_HOURS` |
| Min pool age | 30 min (younger coins are re-checked later) | `TRADER_MIN_AGE_MIN` |
| Min volume, last hour | $10,000 | `TRADER_MIN_VOLUME_1H` |
| Order flow | more buys than sells in the last hour | |
| RugCheck | no risk rated "danger" | |
| Copycats | skip a coin whose name a different coin used in the last 24 h | `TRADER_COPYCAT_HOURS` |
| Cooldown | no re-buying a coin for 24 h after losing on it | `TRADER_COOLDOWN_HOURS` |
| Bad prices | a drop over 60% in one check must still be there 20 s later; each position reads the pool it was bought in | |
| Re-checks | a coin skipped only for being too early (no pool, thin pool, low volume) is checked again at 5, 15, 30 and 60 min | |

It also runs three things that don't change its trading, to learn what works:
- **Rule tests.** Five pretend $250 accounts trade the same coins at the same moment and price:
  - the current rules, started fresh;
  - **A**, $50k+ pools only;
  - **B**, skip coins up more than 30% in 5 minutes;
  - **C**, no take-profit, with a break-even stop at +20% then a 20% trailing stop;
  - **D**, at least 60% buys in the last 5 minutes.
- **Coin stats at buy.** Pool size, age, market cap, 5-minute and 1-hour price change, buy share, trade count, RugCheck score and warnings, and socials. The dashboard compares winners' medians with losers'.
- **After selling.** Each sold coin is followed for 2 hours. This shows whether take-profits left money behind and whether stopped-out coins came back.

**It learns from all of this.** It checks its rule tests every 10 minutes, following the owner's learning rules:
- **Adopts** a stricter entry rule on its own only when that test made at least $0.50 more per trade than the current rules over 30+ trades, and was ahead on both older and newer trades. The change goes in a log with its evidence and date, and the tests restart on the new rules plus a test one step stricter.
- **Re-checks** every adopted rule 30 trades later and undoes it if profit per trade didn't improve.
- **Retires** a test that clearly loses on both older and newer trades.
- **Finds new ideas** in the coin stats once it has 40+ trades with stats: a single threshold that would have cut losers on older and newer trades alike. Each idea becomes a new test that has to prove itself going forward before it can be adopted.
- **Suggests exit tests** from the after-sale data: a higher take-profit if most take-profits kept climbing, a wider stop if most stopped coins came back.
- **Proposes** any exit change (take-profit, stop or trailing) to the owner, with Approve and Reject buttons on the dashboard. It never loosens anything or changes size or limits on its own.
- **Says plainly** if it is still negative after 100 trades.

Each buy pays 1% in fees plus price impact from the pool's real liquidity, and each sell pays the same on the way out. Open positions are checked every 2 seconds, and the stop and take profit are judged on what selling would return after fees and slippage, so the record lands close to −20% and +40%. A stop can still fill past −20% when a coin crashes between two checks, and a coin whose pool disappears for a minute is closed at a total loss, the way it would be for real.

### Before the coin bot goes live (agreed plan)

1. Paper-test for a week and reach at least 100 trades, positive after fees.
2. Replay the paper record three ways (no daily rules, a hard +$50 daily profit cap, a give-back stop) and pick the one that earned the most.
3. Build live mode with these safety rules:
   - **Daily stop-loss:** stop for the day at −$50 (5% of $1,000).
   - **Give-back stop:** once up $50 on the day, stop if half of the day's peak profit is given back; the stop rises with the peak.
   - **Kill switch:** stop completely if the account falls 20% below its starting balance, until reviewed.
4. Start live with $250 for a week and compare real fills with paper before scaling to $1,000.

## Copy bot

Runs on the server with no keys. It's slow on purpose: testing one wallet means reading hundreds of its transactions and replaying up to 50 of its buys on minute candles, so expect hours before the first wallet is approved and longer before the first copy. Most wallets fail; the dashboard shows why.

Owner changes made Dec 1, 2026:
- **One wallet is enough for SMALL tokens, at half size.** A buy from one approved wallet is copied at half the normal SMALL size (0.25% risk). Two or more independent wallets still get full size, and MID still needs two. Set `COPY_SOLO_SMALL=0` to go back to two wallets.
- **Wallets need 30 completed trades instead of 50.** Wallets rejected earlier with 30–49 were re-queued for a re-test.
- **"Would have traded."** A signal blocked by exactly one non-safety rule (price moved, impact, holders, consensus, limits and so on) is followed with the same exits and fees and no money. The dashboard shows what each rule cost or saved. Safety failures (mint or freeze authority, transfer tax, failed sell, insider) and pauses are never tracked this way.

The free public Solana network is rate-limited. For faster wallet testing, get a free RPC key (for example from Helius) and set `SOLANA_RPC_URL` in `.env`.

What it can't verify, and how it handles that:
- **Token unlocks or team sales:** no free data source for Solana tokens, so this check passes where data doesn't exist, as your rules allow.
- **Sector or narrative exposure:** tokens carry no reliable sector tags, so each token counts as its own sector; the 20% SMALL cap limits concentration.
- **Linked wallets selling after buys:** not detected beyond shared funding sources and RugCheck's insider networks.
- **Wallet replay tiers** use each token's current liquidity and age, which can differ from when the wallet bought it.

## Price action bot

Its own Alpaca **paper** account. Make a second paper account in Alpaca with $25,000 (so the pattern-day-trader limit doesn't apply), generate its keys, and set `PA_ALPACA_API_KEY_ID` and `PA_ALPACA_API_SECRET_KEY`.

The rules, chosen by the owner on Dec 1, 2026:
- **Trend:** the last two swing highs and lows both rising (calls) or both falling (puts).
- **Zone:** when price closes past the last swing, the candle at the start of that move is the demand (or supply) zone. A zone dies when price closes through it, and only its first return counts.
- **Entry:** price comes back into the zone, then a candle closes back out of it and past the candle before.
- **Exits:** a stop just past the zone and a target at 2× the risk, both on the stock's price. There's also a backup stop if the option loses half its value. Day trades close by 3:30. Swing trades close after 5 trading days or the day before earnings.
- **Orders:** buys at the ask (the free option quotes are adjusted, and bids below the ask missed fills), and cancels if not filled in 2 minutes.
- **Size:** contracts with delta about 0.60, sized so a stop-out loses about 1% of the account. At most 4 open, one per symbol, and no new trades after a 3% down day.
- **Earnings:** no swing trades within 5 trading days of an earnings report (dates from Nasdaq's public calendar). If the calendar can't be read, swing trades on single stocks are blocked.

**Opening range ("Caveman" strategy, from the owner's video, Dec 2)** on all 12 symbols, stocks included (`PA_ORB_SYMBOLS` narrows it). **Paused Dec 9** (owner's call) after 18 paper trades: 4 wins, -$1,593, 10 of 13 losers stopped out within 35 minutes and 7 within 13, and the 9:55 entries lost 6 of 6. `PA_ORB_ON=1` turns it back on:
- The range is the high and low of the first 15 minutes (9:30–9:45 ET).
- Wait for a 5-minute candle to close outside it. Above means calls, below means puts.
- No chasing: wait for price to come back to the broken edge and hold (a 5-minute candle that touches it and closes on the breakout side). If price closes back past the middle of the range, the setup is off.
- From the second video: calls only when price is above the 200 EMA on the 5-minute chart. The owner chose to apply it to calls only (Dec 2), because on puts it skipped winners in the backtest. Puts trade on either side. `PA_ORB_EMA=both` applies it to both sides, `0` turns it off.
- Stop just past the edge (and the retest candle). Take profit at the next obvious level: the nearest swing high (or low) at least 1× the risk away, capped at 4×, or 3× when there's none (`PA_ORB_TARGET=fixed` uses 3× always). Out by 3:30.
- Backtest, last 90 days, 12 symbols, before option costs:
  - first video's rules: 511 trades, 29% wins, +0.02R a trade, worst stretch −54.6R;
  - with the 200 EMA and next-level target: 346 trades, 35% wins, +0.03R a trade, worst stretch −41.5R.
  - All versions are about break-even before option costs.
- One trade per symbol per day, entries 9:45–12:00. Same contracts, sizing and limits as the other strategies, scored separately.

`node --env-file=.env scripts/pa-backtest.mjs 365` replays the same chart rules on past prices and reports results in R (1R = the amount risked). It leaves out option costs, so real results will be worse. On Dec 1, 2026 it showed:
- **Swing:** 30 trades in a year, +0.13R a trade, profit factor 1.24.
- **Day:** 88 trades in 90 days, +0.05R a trade, profit factor 1.15. That's about break-even before option costs.

## PO Bot (paper forex calls & puts)

Paper call and put signals on the 7 major pairs (EUR/USD, USD/JPY, GBP/USD, AUD/USD, USD/CAD, USD/CHF, NZD/USD), whenever the currency market is open (owner, Dec 10): Sunday 5:15 PM to Friday 4 PM New York, with no new signals 4:45-5:15 PM each day around the 5 PM rollover (`inSession` in `server/fxsr.mjs`). It started at 8 AM-2 PM; last year's history covers only those hours. Prices come from a free OANDA **practice** account (`OANDA_API_KEY`, `OANDA_ACCOUNT_ID`); no orders are placed anywhere. Rules (owner's design, `PO_RULES` in `server/fxsr.mjs`): calls only above the 200 EMA and puts only below; price at a zigzag support (calls) or resistance (puts); stochastic under 20 crossing up for calls, over 80 crossing down for puts. The owner dropped the MACD on Dec 8 after the backtests; the old rules (with MACD) keep running as rule test B. It runs on the 5, 15, 30 and 60-minute charts and scores each signal at 2, 5, 15, 30 and 60-minute expiries: a call wins if price is higher at expiry. Paper $100 each at an 85% payout (`FX_PAYOUT`), so break-even is 54.1% wins.

News: it reads the week's economic calendar and skips signals with high-impact news for either currency from 30 minutes before to 60 minutes after; skipped signals are still scored, to show whether skipping helps. Rule tests, run next to the owner's rules: A no S/R needed, B MACD added back (the old rules), C MACD instead of the stochastic, D the owner's rules plus the bigger chart agreeing (1-hour 200 EMA for the 5/15/30-minute charts, 4-hour for the 1-hour chart), E plus a rejection candle at the level (wick at least half the candle, close on the trade's side, or an engulfing candle, in the last 3 candles), F plus normal movement (ATR 0.75-1.75x its 500-candle median). Learning: results are broken down by chart, pair, hour, side, setup, bigger-chart trend, rejection candle and market speed. Records made under the old rules are carried over once (old "no MACD" test -> the owner's rules, old rules -> B, old "no stochastic" -> C; D/E/F rebuilt). If `data/fxseed.json` exists (the backtest's `data/review/po-seed.json`, uploaded through `/api/admin/import`), last year's signals are counted too, and a change is proposed only when it holds up both in last year's history and in live signals (at least 30 live signals per rule set, 20 per group); without it, only when it holds in both halves of the live record.

Backtest (Dec 8, 365 days, expiries from 1-minute prices; full table in `data/review/po-backtest-365.txt`): the owner's rules gave 454 signals, 46.5-50.2% across all charts by expiry (5-minute chart at 60 minutes: 53.4% of 281). The 2-minute expiry was the weakest (46.5%). D (bigger chart) 47-53%, E (rejection candle) 43-47%, F (normal movement) 45-52%. The only combination above 54.1% in both halves was B (no MACD) on the 30-minute chart at 30 minutes, 56.1% of 244, which is within what chance gives across 175 combinations; none is proven above break-even. `node --env-file=.env scripts/fx-binary-backtest.mjs 365`.

Entry (owner, Dec 10): the owner's rules no longer enter on the bounce candle. They wait for the next 5-minute candle to close and enter then, on every chart (`WAIT_MIN` in `server/fxcalls.mjs`). Rule tests A-F wait the same way; G is the owner's rules entered right on the bounce (the old way), to compare. "What wins" adds whether the wait candle went the trade's way. Live records made before this entered on the bounce, so they were moved to G once (rules v3); the other tests started fresh.

Jump test (owner, Dec 10; `server/fxjump.mjs`), separate from the owner's rules and never proposed as a replacement: when one 1-minute candle's body is 8x the average of the previous 240, bet it comes back (a jump up is a put), entered at the close of the next 1-minute candle. Jumps starting on :00/:15/:30/:45 New York (scheduled news) are left out; one per pair per 15 minutes; not skipped for news. Found by `scripts/fx-ideas-backtest.mjs` (breakouts and news jumps, Dec 10; `data/review/po-ideas-365.txt`): no breakout beat 54.1% in both halves, trading with jumps lost (42-47%), and betting against them was the only thing that held: 55.7% of 2,503 at 15 minutes entered a minute later (54.7% / 56.7% halves), 57.8% entered on the jump's close. It is a lead to test live, not proof. Re-run with the live code (Dec 10, all market hours, `data/review/po-backtest-wait-365.txt`): waiting the 5-minute candle gave 51.3/49.6/49.5/49.0/50.3% at 2/5/15/30/60 minutes vs 49.0/48.5/49.1/49.3/49.8% entering on the bounce (G), slightly better but still under break-even; the jump test gave 55.4/55.2/55.7/55.5/52.6% over 2,541 jumps, above 54.1% in both halves at 2, 5 and 15 minutes. Its best hour is 5-6 PM New York, just after the daily rollover (61.6% at 15 minutes); without it, about 54.8%. Jumps over 15x won only 52.6%. Pickier versions (Dec 11, `scripts/fx-jump-research.mjs`, `data/review/po-jump-research-365.txt`; conditions found on one half of the year and checked on the other): the strongest single condition is whether price had already come back during the entry minute. Kept going: 60.1% at 15 minutes (59.3% / 61.0% halves, 1,105 jumps); gave back under 25%: 59.9% (639); 25-50%: 49.8%; over half: 42.6%. Sessions: 3-8 AM 61.6%, 12-5 PM 57.3%, 5-7 PM 58.8%, but Asia evening 52.8% and the 8 AM-noon overlap 52.5%. The bot tags every jump and scores three versions side by side (`JUMP_GROUPS`): every jump, still going at entry, and still going in the 3-8 AM / 12-7 PM hours. The owner trades at a 92% payout (`FX_PAYOUT=0.92`, break-even 52.1%). The history file (`fxseed.json`) is now compact rows (`packSeed`) so a year of every rule set and the jump test fit the 20MB import.

Crosses and currency strength (owner, Dec 11; `scripts/fx-jump-research2.mjs`, `data/review/po-jump-research2-365.txt`): the jump test now watches all 28 pairs of the 8 major currencies (`JUMP_PAIRS`), not just the 7 dollar pairs; the owner's support/resistance rules stay on the 7. On the 21 crosses alone last year: every 8x jump 57.7% at 15 minutes (7,310 jumps, about 28 a day); still going 60.0% (60.0% / 60.0% halves, about 19 a day); still going in the good hours 63.0% (61.7% / 64.1%, about 11 a day). Weakest crosses: CAD/CHF, EUR/CHF, GBP/JPY, AUD/CAD. Smaller 5-8x jumps were weaker (still going 55.2%, best hours 57.4%) and are not used. Currency strength is worked out by the bot from OANDA practice 1-minute prices of all 28 pairs, no outside website: for a jump on A/B, each other pair holding A or B "agrees" if it moved at least 2x its usual size the same way in the jump minute (`jumpDriver`). Still-going jumps where both currencies were moving against everything (market-wide) won 58.3%; one currency driving it 60-62%; one pair on its own about 65% (rare). The bot tags every jump (one pair only / mostly one pair / EUR move / market-wide), scores a fourth version "still going + one currency driving it" (`oneCur`), and shows a strength meter (each currency's average % move against the other 7 over the last hour, `strengthMeter`). `fx-jump-research2.mjs --seed` writes `po-jump-seed.json`, imported as `fxjumpseed.json`, which replaces the jump history in `fxseed.json` with all 28 pairs. Pocket Option's payout on crosses can be lower than 92%.

Combinations (owner, Dec 11; `scripts/fx-jump-combos.mjs`, reads the saved history, no downloads; `data/review/po-jump-combos-365.txt`): still going + best hours + one currency driving it won 64.0% at 15 minutes on all 28 pairs (63.1% / 64.8% halves, 2,460 jumps, about 9 a weekday) and is now the bold version on the card (`bestOne`). Within the best hours, market-wide moves won 61.7% vs 65.2-65.5% when one currency drove the jump. The owner chose to skip the 3 weakest crosses (`JUMP_RULES.skipPairs`: CAD/CHF, GBP/JPY, EUR/CHF): without them the combination was 65.5% (65.2% / 65.7%), but the fair check (worst 3 pairs picked on one half, tested on the other) improved the other half by only 0.1-0.2 points, and those pairs still won about 58.6% there, so most of that extra is hindsight. Their jumps are still recorded in a "skipped pairs" comparison row and left out of every other version.

Weekly report (owner, Dec 16): every Friday after the market closes, a scheduled run reads `GET /api/fx/week` (results only, readable with the scheduled jobs' token) and sends a short summary to the owner's phone: each jump version live, this week and last year, day by day, how many separate moves the jumps came from (one currency moving hits several pairs in the same minute), and the rule sets against break-even.

OANDA check (owner, Dec 17): Pocket Option doesn't take US residents and has no official API, so the jump idea is being checked as ordinary OANDA trades (CFTC/NFA regulated, official API, 1-unit minimum). Spot trades win or lose by how far price moves, minus the bid/ask spread, not a fixed payout, so a good "higher or lower" record can still lose money. `scripts/fx-jump-spot.mjs` replays last year's jumps with real bid/ask fills, exits at 5/15/30/60 minutes and a 15-minute exit with a stop one jump-size away, and reports pips per trade after the spread for every version, both halves of the year. Run: `node --env-file=.env scripts/fx-jump-spot.mjs 365 > data/review/oanda-jump-spot-365.txt`. Nothing trades: the bot stays paper-only. Result (Dec 17, 365 days, 8,681 jumps): the edge is real before costs (still going, 15 minutes: +1.47 pips a trade, both halves positive; best hours + one currency: +2.14) but it is far smaller than the spread right after a jump (6.9 pips on average, 10-12 pips in the best-hours versions because spreads blow out around the 5 PM rollover). After the spread every version loses in both halves (still going: -4.53 pips a trade; dollar pairs only: -1.29; the best single pair, EUR/USD: -0.02, and picking it is hindsight). The 15-minute stop made it worse. So the jump fade does not work as OANDA spot trades; it only shows a profit where the cost is a fixed payout instead of a spread.

Crypto.com check (owner, Dec 17; `scripts/fx-jump-cdna.mjs`, `data/review/cdna-jump-365.txt`): Crypto.com | Derivatives North America (the old Nadex, CFTC-regulated, takes US customers) sells $10 yes/no FX Strike Options on EUR/USD, GBP/USD, USD/JPY and AUD/USD only, in the app only (no API), $0.20 a contract to open and $0.10 more on a win. The script copies the real layout (5-minute contracts with a 5-9 strike ladder 2 pips apart set when each opens; 2-hour contracts expiring hourly with 11-13 strikes; CDNA hours, closed 5-6 PM) and buys the contract you could get a minute after each jump, at the nearest strike. No quote history is published, so each contract is priced at its random-walk chance ("fair"); random moments checked that: 51.9% won vs 51.7% fair (5-minute), 50.4% vs 50.3% (2-hour). Result: every 8x jump is about even after fees. Still going: 5-minute contracts won 43.8% vs 36.2% fair (1,010 jumps, about 4 a day; the strike is usually about 4 pips back toward the jump), +$0.51 per $10 contract at fair, +$0.26 paying 25 cents over fair, positive in both halves; 2-hour contracts only with 10-30 minutes left (+$0.55 at fair, 294 jumps). Still going + one currency driving it: 5-minute +$0.60 at fair (389), 2-hour with 10-30 minutes left 59.6% vs 44.5% fair (+$1.26, but only 114). It holds only if the app's price after a jump is close to the fair price, which can't be checked without real quotes, and the 5-minute bet has about 3 minutes left, so it has to be placed within seconds of the alert.

Phone alerts (owner, Dec 17): the owner trades the jump bets by hand on Pocket Option, so when a live jump passes the chosen version the server pushes a phone notification through [ntfy](https://ntfy.sh) (free app). By the owner's request it is short: the title is PUT or CALL and the pair ("PUT EUR/JPY"), the body is the price ("Price 150.220"); every trade is a 15-minute expiry. Pairs that jump in the same minute are one move, so they come as one alert (the pickiest version wins, then the biggest jump). Other pairs keep alerting while a trade is open; the same pair can't jump again within 15 minutes (`JUMP_RULES.gapMin`, checked on the candles and against recorded jumps). Nothing is placed anywhere: the owner checks the payout and trades it. Around each trade alert (owner, Dec 23), to him and the friends channel: **Get ready** when the jump candle closes, about a minute before the bet is known (only if the chosen version could still pass); a silent **No trade** if the next minute gave the move back; and **WON / LOST / TIE** when the 15 minutes are up, scored on OANDA's prices like the results table, kept through a restart and shown in the alert log. Optional: set `FX_SHARE_TOPIC` to a second long random topic to share the trade messages with friends. That channel gets the heads-up, the trade alert, the all-clear and the result, each marked "Paper test, not financial advice", with no link to the site and none of the morning message.

The default version is **Prime**: still going, 12–6 PM New York, Monday to Friday (Sunday's 5 PM open is out). In last year's prices counted one per alert it won 66.7% at 15 minutes (654 alerts, about 2.5 a day; first and second half 67.8% / 65.6%), against 59.9% for still going at all hours; mornings and nights were 57–58% and 6–7 PM was 50%. Getting in late costs: 0–45 seconds kept about 70% one trade at a time, 60 seconds 66%, 3 minutes 62%. Alerts come fast: jumps are checked every 3 seconds on their own loop (7 pairs fetched at once, retried every 2.5 seconds until OANDA has the finished minute), and the alert log shows how many seconds after the minute closed each one was sent. The full review is `data/review/po-deep-review.txt` on the owner's Mac (not in the repo).

More trades a day (owner, Dec 17): two paper-only test versions run next to Prime and never send alerts (they aren't in `ALERT_GROUPS`). **Evening**: still going, 7 PM–12 AM New York, Monday to Thursday; last year 57.8% at 15 minutes (59.1% / 56.7% halves, about 1.6 a weekday). **Snapback**: the entry minute already gave back half the jump or more, 5:15–6 PM; bet the jump's way instead of against it (`flip`: its results count the opposite side). Last year 60.3% (59.6% / 61.1%, about 0.7 a weekday), but only 53.6% at all hours, so the window was picked from the data and has to prove itself live. Alerts get turned on for one only if it holds 58%+ over about 30 live alerts. Tested and dropped: smaller 5–8x jumps (54–57%), the 3 skipped pairs in Prime hours (59.5%, no extra profit), Sunday's open (56%, 51.9% / 60.5% halves), the chart rules (49–50%).

Counting: the jump table, the weekly report and `GET /api/fx/week` count **one result per alert** (pairs that jump in the same minute count once, `perAlert` in `fxjump.mjs`), because that's what the owner trades. Counting each pair on its own made the win rates look 5–7 points better than they were. `GET /api/fx/jumps` (passcode only) downloads every live jump for offline review. The topic is a long random name in `NTFY_TOPIC` (Railway variable, never in the code; anyone with it can read the alerts). On/off, the version and a test push are on the PO Bot page (`POST /api/fx/alerts`, `POST /api/fx/alerts/test`, passcode only). Optional: `NTFY_URL` for a self-hosted ntfy server.

Checks on Prime (owner, Dec 22), results only: they change no rule and send no alerts. **Time of day**: Prime is also shown as two halves, 12–5 PM and 5–6 PM New York (`primeDay`, `primeRoll` in `JUMP_GROUPS`), because 5–6 PM is the thin hour after the rollover. **Second price source** (`server/fxsecond.mjs`): each Prime alert, live and last year, is scored again on [Twelve Data](https://twelvedata.com)'s 1-minute prices (free plan, personal use): the 15-minute result there, how often it matches OANDA's, and whether the jump was there too (at least half the rule's 8x). One lookup per alert, an hour after it, at most 6 a minute and 750 a day; only results are kept, in `fxsecond.json`, never prices. Set `TWELVE_DATA_API_KEY` in Railway to turn it on. Both are on the PO Bot page ("Prime by time of day") and in `GET /api/fx/week` (`secondSource`). Neither source is Pocket Option's own prices.

Two-chart 2-minute setup (owner, Dec 22; `server/fxtwo.mjs`, `scripts/fx-two-chart.mjs`): 200 EMA direction and support/resistance on the 5-minute chart, the 1-minute stochastic for the entry, 2-minute expiry. **It didn't beat a coin flip**: over 365 days on the 7 pairs it won 49.8% of 27,582 (95% range 49.2-50.4%; halves 49.4% / 50.2%), under the 52.1% break-even. No pair, time of day, expiry from 1 to 15 minutes or variant (level not needed, tighter or looser touch, 5-minute stochastic stretched too) reached break-even over the year. At 2 minutes tiny price differences matter: 0.1 pip worse than OANDA's gives 45.4%. It isn't in the live bot. The test covers the written rule, not trades hand-picked from it.

The earlier stop/target bot (trend pullback, London breakout; `server/fxbot.mjs`, `scripts/fx-backtest.mjs`) lost money in its backtest and is not started.

## Removed systems

On Dec 14, 2026 the owner removed the Options Bot, the Lifting planet and the BTC 15m Recorder. Their code is in git history (before this change), and their saved records stay on the server's data disk untouched (`options.json`, `btc15.json`, and the `lifting` entry in `store.json`), so any of them can come back. Open paper spreads, if any, stay in the Alpaca paper account.

## Voice

Jarvis speaks with your browser's built-in voice. It picks a British male voice when one is installed, and **Voice on/Muted** toggles it. Talking to Jarvis uses the browser's speech recognition, which Chrome, Edge and Safari have. Where it isn't available, the talk button opens the Jarvis console so you can type. Browsers only let a page speak after you click or press a key, so the spoken welcome plays on your first tap or key press.

## Make it yours

Edit the top of `js/app.js`:

- `CM.config.owner` is what Jarvis calls you (`'sir'`).
- `CM.projects` lists every page Jarvis can open: `id`, `name`, `pos: [x, z]` in the old world (the core sits at `z = -40`), `color`, and `aliases` Jarvis recognizes when you say "open …".

The Studio's desks are listed at the top of `js/studio.js` (`AG`), and `OFFICES` says which office each sits in and in what order (the hub first, the door to the other office last). A desk with `live: true` reads real data; the rest are listed under Coming later with `job` and `needs`. A bot page can offer `waiting()` (items for Waiting on you, each with `acts` buttons) and `health()` (`{ ok, text }` for Watchdog).

To add a system, add an entry there and register a dashboard in `js/panels/<name>.js`:

```js
CM.panels['my-system'] = {
  eyebrow: 'Dashboard',
  sub: 'One line about what this is.',
  status: () => 'shown under the figure',
  summary: () => 'what Jarvis says in a status report',
  mount(el) { el.innerHTML = '…'; },
  unmount() {},
};
```

Then add its `<script>` tag to `index.html` (and `classic.html`). Deep-link any dashboard with a hash, for example `#fx-bot`.

## Layout

```
index.html          the Studio (home page)
classic.html        the old particle world
css/style.css       dashboard styles
css/studio.css      Studio styles
js/studio.js        the Studio: the three floors, desks, Waiting on you, Watchdog
js/intro.js         the original particle intro over the Studio
js/core.js          storage (local + server sync), formatting, charts
js/voice.js         speaking and listening
js/scene.js         old world: Three.js intro, particle world, figures, camera
js/app.js           systems list, greeting, talk button, routing
js/panels/*.js      one file per dashboard (planner, school, wallet, career, producer and coach are the life desks)
server/linked.mjs   Wallet's live balances through Plaid, look-only
js/money-rules.js   Wallet's rules and money plan, shared by the page and the server
js/career-rules.js  Career's record, changes, job adds, email moves and morning line, shared by the page and the server
server/career.mjs   loads js/career-rules.js; the résumé and apply pages
server/money.mjs    loads js/money-rules.js on the server
server/trader.mjs   coin bot (DexScreener + RugCheck, paper money)
server/copybot.mjs  copy bot (wallet replay test, copier, learning)
server/pabot.mjs    price action bot (chart structure, Alpaca paper)
server/server.mjs   data, live TikTok, Claude
scripts/build.mjs   bundles everything into dist/
```
