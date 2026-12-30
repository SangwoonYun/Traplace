# File: app/assets.py
"""
Versioned static assets.

Serves static files under `/static/<content-hash>/...` so browsers can cache them
forever: any change to a static file changes the URL. Relative ES module imports
resolve inside the same prefix, so the whole module graph is versioned without a
bundler. Text assets are gzipped once at startup.

The plain `/static/...` route keeps working (revalidated on each request) and is
what debug mode uses, so edits show up without a restart.
"""

import gzip
import hashlib
from pathlib import Path

from flask import Flask, Response, request, url_for

_COMPRESSIBLE = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json'}


def init_assets(app: Flask) -> None:
    """Register the versioned static route and the template helpers."""
    root = Path(app.static_folder)
    files = sorted(p for p in root.rglob('*') if p.is_file())
    names = [p.relative_to(root).as_posix() for p in files]

    app.jinja_env.globals['js_modules'] = [n for n in names if n.endswith('.js')]

    if app.debug:
        app.jinja_env.globals['asset_url'] = lambda name: url_for('static', filename=name)
        return

    digest = hashlib.sha256()
    gzipped: dict[str, bytes] = {}
    for path, name in zip(files, names, strict=True):
        content = path.read_bytes()
        digest.update(f'{name}\0{len(content)}\0'.encode())
        digest.update(content)
        if path.suffix in _COMPRESSIBLE:
            gzipped[name] = gzip.compress(content, mtime=0)
    version = digest.hexdigest()[:12]

    @app.get(f'/static/{version}/<path:filename>')
    def versioned_static(filename: str) -> Response:
        if filename in gzipped and 'gzip' in request.accept_encodings:
            mimetype = _COMPRESSIBLE[Path(filename).suffix]
            response = Response(gzipped[filename], mimetype=mimetype)
            response.headers['Content-Encoding'] = 'gzip'
        else:
            response = app.send_static_file(filename)
        response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
        response.vary.add('Accept-Encoding')
        return response

    app.jinja_env.globals['asset_url'] = lambda name: url_for('versioned_static', filename=name)
