"""Sensors."""

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
from homeassistant.const import PERCENTAGE, EntityCategory, UnitOfTemperature, UnitOfTime

from .entity import ReefEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    """Add the entities."""
    light = entry.runtime_data
    async_add_entities(
        [
            IntensitySensor(light, "average"),
            TemperatureSensor(light, "temperature"),
            ClockErrorSensor(light, "clock_error"),
        ]
    )


class IntensitySensor(ReefEntity, SensorEntity):
    """Light now compared with the schedule's peaks, and the details for the card.

    100 % means every channel is at its highest point of the day.
    """

    _attr_name = "Intensity of daily peak"
    _attr_icon = "mdi:brightness-6"
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_state_class = SensorStateClass.MEASUREMENT
    # Home Assistant drops the attributes of an unavailable entity, and the card
    # still needs the name and schedule of an offline light.
    available = True
    # Too large and too static for the history database.
    _unrecorded_attributes = frozenset(
        {"a8_reef", "schedule", "stored_schedule", "levels", "backups", "last_answer"}
    )

    @property
    def native_value(self) -> int | None:
        """Return the state."""
        light = self.light
        levels = light.levels() if light.online else None
        if not levels or not light.config:
            return None
        peak = sum(max(row) for row in light.config.schedule)
        # Rounded and capped like the scene card, so both show the same number.
        return min(100, int(100 * sum(levels.values()) / peak + 0.5)) if peak else 0

    @property
    def extra_state_attributes(self) -> dict:
        """Return the details."""
        light = self.light
        watts = light.watts()
        return {
            "a8_reef": True,
            "online": light.online,
            "missed": light.misses,
            "last_answer": light.last_answer.isoformat() if light.last_answer else None,
            "light_id": light.light_id,
            "light_name": light.name,
            "spare": light.spare,
            "mode": light.mode,
            "light_mode": light.config.light_mode if light.config else None,
            "watts_expected": watts[0] if watts else None,
            "watts_most": watts[1] if watts else None,
            "power_sensor": light.power_sensor,
            "until": light.until.isoformat() if light.until else None,
            "master": light.master,
            "live_enabled": light.live_enabled,
            "levels": light.levels(),
            "schedule": light.base,
            "stored_schedule": light.config.schedule if light.config else None,
            "acclimation": (
                {**light.acclimation, "today": light.acclimation_percent()}
                if light.acclimation
                else None
            ),
            "moon": (
                {
                    "min": light.moon_min,
                    "max": light.moon,
                    "level": light.moon_level(),
                    "light": round(light.moon_light(), 4),
                }
                if light.moon
                else None
            ),
            "backups": [
                {"time": b["time"], "reason": b["reason"], "name": b.get("name")}
                for b in light.backups
            ],
            "clock_error": light.clock_error,
            "was_reset": light.was_reset,
            "keep_correct": light.keep,
            "clock": light.config.clock if light.config else None,
            "utc_offset": light.config.utc_offset if light.config else None,
            "temperature": light.config.temperature if light.config else None,
            "model": light.config.model if light.config else None,
        }


class TemperatureSensor(ReefEntity, SensorEntity):
    """Field 21 of the settings, which behaves like a temperature in Celsius."""

    _attr_name = "Temperature"
    _attr_device_class = SensorDeviceClass.TEMPERATURE
    _attr_native_unit_of_measurement = UnitOfTemperature.CELSIUS
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self) -> float | None:
        """Return the state."""
        return self.light.config.temperature if self.light.config else None


class ClockErrorSensor(ReefEntity, SensorEntity):
    """Minutes the light's clock is ahead of Home Assistant."""

    _attr_name = "Clock error"
    _attr_icon = "mdi:clock-alert-outline"
    _attr_native_unit_of_measurement = UnitOfTime.MINUTES
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    @property
    def native_value(self) -> int | None:
        """Return the state."""
        return self.light.clock_error
