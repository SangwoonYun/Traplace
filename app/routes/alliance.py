# File: app/routes/alliance.py
"""
Alliance layout routes.

Provides:
- GET /api/alliance-layout?kid=<kingdom>&tag=<alliance> : live alliance layout
"""

from flask import Blueprint, current_app, jsonify, request

from ..extensions import get_redis
from ..utils.mightpulse import (
    REFUSED_STATUSES,
    MightPulseError,
    extract_alliance_layout,
    get_kingdom_map,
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
