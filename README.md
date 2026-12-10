# Fitness tracker

A personal training platform for an athlete who combines Olympic weightlifting with endurance training. It tracks runs, strength training, recovery, and rehab and pain in one place, with charts of progress over time.

> **Status:** step 1 done: Garmin sync and FIT import ([backend/](backend/README.md)). Step 2: phone app published as a claude.ai artifact, built from [frontend/](frontend/), with Garmin runs, recovery and an aerobic-efficiency chart (copied in by a scheduled Claude coach, twice a day). Decisions: [docs/decisions.md](docs/decisions.md).

## What it does (version 1)

- **Weekly plan:** planned vs. completed sessions (3 runs, 2 lower-body days, 2 upper-body days)
- **Strength log:** sets, reps and weight, with estimated-max and personal-record charts
- **Runs:** synced automatically from Garmin, with heart-rate zones and an aerobic-efficiency chart (pace at a fixed heart rate)
- **Recovery:** sleep, HRV, resting heart rate and Body Battery from Garmin, plus a daily pain and rehab check-in
- **Run programming:** a structured run plan, compared against the runs actually completed

## Architecture (planned)

```
Garmin Connect ──(daily sync, python-garminconnect)──┐
                                                      ├─► Importer ─► SQLite ─► FastAPI ─► React app
Exported .fit files ──(drag & drop, backup)───────────┘
```

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript (Vite) |
| Backend | Python, FastAPI |
| Database | SQLite |
| Data ingestion | `python-garminconnect` (main) and FIT file parsing (backup) |

## Privacy

Personal health data never enters this repository. The database, FIT files and Garmin login tokens live in a git-ignored data folder outside the project. The Garmin password is never stored. The public demo uses generated sample data.

## About the Garmin sync

Garmin offers no official API for personal projects. The sync uses [`python-garminconnect`](https://github.com/cyberjunky/python-garminconnect), an unofficial open-source library, for personal use with the athlete's own account. Because it can break when Garmin changes its login, the app also accepts exported FIT files, and both routes produce the same records. The full reasoning, including why Strava was ruled out, is in [docs/decisions.md](docs/decisions.md).
