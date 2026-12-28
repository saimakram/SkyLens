
# SkyLens - Flight ETL and EDA web application

SkyLens extracts real flight records from the **AviationStack** API, validates them with **Pydantic**, cleans and transforms them with **pandas**, loads them into a relational **SQLite** database, and runs structured **exploratory data analysis** on the stored data. The whole workflow is operated from a **React** web interface served by a **Flask** API. Live flight status (AviationStack), weather (Open-Meteo), airports, airlines, the route map, reports and exports from the original desktop version are kept.

![ETL pipeline](docs/pipeline.png)

## 1. What the instructor's requirements map to

| Requirement | Where it lives |
|---|---|
| Extract from a real API | `backend/skylens/etl/api_client.py` (AviationStack; timeouts, retries with back-off, error-code mapping, key redaction, raw response archive in `data/raw/`) |
| Validate with Pydantic | `backend/skylens/validation/models.py`: gate 1 (`FlightRecord`, the API record) and gate 2 (`FlightRow`, the transformed row). Rejected records are stored in `rejected_records` with the raw JSON and reason, and are **never loaded** |
| Transform with pandas | `backend/skylens/etl/data_processor.py`: types, UTC conversion, derived fields (duration, delay flags), deduplication on the natural key. Every decision is listed on the *Schemas & rules* tab |
| Load into a database | `backend/skylens/db/database.py`: SQLite, `UNIQUE(flight_date, flight_iata, dep_iata, arr_iata)`, `INSERT ... ON CONFLICT DO UPDATE` in one transaction, `refresh_log` run history |
| Verify | `database.verify_database()`: integrity check, duplicate keys, foreign keys, invalid status, negative delays, airport sightings |
| EDA on the stored data | `backend/skylens/eda/`: profile, missing values, duplicates, descriptive statistics, distributions, trends, Spearman correlation, IQR outliers, group comparisons, a two-proportion z-test, written findings, 12 PNG figures |
| Everything via the web UI | *ETL Pipeline* page (run, live stage progress, history, per-run reconciliation, rejected records, schemas, log) and *EDA* page (filters, 10 sections, downloads) |

Counts are reconciled per run and shown in the UI: `fetched = accepted + rejected`, `transform in = ready + duplicates + rejected`, `ready = inserted + updated`. A rejected record is never counted as loaded, and re-running the same data produces updates, not duplicates.

## 2. Project layout

```
backend/
  skylens/
    config.py, utils.py, ...     settings from environment variables
    etl/                         api_client, pipeline, data_processor, service, monitor
    validation/models.py         Pydantic gates
    db/                          SQLite layer (flights, airports, airlines, routes, logs, status lookups)
    eda/                         analysis, report builder (JSON), figures, markdown
    analytics/                   flights, airlines, airports, delays, routes
    providers/                   AviationStack live status, Open-Meteo weather
    reporting/                   CSV / Excel / PDF exports
    web/                         Flask app, security, job manager, routes/ (one blueprint per area)
  scripts/                       run_pipeline.py, run_eda.py, check_apis.py, demo_validation.py
  tests/                         pytest (unit + integration)
  wsgi.py, requirements*.txt
frontend/
  src/                           React app (pages/, components/, lib/)
  build.mjs                      esbuild bundler, tests/ (node:test + browser smoke test)
data/raw/                        archived real AviationStack responses (replayable)
data/reference/                  airports (OurAirports) and land outline (Natural Earth), both public domain
database/flight_airport.db       seed database (425 real flights)
docs/                            API_PROVIDERS.md, screenshots
```

## 3. Install and run locally

Requirements: Python 3.11+ (tested on 3.13), Node 20+.

```bash
cp .env.example .env            # then put your own AVIATIONSTACK_API_KEY in it
python -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements-dev.txt
cd frontend && npm install && npm run build && cd ..
```

Run the API with the built front end on http://localhost:5000:

