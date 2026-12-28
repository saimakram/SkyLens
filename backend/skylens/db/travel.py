"""Persistence for live-status snapshots (flight status lookups).

Kept separate from ``database.py`` (flights ETL) but uses the same connection
helper, schema and transaction rules.
"""

from __future__ import annotations

import pandas as pd

from skylens.db import database


def _clean(v):
    if v is None:
        return None
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    if hasattr(v, "item"):
        return v.item()
    return v


# --------------------------------------------------------------------------- status snapshots
def insert_status_observations(df: pd.DataFrame, db_path=None) -> int:
    if df.empty:
        return 0
    cols = list(df.columns)
    sql = (f"INSERT OR IGNORE INTO flight_status_observations ({', '.join(cols)}) "
           f"VALUES ({', '.join('?' for _ in cols)})")
    with database.connect(db_path) as conn:
        before = conn.execute("SELECT COUNT(*) FROM flight_status_observations").fetchone()[0]
        conn.executemany(sql, [tuple(_clean(r[c]) for c in cols) for r in df.to_dict("records")])
        return conn.execute("SELECT COUNT(*) FROM flight_status_observations").fetchone()[0] - before


def fetch_status_observations(db_path=None, limit: int = 500) -> pd.DataFrame:
    with database.connect(db_path) as conn:
        return pd.read_sql_query("SELECT * FROM flight_status_observations ORDER BY id DESC LIMIT ?",
                                 conn, params=(limit,))
