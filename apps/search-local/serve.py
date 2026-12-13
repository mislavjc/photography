import argparse
import asyncio
import hashlib
import io
import os
import re
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from aiohttp import web
from tokenizers import Tokenizer

from index import REVISION


def closest(scores):
    cutoff = max(0.07, scores.max() - 0.05, scores.mean() + 2 * scores.std())
    order = np.argsort(-scores)[:36]
    return order[scores[order] >= cutoff]


class Search:
    def __init__(self, folder, index=None):
        with np.load(index or folder / "archive.npz", allow_pickle=False) as archive:
            if archive["revision"].item() != REVISION:
                raise ValueError(
                    "Rebuild the photo index with the matching vision model"
                )
            self.ids = archive["ids"].tolist()
            self.images = archive["vectors"]
            self.previews = [s.decode("ascii") for s in archive["previews"].tolist()]
        if (
            not self.ids
            or self.images.shape != (len(self.ids), 768)
            or len(self.ids) != len(self.previews)
            or not np.allclose(np.linalg.norm(self.images, axis=1), 1)
        ):
            raise ValueError("Invalid photo index")
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=64)
        self.tokenizer.enable_padding(length=64, pad_id=0, pad_token="<pad>")
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.text = ort.InferenceSession(
            folder / "text_model_quantized.onnx",
            options,
            providers=["CPUExecutionProvider"],
        )
        self.rank("a photograph")

    def rank(self, query):
        tokens = self.tokenizer.encode(query.lower()).ids
        vector = self.text.run(
            ["pooler_output"], {"input_ids": np.asarray([tokens], np.int64)}
        )[0][0]
        order = closest(self.images @ (vector / np.linalg.norm(vector)))
        return {
            "ids": [self.ids[i] for i in order],
            "previews": [self.previews[i] for i in order[:20]],
        }


def application(search, *, folder=None, digest=None):
    gate = asyncio.Lock()
    pending = 0

    async def matches(request):
        nonlocal pending
        if search is None:
            raise web.HTTPServiceUnavailable()
        if request.content_length is None or request.content_length > 1024:
            raise web.HTTPRequestEntityTooLarge(
                max_size=1024, actual_size=request.content_length or 0
            )
        if request.content_type != "application/json":
            raise web.HTTPUnsupportedMediaType()
        try:
            query = (await request.json())["query"]
        except (TypeError, ValueError, KeyError):
            raise web.HTTPBadRequest()
        if not isinstance(query, str) or not query.strip() or len(query) > 160:
            raise web.HTTPBadRequest()
        try:
            query.encode()
        except UnicodeEncodeError:
            raise web.HTTPBadRequest()
        if pending >= 4:
            raise web.HTTPTooManyRequests()
        pending += 1
        start = time.perf_counter()
        try:
            async with gate:
                if not request.transport or request.transport.is_closing():
                    raise web.HTTPRequestTimeout()
                ready = time.perf_counter()
                result = await asyncio.to_thread(search.rank, query.strip())
        finally:
            pending -= 1
        timing = f"queue;dur={(ready - start) * 1000:.2f}, rank;dur={(time.perf_counter() - ready) * 1000:.2f}"
        return web.json_response(result, headers={"Server-Timing": timing})

    async def ready(request):
        if search is None:
            return web.Response(status=503)
        return web.Response(text=digest or "ready")

    async def load(request):
        nonlocal search
        if search is not None or gate.locked():
            raise web.HTTPConflict()
        async with gate:
            data = await request.read()
            if hashlib.sha256(data).hexdigest() != digest:
                raise web.HTTPBadRequest()
            search = await asyncio.to_thread(Search, folder, io.BytesIO(data))
        return web.Response(status=204)

    app = web.Application(client_max_size=24 * 1024**2 if digest else 1024)
    if digest:
        if not re.fullmatch("[0-9a-f]{64}", digest):
            raise ValueError("Invalid index digest")
        app.router.add_put("/index", load)
    app.router.add_post("/search", matches)
    app.router.add_get("/ready", ready)
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--port", type=int, default=3261)
    parser.add_argument("--container", action="store_true")
    args = parser.parse_args()
    if args.container:
        digest = os.environ["INDEX_SHA256"]
        if not digest:
            parser.error("Missing index digest")
        app = application(None, folder=args.folder, digest=digest)
    else:
        app = application(Search(args.folder))
    web.run_app(
        app,
        host="0.0.0.0" if args.container else "127.0.0.1",
        port=args.port,
        access_log=None,
    )
