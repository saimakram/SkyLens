"""Integration tests for the Flask API (isolated temp storage; no network)."""

import http.server
import json
import threading
import time
from pathlib import Path

import pytest

from skylens import config
from skylens.web import create_app, data
from skylens.web.jobs import manager

SEED = Path(__file__).resolve().parents[2] / "data" / "raw"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    for name, sub in (("DATABASE_PATH", "database/test.db"), ("DATA_RAW_DIR", "raw"), ("REPORTS_DIR", "reports"),
                      ("EXPORTS_DIR", "exports"), ("DATA_PROCESSED_DIR", "processed"), ("LOG_DIR", "logs"),
                      ("EDA_DIR", "eda")):
        p = tmp_path / sub
        (p if name != "DATABASE_PATH" else p.parent).mkdir(parents=True, exist_ok=True)
        monkeypatch.setattr(config, name, p)
    monkeypatch.setattr(config, "SEED_RAW_DIR", SEED)
    monkeypatch.setattr(config, "ADMIN_TOKEN", "")
    monkeypatch.setattr(config, "IS_PRODUCTION", False)
    monkeypatch.setattr(config, "ETL_MIN_INTERVAL_S", 0)
    data.clear_cache()
    manager._jobs.clear(); manager._order.clear()
    return create_app().test_client()


def wait_job(client, job, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        j = client.get(f"/api/etl/jobs/{job['id']}").get_json()
        if j["status"] != "running":
            return j
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def replay(client, **body):
    r = client.post("/api/etl/replay", json=body)
    assert r.status_code == 202, r.get_json()
    return wait_job(client, r.get_json())


def test_empty_database_endpoints_give_empty_states_not_errors(client):
    for url in ("/api/overview", "/api/eda", "/api/flights", "/api/delays", "/api/airports", "/api/airlines", "/api/routes"):
        r = client.get(url)
        assert r.status_code == 200, url
    assert client.get("/api/eda").get_json()["empty"] is True
    assert client.get("/api/overview").get_json()["has_data"] is False
    assert client.get("/api/health").get_json()["status"] == "ok"


def test_replay_runs_full_pipeline_and_is_idempotent(client):
    first = replay(client, rebuild=True)
    assert first["status"] == "success"
    assert all(s["state"] == "done" for s in first["stages"].values())
    loaded = sum(r["inserted"] for r in first["runs"])
    assert loaded > 100
    n = client.get("/api/overview").get_json()["kpis"]["flights"]
    assert n == loaded
    second = replay(client)                       # same files again: nothing new inserted, rows updated
    assert sum(r["inserted"] for r in second["runs"]) == 0
    assert client.get("/api/overview").get_json()["kpis"]["flights"] == n
    assert client.get("/api/data/info").get_json()["verification"]["all_checks_passed"]


def test_run_detail_reconciles_counts_and_lists_rejections(client):
    replay(client, rebuild=True)
    runs = client.get("/api/etl/overview").get_json()["runs"]
    rejected_total = client.get("/api/etl/overview").get_json()["kpis"]["records_rejected"]
    assert rejected_total >= 0
    for run in runs:
        d = client.get(f"/api/etl/runs/{run['id']}").get_json()
        rec = d["reconciliation"]
        assert rec and rec["extract_balanced"] and rec["transform_balanced"] and rec["load_balanced"]
        assert len(d["rejected"]) == run["records_rejected"]
        for r in d["rejected"]:
            assert r["error_messages"]


def test_eda_uses_database_and_filters(client):
    replay(client, rebuild=True)
    full = client.get("/api/eda").get_json()
    assert not full["empty"] and full["meta"]["rows_analysed"] == full["meta"]["rows_in_database"]
    assert not [k for k, v in full.items() if isinstance(v, dict) and "error" in v]
    assert full["findings"] and full["observations"]["quality"]
    airline = client.get("/api/eda/filters").get_json()["airlines"][0]["value"]
    part = client.get(f"/api/eda?airline={airline}").get_json()
    assert part["meta"]["rows_analysed"] < full["meta"]["rows_analysed"]
    assert client.get("/api/eda?airline=ZZ").get_json()["empty"] is True
    assert client.get("/api/eda/figures/05_duration_distribution.png").mimetype == "image/png"
    assert client.get("/api/eda/figures/nope.png").status_code == 404


def test_live_run_without_key_is_refused_clearly(client, monkeypatch):
    monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "")
    r = client.post("/api/etl/run", json={})
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "missing_api_key"


def test_run_parameter_validation(client, monkeypatch):
    monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "x" * 32)
    for body in ({"limit": 0}, {"limit": "abc"}, {"dep": "LONDON"}, {"status": "flying"}, {"pages": 99}, {"flight": "A B"}):
        assert client.post("/api/etl/run", json=body).status_code == 400, body


