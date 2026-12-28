"""Dashboard, flight ticker and detail endpoints (read-only views over the stored flights).

These endpoints were added for the redesigned front end. They do not change the database schema, the ETL, or any
existing endpoint: every number is computed from the same ``flights`` frame the other pages use, with the same
definitions (a missing delay is *unknown*, never zero; "delayed" means a reported delay > 0).
"""

from __future__ import annotations

import pandas as pd
from flask import Blueprint, jsonify, request

from skylens.analytics import airlines as aa
from skylens.analytics import airports as ap
from skylens.analytics import delays as da
from skylens.db import database
from skylens.serialize import frame_records
from skylens.web import data
from skylens.web.security import error

bp = Blueprint("dashboard", __name__)

DELAY_BUCKETS = [("On time (0 min)", 0, 0), ("1-15 min", 1, 15), ("16-30 min", 16, 30), ("31-60 min", 31, 60),
                 ("1-2 h", 61, 120), ("Over 2 h", 121, None)]
TICKER_COLUMNS = ["flight_date", "flight_iata", "airline_iata", "airline_name", "dep_iata", "arr_iata", "dep_scheduled",
                  "arr_scheduled", "flight_status", "display_status", "max_delay_min"]
DETAIL_COLUMNS = ["flight_date", "flight_iata", "flight_icao", "airline_name", "airline_iata", "flight_status",
                  "display_status", "dep_airport", "dep_iata", "dep_terminal", "dep_gate", "dep_scheduled",
                  "dep_estimated", "dep_actual", "dep_delay_min", "dep_timezone", "arr_airport", "arr_iata",
                  "arr_terminal", "arr_gate", "arr_baggage", "arr_scheduled", "arr_estimated", "arr_actual",
                  "arr_delay_min", "arr_timezone", "route", "scheduled_duration_min", "max_delay_min",
                  "is_codeshared", "aircraft_registration", "live_latitude", "live_longitude", "live_altitude",
                  "live_speed_kmh", "live_is_ground", "retrieved_at", "first_seen_at", "updated_at"]


def _with_display(df: pd.DataFrame) -> pd.DataFrame:
    if df.empty:
        return df.assign(display_status=pd.Series(dtype=object))
    out = df.copy()
    out["display_status"] = out.apply(da.display_status, axis=1)
    return out


def _bucket_counts(delay: pd.Series) -> list:
    known = delay.dropna()
    out = []
    for label, lo, hi in DELAY_BUCKETS:
        m = (known >= lo) if hi is None else ((known >= lo) & (known <= hi))
        out.append({"label": label, "flights": int(m.sum())})
    return out


