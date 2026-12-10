"""Where personal data lives. Never inside the repository (see docs/decisions.md, 004)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Paths:
    root: Path

    @property
    def db(self) -> Path:
        return self.root / "fitness.db"

    @property
    def garmin_tokens(self) -> Path:
        return self.root / "garmin-tokens"

    @property
    def fit_archive(self) -> Path:
        return self.root / "fit"

    @property
    def logs(self) -> Path:
        return self.root / "logs"


def get_paths() -> Paths:
    # Outside ~/Desktop on purpose: macOS blocks scheduled jobs from reading the Desktop.
    root = Path(os.environ.get("FITNESS_DATA_DIR", "~/fitness-data")).expanduser()
    paths = Paths(root)
    for d in (paths.root, paths.fit_archive, paths.logs):
        d.mkdir(parents=True, exist_ok=True)
    paths.root.chmod(0o700)  # health data: readable by this user only
    return paths
