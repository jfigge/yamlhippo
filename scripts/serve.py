#!/usr/bin/env python3
#
# Copyright 2026 Jason Figge
#
# This file is part of YamlHippo.
#
# YamlHippo is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free
# Software Foundation, either version 3 of the License, or (at your option)
# any later version.
#
# YamlHippo is distributed in the hope that it will be useful, but WITHOUT
# ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
# FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
# more details.
#
# You should have received a copy of the GNU General Public License along
# with YamlHippo. If not, see <https://www.gnu.org/licenses/>.

"""serve.py — `make serve`: `python3 -m http.server`, minus the stale code.

The stock server sends Last-Modified but no Cache-Control, so the browser
caches the ES modules on its own heuristic (a tenth of the file's age) and a
normal reload keeps running the old ones: edit smart-paste.js, reload, and the
page still behaves as before until a hard reload. This tells the browser not
to store anything, so a reload always runs what is on disk.

    python3 scripts/serve.py [--reload] [--open] PORT DIRECTORY

--open opens the page in the default browser. --reload (both: `make debug`)
reloads every open page when a file under DIRECTORY changes: each HTML page is
served with a script added, reload.js, which listens for changes on an event
stream. The files on disk are not touched, so nothing of this is published.
"""

import argparse
import errno
import functools
import hashlib
import http.server
import io
import os
import sys
import threading
import time
import urllib.parse
import webbrowser

RELOAD_JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "reload.js")
RELOAD_JS_URL = "/__debug/reload.js"
EVENTS_URL = "/__debug/events"

POLL_SECONDS = 0.3

# A comment is sent down an idle event stream this often, which is also how a
# page that has gone away is noticed.
KEEPALIVE_SECONDS = 15


class NoStoreHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def scan(root):
    """A stamp of every file under `root`: it changes when any of them does."""
    digest = hashlib.sha1()
    for folder, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        for name in sorted(names):
            if name.startswith(".") or name.endswith(("~", ".swp")):
                continue
            path = os.path.join(folder, name)
            try:
                info = os.stat(path)
            except OSError:
                continue  # Gone since it was listed: an editor's atomic save.
            digest.update(f"{path}\0{info.st_mtime_ns}\0{info.st_size}\0".encode("utf-8", "surrogateescape"))
    return digest.hexdigest()


class Watcher:
    """Polls `root`, and publishes its stamp once a change has settled."""

    def __init__(self, root):
        self.root = root
        self.stamp = scan(root)
        self.changed = threading.Condition()

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        last = self.stamp
        while True:
            time.sleep(POLL_SECONDS)
            stamp = scan(self.root)
            # Two scans that agree: a checkout, many files, is one change.
            if stamp == last and stamp != self.stamp:
                with self.changed:
                    self.stamp = stamp
                    self.changed.notify_all()
            last = stamp

    def wait(self, seen, timeout):
        """The stamp, as soon as it is not `seen`, or after `timeout` seconds."""
        with self.changed:
            self.changed.wait_for(lambda: self.stamp != seen, timeout)
            return self.stamp


class ReloadHandler(NoStoreHandler):
    def __init__(self, *args, watcher, **kwargs):
        self.watcher = watcher
        super().__init__(*args, **kwargs)

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path == EVENTS_URL:
            self.send_events()
        else:
            super().do_GET()

    def send_head(self):
        url_path = urllib.parse.urlsplit(self.path).path
        if url_path == RELOAD_JS_URL:
            with open(RELOAD_JS, "rb") as f:
                return self.send_bytes(f.read(), "text/javascript; charset=utf-8")

        path = self.translate_path(self.path)
        # A directory without its slash is left to be redirected.
        if os.path.isdir(path) and url_path.endswith("/"):
            path = os.path.join(path, "index.html")
        if not path.endswith(".html"):
            return super().send_head()
        stamp = self.watcher.stamp  # Before the read: a change in between reloads.
        try:
            with open(path, "rb") as f:
                page = f.read()
        except OSError:
            return super().send_head()
        # Ahead of the app's module, which is deferred. A file, not inline: the
        # page's CSP allows no inline script.
        script = f'<script src="{RELOAD_JS_URL}?v={stamp}"></script>\n</head>'
        return self.send_bytes(page.replace(b"</head>", script.encode(), 1), "text/html; charset=utf-8")

    def send_bytes(self, body, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        return io.BytesIO(body)

    def send_events(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        seen = None
        try:
            while True:
                stamp = self.watcher.wait(seen, KEEPALIVE_SECONDS)
                self.wfile.write(f"data: {stamp}\n\n".encode() if stamp != seen else b":\n\n")
                self.wfile.flush()
                seen = stamp
        except (BrokenPipeError, ConnectionResetError):
            pass  # The page was closed, or reloaded.


def main():
    parser = argparse.ArgumentParser(description="Serve a directory with caching off.")
    parser.add_argument("--reload", action="store_true", help="reload open pages when a file changes")
    parser.add_argument("--open", action="store_true", help="open the page in the default browser")
    parser.add_argument("port", type=int)
    parser.add_argument("root", metavar="directory")
    args = parser.parse_args()

    if args.reload:
        watcher = Watcher(args.root)
        handler = functools.partial(ReloadHandler, watcher=watcher, directory=args.root)
    else:
        handler = functools.partial(NoStoreHandler, directory=args.root)
    try:
        httpd = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError as err:
        if err.errno != errno.EADDRINUSE:
            raise
        sys.exit(f"Port {args.port} is already in use: stop what is using it, or choose another with PORT=…")

    with httpd:
        url = f"http://localhost:{args.port}/"
        how = "reloading on changes" if args.reload else "no caching"
        print(f"Serving {args.root} at {url} ({how}; Ctrl-C to stop)", flush=True)
        if args.reload:
            watcher.start()
        if args.open:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
