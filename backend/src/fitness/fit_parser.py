"""Turn a FIT file into one normalized activity.

Both data routes use this parser: the Garmin sync downloads each activity's original
FIT file, and the manual backup is an uploaded FIT file. Same parser, same records.
"""

from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from garmin_fit_sdk import Decoder, Stream


class FitParseError(ValueError):
    pass


@dataclass
class Lap:
    start_time: datetime | None
    elapsed_s: float | None
    moving_s: float | None
    distance_m: float | None
    avg_hr: int | None
    max_hr: int | None
    avg_speed_mps: float | None


@dataclass
class Sample:
    t_s: int
    hr: int | None
    speed_mps: float | None
    distance_m: float | None
    cadence_spm: float | None
    altitude_m: float | None


@dataclass
class ParsedActivity:
    sport: str
    sub_sport: str | None
    start_time: datetime
    elapsed_s: float | None
    moving_s: float | None
    distance_m: float | None
    avg_hr: int | None
    max_hr: int | None
    avg_speed_mps: float | None
    avg_cadence_spm: float | None
    ascent_m: float | None
    calories: int | None
    laps: list[Lap] = field(default_factory=list)
    samples: list[Sample] = field(default_factory=list)


def extract_fit(data: bytes) -> bytes:
    """Garmin's 'Export Original' and download API return a zip; accept both."""
    if data[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = [n for n in zf.namelist() if n.lower().endswith(".fit")]
            if not names:
                raise FitParseError("Zip file contains no .fit file")
            return zf.read(names[0])
    return data


def _utc(dt: Any) -> datetime | None:
    if not isinstance(dt, datetime):
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _first(m: dict[str, Any], *keys: str) -> Any:
    for k in keys:
        if m.get(k) is not None:
            return m[k]
    return None


def _cadence_spm(raw: float | None, sport: str, fractional: float | None = None) -> float | None:
    """FIT stores running cadence per leg (strides/min); runners think in steps/min."""
    if raw is None:
        return None
    value = raw + (fractional or 0)
    return value * 2 if sport == "running" else value


def parse_fit(data: bytes) -> ParsedActivity:
    data = extract_fit(data)
    stream = Stream.from_byte_array(bytearray(data))
    decoder = Decoder(stream)
    if not decoder.is_fit():
        raise FitParseError("Not a FIT file")
    messages, errors = decoder.read()
    if errors:
        raise FitParseError(f"Could not read FIT file: {errors[0]}")

    sessions = messages.get("session_mesgs") or []
    if not sessions:
        raise FitParseError("FIT file has no activity session (is it an activity file?)")
    # Multisport files (e.g. a duathlon) have several sessions; v1 stores the first and
    # sums the totals. Splitting transitions is a later feature.
    s = sessions[0]
    sport = str(s.get("sport") or "generic")
    start = _utc(s.get("start_time")) or _utc(s.get("timestamp"))
    if start is None:
        raise FitParseError("FIT session has no start time")

    def total(key: str) -> float | None:
        values = [x.get(key) for x in sessions if x.get(key) is not None]
        return float(sum(values)) if values else None

    laps = [
        Lap(
            start_time=_utc(lap.get("start_time")),
            elapsed_s=lap.get("total_elapsed_time"),
            moving_s=lap.get("total_timer_time"),
            distance_m=lap.get("total_distance"),
            avg_hr=lap.get("avg_heart_rate"),
            max_hr=lap.get("max_heart_rate"),
            avg_speed_mps=_first(lap, "enhanced_avg_speed", "avg_speed"),
        )
        for lap in messages.get("lap_mesgs") or []
    ]

    samples: dict[int, Sample] = {}
    for r in messages.get("record_mesgs") or []:
        ts = _utc(r.get("timestamp"))
        if ts is None:
            continue
        t = int((ts - start).total_seconds())
        if t < 0:
            continue
        samples[t] = Sample(
            t_s=t,
            hr=r.get("heart_rate"),
            speed_mps=_first(r, "enhanced_speed", "speed"),
            distance_m=r.get("distance"),
            cadence_spm=_cadence_spm(r.get("cadence"), sport, r.get("fractional_cadence")),
            altitude_m=_first(r, "enhanced_altitude", "altitude"),
        )

    max_hrs = [x["max_heart_rate"] for x in sessions if x.get("max_heart_rate")]
    return ParsedActivity(
        sport=sport,
        sub_sport=s.get("sub_sport"),
        start_time=start,
        elapsed_s=total("total_elapsed_time"),
        moving_s=total("total_timer_time"),
        distance_m=total("total_distance"),
        avg_hr=s.get("avg_heart_rate"),
        max_hr=max(max_hrs) if max_hrs else None,
        avg_speed_mps=_first(s, "enhanced_avg_speed", "avg_speed"),
        avg_cadence_spm=_cadence_spm(
            _first(s, "avg_running_cadence", "avg_cadence"), sport, s.get("avg_fractional_cadence")
        ),
        ascent_m=total("total_ascent"),
        calories=int(total("total_calories")) if total("total_calories") is not None else None,
        laps=laps,
        samples=sorted(samples.values(), key=lambda x: x.t_s),
    )