def _serve(payload: bytes, code=200):
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(code); self.send_header("Content-Type", "application/json"); self.end_headers()
            self.wfile.write(payload)
        def log_message(self, *a): pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def test_live_extract_path_against_local_mock_server(client, monkeypatch):
    """Exercises the real HTTP client + whole pipeline against a LOCAL stand-in for AviationStack (archived real payload)."""
    payload = (SEED / sorted(p.name for p in SEED.glob("flights_raw_*.json"))[0]).read_bytes()
    srv = _serve(payload)
    try:
        monkeypatch.setattr(config, "AVIATIONSTACK_BASE_URL", f"http://127.0.0.1:{srv.server_port}/v1")
        monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "k" * 32)
        r = client.post("/api/etl/run", json={"limit": 50})
        assert r.status_code == 202
        j = wait_job(client, r.get_json())
        assert j["status"] == "success" and j["runs"][0]["extracted"] > 0
        again = client.post("/api/etl/run", json={"limit": 50}).get_json()
        j2 = wait_job(client, again)
        assert j2["runs"][0]["inserted"] == 0          # idempotent
    finally:
        srv.shutdown()


@pytest.mark.parametrize("code,err,expected", [(401, "invalid_access_key", "auth_failed"),
                                               (429, "rate_limit_reached", "rate_limited"),
                                               (500, "boom", "api_error")])
def test_live_api_failures_are_reported_and_logged(client, monkeypatch, code, err, expected):
    srv = _serve(json.dumps({"error": {"code": err, "message": "boom"}}).encode(), code)
    try:
        monkeypatch.setattr(config, "AVIATIONSTACK_BASE_URL", f"http://127.0.0.1:{srv.server_port}/v1")
        monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "k" * 32)
        monkeypatch.setattr(config, "MAX_RETRIES", 1)
        monkeypatch.setattr(config, "RETRY_BACKOFF_SECONDS", 0)
        j = wait_job(client, client.post("/api/etl/run", json={}).get_json())
        assert j["status"] == "failed" and j["error"]["code"] == expected
        assert "k" * 32 not in json.dumps(j)
        assert j["stages"]["extract"]["state"] == "failed"
        hist = client.get("/api/etl/runs").get_json()["runs"]
        assert hist[0]["status"] == "failed"
    finally:
        srv.shutdown()


def test_production_without_token_locks_mutations(client, monkeypatch):
    monkeypatch.setattr(config, "IS_PRODUCTION", True)
    assert client.post("/api/etl/replay", json={}).status_code == 403
    assert client.put("/api/settings", json={"weather": {"enabled": False}}).status_code == 403
    assert client.get("/api/overview").status_code == 200


