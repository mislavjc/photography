import argparse
import asyncio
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
    def __init__(self, folder):
        with np.load(folder / "archive.npz", allow_pickle=False) as archive:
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


def application(search):
    gate = asyncio.Lock()
    pending = 0

    async def matches(request):
        nonlocal pending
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
        return web.Response(text="ready")

    app = web.Application(client_max_size=1024)
    app.router.add_post("/search", matches)
    app.router.add_get("/ready", ready)
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--port", type=int, default=3261)
    args = parser.parse_args()
    web.run_app(
        application(Search(args.folder)),
        host="127.0.0.1",
        port=args.port,
        access_log=None,
    )
