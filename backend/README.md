# Backend: Garmin sync and FIT import

Python package that brings cardio and recovery data into a local SQLite database.

```
Garmin Connect ── fitness sync ──► download original FIT ──┐
                                                           ├─► fit_parser ─► importer ─► SQLite
Exported .fit / .zip ── fitness import ────────────────────┘                   (dedup + merge)
Garmin Connect ── fitness sync ──► sleep, HRV, resting HR, Body Battery ─────► daily_wellness
```

Both routes go through the **same FIT parser and importer**, so a run looks identical whichever way it arrived. If the same run comes in by both routes, it's merged into one record (matched by file hash, Garmin ID, or same sport starting within 60 s).

## Commands

```bash
uv run fitness login          # once: sign in to Garmin (password typed locally, never stored)
uv run fitness sync           # pull new activities + last 3 days of recovery data
uv run fitness sync --days 90 # backfill
uv run fitness import ~/Downloads/*.zip   # backup route: exported FIT files
uv run fitness status         # sync health + recent runs and recovery
uv run fitness export         # last 14 days as JSON for the phone app (pace at HR 140–150, drift, HR bands)
uv run fitness schedule on    # daily automatic sync at 10:00 and 21:00 (macOS)
```

## Where data lives

`~/fitness-data/` (override with `FITNESS_DATA_DIR`). It's outside the repo, and readable only by your user:

| Path | Contents |
|---|---|
| `fitness.db` | SQLite database |
| `garmin-tokens/` | Garmin login token (owner-only permissions) |
| `fit/` | Archive of every original FIT file, so the database can always be rebuilt |
| `logs/` | Sync logs |

## Reliability

- Every sync and import is written to the `sync_runs` table as `ok`, `partial` or `failed`, with error messages. `fitness status` shows the last one, so a broken sync is visible, not silent.
- One failing Garmin endpoint gives a `partial` sync. The rest of the data still lands.
- On a Garmin rate limit, the sync stops immediately rather than retrying into a ban.
- Requests are spaced out (0.5 s), because this is an unofficial client.

## Tests

```bash
uv run pytest
```

The tests use synthetic FIT files generated with Garmin's official FIT SDK (`tests/fitgen.py`) and a fake Garmin client. They make no network calls and need no real account.
