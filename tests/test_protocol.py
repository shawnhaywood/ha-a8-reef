"""Checks of the message format, with made-up settings."""

import importlib
from pathlib import Path
import sys
import types

import pytest

ROOT = Path(__file__).parents[1] / "custom_components" / "a8_reef"
package = types.ModuleType("a8")  # skips __init__.py, which needs Home Assistant
package.__path__ = [str(ROOT)]
sys.modules["a8"] = package
protocol = importlib.import_module("a8.protocol")

DAY = [0] * 8 + [10, 20, 40, 60, 80, 80, 60, 40, 20, 10] + [0] * 6
BLUE = [max(1, v) for v in DAY]
SCHEDULE = [DAY, BLUE, DAY, DAY, BLUE, DAY, DAY, DAY]
RAW = "|".join(
    ["on", "1", "35", "30", "80", *["50"] * 8]
    + [",".join(map(str, row)) for row in SCHEDULE]
    + ["41.5", "9,5", "0", "0", "12345678", "0", "-5", "A8PRO6"]
)


def test_read():
    config = protocol.parse_config(RAW)
    assert config.schedule == SCHEDULE
    assert (config.light_id, config.model) == ("12345678", "A8PRO6")
    assert (config.clock, config.clock_minutes) == ("09:05", 545)
    assert config.light_mode == "schedule"
    assert config.utc_offset_hours == -5


def test_save_keeps_other_settings():
    text = protocol.save_command(protocol.parse_config(RAW), SCHEDULE, -5.0)
    parts = protocol.http_query(text).removeprefix("save=").split("x")
    assert len(parts) == 24
    assert parts[:13] == RAW.split("|")[:13]
    assert parts[13] == "y".join(map(str, DAY))
    assert parts[-3:] == ["0", "0", "-5"]


@pytest.mark.parametrize("bad", [[], SCHEDULE[:7], [[101] * 24] * 8, [[0] * 23] * 8])
def test_bad_schedule_refused(bad):
    with pytest.raises(protocol.ProtocolError):
        protocol.validate_schedule(bad)


def test_other_format_refused():
    with pytest.raises(protocol.ProtocolError):
        protocol.parse_config("on|1|2")


def test_moon_changes_only_night_blue():
    assert protocol.with_moon(SCHEDULE, 3, 0) == SCHEDULE
    full = protocol.with_moon(SCHEDULE, 3, 1)
    changed = {
        (c, before, after)
        for c in range(8)
        for before, after in zip(SCHEDULE[c], full[c])
        if before != after
    }
    assert changed == {(1, 1, 3), (4, 1, 3)}


def test_moon_moves_between_the_low_and_the_high_level() -> None:
    """The night blue follows the moon, and never goes below the schedule."""
    night = [protocol.with_moon(SCHEDULE, 4, moon, 2)[1][0] for moon in (0, 0.5, 1)]
    assert night == [2, 3, 4]
    assert protocol.with_moon(SCHEDULE, 4, 0) == SCHEDULE
