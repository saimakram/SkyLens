"""Settings and API configuration.

Secrets never leave the server: the API reports only *whether* a key is configured and a masked form. Keys can be edited
from the UI only outside production (they are written to the git-ignored ``.env``); in production they come from the
host's environment variables.
"""

from __future__ import annotations

import re

from flask import Blueprint, jsonify, request

from skylens import config
from skylens.providers import status as status_provider
from skylens.providers.http import scrub
from skylens.web.security import admin_required, auth_mode, error

bp = Blueprint("settings", __name__)


def _key_error(key: str, provider: str):
    if key.lower().startswith(("http://", "https://")) or "/" in key:
        return f"That looks like a web address. Paste only the {provider} API key itself, not a URL."
    if len(key) < 8 or any(ch.isspace() for ch in key):
        return f"The {provider} API key looks invalid (at least 8 characters, no spaces)."
    return None


def _snapshot() -> dict:
    return {
        "editable": not config.IS_PRODUCTION, "environment": config.SKYLENS_ENV, "auth_mode": auth_mode(),
        "aviationstack": {"configured": config.api_key_configured(), "masked": config.masked_api_key(),
                          "base_url": config.AVIATIONSTACK_BASE_URL, "env_var": "AVIATIONSTACK_API_KEY"},
        "weather": {"enabled": config.ENABLE_WEATHER_LOOKUP, "label": config.WEATHER_LABEL,
                    "latitude": config.WEATHER_LATITUDE, "longitude": config.WEATHER_LONGITUDE},
        "request": {"timeout_s": config.REQUEST_TIMEOUT, "max_retries": config.MAX_RETRIES,
                    "default_limit": config.DEFAULT_RECORD_LIMIT},
    }


@bp.get("/settings")
def get_settings():
    return jsonify(_snapshot())


def _coord(raw, low, high, name):
    raw = ("" if raw is None else str(raw)).strip()
    if not raw:
        return None, None
    try:
        v = float(raw)
    except ValueError:
        return None, f"{name} must be a number."
    if not low <= v <= high:
        return None, f"{name} must be between {low} and {high}."
    return f"{v:.4f}", None


@bp.put("/settings")
@admin_required
def put_settings():
    if config.IS_PRODUCTION:
        return error(403, "read_only", "Settings are read-only in production. Set environment variables on the host instead.")
    body = request.get_json(silent=True) or {}
    values, problems = {}, []
    for field, env, provider in (("aviationstack_key", "AVIATIONSTACK_API_KEY", "AviationStack"),):
        key = (body.get(field) or "").strip()
        if key:
            err = _key_error(key, provider)
            problems.append(err) if err else values.__setitem__(env, key)
    w = body.get("weather")
    if isinstance(w, dict):
        lat, e1 = _coord(w.get("latitude"), -90, 90, "Latitude")
        lon, e2 = _coord(w.get("longitude"), -180, 180, "Longitude")
        problems += [e for e in (e1, e2) if e]
        if (lat is None) != (lon is None) and not problems:
            problems.append("Enter both latitude and longitude, or leave both blank.")
        values.update({"ENABLE_WEATHER_LOOKUP": "1" if w.get("enabled", True) else "0",
                       "WEATHER_LABEL": (w.get("label") or "Monitored location").strip()[:60],
                       "WEATHER_LATITUDE": lat, "WEATHER_LONGITUDE": lon})
    if problems:
        return error(400, "invalid_settings", " ".join(problems))
    if not values:
        return error(400, "nothing_to_save", "No settings were supplied.")
    try:
        config.update_env_file(values)
        config.reload_environment()
    except (OSError, ValueError) as exc:
        return error(500, "save_failed", f"Could not save settings: {scrub(exc)}")
    return jsonify(_snapshot())


@bp.post("/settings/test")
@admin_required
def test_connection():
    """One small request against the chosen provider (spends a little quota)."""
    which = (request.get_json(silent=True) or {}).get("which")
    fn = {"status": status_provider.test_connection}.get(which)
    if fn is None:
        return error(400, "bad_request", "which must be 'status'.")
    try:
        return jsonify({"ok": True, "message": fn()})
    except Exception as exc:  # noqa: BLE001 - report every failure kind (auth, rate limit, network, parsing)
        return jsonify({"ok": False, "type": type(exc).__name__, "message": scrub(exc)})
