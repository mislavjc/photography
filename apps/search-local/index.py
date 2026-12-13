import argparse
import base64
import hashlib
import io
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import UUID

import numpy as np
import onnxruntime as ort
from PIL import Image

REVISION = "dedd1e35000301332db9d8d769b3c0f9d5af72ad"
MODEL = f"https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/resolve/{REVISION}"
FILES = {
    "onnx/vision_model.onnx": "c0573e3f4140c3a7c4e9cc5912bd6b26a033b46a6a8e8af26cbea262b163bcad",
    "onnx/text_model_quantized.onnx": "3a0603d3a00c05a80a6ded4743c16aaac7b1e62cdcc7e362e7ce418659b96400",
    "tokenizer.json": "cb9140fae3ac5122c972d37adf83e1248471a38147ad76f8215c8872c6fd8322",
}


def download(url):
    for attempt in range(3):
        try:
            request = Request(url, headers={"User-Agent": "photography-index/1.0"})
            with urlopen(request, timeout=90) as response:
                return response.read()
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def weights(folder, *, text_only=False):
    folder.mkdir(parents=True, exist_ok=True)
    for name, digest in FILES.items():
        if text_only and name == "onnx/vision_model.onnx":
            continue
        target = folder / Path(name).name
        if not target.exists():
            target.write_bytes(download(f"{MODEL}/{name}"))
        with target.open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() != digest:
                raise ValueError(f"Remove invalid model file: {target}")


def prepare(photo_id):
    url = f"https://r2.photos.mislavjc.com/variants/grid/webp/360/{photo_id}.webp"
    with Image.open(io.BytesIO(download(url))) as source:
        image = source.convert("RGB")
    image.info.clear()
    pixels = np.asarray(image.resize((224, 224), Image.Resampling.BILINEAR), np.float32)
    pixels *= np.float32(1 / 127.5)
    pixels -= 1
    image.thumbnail((96, 96), Image.Resampling.LANCZOS)
    preview = io.BytesIO()
    image.save(preview, "WEBP", quality=65, method=3)
    return pixels.transpose(2, 0, 1), base64.b64encode(preview.getvalue())


def build(folder, manifest):
    ids = [str(UUID(p["id"])) for p in json.loads(download(manifest))]
    if not ids or len(ids) != len(set(ids)):
        raise ValueError("Expected distinct photo IDs")
    weights(folder)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(
        folder / "vision_model.onnx", options, providers=["CPUExecutionProvider"]
    )
    vectors = []
    thumbnails = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for i in range(0, len(ids), 8):
            images, previews = zip(*pool.map(prepare, ids[i : i + 8]))
            features = session.run(
                ["pooler_output"], {"pixel_values": np.ascontiguousarray(images)}
            )[0]
            vectors.append(features / np.linalg.norm(features, axis=1, keepdims=True))
            thumbnails.extend(previews)
            if i % 128 == 0:
                print(f"Indexed {len(thumbnails)}/{len(ids)}", flush=True)
    matrix = np.concatenate(vectors)
    if not np.isfinite(matrix).all():
        raise ValueError("Invalid photo embeddings")
    temp = folder / "building.npz"
    np.savez_compressed(
        temp, ids=ids, vectors=matrix, previews=thumbnails, revision=REVISION
    )
    temp.replace(folder / "archive.npz")
    print(f"Indexed {len(ids)} photos")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--text-only", action="store_true")
    parser.add_argument("--manifest", default="https://photos.mislavjc.com/api/photos")
    args = parser.parse_args()
    if args.text_only:
        weights(args.folder, text_only=True)
    else:
        build(args.folder, args.manifest)
