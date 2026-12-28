"""Backend performance regression tests: caches, vectorised analytics, log tail, HTTP timeouts."""

import time

import numpy as np
import pandas as pd
import pytest

from skylens.analytics import airlines as airline_analytics
from skylens.etl import api_client
from skylens import config
from skylens.etl import monitor as etl_monitor
from skylens.db import reference
from skylens.cache import TTLCache
from skylens.providers import http
from skylens.providers import weather


# ------------------------------------------------------------------ caches
def test_ttl_cache_expiry_size_and_get_or_set():
    c = TTLCache(default_ttl=0.05, max_items=3)
    c.set("a", 1)
    assert c.get("a") == 1 and c.has("a")
    time.sleep(0.07)
    assert c.get("a") is None and not c.has("a")
    calls = []
    assert c.get_or_set("k", lambda: calls.append(1) or "v", ttl=5) == "v"
    assert c.get_or_set("k", lambda: calls.append(1) or "w", ttl=5) == "v" and calls == [1]
    for i in range(10):
        c.set(i, i, ttl=5)
    assert len(c._data) <= 3


def test_status_bar_weather_is_cached_and_failures_back_off(monkeypatch):
    monkeypatch.setattr(config, "ENABLE_WEATHER_LOOKUP", True)
    hits = []

    class R:
        status_code = 200

        def json(self):
            return {"current": {"temperature_2m": 21.5, "weather_code": 1, "wind_speed_10m": 9.0}}
    monkeypatch.setattr(api_client.requests, "get", lambda *a, **k: (hits.append(k.get("timeout")), R())[1])
    first = api_client.fetch_weather(31.5, 74.3)
    again = api_client.fetch_weather(31.5, 74.3)
    assert first == again and first["temperature_c"] == 21.5 and len(hits) == 1
    assert isinstance(hits[0], tuple) and hits[0][0] <= 5                       # short connect timeout
    api_client.fetch_weather(25.2, 55.3)
    assert len(hits) == 2                                                       # a different place is a new request

    api_client._WEATHER_CACHE.clear()

    def down(*a, **k):
        hits.append("down")
        raise api_client.requests.exceptions.ConnectionError()
    monkeypatch.setattr(api_client.requests, "get", down)
    n = len(hits)
    assert api_client.fetch_weather(10.0, 10.0) is None and api_client.fetch_weather(10.0, 10.0) is None
    assert len(hits) == n + 1                                                   # no hammering a dead network


def test_destination_weather_is_cached_but_errors_are_not(monkeypatch):
    from datetime import date, timedelta
    target = date.today() + timedelta(days=3)
    calls = []

    def fake(url, params=None, **k):
        calls.append(url)
        return {"daily": {"time": [target.isoformat()], "weather_code": [61], "temperature_2m_max": [31.0],
                          "temperature_2m_min": [22.0], "precipitation_sum": [3.2],
                          "precipitation_probability_max": [60], "wind_speed_10m_max": [20.0]}}
    monkeypatch.setattr(weather, "get_json", fake)
    a = weather.get_weather(25.25, 55.36, target, "DXB")
    b = weather.get_weather(25.25, 55.36, target, "DXB")
    assert len(calls) == 1 and a.daily == b.daily and a is not b               # cached copy, not a shared object
    monkeypatch.setattr(weather, "get_json", lambda *a, **k: (_ for _ in ()).throw(weather.APIError("offline")))
    with pytest.raises(weather.APIError):
        weather.get_weather(1.0, 2.0, target, "XXX")
    monkeypatch.setattr(weather, "get_json", fake)
    assert weather.get_weather(1.0, 2.0, target, "XXX").daily                  # the failure was not remembered


def test_airport_reference_is_cached_until_the_database_changes(tmp_db):
    first = reference.airport_reference(tmp_db)
    t = time.perf_counter()
    second = reference.airport_reference(tmp_db)
    cached_ms = (time.perf_counter() - t) * 1000
    assert first.equals(second) and second is not first and cached_ms < 50
    second.loc[0, "iata"] = "ZZZ"                                              # callers may modify their copy
    assert reference.airport_reference(tmp_db).loc[0, "iata"] != "ZZZ"
    import sqlite3
    with sqlite3.connect(tmp_db) as conn:
        conn.execute("UPDATE airport_reference SET name = 'Changed' WHERE iata = (SELECT MIN(iata) FROM airport_reference)")
    assert "Changed" in set(reference.airport_reference(tmp_db)["name"])        # a write invalidates the cache



