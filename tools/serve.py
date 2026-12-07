"""Local dev server for the browser build.

- serves web/ with the cross-origin isolation headers that SharedArrayBuffer (wasm threads) needs
- serves the game's Content folder under /content/ plus /content/manifest.json, which the page
  uses to copy the assets into the browser's persistent storage (OPFS) on first run

usage: python tools/serve.py --content <path to Terraria/Content> [--port 8080]
"""
import argparse
import http.server
import json
import mimetypes
import os
import posixpath
import socketserver
import sys
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, 'web')

mimetypes.add_type('application/wasm', '.wasm')
mimetypes.add_type('text/javascript', '.mjs')
mimetypes.add_type('text/javascript', '.js')
mimetypes.add_type('application/json', '.json')
mimetypes.add_type('application/octet-stream', '.dat')


def build_manifest(content_dir):
    files = []
    total = 0
    for base, _dirs, names in os.walk(content_dir):
        for name in names:
            full = os.path.join(base, name)
            rel = os.path.relpath(full, content_dir).replace(os.sep, '/')
            size = os.path.getsize(full)
            files.append([rel, size])
            total += size
    files.sort()
    return {'version': f'{len(files)}-{total}', 'total': total, 'files': files}


class Handler(http.server.SimpleHTTPRequestHandler):
    content_dir = None
    manifest = None

    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        if self.path.startswith('/content/') or '/_framework/' in self.path:
            self.send_header('Cache-Control', 'no-cache')
        else:
            self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def translate_path(self, path):
        path = urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        path = posixpath.normpath(path)
        if path == '/content' or path.startswith('/content/'):
            base, rest = self.content_dir, path[len('/content'):]
        else:
            base, rest = WEB, path
        parts = [p for p in rest.split('/') if p and p not in ('.', '..')]
        return os.path.join(base, *parts)

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path == '/content/manifest.json':
            body = json.dumps(self.manifest).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def log_message(self, fmt, *args):
        if args and isinstance(args[0], str) and ('/content/' in args[0] and ' 200 ' in ' '.join(map(str, args))):
            return  # thousands of asset fetches on first run
        sys.stderr.write('%s\n' % (fmt % args))


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--content', required=True, help='path to the Terraria Content folder')
    ap.add_argument('--port', type=int, default=8080)
    ap.add_argument('--host', default='127.0.0.1')
    args = ap.parse_args()
    if not os.path.isfile(os.path.join(args.content, 'Images', 'Item_1.xnb')):
        sys.exit(f'{args.content} does not look like a Terraria Content folder')
    Handler.content_dir = os.path.abspath(args.content)
    Handler.manifest = build_manifest(Handler.content_dir)
    print(f"Content: {len(Handler.manifest['files'])} files, {Handler.manifest['total'] / 1e6:.0f} MB")
    print(f'Serving http://{args.host}:{args.port}/')
    Server((args.host, args.port), Handler).serve_forever()


if __name__ == '__main__':
    main()
