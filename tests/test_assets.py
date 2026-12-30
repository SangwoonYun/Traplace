# File: tests/test_assets.py
"""Tests for versioned static assets."""

import gzip
import re
from pathlib import Path

from app import create_app


def index_urls(client):
    html = client.get('/').get_data(as_text=True)
    return re.findall(r'(?:src|href)="(/static/[^"]+)"', html)


def test_index_assets_exist_and_are_immutable(client):
    urls = index_urls(client)
    assert any(u.endswith('/js/main.js') for u in urls)
    for url in urls:
        r = client.get(url)
        assert r.status_code == 200, url
        assert 'immutable' in r.headers['Cache-Control'], url


def test_text_assets_are_gzipped_only_when_accepted(app, client):
    url = next(u for u in index_urls(client) if u.endswith('/js/main.js'))
    source = (Path(app.static_folder) / 'js/main.js').read_bytes()

    zipped = client.get(url, headers={'Accept-Encoding': 'gzip'})
    assert zipped.headers['Content-Encoding'] == 'gzip'
    assert zipped.mimetype == 'text/javascript'
    assert 'Accept-Encoding' in zipped.headers['Vary']
    assert gzip.decompress(zipped.data) == source

    plain = client.get(url)
    assert 'Content-Encoding' not in plain.headers
    assert plain.data == source


def test_unknown_version_or_file_is_not_cached_forever(client):
    main = next(u for u in index_urls(client) if u.endswith('/js/main.js'))
    for url in ('/static/000000000000/js/main.js', main.replace('main.js', 'nope.js')):
        r = client.get(url)
        assert r.status_code == 404
        assert 'immutable' not in r.headers.get('Cache-Control', '')


def test_debug_mode_uses_plain_static_urls():
    client = create_app('development').test_client()
    assert '/static/js/main.js' in index_urls(client)
