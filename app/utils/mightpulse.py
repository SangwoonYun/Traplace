# File: app/utils/mightpulse.py
"""
Reader for the kingdom map of the MightPulse website (https://mightpulse.com/map).

These are the site's own, undocumented endpoints: they can change or start to
refuse requests at any time. Maps are cached in Redis and shared by all visitors,
and once the site refuses a request (browser check, rate limit) we stop asking
for a while instead of trying to get around it. Skin images never change, so each
one is downloaded once and kept in Redis for good.
"""

import base64
import gzip
import json
from collections import Counter
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import redis

API_URL = 'https://mightpulse.com/api/map'
CITY_SKIN_URL = 'https://mightpulse.com/assets/icons/skin_icon_{}.png'
BUILDING_SKIN_URL = 'https://mightpulse.com/static/mapobj/{}.webp'
TIMEOUT_SECONDS = 12  # two requests must fit in the gunicorn worker timeout
CACHE_TTL_SECONDS = 60 * 60
CACHE_KEY_PREFIX = 'mp:map:v2:'  # change it when the cached fields change
SKIN_KEY_PREFIX = 'mp:skin:'
PAUSE_KEY = 'mp:paused'
PAUSE_SECONDS = 10 * 60
REFUSED_STATUSES = {401, 403, 429}
IMAGE_SIGNATURES = (b'\x89PNG\r\n\x1a\n', b'RIFF')  # PNG, WebP
BUILDING_SKINS = {
    'hq',
    'banner',
    'trap',
    'castle',
    'fortress',
    'sanctuary',
    'turret_xbow_n',
    'turret_xbow_e',
    'turret_xbow_s',
    'turret_xbow_w',
}


class MightPulseError(Exception):
    """The site did not answer; `status` is its HTTP status (502 if unreachable)."""

    def __init__(self, status: int):
        super().__init__(f'MightPulse error {status}')
        self.status = status


def fetch_bytes(url: str) -> bytes:
    """Request one file of the site."""
    request = Request(
        url,
        headers={'Accept-Encoding': 'gzip', 'User-Agent': 'kingdom-map-client/1.0'},
    )
    try:
        with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read()
            if response.headers.get('Content-Encoding') == 'gzip':
                body = gzip.decompress(body)
        return body
    except HTTPError as e:
        raise MightPulseError(e.code) from e
    except OSError as e:
        raise MightPulseError(502) from e


def fetch_json(path: str) -> dict:
    """Request one JSON document below API_URL."""
    try:
        return json.loads(fetch_bytes(f'{API_URL}{path}'))
    except ValueError as e:
        raise MightPulseError(502) from e


def fetch_kingdom_map(kid: int) -> dict:
    """Request the cities and alliance buildings of a kingdom, keeping what we use."""
    cities = fetch_json(f'?kid={kid}&layers=cities&limit=50000')
    layer = fetch_json(f'/alliance-layer?kid={kid}')

    # Layer rows are arrays: a = [aid, tag, ...], h/b/t = [x, y, index into a, ...]
    owners = [row[0] for row in layer.get('a', [])]
    return {
        'kid': kid,
        'updated_at': cities['stats']['location_updated_at'],
        'alliances': [
            {'aid': a['aid'], 'tag': a['abbr'], 'name': a['name']} for a in cities['alliances']
        ],
        'cities': [
            {
                'x': c['x'],
                'y': c['y'],
                'name': c['nick_name'],
                'kid': c['kid'],
                'aid': c['aid'],
                'tag': c['alliance_abbr'],
                'skin': c.get('city_skin_id'),
            }
            for c in cities['cities']
        ],
        'buildings': [
            {'kind': kind, 'x': row[0], 'y': row[1], 'aid': owners[row[2]]}
            for kind, rows in (('hq', 'h'), ('flag', 'b'), ('trap', 't'))
            for row in layer.get(rows, [])
        ],
    }


def get_kingdom_map(r: redis.Redis, kid: int) -> dict:
    """Return a kingdom map, from the cache when possible."""
    key = f'{CACHE_KEY_PREFIX}{kid}'
    cached = r.get(key)
    if cached:
        return json.loads(cached)
    if r.exists(PAUSE_KEY):
        raise MightPulseError(429)

    try:
        data = fetch_kingdom_map(kid)
    except MightPulseError as e:
        if e.status in REFUSED_STATUSES:
            r.set(PAUSE_KEY, e.status, ex=PAUSE_SECONDS)
        raise
    except (KeyError, IndexError, TypeError) as e:  # the site changed its format
        raise MightPulseError(502) from e

    r.set(key, json.dumps(data), ex=CACHE_TTL_SECONDS)
    skin_ids = {c['skin'] for c in data['cities'] if c['skin']}
    Thread(target=download_missing_skins, args=(r, skin_ids | BUILDING_SKINS), daemon=True).start()
    return data


def download_missing_skins(r: redis.Redis, skins: set[int | str]) -> None:
    """Download the skins we do not have yet, one at a time."""
    for skin in skins:
        if r.exists(f'{SKIN_KEY_PREFIX}{skin}'):
            continue
        try:
            get_skin_image(r, skin)
        except MightPulseError as e:
            if e.status != 404:
                return  # the site is refusing or down; retried when a skin is shown


def get_skin_image(r: redis.Redis, skin: int | str) -> bytes:
    """Return the image of a skin, downloading it only if we do not have it.

    `skin` is a city skin id (PNG) or one of BUILDING_SKINS (WebP).
    """
    key = f'{SKIN_KEY_PREFIX}{skin}'
    cached = r.get(key)
    if cached is not None:
        if not cached:  # known not to exist
            raise MightPulseError(404)
        return base64.b64decode(cached)
    if r.exists(PAUSE_KEY):
        raise MightPulseError(429)

    try:
        url = BUILDING_SKIN_URL if skin in BUILDING_SKINS else CITY_SKIN_URL
        image = fetch_bytes(url.format(skin))
    except MightPulseError as e:
        if e.status in REFUSED_STATUSES:
            r.set(PAUSE_KEY, e.status, ex=PAUSE_SECONDS)
        elif e.status == 404:
            r.set(key, '', ex=CACHE_TTL_SECONDS)
        raise
    if not image.startswith(IMAGE_SIGNATURES):
        raise MightPulseError(502)

    # The Redis client decodes responses to str, so the image is stored as text
    r.set(key, base64.b64encode(image))
    return image


def extract_alliance_layout(data: dict, tag: str) -> dict | None:
    """Pick one alliance's cities and buildings; None if the tag is not on the map.

    Tags are case-sensitive: "TMD" and "tmd" can be two alliances of one kingdom.
    """
    # During KvK the visiting kingdom may have the same tag: prefer the home one
    aids = Counter()
    for city in data['cities']:
        if city['tag'] == tag:
            aids[city['aid']] += 1 if city['kid'] == data['kid'] else 0
    if aids:
        aid = aids.most_common(1)[0][0]
    else:
        aid = next((a['aid'] for a in data['alliances'] if a['tag'] == tag), None)
    if aid is None:
        return None

    blocks = [
        {'kind': b['kind'], 'x': b['x'], 'y': b['y']} for b in data['buildings'] if b['aid'] == aid
    ]
    blocks += [
        {'kind': 'city', 'x': c['x'], 'y': c['y'], 'label': c['name'], 'skin': c['skin']}
        for c in data['cities']
        if c['aid'] == aid
    ]
    name = next((a['name'] for a in data['alliances'] if a['aid'] == aid), None)
    return {'name': name, 'updated_at': data['updated_at'], 'blocks': blocks}