@bp.get("/dashboard")
def dashboard():
    """KPIs and chart series for the Home Dashboard, with optional airline / airport / status / date filters."""
    a = request.args
    df = data.flights()
    if df.empty:
        return jsonify({"has_data": False})
    out = da.filter_flights(df, a.get("airline") or None, (a.get("airport") or "").upper() or None,
                            a.get("from") or None, a.get("to") or None, a.get("status") or None)
    out = _with_display(out)
    filters = {k: a.get(k) or "" for k in ("airline", "airport", "status", "from", "to")}
    if out.empty:
        return jsonify({"has_data": True, "empty": True, "filters": filters, "total_in_database": len(df)})

    delay = out["max_delay_min"]
    known = delay.dropna()
    cancelled = int((out["flight_status"] == "cancelled").sum())
    airports_seen = (set(out["dep_iata"].dropna()) | set(out["arr_iata"].dropna())) - {""}
    routes = out[(out["dep_iata"] != "") & (out["arr_iata"] != "")][["dep_iata", "arr_iata"]].drop_duplicates()
    kpis = {
        "flights": len(out), "scheduled_or_active": int(out["flight_status"].isin(["scheduled", "active"]).sum()),
        "delay_values": len(known), "delayed": int((known > 0).sum()),
        "delayed_pct": round(100 * float((known > 0).mean()), 1) if len(known) else None,
        "on_time": int((known == 0).sum()),
        "on_time_pct": round(100 * float((known == 0).mean()), 1) if len(known) else None,
        "avg_delay_min": round(float(known.mean()), 1) if len(known) else None,
        "median_delay_min": round(float(known.median()), 1) if len(known) else None,
        "cancelled": cancelled, "cancel_rate_pct": round(100 * cancelled / len(out), 1),
        "airports": len(airports_seen), "airlines": int(out["airline_iata"].replace("", pd.NA).dropna().nunique()),
        "routes": len(routes),
    }

    # activity by stored flight date (the dataset is a set of snapshots, so dates can be sparse)
    day = out.assign(_d=out["flight_date"].astype(str).str[:10])
    activity = []
    for d, g in day.groupby("_d"):
        k = g["max_delay_min"].dropna()
        activity.append({"date": d, "flights": len(g), "delayed": int((k > 0).sum()), "on_time": int((k == 0).sum()),
                         "delay_values": len(k), "cancelled": int((g["flight_status"] == "cancelled").sum()),
                         "on_time_pct": round(100 * float((k == 0).mean()), 1) if len(k) else None})

    status = [{"status": s, "flights": int(n)} for s, n in out["display_status"].value_counts().items()]
    raw_status = [{"status": s, "flights": int(n)} for s, n in out["flight_status"].value_counts().items()]

    tbl = aa.table(out)
    tbl = tbl.assign(on_time=0)
    on_time = out[out["max_delay_min"] == 0].groupby("airline_iata").size()
    tbl["on_time"] = tbl["airline_iata"].map(on_time).fillna(0).astype(int)
    tbl["on_time_pct"] = (100 * tbl["on_time"] / tbl["delay_values"].where(tbl["delay_values"] > 0)).round(1)
    airlines = frame_records(tbl.head(12), ["airline_iata", "airline_name", "flights", "delay_values", "avg_delay_min",
                                            "delayed_pct", "on_time_pct", "cancelled", "cancel_rate_pct", "small_sample"])

    traffic = ap.traffic_table(out, data.ref())
    airports = frame_records(traffic.head(12), ["iata", "name", "city", "country", "departures", "arrivals", "total"])

    rt = out[(out["dep_iata"] != "") & (out["arr_iata"] != "")]
    top_routes = (rt.groupby(["dep_iata", "arr_iata"]).agg(flights=("id", "size"), airlines=("airline_iata", "nunique"),
                                                          delay_values=("max_delay_min", "count"),
                                                          avg_delay_min=("max_delay_min", "mean"))
                  .reset_index().sort_values(["flights", "dep_iata"], ascending=[False, True]).head(10))
    top_routes["avg_delay_min"] = top_routes["avg_delay_min"].round(1)
    top_routes["route"] = top_routes["dep_iata"] + " → " + top_routes["arr_iata"]

    hours = out.dropna(subset=["dep_local_hour"]).groupby("dep_local_hour").agg(
        flights=("id", "size"), avg_delay_min=("max_delay_min", "mean"), delay_values=("max_delay_min", "count")).reset_index()
    hours["dep_local_hour"] = hours["dep_local_hour"].astype(int)
    hours["avg_delay_min"] = hours["avg_delay_min"].round(1)

    return jsonify({
        "has_data": True, "empty": False, "filters": filters, "total_in_database": len(df), "kpis": kpis,
        "coverage": {"delay_values": len(known), "flights": len(out),
                     "note": "Delay figures use only flights whose source reports a delay value; a missing value is unknown, "
                             "never counted as on time."},
        "activity": activity, "status": status, "raw_status": raw_status, "airlines": airlines, "airports": airports,
        "routes": frame_records(top_routes, ["route", "dep_iata", "arr_iata", "flights", "airlines", "delay_values", "avg_delay_min"]),
        "hours": frame_records(hours, ["dep_local_hour", "flights", "avg_delay_min", "delay_values"]),
        "delay_buckets": _bucket_counts(delay), "delay_unknown": int(delay.isna().sum()),
        "scope": {"date_min": str(day["_d"].min()), "date_max": str(day["_d"].max()), "dates": int(day["_d"].nunique()),
                  "last_retrieved": out["retrieved_at"].max()},
        "data_origin": "stored_snapshot",
    })


