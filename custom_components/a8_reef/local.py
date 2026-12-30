"""Requests to a light at its own address."""

from __future__ import annotations

import asyncio

import aiohttp
from yarl import URL

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from . import protocol
from .const import REPLY_TIMEOUT


class LightUnreachable(HomeAssistantError):
    """The light did not answer."""


async def async_send(
    hass: HomeAssistant, host: str, command: str, wait: float = REPLY_TIMEOUT
) -> str:
    """Send one command and return the light's answer. Never repeats it."""
    if (query := protocol.http_query(command)) is None:
        return ""
    try:
        async with async_get_clientsession(hass).get(
            URL(f"http://{host}/?{query}", encoded=True),
            timeout=aiohttp.ClientTimeout(total=wait),
            allow_redirects=False,
            # The light has room for few connections, so don't keep one open.
            headers={"Connection": "close"},
        ) as response:
            if response.status != 200:
                raise LightUnreachable(f"{host} answered HTTP {response.status}")
            return (await response.text(errors="replace")).strip()
    # RuntimeError: the shared session is closed while Home Assistant shuts down.
    except (aiohttp.ClientError, asyncio.TimeoutError, OSError, RuntimeError) as err:
        raise LightUnreachable(f"No answer from {host}") from err
