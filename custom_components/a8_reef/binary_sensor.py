"""Online state."""

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)
from homeassistant.const import EntityCategory

from .const import OFFLINE_AFTER
from .entity import ReefEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    """Add the entity."""
    async_add_entities([OnlineSensor(entry.runtime_data, "online")])


class OnlineSensor(ReefEntity, BinarySensorEntity):
    """Whether the light answered the last poll."""

    _attr_name = "Online"
    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    available = True

    @property
    def is_on(self) -> bool | None:
        """Return the state. Unknown until the first checks after a start are done."""
        light = self.light
        if light.last_answer is None and light.misses < OFFLINE_AFTER:
            return None
        return light.online
