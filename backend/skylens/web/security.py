"""Access control for state-changing / quota-consuming endpoints, and CORS.

Policy
------
* Read-only endpoints are public.
* Endpoints that change data or spend API quota (run ETL, replay archive, live status lookup,
  edit settings) need the shared secret ``ADMIN_TOKEN`` in the ``X-Admin-Token`` header when it is configured.
* With no ADMIN_TOKEN: allowed in development, refused when ``SKYLENS_ENV=production`` (secure by default).
"""

from __future__ import annotations

import hmac
from functools import wraps

from flask import Flask, jsonify, request

from skylens import config


def auth_mode() -> str:
    if config.ADMIN_TOKEN:
        return "token"
    return "locked" if config.IS_PRODUCTION else "open"


def error(status: int, code: str, message: str, **extra):
    body = {"error": {"code": code, "message": message, **extra}}
    return jsonify(body), status


def check_admin():
    """Return an error response when the caller may not perform a protected action, else ``None``."""
    mode = auth_mode()
    if mode == "open":
        return None
    if mode == "locked":
        return error(403, "actions_disabled",
                     "This action is disabled: the server runs in production without ADMIN_TOKEN configured.")
    supplied = request.headers.get("X-Admin-Token", "")
    if not hmac.compare_digest(supplied.encode(), config.ADMIN_TOKEN.encode()):
        return error(401, "admin_token_required",
                     "This action needs the admin token (X-Admin-Token header)." if not supplied
                     else "The admin token is not correct.")
    return None


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        denied = check_admin()
        return denied if denied is not None else fn(*args, **kwargs)
    return wrapper


def install_cors(app: Flask) -> None:
    """Allow only the origins listed in CORS_ORIGINS (none by default: same-origin hosting needs no CORS)."""
    @app.after_request
    def _cors(resp):
        origin = request.headers.get("Origin")
        if origin and origin in config.CORS_ORIGINS:
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Vary"] = "Origin"
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type, X-Admin-Token"
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
        return resp

    @app.route("/api/<path:_p>", methods=["OPTIONS"])
    def _preflight(_p):
        return ("", 204)
