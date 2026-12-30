"""Master intensity and channel levels."""

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.const import PERCENTAGE

from .const import CHANNEL_NAMES, CHANNELS, MASTER_MIN
from .entity import ReefEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    """Add the entities."""
    light = entry.runtime_data
    async_add_entities(
        [MasterNumber(light, "master"), *(ChannelNumber(light, c) for c in CHANNELS)]
    )


class MasterNumber(ReefEntity, NumberEntity):
    """Scales the stored schedule on the light."""

    _attr_name = "Master intensity"
    _attr_icon = "mdi:brightness-percent"
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_native_min_value = MASTER_MIN
    _attr_native_max_value = 100
    _attr_native_step = 1
    _attr_mode = NumberMode.SLIDER

    @property
    def native_value(self) -> float:
        """Return the state."""
        return self.light.master

    async def async_set_native_value(self, value: float) -> None:
        """Store the scaled schedule."""
        await self.light.async_set_master(int(value))


class ChannelNumber(ReefEntity, NumberEntity):
    """Current level of a channel. Setting it holds the light in manual mode."""

    _attr_icon = "mdi:led-on"
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_native_min_value = 0
    _attr_native_max_value = 100
    _attr_native_step = 1
    _attr_mode = NumberMode.SLIDER

    def __init__(self, light, channel: str) -> None:
        """Set identity."""
        super().__init__(light, f"level_{channel}")
        self.channel = channel
        self._attr_name = CHANNEL_NAMES[channel]

    @property
    def native_value(self) -> float | None:
        """Return the state."""
        levels = self.light.levels()
        return levels[self.channel] if levels else None

    async def async_set_native_value(self, value: float) -> None:
        """Hold this level."""
        await self.light.async_set_levels({self.channel: int(value)}, None)
