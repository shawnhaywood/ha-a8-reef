"""Add a light by its address."""

from __future__ import annotations

from ipaddress import ip_address
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.selector import (
    EntityFilterSelectorConfig,
    EntitySelector,
    EntitySelectorConfig,
    SelectSelector,
    SelectSelectorConfig,
)

from . import protocol
from .const import (
    CONF_HOST,
    CONF_LIGHT_ID,
    CONF_NAME,
    DOMAIN,
    LIVE_END_CHOICES,
    LIVE_END_WAIT,
    OPT_KEEP,
    OPT_LIVE,
    OPT_LIVE_END,
    OPT_POWER,
    OPT_SPARE,
)
from .local import LightUnreachable, async_send


def _clean_host(text: str) -> str | None:
    """Return a plain local IP address, or None."""
    try:
        address = ip_address(text.strip().removeprefix("http://").rstrip("/"))
    except ValueError:
        return None
    return str(address) if address.version == 4 and address.is_private else None


async def _read(hass: HomeAssistant, host: str) -> tuple[str | None, str | None]:
    """Return the ID of the light at an address, or an error key. Only reads."""
    for _ in range(2):
        try:
            answer = await async_send(hass, host, protocol.read_command())
        except LightUnreachable:
            continue
        try:
            return protocol.parse_config(answer).light_id, None
        except protocol.ProtocolError:
            return None, "not_understood"
    return None, "no_answer"


class ReefConfigFlow(ConfigFlow, domain=DOMAIN):
    """Ask for the address and a name, then read the ID from the light."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Add a light."""
        errors: dict[str, str] = {}
        if user_input is not None:
            if not (host := _clean_host(user_input[CONF_HOST])):
                errors[CONF_HOST] = "bad_host"
            else:
                light_id, error = await _read(self.hass, host)
                if light_id is None:
                    errors["base"] = error or "not_understood"
                else:
                    await self.async_set_unique_id(light_id, raise_on_progress=False)
                    self._abort_if_unique_id_configured()
                    name = user_input[CONF_NAME].strip() or light_id
                    return self.async_create_entry(
                        title=name,
                        data={
                            CONF_LIGHT_ID: light_id,
                            CONF_NAME: name,
                            CONF_HOST: host,
                        },
                    )
        schema = vol.Schema(
            {vol.Required(CONF_HOST): str, vol.Required(CONF_NAME): str}
        )
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(schema, user_input),
            errors=errors,
        )

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Change the address. A light added over MQTT moves to direct control."""
        entry = self._get_reconfigure_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            if not (host := _clean_host(user_input[CONF_HOST])):
                errors[CONF_HOST] = "bad_host"
            else:
                light_id, error = await _read(self.hass, host)
                if light_id is None:
                    errors["base"] = error or "not_understood"
                elif light_id != entry.data[CONF_LIGHT_ID]:
                    errors["base"] = "other_light"
                else:
                    return self.async_update_and_abort(
                        entry, data_updates={CONF_HOST: host}
                    )
        return self.async_show_form(
            step_id="reconfigure",
            data_schema=self.add_suggested_values_to_schema(
                vol.Schema({vol.Required(CONF_HOST): str}),
                user_input or {CONF_HOST: entry.data.get(CONF_HOST, "")},
            ),
            description_placeholders={"name": entry.title},
            errors=errors,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        """Return the options form."""
        return ReefOptionsFlow()


class ReefOptionsFlow(OptionsFlow):
    """Live control settings."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Handle the form."""
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        options = self.config_entry.options
        return self.async_show_form(
            step_id="init",
            data_schema=vol.Schema(
                {
                    vol.Required(
                        OPT_SPARE, default=options.get(OPT_SPARE, False)
                    ): bool,
                    vol.Required(OPT_KEEP, default=options.get(OPT_KEEP, False)): bool,
                    vol.Required(OPT_LIVE, default=options.get(OPT_LIVE, False)): bool,
                    vol.Required(
                        OPT_LIVE_END, default=options.get(OPT_LIVE_END, LIVE_END_WAIT)
                    ): SelectSelector(
                        SelectSelectorConfig(
                            options=LIVE_END_CHOICES, translation_key=OPT_LIVE_END
                        )
                    ),
                    vol.Optional(
                        OPT_POWER,
                        description={"suggested_value": options.get(OPT_POWER)},
                    ): EntitySelector(
                        EntitySelectorConfig(
                            filter=EntityFilterSelectorConfig(
                                domain="sensor", device_class="power"
                            )
                        )
                    ),
                }
            ),
        )
