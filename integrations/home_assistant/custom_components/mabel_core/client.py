# SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
# https://polyformproject.org/licenses/noncommercial/1.0.0
"""Bounded, credential-safe Core client, independent of Home Assistant entities."""
import json
from urllib.parse import urlsplit


def base_url(value):
    url = urlsplit(value.strip())
    if url.scheme not in ("http", "https") or not url.netloc or url.username or url.password or url.query or url.fragment:
        raise ValueError("Use an absolute HTTP(S) base URL without credentials")
    return value.strip().rstrip("/")


async def sentences(response):
    pending = b""
    async for chunk in response.content.iter_any():
        pending += chunk
        if len(pending) > 262144:
            raise ValueError("Core response exceeded the size limit")
        while b"\n" in pending:
            line, pending = pending.split(b"\n", 1)
            if not line.strip():
                continue
            item = json.loads(line)
            if item.get("type") == "sentence":
                text = item.get("text")
                if not isinstance(text, str):
                    raise ValueError("Invalid speech response")
                yield text + " "
            elif item.get("type") == "done":
                return
            elif item.get("type") == "error":
                raise ValueError("Core could not complete this request")
    raise ValueError("Core ended the response without completion")
