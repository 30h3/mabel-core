# SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
# https://polyformproject.org/licenses/noncommercial/1.0.0
"""Route every turn to Core, with no display, pairing or proprietary voice requirement."""
import aiohttp
from homeassistant.components import conversation
from homeassistant.const import MATCH_ALL
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .client import sentences


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([CoreConversation(entry)])


class CoreConversation(conversation.ConversationEntity):
    _attr_name = "Mabel Core"
    _attr_supports_streaming = True
    _attr_supported_features = conversation.ConversationEntityFeature.CONTROL

    def __init__(self, entry):
        self.entry = entry
        self._attr_unique_id = entry.entry_id

    @property
    def supported_languages(self):
        return MATCH_ALL

    async def _async_handle_message(self, user_input, chat_log):
        async for _ in chat_log.async_add_delta_content_stream(
            self.entity_id, self._deltas(user_input, chat_log.conversation_id)
        ):
            pass
        return conversation.async_get_result_from_chat_log(user_input, chat_log)

    async def _deltas(self, user_input, conversation_id):
        yield {"role": "assistant"}
        data = self.entry.data
        payload = {"said": user_input.text, "conversation_id": conversation_id,
                   "language": user_input.language,
                   "satellite": user_input.satellite_id or user_input.device_id or ""}
        timeout = aiohttp.ClientTimeout(total=160, connect=5)
        spoke = False
        try:
            async with async_get_clientsession(self.hass).post(
                data["url"] + "/v1/voice/ask", json=payload,
                headers={"Authorization": "Bearer " + data["token"], "Accept": "application/x-ndjson"},
                timeout=timeout, allow_redirects=False,
            ) as response:
                response.raise_for_status()
                async for text in sentences(response):
                    spoke = True
                    yield {"content": text}
                if not spoke:
                    yield {"content": ""}
        except (aiohttp.ClientError, TimeoutError, ValueError):
            yield {"content": "Sorry, Mabel Core could not finish that request. Check its connection and model settings."}
