"""Structured EDA served from the stored data (SQLite) - JSON for the charts, PNG / Markdown for download."""

from __future__ import annotations

import io
import threading

import pandas as pd
from flask import Blueprint, Response, jsonify, request

from skylens import config
from skylens.db import database
from skylens.eda import analysis, charts, report
from skylens.web import data
from skylens.web.security import error

bp = Blueprint("eda", __name__)
_PLOT_LOCK = threading.Lock()          # matplotlib's pyplot state is not thread-safe


def _dataset() -> pd.DataFrame:
    return data.memo("eda_dataset", analysis.load_dataset)


def _filters() -> dict:
    a = request.args
    return {"airline": a.get("airline") or None, "status": a.get("status") or None, "dep_iata": a.get("dep") or None,
            "date_from": a.get("from") or None, "date_to": a.get("to") or None}


def _filtered() -> tuple:
    full = _dataset()
    f = _filters()
    if full.empty:
        return full, full, f
    return full, report.filter_dataset(full, **f), f


@bp.get("/eda/filters")
def filters():
    df = _dataset()
    if df.empty:
        return jsonify({"airlines": [], "statuses": [], "airports": [], "dates": []})
    airlines = (df.dropna(subset=["airline_iata"]).drop_duplicates("airline_iata")
                [["airline_iata", "airline_name"]].sort_values("airline_name"))
    return jsonify({
        "airlines": [{"value": r.airline_iata, "label": f"{r.airline_name or r.airline_iata} ({r.airline_iata})"}
                     for r in airlines.itertuples() if r.airline_iata],
        "statuses": sorted(df["flight_status"].dropna().unique().tolist()),
        "airports": sorted(x for x in df["dep_iata"].dropna().unique().tolist() if x),
        "dates": sorted(df["flight_date"].dropna().dt.strftime("%Y-%m-%d").unique().tolist()),
    })


@bp.get("/eda")
def eda_report():
    full, df, f = _filtered()
    return jsonify(report.build_report(df, total_in_database=len(full), filters={k: v for k, v in f.items() if v}))


@bp.get("/eda/figures")
def figures():
    return jsonify({"figures": [{"name": n, "title": n[3:-4].replace("_", " ").capitalize()} for n, _ in charts.FIGURES]})


@bp.get("/eda/figures/<name>")
def figure(name: str):
    builders = dict(charts.FIGURES)
    if name not in builders:
        return error(404, "unknown_figure", "Unknown EDA figure.")
    _full, df, _f = _filtered()
    if df.empty:
        return error(404, "empty", "No data for this selection.")
    with _PLOT_LOCK:
        import matplotlib.pyplot as plt
        summary = analysis.build_summary(df)
        try:
            fig = builders[name](df, summary)
        except Exception as exc:  # noqa: BLE001
            return error(500, "figure_failed", f"Could not draw {name}: {exc}")
        buf = io.BytesIO()
        fig.savefig(buf, format="png", dpi=130, facecolor=charts.SAVE_BG)
        plt.close(fig)
    return Response(buf.getvalue(), mimetype="image/png",
                    headers={"Content-Disposition": f'inline; filename="{name}"', "Cache-Control": "no-store"})


@bp.get("/eda/report.md")
def markdown():
    _full, df, _f = _filtered()
    if df.empty:
        return error(404, "empty", "No data for this selection.")
    summary = analysis.build_summary(df)
    path = config.EXPORTS_DIR / "EDA_Findings.md"
    analysis.write_markdown(summary, path)
    return Response(path.read_text(encoding="utf-8"), mimetype="text/markdown",
                    headers={"Content-Disposition": 'attachment; filename="SkyLens_EDA_Findings.md"'})
