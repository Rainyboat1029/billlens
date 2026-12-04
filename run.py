#!/usr/bin/env python3
"""BillLens launcher — one command, `python3 run.py`, brings the prototype up.

What it does:
  1. serves the project over local HTTP (opening via file:// does not work:
     fetch() and the API call are both blocked) — when the poster sits one level up
     (FinalArtefacts/poster.html), the server starts at that folder and the app is at
     /billlens/, so the poster link keeps working
  2. picks a port that actually binds (8791 by default, shifts along if taken)
  3. opens your default browser
  4. Ctrl+C stops it

Usage:
  python3 run.py                  default 127.0.0.1:8791, opens the browser
  python3 run.py -p 9000          pick a port
  python3 run.py --no-open        serve only, do not open a browser
  python3 run.py --host 0.0.0.0   reachable from the dorm LAN (do not share ledgers)
"""

from __future__ import annotations

import argparse
import http.server
import os
import socket
import socketserver
import sys
import threading
import urllib.request
import webbrowser

if sys.version_info < (3, 7):
    sys.exit("x BillLens needs Python 3.7 or newer — this is %s" % sys.version.split()[0])
try:  # redirected output on a non-UTF-8 console should not kill the server
    sys.stdout.reconfigure(errors="replace")
except Exception:
    pass

APP_DIR = os.path.dirname(os.path.abspath(__file__))
# The project lives in FinalArtefacts/billlens/ with the poster one level up. When a
# poster.html sits beside this folder, serve the parent so ../poster.html resolves,
# and keep the app itself under /billlens/.
SERVE_DIR = APP_DIR
BASE_PATH = "/"
_parent = os.path.dirname(APP_DIR)
if os.path.isfile(os.path.join(_parent, "poster.html")):
    SERVE_DIR = _parent
    BASE_PATH = "/" + os.path.basename(APP_DIR) + "/"
DEFAULT_PORT = 8791
PORT_TRIES = 20
MARKER = "BillLens"


def already_running(url: str) -> bool:
    """Is this app already being served on that port?"""
    try:
        with urllib.request.urlopen(url + "index.html", timeout=0.8) as resp:
            return resp.status == 200 and MARKER in resp.read(4096).decode("utf-8", "replace")
    except Exception:
        return False


class Handler(http.server.SimpleHTTPRequestHandler):
    """Static files, cache off, so an edit shows up on refresh."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=SERVE_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def log_message(self, fmt, *args):
        # only errors, so a normal 200 does not flood the terminal
        status = str(args[1]) if len(args) > 1 else ""
        if status[:1] in ("4", "5"):
            super().log_message(fmt, *args)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def port_taken(host: str, port: int) -> bool:
    """Anything listening counts as taken (more reliable than try-bind: on macOS
    IPv4 and IPv6 can bind separately)."""
    target = "127.0.0.1" if host in ("0.0.0.0", "::", "") else host
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.25)
        return probe.connect_ex((target, port)) == 0


def bind(host: str, want: int):
    """Really bind; a port only counts once the bind succeeds. Returns (server, port)."""
    last_error = None
    for port in range(want, want + PORT_TRIES):
        if port_taken(host, port):
            continue
        try:
            return Server((host, port), Handler), port
        except OSError as exc:
            last_error = exc
    try:
        return Server((host, 0), Handler), 0  # let the OS pick one
    except OSError:
        raise last_error or OSError("no port available")


def build_url(host: str, port: int) -> str:
    return f"http://{'127.0.0.1' if host in ('0.0.0.0', '::', '') else host}:{port}{BASE_PATH}"


def banner(url: str, reused: bool) -> str:
    head = "already running, opening it" if reused else "started"
    return f"""
  BillLens · PSP002 Studio 8 / Group 16
  {head}: {url}
  · gear icon (top right) to enter a DeepSeek API key (stored only in this browser's localStorage)
  · runs without a key too: in settings, choose "Run the rule-based version"
  · Ctrl+C to stop
"""


def main() -> int:
    parser = argparse.ArgumentParser(description="Start the BillLens prototype")
    parser.add_argument("-p", "--port", type=int, default=DEFAULT_PORT, help=f"preferred port (default {DEFAULT_PORT})")
    parser.add_argument("--host", default="127.0.0.1", help="address to listen on (default 127.0.0.1)")
    parser.add_argument("--no-open", action="store_true", help="do not open a browser")
    args = parser.parse_args()

    if not os.path.isfile(os.path.join(APP_DIR, "index.html")):
        print(f"x no index.html in this directory: {APP_DIR}", file=sys.stderr)
        return 1

    # left over from last time and still running: do not start a second server
    probe_url = build_url(args.host, args.port)
    if already_running(probe_url):
        print(banner(probe_url, reused=True), flush=True)
        if not args.no_open:
            webbrowser.open(probe_url)
        print("· served by the earlier process; close that terminal to stop it", flush=True)
        return 0

    try:
        httpd, port = bind(args.host, args.port)
    except OSError as exc:
        print(f"x could not start a server: {exc}", file=sys.stderr)
        return 1

    if port == 0:  # the OS picked one; read back the real number
        port = httpd.server_address[1]
    if port != args.port:
        print(f"· port {args.port} is taken, using {port} instead", flush=True)

    url = build_url(args.host, port)
    print(banner(url, reused=False), flush=True)

    if not args.no_open:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n· stopped", flush=True)
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
