"""State and control of one light."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from contextlib import suppress
from datetime import date, datetime, timedelta
import itertools
import json
import logging
import random

from homeassistant.components import mqtt
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import protocol
from .const import (
    CHANNELS,
    CLOCK_RETRY_MINUTES,
    CLOCK_TOLERANCE,
    CONF_HOST,
    CONF_LIGHT_ID,
    CONF_NAME,
    DOMAIN,
    FACTORY_SCHEDULE,
    LIVE_END_RESAVE,
    LIVE_END_RESTART,
    LIVE_END_WAIT,
    LIVE_RESEND_SECONDS,
    MANUAL_MINUTES,
    MASTER_MIN,
    MAX_BACKUPS,
    MAX_MINUTES,
    MODE_MANUAL,
    MODE_SCHEDULE,
    OFFLINE_AFTER,
    OPT_KEEP,
    OPT_LIVE,
    OPT_LIVE_END,
    OPT_POWER,
    OPT_SPARE,
    POLL_SECONDS,
    PRESETS,
    READ_TRIES,
    REPLY_TIMEOUT,
    RESTART_TIMEOUT,
    RETRY_SECONDS,
    SEARCH_MINUTES,
    SEARCH_SECONDS,
    SPREAD_SECONDS,
    WATTS,
    WATTS_BASE,
    WATTS_PEAK,
)
from .local import LightUnreachable, async_send

_LOGGER = logging.getLogger(__name__)

type Levels = dict[str, int]


class ReefLight:
    """Talks to one light and keeps what the light itself cannot remember.

    The schedule always lives on the light, so it keeps running without Home
    Assistant. Home Assistant remembers the unscaled schedule and backups.
    """

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        """Set up empty state."""
        self.hass = hass
        self._entry_id = entry.entry_id
        self.light_id: str = entry.data[CONF_LIGHT_ID]
        self.name: str = entry.data[CONF_NAME]
        self.host: str | None = entry.data.get(CONF_HOST)
        self.live_enabled: bool = entry.options.get(OPT_LIVE, False)
        self.spare: bool = entry.options.get(OPT_SPARE, False)
        self.power_sensor: str | None = entry.options.get(OPT_POWER)
        self.live_end: str = entry.options.get(OPT_LIVE_END, LIVE_END_WAIT)

        # Correct the clock, and put the schedule back after a reset, unasked.
        self.keep: bool = entry.options.get(OPT_KEEP, False)

        self.config: protocol.LightConfig | None = None
        self.clock_error: int | None = None
        self.was_reset = False
        self.online = False
        self.mode = MODE_SCHEDULE
        self.until: datetime | None = None

        self.base: protocol.Schedule | None = None
        self.written: protocol.Schedule | None = None
        self.master: int = 100
        self.acclimation: dict | None = None
        # Night blue at full moon, or None while moon sync is off.
        self.moon: int | None = None
        # Night blue at new moon, or None for the schedule's own level.
        self.moon_min: int | None = None
        # What was written without the moon. The remembered schedule and the backups
        # only ever get this one, so turning the moon off brings back the original.
        self.plain: protocol.Schedule | None = None
        self._next_step: datetime | None = None
        self.backups: list[dict] = []
        self._live_pending = False

        self._store: Store[dict] = Store(hass, 1, f"{DOMAIN}.{self.light_id}")
        self._listeners: set[CALLBACK_TYPE] = set()
        self._unsubs: list[CALLBACK_TYPE] = []
        self._cancel_reread: CALLBACK_TYPE | None = None
        self._waiters: dict[str, asyncio.Future[None]] = {}
        # The light's small web server gets one request at a time.
        self._http_lock = asyncio.Lock()
        self._wrong_light = False
        self._read_lock = asyncio.Lock()
        self._write_lock = asyncio.Lock()
        self._live_task: asyncio.Task[None] | None = None
        self._live_levels: Levels | None = None
        self._recovering = False
        self._saving = False
        self._outside_changes = 0
        self._clock_lock = asyncio.Lock()
        self._next_repair: datetime | None = None
        self.misses = 0  # checks without an answer since the last answer
        self.last_answer: datetime | None = None
        self._missing_since: datetime | None = None
        self._checking = False
        self._cancel_retry: CALLBACK_TYPE | None = None

    # ---- life cycle ----

    async def async_start(self) -> None:
        """Load remembered state and start listening."""
        if data := await self._store.async_load():
            self.base = data.get("base")
            self.written = data.get("written")
            self.master = data.get("master", 100)
            self.acclimation = data.get("acclimation")
            self.moon = data.get("moon")
            self.moon_min = data.get("moon_min")
            self.plain = data.get("plain")
            self.backups = data.get("backups", [])
            self._live_pending = data.get("live_pending", False)
        if not self.host:
            self._unsubs.append(
                await mqtt.async_subscribe(
                    self.hass, f"light/{self.light_id}/dev", self._on_reply
                )
            )
            # Seen here when the phone app's messages pass through the same broker.
            self._unsubs.append(
                await mqtt.async_subscribe(
                    self.hass, f"light/{self.light_id}/mob", self._on_command
                )
            )
        self._unsubs.append(
            async_call_later(self.hass, self._spread(), self._start_polling)
        )
        self._unsubs.append(
            async_track_time_interval(self.hass, self._tick, timedelta(minutes=1))
        )

    def _spread(self) -> int:
        """Give each light its own moment, so they aren't all asked at once."""
        ids = sorted(e.entry_id for e in self.hass.config_entries.async_entries(DOMAIN))
        place = ids.index(self._entry_id) if self._entry_id in ids else 0
        return 1 + place * SPREAD_SECONDS % POLL_SECONDS

    @callback
    def _start_polling(self, _now: datetime) -> None:
        self._unsubs.append(
            async_track_time_interval(
                self.hass, self._poll, timedelta(seconds=POLL_SECONDS)
            )
        )

    async def async_stop(self) -> None:
        """Stop listening, and hand a live override back to the schedule."""
        if self._live_task:
            with suppress(HomeAssistantError):
                await self.async_resume()
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        self._stop_retry()
        if self._cancel_reread:
            self._cancel_reread()
            self._cancel_reread = None

    @callback
    def async_listen(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        """Call listener after every change."""
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    @callback
    def _notify(self) -> None:
        for listener in list(self._listeners):
            listener()

    @callback
    def _save(self) -> None:
        self._store.async_delay_save(self._data, 1)

    def _data(self) -> dict:
        return {
            "base": self.base,
            "written": self.written,
            "master": self.master,
            "acclimation": self.acclimation,
            "moon": self.moon,
            "moon_min": self.moon_min,
            "plain": self.plain,
            "backups": self.backups,
            "live_pending": self._live_pending,
        }

    # ---- messages ----

    async def _publish(self, payload: str, wait: float = REPLY_TIMEOUT) -> None:
        """Send a command."""
        if self.host:
            await self._ask(payload, wait)
        else:
            await mqtt.async_publish(self.hass, f"light/{self.light_id}/mob", payload)

    async def _ask(self, payload: str, wait: float) -> str:
        """Send a command to the light's own address and return the answer."""
        assert self.host is not None
        reading = payload == protocol.read_command()
        async with self._http_lock:
            if self._wrong_light and not reading:
                raise HomeAssistantError(
                    f"{self.name}: a different light answers at {self.host}"
                )
            return await async_send(self.hass, self.host, payload, wait)

    async def _publish_live(self, payload: str) -> bool:
        """Send temporary levels. One that gets lost doesn't end the effect."""
        try:
            await self._publish(payload, LIVE_RESEND_SECONDS)
        except LightUnreachable:
            return False
        return True

    async def _restart(self) -> None:
        # The light may restart before it answers.
        with suppress(LightUnreachable):
            await self._publish(protocol.restart_command())

    def _read_http(self, answer: str) -> bool:
        """Take in settings, unless another light has this address."""
        try:
            config = protocol.parse_config(answer)
        except protocol.ProtocolError as err:
            _LOGGER.warning("%s: settings not understood: %s", self.name, err)
            return False
        if config.light_id != self.light_id:
            if not self._wrong_light:
                _LOGGER.error(
                    "%s: light %s answers at %s instead of %s; nothing will be sent",
                    self.name,
                    config.light_id,
                    self.host,
                    self.light_id,
                )
            self._wrong_light = True
            return False
        self._wrong_light = False
        self._accept(config)
        return True

    @callback
    def _on_reply(self, message: mqtt.ReceiveMessage) -> None:
        try:
            data = json.loads(message.payload)
            kind, msg = data["type"], data.get("msg", "")
        except (ValueError, KeyError, TypeError, AttributeError):
            _LOGGER.debug("%s: ignored a reply that is not JSON", self.name)
            return
        if kind == "readconfig":
            try:
                config = protocol.parse_config(msg)
            except (protocol.ProtocolError, AttributeError) as err:
                _LOGGER.warning("%s: settings not understood: %s", self.name, err)
                return
            self._accept(config)
        elif kind == "online":
            self._reread_soon()
        if (waiter := self._waiters.get(kind)) and not waiter.done():
            waiter.set_result(None)

    @callback
    def _on_command(self, message: mqtt.ReceiveMessage) -> None:
        """Notice when the phone app saves a schedule."""
        if self._saving:
            return
        try:
            kind = json.loads(message.payload)["type"]
        except (ValueError, KeyError, TypeError):
            return
        if kind == "saveconfig":
            self._reread_soon()

    @callback
    def _reread_soon(self) -> None:
        if self._cancel_reread:
            self._cancel_reread()

        async def reread(_now: datetime) -> None:
            self._cancel_reread = None
            await self.async_refresh()

        self._cancel_reread = async_call_later(self.hass, 4, reread)

    @callback
    def _accept(self, config: protocol.LightConfig) -> None:
        """Take in what the light says it has stored."""
        self.config = config
        self.online = True
        self.last_answer = dt_util.utcnow()
        self.misses = 0
        self._missing_since = None
        self.clock_error = self._clock_error(config)
        if self._saving:
            return  # the write in progress checks the result itself
        self.was_reset = (
            self.written not in (None, FACTORY_SCHEDULE)
            and config.schedule == FACTORY_SCHEDULE
        )
        if config.schedule != self.written and not self.was_reset:
            # First contact, or changed by the phone app: that is the new 100%.
            reason = "First read" if self.base is None else "Changed outside HA"
            # The app sends back the moonlit hours it read, so take the moon out of those.
            plain = self._without_moon(config.schedule)
            self._backup(plain, reason)
            self._outside_changes += 1
            self.base = plain
            self.plain = plain
            self.written = config.schedule
            self.master = 100
            self.acclimation = None
            self._save()
        self._notify()

    def _without_moon(self, schedule: protocol.Schedule) -> protocol.Schedule:
        """Return a schedule read from the light with its moonlit hours as they were."""
        if not self.plain or not self.written:
            return schedule
        return [
            [own if now == lit else now for now, lit, own in zip(*rows, strict=True)]
            for rows in zip(schedule, self.written, self.plain, strict=True)
        ]

    def _backup(self, schedule: protocol.Schedule, reason: str) -> None:
        if self.backups and self.backups[-1]["schedule"] == schedule:
            return
        self.backups.append(self._new_backup(schedule, reason))
        self._trim_backups()

    @staticmethod
    def _new_backup(schedule: protocol.Schedule, reason: str) -> dict:
        return {
            "time": dt_util.now().isoformat(timespec="milliseconds"),
            "reason": reason,
            "schedule": schedule,
        }

    def _trim_backups(self) -> None:
        """Drop the oldest ones, but never the original or one with a name."""
        plain = [b for b in self.backups[1:] if not b.get("name")]
        for old in plain[: max(0, len(plain) + 1 - MAX_BACKUPS)]:
            self.backups = [b for b in self.backups if b is not old]

    async def _request(
        self, payload: str, reply: str, wait: float = REPLY_TIMEOUT
    ) -> bool:
        """Send a command and wait for the reply of that type."""
        if self.host:
            try:
                answer = await self._ask(payload, wait)
            except LightUnreachable:
                return False
            return reply != "readconfig" or self._read_http(answer)
        waiter = self.hass.loop.create_future()
        self._waiters[reply] = waiter
        try:
            await self._publish(payload)
            async with asyncio.timeout(wait):
                await waiter
        except TimeoutError:
            return False
        finally:
            self._waiters.pop(reply, None)
        return True

    async def async_refresh(self) -> bool:
        """Read the settings from the light."""
        async with self._read_lock:
            try:
                # Try twice: a message can be lost while Home Assistant or the
                # light is still subscribing.
                answered = False
                for number, wait in enumerate(READ_TRIES):
                    if number:
                        await asyncio.sleep(1)
                    if answered := await self._request(
                        protocol.read_command(), "readconfig", wait
                    ):
                        break
            except HomeAssistantError:
                answered = False  # the broker itself is unreachable
        self._stop_retry()
        if not answered:
            self._missed()
        if answered and self._live_pending and not self._live_task:
            await self._recover()
        return answered

    @callback
    def _missed(self) -> None:
        """Count a check without an answer, and look again soon."""
        now = dt_util.utcnow()
        self.misses += 1
        self._missing_since = self._missing_since or now
        gone = (now - self._missing_since).total_seconds()
        # Someone pressing Read again must not use up the three checks at once.
        lost = self.misses >= OFFLINE_AFTER and gone >= RETRY_SECONDS * 2 - 1
        if lost or self._wrong_light:
            self.online = False
        self._notify()
        if self._unsubs and gone < SEARCH_MINUTES * 60:  # not while shutting down
            self._cancel_retry = async_call_later(
                self.hass, RETRY_SECONDS if self.online else SEARCH_SECONDS, self._retry
            )

    async def async_reach(self) -> bool:
        """Return whether the light answered in the last half minute, or does now."""
        fresh = self.last_answer and dt_util.utcnow() - self.last_answer < timedelta(
            seconds=30
        )
        return bool(
            (self.online and not self.misses and fresh) or await self.async_refresh()
        )

    async def _recover(self) -> None:
        """Finish an override that a Home Assistant restart cut short."""
        if self._recovering:
            return
        self._recovering = True
        try:
            await self._end_live()
        finally:
            self._recovering = False

    async def _poll(self, _now: datetime) -> None:
        if self._checking:
            return
        self._checking = True
        try:
            if await self.async_refresh():
                await self._keep_correct()
        finally:
            self._checking = False

    async def _retry(self, now: datetime) -> None:
        self._cancel_retry = None
        await self._poll(now)

    @callback
    def _stop_retry(self) -> None:
        if self._cancel_retry:
            self._cancel_retry()
            self._cancel_retry = None

    async def _keep_correct(self) -> None:
        """Repair the clock or a lost schedule, at most once an hour."""
        wrong_clock = abs(self.clock_error or 0) > CLOCK_TOLERANCE
        if (
            not self.keep
            or self.mode != MODE_SCHEDULE
            or not (wrong_clock or self.was_reset)
            or (self._next_repair and dt_util.utcnow() < self._next_repair)
            or self._clock_lock.locked()
        ):
            return
        self._next_repair = dt_util.utcnow() + timedelta(minutes=CLOCK_RETRY_MINUTES)
        try:
            if self.was_reset:
                _LOGGER.warning("%s lost its schedule; putting it back", self.name)
                await self.async_reapply()
            if wrong_clock:
                _LOGGER.warning(
                    "%s: clock is off by %s minutes; correcting it",
                    self.name,
                    self.clock_error,
                )
                await self.async_fix_clock()
        except HomeAssistantError as err:
            _LOGGER.warning("%s: repair failed: %s", self.name, err)

    # ---- clock ----

    @staticmethod
    def _clock_error(config: protocol.LightConfig) -> int | None:
        """Return how many minutes the light's clock is ahead of local time."""
        if (shown := config.clock_minutes) is None:
            return None
        now = dt_util.now()
        return (shown - now.hour * 60 - now.minute + 720) % 1440 - 720

    @staticmethod
    def _utc_offset() -> float:
        """Return Home Assistant's current offset from UTC in hours."""
        offset = dt_util.now().utcoffset()
        assert offset is not None
        return offset.total_seconds() / 3600

    async def _store_time_zone(self) -> None:
        """Save the same schedule with the right time zone, and check it."""
        offset = self._utc_offset()
        async with self._write_lock:
            assert self.config is not None
            await self._request(
                protocol.save_command(self.config, self.config.schedule, offset),
                "saveconfig",
            )
            if not await self.async_refresh() or self.config.utc_offset_hours != offset:
                raise HomeAssistantError(
                    f"{self.name} did not store the time zone UTC{offset:+g}"
                )

    def _clock_ok(self) -> bool:
        return self.clock_error is not None and abs(self.clock_error) <= CLOCK_TOLERANCE

    async def _set_clock(self) -> bool:
        await self._request(
            protocol.clock_command(int(dt_util.utcnow().timestamp())), "clock"
        )
        return await self.async_refresh() and self._clock_ok()

    async def async_fix_clock(self) -> None:
        """Set the clock. A wrong time zone also needs a save and a restart."""
        async with self._clock_lock:
            if not await self.async_refresh():
                raise HomeAssistantError(f"{self.name} did not answer")
            assert self.config is not None
            offset = self._utc_offset()
            if self.config.utc_offset_hours == offset:
                if self._clock_ok() or await self._set_clock():
                    return
            else:
                await self._store_time_zone()
            await self._request(protocol.timezone_command(offset), "timeZoneSet")
            await self._restart()
            loop = self.hass.loop
            deadline = loop.time() + RESTART_TIMEOUT
            await asyncio.sleep(5)
            while loop.time() < deadline:
                if await self.async_refresh() and (
                    self._clock_ok() or await self._set_clock()
                ):
                    return
                await asyncio.sleep(5)
            raise HomeAssistantError(
                f"{self.name}: the clock is still wrong after setting it"
            )

    async def _tick(self, _now: datetime) -> None:
        """Follow acclimation and the moon, and refresh the estimated levels."""
        if (
            (self.acclimation or self.moon)
            and self.online
            and self.mode == MODE_SCHEDULE
            and (self._next_step is None or dt_util.utcnow() >= self._next_step)
            and not self.was_reset
            and not self._write_lock.locked()
        ):
            if self.acclimation and self._percent() >= self.master:
                self.acclimation = None
                self._save()
            if self.base and self._target()[1] != self.written:
                self._next_step = dt_util.utcnow() + timedelta(minutes=30)
                try:
                    await self._apply("Acclimation step")
                    self._next_step = None
                except HomeAssistantError as err:
                    _LOGGER.warning("%s: daily step failed: %s", self.name, err)
        self._notify()

    # ---- stored schedule ----

    def acclimation_percent(self) -> int:
        """Return today's acclimation level."""
        if not self.acclimation:
            return 100
        started = date.fromisoformat(self.acclimation["started"])
        elapsed = max(0, (dt_util.now().date() - started).days)
        start = self.acclimation["start_percent"]
        return min(100, round(start + (100 - start) * elapsed / self.acclimation["days"]))

    def _percent(self) -> float:
        return self.master * self.acclimation_percent() / 100

    def moon_light(self) -> float:
        """Return the moon of the night ahead. It changes at noon, not at night."""
        midnight = dt_util.start_of_local_day(dt_util.now() + timedelta(hours=12))
        return protocol.moon_light(midnight)

    def _target(self) -> tuple[protocol.Schedule, protocol.Schedule]:
        """Return what belongs on the light: without the moon, and with it."""
        assert self.base is not None
        plain = protocol.scale(self.base, self._percent())
        if not self.moon:
            return plain, plain
        return plain, protocol.with_moon(
            plain, self.moon, self.moon_light(), self.moon_min or 0
        )

    def moon_level(self) -> int | None:
        """Return the night blue for tonight, or None if no hour counts as night."""
        if not self.base:
            return None
        plain, lit = self._target()
        blue = (CHANNELS.index("b"), CHANNELS.index("b2"))
        return max((lit[c][h] for c in blue for h in protocol.night_hours(plain)), default=None)

    async def _apply(self, reason: str) -> None:
        """Store the scaled schedule on the light, and check that it took."""
        async with self._write_lock:
            # Start from the light's own current settings, never from memory.
            outside = self._outside_changes
            first_base = self.base
            state = (self.master, self.acclimation)
            if not await self.async_refresh() or self.config is None:
                raise HomeAssistantError(f"{self.name} did not answer; nothing sent")
            if self._outside_changes != outside and first_base is not None:
                raise HomeAssistantError(
                    f"{self.name} was changed outside Home Assistant; check it and retry"
                )
            self.master, self.acclimation = state
            assert self.base is not None
            plain, target = self._target()
            before = self.config.schedule
            if before == target:
                self.written = target
                self.plain = plain
                self._save()
                self._notify()
                return
            # A step of the moon alone loses nothing, so it needs no backup.
            if (old := self._without_moon(before)) != plain:
                self._backup(old, f"Before: {reason}")
            self._saving = True
            try:
                saved = await self._request(
                    protocol.save_command(self.config, target, self._utc_offset()), "saveconfig"
                )
                read = await self.async_refresh()
            finally:
                self._saving = False
            if self.config.schedule == target or not self.was_reset:
                self.written = self.config.schedule
                self.plain = plain if self.written == target else self.written
            self.was_reset = self.was_reset and self.config.schedule != target
            self._save()
            self._notify()
            if not read or self.config.schedule != target:
                raise HomeAssistantError(
                    f"{self.name} did not store the new schedule "
                    f"(save {'confirmed' if saved else 'not confirmed'})"
                )

    async def _change(self, reason: str, **changes: object) -> None:
        """Change remembered values and apply them, or put them back."""
        old = {key: getattr(self, key) for key in changes}
        outside = self._outside_changes
        for key, value in changes.items():
            setattr(self, key, value)
        try:
            await self._apply(reason)
        except HomeAssistantError:
            if self._outside_changes == outside:
                for key, value in old.items():
                    setattr(self, key, value)
            self._save()
            self._notify()
            raise

    async def _ready(self) -> None:
        if self.base is None and not await self.async_refresh():
            raise HomeAssistantError(f"{self.name} is not answering")

    async def async_set_schedule(
        self, schedule: object, reason: str, percent: int | None = None
    ) -> None:
        """Replace the 100% schedule, and the master percent if one is given."""
        try:
            clean = protocol.validate_schedule(schedule)
        except protocol.ProtocolError as err:
            raise HomeAssistantError(f"Schedule not valid: {err}") from err
        await self._ready()
        master = {} if percent is None else {"master": percent}
        await self._change(reason, base=clean, **master)

    async def async_reapply(self) -> None:
        """Store the remembered schedule again, for a light that lost it."""
        await self._ready()
        await self._apply("Put back after a reset")

    async def async_set_master(self, percent: int) -> None:
        """Scale the whole stored schedule."""
        await self._ready()
        await self._change(
            f"Master {percent}%", master=max(MASTER_MIN, min(100, int(percent)))
        )

    async def async_acclimate(self, start_percent: int, days: int) -> None:
        """Start dim and rise to the full schedule over some days."""
        await self._ready()
        await self._change(
            "Acclimation start",
            acclimation={
                "started": dt_util.now().date().isoformat(),
                "start_percent": start_percent,
                "days": days,
            },
        )

    async def async_stop_acclimation(self) -> None:
        """Return to the full schedule now."""
        await self._ready()
        await self._change("Acclimation stop", acclimation=None)

    async def async_set_moon(self, most: int | None, least: int | None = None) -> None:
        """Let the night blue follow the moon between these levels, or stop."""
        if most and least and least > most:
            raise HomeAssistantError(
                f"The level at new moon ({least}%) can't be above the level at full moon ({most}%)"
            )
        await self._ready()
        self._next_step = None
        before = (self.moon, self.moon_min)
        try:
            await self._change("Moon sync", moon=most, moon_min=least)
        except HomeAssistantError:
            self.moon, self.moon_min = before  # so it doesn't come on by itself after an error
            self._save()
            raise

    def _named(self, name: str) -> dict | None:
        return next(
            (
                b
                for b in self.backups
                if (b.get("name") or "").casefold() == name.casefold()
            ),
            None,
        )

    async def async_save_backup(self, name: str) -> None:
        """Keep the schedule that is on the light now under a name."""
        if not await self.async_refresh() or self.config is None:
            raise HomeAssistantError(f"{self.name} did not answer; no backup saved")
        schedule = self._without_moon(self.config.schedule)
        if there := self._named(name):
            if there["schedule"] == schedule:
                return  # so a try that failed on another light can be repeated
            raise HomeAssistantError(
                f"{self.name} already has a different backup named {name}"
            )
        self.backups.append({**self._new_backup(schedule, "Saved by you"), "name": name})
        self._save()
        self._notify()

    async def async_name_backup(self, time: str, name: str) -> None:
        """Name a backup, or take its name away."""
        backup = next((b for b in self.backups if b["time"] == time), None)
        if backup is None:
            raise HomeAssistantError(f"{self.name}: that backup is no longer there")
        if name and self._named(name) not in (None, backup):
            raise HomeAssistantError(f"{self.name} already has a backup named {name}")
        backup["name"] = name or None
        self._trim_backups()
        self._save()
        self._notify()

    async def async_restore(
        self, index: int | None, time: str | None = None, name: str | None = None
    ) -> None:
        """Put a backup back exactly as it was."""
        if name is not None:
            backup = self._named(name)
        elif time is not None:
            backup = next((b for b in self.backups if b["time"] == time), None)
        else:
            backup = dict(enumerate(self.backups)).get(index)
        if backup is None:
            raise HomeAssistantError(f"{self.name}: there is no such backup")
        schedule = backup["schedule"]
        await self._ready()
        await self._change("Restore", base=schedule, master=100, acclimation=None)

    # ---- live levels ----

    def scheduled_levels(self) -> Levels | None:
        """Estimate what the stored schedule gives right now."""
        if self.config is None:
            return None
        now = dt_util.now()
        return protocol.levels_at(self.config.schedule, now.hour * 60 + now.minute)

    def watts(self) -> tuple[int, int] | None:
        """Estimate the power at the socket: as expected, and at most.

        This compares with what the light should do, so after a reset it still
        uses the remembered schedule. That one is also known without an answer.
        """
        schedule = self.written or (self.config and self.config.schedule)
        if not schedule:
            return None
        now = dt_util.now()
        planned = protocol.levels_at(schedule, now.hour * 60 + now.minute)

        def draw(levels: Levels) -> float:
            return WATTS_BASE + sum(levels.get(n, 0) * w for n, w in WATTS.items())

        if self.mode == MODE_SCHEDULE or not self._live_levels:
            return round(draw(planned)), round(draw(planned))
        live = self._live_levels
        # Flashes and moving clouds draw more than the levels known at one moment.
        most = 2 * draw(live) + 0.3 * sum(live.get(n, 0) for n in ("r", "g", "uv"))
        if self.mode != MODE_MANUAL:
            most = min(WATTS_PEAK, max(most, draw(planned)))
        return round(draw(live)), round(most)

    def levels(self) -> Levels | None:
        """Return the levels that should be showing now."""
        return self._live_levels or self.scheduled_levels()

    async def _check_live(self) -> None:
        if not self.live_enabled:
            raise HomeAssistantError(
                f"Live control is off for {self.name}. Turn it on in the "
                "integration's options after testing it on the spare light."
            )
        if not await self.async_reach() or self.config is None:
            raise HomeAssistantError(f"{self.name} did not answer; nothing sent")

    async def _send_live(self, levels: Levels) -> None:
        self._live_levels = levels
        await self._publish_live(protocol.preview_command(dt_util.now().hour, levels))

    async def async_set_levels(self, levels: Levels, minutes: int | None) -> None:
        """Hold chosen levels. Channels left out keep their current level."""
        await self._check_live()
        current = self.levels()
        assert current is not None
        wanted = {**current, **levels}
        await self._start_live(
            MODE_MANUAL, minutes or MANUAL_MINUTES, self._hold(lambda: wanted)
        )

    async def async_run_preset(self, preset: str, minutes: int | None) -> None:
        """Run a temporary effect."""
        await self._check_live()
        assert self.config is not None
        schedule = self.config.schedule
        peak = {n: max(row) for n, row in zip(CHANNELS, schedule, strict=True)}

        def capped(**levels: int) -> Levels:
            # An effect never goes above what the channel reaches in a normal day.
            return {n: min(levels.get(n, 0), peak[n]) for n in CHANNELS}

        minutes = minutes or PRESETS[preset]
        if minutes is None:
            now = dt_util.now()
            midnight = dt_util.start_of_local_day(now + timedelta(days=1))
            minutes = max(1, round((midnight - now).total_seconds() / 60))
        if preset == "preview":
            run = self._run_day(schedule)
        elif preset == "clouds":
            run = self._run_clouds()
        elif preset == "thunder":
            run = self._run_thunder(peak)
        else:
            if preset == "day":
                hour = max(range(24), key=lambda h: sum(row[h] for row in schedule))
                fixed = {
                    n: row[hour] for n, row in zip(CHANNELS, schedule, strict=True)
                }
            elif preset == "feeding":
                fixed = capped(w=20, b=40, b2=40)
            elif preset == "night_feeding":
                # Corals react least to red. The faint blue of the night stays on.
                fixed = capped(r=12, b=1, b2=1)
            elif preset == "moonlight":
                fixed = capped(b=3, b2=3)
            elif preset == "night":
                fixed = capped(b=1, b2=1)
            else:
                fixed = capped()
            run = self._hold(lambda: fixed)
        await self._start_live(preset, minutes, run)

    async def _start_live(
        self, mode: str, minutes: int, run: Callable[[], asyncio.Future]
    ) -> None:
        await self._cancel_live()
        minutes = max(1, min(MAX_MINUTES, minutes))
        self.mode = mode
        self.until = dt_util.now() + timedelta(minutes=minutes)
        self._live_pending = True
        await self._store.async_save(self._data())
        self._live_task = self.hass.async_create_background_task(
            self._live(run, minutes * 60), f"{DOMAIN} {self.light_id} {mode}"
        )
        self._notify()

    async def _live(self, run: Callable, seconds: float) -> None:
        try:
            with suppress(TimeoutError):
                async with asyncio.timeout(seconds):
                    await run()
        except HomeAssistantError as err:
            _LOGGER.warning("%s: live control stopped: %s", self.name, err)
        self._live_task = None
        try:
            await self._end_live()
        except HomeAssistantError as err:
            # Stays pending, so the next successful poll tries again.
            _LOGGER.warning("%s: could not end live control: %s", self.name, err)

    async def _cancel_live(self) -> None:
        if task := self._live_task:
            self._live_task = None
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    async def async_resume(self) -> None:
        """Go back to the stored schedule."""
        was_live = self._live_task is not None or self._live_pending
        await self._cancel_live()
        if was_live:
            await self._end_live()

    async def _end_live(self) -> None:
        """Leave live control in the way chosen in the options."""
        self._live_levels = None
        self.mode = MODE_SCHEDULE
        self.until = None
        self._notify()
        if (levels := self.scheduled_levels()) and self.config:
            sent = await self._publish_live(
                protocol.preview_command(dt_util.now().hour, levels)
            )
            if self.live_end == LIVE_END_RESAVE:
                await self._request(
                    protocol.save_command(
                        self.config, self.config.schedule, self._utc_offset()
                    ),
                    "saveconfig",
                )
            elif self.live_end == LIVE_END_RESTART:
                await self._restart()
            # If the light is offline, the next successful poll repeats this.
            self._live_pending = not (self.online and sent)
            await self._store.async_save(self._data())

    def _hold(self, levels: Callable[[], Levels]) -> Callable:
        async def run() -> None:
            while True:
                await self._send_live(levels())
                self._notify()
                await asyncio.sleep(LIVE_RESEND_SECONDS)

        return run

    def _run_day(self, schedule: protocol.Schedule) -> Callable:
        async def run() -> None:
            for step in range(48):
                self._live_levels = protocol.levels_at(schedule, step * 30)
                await self._publish_live(
                    protocol.preview_command(step // 2, self._live_levels)
                )
                self._notify()
                await asyncio.sleep(1)

        return run

    def _run_clouds(self) -> Callable:
        async def run() -> None:
            factor = target = 1.0
            for step in itertools.count():
                if abs(factor - target) < 0.05:
                    target = random.uniform(0.4, 1.0)
                factor += max(-0.06, min(0.06, target - factor))
                levels = self.scheduled_levels() or {}
                await self._send_live({n: round(v * factor) for n, v in levels.items()})
                # Showing every step would fill the history database for an hour.
                if step % 5 == 0:
                    self._notify()
                await asyncio.sleep(2)

        return run

    def _run_thunder(self, peak: Levels) -> Callable:
        async def run() -> None:
            flash = {n: min(60, peak[n]) if n in ("w", "b", "b2") else 0 for n in peak}
            while True:
                levels = self.scheduled_levels() or {}
                dark = {n: round(v * 0.25) for n, v in levels.items()}
                await self._send_live(dark)
                self._notify()
                await asyncio.sleep(random.uniform(3, LIVE_RESEND_SECONDS))
                for _ in range(random.randint(1, 2)):
                    await self._send_live({**dark, **{n: max(dark[n], flash[n]) for n in dark}})
                    await asyncio.sleep(0.3)
                    await self._send_live(dark)
                    await asyncio.sleep(0.5)

        return run
