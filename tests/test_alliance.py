"""Tests for GET /api/alliance-layout."""

import time

import pytest
from app.utils import mightpulse
from app.utils.mightpulse import MightPulseError

PNG = b'\x89PNG\r\n\x1a\n\x00\xff'


def city(x, y, name, aid, tag, kid=347):
    return {
        'x': x,
        'y': y,
        'nick_name': name,
        'kid': kid,
        'aid': aid,
        'alliance_abbr': tag,
        'city_skin_id': 6000010,
    }


CITIES = {
    'stats': {'location_updated_at': 1798599617.6},
    'cities': [
        city(750, 610, 'Alpha', 1, 'KIW'),
        city(720, 460, 'Beta', 2, 'KlW'),
        city(10, 10, 'Visitor', 3, 'KIW', kid=348),
        city(12, 10, 'Visitor 2', 3, 'KIW', kid=348),
        city(30, 30, 'Loner', None, None),
    ],
    'alliances': [
        {'aid': 1, 'abbr': 'KIW', 'name': 'Example'},
        {'aid': 4, 'abbr': 'NEW', 'name': 'Buildings only'},
    ],
}
LAYER = {
    'a': [[4, 'NEW', 5, 2, 'Buildings only', ''], [1, 'KIW', 6, 9, 'Example', '']],
    'h': [[748, 612, 1, 1, 1, 60, -1, 0, 3]],
    'b': [[745, 612, 1, 1, 9348, -1, 3], [1, 1, 0, 0, 9467, -1, 3]],
    't': [[752, 615, 1, 4, 1, 0, 0, 0, 0]],
}


@pytest.fixture()
def upstream(monkeypatch):
    """Replace the network call; records the requested paths."""
    calls = []

    def fake_fetch(path):
        calls.append(path)
        return LAYER if path.startswith('/alliance-layer') else CITIES

    monkeypatch.setattr(mightpulse, 'fetch_json', fake_fetch)
    monkeypatch.setattr(mightpulse, 'fetch_bytes', lambda url: PNG)
    return calls


def get(client, kid='347', tag='KIW'):
    return client.get('/api/alliance-layout', query_string={'kid': kid, 'tag': tag})


def test_returns_only_the_home_alliance(client, upstream):
    r = get(client)
    assert r.status_code == 200
    assert r.get_json() == {
        'name': 'Example',
        'updated_at': 1798599617.6,
        'blocks': [
            {'kind': 'hq', 'x': 748, 'y': 612},
            {'kind': 'flag', 'x': 745, 'y': 612},
            {'kind': 'trap', 'x': 752, 'y': 615},
            {'kind': 'city', 'x': 750, 'y': 610, 'label': 'Alpha', 'skin': 6000010},
        ],
    }


def test_alliance_without_cities(client, upstream):
    assert get(client, tag='NEW').get_json()['blocks'] == [{'kind': 'flag', 'x': 1, 'y': 1}]


def test_map_is_cached_per_kingdom(client, upstream, fake_redis):
    get(client)
    get(client, tag='KlW')
    assert upstream == ['?kid=347&layers=cities&limit=50000', '/alliance-layer?kid=347']
    assert 0 < fake_redis.ttl('mp:map:v2:347') <= 3600


@pytest.mark.parametrize('tag', ['kiw', 'XXX'])
def test_unknown_or_wrong_case_tag(client, upstream, tag):
    assert get(client, tag=tag).status_code == 404


@pytest.mark.parametrize(('kid', 'tag'), [('', 'KIW'), ('abc', 'KIW'), ('0', 'KIW'), ('347', ' ')])
def test_rejects_bad_input(client, upstream, kid, tag):
    assert get(client, kid, tag).status_code == 400
    assert upstream == []


@pytest.mark.parametrize(
    ('status', 'expected', 'attempts'),
    [(401, 429, 1), (403, 429, 1), (429, 429, 1), (404, 404, 2), (502, 502, 2)],
)
def test_stops_asking_once_refused(client, monkeypatch, status, expected, attempts):
    calls = []

    def fail(path):
        calls.append(path)
        raise MightPulseError(status)

    monkeypatch.setattr(mightpulse, 'fetch_json', fail)
    assert get(client).status_code == expected
    assert get(client).status_code == expected
    assert len(calls) == attempts


def test_changed_format_is_an_upstream_error(client, monkeypatch):
    monkeypatch.setattr(mightpulse, 'fetch_json', lambda path: {'cities': []})
    assert get(client).status_code == 502


def test_skin_image_is_downloaded_once(client, fake_redis, monkeypatch):
    calls = []

    def fake_fetch(url):
        calls.append(url)
        return PNG

    monkeypatch.setattr(mightpulse, 'fetch_bytes', fake_fetch)
    for _ in range(2):
        r = client.get('/api/skins/6000010.png')
        assert (r.status_code, r.mimetype, r.data) == (200, 'image/png', PNG)
    assert calls == ['https://mightpulse.com/assets/icons/skin_icon_6000010.png']
    assert fake_redis.ttl('mp:skin:6000010') == -1  # never expires


@pytest.mark.parametrize(
    ('status', 'expected', 'attempts'), [(404, 404, 1), (403, 502, 1), (502, 502, 2)]
)
def test_skin_image_errors(client, monkeypatch, status, expected, attempts):
    calls = []

    def fail(url):
        calls.append(url)
        raise MightPulseError(status)

    monkeypatch.setattr(mightpulse, 'fetch_bytes', fail)
    for _ in range(2):
        assert client.get('/api/skins/1.png').status_code == expected
    assert len(calls) == attempts


def test_skin_image_must_be_a_png(client, monkeypatch):
    monkeypatch.setattr(mightpulse, 'fetch_bytes', lambda url: b'<html>')
    assert client.get('/api/skins/1.png').status_code == 502


@pytest.mark.parametrize('name', ['abc', '-1', '100000000'])
def test_rejects_bad_skin_ids(client, monkeypatch, name):
    monkeypatch.setattr(mightpulse, 'fetch_bytes', lambda url: pytest.fail('requested'))
    assert client.get(f'/api/skins/{name}.png').status_code == 404


def test_import_downloads_the_skins_of_the_kingdom(client, upstream, fake_redis):
    get(client)
    deadline = time.monotonic() + 5
    while not fake_redis.exists('mp:skin:6000010') and time.monotonic() < deadline:
        time.sleep(0.01)
    assert fake_redis.exists('mp:skin:6000010')


def test_only_missing_skins_are_downloaded(fake_redis, monkeypatch):
    calls = []

    def fake_fetch(url):
        calls.append(url)
        if url.endswith('_2.png'):
            raise MightPulseError(404)
        return PNG

    monkeypatch.setattr(mightpulse, 'fetch_bytes', fake_fetch)
    mightpulse.get_skin_image(fake_redis, 1)
    mightpulse.download_missing_skins(fake_redis, {1, 2, 3})
    assert [url[-6:] for url in calls] == ['_1.png', '_2.png', '_3.png']


def test_building_skin_image(client, monkeypatch):
    calls = []

    def fake_fetch(url):
        calls.append(url)
        return b'RIFF\x00'

    monkeypatch.setattr(mightpulse, 'fetch_bytes', fake_fetch)
    r = client.get('/api/skins/hq.webp')
    assert (r.status_code, r.mimetype) == (200, 'image/webp')
    assert calls == ['https://mightpulse.com/static/mapobj/hq.webp']
    assert client.get('/api/skins/other.webp').status_code == 404
    assert len(calls) == 1
