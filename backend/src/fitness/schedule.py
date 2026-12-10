"""Daily automatic sync with macOS launchd.

macOS blocks background jobs from reading ~/Desktop, where this repo lives. So the
scheduled job runs an installed copy of the tool (`uv tool install`, in ~/.local)
and writes to the data folder (~/fitness-data), never touching the Desktop.
"""

from __future__ import annotations

import os
import plistlib
import shutil
import subprocess
from pathlib import Path

from .config import Paths

LABEL = "local.fitness.sync"
PLIST = Path("~/Library/LaunchAgents").expanduser() / f"{LABEL}.plist"
SYNC_HOURS = (10, 21)  # morning: last night's sleep and HRV; evening: the day's runs


class ScheduleError(RuntimeError):
    pass


def _installed_binary() -> str:
    exe = shutil.which("fitness", path=str(Path("~/.local/bin").expanduser())) or shutil.which("fitness")
    if not exe or "/Desktop/" in os.path.realpath(exe):
        raise ScheduleError(
            "The scheduled job needs an installed copy outside ~/Desktop. Run:\n"
            "  uv tool install --reinstall ~/Desktop/fitness/backend\n"
            "then try again."
        )
    return exe


def install(paths: Paths) -> str:
    exe = _installed_binary()
    plist = {
        "Label": LABEL,
        "ProgramArguments": [exe, "sync"],
        "StartCalendarInterval": [{"Hour": h, "Minute": 0} for h in SYNC_HOURS],
        "EnvironmentVariables": {"FITNESS_DATA_DIR": str(paths.root)},
        "StandardOutPath": str(paths.logs / "sync.out.log"),
        "StandardErrorPath": str(paths.logs / "sync.err.log"),
    }
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    uninstall(quiet=True)
    PLIST.write_bytes(plistlib.dumps(plist))
    subprocess.run(["launchctl", "bootstrap", f"gui/{os.getuid()}", str(PLIST)], check=True)
    return f"Daily sync scheduled at {', '.join(f'{h}:00' for h in SYNC_HOURS)} (runs {exe})."


def uninstall(quiet: bool = False) -> str:
    if PLIST.exists():
        subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}", str(PLIST)], capture_output=True)
        PLIST.unlink()
        return "Daily sync removed."
    if not quiet:
        return "No daily sync was scheduled."
    return ""
