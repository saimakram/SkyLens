"""Flight Explorer, Flight Status & Delays (stored snapshots + live lookup)."""

from __future__ import annotations

import re

import pandas as pd
from flask import Blueprint, jsonify, request

from skylens import config
from skylens.analytics import delays as da
from skylens.db import travel as database_travel
from skylens.providers import status as status_provider
from skylens.serialize import frame_records
from skylens.utils import AppError
from skylens.web import data
from skylens.web.security import admin_required, check_admin, error

bp = Blueprint("flights", __name__)

EXPLORER_COLUMNS = ["flight_date", "flight_iata", "airline_name", "flight_status", "dep_iata", "dep_airport",
                    "dep_scheduled", "arr_iata", "arr_airport", "arr_scheduled", "dep_delay_min", "arr_delay_min",
                    "route", "is_codeshared"]
SNAP_COLS = ["flight_date", "flight_iata", "airline_name", "display_status", "dep_iata", "arr_iata", "dep_scheduled",
             "dep_estimated", "arr_scheduled", "arr_estimated", "max_delay_min", "retrieved_at"]
SORTABLE = set(EXPLORER_COLUMNS)


def _haystack(df: pd.DataFrame) -> pd.Series:
    cols = [c for c in EXPLORER_COLUMNS if c in df.columns]
    out = pd.Series("", index=df.index)
    for c in cols:
        out = out + " " + df[c].fillna("").astype(str)
    return out.str.lower()


@bp.get("/flights")
def flights():
    """Server-side search / filter / sort / paginate over every stored flight."""
    a = request.args
    df = data.flights()
    total = len(df)
    if not df.empty:
        if a.get("status"):
            df = df[df["flight_status"] == a["status"]]
        for param, col in (("dep", "dep_iata"), ("arr", "arr_iata")):
            code = (a.get(param) or "").strip().upper()
            if code:
                df = df[df[col].fillna("").str.upper() == code]
        if a.get("delayed") in ("1", "true"):
            df = df[df["max_delay_min"].fillna(0) > 0]
        q = (a.get("q") or "").strip().lower()
        if q:
            df = df[_haystack(df).str.contains(q, regex=False)]
        sort = a.get("sort") or "flight_date"
        if sort in SORTABLE and sort in df.columns:
            df = df.sort_values(sort, ascending=a.get("dir") == "asc", na_position="last", kind="stable")
    page = max(1, int(a.get("page", 1)))
    size = min(200, max(5, int(a.get("page_size", 25))))
    rows = df.iloc[(page - 1) * size: page * size]
    return jsonify({"total_in_database": total, "matching": int(len(df)), "page": page, "page_size": size,
                    "columns": EXPLORER_COLUMNS, "rows": frame_records(rows, EXPLORER_COLUMNS)})


@bp.get("/flights/options")
def options():
    df = data.flights()
    if df.empty:
        return jsonify({"airlines": [], "airports": [], "statuses": [], "dates": []})
    airlines = (df.dropna(subset=["airline_iata"]).drop_duplicates("airline_iata")
                [["airline_iata", "airline_name"]].sort_values("airline_name"))
    return jsonify({
        "airlines": [{"value": r.airline_iata, "label": f"{r.airline_name or r.airline_iata} ({r.airline_iata})"}
                     for r in airlines.itertuples() if r.airline_iata],
        "airports": sorted((set(df["dep_iata"]) | set(df["arr_iata"])) - {"", None}),
        "statuses": sorted(df["flight_status"].dropna().unique().tolist()),
        "dates": sorted(df["flight_date"].astype(str).unique().tolist()),
    })


@bp.get("/delays")
def delays():
    a = request.args
    df = data.flights()
    if df.empty:
        return jsonify({"has_data": False})
    df = df.copy()
    df["display_status"] = df.apply(da.display_status, axis=1)
    out = da.filter_flights(df, a.get("airline") or None, (a.get("airport") or "").upper() or None,
                            a.get("from") or None, a.get("to") or None, a.get("status") or None)
    dv = out["max_delay_min"].dropna()
    cx = da.cancellation_stats(out)
    dates = pd.to_datetime(out["flight_date"], errors="coerce").dropna()
    hist = (dv[dv > 0]) if len(dv) else dv
    return jsonify({
        "has_data": True, "total_in_database": len(df),
        "kpis": {"shown": len(out), "with_delay_data": len(dv),
                 "delayed_share_pct": round(100 * float((dv > 0).mean()), 1) if len(dv) else None,
                 "avg_delay_min": round(float(dv.mean()), 1) if len(dv) else None,
                 "median_delay_min": round(float(dv.median()), 1) if len(dv) else None,
                 "cancelled": cx["cancelled"], "cancel_rate_pct": cx["rate_pct"]},
        "scope": {"date_min": str(dates.min().date()) if len(dates) else None,
                  "date_max": str(dates.max().date()) if len(dates) else None,
                  "last_retrieved": out["retrieved_at"].max() if len(out) else None},
        "by_airline": da.by_airline(out), "by_airport": da.by_airport(out), "by_hour": da.by_departure_hour(out),
        "distribution": {"zero": int((dv == 0).sum()), "bins": _bins(hist)},
        "table": frame_records(out.sort_values("flight_date", ascending=False), SNAP_COLS, limit=300),
        "table_truncated": len(out) > 300,
    })


def _bins(s: pd.Series):
    from skylens.eda.report import histogram
    return histogram(s)


_FLIGHT_NO = re.compile(r"^[A-Za-z0-9]{3,7}$")


@bp.post("/status/live")
def live_status():
    """Live status lookup for one flight number (AviationStack). Spends API quota -> protected."""
    denied = check_admin()
    if denied is not None:
        return denied
    code = ((request.get_json(silent=True) or {}).get("flight") or "").strip().upper()
    if not _FLIGHT_NO.match(code):
        return error(400, "invalid_flight", "Enter a flight number such as PK301 (airline code + number).")
    if not config.api_key_configured():
        return error(409, "missing_api_key", "No AviationStack API key is configured on the server.")
    try:
        df = status_provider.lookup_live_status(code)
    except AppError:
        raise
    if df.empty:
        return jsonify({"records": [], "message": "The API returned no matching flight. Flight numbers are only returned "
                                                   "while the flight is in the provider's current data window."})
    database_travel.insert_status_observations(df)
    return jsonify({"records": frame_records(df), "origin": "live_api",
                    "message": f"{len(df)} record(s) returned by the API. Statuses and delays are exactly as reported."})


@bp.get("/status/observations")
def observations():
    return jsonify({"rows": frame_records(database_travel.fetch_status_observations(limit=200))})
