#!/usr/bin/env python3
"""Header-faithful static server for UX audit runs (stdlib only).

Mirrors the deployed preview _headers (Cross-Origin-Opener-Policy:
same-origin, Cross-Origin-Embedder-Policy: credentialless,
Cross-Origin-Resource-Policy: same-origin) and serves .wasm as
application/wasm. Binds 127.0.0.1 on an ephemeral port and prints the
port on stdout.
"""
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


def make_server(web_dir):
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=web_dir, **kwargs)

        def log_message(self, *args):
            pass

        def guess_type(self, path):
            if str(path).endswith(".wasm"):
                return "application/wasm"
            return super().guess_type(path)

        def end_headers(self):
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Embedder-Policy",
                             "credentialless")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            super().end_headers()

    return ThreadingHTTPServer(("127.0.0.1", 0), Handler)


if __name__ == "__main__":
    server = make_server(sys.argv[1])
    print(server.server_address[1], flush=True)
    server.serve_forever()
