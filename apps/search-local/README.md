# Visual search on a local CPU

Optional companion to `apps/web`, independent of the old search Worker.
For the separately gated Cloudflare path, see [Containers](CONTAINERS.md).
In local mode:
Nothing is published to R2, and no API key, remote embedding service or
vector database is used. The web app omits search when `PHOTO_SEARCH_PORT`
is unset. The Python service is for local use behind the web app, not a
public inference endpoint.

From this directory, with Python 3.12 and `uv`:

```sh
uv venv --python 3.12
uv pip install -r requirements.txt
export DATA="$HOME/.cache/photography-search"
.venv/bin/python index.py "$DATA"
OPENBLAS_NUM_THREADS=1 .venv/bin/python serve.py "$DATA"
```

The initial build downloads the [Apache-2.0 SigLIP 2 B/16 ONNX
export](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/dedd1e35000301332db9d8d769b3c0f9d5af72ad)
at a pinned revision, verifies its hashes, and reads the site's public
`/api/photos` plus one 360px grid WebP per photo. It takes several minutes.
Use `--manifest http://127.0.0.1:3000/api/photos` for a local archive.
Run the indexer again after importing or removing photos, then restart the
service. It replaces `archive.npz` only after completing the new index.
Keep the data directory outside the web root and git; allow about 1 GB.

In another terminal, at the repo root:

```sh
pnpm --filter web run build
PHOTO_SEARCH_PORT=3261 pnpm --filter web exec next start --hostname 127.0.0.1
```

The model and index are loaded once at service start. The FP32 vision
encoder runs **offline**. The matching int8 text encoder runs on each
distinct edit, using the full phrase lowercased, truncated and right-padded
to 64 tokens. The service compares a unit vector with every normalized
image vector. There is no vocabulary, caption lookup or query-result cache.
Only the image pixels determine the ranking. Close matches are a heuristic,
not probabilities or evidence that every object or relation is present.
The model can miss small objects and confuse colors, negation or impossible
combinations. [Base model and usage notes](https://huggingface.co/google/siglip2-base-patch16-224).

The site sends a same-origin JSON POST with `query` (up to 160 characters).
The server permits one inference at a time and at most four pending requests,
returns at most 36 ranked IDs, and includes up to 20 metadata-free, 96px
WebP previews. The browser decodes the initial prints before replacing the
current canvas. Higher-resolution variants load after typing pauses. Requests
and responses aren't cached, and `Server-Timing` exposes queue and rank times
separately from transport, decoding and painting. Queries are not logged by
the service. Do not expose its loopback port or set `PHOTO_SEARCH_PORT` on a Worker.

Run `.venv/bin/python -m unittest` here for ranking and request tests.
`CHROMIUM_PATH=/path/to/chromium pnpm --filter web test:e2e` from the repo
root tests the interface with a mocked search response and no weights.

## Find similar neighbours

The gallery's Find similar table is precomputed from the same FP32 vision
vectors, so it never starts the search service. After indexing an import:

```sh
.venv/bin/python neighbours.py "$DATA/archive.npz"
```

This checks that the index matches the live `/api/photos` order and writes
`apps/web/site/data/similar.json`: the archive's ID list with its SHA-256, the
model revision and, per photo, up to 24 neighbour positions by cosine
similarity. Neighbours below 0.70 are omitted. A candidate is skipped when it
looks like a frame already shown (the source included): cosine at least 0.97,
or at least 0.93 within ten minutes. Bursts otherwise fill the results with
one scene, and Related already shows the frames taken nearest in time. Commit
the table with the web build. Run `.venv/bin/python -m unittest` for its
tests.
