"""Analytics, weather, live status, ETL monitor, exports and schema migration (all mocked - no network)."""

import json
from datetime import date, datetime, timedelta, timezone

import pandas as pd
import pytest

from skylens.analytics import airlines as airline_analytics
from skylens.analytics import airports as airport_analytics
from skylens import config
from skylens.db import database
from skylens.db import travel as database_travel
from skylens.analytics import delays as delay_analytics
from skylens.eda import analysis as eda
from skylens.etl import monitor as etl_monitor
from skylens.etl import pipeline
from skylens.db import reference
from skylens.reporting import exports as reports
from skylens.analytics import routes as route_data
from skylens.providers import http
from skylens.providers import status
from skylens.providers import weather
from skylens.utils import APIError, AuthenticationError, RateLimitError

TODAY = date.today()


class _Resp:
    def __init__(self, code=200, payload=None, content=b"x"):
        self.status_code, self._p, self.content = code, payload, content

    def json(self):
        if self._p is None:
            raise ValueError
        return self._p


@pytest.fixture()
def stored(tmp_path, tmp_db, sample_raw_records):
    path = tmp_path / "flights_raw_20261009_101516.json"
    path.write_text(json.dumps({"data": sample_raw_records}), encoding="utf-8")
    pipeline.run_pipeline(raw_file=path, db_path=tmp_db, save_artifacts=False)
    return tmp_db


def test_flights_load_populates_airlines_and_routes(stored):
    assert database.count_rows("airlines", stored) >= 1 and database.count_rows("routes", stored) == 3


def test_airline_table_flags_small_samples(stored):
    fl = database.fetch_flights(limit=10**6, db_path=stored)
    t = airline_analytics.table(fl)
    assert {"flights", "avg_delay_min", "delayed_pct", "cancel_rate_pct", "small_sample"} <= set(t.columns)
    assert t["small_sample"].all() and "2026-" in airline_analytics.reporting_period(fl)
    assert set(airline_analytics.METRIC_DEFINITIONS) >= {"flights", "avg_delay_min"}
    assert airline_analytics.table(fl.iloc[0:0]).empty


def test_airport_traffic_and_detail(stored):
    fl, ref = database.fetch_flights(limit=10**6, db_path=stored), reference.airport_reference(stored)
    t = airport_analytics.traffic_table(fl, ref)
    assert (t["total"] == t["departures"] + t["arrivals"]).all() and t["latitude"].notna().all()
    d = airport_analytics.detail(fl, "JFK")
    assert d["departures"] >= 1 and not d["airlines"].empty
    assert "not worldwide" in airport_analytics.scope_note(fl, t)


def test_route_table_uses_reference_coordinates_only(stored):
    fl, ref = database.fetch_flights(limit=10**6, db_path=stored), reference.airport_reference(stored)
    rt = route_data.route_table(fl, ref)
    assert rt["o_lat"].notna().all() and (rt["distance_km"] > 0).all()
    ref_missing = ref[ref["iata"] != "JFK"]
    rt2 = route_data.route_table(fl, ref_missing)
    assert len(rt2) < len(rt) and rt2.attrs["dropped_no_coords"] >= 1     # missing coordinates handled, not invented
    assert not route_data.airport_points(rt).empty and route_data.filter_routes(rt, origin="JFK").origin.eq("JFK").all()


def test_delay_analytics_and_display_status(stored):
    fl = database.fetch_flights(limit=10**6, db_path=stored)
    assert len(delay_analytics.filter_flights(fl, airport="JFK")) >= 1 and len(delay_analytics.filter_flights(fl, status="cancelled")) == 1
    cs = delay_analytics.cancellation_stats(fl)
    assert cs["cancelled"] == 1 and cs["rate_pct"] == pytest.approx(33.3, abs=0.1)
    assert delay_analytics.display_status({"flight_status": "active", "max_delay_min": 20}) == "Delayed"
    assert delay_analytics.display_status({"flight_status": "landed", "max_delay_min": 0}) == "Arrived"
    assert delay_analytics.display_status({"flight_status": "cancelled", "max_delay_min": None}) == "Cancelled"
    assert delay_analytics.display_status({"flight_status": "scheduled", "max_delay_min": None}) == "Scheduled"


