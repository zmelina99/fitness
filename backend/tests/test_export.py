from datetime import date, datetime, timezone

import pytest

from fitness.db import connect
from fitness.export import analyse_samples, export
from fitness.garmin_sync import save_strength
from fitness.importer import save_fit

from .fitgen import make_run


@pytest.fixture
def conn(tmp_path):
    return connect(tmp_path / "test.db")


def test_run_is_summarised_for_the_app(conn):
    save_fit(conn, make_run(minutes=30, pace_s_per_km=420, hr_base=168), "garmin_sync", garmin_activity_id="111")
    out = export(conn, days=14, today=date(2026, 12, 5))
    (run,) = out["activities"]
    assert run["id"] == "111" and run["sport"] == "running"
    assert run["pace_s_km"] == 420 and run["moving_s"] == 1800
    assert len(run["laps"]) == 6 and run["laps"][0]["pace_s_km"] == 420
    assert sum(run["hr_bands"].values()) == 1800
    assert run["pace_at_hr"] is None  # HR never drops into 140–150 in this run
    assert run["drift_pct"] > 0  # HR climbs at a constant pace
    assert run["hr_spikes"] == 0


def test_pace_at_fixed_heart_rate(conn):
    save_fit(conn, make_run(minutes=20, pace_s_per_km=380, hr_base=138), "fit_upload")
    (run,) = export(conn, days=14, today=date(2026, 12, 5))["activities"]
    assert run["id"].startswith("local-")
    assert run["pace_at_hr"]["pace_s_km"] == 380
    assert run["pace_at_hr"]["seconds"] >= 120


def test_strength_load_without_weights(conn):
    """The watch records no exercises for her gym sessions: load comes from HR zones and Garmin's score."""
    a = {"activityId": 5, "activityName": "Strength", "startTimeLocal": "2026-12-04 19:00:00", "duration": 3600.4,
         "averageHR": 110, "maxHR": 151, "calories": 374, "activityTrainingLoad": 21.8,
         "aerobicTrainingEffect": 1.0, "anaerobicTrainingEffect": 0.8,
         "hrTimeInZone_1": 600, "hrTimeInZone_2": 1200, "hrTimeInZone_3": 120}
    assert save_strength(conn, a) and not save_strength(conn, a)  # second call updates, doesn't duplicate
    (s,) = export(conn, days=14, today=date(2026, 12, 5))["strength"]
    assert (s["id"], s["date"], s["start"], s["training_load"], s["duration_s"]) == ("5", "2026-12-04", "19:00", 22, 3600)
    assert s["trimp"] == 10 * 1 + 20 * 2 + 2 * 3


def test_all_activity_types_are_exported(conn):
    save_fit(conn, make_run(start=datetime(2026, 12, 3, 7, 0, tzinfo=timezone.utc), sport="swimming", pace_s_per_km=1500, serial=8), "fit_upload")
    save_fit(conn, make_run(start=datetime(2026, 12, 2, 7, 0, tzinfo=timezone.utc), sport="hiking", pace_s_per_km=700, serial=9), "fit_upload")
    out = export(conn, days=14, today=date(2026, 12, 5))["activities"]
    assert {a["sport"] for a in out} == {"swimming", "hiking"}
    assert next(a for a in out if a["sport"] == "swimming")["pace_s_100m"] == 150


def test_old_activities_and_bikes(conn):
    save_fit(conn, make_run(start=datetime(2026, 10, 1, 7, 0, tzinfo=timezone.utc)), "fit_upload")
    save_fit(conn, make_run(start=datetime(2026, 12, 4, 7, 0, tzinfo=timezone.utc), sport="cycling", pace_s_per_km=150, serial=7), "fit_upload")
    (bike,) = export(conn, days=14, today=date(2026, 12, 5))["activities"]
    assert bike["sport"] == "cycling" and bike["pace_s_km"] is None and bike["speed_kmh"] == 24.0


def _samples(segments):
    """Per-second samples from (seconds, speed m/s, hr) segments."""
    out, t = [], 0
    for secs, speed, hr in segments:
        for _ in range(secs):
            out.append({"t_s": t, "hr": hr, "speed_mps": speed})
            t += 1
    return out


def test_intervals_do_not_count_as_aerobic_efficiency():
    # 30 s fast / 30 s slow reps with HR sitting in 140–150: HR lags, so pace and HR don't match.
    reps = [(30, 3.6, 145), (30, 2.0, 145)] * 10
    assert analyse_samples(_samples(reps), "running")["pace_at_hr"] is None


def test_steady_stretch_after_intervals_counts():
    run = [(30, 3.6, 145), (30, 2.0, 145)] * 5 + [(300, 2.5, 145)]
    eff = analyse_samples(_samples(run), "running")["pace_at_hr"]
    assert eff["pace_s_km"] == 400  # only the steady 2.5 m/s stretch
    assert 200 <= eff["seconds"] <= 300  # the first 90 s of it are skipped while HR settles


def test_bikes_get_no_running_efficiency():
    assert analyse_samples(_samples([(600, 7.0, 145)]), "cycling")["pace_at_hr"] is None

