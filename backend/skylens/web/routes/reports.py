"""Reports and export: CSV / Excel / PDF of exactly the selected rows, plus the full workbook."""

from __future__ import annotations

from typing import Tuple

import pandas as pd
from flask import Blueprint, Response, jsonify, request

from skylens.analytics import airlines as aa
from skylens.analytics import airports as ap
from skylens.analytics import delays as da
from skylens.analytics import routes as route_data
from skylens.db import travel as database_travel
from skylens.etl import monitor
from skylens.reporting import charts as tc
from skylens.reporting import exports
from skylens.serialize import frame_records
from skylens.web import data
from skylens.web.security import error

bp = Blueprint("reports", __name__)

DATASETS = ["Flights (stored snapshots)", "Airports (observed)", "Airlines", "Routes",
            "Live status lookups", "ETL run history"]


def _dataset(name: str, date_from: str | None, date_to: str | None) -> Tuple[pd.DataFrame, dict]:
    fl = data.flights()
    filters, lim = {}, ["Snapshots are historical, not live.", "Missing values are left empty, never estimated."]
    if name.startswith("Flights"):
        df = fl
        if date_from:
            df = df[df["flight_date"].astype(str) >= date_from]
            filters["flights from"] = date_from
        if date_to:
            df = df[df["flight_date"].astype(str) <= date_to]
            filters["flights to"] = date_to
        sources = ["AviationStack /v1/flights snapshots (HISTORICAL)"]
    elif name.startswith("Airports"):
        df = data.memo("airport_traffic", lambda: ap.traffic_table(fl, data.ref()))
        sources = ["AviationStack snapshots for counts; OurAirports reference for names/coordinates"]
    elif name == "Airlines":
        df, sources = data.memo("airline_table", lambda: aa.table(fl)), ["AviationStack snapshots"]
        lim.append("Flight count is not a quality measure.")
    elif name == "Routes":
        df = data.memo("route_table", lambda: route_data.route_table(fl, data.ref()))
        sources = ["AviationStack snapshots; OurAirports coordinates"]
    elif name.startswith("Live status"):
        df, sources = database_travel.fetch_status_observations(), ["AviationStack live lookups (LIVE at retrieval time)"]
    elif name == "ETL run history":
        df, sources = monitor.run_history(limit=100000), ["refresh_log"]
    else:
        raise KeyError(name)
    period = "n/a"
    if "flight_date" in df and not df.empty:
        period = f"flight dates {df['flight_date'].min()} to {df['flight_date'].max()}"
    elif "retrieved_at" in df and not df.empty:
        period = f"retrieved {str(df['retrieved_at'].min())[:10]} to {str(df['retrieved_at'].max())[:10]}"
    return df, exports.metadata(name, filters, period, sources, lim, len(df))


@bp.get("/reports/datasets")
def datasets():
    fl = data.flights()
    dates = sorted(fl["flight_date"].astype(str).unique().tolist()) if not fl.empty else []
    return jsonify({"datasets": DATASETS, "dates": dates})


@bp.get("/reports/preview")
def preview():
    name = request.args.get("dataset", DATASETS[0])
    if name not in DATASETS:
        return error(400, "unknown_dataset", "Unknown dataset.")
    df, meta = _dataset(name, request.args.get("from") or None, request.args.get("to") or None)
    return jsonify({"meta": meta, "rows": len(df), "columns": list(df.columns), "preview": frame_records(df, limit=500)})


def _attachment(body: bytes, mime: str, filename: str) -> Response:
    return Response(body, mimetype=mime, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


def _figures(fl: pd.DataFrame):
    from matplotlib.figure import Figure
    figs = []
    if not fl.empty:
        for fn in (lambda f: tc.airport_traffic(f, ap.traffic_table(fl, data.ref())),
                   lambda f: tc.delay_by_group(f, da.by_airline(fl), "airline_name", "Mean delay by airline")):
            fig = Figure(figsize=(8.27, 5), layout="constrained")
            fn(fig)
            figs.append(fig)
    return figs


@bp.get("/reports/download")
def download():
    name = request.args.get("dataset", DATASETS[0])
    fmt = request.args.get("format", "csv").lower()
    if name not in DATASETS or fmt not in ("csv", "xlsx", "pdf"):
        return error(400, "bad_request", "dataset must be one of the listed datasets and format csv|xlsx|pdf.")
    df, meta = _dataset(name, request.args.get("from") or None, request.args.get("to") or None)
    if df.empty:
        return error(404, "empty", "Nothing to export for the current selection.")
    stem = "skylens_" + "".join(c if c.isalnum() else "_" for c in name.split(" (")[0].lower())
    if fmt == "csv":
        path = exports.export_csv(df, exports.default_path(stem, "csv"), meta)
        return _attachment(path.read_bytes(), "text/csv", f"{stem}.csv")
    if fmt == "xlsx":
        path = exports.export_excel({name.split(" (")[0]: df}, exports.default_path(stem, "xlsx"), meta)
        return _attachment(path.read_bytes(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", f"{stem}.xlsx")
    figs = _figures(data.flights()) if name.startswith(("Flights", "Airports", "Airlines")) else []
    path = exports.export_pdf(exports.default_path(stem, "pdf"), meta, {"rows": len(df), "dataset": name}, figs,
                              {name: df})
    return _attachment(path.read_bytes(), "application/pdf", f"{stem}.pdf")


@bp.get("/reports/workbook")
def workbook():
    sheets, srcs = {}, set()
    for name in DATASETS:
        df, meta = _dataset(name, None, None)
        if not df.empty:
            sheets[name.split(" (")[0]] = df
            srcs.update(meta["sources"])
    if not sheets:
        return error(404, "empty", "There is no stored data to export yet.")
    meta = exports.metadata("SkyLens full workbook", {}, "see each sheet", sorted(srcs),
                            ["Flight data are historical snapshots, not live status.",
                             "Sheets contain the complete stored data."], sum(len(d) for d in sheets.values()))
    path = exports.export_excel(sheets, exports.default_path("skylens_workbook", "xlsx"), meta)
    return _attachment(path.read_bytes(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                       "skylens_workbook.xlsx")