def test_log_tail_scrubs_secrets(monkeypatch, tmp_path):
    (tmp_path / "application.log").write_text("GET /x?access_key=ABCDEF123456 token=ZZZ999\nok\n")
    monkeypatch.setattr(config, "LOG_DIR", tmp_path)
    monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "ABCDEF123456")
    tail = etl_monitor.log_tail()
    assert "ABCDEF123456" not in "".join(tail) and "ZZZ999" not in "".join(tail)


def test_haversine_and_great_circle():
    assert reference.haversine_km(51.47, -0.4543, 40.6398, -73.7789) == pytest.approx(5540, abs=30)   # LHR-JFK
    lons, lats = reference.great_circle_points(35.5, 139.7, 33.9, -118.4)
    assert len(lons) == 49 and max(abs(b - a) for a, b in zip(lons, lons[1:])) < 90      # date line unwrapped
    assert reference.great_circle_points(1, 1, 1, 1) == ([1], [1])


def test_reference_lookup_and_search(tmp_db):
    assert reference.lookup("lhe", tmp_db)["country"] == "Pakistan" and reference.lookup("ZZZ", tmp_db) is None
    assert "LHE" in reference.search_airports("lahore", db_path=tmp_db)["iata"].tolist()
    assert reference.airport_reference(tmp_db)["latitude"].between(-90, 90).all()


def _daily(target):
    return {"daily": {"time": [target.isoformat()], "weather_code": [61], "temperature_2m_max": [30.0],
                      "temperature_2m_min": [22.0], "precipitation_sum": [4.2], "precipitation_probability_max": [70],
                      "wind_speed_10m_max": [18.0]}, "current": {"temperature_2m": 27.0}}


@pytest.mark.parametrize("delta,kind", [(-30, "historical"), (-3, "recent"), (0, "current"), (7, "forecast"), (15, "forecast"), (16, "unavailable")])
def test_weather_classification(delta, kind):
    assert weather.classify(TODAY + timedelta(days=delta), TODAY) == kind


def test_weather_forecast_and_archive_use_right_endpoints(monkeypatch):
    calls = []
    t_fc, t_old = TODAY + timedelta(days=3), TODAY - timedelta(days=40)

    def fake(url, params=None, **k):
        calls.append((url, params))
        return _daily(date.fromisoformat(params["start_date"]) if "start_date" in params else t_fc)
    monkeypatch.setattr(weather, "get_json", fake)
    fc = weather.get_weather(25.2, 55.3, t_fc, "Dubai", TODAY)
    assert fc.kind == "forecast" and fc.daily["precipitation_probability_max"] == 70 and calls[0][0] == weather.FORECAST_URL
    assert "do not guarantee" in fc.notes[0] and fc.attribution.startswith("Weather data by Open-Meteo")
    old = weather.get_weather(25.2, 55.3, t_old, "Dubai", TODAY)
    assert old.kind == "historical" and calls[1][0] == weather.ARCHIVE_URL and "WAS, not a forecast" in old.notes[0]
    assert "precipitation_probability_max" not in calls[1][1]["daily"]


def test_weather_beyond_horizon_makes_no_request(monkeypatch):
    monkeypatch.setattr(weather, "get_json", lambda *a, **k: pytest.fail("must not call the API"))
    res = weather.get_weather(25.2, 55.3, TODAY + timedelta(days=30), today=TODAY)
    assert res.kind == "unavailable" and not res.available and "16 days" in res.notes[0]


def test_weather_missing_day_and_bad_input(monkeypatch):
    monkeypatch.setattr(weather, "get_json", lambda *a, **k: {"daily": {"time": []}})
    assert weather.get_weather(1, 1, TODAY + timedelta(days=2), today=TODAY).kind == "unavailable"
    monkeypatch.setattr(weather, "get_json", lambda *a, **k: {"oops": 1})
    with pytest.raises(APIError):
        weather.get_weather(1, 1, TODAY + timedelta(days=2), today=TODAY)
    with pytest.raises(ValueError):
        weather.get_weather(95, 1, TODAY)
    assert weather.describe_code(95) == "Thunderstorm" and weather.describe_code(None) == "Unknown"


