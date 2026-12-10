"""Daily pull from Garmin Connect via the unofficial python-garminconnect library.

Personal use only (docs/decisions.md, 003). The password is used once by `login()`
and never stored; only Garmin's login token is kept, in the data folder with
owner-only file permissions.
"""

from __future__ import annotations

import json
import logging
import sqlite3
import time
from datetime import date, timedelta
from getpass import getpass
from typing import Any, Callable

from garminconnect import (
    Garmin,
    GarminConnectAuthenticationError,
    GarminConnectTooManyRequestsError,
)

from .config import Paths
from .fit_parser import FitParseError
from .importer import save_fit
from .sync_log import SyncRun

log = logging.getLogger(__name__)

# Strength sessions have no FIT samples worth parsing (no exercises or weights are recorded),
# so they're stored from the activity summary alone (docs/decisions.md, 010).
STRENGTH_ACTIVITY_TYPES = {"strength_training"}
REQUEST_PAUSE_S = 0.5  # be gentle: this is an unofficial client


class NotLoggedIn(RuntimeError):
    pass


def login(paths: Paths, email: str | None = None) -> str:
    """Interactive one-time sign-in. Returns the Garmin display name."""
    email = email or input("Garmin email: ").strip()
    password = getpass("Garmin password (not stored): ")
    client = Garmin(email=email, password=password, prompt_mfa=lambda: input("Garmin MFA code: ").strip())
    client.login(tokenstore=str(paths.garmin_tokens))
    return client.get_full_name() or email


def _client(paths: Paths) -> Garmin:
    if not paths.garmin_tokens.exists():
        raise NotLoggedIn("No Garmin login yet. Run: fitness login")
    client = Garmin()
    try:
        client.login(tokenstore=str(paths.garmin_tokens))
    except GarminConnectAuthenticationError as e:
        raise NotLoggedIn(f"Garmin login expired or was rejected ({e}). Run: fitness login") from e
    return client


def _get(obj: Any, path: str) -> Any:
    """Safe nested lookup: _get(d, 'dailySleepDTO.sleepScores.overall.value')."""
    for key in path.split("."):
        if isinstance(obj, list):
            obj = obj[0] if obj else None
        if not isinstance(obj, dict):
            return None
        obj = obj.get(key)
    return obj


def _call(run: SyncRun, label: str, fn: Callable[[], Any]) -> Any:
    try:
        result = fn()
        time.sleep(REQUEST_PAUSE_S)
        return result
    except GarminConnectTooManyRequestsError:
        raise  # stop the whole sync; retrying now makes it worse
    except Exception as e:  # one bad endpoint must not sink the whole sync
        run.error(f"{label}: {type(e).__name__}: {e}")
        log.warning("%s failed: %s", label, e)
        return None


def _last_activity_date(conn: sqlite3.Connection) -> date | None:
    row = conn.execute(
        "SELECT MAX(start_time) AS t FROM activities WHERE garmin_activity_id IS NOT NULL"
    ).fetchone()
    return date.fromisoformat(row["t"][:10]) if row and row["t"] else None


def sync(conn: sqlite3.Connection, paths: Paths, *, days: int | None = None, wellness_days: int | None = None, today: date | None = None) -> SyncRun:
    """Pull new activities and recent wellness days. Safe to run as often as you like."""
    today = today or date.today()
    run = SyncRun(conn, "garmin_sync")
    try:
        client = _client(paths)

        # Activities: from the last synced one (minus 2 days of overlap), or a backfill window.
        last = _last_activity_date(conn)
        if days is not None:
            start = today - timedelta(days=days)
        elif last:
            start = last - timedelta(days=2)
        else:
            start = today - timedelta(days=30)
        activities = _call(run, "list activities", lambda: client.get_activities_by_date(start.isoformat(), today.isoformat())) or []
        for a in activities:
            _sync_activity(conn, paths, client, run, a)

        # Wellness: re-pull the last few days, since sleep and HRV land the next morning.
        if wellness_days is None:
            wellness_days = days if days is not None else 3
        for i in range(wellness_days, -1, -1):
            if _sync_wellness_day(conn, client, run, today - timedelta(days=i)):
                run.days_updated += 1

        run.finish()
    except GarminConnectTooManyRequestsError as e:
        run.error(f"Garmin rate limit hit, stopped early: {e}")
        run.finish(failed=True)
    except NotLoggedIn as e:
        run.error(str(e))
        run.finish(failed=True)
        raise
    except Exception as e:
        run.error(f"{type(e).__name__}: {e}")
        run.finish(failed=True)
        raise
    return run


