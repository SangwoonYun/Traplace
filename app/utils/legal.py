# File: app/utils/legal.py
"""Loader for the translated legal documents."""

import json
from pathlib import Path


def load_legal_content(static_folder: str, lang: str) -> tuple[dict, str]:
    """Load the legal document for a language, falling back to English.

    Returns:
        The parsed document (empty if unreadable) and the language actually used.
    """
    i18n_dir = Path(static_folder) / 'i18n'
    json_path = i18n_dir / f'legal_{lang}.json'
    if not json_path.exists():
        json_path = i18n_dir / 'legal_en.json'
        lang = 'en'

    try:
        return json.loads(json_path.read_text(encoding='utf-8')), lang
    except (FileNotFoundError, json.JSONDecodeError):
        return {}, lang
