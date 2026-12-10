# Decision log

Short records of the technical decisions behind this project: what we chose, why, and what we gave up.
Newest first. Status is **Accepted**, **Proposed** or **Superseded**.

---

## 014 · Ask Claude can propose plan changes, but only you apply them
**Status:** Accepted · 2026-12-10

**Decision.** Ask Claude has three tools: move a session to an empty day, swap two days, and edit a session's title, detail or type. A tool never writes to the database. It adds the change to a "Proposed plan changes" box, and the plan is saved to `plan/current` only when you tap Apply. Dismiss throws the proposals away.

**Rules, enforced in code (`frontend/src/planEdit.ts`, not left to the model).** Past days cannot change. Days already marked done or missed cannot change. A move needs an empty target day, so a full day needs a swap. Nothing can go before the plan starts or after the race. A second proposal is checked against the first. Checked by `planEdit.check.ts`.

**Why propose first.** The model can misread "move Thursday's run", and a wrong plan edit is easy to miss on a phone. One tap to confirm costs little.

**Not covered.** Adding or deleting sessions, and changing the gym routine. The scheduled coach task also writes the plan, so a change made here can be overwritten if that task reloads the plan.

---

## 013 · "Ask Claude" button in the Coach tab
**Status:** Accepted · 2026-12-10

**Decision.** The Coach tab has a question box. It uses the artifact `sample` capability, which asks Claude from the page itself, so no backend, API key or scheduled task is needed. Each question carries a short text briefing built in the app (`frontend/src/askContext.ts`): the next 7 days of plan, the last 4 weeks of runs and other cardio, 3 weeks of gym and pain check-ins, 10 days of Garmin recovery, the training-load ratio and the latest coach note. Claude has no memory between questions, so the page also resends the conversation so far.

**Trade-offs.**
- Answers are not saved, so there is no history to leak or maintain.
- The briefing is sent to Claude on each question. That is the same claude.ai account that already holds the data (decision 007).
- The box is hidden when the capability is unavailable, for example in the local `npm run dev` preview, so it can only be tried in the published artifact.
- The briefing is capped to recent weeks to keep answers fast. Questions about older history will get "the data doesn't show that".

---

## 012 · Progress chart per activity, computed in the app
**Status:** Accepted · 2026-12-10

**Context.** The Overview had one progress chart (aerobic efficiency, runs only). Rides, swims and hikes had no trend, and nothing showed distance or time over a week, month or year.

**Decision.** `ProgressChart` takes the activities already in the app (the year in `runs/`) and, for the chosen activity (run, bike, swim, hike, walk, other) and period (week, month, 3 months, 6 months, year), shows distance, time, average pace or speed and climbing against the period before, bars of distance or time, and a pace or speed trend line. Week is this Monday–Sunday by day, month to 6 months are Monday–Sunday weeks ending with the current one, year is 12 calendar months. No backend change: the export already carries everything.

**Trade-offs.** The current week and month are partial, so they read low until the week ends. The comparison with the previous period only shows when there is data before it.

---

## 011 · Effort ratings, load ratio and next-morning checks

**Date:** 2026-12-10

**Decision:** Every session (gym, run, ride, other) can be rated 1–10 for effort. Load = effort × minutes ("session RPE"), so gym and cardio add up on one scale. The app compares the last 7 days with the 4-week weekly average (acute:chronic ratio; flags above 1.3 and below 0.8), checks last night's HRV, resting heart rate and sleep against her own previous 7 nights, and flags pain that is worse the day after a session. Optional "reps left" on the last set of each lift feeds the progression hint. The coach task turns these into push / hold / back off.

**Why:** Garmin's load misses heavy lifting (heart rate barely rises), and kilos lifted say nothing about how hard it felt. Effort × minutes works for both and needs one tap. Comparing with her own recent weeks and nights, not population norms, fits her high heart rate.