```bash
cd backend && flask --app wsgi run
```

For front-end development run `npm run dev` in `frontend/` (watch build) alongside the Flask server. If the API is on another origin, build with `SKYLENS_API_BASE=https://api.example.com npm run build` and set `CORS_ORIGINS` on the server.

**Your existing `.env`:** the project ships only `.env.example` so that no key is ever distributed. Copy your own `.env` (with your real key) into the project root.

## 4. API keys

| Variable | Purpose | Required |
|---|---|---|
| `AVIATIONSTACK_API_KEY` | ETL source and live status | for live ETL runs; replay works without it |
| `ADMIN_TOKEN` | protects ETL, live lookups and settings in production | production |

Keys are read only by the server. The browser receives `configured: true/false` and a masked value, never the key. Error messages and logs have the key redacted. In development the *Settings* page can write keys to `.env`; in production settings are read-only.

## 5. Running the ETL

**From the UI:** *ETL Pipeline* → *Live API run* (limit, pages, filters) or *Replay archived real responses* (re-runs validate/transform/load on `data/raw/*.json` without using quota; optionally rebuilds the tables first). The stage stepper updates while the job runs, and the run appears in history with its reconciliation, rejected records (with raw JSON), and raw-vs-transformed samples.

**From the shell:**

```bash
python backend/scripts/run_pipeline.py --limit 100 --pages 1
python backend/scripts/run_pipeline.py --replay-raw --rebuild
python backend/scripts/run_pipeline.py --inspect
python backend/scripts/run_eda.py
python backend/scripts/check_apis.py       # one small request per provider; prints PASS / FAIL
```

The AviationStack free plan allows about 100 requests per month and is HTTP-only. Each page of a live run costs one request.

## 6. Reading the EDA

The *EDA* page analyses the database, not the API response. Filters (airline, status, departure airport, date range) apply to every section and figure.

* **Data quality:** share of missing values per column, exact and natural-key duplicates, constant columns.
* **Delay semantics:** a missing delay is *unknown*, never zero. Rates are computed over flights that report a delay value, and the coverage is stated.
* **Skew:** delays are right-skewed (mean above median), so the median and the box plot are the better summary.
* **Correlation:** Spearman (rank) with the sample size per pair. Correlation is not causation.
* **Outliers:** 1.5 × IQR rule. They are flagged and kept, since a long delay is real.
* **Findings:** generated from the numbers, with limits stated. The data is a snapshot of live flights, not a random sample of the industry.

## 7. Tests

```bash
cd backend && python -m pytest -q          # 174 tests: validation, transform, DB, pipeline, EDA, API
cd frontend && npm test                    # formatting helpers
```

Last run in the build environment: **178 backend tests passed, 1 failed (pre-existing, see below), 7 frontend tests passed.** The ETL integration tests run the real `extract` code against a local mock HTTP server that serves archived real payloads, including error and rate-limit responses, so extraction logic is exercised without network access. A browser smoke test (`frontend/tests/e2e/smoke.cjs`, Playwright) visits every page at desktop and phone width.

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| "AviationStack key missing" badge, live run disabled | set `AVIATIONSTACK_API_KEY` and restart |
| `auth_failed` | key invalid or HTTPS used on the free plan; keep `AVIATIONSTACK_BASE_URL=http://...` |
| `rate_limited` | monthly quota used; replay archived data meanwhile |
| "admin token required" | production mode: enter `ADMIN_TOKEN` in the dialog |
| Blank page, API JSON shown at `/` | front end not built: `cd frontend && npm run build` |
| Weather unavailable | Open-Meteo unreachable; weather is informational and never blocks the app |

## 9. Known limitations

