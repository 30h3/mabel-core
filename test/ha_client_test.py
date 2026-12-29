"""Dependency-free tests for the HA bridge's actual NDJSON parser and URL validation."""
import asyncio
import importlib.util
import json
from pathlib import Path
import unittest

path = Path(__file__).resolve().parents[1] / "integrations/home_assistant/custom_components/mabel_core/client.py"
spec = importlib.util.spec_from_file_location("core_client", path)
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)


class Response:
    def __init__(self, data, size=7):
        self.data = data
        self.size = size
        self.content = self

    async def iter_any(self):
        for start in range(0, len(self.data), self.size):
            yield self.data[start:start + self.size]


class ClientTests(unittest.IsolatedAsyncioTestCase):
    async def test_sentences_across_chunks_and_heartbeats(self):
        response = Response(b'\n{"type":"session","session_id":"example"}\n{"type":"sentence","text":"Hello."}\n{"type":"done"}\n')
        self.assertEqual([s async for s in client.sentences(response)], ["Hello. "])

    async def test_incomplete_response_is_not_success(self):
        with self.assertRaises(ValueError):
            _ = [s async for s in client.sentences(Response(b'{"type":"sentence","text":"Partial"}\n'))]

    async def test_error_response_is_not_success(self):
        with self.assertRaises(ValueError):
            _ = [s async for s in client.sentences(Response(b'{"type":"error"}\n'))]

    async def test_bounded_lines(self):
        with self.assertRaises(ValueError):
            _ = [s async for s in client.sentences(Response(b'x' * 300000, 300000))]

    async def test_no_credentials_or_unsupported_schemes_in_url(self):
        for url in ["file:///tmp/a", "http://user@example.invalid", "https://host/?token=secret", "not a url"]:
            with self.assertRaises(ValueError):
                client.base_url(url)
        self.assertEqual(client.base_url(" http://example.invalid:8137/ "), "http://example.invalid:8137")


if __name__ == "__main__":
    unittest.main()
