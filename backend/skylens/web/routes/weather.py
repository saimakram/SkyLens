"""Destination weather (Open-Meteo, no key) and weather near live-tracked flights."""

from __future__ import annotations

from datetime import date

from flask import Blueprint, jsonify, request

from skylens import config
from skylens.db import reference
from skylens.etl import api_client
from skylens.providers import weather as wx
from skylens.web import data
from skylens.web.security import error

bp = Blueprint("weather", __name__)


def _forced() -> bool:
    """User pressed Refresh: skip the short-lived server cache and ask Open-Meteo again."""
    return request.args.get("refresh") in ("1", "true")


@bp.get("/weather")
def destination_weather():
    iata = (request.args.get("iata") or "").strip().upper()
    info = reference.lookup(iata) if iata else None
    if not info:
        return error(400, "unknown_airport", "Choose an airport from the list (a valid IATA code is required).")
    try:
        target = date.fromisoformat(request.args.get("date") or date.today().isoformat())
    except ValueError:
        return error(400, "invalid_date", "Use a date in YYYY-MM-DD format.")
    label = f"{info['name']} ({iata}), {info['city'] or ''} {info['country'] or ''}".strip()
    r = wx.get_weather(info["latitude"], info["longitude"], target, label, force=_forced())     # APIError -> JSON error
    d = r.daily or {}
    return jsonify({
        "kind": r.kind, "label": r.label, "date": r.target_date.isoformat(), "available": r.available, "notes": r.notes,
        "attribution": r.attribution, "retrieved_at": r.retrieved_at, "cached": r.cached, "daily": d, "current": r.current,
        "condition": wx.describe_code(d.get("weather_code")) if d else None,
        "airport": {"iata": iata, "name": info["name"], "city": info["city"], "country": info["country"],
                    "latitude": info["latitude"], "longitude": info["longitude"]},
    })


@bp.get("/weather/location")
def monitored_location():
    on = config.ENABLE_WEATHER_LOOKUP and config.WEATHER_LATITUDE and config.WEATHER_LONGITUDE
    if not on:
        return jsonify({"configured": False, "message": "No monitored location is configured on the server "
                                                       "(WEATHER_LATITUDE / WEATHER_LONGITUDE)."})
    try:
        lat, lon = float(config.WEATHER_LATITUDE), float(config.WEATHER_LONGITUDE)
    except ValueError:
        return jsonify({"configured": False, "message": "The configured coordinates are not valid numbers."})
    w = api_client.fetch_weather(lat, lon, force=_forced())
    return jsonify({"configured": True, "label": config.WEATHER_LABEL or "Monitored location", "latitude": lat,
                    "longitude": lon, "weather": w, "summary": api_client.weather_summary(w) if w else None,
                    "message": None if w else "Weather unavailable right now."})


@bp.get("/weather/live-flights")
def live_flights():
    df = data.flights()
    live = df.dropna(subset=["live_latitude", "live_longitude"]) if not df.empty else df
    out = []
    for _, row in live.head(6).iterrows():
        w = api_client.fetch_weather(float(row["live_latitude"]), float(row["live_longitude"]), force=_forced())
        out.append({"flight": row["flight_iata"], "latitude": float(row["live_latitude"]),
                    "longitude": float(row["live_longitude"]), "weather": w,
                    "summary": api_client.weather_summary(w) if w else "Weather unavailable"})
    return jsonify({"flights": out, "tracked": int(len(live))})
