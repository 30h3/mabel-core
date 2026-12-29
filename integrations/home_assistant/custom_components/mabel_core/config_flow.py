# SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
# https://polyformproject.org/licenses/noncommercial/1.0.0
"""Explicit local endpoint and client token; no account or discovery service."""
import aiohttp
try:
    import probatio as vol
except ImportError:
    import voluptuous as vol
from homeassistant.config_entries import ConfigFlow
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import TextSelector, TextSelectorConfig, TextSelectorType
from .client import base_url


class CoreConfigFlow(ConfigFlow, domain="mabel_core"):
    VERSION = 1

    async def _form(self, step, user_input=None, entry=None):
        errors = {}
        if user_input is not None:
            try:
                url = base_url(user_input["url"])
                token = user_input.get("token", "").strip() or (entry.data["token"] if entry and entry.data["url"] == url else "")
                if not token:
                    raise ValueError("Token required")
                async with async_get_clientsession(self.hass).get(
                    url + "/v1/me", headers={"Authorization": "Bearer " + token},
                    timeout=aiohttp.ClientTimeout(total=10), allow_redirects=False,
                ) as response:
                    if response.status in (401, 403):
                        errors["base"] = "invalid_auth"
                    else:
                        response.raise_for_status()
                        if (await response.json()).get("role") != "member":
                            errors["base"] = "client_required"
                if not errors:
                    data = {"url": url, "token": token}
                    if not entry or entry.unique_id != url:
                        await self.async_set_unique_id(url)
                        self._abort_if_unique_id_configured()
                    if entry:
                        return self.async_update_reload_and_abort(entry, data=data, unique_id=url)
                    return self.async_create_entry(title="Mabel Core", data=data)
            except ValueError:
                errors["base"] = "invalid_url"
            except (aiohttp.ClientError, TimeoutError):
                errors["base"] = "cannot_connect"
        defaults = entry.data if entry else user_input or {}
        return self.async_show_form(step_id=step, errors=errors, data_schema=vol.Schema({
            vol.Required("url", default=defaults.get("url", "")): TextSelector(TextSelectorConfig(type=TextSelectorType.URL)),
            vol.Optional("token") if entry else vol.Required("token"): TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD)),
        }))

    async def async_step_user(self, user_input=None):
        return await self._form("user", user_input)

    async def async_step_reconfigure(self, user_input=None):
        return await self._form("reconfigure", user_input, self._get_reconfigure_entry())
