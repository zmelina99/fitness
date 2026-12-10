from datetime import datetime, timedelta, timezone

import pytest

from fitness.db import connect
from fitness.fit_parser import FitParseError, parse_fit
from fitness.importer import save_fit

from .fitgen import make_run, zipped


@pytest.fixture
def conn(tmp_path):
    return connect(tmp_path / "test.db")


def test_parse_run_summary_samples_and_laps():
    a = parse_fit(make_run(minutes=30, pace_s_per_km=420))
    assert a.sport == "running"
    assert a.start_time == datetime(2026, 12, 1, 7, 0, tzinfo=timezone.utc)
    assert a.moving_s == 1800
    assert a.distance_m == pytest.approx(30 * 60 * 1000 / 420, rel=1e-3)
    assert 1000 / a.avg_speed_mps == pytest.approx(420, abs=1)
    assert a.max_hr >= 180  # the symptom: easy pace, HR over 180
    assert a.avg_cadence_spm == 160  # FIT stores strides/min; we store steps/min
    assert len(a.samples) == 1800 and a.samples[0].t_s == 0
    assert len(a.laps) == 6


def test_zip_from_garmin_export_is_accepted():
    assert parse_fit(zipped(make_run())).sport == "running"


def test_garbage_is_rejected():
    with pytest.raises(FitParseError):
        parse_fit(b"definitely not a fit file")


def test_same_file_twice_is_deduplicated(conn, tmp_path):
    fit = make_run()
    first = save_fit(conn, fit, "fit_upload", archive_dir=tmp_path)
    second = save_fit(conn, zipped(fit), "fit_upload")
    assert first.created and not second.created
    assert second.reason == "duplicate_file"
    assert conn.execute("SELECT COUNT(*) FROM activities").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM activity_samples").fetchone()[0] == 1800
    assert len(list(tmp_path.glob("*.fit"))) == 1


def test_manual_upload_then_garmin_sync_merges_into_one_activity(conn):
    """The two routes deliver slightly different files for the same run."""
    start = datetime(2026, 12, 3, 18, 0, tzinfo=timezone.utc)
    manual = save_fit(conn, make_run(start=start, serial=1), "fit_upload")
    synced = save_fit(conn, make_run(start=start + timedelta(seconds=2), serial=2), "garmin_sync", garmin_activity_id="987")
    assert manual.created and synced.reason == "merged"
    row = conn.execute("SELECT COUNT(*) AS n, MAX(garmin_activity_id) AS gid, MAX(source) AS src FROM activities").fetchone()
    assert (row["n"], row["gid"], row["src"]) == (1, "987", "fit_upload")


def test_different_runs_same_day_are_kept(conn):
    a = save_fit(conn, make_run(start=datetime(2026, 12, 4, 7, 0, tzinfo=timezone.utc)), "fit_upload")
    b = save_fit(conn, make_run(start=datetime(2026, 12, 4, 18, 0, tzinfo=timezone.utc)), "fit_upload")
    assert a.created and b.created
