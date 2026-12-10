"""Personal fitness data: Garmin sync, FIT import, local SQLite store."""


def main() -> None:
    import sys

    from .cli import main as cli_main

    sys.exit(cli_main())
