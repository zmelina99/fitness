"""The single entry point for saving activities, whatever their source.

De-duplication rules (in order):
1. Same FIT file content (sha256): skip.
2. Same Garmin activity id: skip.
3. Same sport starting within 60 s of an existing activity: the same run arriving by
   the other route. Merge: keep one record and attach the missing identifiers.
"""

from __future__ import annotations

import hashlib
import sqlite3
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Literal

from .fit_parser import ParsedActivity, extract_fit, parse_fit

Source = Literal["garmin_sync", "fit_upload"]
SAME_ACTIVITY_WINDOW = timedelta(seconds=60)


@dataclass
class ImportResult:
    activity_id: int
    created: bool
    reason: str  # "new", "duplicate_file", "duplicate_garmin_id", "merged"


def _iso(dt) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def save_fit(
    conn: sqlite3.Connection,
    data: bytes,
    source: Source,
    *,
    garmin_activity_id: str | None = None,
    name: str | None = None,
    archive_dir: Path | None = None,
) -> ImportResult:
    fit = extract_fit(data)
    sha = hashlib.sha256(fit).hexdigest()

    row = conn.execute("SELECT id FROM activities WHERE fit_sha256 = ?", (sha,)).fetchone()
    if row:
        if garmin_activity_id:
            conn.execute(
                "UPDATE activities SET garmin_activity_id = COALESCE(garmin_activity_id, ?) WHERE id = ?",
                (garmin_activity_id, row["id"]),
            )
            conn.commit()
        return ImportResult(row["id"], False, "duplicate_file")

    if garmin_activity_id:
        row = conn.execute(
            "SELECT id FROM activities WHERE garmin_activity_id = ?", (garmin_activity_id,)
        ).fetchone()
        if row:
            return ImportResult(row["id"], False, "duplicate_garmin_id")

    parsed = parse_fit(fit)

    match = conn.execute(
        """SELECT id FROM activities
           WHERE sport = ? AND start_time BETWEEN ? AND ?
           ORDER BY ABS(julianday(start_time) - julianday(?)) LIMIT 1""",
        (
            parsed.sport,
            _iso(parsed.start_time - SAME_ACTIVITY_WINDOW),
            _iso(parsed.start_time + SAME_ACTIVITY_WINDOW),
            _iso(parsed.start_time),
        ),
    ).fetchone()
    if match:
        conn.execute(
            """UPDATE activities SET
                 garmin_activity_id = COALESCE(garmin_activity_id, ?),
                 fit_sha256 = COALESCE(fit_sha256, ?),
                 name = COALESCE(name, ?),
                 updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
               WHERE id = ?""",
            (garmin_activity_id, sha, name, match["id"]),
        )
        conn.commit()
        return ImportResult(match["id"], False, "merged")

    activity_id = _insert(conn, parsed, source, garmin_activity_id, sha, name)
    if archive_dir is not None:
        (archive_dir / f"{parsed.start_time:%Y-%m-%d_%H%M%S}_{parsed.sport}_{sha[:8]}.fit").write_bytes(fit)
    return ImportResult(activity_id, True, "new")


def _insert(
    conn: sqlite3.Connection,
    a: ParsedActivity,
    source: Source,
    garmin_activity_id: str | None,
    sha: str,
    name: str | None,
) -> int:
    with conn:
        cur = conn.execute(
            """INSERT INTO activities (source, garmin_activity_id, fit_sha256, name, sport, sub_sport,
                 start_time, elapsed_s, moving_s, distance_m, avg_hr, max_hr, avg_speed_mps,
                 avg_cadence_spm, ascent_m, calories)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                source, garmin_activity_id, sha, name, a.sport, a.sub_sport, _iso(a.start_time),
                a.elapsed_s, a.moving_s, a.distance_m, a.avg_hr, a.max_hr, a.avg_speed_mps,
                a.avg_cadence_spm, a.ascent_m, a.calories,
            ),
        )
        activity_id = cur.lastrowid
        conn.executemany(
            "INSERT INTO activity_laps VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (activity_id, i, _iso(l.start_time) if l.start_time else None, l.elapsed_s,
                 l.moving_s, l.distance_m, l.avg_hr, l.max_hr, l.avg_speed_mps)
                for i, l in enumerate(a.laps)
            ],
        )
        conn.executemany(
            "INSERT INTO activity_samples VALUES (?, ?, ?, ?, ?, ?, ?)",
            [
                (activity_id, s.t_s, s.hr, s.speed_mps, s.distance_m, s.cadence_spm, s.altitude_m)
                for s in a.samples
            ],
        )
    return activity_id
