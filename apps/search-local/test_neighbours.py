import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from index import REVISION
from neighbours import build, neighbours


def unit(*rows):
    matrix = np.asarray(rows, np.float32)
    return matrix / np.linalg.norm(matrix, axis=1, keepdims=True)


def photo(i, minute):
    return {
        "id": f"00000000-0000-7000-8000-{i:012d}",
        "date": f"2026-03-08T15:{minute:02d}:00Z",
    }


class NeighboursTest(unittest.TestCase):
    def test_ranks_by_similarity_and_excludes_the_source(self):
        vectors = unit([1, 0, 0], [0.9, 0.44, 0], [0.8, 0, 0.6], [0, 1, 0])
        rows = neighbours(vectors, np.array([0, 3600, 7200, 10800]), count=3)
        self.assertEqual(rows[0], [1, 2])
        self.assertNotIn(0, rows[0])

    def test_drops_burst_frames_of_shown_photos_but_keeps_late_retakes(self):
        vectors = unit([1, 0, 0], [1, 0.3, 0], [1, 0.35, 0], [0.9, 0, 0.44])
        burst = neighbours(vectors, np.array([0, 30, 60, 7200]))
        self.assertEqual(burst[0], [3])
        later = neighbours(vectors, np.array([0, 3600, 7200, 10800]))
        self.assertEqual(later[0], [1, 3])

    def test_drops_identical_frames_regardless_of_time(self):
        vectors = unit([1, 0, 0], [1, 0.01, 0], [0.9, 0, 0.44])
        rows = neighbours(vectors, np.array([0, 86400 * 30, 7200]))
        self.assertEqual(rows[0], [2])

    def test_stops_below_the_similarity_floor(self):
        vectors = unit([1, 0], [0.75, 0.66], [0.5, 0.87])
        rows = neighbours(vectors, np.array([0, 3600, 7200]))
        self.assertEqual(rows[0], [1])

    def test_writes_public_ids_and_positions_only(self):
        photos = [photo(i, i) for i in range(3)]
        with TemporaryDirectory() as folder:
            index = Path(folder) / "archive.npz"
            np.savez(
                index,
                ids=[p["id"] for p in photos],
                vectors=unit([1, 0], [0.9, 0.44], [0, 1]),
                previews=[b"", b"", b""],
                revision=REVISION,
            )
            table = build(index, photos)
            self.assertEqual(set(table), {"archive", "model", "ids", "similar"})
            self.assertEqual(table["ids"], [p["id"] for p in photos])
            self.assertEqual(table["similar"][0], [1])
            json.dumps(table)
            with self.assertRaises(ValueError):
                build(index, list(reversed(photos)))


if __name__ == "__main__":
    unittest.main()
