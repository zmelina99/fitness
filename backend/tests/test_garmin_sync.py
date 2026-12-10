"""Garmin sync against a fake client: no network, no real account."""

import json
from datetime import date, datetime, timezone

import pytest

from fitness import garmin_sync
from fitness.config import Paths
from fitness.db import connect

from .fitgen import make_run, zipped


class FakeGarmin:
    class ActivityDownloadFormat:
        ORIGINAL = "original"

    def __init__(self, broken_endpoints=()):
        self.broken = set(broken_endpoints)
        self.downloads = 0

    def get_activities_by_date(self, start, end):
        return [
            {"activityId": 111, "activityName": "Easy run", "activityType": {"typeKey": "running"}},
            {"activityId": 222, "activityName": "Gym", "activityType": {"typeKey": "strength_training"},
             "startTimeLocal": "2026-12-08 19:00:00", "duration": 3600.0, "averageHR": 112, "maxHR": 150,
             "calories": 350, "activityTrainingLoad": 21.8, "aerobicTrainingEffect": 1.0, "anaerobicTrainingEffect": 0.8,
             "hrTimeInZone_1": 600.0, "hrTimeInZone_2": 300.0, "hrTimeInZone_3": 60.0},
        ]

    def download_activity(self, activity_id, dl_fmt=None):
        self.downloads += 1
        return zipped(make_run(start=datetime(2026, 12, 8, 7, 0, tzinfo=timezone.utc)))

    def get_stats(self, d):
        if "stats" in self.broken:
            raise RuntimeError("500 from Garmin")
        return {"restingHeartRate": 58, "bodyBatteryHighestValue": 81, "bodyBatteryLowestValue": 22,
                "averageStressLevel": 31, "totalSteps": 9000}

    def get_sleep_data(self, d):
        return {"dailySleepDTO": {"sleepTimeSeconds": 27000, "deepSleepSeconds": 5400, "lightSleepSeconds": 14400,
                                  "remSleepSeconds": 6000, "awakeSleepSeconds": 1200,
                                  "sleepScores": {"overall": {"value": 79}}}}

    def get_hrv_data(self, d):
        return {"hrvSummary": {"lastNightAvg": 52, "weeklyAvg": 55, "status": "BALANCED"}}

    def get_training_readiness(self, d):
        return [{"score": 64, "level": "MODERATE"}]


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(garmin_sync, "REQUEST_PAUSE_S", 0)
    monkeypatch.setattr(garmin_sync, "Garmin", FakeGarmin)
    paths = Paths(tmp_path)
    paths.fit_archive.mkdir()
    return connect(paths.db), paths, monkeypatch


def test_sync_imports_cardio_strength_summary_and_recovery(env):
    conn, paths, mp = env
    fake = FakeGarmin()
    mp.setattr(garmin_sync, "_client", lambda p: fake)

    run = garmin_sync.sync(conn, paths, today=date(2026, 12, 9))

    assert run.activities_added == 2 and run.days_updated == 4 and not run.errors
    assert fake.downloads == 1  # strength comes from the summary, no FIT download
    gym = conn.execute("SELECT * FROM strength_sessions").fetchone()
    assert (gym["garmin_activity_id"], gym["start_local"], gym["training_load"]) == ("222", "2026-12-08T19:00:00", 21.8)
    assert json.loads(gym["hr_zones_s"]) == [600.0, 300.0, 60.0, 0, 0]
    act = conn.execute("SELECT * FROM activities").fetchone()
    assert (act["garmin_activity_id"], act["name"], act["source"]) == ("111", "Easy run", "garmin_sync")
    day = conn.execute("SELECT * FROM daily_wellness WHERE date = '2026-12-09'").fetchone()
    assert (day["resting_hr"], day["hrv_last_night_ms"], day["hrv_status"], day["sleep_s"],
            day["sleep_score"], day["body_battery_high"], day["training_readiness"]) == (58, 52, "BALANCED", 27000, 79, 81, 64)
    assert json.loads(day["raw_json"])["hrv"]["hrvSummary"]["weeklyAvg"] == 55
    assert conn.execute("SELECT status FROM sync_runs").fetchone()["status"] == "ok"


def test_second_sync_does_not_redownload(env):
    conn, paths, mp = env
    fake = FakeGarmin()
    mp.setattr(garmin_sync, "_client", lambda p: fake)
    garmin_sync.sync(conn, paths, today=date(2026, 12, 9))
    run = garmin_sync.sync(conn, paths, today=date(2026, 12, 9))
    assert fake.downloads == 1 and run.activities_added == 0
    assert conn.execute("SELECT COUNT(*) FROM daily_wellness").fetchone()[0] == 4


def test_one_broken_endpoint_gives_partial_sync_not_a_crash(env):
    conn, paths, mp = env
    mp.setattr(garmin_sync, "_client", lambda p: FakeGarmin(broken_endpoints={"stats"}))
    run = garmin_sync.sync(conn, paths, today=date(2026, 12, 9))
    assert run.activities_added == 2 and run.days_updated == 4
    assert conn.execute("SELECT status FROM sync_runs").fetchone()["status"] == "partial"
    assert any("500 from Garmin" in e for e in run.errors)


def test_not_logged_in_is_recorded_as_failed(env):
    conn, paths, _ = env
    with pytest.raises(garmin_sync.NotLoggedIn):
        garmin_sync.sync(conn, paths)
    row = conn.execute("SELECT status, errors FROM sync_runs").fetchone()
    assert row["status"] == "failed" and "fitness login" in row["errors"]
