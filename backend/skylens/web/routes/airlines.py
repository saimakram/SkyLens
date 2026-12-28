"""Airline performance table and comparison."""

from __future__ import annotations

import pandas as pd
from flask import Blueprint, jsonify, request

from skylens.analytics import airlines as aa
from skylens.serialize import frame_records
from skylens.web import data

bp = Blueprint("airlines", __name__)


def _table() -> pd.DataFrame:
    return data.memo("airline_table", lambda: aa.table(data.flights()))


@bp.get("/airlines")
def airlines():
    a = request.args
    fl, tbl = data.flights(), _table()
    base = {"min_flights_rule": aa.MIN_FLIGHTS, "min_delay_values_rule": aa.MIN_DELAY_VALUES,
            "definitions": aa.METRIC_DEFINITIONS}
    if tbl.empty:
        return jsonify({"has_data": False, **base})
    t = tbl[tbl["flights"] >= int(a.get("min_flights", 1))]
    s = (a.get("q") or "").strip().lower()
    if s:
        t = t[(t["airline_name"].fillna("") + " " + t["airline_iata"]).str.lower().str.contains(s, regex=False)]
    rank = a.get("rank", "flights")
    if rank == "flights":
        t = t.sort_values("flights", ascending=False)
        note = "Ordered by number of stored flight records. This is activity in the dataset, not quality."
    else:
        key, label = {"avg_delay": ("avg_delay_min", "mean delay"), "delayed_pct": ("delayed_pct", "delayed share")}.get(
            rank, ("avg_delay_min", "mean delay"))
        ok = t[~t["small_sample"]]
        small = t.drop(ok.index)
        t = pd.concat([ok.sort_values(key, na_position="last"), small])
        note = (f"Ranked by {label} (lowest first): only airlines with enough data are ranked "
                f"({len(ok)} of {len(ok) + len(small)}); the rest follow unranked.")
    return jsonify({"has_data": True, "period": aa.reporting_period(fl), "note": note, "table": frame_records(t),
                    "all": frame_records(tbl, ["airline_iata", "airline_name", "flights"]), **base})


@bp.get("/airlines/compare")
def compare():
    codes = [c for c in (request.args.get("codes") or "").split(",") if c]
    comp = aa.compare(_table(), codes) if len(codes) >= 2 else pd.DataFrame()
    if comp.empty:
        return jsonify({"airlines": [], "metrics": []})
    return jsonify({"airlines": list(comp.columns),
                    "metrics": [{"metric": m, "values": {c: (None if pd.isna(comp.loc[m, c]) else float(comp.loc[m, c]))
                                                          for c in comp.columns}} for m in comp.index]})
