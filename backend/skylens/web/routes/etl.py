"""ETL pipeline control and inspection: run, replay, live status, run details, schema."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import List

import pandas as pd
from flask import Blueprint, jsonify, request

from skylens import config
from skylens.db import database
from skylens.etl import data_processor, monitor, pipeline
from skylens.serialize import frame_records, jsonable
from skylens.validation import models
from skylens.web import data
from skylens.web.jobs import STAGE_LABELS, STAGES, JobBusy, manager
from skylens.web.security import admin_required, error

bp = Blueprint("etl", __name__)

_IATA = re.compile(r"^[A-Za-z]{3}$")
_FLIGHT_NO = re.compile(r"^[A-Za-z0-9]{1,8}$")
FILTERABLE_STATUSES = ("scheduled", "active", "landed", "cancelled", "incident", "diverted")


# ------------------------------------------------------------------ run / replay
def _parse_run_params(body: dict):
    """Validate the request body; returns (params, error_message)."""
    problems: List[str] = []
    try:
        limit = int(body.get("limit", config.DEFAULT_RECORD_LIMIT))
        pages = int(body.get("pages", 1))
    except (TypeError, ValueError):
        return None, "limit and pages must be whole numbers."
    if not 1 <= limit <= config.MAX_RECORD_LIMIT:
        problems.append(f"limit must be between 1 and {config.MAX_RECORD_LIMIT}.")
    if not 1 <= pages <= 5:
        problems.append("pages must be between 1 and 5 (each page is one API request against your quota).")
    status = (body.get("status") or "").strip().lower() or None
    if status and status not in FILTERABLE_STATUSES:
        problems.append(f"status must be one of: {', '.join(FILTERABLE_STATUSES)}.")
    dep = (body.get("dep") or "").strip().upper() or None
    arr = (body.get("arr") or "").strip().upper() or None
    for label, v in (("Departure airport", dep), ("Arrival airport", arr)):
        if v and not _IATA.match(v):
            problems.append(f"{label} must be a 3-letter IATA code (for example LHR).")
    number = (body.get("flight") or "").strip() or None
    if number and not _FLIGHT_NO.match(number):
        problems.append("Flight number may contain only letters and digits.")
    airline = (body.get("airline") or "").strip()[:60] or None
    if problems:
        return None, " ".join(problems)
    return dict(limit=limit, pages=pages, flight_status=status, dep_iata=dep, arr_iata=arr,
                airline_name=airline, flight_number=number), None


@bp.post("/etl/run")
@admin_required
def run_live():
    """Extract from the live AviationStack API -> validate -> transform -> load. Runs in the background."""
    params, problem = _parse_run_params(request.get_json(silent=True) or {})
    if problem:
        return error(400, "invalid_parameters", problem)
    if not config.api_key_configured():
        return error(409, "missing_api_key",
                     "No AviationStack API key is configured on the server. Set AVIATIONSTACK_API_KEY "
                     "(see .env.example) and restart, or use 'Replay archive' to run the pipeline on saved real responses.")
    wait = manager.seconds_until_next_live()
    if wait:
        return error(429, "cooldown", f"Please wait {wait}s before the next live run (protects the API quota).",
                     retry_after=wait)
    try:
        job = manager.start("live", lambda progress: pipeline.run_pipeline(progress=progress, **params), params)
    except JobBusy as exc:
        return error(409, "busy", str(exc))
    return jsonify(job), 202


def _archive_files() -> List[Path]:
    """Archived real API responses: the live archive plus the ones shipped with the repository."""
    seen, files = set(), []
    for folder in (config.DATA_RAW_DIR, config.SEED_RAW_DIR):
        for p in sorted(folder.glob("flights_raw_*.json")):
            if p.name not in seen:
                seen.add(p.name)
                files.append(p)
    return sorted(files, key=lambda p: p.name)


@bp.get("/etl/archive")
def archive():
    rows = []
    for p in _archive_files():
        try:
            n = len(json.loads(p.read_text(encoding="utf-8")).get("data") or [])
        except (OSError, ValueError):
            n = None
        rows.append({"file": p.name, "records": n, "size_kb": round(p.stat().st_size / 1024, 1)})
    return jsonify({"files": rows, "total_records": sum(r["records"] or 0 for r in rows)})


@bp.post("/etl/replay")
@admin_required
def replay():
    """Re-run validate -> transform -> load over archived REAL API responses (no API call, no quota)."""
    body = request.get_json(silent=True) or {}
    files = _archive_files()
    wanted = body.get("files")
    if wanted:
        by_name = {p.name: p for p in files}
        unknown = [w for w in wanted if w not in by_name]
        if unknown:
            return error(400, "unknown_file", f"Not in the archive: {', '.join(map(str, unknown))}")
        files = [by_name[w] for w in wanted]
    if not files:
        return error(404, "empty_archive", "There are no archived raw API responses to replay.")
    rebuild = bool(body.get("rebuild"))

    def work(progress):
        return pipeline.replay_raw_files(files, rebuild=rebuild, progress=progress)
    try:
        job = manager.start("replay", work, {"files": [p.name for p in files], "rebuild": rebuild})
    except JobBusy as exc:
        return error(409, "busy", str(exc))
    return jsonify(job), 202


@bp.get("/etl/jobs")
def jobs():
    return jsonify({"jobs": manager.recent(), "stages": [{"key": s, "label": STAGE_LABELS[s]} for s in STAGES]})


@bp.get("/etl/jobs/<job_id>")
def job(job_id: str):
    j = manager.get(job_id)
    if not j:
        return error(404, "unknown_job", "No such job (the server may have restarted).")
    if j["status"] != "running":
        data.clear_cache()
    return jsonify(j)


@bp.get("/etl/status")
def status():
    return jsonify({"running": manager.running(), "cooldown_s": manager.seconds_until_next_live(),
                    "api_key_configured": config.api_key_configured()})


# ------------------------------------------------------------------ monitoring
@bp.get("/etl/overview")
def overview():
    hist = monitor.run_history(limit=300)
    q = monitor.quality_metrics()
    ov = monitor.pipeline_overview()
    ok = hist[hist["status"].isin(["success", "partial", "empty"])] if not hist.empty else hist
    return jsonify({
        "kpis": {
            "pipelines": int(len(ov)), "runs": int(len(hist)),
            "last_success": ok["refreshed_at"].iloc[0] if len(ok) else None,
            "records_loaded": int(hist["records_inserted"].sum() + hist["records_updated"].sum()) if len(hist) else 0,
            "records_inserted": int(hist["records_inserted"].sum()) if len(hist) else 0,
            "records_updated": int(hist["records_updated"].sum()) if len(hist) else 0,
            "records_rejected": int(hist["records_rejected"].sum()) if len(hist) else 0,
            "failed_runs": int((hist["status"] == "failed").sum()) if len(hist) else 0,
            "integrity": q["integrity"],
        },
        "pipelines": ov, "quality": q, "reasons": monitor.rejection_reasons(),
        "runs": hist.head(60),
    })


@bp.get("/etl/runs")
def runs():
    pipeline_name = request.args.get("pipeline") or None
    limit = min(int(request.args.get("limit", 200)), 1000)
    return jsonify({"runs": monitor.run_history(pipeline_name, limit)})


def _report_for(run_id: int):
    for p in sorted(config.REPORTS_DIR.glob(f"pipeline_run_*_run{run_id}.json")):
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
    return None


def _raw_sample(report: dict, n: int = 2):
    raw = report.get("raw_file") if report else None
    if not raw:
        return []
    p = Path(raw)
    if not p.exists():                                    # archive may live in the other folder
        p = next((c for c in (config.DATA_RAW_DIR / p.name, config.SEED_RAW_DIR / p.name) if c.exists()), None)
    if not p:
        return []
    try:
        return (json.loads(p.read_text(encoding="utf-8")).get("data") or [])[:n]
    except (OSError, ValueError):
        return []


def _processed_sample(report: dict, n: int = 5):
    f = report.get("processed_file") if report else None
    if not f or not Path(f).exists():
        return []
    try:
        df = pd.read_csv(f, nrows=n)
    except Exception:  # noqa: BLE001
        return []
    keep = [c for c in ("flight_date", "flight_iata", "airline_iata", "dep_iata", "arr_iata", "dep_scheduled",
                        "arr_scheduled", "scheduled_duration_min", "dep_delay_min", "max_delay_min", "is_delayed",
                        "route", "flight_status") if c in df.columns]
    return frame_records(df[keep])


@bp.get("/etl/runs/<int:run_id>")
def run_detail(run_id: int):
    hist = database.fetch_run_history()
    row = hist[hist["id"] == run_id]
    if row.empty:
        return error(404, "unknown_run", f"Run {run_id} does not exist.")
    report = _report_for(run_id)
    rej = database.fetch_rejected(run_id)
    with database.connect() as conn:
        raws = {r[0]: r[1] for r in conn.execute("SELECT id, raw_json FROM rejected_records WHERE run_id = ?", (run_id,))}
    rejected = frame_records(rej)
    for r in rejected:
        raw = raws.get(r["id"])
        r["raw"] = json.loads(raw) if raw else None
    r0 = row.iloc[0].to_dict()
    return jsonify({
        "run": r0, "report": report, "rejected": rejected,
        "raw_sample": _raw_sample(report), "processed_sample": _processed_sample(report),
        "reconciliation": _reconcile(r0, report),
    })


def _reconcile(run: dict, report: dict | None):
    """Accounting identity shown in the UI: every extracted record is either accepted or rejected, and
    every accepted record is loaded, deduplicated or rejected in the transform gate."""
    if not report:
        return None
    extracted, accepted = report.get("extracted", 0), report.get("accepted", 0)
    rej_e, rej_t = report.get("rejected_extract", 0), report.get("rejected_transform", 0)
    dups, ready = report.get("duplicates_removed", 0), report.get("rows_ready", 0)
    loaded = report.get("inserted", 0) + report.get("updated", 0)
    return {
        "extracted": extracted, "accepted": accepted, "rejected_extract": rej_e,
        "extract_balanced": extracted == accepted + rej_e,
        "transform_in": accepted, "duplicates_removed": dups, "rejected_transform": rej_t, "rows_ready": ready,
        "transform_balanced": accepted == ready + dups + rej_t,
        "loaded": loaded, "inserted": report.get("inserted", 0), "updated": report.get("updated", 0),
        "load_balanced": loaded == ready,
        "skipped_rejected_not_loaded": rej_e + rej_t,
    }


@bp.get("/etl/rejected")
def rejected():
    run_id = request.args.get("run_id", type=int)
    df = database.fetch_rejected(run_id)
    return jsonify({"rejected": frame_records(df.sort_values("id", ascending=False), limit=500), "total": int(len(df)),
                    "reasons": monitor.rejection_reasons()})


@bp.get("/etl/log")
def log():
    return jsonify({"lines": monitor.log_tail(int(request.args.get("lines", 150)))})


# ------------------------------------------------------------------ schemas
def _describe_model(model) -> list:
    rows = []
    for name, f in model.model_fields.items():
        constraints = []
        for m in f.metadata:
            for attr in ("ge", "gt", "le", "lt", "min_length", "max_length", "pattern"):
                v = getattr(m, attr, None)
                if v is not None:
                    constraints.append(f"{attr} = {v}")
        ann = f.annotation
        rows.append({"field": name, "type": str(getattr(ann, "__name__", ann)).replace("typing.", ""),
                     "required": f.is_required(), "default": None if f.is_required() else repr(f.default),
                     "constraints": constraints})
    deco = model.__pydantic_decorators__
    names = list(deco.field_validators) + list(deco.model_validators)
    return {"name": model.__name__, "doc": (model.__doc__ or "").strip().splitlines()[0] if model.__doc__ else "",
            "fields": rows, "validators": names}


@bp.get("/etl/schema")
def schema():
    nested = [models.AirportPointInfo, models.AirlineInfo, models.FlightInfo, models.LiveInfo]
    return jsonify({
        "gate1": {"title": "Gate 1 - API response record (FlightRecord)", "model": _describe_model(models.FlightRecord),
                  "nested": [_describe_model(m) for m in nested]},
        "gate2": {"title": "Gate 2 - transformed row before loading (FlightRow)", "model": _describe_model(models.FlightRow)},
        "valid_statuses": sorted(models.VALID_FLIGHT_STATUSES), "max_plausible_delay_min": models.MAX_PLAUSIBLE_DELAY_MIN,
        "transform_decisions": [{"step": a, "action": b, "reason": c} for a, b, c in data_processor.TRANSFORM_DECISIONS],
        "unique_key": data_processor.UNIQUE_KEY,
        "database": database.schema_description(),
    })
