# File: app/__init__.py
"""
Application factory.

Creates and configures the Flask application using an environment-aware configuration.
"""

import os

from flask import Flask, jsonify, render_template, request

from .assets import init_assets
from .config import get_config
from .extensions import init_extensions
from .routes.alliance import bp as alliance_bp
from .routes.core import bp as core_bp
from .routes.policies import bp as policies_bp
from .routes.shortener import bp as shortener_bp

__all__ = ['create_app']


def create_app(env: str | None = None) -> Flask:
    """Create and configure the Flask application.

    Args:
        env: Explicit configuration name (e.g., 'development', 'production').
            If None, falls back to the ENV environment variable (default: 'development').

    Returns:
        A configured Flask application instance.
    """
    if env is None:
        env = os.getenv('ENV', 'development')

    app = Flask(__name__, template_folder='templates')
    app.config.from_object(get_config(env))

    # Initialize extensions (DB, cache, login, etc.)
    init_extensions(app)
    init_assets(app)

    # Register blueprints
    app.register_blueprint(alliance_bp)
    app.register_blueprint(core_bp)
    app.register_blueprint(policies_bp)
    app.register_blueprint(shortener_bp)

    @app.errorhandler(404)
    def not_found(_error):
        return _error_response(404, 'Page not found', 'This link may have expired or be mistyped.')

    @app.errorhandler(500)
    def server_error(_error):
        return _error_response(500, 'Something went wrong', 'Please try again in a moment.')

    return app


def _error_response(status: int, title: str, message: str):
    """Return JSON for API clients and a small HTML page for everyone else."""
    if request.path.startswith('/api/'):
        return jsonify(error=title.lower()), status
    return render_template('error.html', title=title, message=message), status
