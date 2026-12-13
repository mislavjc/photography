import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from vocabulary import encode


def main():
    digest = os.environ["INDEX_SHA256"]
    folder = Path("runtime")
    with ProcessPoolExecutor(max_workers=1) as pool:
        pool.submit(encode, folder, "a photograph")

        from aiohttp import web

        from serve import application

        def tokens(query):
            return pool.submit(encode, folder, query).result(timeout=10)

        app = application(None, folder=folder, digest=digest, tokens=tokens)
        web.run_app(app, host="0.0.0.0", port=3261, access_log=None)


if __name__ == "__main__":
    main()
