from argparse import ArgumentParser
from pathlib import Path
from threading import Thread
from time import sleep
from urllib.error import URLError
from urllib.request import urlopen
import webbrowser

import uvicorn


def open_when_ready(url):
    for _ in range(60):
        try:
            with urlopen(url, timeout=1):
                webbrowser.open(url)
                return
        except (URLError, TimeoutError):
            sleep(0.25)


def main():
    parser = ArgumentParser(description="Launch KIESIS locally.")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--open", action="store_true", help="Open KIESIS when the browser interface is ready.")
    options = parser.parse_args()
    if not (Path(__file__).resolve().parent.parent / "dist" / "index.html").is_file():
        parser.exit(2, "Build the frontend before launching. Run Start-KIESIS.ps1 -Setup.\n")
    if options.open:
        Thread(target=open_when_ready, args=(f"http://127.0.0.1:{options.port}/",), daemon=True).start()
    uvicorn.run("backend.app:create_app", factory=True, host="127.0.0.1", port=options.port,
                proxy_headers=False, access_log=False, timeout_graceful_shutdown=4)


if __name__ == "__main__":
    main()
