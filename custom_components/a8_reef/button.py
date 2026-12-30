"""Buttons."""

from homeassistant.components.button import ButtonEntity
from homeassistant.const import EntityCategory

from .entity import ReefEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    """Add the entities."""
    light = entry.runtime_data
    async_add_entities([ResumeButton(light, "resume"), RefreshButton(light, "refresh")])


class ResumeButton(ReefEntity, ButtonEntity):
    """Return to the stored schedule."""

    _attr_name = "Resume schedule"
    _attr_icon = "mdi:calendar-clock"

    async def async_press(self) -> None:
        """Handle the press."""
        await self.light.async_resume()


class RefreshButton(ReefEntity, ButtonEntity):
    """Read the light again."""

    _attr_name = "Refresh"
    _attr_icon = "mdi:refresh"
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    available = True

    async def async_press(self) -> None:
        """Handle the press."""
        await self.light.async_refresh()
