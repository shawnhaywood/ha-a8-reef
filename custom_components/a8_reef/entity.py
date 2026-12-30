"""Shared entity base."""

from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity import Entity

from .const import DOMAIN
from .hub import ReefLight


class ReefEntity(Entity):
    """An entity of one light."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, light: ReefLight, key: str) -> None:
        """Set identity."""
        self.light = light
        self._attr_unique_id = f"{light.light_id}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, light.light_id)},
            name=light.name,
            manufacturer="AIPAI",
            model=light.config.model if light.config else None,
        )

    @property
    def available(self) -> bool:
        """Follow the light."""
        return self.light.online

    async def async_added_to_hass(self) -> None:
        """Listen for changes."""
        self.async_on_remove(self.light.async_listen(self.async_write_ha_state))
