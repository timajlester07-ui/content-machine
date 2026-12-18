# Coach food log: design

**Why.** The owner wants to photograph a meal (or type it) on the Coach desk and get estimated calories and macros, like a calorie-AI app. He does not want to pay for an AI key, so estimates come from the content loop's scheduled Claude runs instead of an instant API call (owner picked this approach, "B").

## Approaches
- **A. Claude API key on the server:** instant estimates, but pay-per-photo. Owner declined to pay.
- **Gemini free tier:** instant and free, but it needs a Google key and Google may use free-tier inputs. Not picked.
- **B. Scheduled Claude task (picked):** the photo or text waits on the server; the content loop (six runs a day) looks at each waiting meal and posts an estimate. Free, no new key, and estimates arrive within about 3 hours.

## Goals
- **Log a meal on the Coach page** in one of three ways: a photo (phone camera), a typed description, or numbers he types himself.
- **Estimates fill in on their own.** A waiting meal shows "Waiting for an estimate". The next loop run fills in each item's name, portion, calories, protein, carbs and fat.
- **He can correct anything.** Any item can be edited, and a meal he edits is never overwritten by a later run.
- **Today against targets.** Calories, protein, carbs and fat so far against targets he types in, plus the last 7 days. Starting numbers were given to the owner in chat; they live only in his record, never in the repo.
- **Food shows elsewhere.** Today's food line appears in the Coach status, on the Studio's Coach desk and in the summary Jarvis reads.

## Non-goals
- No instant AI estimate.
- No food database or barcode scanning.
- No calculated calorie targets: he types his own.

## Anti-goals
- Nothing outside Jarvis sees his photos.
- The job token can't delete or change his meals.
- An open page can't wipe estimates.

## Decided (builder's calls, marked)
- **Shared rules file:** `js/food-rules.js` (`CM.foodRules`), used by both the page and the server through vm, like Career. The record lives in `store.food`, and the server owns it (whole-record saves get a 409).
- **Photos:** shrunk on the phone (longest side 800 px, JPEG) and sent as a data URL (at most about 700 KB). They are saved as `DATA/food/<id>.jpg`, never in store.json, which is injected into every page. The page shows them from `GET /api/food/photo/<id>`.
- **Routes:**
  - `POST /api/food` (passcode): his changes.
  - `GET /api/food/pending` (job token or passcode): waiting meals plus photo URLs.
  - `POST /api/food/estimates` (job token or passcode): fills in waiting meals only.
  - `GET /api/food/photo/<id>` (job token or passcode).
- **Limits:**
  - A meal has up to 12 items. Calories per item are 0–5000 and grams are 0–1000.
  - Meals older than 30 days are dropped, along with their photos.
  - Up to 30 meals per day.
- **The content loop** gets one more step in each run, so no new scheduled task is needed.