@bp.get("/ticker")
def ticker():
    """Real stored flight records for the header ticker. Always labelled as stored (historical) data."""
    df = data.flights()
    n = min(80, max(5, int(request.args.get("limit", 40))))
    last = database.last_refresh()
    base = {"origin": "stored_snapshot", "label": "Stored snapshot (AviationStack, not live)",
            "last_attempt": last["refreshed_at"] if last else None}
    if df.empty:
        return jsonify({**base, "items": [], "total": 0})
    df = _with_display(df)
    df = df[(df["flight_iata"].fillna("") != "") & (df["dep_iata"].fillna("") != "") & (df["arr_iata"].fillna("") != "")]
    # newest flight dates first; within a date, in scheduled-departure order, so the strip reads like a timetable
    df = df.assign(_d=df["flight_date"].astype(str)).sort_values(["_d", "dep_scheduled"], ascending=[False, True], na_position="last")
    # spread across airlines (at most 2 per airline) so the strip is varied
    df = df.groupby("airline_iata", dropna=False, sort=False).head(2).head(n)
    return jsonify({**base, "total": len(data.flights()), "latest_retrieved": df["retrieved_at"].max() if len(df) else None,
                    "items": frame_records(df, TICKER_COLUMNS)})


@bp.get("/flights/detail")
def flight_detail():
    """Every stored field for one flight (natural key: date + flight number [+ dep/arr])."""
    a = request.args
    flight = (a.get("flight") or "").strip().upper()
    if not flight:
        return error(400, "bad_request", "Provide ?flight=<flight number>.")
    df = _with_display(data.flights())
    hit = df[df["flight_iata"].fillna("").str.upper() == flight]
    for param, col in (("date", "flight_date"), ("dep", "dep_iata"), ("arr", "arr_iata")):
        if a.get(param):
            hit = hit[hit[col].fillna("").astype(str).str.upper().str.startswith(a[param].upper())]
    if hit.empty:
        return error(404, "unknown_flight", f"{flight} is not in the stored flights.")
    hit = hit.sort_values("flight_date", ascending=False)
    return jsonify({"matches": len(hit), "record": frame_records(hit.head(1), DETAIL_COLUMNS)[0],
                    "other_dates": frame_records(hit.iloc[1:8], ["flight_date", "display_status", "dep_iata", "arr_iata", "max_delay_min"]),
                    "origin": "stored_snapshot"})


@bp.get("/airlines/<iata>")
def airline_detail(iata: str):
    """Routes, airports, status mix and delay buckets for one airline."""
    iata = iata.upper()
    fl = _with_display(data.flights())
    f = fl[fl["airline_iata"] == iata]
    if f.empty:
        return error(404, "unknown_airline", f"{iata} does not appear in the stored flights.")
    row = aa.table(fl).query("airline_iata == @iata")
    rt = f[(f["dep_iata"] != "") & (f["arr_iata"] != "")]
    routes = (rt.groupby(["dep_iata", "arr_iata"]).agg(flights=("id", "size"), avg_delay_min=("max_delay_min", "mean"))
              .reset_index().sort_values("flights", ascending=False).head(10))
    routes["avg_delay_min"] = routes["avg_delay_min"].round(1)
    apt = pd.concat([f["dep_iata"], f["arr_iata"]]).replace("", pd.NA).dropna().value_counts().head(10)
    return jsonify({
        "airline": frame_records(row)[0], "status": [{"status": s, "flights": int(n)} for s, n in f["display_status"].value_counts().items()],
        "routes": frame_records(routes), "airports": [{"iata": k, "flights": int(v)} for k, v in apt.items()],
        "delay_buckets": _bucket_counts(f["max_delay_min"]), "delay_unknown": int(f["max_delay_min"].isna().sum()),
    })
