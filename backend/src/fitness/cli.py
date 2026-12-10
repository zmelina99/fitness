"""Command-line entry point: `fitness login | sync | import | status | export | schedule`."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

from .config import get_paths
from .db import connect
from .fit_parser import FitParseError
from .importer import save_fit
from .sync_log import SyncRun


def _fmt_duration(s: float | None) -> str:
    if not s:
        return "-"
    s = int(s)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def _fmt_pace(mps: float | None) -> str:
    if not mps:
        return "-"
    sec = 1000 / mps
    return f"{int(sec // 60)}:{int(sec % 60):02d}/km"


def cmd_login(args) -> int:
    from .garmin_sync import login

    paths = get_paths()
    name = login(paths, args.email)
    print(f"Signed in as {name}. Login token saved in {paths.garmin_tokens} (your password was not stored).")
    return 0


def cmd_sync(args) -> int:
    from .garmin_sync import NotLoggedIn, sync

    paths = get_paths()
    conn = connect(paths.db)
    try:
        run = sync(conn, paths, days=args.days, wellness_days=args.wellness_days)
    except NotLoggedIn as e:
        print(e, file=sys.stderr)
        return 2
    status = conn.execute("SELECT status FROM sync_runs WHERE id = ?", (run.id,)).fetchone()["status"]
    print(f"Sync {status}: {run.activities_added} new activities, {run.days_updated} days of recovery data.")
    for err in run.errors:
        print(f"  ! {err}", file=sys.stderr)
    return 0 if status in ("ok", "partial") else 1


def cmd_import(args) -> int:
    paths = get_paths()
    conn = connect(paths.db)
    run = SyncRun(conn, "fit_upload")
    for f in args.files:
        p = Path(f)
        try:
            result = save_fit(conn, p.read_bytes(), "fit_upload", archive_dir=paths.fit_archive)
        except (OSError, FitParseError) as e:
            run.error(f"{p.name}: {e}")
            print(f"  ✗ {p.name}: {e}", file=sys.stderr)
            continue
        if result.created:
            run.activities_added += 1
        print(f"  {'✓' if result.created else '='} {p.name}: {result.reason}")
    status = run.finish()
    print(f"Import {status}: {run.activities_added} new activities.")
    return 1 if len(run.errors) == len(args.files) else 0


def cmd_status(args) -> int:
    paths = get_paths()
    conn = connect(paths.db)
    print(f"Data folder: {paths.root}")
    print(f"Garmin login: {'yes' if paths.garmin_tokens.exists() else 'no (run: fitness login)'}")
    last = conn.execute("SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1").fetchone()
    if last:
        print(f"Last run: {last['kind']} at {last['started_at']}: {last['status']}")
        for err in json.loads(last["errors"] or "[]")[:5]:
            print(f"  ! {err}")
    print("\nRecent activities:")
    rows = conn.execute(
        "SELECT start_time, sport, distance_m, moving_s, avg_speed_mps, avg_hr, max_hr, source "
        "FROM activities ORDER BY start_time DESC LIMIT 10"
    ).fetchall()
    if not rows:
        print("  (none yet)")
    for r in rows:
        km = f"{r['distance_m'] / 1000:.2f} km" if r["distance_m"] else "-"
        print(
            f"  {r['start_time'][:16].replace('T', ' ')}  {r['sport']:<9} {km:>9}  {_fmt_duration(r['moving_s']):>8}"
            f"  {_fmt_pace(r['avg_speed_mps']):>9}  HR {r['avg_hr'] or '-'}/{r['max_hr'] or '-'}  [{r['source']}]"
        )
    print("\nRecent recovery:")
    days = conn.execute(
        "SELECT date, resting_hr, hrv_last_night_ms, sleep_s, sleep_score, body_battery_high, training_readiness "
        "FROM daily_wellness ORDER BY date DESC LIMIT 7"
    ).fetchall()
    if not days:
        print("  (none yet)")
    for d in days:
        sleep = _fmt_duration(d["sleep_s"]) if d["sleep_s"] else "-"
        print(
            f"  {d['date']}  RHR {d['resting_hr'] or '-'}  HRV {d['hrv_last_night_ms'] or '-'}  sleep {sleep}"
            f" (score {d['sleep_score'] or '-'})  body battery {d['body_battery_high'] or '-'}"
            f"  readiness {d['training_readiness'] or '-'}"
        )
    return 0


def cmd_export(args) -> int:
    from .export import export

    print(json.dumps(export(connect(get_paths().db), days=args.days), ensure_ascii=False))
    return 0


def cmd_schedule(args) -> int:
    from .schedule import ScheduleError, install, uninstall

    try:
        print(uninstall() if args.action == "off" else install(get_paths()))
    except ScheduleError as e:
        print(e, file=sys.stderr)
        return 2
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="fitness", description="Personal fitness data tools")
    parser.add_argument("-v", "--verbose", action="store_true")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("login", help="Sign in to Garmin once (password is not stored)")
    p.add_argument("--email")
    p.set_defaults(func=cmd_login)

    p = sub.add_parser("sync", help="Pull new activities and recovery data from Garmin")
    p.add_argument("--days", type=int, help="Backfill this many days (default: since last sync, or 30)")
    p.add_argument("--wellness-days", type=int, help="Recovery days to pull (default: same as --days, or 3). Keep it small on long backfills: 4 requests per day")
    p.set_defaults(func=cmd_sync)

    p = sub.add_parser("import", help="Import exported .fit or .zip files (backup route)")
    p.add_argument("files", nargs="+")
    p.set_defaults(func=cmd_import)

    p = sub.add_parser("status", help="Show sync health and recent data")
    p.set_defaults(func=cmd_status)

    p = sub.add_parser("export", help="Print recent cardio and recovery as JSON, for the phone app")
    p.add_argument("--days", type=int, default=14)
    p.set_defaults(func=cmd_export)

    p = sub.add_parser("schedule", help="Turn the daily automatic sync on or off (macOS)")
    p.add_argument("action", choices=["on", "off"])
    p.set_defaults(func=cmd_schedule)

    args = parser.parse_args(argv)
    paths = get_paths()
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=[logging.FileHandler(paths.logs / "fitness.log")],
    )
    return args.func(args)