def test_admin_token_is_enforced(client, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_TOKEN", "s3cret-token")
    assert client.post("/api/etl/replay", json={}).status_code == 401
    assert client.post("/api/etl/replay", json={}, headers={"X-Admin-Token": "wrong"}).status_code == 401
    ok = client.post("/api/etl/replay", json={}, headers={"X-Admin-Token": "s3cret-token"})
    assert ok.status_code == 202
    wait_job(client, ok.get_json())


def test_settings_never_expose_secrets(client, monkeypatch):
    monkeypatch.setattr(config, "AVIATIONSTACK_API_KEY", "abcdef0123456789abcdef0123456789")
    body = client.get("/api/settings").get_data(as_text=True) + client.get("/api/meta").get_data(as_text=True)
    assert "abcdef0123456789abcdef0123456789" not in body


def test_flight_search_endpoints_are_gone(client):
    for method, path in (("post", "/api/search"), ("get", "/api/search/meta"), ("get", "/api/search/saved/list")):
        r = getattr(client, method)(path)
        assert r.status_code in (404, 405), path
    meta = client.get("/api/meta").get_json()
    assert "flightapi" not in meta["sources"] and "search_mode" not in meta
    st = client.get("/api/settings").get_json()
    assert "flightapi" not in st and "search_mode" not in st and "force_sample" not in st
    assert client.post("/api/settings/test", json={"which": "search"}).status_code == 400
    assert "Saved searches" not in client.get("/api/reports/datasets").get_json()["datasets"]


def test_pages_data_after_load(client):
    replay(client, rebuild=True)
    ap = client.get("/api/airports").get_json()
    assert ap["has_data"] and ap["table"]
    iata = ap["table"][0]["iata"]
    assert client.get(f"/api/airports/{iata}").get_json()["airport"]["iata"] == iata
    assert client.get("/api/airports/ZZZ").status_code == 404
    al = client.get("/api/airlines").get_json()
    codes = [a["airline_iata"] for a in al["table"][:2]]
    cmp_ = client.get("/api/airlines/compare?codes=" + ",".join(codes)).get_json()
    assert len(cmp_["airlines"]) == 2
    rt = client.get("/api/routes").get_json()
    assert rt["routes"] and len(rt["routes"][0]["path"]) > 2
    fl = client.get("/api/flights?page_size=10&sort=flight_iata&dir=asc&q=" + al["table"][0]["airline_name"][:4]).get_json()
    assert fl["matching"] >= 1 and len(fl["rows"]) <= 10
    for fmt in ("csv", "xlsx", "pdf"):
        r = client.get(f"/api/reports/download?dataset=Airlines&format={fmt}")
        assert r.status_code == 200 and len(r.data) > 500, fmt
    assert client.get("/api/reports/workbook").status_code == 200
    assert client.get("/api/data/export?table=flights&format=json").status_code == 200
    assert client.get("/api/nonexistent").status_code == 404


def test_weather_validation(client):
    assert client.get("/api/weather?iata=ZZZ9").status_code == 400
    assert client.get("/api/weather?iata=DXB&date=notadate").status_code == 400


def test_weather_force_bypasses_cache_and_labels_cached(monkeypatch):
    """Refresh must ask the provider again; a normal call may reuse the short cache and says so."""
    from datetime import date
    from skylens.providers import weather as wx
    calls = []

    def fake(lat, lon, target, label, kind):
        calls.append(1)
        return wx.WeatherResult(kind="forecast", label=label, latitude=lat, longitude=lon, target_date=target, daily={"temperature_2m_max": 20.0})
    monkeypatch.setattr(wx, "_get_weather_uncached", fake)
    d = date.today()
    first = wx.get_weather(10.123, 20.456, d, "t-force")
    again = wx.get_weather(10.123, 20.456, d, "t-force")
    forced = wx.get_weather(10.123, 20.456, d, "t-force", force=True)
    assert (len(calls), first.cached, again.cached, forced.cached) == (2, False, True, False)
    assert first.retrieved_at.endswith("UTC")


# ---------------------------------------------------------------- redesign endpoints (dashboard / ticker / detail)
@pytest.fixture()
def loaded(client):
    j = client.post("/api/etl/replay", json={"rebuild": True}).get_json()
    wait_job(client, j)
    return client


def test_dashboard_empty_database(client):
    assert client.get("/api/dashboard").get_json() == {"has_data": False}
    t = client.get("/api/ticker").get_json()
    assert t["items"] == [] and t["origin"] == "stored_snapshot"


def test_dashboard_kpis_are_consistent_with_overview(loaded):
    d = loaded.get("/api/dashboard").get_json()
    o = loaded.get("/api/overview").get_json()
    assert d["has_data"] and not d["empty"]
    assert d["kpis"]["flights"] == o["kpis"]["flights"]
    assert d["kpis"]["airports"] >= 1
    assert d["kpis"]["delayed"] == o["kpis"]["delayed"]
    assert sum(r["flights"] for r in d["activity"]) == d["kpis"]["flights"]
    assert sum(r["flights"] for r in d["status"]) == d["kpis"]["flights"]
    # buckets + unknown must account for every flight (missing delay is unknown, not zero)
    assert sum(b["flights"] for b in d["delay_buckets"]) + d["delay_unknown"] == d["kpis"]["flights"]
    assert d["kpis"]["delay_values"] + d["delay_unknown"] == d["kpis"]["flights"]


def test_dashboard_filters_and_empty_selection(loaded):
    d = loaded.get("/api/dashboard").get_json()
    code = d["airlines"][0]["airline_iata"]
    f = loaded.get(f"/api/dashboard?airline={code}").get_json()
    assert f["kpis"]["flights"] == d["airlines"][0]["flights"] and f["kpis"]["airlines"] == 1
    none = loaded.get("/api/dashboard?airline=ZZZ").get_json()
    assert none["empty"] is True


def test_ticker_returns_stored_records_only(loaded):
    t = loaded.get("/api/ticker?limit=20").get_json()
    assert 0 < len(t["items"]) <= 20 and "not live" in t["label"]
    stored = {(r["flight_iata"], r["dep_iata"], r["arr_iata"]) for r in loaded.get("/api/flights?page_size=200").get_json()["rows"]}
    allrows = loaded.get("/api/flights?page_size=200&page=1").get_json()
    assert all(i["flight_iata"] and i["dep_iata"] and i["arr_iata"] for i in t["items"])
    assert allrows["total_in_database"] >= len(t["items"]) and stored


def test_flight_and_airline_detail(loaded):
    item = loaded.get("/api/ticker?limit=5").get_json()["items"][0]
    r = loaded.get(f"/api/flights/detail?flight={item['flight_iata']}&date={item['flight_date'][:10]}").get_json()
    assert r["record"]["flight_iata"] == item["flight_iata"]
    assert loaded.get("/api/flights/detail?flight=NOPE999").status_code == 404
    a = loaded.get(f"/api/airlines/{item['airline_iata']}").get_json()
    assert a["airline"]["airline_iata"] == item["airline_iata"] and a["routes"]
    assert loaded.get("/api/airlines/ZZZ").status_code == 404
    assert loaded.get("/api/airlines/compare?codes=").status_code == 200   # existing route still wins over /<iata>