**Details:**
- Ratings live in `gym` (rpe, minutes, per-lift rir) and the new `effort` collection (`act-<garmin id>`, `plan-<date>`). Unrated sessions use estimated efforts, and the app shows what share is estimated.
- A logged workout and a Garmin strength session on the same day count once.
- The formulas are in `frontend/src/load.ts`, checked by `npm run check:load`.
- Skipped on purpose: body weight (she doesn't want weight-loss pressure) and a daily soreness score (overlaps with pain check-ins).

## 010 · Gym load from the watch: Garmin training load + heart-rate score
**Status:** Accepted · 2026-12-10

**Context.** The year's backfill found 132 strength sessions, but Garmin records no exercises, sets or weights for them (one "unknown" set, 0 reps). Volume (sets × reps × kg) can't be computed for the past, and the app's gym log only starts now.

**Decision.** Strength sessions are stored from the activity summary (no FIT download) in `strength_sessions`. The export adds them as `strength`, and the coach copies them to `strength/<id>` in the artifact db. The load of a session is measured with what the watch has:
- **Garmin training load:** Garmin's EPOC-based score, the same scale it uses for runs and rides, so gym and cardio stress add up.
- **Heart-rate score (Edwards TRIMP):** minutes in heart-rate zone 1–5 × 1–5. It's simple, transparent and computed by us, a check on Garmin's black box.
- Duration, sessions per week or month, and aerobic and anaerobic training effect.

The app shows load per month over 12 months with the session count.

**Trade-offs.** Heart rate measures how hard the body worked, not how much was lifted. Heavy, low-rep sets with long rests barely raise heart rate, so they score low, while circuits score high. So this tracks consistency and overall stress, not strength progress. Progress comes from the gym log (weights and reps) from now on, and the two together give the full picture.

**Also.** All sports are exported now (swims, hikes, walks and other activities, not only runs and rides). Swims get pace per 100 m. The app's activity list and weekly time chart show them as "other".

---

## 009 · Garmin data reaches the app through the coach task
**Status:** Accepted · 2026-12-10

**Context.** The app runs on claude.ai and can't reach this Mac, where the Garmin sync and the SQLite database live.

**Decision.** A new `fitness export` command prints the last 14 days as compact JSON: each run or ride with laps and values computed from the per-second samples, plus recovery days and the last sync status. Each coach run (008) syncs Garmin, runs the export, and copies the result into the artifact db as `runs/<activity id>`, `wellness/<date>` and `sync/status`. The coach task replaces the separate launchd sync, so there is one schedule (9:00 and 22:00).

**What's computed (backend, tested).**
- **Aerobic efficiency:** average pace while heart rate is 140–150, only on steady stretches (pace within ±10% for the previous 90 s). Holding the band fixed makes runs comparable over months. Heart rate lags pace by a minute or more, so without the steadiness check, interval sessions looked up to 1:30/km faster than they were (found on the first real data, 2026-12-10).
- **Heart-rate drift:** speed per heartbeat, first half vs second half (Pa:HR). Below 5% means the effort was steady.
- **Time per 10-bpm heart-rate band.**
- **HR spikes:** a jump of 25+ bpm within 10 s at a steady pace, which points to wrist-sensor cadence lock rather than effort.

**Trade-offs.** Data reaches the app only when the coach runs, so up to ~13 hours late. The app stores summaries only. Per-second samples stay local.

---

## 008 · A scheduled Claude coach writes into the app twice a day
**Status:** Accepted · 2026-12-10

**Decision.** A Claude Code scheduled task (`fitness-coach`, 9:00 and 22:00 local) reads the plan, ticked sessions, gym log, routine, pain check-ins and, when connected, the Garmin SQLite database. It writes one note into the artifact db at `coach/<date>`, with a `morning` field (today's plan) and an `evening` field (review and tomorrow). The app shows the newest note on the Overview and the history in a new Coach tab.

**Why.** The athlete wants a daily personal-trainer check-in on her phone. Keeping the coach output in the same db as the rest of her data means no email or extra service, and the note is structured (`plan`, `done`, `missing`, `pain`, `cardio`, `coach`) so the UI can lay it out.

**Trade-offs.** The task runs only while the Claude desktop app is open and the Mac is awake; a missed run happens at next launch. The coach only writes `coach/*`; it never changes her plan or logs.

---

## 007 · The app is a claude.ai artifact, built from the React code
**Status:** Accepted · 2026-12-10

**Context.** The athlete wants to use the app on her phone every day, log gym workouts there, and have Claude receive and analyse her runs. A local dev server can't do that.

**Decision.**
- `frontend/` stays React + TypeScript. `npm run build` produces `dist/`, which is published as a private claude.ai artifact ("Training log"), so it opens on her phone.
- Data lives in the artifact's database, readable and writable by the owner only: `plan/current` (written by Claude), `status/<date>` (done or missed, tapped on the phone), `gym/<id>` (one document per workout).
- Outside claude.ai (`npm run dev`), the app uses `sample-plan.json` and the browser's storage. That's the public demo mode.
- Step 2: the Mac's Garmin sync feeds runs into the local SQLite database, and a daily Claude task pushes run summaries into the artifact database. Step 3: Claude's analysis notes.

**Trade-offs.**
- Health data is now stored on claude.ai (private to her account), not only on her Mac. She accepted this on 2026-12-10. It still never enters the repository (decision 004 holds).
- Runs appear only after the Mac has synced and the daily task has run.
- The artifact runtime (`window.claude.use("db")`) only exists on claude.ai, so the data layer (`src/store.ts`) has two implementations: cloud and local.

---

## 006 · First React screen: the run plan, read from a JSON file
**Status:** Superseded by 007 · 2026-12-10

**Context.** The athlete wanted to see the run plan visually right away. There's no API yet.

**Decision.** `frontend/` is a minimal Vite + React + TypeScript app with one screen: a week-by-week calendar of the run plan, colour-coded by session type, with today and the current week highlighted. The plan is a JSON file at `~/fitness-data/plans/run-plan.json`, outside the repo (decision 004). Vite imports it through a `@plan` alias. If that file doesn't exist, it falls back to `frontend/sample-plan.json` for the public demo. Claude writes and edits the JSON.

**Trade-off.** No planned-vs-done comparison yet, and the file is read at build or dev time, not from the database. When the FastAPI layer exists, the plan moves into SQLite behind an endpoint and the screen reads from there. The JSON shape is meant to become that endpoint's response.

---

## 005 · One FIT parser for both data routes
**Status:** Accepted · 2026-12-09

**Context.** Decision 003 gives two routes for cardio data. If each had its own parsing, the same run could look different depending on how it arrived.

**Decision.** The Garmin sync doesn't use Garmin's JSON summaries for activities. It downloads each activity's **original FIT file** and passes it through the same parser and importer as a manual upload. The importer de-duplicates by file hash, Garmin activity ID, and "same sport, start within 60 s", and it merges a run that arrives by both routes into one record. Every original FIT file is archived, so the database can be rebuilt from scratch.

**Trade-off.** One extra download per activity, and FIT parsing is slower than reading JSON. That's negligible at about 3 runs a week. Recovery metrics (sleep, HRV, Body Battery) have no FIT equivalent and come from Garmin's JSON; the raw responses are stored too.

**Also decided.**
- The data folder is `~/fitness-data`, outside the repo and outside `~/Desktop`, because macOS blocks scheduled jobs from reading the Desktop.
- The daily job (macOS launchd, at 10:00 and 21:00) runs an installed copy of the tool for the same reason.
- Running cadence is stored in steps per minute. FIT files store strides per minute.

---

## 004 · Personal data stays out of the repository, and the public demo uses sample data
**Status:** Accepted · 2026-12-09

**Context.** The app holds health data: training, heart rate, sleep, injury and rehab notes. The code is meant to be public as a portfolio piece.

**Decision.**
- Real data (the database, FIT files, Garmin login tokens) lives outside the repo and is git-ignored.
- The athlete profile used by Claude (`.claude/skills/fitness-profile/`) is git-ignored too.
- Any public demo runs on generated sample data, never on real data.

**Trade-off.** We have to keep a realistic sample dataset up to date, so the demo looks like real use.

---

## 003 · Garmin data: automatic sync first, FIT file import as backup
**Status:** Accepted · 2026-12-09

**Context.** Cardio data (runs, later biking and swimming) comes from a Garmin watch. Weight training is logged in the app itself, not on Garmin. We need data that is automatic, kept long term, and usable by Claude for run programming.

**Options considered.**

| Option | Result |
|---|---|
| Garmin Connect Developer Program (official) | Approved for businesses, not personal projects |
| Strava API | **Rejected.** The API Policy (effective 2026-06-01) bans keeping data for more than 7 days and bans any use with AI tools. That rules out both long-term history and AI run programming, and it likely needs a paid subscription. |
| Intervals.icu and other hubs | **Rejected.** Garmin's October 2026 terms restrict sharing Garmin data with services it hasn't approved, and access through these hubs may be cut off. |
| `python-garminconnect` (unofficial) | **Chosen as the main route.** Automatic and daily. Includes sleep, HRV, Body Battery and Training Readiness. |
| FIT file import (exported by hand) | **Chosen as the backup.** It's the athlete's own file, so no third-party API terms apply. |

**Decision.** A daily job uses `python-garminconnect` to pull activities and recovery metrics into the local database. The password is typed once into a local prompt and never stored. Only the login token is kept, outside the repo. When the sync fails, the athlete drags exported `.fit` files into the app, and the import produces the same records.

**Trade-offs and risks.**
- The library isn't approved by Garmin, and automated access is a gray area under Garmin's terms. This is for personal use only and is documented as such.
- It can break when Garmin changes its login. The FIT import is the safety net.
- The login token expires every few months, and the athlete then signs in again.
- On macOS, scheduled jobs can't read `~/Desktop` by default, so the data folder lives outside the project.

**Design consequence.** Both routes go through one importer layer that turns everything into the same activity model, so the source of a record (`garmin_sync` or `fit_upload`) is just a field on it. Records are de-duplicated by Garmin activity ID or start time.

---

## 002 · Stack: React + TypeScript frontend, Python backend, SQLite
**Status:** Accepted · 2026-12-09

- **Frontend:** React + TypeScript (Vite). This is a requirement.
- **Backend:** Python (FastAPI), because the Garmin sync and FIT parsing libraries are Python. One backend language, no extra services to run.
- **Database:** SQLite, one file with no setup. We move to Postgres if the app is ever hosted for real users.

---

## 001 · Scope of version 1
**Status:** Accepted · 2026-12-09

1. Weekly plan: 3 runs, 2 lower-body days, 2 upper-body days, each marked planned, done or missed. Biking is paused because of the shoulder.
2. Strength log: exercises, sets, reps, weight and effort. Charts of estimated max per lift over time and a board of personal records.
3. Runs from Garmin: distance, pace, heart rate, time in heart-rate zones and cadence. Key chart: pace at a fixed heart rate over time (aerobic efficiency).
4. Rehab and pain: a daily check-in with pain scores, rehab exercises done and notes.
5. Run programming: Claude writes the run plan. It's stored in the app, so each planned run sits next to the actual run.
