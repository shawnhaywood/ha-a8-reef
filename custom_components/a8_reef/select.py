"""Mode."""

from homeassistant.components.select import SelectEntity

from .const import MODE_MANUAL, MODE_SCHEDULE, MODES
from .entity import ReefEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    """Add the entity."""
    async_add_entities([ModeSelect(entry.runtime_data, "mode")])


class ModeSelect(ReefEntity, SelectEntity):
    """Schedule, manual, or a temporary preset."""

    _attr_name = "Mode"
    _attr_icon = "mdi:palette"
    _attr_options = MODES
    _attr_translation_key = "mode"

    @property
    def current_option(self) -> str:
        """Return the state."""
        return self.light.mode

    async def async_select_option(self, option: str) -> None:
        """Change mode."""
        if option == MODE_SCHEDULE:
            await self.light.async_resume()
        elif option == MODE_MANUAL:
            await self.light.async_set_levels({}, None)
        else:
            await self.light.async_run_preset(option, None)
