"""Cached, version-aware views of the database for the API (one load per data change)."""

from __future__ import annotations

import threading
from typing import Callable, Optional

import pandas as pd

from skylens import config
from skylens.db import database, reference

_LOCK = threading.RLock()
_CACHE: dict = {}


def data_version() -> tuple:
    """Changes whenever flights or run history change (cheap: three aggregate reads)."""
    path = config.DATABASE_PATH
    if not path.exists():
        return ("missing",)
    with database.connect() as conn:
        f = conn.execute("SELECT COUNT(*), COALESCE(MAX(updated_at), ''), COALESCE(MAX(id), 0) FROM flights").fetchone()
        r = conn.execute("SELECT COUNT(*), COALESCE(MAX(id), 0) FROM refresh_log").fetchone()
    return (tuple(f), tuple(r))


def memo(name: str, factory: Callable[[], object]):
    """Compute ``factory()`` once per data version; DataFrames are returned as copies."""
    version = data_version()
    with _LOCK:
        entry = _CACHE.get(name)
        if entry is None or entry[0] != version:
            entry = (version, factory())
            _CACHE[name] = entry
        value = entry[1]
    return value.copy() if isinstance(value, pd.DataFrame) else value


def flights() -> pd.DataFrame:
    return memo("flights", lambda: database.fetch_flights(limit=1_000_000))


def airports() -> pd.DataFrame:
    return memo("airports", database.fetch_airports)


def ref() -> pd.DataFrame:
    return reference.airport_reference()


def ensure_database() -> dict:
    """Create / migrate the schema (idempotent). Called on start-up."""
    return database.initialise_database()


def clear_cache() -> None:
    with _LOCK:
        _CACHE.clear()