def _old_airline_table(flights):
    """Reference implementation (the per-airline loop used before the optimisation)."""
    f = flights[flights["airline_iata"].notna() & (flights["airline_iata"] != "")].copy()
    f["route"] = f["dep_iata"] + "-" + f["arr_iata"]
    rows = []
    for code, g in f.groupby("airline_iata"):
        d = g["max_delay_min"].dropna()
        rows.append({
            "airline_iata": code, "airline_name": g["airline_name"].dropna().mode().iloc[0] if g["airline_name"].notna().any() else code,
            "flights": len(g), "routes": g["route"].nunique(), "delay_values": len(d),
            "avg_delay_min": round(float(d.mean()), 2) if len(d) else np.nan,
            "delayed_pct": round(100 * float((d > 0).mean()), 1) if len(d) else np.nan,
            "cancelled": int((g["flight_status"] == "cancelled").sum()),
            "cancel_rate_pct": round(100 * float((g["flight_status"] == "cancelled").mean()), 1),
            "first_date": str(g["flight_date"].min())[:10], "last_date": str(g["flight_date"].max())[:10]})
    out = pd.DataFrame(rows)
    out["small_sample"] = (out["flights"] < 10) | (out["delay_values"] < 5)
    return out.sort_values("flights", ascending=False).reset_index(drop=True)


@pytest.mark.parametrize("seed", range(12))
def test_vectorised_airline_table_matches_the_original_loop(seed):
    rng = np.random.default_rng(seed)
    n = int(rng.integers(1, 500))
    df = pd.DataFrame({
        "airline_iata": rng.choice(["AA", "BB", "CC", "DD", "EE", None, ""], n),
        "airline_name": rng.choice(["Alpha", "Beta", "Gamma", "Delta", None], n),
        "dep_iata": rng.choice(["LHE", "DXB", "JFK"], n), "arr_iata": rng.choice(["LHR", "SIN", "DOH"], n),
        "max_delay_min": rng.choice([np.nan, 0, 5, 12, 40.0], n),
        "flight_status": rng.choice(["scheduled", "cancelled", "active"], n),
        "flight_date": rng.choice(["2026-10-01", "2026-10-05", "2026-10-09"], n)})
    old = _old_airline_table(df)
    new = airline_analytics.table(df)
    if old.empty:
        assert new.empty
        return
    assert list(new.columns) == list(old.columns)[:len(new.columns)] or set(new.columns) >= set(old.columns)
    cols = list(old.columns)
    assert new[cols].reset_index(drop=True).astype(str).equals(old[cols].reset_index(drop=True).astype(str))


def test_airline_table_handles_missing_names_and_empty_input():
    df = pd.DataFrame({"airline_iata": ["AA", "AA"], "airline_name": [None, None], "dep_iata": ["A", "B"],
                       "arr_iata": ["C", "D"], "max_delay_min": [np.nan, np.nan], "flight_status": ["active", "active"],
                       "flight_date": ["2026-10-01", "2026-10-02"]})
    t = airline_analytics.table(df)
    assert t.loc[0, "airline_name"] == "AA" and pd.isna(t.loc[0, "avg_delay_min"]) and t.loc[0, "delay_values"] == 0
    assert airline_analytics.table(df.iloc[0:0]).empty





def test_log_tail_reads_only_the_end_of_a_large_log(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "LOG_DIR", tmp_path)
    lines = [f"2026-10-23 line {i} {'x' * 60}" for i in range(60000)]          # ~5 MB
    (tmp_path / "application.log").write_text("\n".join(lines) + "\n", encoding="utf-8")
    t = time.perf_counter()
    tail = etl_monitor.log_tail(150)
    assert time.perf_counter() - t < 0.5
    assert len(tail) == 150 and tail[-1].startswith("2026-10-23 line 59999") and tail[0].startswith("2026-10-23 line 59850")
    (tmp_path / "application.log").write_text("only\ntwo\n", encoding="utf-8")
    assert etl_monitor.log_tail(150) == ["only", "two"]


def test_http_calls_use_a_short_connect_timeout_and_still_retry(monkeypatch):
    seen = []

    class Resp:
        status_code = 200
        content = b"{}"

        def json(self):
            return {"ok": 1}

    def fake_get(url, params=None, headers=None, timeout=None):
        seen.append(timeout)
        if len(seen) == 1:
            raise http.requests.exceptions.Timeout()
        return Resp()
    monkeypatch.setattr(http.requests, "get", fake_get)
    monkeypatch.setattr(http.time, "sleep", lambda s: None)
    assert http.get_json("https://example.invalid/x", timeout=20, retries=2) == {"ok": 1}
    assert seen == [(5, 20), (5, 20)]


