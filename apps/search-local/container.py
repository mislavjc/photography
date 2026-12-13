import os
from pathlib import Path

from aiohttp import web

from serve import application


def main():
    digest = os.environ["INDEX_SHA256"]
    folder = Path("runtime")
    app = application(None, folder=folder, digest=digest)
    web.run_app(app, host="0.0.0.0", port=3261, access_log=None)


if __name__ == "__main__":
    main()
