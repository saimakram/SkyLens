"""Airport analytics and airport look-up."""

from __future__ import annotations

from flask import Blueprint, jsonify, request

from skylens.analytics import airports as ap
from skylens.db import reference
from skylens.serialize import frame_records
from skylens.web import data
from skylens.web.security import error

bp = Blueprint("airports", __name__)


def _traffic():
    return data.memo("airport_traffic", lambda: ap.traffic_table(data.flights(), data.ref()))


@bp.get("/airports")
def airports():
    fl, tbl = data.flights(), _traffic()
    if tbl.empty:
        return jsonify({"has_data": False})
    q = (request.args.get("q") or "").strip().lower()
    view = tbl
    if q:
        hay = (tbl["iata"].fillna("") + " " + tbl["name"].fillna("") + " " + tbl["city"].fillna("") + " "
               + tbl["country"].fillna("")).str.lower()
        view = tbl[hay.str.contains(q, regex=False)]
    top = tbl.iloc[0]
    return jsonify({
        "has_data": True, "scope": ap.scope_note(fl, tbl),
        "kpis": {"airports": len(tbl), "busiest": top["iata"], "busiest_name": top["name"], "busiest_total": int(top["total"]),
                 "flights": len(fl), "routes": int(fl[["dep_iata", "arr_iata"]].drop_duplicates().shape[0])},
        "chart": frame_records(tbl.head(12), ["iata", "name", "departures", "arrivals", "total"]),
        "table": frame_records(view), "matching": len(view),
    })


@bp.get("/airports/search")
def search():
    q = (request.args.get("q") or "").strip()
    if len(q) < 2:
        return jsonify({"results": []})
    return jsonify({"results": frame_records(reference.search_airports(q, 10))})


@bp.get("/airports/<iata>")
def detail(iata: str):
    iata = iata.upper()
    tbl = _traffic()
    row = tbl[tbl["iata"] == iata]
    if row.empty:
        return error(404, "unknown_airport", f"{iata} does not appear in the stored flights.")
    d = ap.detail(data.flights(), iata)
    return jsonify({
        "airport": frame_records(row)[0], "departures": d["departures"], "arrivals": d["arrivals"], "status": d["status"],
        "delay": {"values": d["delay_values"], "delayed_pct": d["delayed_pct"], "avg_delay_min": d["avg_delay_min"]},
        "destinations": frame_records(d["destinations"]), "origins": frame_records(d["origins"]),
        "airlines": frame_records(d["airlines"]),
    })
