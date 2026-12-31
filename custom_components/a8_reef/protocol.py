"""Message format of the A8 reef light, taken from captured MQTT traffic.

Over MQTT, commands go to light/<id>/mob and replies come back on light/<id>/dev.
Over HTTP, the same text is the query of a request to the light itself.
No Home Assistant imports here, so the format can be tested on its own.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
import math

from .const import CHANNELS, NIGHT_BLUE

HOURS = 24
_FIRST = 13  # index of the first channel in the readconfig reply
_LAST = _FIRST + len(CHANNELS)
_FIELDS = 29

Schedule = list[list[int]]


class ProtocolError(ValueError):
    """The message does not have the expected shape."""


@dataclass(frozen=True)
class LightConfig:
    """One readconfig reply. Fields with unknown meaning are kept as received."""

    raw: str
    head: tuple[str, ...]
    schedule: Schedule
    temperature: float | None
    clock: str
    light_id: str
    timer_on: str
    timer_off: str
    utc_offset: str
    model: str

    @property
    def light_mode(self) -> str:
        """Return which levels the light itself says it follows."""
        return {"1": "schedule", "0": "manual"}.get(self.head[1], self.head[1])

    @property
    def utc_offset_hours(self) -> float | None:
        """Return the stored time zone."""
        try:
            return float(self.utc_offset)
        except ValueError:
            return None

    @property
    def clock_minutes(self) -> int | None:
        """Return the light's clock as minutes after midnight."""
        hour, _, minute = self.clock.partition(":")
        if not (hour.isdigit() and minute.isdigit()):
            return None
        return int(hour) * 60 + int(minute)


def validate_schedule(schedule: object) -> Schedule:
    """Return a clean 8 x 24 schedule, or raise."""
    if not isinstance(schedule, list) or len(schedule) != len(CHANNELS):
        raise ProtocolError(f"expected {len(CHANNELS)} channels")
    clean: Schedule = []
    for name, row in zip(CHANNELS, schedule, strict=True):
        if not isinstance(row, list) or len(row) != HOURS:
            raise ProtocolError(f"channel {name}: expected {HOURS} hourly values")
        values = []
        for value in row:
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise ProtocolError(f"channel {name}: {value!r} is not a number")
            if value != int(value) or not 0 <= value <= 100:
                raise ProtocolError(f"channel {name}: {value!r} is not 0-100")
            values.append(int(value))
        clean.append(values)
    return clean


def parse_config(msg: str) -> LightConfig:
    """Parse the msg part of a readconfig reply."""
    parts = msg.split("|")
    if len(parts) != _FIELDS:
        raise ProtocolError(f"expected {_FIELDS} fields, got {len(parts)}")
    try:
        schedule = validate_schedule(
            [[int(v) for v in part.split(",")] for part in parts[_FIRST:_LAST]]
        )
    except ProtocolError:
        raise
    except ValueError as err:
        raise ProtocolError(str(err)) from err
    try:
        # A real light reports 0 in its first reply after a save.
        temperature = float(parts[21]) or None
    except ValueError:
        temperature = None
    hour, _, minute = parts[22].partition(",")
    return LightConfig(
        raw=msg,
        head=tuple(parts[:_FIRST]),
        schedule=schedule,
        temperature=temperature,
        clock=f"{hour.zfill(2)}:{minute.zfill(2)}",
        light_id=parts[25],
        timer_on=parts[23],
        timer_off=parts[24],
        utc_offset=parts[27],
        model=parts[28],
    )


def _message(kind: str, msg: str) -> str:
    return json.dumps({"type": kind, "msg": msg}, separators=(",", ":"))


def http_query(command: str) -> str | None:
    """Return the query that does the same as a command, or None if there is none."""
    data = json.loads(command)
    if data["type"] == "timeZoneSet":
        return None  # the time zone is stored by the save, so this isn't needed
    if data["type"] == "saveconfig":
        return f"save={data['msg']}"
    return data["msg"]


def read_command() -> str:
    """Ask the light for its settings."""
    return _message("readconfig", "read=config")


def save_command(
    config: LightConfig, schedule: Schedule, utc_offset_hours: float
) -> str:
    """Store a schedule and time zone, leaving all other settings as reported.

    The light keeps its time zone from this message, and uses it after a restart.
    """
    rows = ["y".join(map(str, row)) for row in validate_schedule(schedule)]
    # The daily on and off hours; 0 and 0 mean that this extra timer is not used.
    return _message(
        "saveconfig",
        "x".join(
            [
                *config.head,
                *rows,
                config.timer_on,
                config.timer_off,
                f"{utc_offset_hours:g}",
            ]
        ),
    )


def preview_command(hour: int, levels: dict[str, int]) -> str:
    """Show levels straight away without storing them."""
    values = []
    for name in CHANNELS:
        level = levels[name]
        if not 0 <= level <= 100:
            raise ProtocolError(f"channel {name}: {level!r} is not 0-100")
        values.append(f"{name}={level}")
    body = "&".join([str(hour), *values])
    return _message(f"preview{body}", f"preview={body}")


def clock_command(epoch: int) -> str:
    """Set the clock, as seconds since 1970."""
    return _message("clock", f"clock={epoch}")


def timezone_command(utc_offset_hours: float) -> str:
    """Tell the light its time zone, as the phone app does before a restart.

    On a real light this did not change the stored time zone by itself.
    """
    return json.dumps(
        {"type": "timeZoneSet", "timeZone": f"{utc_offset_hours:g}"},
        separators=(",", ":"),
    )


def restart_command() -> str:
    """Restart the light."""
    return _message("noderestart", "node=restart")


def scale(schedule: Schedule, percent: float) -> Schedule:
    """Scale a schedule. A channel that is on stays on at 1% or more."""
    return [
        [0 if v == 0 else max(1, min(100, round(v * percent / 100))) for v in row]
        for row in schedule
    ]


def moon_light(when: datetime) -> float:
    """Return the lit share of the moon, 0 to 1. The card uses the same formula."""
    month = 29.530588853
    known_new = datetime(2000, 1, 6, 18, 14, tzinfo=timezone.utc)
    age = (when - known_new).total_seconds() / 86400 % month
    return (1 - math.cos(2 * math.pi * age / month)) / 2


def night_hours(schedule: Schedule) -> list[int]:
    """Return the hours with nothing on but dim blue."""
    blue = [CHANNELS.index("b"), CHANNELS.index("b2")]
    return [
        h
        for h in range(HOURS)
        if any(schedule[c][h] for c in blue)
        and all(row[h] <= (NIGHT_BLUE if c in blue else 0) for c, row in enumerate(schedule))
    ]


def with_moon(schedule: Schedule, most: int, light: float, least: int = 0) -> Schedule:
    """Move the night blue with the moon from least to most.

    It never goes below the schedule's own level, which is also the default for least.
    """
    result = [list(row) for row in schedule]
    for c in (CHANNELS.index("b"), CHANNELS.index("b2")):
        for h in night_hours(schedule):
            if own := schedule[c][h]:
                low = max(own, least)
                result[c][h] = low + int(max(0, most - low) * light + 0.5)
    return result


def levels_at(schedule: Schedule, minute_of_day: float) -> dict[str, int]:
    """Estimate the levels at a time of day.

    Assumes a straight line between hourly points, which is not confirmed.
    """
    position = (minute_of_day / 60) % HOURS
    hour = int(position)
    part = position - hour
    return {
        name: round(row[hour] + (row[(hour + 1) % HOURS] - row[hour]) * part)
        for name, row in zip(CHANNELS, schedule, strict=True)
    }