def _sync_activity(conn: sqlite3.Connection, paths: Paths, client: Garmin, run: SyncRun, a: dict) -> None:
    activity_id = str(a.get("activityId"))
    type_key = _get(a, "activityType.typeKey") or "unknown"
    if type_key in STRENGTH_ACTIVITY_TYPES:
        if save_strength(conn, a):
            run.activities_added += 1
        return
    if conn.execute("SELECT 1 FROM activities WHERE garmin_activity_id = ?", (activity_id,)).fetchone():
        return
    data = _call(
        run, f"download activity {activity_id}",
        lambda: client.download_activity(activity_id, dl_fmt=Garmin.ActivityDownloadFormat.ORIGINAL),
    )
    if not data:
        return
    try:
        result = save_fit(
            conn, data, "garmin_sync",
            garmin_activity_id=activity_id,
            name=a.get("activityName"),
            archive_dir=paths.fit_archive,
        )
    except FitParseError as e:
        run.error(f"activity {activity_id} ({type_key}): {e}")
        return
    if result.created:
        run.activities_added += 1


def _sync_wellness_day(conn: sqlite3.Connection, client: Garmin, run: SyncRun, day: date) -> bool:
    d = day.isoformat()
    stats = _call(run, f"stats {d}", lambda: client.get_stats(d))
    sleep = _call(run, f"sleep {d}", lambda: client.get_sleep_data(d))
    hrv = _call(run, f"hrv {d}", lambda: client.get_hrv_data(d))
    readiness = _call(run, f"training readiness {d}", lambda: client.get_training_readiness(d))
    if not any((stats, sleep, hrv, readiness)):
        return False

    row = {
        "date": d,
        "resting_hr": _get(stats, "restingHeartRate") or _get(sleep, "restingHeartRate"),
        "hrv_last_night_ms": _get(hrv, "hrvSummary.lastNightAvg"),
        "hrv_weekly_avg_ms": _get(hrv, "hrvSummary.weeklyAvg"),
        "hrv_status": _get(hrv, "hrvSummary.status"),
        "sleep_s": _get(sleep, "dailySleepDTO.sleepTimeSeconds"),
        "deep_sleep_s": _get(sleep, "dailySleepDTO.deepSleepSeconds"),
        "light_sleep_s": _get(sleep, "dailySleepDTO.lightSleepSeconds"),
        "rem_sleep_s": _get(sleep, "dailySleepDTO.remSleepSeconds"),
        "awake_s": _get(sleep, "dailySleepDTO.awakeSleepSeconds"),
        "sleep_score": _get(sleep, "dailySleepDTO.sleepScores.overall.value"),
        "body_battery_high": _get(stats, "bodyBatteryHighestValue"),
        "body_battery_low": _get(stats, "bodyBatteryLowestValue"),
        "stress_avg": _get(stats, "averageStressLevel"),
        "training_readiness": _get(readiness, "score"),
        "steps": _get(stats, "totalSteps"),
        "raw_json": json.dumps({"stats": stats, "sleep": sleep, "hrv": hrv, "training_readiness": readiness}),
    }
    cols = ", ".join(row)
    placeholders = ", ".join(f":{k}" for k in row)
    updates = ", ".join(f"{k} = excluded.{k}" for k in row if k != "date")
    conn.execute(
        f"""INSERT INTO daily_wellness ({cols}) VALUES ({placeholders})
            ON CONFLICT (date) DO UPDATE SET {updates},
              updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')""",
        row,
    )
    conn.commit()
    return True


def save_strength(conn: sqlite3.Connection, a: dict) -> bool:
    """Upsert one strength session from Garmin's activity summary. True if it's new."""
    activity_id = str(a.get("activityId"))
    new = not conn.execute("SELECT 1 FROM strength_sessions WHERE garmin_activity_id = ?", (activity_id,)).fetchone()
    zones = [a.get(f"hrTimeInZone_{i}") or 0 for i in range(1, 6)]
    row = {
        "garmin_activity_id": activity_id,
        "name": a.get("activityName"),
        "start_local": (a.get("startTimeLocal") or "").replace(" ", "T"),
        "duration_s": a.get("duration"),
        "avg_hr": a.get("averageHR"),
        "max_hr": a.get("maxHR"),
        "calories": a.get("calories"),
        "training_load": a.get("activityTrainingLoad"),
        "aerobic_te": a.get("aerobicTrainingEffect"),
        "anaerobic_te": a.get("anaerobicTrainingEffect"),
        "hr_zones_s": json.dumps(zones),
        "raw_json": json.dumps(a),
    }
    cols = ", ".join(row)
    updates = ", ".join(f"{k} = excluded.{k}" for k in row if k != "garmin_activity_id")
    conn.execute(
        f"""INSERT INTO strength_sessions ({cols}) VALUES ({", ".join(f":{k}" for k in row)})
            ON CONFLICT (garmin_activity_id) DO UPDATE SET {updates},
              updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')""",
        row,
    )
    conn.commit()
    return new
