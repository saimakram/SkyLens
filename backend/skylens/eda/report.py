"""JSON-ready EDA report for the web interface.

Built from the **stored** flights (SQLite), optionally narrowed by filters, using the pandas functions in
:mod:`skylens.eda.analysis`. Every number, chart series and observation below is computed from that frame; nothing is
typed by hand. A section that cannot be computed returns ``{"error": ...}`` instead of hiding the failure.
"""

from __future__ import annotations

from typing import Any, Callable, Dict, List, Optional

import numpy as np
import pandas as pd

from skylens.analytics import flights as fa
from skylens.eda import analysis as eda
from skylens.utils import utc_now_iso
from skylens.serialize import frame_records, jsonable


def filter_dataset(df: pd.DataFrame, airline: Optional[str] = None, status: Optional[str] = None,
                   dep_iata: Optional[str] = None, date_from: Optional[str] = None,
                   date_to: Optional[str] = None) -> pd.DataFrame:
    out = df
    if airline:
        out = out[out["airline_iata"] == airline]
    if status:
        out = out[out["flight_status"] == status]
    if dep_iata:
        out = out[out["dep_iata"] == dep_iata.upper()]
    if date_from:
        out = out[out["flight_date"] >= pd.Timestamp(date_from)]
    if date_to:
        out = out[out["flight_date"] <= pd.Timestamp(date_to)]
    return out


def histogram(series: pd.Series, max_bins: int = 24) -> List[Dict[str, float]]:
    s = pd.to_numeric(series, errors="coerce").dropna()
    if s.empty:
        return []
    if s.nunique() == 1:
        v = float(s.iloc[0])
        return [{"x0": v - 0.5, "x1": v + 0.5, "count": int(len(s))}]
    edges = np.histogram_bin_edges(s, bins="fd")
    if len(edges) - 1 > max_bins or len(edges) < 3:
        edges = np.histogram_bin_edges(s, bins=min(max_bins, max(6, int(np.sqrt(len(s))))))
    counts, edges = np.histogram(s, bins=edges)
    return [{"x0": float(edges[i]), "x1": float(edges[i + 1]), "count": int(counts[i])} for i in range(len(counts))]


def box_stats(series: pd.Series, label: str, unit: str, positive_only: bool = False) -> Optional[Dict[str, Any]]:
    s = pd.to_numeric(series, errors="coerce").dropna()
    if positive_only:
        s = s[s > 0]
    if len(s) < 4:
        return None
    q1, med, q3 = (float(s.quantile(q)) for q in (0.25, 0.5, 0.75))
    iqr = q3 - q1
    lo_f, hi_f = q1 - 1.5 * iqr, q3 + 1.5 * iqr
    inside = s[(s >= lo_f) & (s <= hi_f)]
    return {"label": label, "unit": unit, "n": int(len(s)), "min": float(s.min()), "q1": q1, "median": med, "q3": q3,
            "max": float(s.max()), "whisker_low": float(inside.min()), "whisker_high": float(inside.max()),
            "outliers": [float(v) for v in s[(s < lo_f) | (s > hi_f)].sort_values().tolist()[:60]],
            "positive_only": positive_only}


def _section(fn: Callable[[], Any]) -> Any:
    try:
        return jsonable(fn())
    except Exception as exc:  # noqa: BLE001 - surfaced to the UI, never swallowed silently
        return {"error": f"{type(exc).__name__}: {exc}"}


def _corr(df: pd.DataFrame) -> Dict[str, Any]:
    m = eda.correlation_matrix(df)
    if m.empty or m.shape[0] < 2:
        return {"available": False, "reason": "Fewer than two numeric columns have at least 5 values."}
    n = eda.pairwise_counts(df, list(m.columns))
    pairs = []
    for i, a in enumerate(m.columns):
        for b in m.columns[i + 1:]:
            r, k = m.loc[a, b], int(n.loc[a, b])
            if pd.notna(r):
                pairs.append({"a": a, "b": b, "rho": float(r), "n": k})
    pairs.sort(key=lambda p: abs(p["rho"]), reverse=True)
    return {"available": True, "method": "Spearman rank correlation", "labels": list(m.columns),
            "matrix": [[None if pd.isna(v) else float(v) for v in row] for row in m.values],
            "n": n.values.tolist(), "pairs": pairs}


