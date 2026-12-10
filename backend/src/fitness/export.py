"""Compact JSON of recent activities, strength sessions and recovery, for the phone app (docs/decisions.md, 009).

The app lives on claude.ai and can't read this machine, so a scheduled Claude task runs
`fitness export` and copies the result into the app's database. Everything the app
charts is computed here, from the per-second samples, so the app only stores summaries.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import date, datetime, timedelta

# Aerobic efficiency = average pace while HR sits in this band. A fixed band makes runs
# comparable over months: the same HR at a faster pace means a bigger aerobic base.
EFFICIENCY_HR = (140, 150)
MIN_EFFICIENCY_S = 120          # need at least 2 minutes in the band to report a pace
STEADY_S, STEADY_TOLERANCE = 90, 0.10  # count a second only after 90 s within ±10% of the same pace
RUNNING_MIN_SPEED = 1.5         # m/s (11:07/km): below this it's a walk break
DRIFT_MIN_S = 20 * 60           # heart-rate drift only means something on 20+ minute efforts
SPIKE_BPM, SPIKE_WINDOW_S = 25, 10  # an HR jump this big at steady pace suggests wrist-sensor cadence lock
TRIMP_WEIGHTS = (1, 2, 3, 4, 5)  # Edwards TRIMP: minutes in HR zone i count i times


def _local(utc_iso: str) -> datetime:
    return datetime.fromisoformat(utc_iso.replace("Z", "+00:00")).astimezone()


def _pace(mps: float | None) -> int | None:
    return round(1000 / mps) if mps and mps > 0 else None


def _r(x: float | None, nd: int = 0):
    return None if x is None else round(x, nd) if nd else round(x)


def steady(moving: list[tuple[int, int, float]]) -> list[tuple[int, int, float]]:
    """Seconds where the pace has held steady for the previous STEADY_S seconds.

    Heart rate lags pace by a minute or more, so in intervals the HR is still in the band
    while the pace is already fast (or slow). Only steady stretches tie HR to pace.
    """
    speed = {t: v for t, _, v in moving}
    out = []
    for t, h, v in moving:
        window = [speed.get(t - k) for k in range(STEADY_S + 1)]
        if None in window:  # a pause, a walk break or the start of the run
            continue
        mid = sorted(window)[len(window) // 2]
        if all(abs(x - mid) <= STEADY_TOLERANCE * mid for x in window):
            out.append((t, h, v))
    return out


def analyse_samples(samples: list[sqlite3.Row], sport: str) -> dict:
    """HR bands, pace at the efficiency HR, heart-rate drift and suspicious HR spikes."""
    out: dict = {"hr_bands": {}, "pace_at_hr": None, "drift_pct": None, "hr_spikes": 0}
    hr = [(s["t_s"], s["hr"], s["speed_mps"]) for s in samples if s["hr"]]
    if not hr:
        return out

    bands: dict[str, int] = {}
    for _, h, _ in hr:
        k = str(h // 10 * 10)
        bands[k] = bands.get(k, 0) + 1
    out["hr_bands"] = dict(sorted(bands.items()))

    moving = [(t, h, v) for t, h, v in hr if v and v >= (RUNNING_MIN_SPEED if sport == "running" else 0.5)]
    lo, hi = EFFICIENCY_HR
    band = [v for t, h, v in steady(moving) if lo <= h <= hi] if sport == "running" else []
    if len(band) >= MIN_EFFICIENCY_S:
        out["pace_at_hr"] = {"lo": lo, "hi": hi, "pace_s_km": _pace(sum(band) / len(band)), "seconds": len(band)}

    # Drift (Pa:HR decoupling): speed per heartbeat, first half vs second half.
    if len(moving) >= DRIFT_MIN_S:
        half = len(moving) // 2
        ef = lambda xs: sum(v for _, _, v in xs) / sum(h for _, h, _ in xs)
        e1, e2 = ef(moving[:half]), ef(moving[half:])
        out["drift_pct"] = _r((e1 - e2) / e1 * 100, 1)

    by_t = {t: (h, v) for t, h, v in hr}
    for t, h, v in hr:
        later = by_t.get(t + SPIKE_WINDOW_S)
        if later and v and later[1] and later[0] - h >= SPIKE_BPM and abs(later[1] - v) / v < 0.1:
            out["hr_spikes"] += 1
            for k in range(t, t + SPIKE_WINDOW_S * 3):  # count one spike once, not every second of it
                by_t.pop(k, None)
    return out


def export_activity(conn: sqlite3.Connection, a: sqlite3.Row) -> dict:
    start = _local(a["start_time"])
    laps = conn.execute(
        "SELECT distance_m, moving_s, avg_hr, max_hr, avg_speed_mps FROM activity_laps WHERE activity_id = ? ORDER BY lap_index",
        (a["id"],),
    ).fetchall()
    samples = conn.execute(
        "SELECT t_s, hr, speed_mps FROM activity_samples WHERE activity_id = ? ORDER BY t_s", (a["id"],)
    ).fetchall()
    running = a["sport"] == "running"
    return {
        "id": a["garmin_activity_id"] or f"local-{a['id']}",
        "date": start.date().isoformat(),
        "start": start.strftime("%H:%M"),
        "sport": a["sport"],
        "sub_sport": a["sub_sport"],
        "name": a["name"],
        "distance_m": _r(a["distance_m"]),
        "moving_s": _r(a["moving_s"]),
        "avg_hr": a["avg_hr"],
        "max_hr": a["max_hr"],
        "pace_s_km": _pace(a["avg_speed_mps"]) if running else None,
        "speed_kmh": _r(a["avg_speed_mps"] * 3.6, 1) if a["avg_speed_mps"] and not running else None,
        "pace_s_100m": _r(100 / a["avg_speed_mps"]) if a["sport"] == "swimming" and a["avg_speed_mps"] else None,
        "cadence_spm": _r(a["avg_cadence_spm"]),
        "ascent_m": _r(a["ascent_m"]),
        "laps": [
            {"distance_m": _r(l["distance_m"]), "moving_s": _r(l["moving_s"]), "avg_hr": l["avg_hr"], "max_hr": l["max_hr"],
             "pace_s_km": _pace(l["avg_speed_mps"]) if running else None}
            for l in laps[:40]
        ],
        **analyse_samples(samples, a["sport"]),
        "source": a["source"],
    }


def export_strength(r: sqlite3.Row) -> dict:
    zones = json.loads(r["hr_zones_s"] or "[0,0,0,0,0]")
    start = datetime.fromisoformat(r["start_local"])
    return {
        "id": r["garmin_activity_id"],
        "date": start.date().isoformat(),
        "start": start.strftime("%H:%M"),
        "name": r["name"],
        "duration_s": _r(r["duration_s"]),
        "avg_hr": r["avg_hr"],
        "max_hr": r["max_hr"],
        "calories": r["calories"],
        "training_load": _r(r["training_load"]),
        "aerobic_te": _r(r["aerobic_te"], 1),
        "anaerobic_te": _r(r["anaerobic_te"], 1),
        "hr_zones_s": [_r(z) for z in zones],
        "trimp": _r(sum(w * z / 60 for w, z in zip(TRIMP_WEIGHTS, zones))),
    }


def export(conn: sqlite3.Connection, days: int = 14, today: date | None = None) -> dict:
    today = today or date.today()
    since = today - timedelta(days=days)
    # start_time is UTC; widen by a day and filter on the local date.
    rows = conn.execute(
        "SELECT * FROM activities WHERE start_time >= ? ORDER BY start_time",
        ((since - timedelta(days=1)).isoformat(),),
    ).fetchall()
    activities = [a for a in (export_activity(conn, r) for r in rows) if a["date"] >= since.isoformat()]
    strength = [
        export_strength(r)
        for r in conn.execute("SELECT * FROM strength_sessions WHERE start_local >= ? ORDER BY start_local", (since.isoformat(),))
    ]

    wellness = [
        {k: d[k] for k in d.keys() if k not in ("raw_json", "updated_at")}
        for d in conn.execute("SELECT * FROM daily_wellness WHERE date >= ? ORDER BY date", (since.isoformat(),))
    ]
    last = conn.execute("SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1").fetchone()
    sync = None
    if last:
        sync = {"kind": last["kind"], "at": last["finished_at"] or last["started_at"], "status": last["status"],
                "errors": json.loads(last["errors"] or "[]")[:5]}
    return {"generated": datetime.now().astimezone().isoformat(timespec="seconds"), "activities": activities,
            "strength": strength, "wellness": wellness, "sync": sync}

