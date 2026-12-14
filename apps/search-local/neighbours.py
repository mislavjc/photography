"""Precompute Find similar neighbours from the photo index.

Reads the archive.npz written by index.py and writes the public table the
gallery loads. The table holds photo IDs and neighbour positions only; no
vectors, previews or private data leave the index.
"""

import argparse
import hashlib
import json
from datetime import datetime
from pathlib import Path
from urllib.request import Request, urlopen

import numpy as np

from index import REVISION

COUNT = 24
FLOOR = 0.7
DUPLICATE = 0.93
IDENTICAL = 0.97
BURST = 600


def fetch(url):
    request = Request(url, headers={"User-Agent": "photography-index/1.0"})
    with urlopen(request, timeout=90) as response:
        return json.loads(response.read())


def times(manifest, ids):
    dates = {
        p["id"]: datetime.fromisoformat(p["date"].replace("Z", "+00:00")).timestamp()
        for p in manifest
    }
    return np.array([dates[i] for i in ids])


def duplicate(score, seconds):
    return score >= IDENTICAL or (score >= DUPLICATE and seconds <= BURST)


def neighbours(vectors, stamps, count=COUNT):
    scores = vectors @ vectors.T
    rows = []
    for source in range(len(vectors)):
        shown = [source]
        for candidate in np.argsort(-scores[source]):
            if len(shown) > count or scores[source, candidate] < FLOOR:
                break
            if candidate == source:
                continue
            if any(
                duplicate(
                    scores[kept, candidate], abs(stamps[kept] - stamps[candidate])
                )
                for kept in shown
            ):
                continue
            shown.append(int(candidate))
        rows.append(shown[1:])
    return rows


def build(index, manifest, count=COUNT):
    with np.load(index, allow_pickle=False) as archive:
        if archive["revision"].item() != REVISION:
            raise ValueError("Rebuild the photo index with the matching vision model")
        ids = archive["ids"].tolist()
        vectors = archive["vectors"].astype(np.float32)
    photos = fetch(manifest) if isinstance(manifest, str) else manifest
    if [p["id"] for p in photos] != ids:
        raise ValueError("Index and archive differ; run index.py again first")
    digest = hashlib.sha256("\n".join(ids).encode()).hexdigest()
    return {
        "archive": digest,
        "model": f"siglip2-base-patch16-224@{REVISION}",
        "ids": ids,
        "similar": neighbours(vectors, times(photos, ids), count),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("index", type=Path, help="archive.npz written by index.py")
    parser.add_argument("--manifest", default="https://photos.mislavjc.com/api/photos")
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).parents[1] / "web/site/data/similar.json",
    )
    args = parser.parse_args()
    table = build(args.index, args.manifest)
    args.out.write_text(json.dumps(table, separators=(",", ":")) + "\n")
    print(f"Wrote {len(table['ids'])} photos to {args.out}")