def _observations(df: pd.DataFrame, parts: Dict[str, Any]) -> Dict[str, List[str]]:
    """Short interpretations, each derived from numbers computed above."""
    obs: Dict[str, List[str]] = {}
    n = len(df)
    cov = parts.get("delay_coverage") or {}
    q: List[str] = []
    miss = parts.get("missing") or []
    if isinstance(miss, list) and miss:
        worst = miss[0]
        q.append(f"{len(miss)} of {df.shape[1]} columns contain missing values; the most affected is "
                 f"'{worst['column']}' ({worst['missing_pct']}% missing).")
    dup = parts.get("duplicates") or {}
    if "natural_key_duplicates" in dup:
        q.append(f"{dup['exact_duplicate_rows']} exact duplicate rows and {dup['natural_key_duplicates']} natural-key "
                 "duplicates - the database enforces the key, so both should be 0.")
    if cov.get("flights"):
        q.append(f"{cov['delay_reported']} of {cov['flights']} flights ({cov['delay_reported_pct']}%) report a delay value; "
                 "a missing delay is NOT treated as on time.")
    obs["quality"] = q
    d = pd.to_numeric(df["max_delay_min"], errors="coerce").dropna()
    dist: List[str] = []
    st = df["flight_status"].value_counts()
    if len(st):
        dist.append(f"'{st.index[0]}' is the most common status ({100 * st.iloc[0] / n:.1f}% of flights).")
    if len(d):
        pos = d[d > 0]
        dist.append(f"Of {len(d)} flights with a delay value, {len(pos)} ({100 * len(pos) / len(d):.1f}%) were delayed; "
                    f"mean {d.mean():.1f} min vs median {d.median():.0f} min"
                    + (f", skew {d.skew():.1f} (delays are right-skewed: a few long delays pull the mean up)." if len(d) > 2 and d.skew() > 1 else "."))
    dur = pd.to_numeric(df["scheduled_duration_min"], errors="coerce").dropna()
    if len(dur):
        dist.append(f"Scheduled block time: median {dur.median():.0f} min, range {dur.min():.0f}-{dur.max():.0f} min.")
    obs["distributions"] = dist
    tr = parts.get("trend_by_date") or []
    t: List[str] = []
    if isinstance(tr, list):
        t.append(f"Data covers {len(tr)} flight date(s). " + ("A single or few dates cannot show a trend - treat the line "
                 "as coverage, not seasonality." if len(tr) < 7 else "With a week or more of dates a trend is visible, but the sample is still small."))
    hrs = parts.get("hourly") or []
    if isinstance(hrs, list) and hrs:
        peak = max(hrs, key=lambda r: r["flights"])
        t.append(f"Departures peak at {int(peak['dep_hour_local']):02d}:00 local time ({peak['flights']} flights).")
    obs["trends"] = t
    corr = parts.get("correlation") or {}
    c: List[str] = []
    if corr.get("available") and corr.get("pairs"):
        top = corr["pairs"][0]
        strength = "strong" if abs(top["rho"]) >= 0.7 else "moderate" if abs(top["rho"]) >= 0.4 else "weak"
        c.append(f"Strongest pair: {top['a']} vs {top['b']}, rho = {top['rho']:.2f} ({strength}, n = {top['n']}). "
                 "Correlation is not causation and sample sizes differ per pair (see n).")
        small = [p for p in corr["pairs"] if p["n"] < 30]
        if small:
            c.append(f"{len(small)} pair(s) rest on fewer than 30 flights and should be read with caution.")
    else:
        c.append(corr.get("reason", "Correlation is not meaningful for this selection."))
    obs["relationships"] = c
    return obs