* Live calls to AviationStack and Open-Meteo were **not** run in the development sandbox (outbound access blocked). Their code paths are covered by mock-server tests; verify live with `python backend/scripts/check_apis.py` and one small live ETL run.
* The shipped database comes from earlier real API responses (October 2026) and is a historical snapshot.
* `tests/test_web_api.py::test_run_detail_reconciles_counts_and_lists_rejections` already failed before the redesign: the shipped `data/raw/flights_raw_20261030_155348.json` is an empty API response (0 records), and the test expects every replayed run to have a reconciliation report.
* Only SQLite is supported. Moving to PostgreSQL would need changes in `db/database.py`.
* AviationStack's free plan returns no arrival actuals for most flights and reports delays only for some, so many delay and arrival fields are legitimately empty.

Data sources and licences: see `data/reference/SOURCES.md` and `docs/API_PROVIDERS.md`.

## 10. Design system, navigation and Refresh Data (v3.1 redesign)

* **Look:** white cards on a `#F7F9FC` page, royal blue `#2563EB` for actions and active navigation, sky blue `#60A5FA` for chart accents, navy `#142B4A` headings, teal / green / amber / red for success / on-time / delay / cancellation. All tokens live at the top of `frontend/src/styles.css` (mirrored for charts in `src/lib/format.js`). Type: Inter (bundled, 400/500/600/700); headings use Manrope if installed, otherwise the bundled Inter Display.
* **Navigation:** sticky horizontal bar (Dashboard, Flights, Status & Delays, Airports, Airlines, Routes, *Analytics* menu: Analytics / Weather / EDA, *Data* menu: Data Pipeline / Reports / Data Management), global search (press `/`) for flights, airlines, airports and `AAA-BBB` routes, Refresh data, last-updated stamp, live system badge (server + database + API key), settings menu. Below 1140 px it becomes a slide-out menu.
* **Ticker:** below the bar, real stored flight records from `GET /api/ticker`, always labelled "Stored flights · not live". Pauses on hover/focus and with a button, stops for `prefers-reduced-motion`, click opens flight details. Empty / unreachable states are handled.
* **Dashboard:** filters (date range, airline, airport, status) drive 10 KPI cards and 10 charts through `GET /api/dashboard`. No percentage-change badges are shown because the data is a set of sparse snapshots with no meaningful comparison period.
* **Icons:** Lucide set via `react-icons/lu`. **Airline logos are not bundled** (trademarks): carriers appear as neutral monogram tiles; place permitted logo files in `frontend/public/airline-logos/<IATA>.svg|png` and they are used automatically.
* **Charts:** custom SVG (no chart library), responsive to container width, hover/keyboard tooltips, entry animation disabled under reduced motion.
* **Refresh Data** (navbar and dashboard hero): runs a **live AviationStack ETL** (one API request), then every open view re-fetches; on the Weather page it asks Open-Meteo again. Failures keep the previous data and say why; it never fabricates data.
* The previous animated "sky" banner and splash screen were removed as part of the redesign.

### New API endpoints (read-only, no schema change)

| Endpoint | Purpose |
|---|---|
| `GET /api/dashboard?airline=&airport=&status=&from=&to=` | KPIs and chart series for the dashboard |
| `GET /api/ticker?limit=40` | stored flight records for the ticker |
| `GET /api/flights/detail?flight=&date=&dep=&arr=` | every stored field for one flight |
| `GET /api/airlines/<iata>` | airline detail (routes, airports, status, delay buckets) |

Browser test of the refresh behaviours (needs Playwright): run `python frontend/tests/e2e/mock_aviationstack.py`, start the server with `AVIATIONSTACK_API_KEY=x AVIATIONSTACK_BASE_URL=http://127.0.0.1:5099/v1`, then `node frontend/tests/e2e/refresh.cjs`.

# SkyLens
 SkyLens is a Python-based flight and airport analytics project that uses APIs, Pandas, Pydantic, and SQLite to extract, clean, validate, and store aviation data. It analyzes airline performance, airport activity, popular routes, and flight delays through EDA, statistical summaries, and visualizations.
 f9f6bb3e30aa7eca56a69e88b6d20acee56687c9
