"""A8 reef lights, reached at their own address or over MQTT."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from pathlib import Path

import voluptuous as vol

from homeassistant.components import mqtt
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import (
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
)
from homeassistant.exceptions import (
    ConfigEntryNotReady,
    HomeAssistantError,
    ServiceValidationError,
)
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from .const import (
    CHANNELS,
    CONF_HOST,
    DOMAIN,
    MASTER_MIN,
    MAX_BACKUP_NAME,
    MAX_MINUTES,
    MOON_DEFAULT,
    MOON_MAX,
    MOON_MIN,
    PRESETS,
    VERSION,
)
from .hub import ReefLight

PLATFORMS = [
    Platform.BINARY_SENSOR,
    Platform.BUTTON,
    Platform.NUMBER,
    Platform.SELECT,
    Platform.SENSOR,
]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type ReefConfigEntry = ConfigEntry[ReefLight]

_PERCENT = vol.All(vol.Coerce(int), vol.Range(min=0, max=100))
_MINUTES = vol.All(vol.Coerce(int), vol.Range(min=1, max=MAX_MINUTES))
_NAME = vol.All(cv.string, vol.Strip, vol.Length(min=1, max=MAX_BACKUP_NAME))
_MASTER = vol.All(vol.Coerce(int), vol.Range(min=MASTER_MIN, max=100))
_LIGHTS = {vol.Optional("light_id"): vol.All(cv.ensure_list, [cv.string])}


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the actions and the dashboard card."""
    card = Path(__file__).parent / "frontend" / "a8-reef-card.js"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(f"/{DOMAIN}/a8-reef-card.js", str(card), False)]
    )
    add_extra_js_url(hass, f"/{DOMAIN}/a8-reef-card.js?v={VERSION}")

    def register(
        name: str,
        fields: dict,
        action: Callable[[ReefLight, dict], Awaitable[object]],
        changes: bool = True,
    ) -> None:
        async def handle(call: ServiceCall) -> None:
            loaded = {
                entry.runtime_data.light_id: entry.runtime_data
                for entry in hass.config_entries.async_loaded_entries(DOMAIN)
            }
            # Without a choice, this means every light except the spares.
            tank = [i for i, light in loaded.items() if not light.spare]
            wanted = call.data.get("light_id") or tank or list(loaded)
            if missing := [i for i in wanted if i not in loaded]:
                raise ServiceValidationError(f"Unknown light: {', '.join(missing)}")
            if changes:
                # All or none, so lights that belong together don't drift apart.
                there = await asyncio.gather(*(loaded[i].async_reach() for i in wanted))
                if silent := [
                    loaded[i].name for i, ok in zip(wanted, there, strict=True) if not ok
                ]:
                    raise HomeAssistantError(
                        f"{', '.join(silent)} did not answer, so nothing was changed."
                        + (
                            " Try again, or pick the other lights one at a time."
                            if len(wanted) > 1
                            else " Try again in a moment."
                        )
                    )
            results = await asyncio.gather(
                *(action(loaded[i], call.data) for i in wanted), return_exceptions=True
            )
            errors = [r for r in results if isinstance(r, BaseException)]
            for error in errors:
                if not isinstance(error, HomeAssistantError):
                    raise error
            if errors:
                raise HomeAssistantError("; ".join(str(e) for e in errors))

        hass.services.async_register(
            DOMAIN, name, handle, vol.Schema({**_LIGHTS, **fields})
        )

    register("refresh", {}, lambda light, _: light.async_refresh(), changes=False)
    register("fix_clock", {}, lambda light, _: light.async_fix_clock(), changes=False)
    register("reapply_schedule", {}, lambda light, _: light.async_reapply())
    register("resume_schedule", {}, lambda light, _: light.async_resume(), changes=False)
    register(
        "set_schedule",
        {vol.Required("schedule"): list, vol.Optional("percent"): _MASTER},
        lambda light, data: light.async_set_schedule(
            data["schedule"], "New schedule", data.get("percent")
        ),
    )
    register(
        "set_master",
        {vol.Required("percent"): _MASTER},
        lambda light, data: light.async_set_master(data["percent"]),
    )
    register(
        "set_levels",
        {
            vol.Required("levels"): vol.Schema({vol.In(CHANNELS): _PERCENT}),
            vol.Optional("minutes"): _MINUTES,
        },
        lambda light, data: light.async_set_levels(data["levels"], data.get("minutes")),
    )
    register(
        "run_preset",
        {
            vol.Required("preset"): vol.In(list(PRESETS)),
            vol.Optional("minutes"): _MINUTES,
        },
        lambda light, data: light.async_run_preset(data["preset"], data.get("minutes")),
    )
    register(
        "start_acclimation",
        {
            vol.Required("start_percent"): vol.All(
                vol.Coerce(int), vol.Range(min=10, max=99)
            ),
            vol.Required("days"): vol.All(vol.Coerce(int), vol.Range(min=1, max=90)),
        },
        lambda light, data: light.async_acclimate(data["start_percent"], data["days"]),
    )
    register(
        "set_moon_sync",
        {
            vol.Required("enabled"): cv.boolean,
            vol.Optional("max_percent", default=MOON_DEFAULT): vol.All(
                vol.Coerce(int), vol.Range(min=MOON_MIN, max=MOON_MAX)
            ),
            vol.Optional("min_percent"): vol.All(
                vol.Coerce(int), vol.Range(min=1, max=MOON_MAX)
            ),
        },
        lambda light, data: light.async_set_moon(
            *(
                (data["max_percent"], data.get("min_percent"))
                if data["enabled"]
                else (None, None)
            )
        ),
    )
    register("stop_acclimation", {}, lambda light, _: light.async_stop_acclimation())
    register(
        "restore_backup",
        {
            vol.Exclusive("index", "which"): vol.All(vol.Coerce(int), vol.Range(min=0)),
            vol.Exclusive("time", "which"): cv.string,
            vol.Exclusive("name", "which"): _NAME,
        },
        lambda light, data: light.async_restore(
            data.get("index"), data.get("time"), data.get("name")
        ),
    )
    register(
        "save_backup",
        {vol.Required("name"): _NAME},
        lambda light, data: light.async_save_backup(data["name"]),
        changes=False,
    )
    register(
        "name_backup",
        {
            vol.Required("time"): cv.string,
            vol.Required("name"): vol.Any(vol.All(cv.string, vol.Strip, ""), _NAME),
        },
        lambda light, data: light.async_name_backup(data["time"], data["name"]),
        changes=False,
    )

    async def get_backup(call: ServiceCall) -> ServiceResponse:
        """Return the schedule of one backup. Nothing is sent to the light."""
        for entry in hass.config_entries.async_loaded_entries(DOMAIN):
            if entry.runtime_data.light_id == call.data["light_id"]:
                for backup in entry.runtime_data.backups:
                    if backup["time"] == call.data["time"]:
                        return {"schedule": backup["schedule"]}
        raise ServiceValidationError("That backup is no longer there")

    hass.services.async_register(
        DOMAIN,
        "get_backup",
        get_backup,
        vol.Schema({vol.Required("light_id"): cv.string, vol.Required("time"): cv.string}),
        supports_response=SupportsResponse.ONLY,
    )
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ReefConfigEntry) -> bool:
    """Set up one light."""
    if not entry.data.get(CONF_HOST) and not await mqtt.async_wait_for_mqtt_client(hass):
        raise ConfigEntryNotReady("MQTT is not available")
    light = ReefLight(hass, entry)
    await light.async_start()
    entry.runtime_data = light
    # An offline light still gets its entities; polling picks it up later.
    entry.async_create_background_task(hass, light.async_refresh(), "a8_reef first read")
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_reload))
    return True


async def _reload(hass: HomeAssistant, entry: ReefConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ReefConfigEntry) -> bool:
    """Unload one light."""
    if ok := await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        await entry.runtime_data.async_stop()
    return ok
