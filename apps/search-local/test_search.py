import unittest

import numpy as np
from aiohttp.test_utils import AioHTTPTestCase

from serve import application, closest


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