def test_status_records_are_utc_converted_and_labelled(sample_raw_records):
    df = status.records_to_status(sample_raw_records, datetime(2030, 1, 1, tzinfo=timezone.utc))
    assert len(df) == 3 and set(df["data_origin"]) == {"live_api"} and list(df.columns) == status.STATUS_COLUMNS


def test_live_status_requires_key_and_valid_flight(monkeypatch):
    monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "")
    with pytest.raises(AuthenticationError):
        status.lookup_live_status("PK301")
    with pytest.raises(ValueError):
        status.lookup_live_status("!")


def test_live_status_with_mocked_api(monkeypatch, sample_raw_records):
    monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "k" * 12)
    seen = {}

    def fake(**kw):
        seen.update(kw)
        return {"data": sample_raw_records[:1]}
    monkeypatch.setattr(status.api_client, "fetch_flights", fake)
    df = status.lookup_live_status("ea100")
    assert seen["flight_iata"] == "EA100" and len(df) == 1


def test_status_observations_dedup(tmp_db, sample_raw_records):
    df = status.records_to_status(sample_raw_records, datetime(2030, 1, 1, tzinfo=timezone.utc))
    assert database_travel.insert_status_observations(df, tmp_db) == 3
    assert database_travel.insert_status_observations(df, tmp_db) == 0
    assert len(database_travel.fetch_status_observations(tmp_db)) == 3


def test_csv_export_matches_displayed_rows(tmp_path):
    df = pd.DataFrame({"route": ["A-B", "C-D"], "price": [10.5, 20.0]})
    meta = reports.metadata("Fares", {"airline": "EK", "none": None}, "2030", ["demo"], ["limit"], len(df))
    p = reports.export_csv(df, tmp_path / "x.csv", meta)
    assert pd.read_csv(p).equals(df) and meta["filters"] == {"airline": "EK"}
    text = p.with_suffix(".meta.txt").read_text()
    assert "Filters: {'airline': 'EK'}" in text and "limit" in text


def test_excel_export_has_info_and_data_sheets(tmp_path):
    import openpyxl
    df = pd.DataFrame({"a": [1, 2], "when": pd.to_datetime(["2030-01-01", "2030-01-02"], utc=True)})
    meta = reports.metadata("T", {}, "p", ["s"], ["l"], 2)
    p = reports.export_excel({"Data": df}, tmp_path / "x.xlsx", meta)
    wb = openpyxl.load_workbook(p)
    assert wb.sheetnames == ["Report info", "Data"] and wb["Data"].max_row == 3 and wb["Report info"]["B2"].value == "T"


def test_pdf_report_is_valid(tmp_path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(); ax.plot([1, 2])
    meta = reports.metadata("Report", {"x": 1}, "period", ["src"], ["lim"], 3)
    p = reports.export_pdf(tmp_path / "r.pdf", meta, {"mean": 1.5}, [fig], {"T": pd.DataFrame({"a": [1]})})
    assert p.read_bytes().startswith(b"%PDF") and p.stat().st_size > 2000


def test_excel_export_handles_all_empty_columns(tmp_path):
    """Regression: a column that is entirely null (e.g. return_at on one-way fares) crashed width sizing."""
    df = pd.DataFrame({"a": [1, 2], "return_at": [None, None], "x": [float("nan")] * 2, "s": ["p", None]})
    p = reports.export_excel({"Data": df}, tmp_path / "e.xlsx", reports.metadata("T", {}, "p", ["s"], ["l"], 2))
    assert p.exists() and p.stat().st_size > 1000


def test_check_apis_script_reports_skips_and_failures(monkeypatch, capsys):
    import runpy
    monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "")
    monkeypatch.setattr(weather, "get_json", lambda *a, **k: (_ for _ in ()).throw(APIError("offline token=SECRET99")))
    with pytest.raises(SystemExit) as e:
        runpy.run_path(str(config.PROJECT_ROOT / "backend" / "scripts" / "check_apis.py"), run_name="__main__")
    out = capsys.readouterr().out
    lines = out.splitlines()
    assert e.value.code == 1 and sum(l.startswith("SKIP") for l in lines) == 1
    assert sum(l.startswith("FAIL") for l in lines) == 2 and "SECRET99" not in out


