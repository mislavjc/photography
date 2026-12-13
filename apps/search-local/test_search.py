import hashlib
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
from aiohttp.test_utils import AioHTTPTestCase
from tokenizers import Tokenizer, models, pre_tokenizers

from serve import application, closest
from vocabulary import encode


class VocabularyTest(unittest.TestCase):
    def test_reuses_lowercase_padded_and_truncated_vocabulary(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            path = folder / "tokenizer.json"
            tokenizer = Tokenizer(models.WordLevel({"<pad>": 0, "tram": 1, "rain": 2}))
            tokenizer.pre_tokenizer = pre_tokenizers.Whitespace()
            tokenizer.save(str(path))
            self.assertEqual(encode(folder, "Tram RAIN"), [1, 2] + [0] * 62)
            path.unlink()
            self.assertEqual(encode(folder, "rain " * 65), [2] * 64)


class ContainerTest(AioHTTPTestCase):
    async def get_application(self):
        self.digest = hashlib.sha256(b"index").hexdigest()
        return application(None, folder=Path("."), digest=self.digest)

    async def test_only_a_verified_index_can_enable_search(self):
        self.assertEqual((await self.client.get("/ready")).status, 503)
        self.assertEqual(
            (await self.client.post("/search", json={"query": "a"})).status, 503
        )
        with patch("serve.Search") as model:
            self.assertEqual((await self.client.put("/index", data=b"old")).status, 400)
            model.assert_not_called()
            self.assertEqual(
                (await self.client.put("/index", data=b"index")).status, 204
            )
            self.assertEqual(
                await (await self.client.get("/ready")).text(), self.digest
            )
            self.assertEqual(
                (await self.client.put("/index", data=b"index")).status, 409
            )
            model.assert_called_once()


class RankingTest(unittest.TestCase):
    def test_cutoff_keeps_nearby_photos_in_order(self):
        values = np.array([0.16, 0.11, 0.19, 0.13] + [0.05] * 100)
        self.assertEqual(closest(values).tolist(), [2, 0])

    def test_results_are_bounded(self):
        self.assertEqual(len(closest(np.array([0.17] * 70 + [0.01] * 1000))), 36)
        self.assertEqual(len(closest(np.array([0.03] * 100))), 0)


class ServiceTest(AioHTTPTestCase):
    async def get_application(self):
        return application(self)

    def rank(self, query):
        return {"ids": [query], "previews": []}

    async def test_phrase_is_not_split_into_terms(self):
        result = await self.client.post("/search", json={"query": " snow at dusk "})
        self.assertEqual(result.status, 200)
        self.assertEqual((await result.json())["ids"], ["snow at dusk"])
        self.assertIn("rank;dur=", result.headers["Server-Timing"])

    async def test_rejects_malformed_and_oversized_requests(self):
        for data in ({}, [], {"query": " "}, {"query": 0}, {"query": "a" * 161}):
            result = await self.client.post("/search", json=data)
            self.assertEqual(result.status, 400)
        self.assertEqual((await self.client.get("/search")).status, 405)
        result = await self.client.post("/search", json={"query": "a" * 2000})
        self.assertEqual(result.status, 413)
