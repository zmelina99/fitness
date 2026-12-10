"""SQLite schema. One file, no server (see docs/decisions.md, 002)."""

from __future__ import annotations

import sqlite3
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS activities (
    id                  INTEGER PRIMARY KEY,
    source              TEXT NOT NULL CHECK (source IN ('garmin_sync', 'fit_upload')),
    garmin_activity_id  TEXT UNIQUE,
    fit_sha256          TEXT UNIQUE,
    name                TEXT,
    sport               TEXT NOT NULL,          -- running, cycling, swimming, ...
    sub_sport           TEXT,                   -- trail, treadmill, ...
    start_time          TEXT NOT NULL,          -- ISO 8601, UTC
    elapsed_s           REAL,                   -- wall-clock duration
    moving_s            REAL,                   -- timer duration (excludes pauses)
    distance_m          REAL,
    avg_hr              INTEGER,
    max_hr              INTEGER,
    avg_speed_mps       REAL,
    avg_cadence_spm     REAL,                   -- steps per minute for running
    ascent_m            REAL,
    calories            INTEGER,
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_activities_start ON activities (start_time);

-- Second-by-second data from the FIT file: the basis for HR zones and pace-at-HR charts.
CREATE TABLE IF NOT EXISTS activity_samples (
    activity_id   INTEGER NOT NULL REFERENCES activities (id) ON DELETE CASCADE,
    t_s           INTEGER NOT NULL,             -- seconds since activity start
    hr            INTEGER,
    speed_mps     REAL,
    distance_m    REAL,
    cadence_spm   REAL,
    altitude_m    REAL,
    PRIMARY KEY (activity_id, t_s)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS activity_laps (
    activity_id   INTEGER NOT NULL REFERENCES activities (id) ON DELETE CASCADE,
    lap_index     INTEGER NOT NULL,
    start_time    TEXT,
    elapsed_s     REAL,
    moving_s      REAL,
    distance_m    REAL,
    avg_hr        INTEGER,
    max_hr        INTEGER,
    avg_speed_mps REAL,
    PRIMARY KEY (activity_id, lap_index)
) WITHOUT ROWID;

-- Strength sessions from Garmin. The watch records no exercises or weights for these,
-- so load comes from heart rate and Garmin's own score (docs/decisions.md, 010).
CREATE TABLE IF NOT EXISTS strength_sessions (
    garmin_activity_id  TEXT PRIMARY KEY,
    name                TEXT,
    start_local         TEXT NOT NULL,          -- ISO 8601, local time as Garmin reports it
    duration_s          REAL,
    avg_hr              INTEGER,
    max_hr              INTEGER,
    calories            INTEGER,
    training_load       REAL,                   -- Garmin's EPOC-based load
    aerobic_te          REAL,                   -- training effect, 0-5
    anaerobic_te        REAL,
    hr_zones_s          TEXT,                   -- JSON list: seconds in HR zones 1-5
    raw_json            TEXT,
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- One row per calendar day of recovery metrics from Garmin.
CREATE TABLE IF NOT EXISTS daily_wellness (
    date                 TEXT PRIMARY KEY,      -- YYYY-MM-DD, local
    resting_hr           INTEGER,
    hrv_last_night_ms    REAL,
    hrv_weekly_avg_ms    REAL,
    hrv_status           TEXT,
    sleep_s              INTEGER,
    deep_sleep_s         INTEGER,
    light_sleep_s        INTEGER,
    rem_sleep_s          INTEGER,
    awake_s              INTEGER,
    sleep_score          INTEGER,
    body_battery_high    INTEGER,
    body_battery_low     INTEGER,
    stress_avg           INTEGER,
    training_readiness   INTEGER,
    steps                INTEGER,
    raw_json             TEXT,                  -- full Garmin responses, to re-derive fields later
    updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Every sync or import is recorded, so a silent failure is visible in the app.
CREATE TABLE IF NOT EXISTS sync_runs (
    id                INTEGER PRIMARY KEY,
    kind              TEXT NOT NULL,            -- garmin_sync | fit_upload
    started_at        TEXT NOT NULL,
    finished_at       TEXT,
    status            TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'partial', 'failed')),
    activities_added  INTEGER NOT NULL DEFAULT 0,
    days_updated      INTEGER NOT NULL DEFAULT 0,
    errors            TEXT                      -- JSON list of error messages
);
"""


def connect(path: Path | str) -> sqlite3.Connection:
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.executescript(SCHEMA)
    return conn
