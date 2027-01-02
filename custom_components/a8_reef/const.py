"""Constants for the A8 reef light integration."""

DOMAIN = "a8_reef"
VERSION = "0.5.7"

CONF_LIGHT_ID = "light_id"
CONF_NAME = "name"
# Present for a light reached directly by address; without it MQTT is used.
CONF_HOST = "host"

# Live control stays off until it has been tried on a spare light, because how
# the firmware leaves preview mode has not been observed yet.
OPT_LIVE = "live_enabled"
OPT_LIVE_END = "live_end"
OPT_KEEP = "keep_correct"
# A spare is left out when all lights are controlled together.
OPT_SPARE = "spare"
OPT_POWER = "power_sensor"  # measures the outlet that the light is plugged into
LIVE_END_WAIT = "wait"
LIVE_END_RESAVE = "resave"
LIVE_END_RESTART = "restart"
LIVE_END_CHOICES = [LIVE_END_WAIT, LIVE_END_RESAVE, LIVE_END_RESTART]

# Protocol order, as captured. The labels are guesses from the short names, and
# the order of the last two in the stored schedule is not confirmed.
CHANNELS = ["w", "b", "r", "g", "b2", "p", "uv", "wm"]
CHANNEL_NAMES = {
    "w": "White",
    "b": "Blue",
    "r": "Red",
    "g": "Green",
    "b2": "Royal Blue",
    "p": "Purple",
    "uv": "UV",
    "wm": "Warm white",
}

MODE_SCHEDULE = "schedule"
MODE_MANUAL = "manual"

# Preset name -> default length in minutes. None means until local midnight.
PRESETS: dict[str, int | None] = {
    "preview": 1,
    "moonlight": 120,
    "clouds": 60,
    "thunder": 30,
    "feeding": 10,
    "night_feeding": 10,
    "day": 120,
    "night": 120,
    "off_today": None,
}
MODES = [MODE_SCHEDULE, MODE_MANUAL, *PRESETS]

MANUAL_MINUTES = 240
MAX_MINUTES = 1440
MASTER_MIN = 5

# Moon sync: the brightest night blue at full moon, and the levels up to which an hour
# with nothing but blue counts as night.
MOON_MIN, MOON_DEFAULT, MOON_MAX = 2, 3, 5
NIGHT_BLUE = 5

# The schedule the light had right after it was reset and added again. A light
# showing this has lost its settings, so it must not replace the saved schedule.
def _day(edge: int, level: int) -> list[int]:
    return [0] * 9 + [edge] + [level] * 9 + [edge] + [0] * 4


FACTORY_SCHEDULE = [
    _day(3, 3),
    _day(37, 75),
    _day(4, 4),
    _day(5, 5),
    _day(45, 90),
    _day(7, 15),
    _day(7, 15),
    _day(3, 3),
]

# Watts one light draws at its socket: a base plus this much per percent of a channel.
# Fitted to 3,000 readings of three A8PRO6 lights over two days, within 4 W. Red and
# green never ran without the others, so their own share isn't known.
WATTS_BASE = 2.5
WATTS = {"w": 0.6, "b": 0.44, "b2": 0.65, "p": 0.2, "uv": 0.2, "wm": 0.3}
WATTS_PEAK = 175  # the most in a normal day; effects stay below each channel's peak

CLOCK_TOLERANCE = 2  # minutes
CLOCK_RETRY_MINUTES = 60
RESTART_TIMEOUT = 90

POLL_SECONDS = 120
# A check that gets no answer is repeated soon, and only this many in a row
# count as offline. The lights miss a check now and then while they run fine.
RETRY_SECONDS = 15
OFFLINE_AFTER = 3
# An offline light is looked for this often at first, later only every POLL_SECONDS.
SEARCH_SECONDS = 20
SEARCH_MINUTES = 10
# Seconds to wait for the first and the second try of one check.
READ_TRIES = (4, 8)
SPREAD_SECONDS = 7  # between the checks of one light and the next
REPLY_TIMEOUT = 8
LIVE_RESEND_SECONDS = 5
MAX_BACKUPS = 10  # named ones come on top and are never removed
MAX_BACKUP_NAME = 40
