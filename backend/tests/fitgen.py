"""Generate realistic synthetic FIT activities for tests and the public demo."""

from __future__ import annotations

import io
import math
import zipfile
from datetime import datetime, timedelta, timezone

from garmin_fit_sdk import Encoder, Profile

M = Profile["mesg_num"]


def make_run(
    start: datetime = datetime(2026, 12, 1, 7, 0, tzinfo=timezone.utc),
    minutes: int = 30,
    pace_s_per_km: float = 420,  # 7:00/km
    hr_base: int = 168,
    sport: str = "running",
    serial: int = 3999,
) -> bytes:
    speed = 1000 / pace_s_per_km
    n = minutes * 60
    e = Encoder()
    e.on_mesg(M["FILE_ID"], {"type": "activity", "manufacturer": "garmin", "product": 1, "serial_number": serial, "time_created": start})
    dist = 0.0
    hrs = []
    for i in range(n):
        dist += speed
        # HR drifts upward over the run, the cardiac drift of a low aerobic base
        hr = int(hr_base + 15 * (i / n) + 3 * math.sin(i / 40))
        hrs.append(hr)
        e.on_mesg(M["RECORD"], {
            "timestamp": start + timedelta(seconds=i), "heart_rate": hr, "enhanced_speed": speed,
            "distance": dist, "cadence": 80, "enhanced_altitude": 420.0 + math.sin(i / 300) * 5,
        })
    lap_s = 300
    for li, s0 in enumerate(range(0, n, lap_s)):
        s1 = min(s0 + lap_s, n)
        e.on_mesg(M["LAP"], {
            "timestamp": start + timedelta(seconds=s1), "start_time": start + timedelta(seconds=s0),
            "total_elapsed_time": s1 - s0, "total_timer_time": s1 - s0, "total_distance": speed * (s1 - s0),
            "avg_heart_rate": sum(hrs[s0:s1]) // (s1 - s0), "max_heart_rate": max(hrs[s0:s1]), "enhanced_avg_speed": speed,
        })
    e.on_mesg(M["SESSION"], {
        "timestamp": start + timedelta(seconds=n), "start_time": start, "sport": sport, "sub_sport": "generic",
        "total_elapsed_time": n, "total_timer_time": n, "total_distance": dist,
        "avg_heart_rate": sum(hrs) // n, "max_heart_rate": max(hrs), "enhanced_avg_speed": speed,
        "avg_cadence": 80, "total_ascent": 12, "total_calories": 300,
    })
    return e.close()


def zipped(fit: bytes, name: str = "12345_ACTIVITY.fit") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(name, fit)
    return buf.getvalue()