def build_report(df: pd.DataFrame, total_in_database: int, filters: Dict[str, Any]) -> Dict[str, Any]:
    meta = {"generated_at": utc_now_iso(), "rows_analysed": int(len(df)), "rows_in_database": int(total_in_database),
            "filters": {k: v for k, v in filters.items() if v}, "source": "SQLite table 'flights' (validated, loaded data)"}
    if df.empty:
        return {"empty": True, "meta": meta}
    parts: Dict[str, Any] = {}
    parts["profile"] = _section(lambda: {k: v for k, v in eda.dataset_profile(df).items() if k != "dtype_table"})
    parts["dtypes"] = _section(lambda: eda.dataset_profile(df)["dtype_table"])
    parts["missing"] = _section(lambda: eda.missing_values_table(df))
    parts["completeness"] = _section(lambda: [{"column": c, "missing_pct": round(float(df[c].isna().mean() * 100), 1)}
                                              for c in df.columns if c not in ("id",)])
    parts["duplicates"] = _section(lambda: eda.duplicate_checks(df))
    parts["constant_columns"] = _section(lambda: eda.constant_columns(df))
    parts["delay_coverage"] = _section(lambda: eda.delay_coverage(df))
    parts["numeric"] = _section(lambda: eda.numeric_descriptives(df))
    parts["categorical"] = _section(lambda: eda.categorical_summary(df))
    parts["status"] = _section(lambda: fa.status_distribution(df))
    parts["top_airlines"] = _section(lambda: fa.top_airlines(df, 10))
    parts["top_dep_airports"] = _section(lambda: fa.top_airports(df, "dep", 10))
    parts["top_arr_airports"] = _section(lambda: fa.top_airports(df, "arr", 10))
    parts["top_routes"] = _section(lambda: fa.top_routes(df, 10))
    parts["delay_hist"] = _section(lambda: {
        "zero": int((df["max_delay_min"] == 0).sum()), "missing": int(df["max_delay_min"].isna().sum()),
        "bins": histogram(df.loc[df["max_delay_min"] > 0, "max_delay_min"])})
    parts["duration_hist"] = _section(lambda: histogram(df["scheduled_duration_min"]))
    parts["boxplots"] = _section(lambda: [b for b in (
        box_stats(df["scheduled_duration_min"], "Scheduled duration", "min"),
        box_stats(df["max_delay_min"], "Delay (delayed flights only)", "min", positive_only=True),
        box_stats(df["live_speed_kmh"], "Live ground speed", "km/h")) if b])
    parts["trend_by_date"] = _section(lambda: eda.trend_by_date(df))
    parts["hourly"] = _section(lambda: eda.hourly_profile(df))
    parts["correlation"] = _section(lambda: _corr(df))
    parts["codeshare_vs_delay"] = _section(lambda: eda.codeshare_vs_delay(df))
    parts["delay_by_airline"] = _section(lambda: eda.delay_by_group(df, "airline_name"))
    parts["delay_by_dep_airport"] = _section(lambda: eda.delay_by_group(df, "dep_iata"))
    parts["status_vs_delay"] = _section(lambda: eda.status_vs_delay(df))

    def outl():
        out = {}
        for key, args in (("scheduled_duration_min", dict(column="scheduled_duration_min")),
                          ("delay_min_positive", dict(column="max_delay_min", positive_only=True)),
                          ("live_speed_kmh", dict(column="live_speed_kmh"))):
            r = eda.iqr_outliers(df, **args)
            rows = r.pop("rows", None)
            r["rows"] = frame_records(rows, limit=15) if rows is not None else []
            out[key] = r
        return out
    parts["outliers"] = _section(outl)
    parts["findings"] = _section(lambda: eda.key_findings(df))
    parts["observations"] = _section(lambda: _observations(df, parts))
    return {"empty": False, "meta": meta, **parts}
