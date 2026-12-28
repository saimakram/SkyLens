"""Background ETL jobs: one at a time, with live per-stage status for the web UI."""

from __future__ import annotations

import threading
import time
import traceback
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from skylens import config
from skylens.etl import pipeline
from skylens.utils import APIError, AppError, AuthenticationError, RateLimitError, get_logger

logger = get_logger()
STAGES = ["extract", "validate", "transform", "load", "verify"]
STAGE_LABELS = {"extract": "Extract (API)", "validate": "Validate (Pydantic)", "transform": "Transform (pandas)",
                "load": "Load (SQLite)", "verify": "Verify (SQL checks)"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class JobBusy(RuntimeError):
    """Another ETL job is already running."""


class JobManager:
    def __init__(self, history: int = 25) -> None:
        self._lock = threading.Lock()
        self._jobs: Dict[str, dict] = {}
        self._order: List[str] = []
        self._history = history
        self._last_live_finished = 0.0

    # ------------------------------------------------------------------ queries
    def get(self, job_id: str) -> Optional[dict]:
        with self._lock:
            job = self._jobs.get(job_id)
            return _copy(job) if job else None

    def recent(self) -> List[dict]:
        with self._lock:
            return [_copy(self._jobs[j]) for j in reversed(self._order)]

    def running(self) -> Optional[dict]:
        with self._lock:
            for j in self._order:
                if self._jobs[j]["status"] == "running":
                    return _copy(self._jobs[j])
        return None

    def seconds_until_next_live(self) -> int:
        wait = config.ETL_MIN_INTERVAL_S - (time.time() - self._last_live_finished)
        return max(0, int(wait + 0.999))

    # ------------------------------------------------------------------ start
    def start(self, kind: str, fn: Callable[[Callable], Any], params: Optional[dict] = None) -> dict:
        """Run ``fn(progress)`` on a worker thread. ``kind`` is 'live' or 'replay'."""
        with self._lock:
            if any(j["status"] == "running" for j in self._jobs.values()):
                raise JobBusy("Another ETL run is already in progress.")
            job = {"id": uuid.uuid4().hex[:12], "kind": kind, "status": "running", "params": params or {},
                   "started_at": _now(), "finished_at": None, "error": None, "runs": [], "files": [],
                   "stages": {s: {"label": STAGE_LABELS[s], "state": "pending", "detail": {}} for s in STAGES}}
            self._jobs[job["id"]] = job
            self._order.append(job["id"])
            while len(self._order) > self._history:
                self._jobs.pop(self._order.pop(0), None)
            job_id = job["id"]
        threading.Thread(target=self._run, args=(job_id, kind, fn), name=f"etl-{job_id}", daemon=True).start()
        return self.get(job_id)

    def _progress(self, job_id: str):
        def cb(stage: str, state: str, detail: dict) -> None:
            with self._lock:
                job = self._jobs.get(job_id)
                if not job or stage not in job["stages"]:
                    return
                if state == "running" and stage == "extract":
                    for s in STAGES:                      # a new file of a multi-file replay starts: reset the board
                        job["stages"][s].update(state="pending", detail={})
                job["stages"][stage].update(state=state, detail=detail)
        return cb

    def _run(self, job_id: str, kind: str, fn: Callable) -> None:
        error = None
        reports: list = []
        try:
            result = fn(self._progress(job_id))
            reports = result if isinstance(result, list) else [result]
        except Exception as exc:   # noqa: BLE001 - every failure must reach the UI
            error = _describe_error(exc)
            if not isinstance(exc, AppError):
                logger.error("ETL job crashed:\n%s", traceback.format_exc())
        with self._lock:
            job = self._jobs[job_id]
            job["finished_at"] = _now()
            job["runs"] = [r.to_dict() if hasattr(r, "to_dict") else r for r in reports]
            if error:
                job["status"], job["error"] = "failed", error
                for s in STAGES:                           # whatever was still "running" did not finish
                    if job["stages"][s]["state"] == "running":
                        job["stages"][s]["state"] = "failed"
                        job["stages"][s]["detail"].setdefault("error", error["message"])
            else:
                job["status"] = "success"
        if kind == "live":
            self._last_live_finished = time.time()


def _copy(job: dict) -> dict:
    import copy
    return copy.deepcopy(job)


def _describe_error(exc: Exception) -> dict:
    if isinstance(exc, AuthenticationError):
        code = "auth_failed"
    elif isinstance(exc, RateLimitError):
        code = "rate_limited"
    elif isinstance(exc, APIError):
        code = "api_error"
    elif isinstance(exc, AppError):
        code = "pipeline_error"
    else:
        code = "internal_error"
    msg = str(exc) if isinstance(exc, AppError) else f"Unexpected {type(exc).__name__}; see the server log."
    return {"code": code, "type": type(exc).__name__, "message": msg}


manager = JobManager()
