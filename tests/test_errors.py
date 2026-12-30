# File: tests/test_errors.py
"""Tests for the 404/500 error handlers."""

from unittest.mock import patch


def test_expired_short_link_shows_html_page(client):
    r = client.get('/s/NOTEXIST')
    assert r.status_code == 404
    assert 'may have expired' in r.get_data(as_text=True)


def test_unknown_api_path_returns_json(client):
    r = client.get('/api/nope')
    assert r.status_code == 404
    assert r.get_json() == {'error': 'page not found'}


def test_unhandled_exception_returns_500_json_for_api(app):
    app.config['PROPAGATE_EXCEPTIONS'] = False
    with patch('app.routes.shortener.get_redis', side_effect=RuntimeError):
        r = app.test_client().post('/api/shorten', json={'url': '/'})
    assert r.status_code == 500
    assert r.get_json() == {'error': 'something went wrong'}
