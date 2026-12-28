"""Route map data: great-circle routes between stored airports (real OurAirports coordinates) + land outline."""

from __future__ import annotations

import json
from functools import lru_cache

from flask import Blueprint, jsonify, request

from skylens.analytics import routes as rd
from skylens.db import reference
from skylens.serialize import frame_records
from skylens.web import data

bp = Blueprint("geo", __name__)
MAX_ROUTES = 600


@lru_cache(maxsize=1)
def _land():
    """Exterior rings of the Natural Earth 1:110m land polygons as [[lon, lat], ...] (2 decimals)."""
    try:
        geo = json.loads(reference.LAND_GEOJSON.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    rings = []
    for feat in geo.get("features", []):
        g = feat.get("geometry") or {}
        polys = g.get("coordinates", [])
        if g.get("type") == "Polygon":
            polys = [polys]
        elif g.get("type") != "MultiPolygon":
            continue
        for poly in polys:
            if poly:
                rings.append([[round(p[0], 2), round(p[1], 2)] for p in poly[0]])
    return rings


@bp.get("/geo/land")
def land():
    resp = jsonify({"rings": _land(), "source": "Natural Earth 1:110m land (public domain)"})
    resp.headers["Cache-Control"] = "public, max-age=86400"
    return resp


def _route_table():
    return data.memo("route_table", lambda: rd.route_table(data.flights(), data.ref()))


@bp.get("/routes")
def routes():
    a = request.args
    table = _route_table()
    if table.empty:
        return jsonify({"has_data": False})
    view = rd.filter_routes(table, a.get("origin"), a.get("destination"), int(a.get("min_flights", 1)),
                            a.get("airline") or None)
    truncated = len(view) > MAX_ROUTES
    view = view.head(MAX_ROUTES)
    out = []
    for r in view.itertuples(index=False):
        lons, lats = reference.great_circle_points(r.o_lat, r.o_lon, r.d_lat, r.d_lon, 36)
        out.append({"origin": r.origin, "destination": r.destination, "flights": int(r.flights), "airlines": int(r.airlines),
                    "airline_list": r.airline_list, "distance_km": int(r.distance_km),
                    "path": [[round(x, 2), round(y, 2)] for x, y in zip(lons, lats)]})
    pts = rd.airport_points(view)
    longest = view.sort_values("distance_km", ascending=False).iloc[0] if len(view) else None
    return jsonify({
        "has_data": True, "routes": out, "airports": frame_records(pts), "truncated": truncated,
        "dropped_no_coordinates": int(table.attrs.get("dropped_no_coords", 0)),
        "kpis": {"routes": len(view), "airports": len(pts), "flights": int(view["flights"].sum()) if len(view) else 0,
                 "longest": None if longest is None else f"{longest['origin']} → {longest['destination']}",
                 "longest_km": None if longest is None else int(longest["distance_km"])},
        "filters": {"origins": sorted(table["origin"].unique()), "destinations": sorted(table["destination"].unique())},
    })
