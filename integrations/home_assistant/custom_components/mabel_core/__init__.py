# SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
# https://polyformproject.org/licenses/noncommercial/1.0.0
"""Conversation-only bridge; use Home Assistant's own STT and TTS providers."""
from homeassistant.const import Platform

PLATFORMS = [Platform.CONVERSATION]


async def async_setup_entry(hass, entry):
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass, entry):
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
