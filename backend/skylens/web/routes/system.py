"""Health, application metadata, dashboard overview and data management."""

from __future__ import annotations

import io

import pandas as pd
from flask import Blueprint, Response, jsonify, request

from skylens import APP_NAME, __version__, config
from skylens.analytics import flights as fa
from skylens.db import database
from skylens.serialize import frame_records, jsonable
from skylens.web import data
from skylens.web.security import auth_mode, error

bp = Blueprint("system", __name__)


@bp.get("/health")
def health():
    try:
        info = database.database_info()
        ok = bool(info["exists"])
    except Exception as exc:  # noqa: BLE001
        return jsonify({"status": "degraded", "database": False, "detail": str(exc)}), 503
    return jsonify({"status": "ok" if ok else "degraded", "database": ok, "version": __version__})


@bp.get("/meta")
def meta():
    """What the front end needs at start-up. Never contains a secret (keys are reported as configured / not)."""
    status = config.data_source_status()
    return jsonify({
        "app": APP_NAME, "version": __version__, "environment": config.SKYLENS_ENV,
        "auth": {"mode": auth_mode()},       # open | token | locked
        "sources": {
            "aviationstack": {"configured": status["api_key_configured"], "role": "Flights + live status (ETL source)"},
            "open_meteo": {"configured": True, "enabled": config.ENABLE_WEATHER_LOOKUP, "role": "Weather (no key)"},
        },
        "limits": {"max_record_limit": config.MAX_RECORD_LIMIT, "default_limit": config.DEFAULT_RECORD_LIMIT,
                   "etl_min_interval_s": config.ETL_MIN_INTERVAL_S},
        "persistent_storage": str(config.STORAGE_DIR) != str(config.PROJECT_ROOT) or not config.IS_PRODUCTION,
    })


@bp.get("/overview")
def overview():
    info = database.database_info()
    info["path"] = _short_path(info["path"])
    df = data.flights()
    out = {"info": info, "has_data": bool(info["flights"])}
    if df.empty:
        return jsonify(out)
    delays = fa.delay_statistics(df)
    out.update({
        "kpis": {
            "flights": info["flights"], "airports": info["airports"],
            "upcoming_or_airborne": int(df["flight_status"].isin(["scheduled", "active"]).sum()),
            "delayed": delays.get("delayed_flights", 0), "delayed_share_pct": delays.get("delayed_share_pct"),
            "avg_delay_min": delays.get("avg_delay_min"), "median_delay_min": delays.get("median_delay_min"),
            "delay_available": delays.get("available", False), "delay_reason": delays.get("reason"),
        },
        "status": fa.status_distribution(df),
    })
    return jsonify(out)


@bp.get("/flight-analytics")
def flight_analytics():
    df = data.flights()
    if df.empty:
        return jsonify({"has_data": False})
    uniq = fa.unique_value_counts(df)
    cs = fa.codeshare_share(df)
    live = df.dropna(subset=["live_latitude", "live_longitude"]) if "live_latitude" in df else df.iloc[0:0]
    return jsonify({
        "has_data": True, "unique": uniq, "codeshare": cs, "live_tracked": len(live),
        "status": fa.status_distribution(df), "top_airlines": fa.top_airlines(df, 10),
        "departure_hours": fa.departure_hour_distribution(df),
        "live_positions": frame_records(live[["flight_iata", "airline_name", "live_latitude", "live_longitude",
                                              "live_altitude", "live_speed_kmh", "dep_iata", "arr_iata"]], limit=200),
    })


# ---------------------------------------------------------------- data management
@bp.get("/data/info")
def data_info():
    info = database.database_info()
    info["path"] = _short_path(info["path"])
    last = database.last_refresh()
    return jsonify({"info": info, "last_attempt": last,
                    "tables": {t: database.count_rows(t) for t in ("flights", "airports", "airlines", "routes",
                                                                    "refresh_log", "rejected_records",
                                                                    "flight_status_observations")},
                    "verification": database.verify_database()})


def _short_path(path: str) -> str:
    """Do not expose server directory layout: show the path relative to the storage folder."""
    try:
        return str(__import__("pathlib").Path(path).resolve().relative_to(config.STORAGE_DIR))
    except Exception:  # noqa: BLE001
        return "database/flight_airport.db"


@bp.get("/data/export")
def data_export():
    table = request.args.get("table", "flights")
    fmt = request.args.get("format", "csv").lower()
    if table not in ("flights", "airports") or fmt not in ("csv", "json"):
        return error(400, "bad_request", "table must be flights|airports and format csv|json.")
    df = data.flights() if table == "flights" else data.airports()
    if df.empty:
        return error(404, "empty", f"The {table} table is empty - run the ETL pipeline first.")
    if fmt == "csv":
        body, mime = df.to_csv(index=False), "text/csv"
    else:
        body, mime = df.to_json(orient="records", indent=2, force_ascii=False), "application/json"
    return Response(body, mimetype=mime, headers={"Content-Disposition": f'attachment; filename="skylens_{table}.{fmt}"'})


@bp.get("/data/summary")
def data_summary():
    df = data.flights()
    if df.empty:
        return error(404, "empty", "No data to summarise yet.")
    body = jsonable(fa.full_summary(df, data.airports()))
    return Response(__import__("json").dumps(body, indent=2), mimetype="application/json",
                    headers={"Content-Disposition": 'attachment; filename="skylens_analytics_summary.json"'})
