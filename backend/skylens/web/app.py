"""Flask application factory: JSON API under ``/api`` plus the built React front end."""

from __future__ import annotations

import logging
import os
from pathlib import Path

from flask import Flask, jsonify, send_from_directory
from flask.json.provider import DefaultJSONProvider
from werkzeug.exceptions import HTTPException

from skylens import __version__, config
from skylens.serialize import jsonable
from skylens.utils import AppError, get_logger
from skylens.web import data
from skylens.web.security import error, install_cors

logger = get_logger()


class _Provider(DefaultJSONProvider):
    """Strict JSON: NaN/inf/numpy/pandas values are cleaned before encoding."""

    def dumps(self, obj, **kwargs):
        return super().dumps(jsonable(obj), **kwargs)


def create_app(test_config: dict | None = None) -> Flask:
    app = Flask(__name__, static_folder=None)
    app.json_provider_class = _Provider
    app.json = _Provider(app)
    app.config.update(MAX_CONTENT_LENGTH=1 * 1024 * 1024, JSON_SORT_KEYS=False)
    if test_config:
        app.config.update(test_config)

    install_cors(app)

    from skylens.web.routes import (airlines, airports, dashboard, eda, etl, flights, geo, reports, settings,
                                    system, weather)
    for module in (system, etl, eda, flights, airports, airlines, dashboard, geo, weather, reports, settings):
        app.register_blueprint(module.bp, url_prefix="/api")

    @app.errorhandler(AppError)
    def _app_error(exc):
        return error(502, type(exc).__name__, str(exc))

    @app.errorhandler(HTTPException)
    def _http_error(exc):
        if exc.code and exc.code >= 400:
            return error(exc.code, (exc.name or "error").lower().replace(" ", "_"), exc.description or exc.name)
        return exc

    @app.errorhandler(Exception)
    def _unexpected(exc):
        logger.exception("Unhandled error")
        return error(500, "internal_error", "Unexpected server error. Details are in the server log.")

    # ---- front end (built by `npm run build` in frontend/) ------------------------------
    dist = Path(app.config.get("FRONTEND_DIST") or config.FRONTEND_DIST).resolve()

    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def spa(path: str):
        if path.startswith("api/"):
            return error(404, "not_found", "Unknown API endpoint.")
        if not dist.exists():
            return jsonify({"service": "SkyLens API", "version": __version__,
                            "message": "The front end is not built. Run `npm run build` in frontend/ "
                                       "(or use the Vite/esbuild dev server). The API is available under /api."}), 200
        target = dist / path
        if path and target.is_file() and dist in target.resolve().parents:
            resp = send_from_directory(dist, path)
            if path.startswith("assets/"):
                resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            return resp
        resp = send_from_directory(dist, "index.html")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    if not app.config.get("TESTING_SKIP_DB_INIT"):
        data.ensure_database()
    return app
