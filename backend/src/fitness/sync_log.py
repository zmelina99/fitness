"""Records every sync/import run so failures are visible, not silent."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class SyncRun:
    def __init__(self, conn: sqlite3.Connection, kind: str):
        self.conn = conn
        self.errors: list[str] = []
        self.activities_added = 0
        self.days_updated = 0
        cur = conn.execute("INSERT INTO sync_runs (kind, started_at) VALUES (?, ?)", (kind, _now()))
        conn.commit()
        self.id = cur.lastrowid

    def error(self, message: str) -> None:
        self.errors.append(message)

    def finish(self, *, failed: bool = False) -> str:
        if failed:
            status = "failed"
        elif self.errors:
            status = "partial"
        else:
            status = "ok"
        self.conn.execute(
            """UPDATE sync_runs SET finished_at = ?, status = ?, activities_added = ?,
                 days_updated = ?, errors = ? WHERE id = ?""",
            (_now(), status, self.activities_added, self.days_updated,
             json.dumps(self.errors) if self.errors else None, self.id),
        )
        self.conn.commit()
        return status
