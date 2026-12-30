# File: app/routes/policies.py
"""
Legal pages routes with i18n support.

Provides:
- GET /privacy : Privacy Policy page (multilingual)
- GET /terms   : Terms of Service page (multilingual)
"""

from datetime import date

from flask import Blueprint, abort, current_app, render_template, request

from ..utils.legal import load_legal_content

bp = Blueprint('policies', __name__)

# Supported languages (matches i18n system)
SUPPORTED_LANGS = [
    'en',
    'ko',
    'zh-CN',
    'zh-TW',
    'ja',
    'fr',
    'de',
    'es',
    'it',
    'pl',
    'pt',
    'tr',
    'ar',
    'th',
    'id',
]

# Date format by language
DATE_FORMATS = {
    'en': '%B %d, %Y',
    'ko': '%Y년 %m월 %d일',
    'zh-CN': '%Y年%m月%d日',
    'zh-TW': '%Y年%m月%d日',
    'ja': '%Y年%m月%d日',
    'fr': '%d %B %Y',
    'de': '%d. %B %Y',
    'es': '%d de %B de %Y',
    'it': '%d %B %Y',
    'pl': '%d %B %Y',
    'pt': '%d de %B de %Y',
    'tr': '%d %B %Y',
    'ar': '%d %B %Y',
    'th': '%d %B %Y',
    'id': '%d %B %Y',
}


def _render_legal(page_type: str):
    """Render a legal page ('privacy' or 'terms') in the requested language."""
    lang = request.args.get('lang', 'en')
    if lang not in SUPPORTED_LANGS:
        lang = 'en'

    document, lang = load_legal_content(current_app.static_folder, lang)
    content = document.get(page_type)
    if not content:
        abort(500, 'Legal content not available')

    # Format the stored revision date (falls back to today if missing)
    try:
        revision_date = date.fromisoformat(document.get('last_updated') or '')
    except ValueError:
        revision_date = date.today()

    return render_template(
        'legal.html',
        lang=lang,
        page_title=content['title'],
        data=content,
        footer=document.get('footer'),
        last_updated=revision_date.strftime(DATE_FORMATS[lang]),
        is_machine_translated=lang not in ('en', 'ko'),
    )


@bp.get('/privacy')
def privacy():
    """Render the Privacy Policy page with i18n support."""
    return _render_legal('privacy')


@bp.get('/terms')
def terms():
    """Render the Terms of Service page with i18n support."""
    return _render_legal('terms')
