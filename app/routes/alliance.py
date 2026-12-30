# File: app/routes/alliance.py
"""
Alliance layout routes.

Provides:
- GET /api/alliance-layout?kid=<kingdom>&tag=<alliance> : live alliance layout
- GET /api/skins/<id>.png : city skin image
- GET /api/skins/<name>.webp : building skin image
"""

from flask import Blueprint, Response, current_app, jsonify, request

from ..extensions import get_redis
from ..utils.mightpulse import (
    BUILDING_SKINS,
    REFUSED_STATUSES,
    MightPulseError,
    extract_alliance_layout,
    get_kingdom_map,
    get_skin_image,
)

bp = Blueprint('alliance', __name__)


@bp.get('/api/alliance-layout')
def alliance_layout():
    """Return the buildings and cities of one alliance, in game coordinates."""
    kid = request.args.get('kid', type=int)
    tag = request.args.get('tag', '').strip()
    if kid is None or not 1 <= kid <= 99999 or not tag:
        return jsonify(error='kid and tag are required'), 400

    try:
        data = get_kingdom_map(get_redis(), kid)
    except MightPulseError as e:
        if e.status == 404:
            return jsonify(error='kingdom not found'), 404
        current_app.logger.warning('Kingdom %s map failed: %s', kid, e)
        if e.status in REFUSED_STATUSES:
            return jsonify(error='map refused, try again later'), 429
        return jsonify(error='map unavailable'), 502

    layout = extract_alliance_layout(data, tag)
    if layout is None:
        return jsonify(error='alliance not found'), 404
    return jsonify(layout)


@bp.get('/api/skins/<int:skin>.png')
@bp.get('/api/skins/<skin>.webp')
def skin_image(skin: int | str):
    """Return a skin image; same-origin, so that the PNG export can draw it.

    Cities have a numeric skin id (PNG), buildings one of BUILDING_SKINS (WebP).
    """
    is_city = isinstance(skin, int)
    if skin > 99999999 if is_city else skin not in BUILDING_SKINS:
        return jsonify(error='skin not found'), 404
    try:
        image = get_skin_image(get_redis(), skin)
    except MightPulseError as e:
        if e.status == 404:
            return jsonify(error='skin not found'), 404
        current_app.logger.warning('Skin %s failed: %s', skin, e)
        return jsonify(error='skin unavailable'), 502
    response = Response(image, mimetype='image/png' if is_city else 'image/webp')
    response.headers['Cache-Control'] = 'public, max-age=2592000'
    return response