# ------------------------------------------------------------------ FlightAPI (flight search source)


# ------------------------------------------------------------------ sample provider + search ETL


# ------------------------------------------------------------------ options view


# ------------------------------------------------------------------ saved searches + v4 migration




def test_etl_monitor_views(stored):
    ov = etl_monitor.pipeline_overview(stored).set_index("pipeline")
    assert "flights" in set(ov.index) and "flight_search" not in set(ov.index)
    q_ = etl_monitor.quality_metrics(stored)
    assert q_["integrity"] and isinstance(q_["airports_without_coordinates"], int)
    assert not etl_monitor.run_history("flights", db_path=stored).empty


def test_migration_to_v5_drops_search_and_fare_tables_and_keeps_flights_history(tmp_path):
    import sqlite3
    path = tmp_path / "old.db"
    conn = sqlite3.connect(path)
    conn.executescript("""
        CREATE TABLE refresh_log (id INTEGER PRIMARY KEY AUTOINCREMENT, refreshed_at TEXT NOT NULL, source TEXT,
            records_fetched INTEGER, records_valid INTEGER, records_stored INTEGER, status TEXT, message TEXT,
            records_rejected INTEGER NOT NULL DEFAULT 0, records_inserted INTEGER NOT NULL DEFAULT 0,
            records_updated INTEGER NOT NULL DEFAULT 0, duration_s REAL, pipeline TEXT NOT NULL DEFAULT 'flights',
            data_origin TEXT NOT NULL DEFAULT 'live_api');
        INSERT INTO refresh_log (refreshed_at, source, status, pipeline) VALUES ('2026-01-01', 'a', 'success', 'flights');
        INSERT INTO refresh_log (refreshed_at, source, status, pipeline) VALUES ('2026-01-02', 'f', 'success', 'flight_search');
        CREATE TABLE saved_searches (id INTEGER PRIMARY KEY, name TEXT);
        INSERT INTO saved_searches VALUES (1, 'old');
        CREATE TABLE fare_observations (id INTEGER PRIMARY KEY, price REAL);
        PRAGMA user_version = 4;
    """)
    conn.commit()
    conn.close()
    with database.connect(path) as c:
        tables = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        pipes = [r[0] for r in c.execute("SELECT pipeline FROM refresh_log ORDER BY id")]
        assert c.execute("PRAGMA user_version").fetchone()[0] == database.SCHEMA_VERSION == 5
    assert not tables & {"saved_searches", "fare_observations", "fare_alerts"}
    assert pipes == ["flights"]
    assert database.verify_database(path)["all_checks_passed"]


def test_fresh_database_has_no_search_or_fare_tables(tmp_db):
    with database.connect(tmp_db) as c:
        names = [r[0] for r in c.execute("SELECT name FROM sqlite_master")]
    assert not [n for n in names if "fare" in n.lower() or "saved_search" in n.lower()]


def test_no_flight_search_code_left_in_source():
    root = config.PROJECT_ROOT
    assert not (root / "backend" / "skylens" / "search").exists()
    for name in ("flightapi.py", "demo.py", "base.py"):
        assert not (root / "backend" / "skylens" / "providers" / name).exists()
    for p in list((root / "backend" / "skylens").rglob("*.py")) + list((root / "backend" / "scripts").glob("*.py")):
        if p.name == "database.py":
            continue                                    # holds the documented migration that drops the old tables
        text = p.read_text(encoding="utf-8").lower()
        for word in ("flightapi", "flight_search", "saved_search", "search_force_demo", "travelpayouts"):
            assert word not in text, f"{word} still referenced in {p}"
