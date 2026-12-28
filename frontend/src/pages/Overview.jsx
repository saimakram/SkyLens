import { useMemo, useState } from "react";
import { Async, Btn, Card, Chips, Empty, Field, Kpi, Page, Segmented, Select, Skeleton } from "../components/ui.jsx";
import { BarChart, Donut, GroupedBarChart, HBarChart, LineChart } from "../components/charts.jsx";
import RefreshButton, { LastUpdated } from "../components/RefreshButton.jsx";
import { Icon } from "../components/icons.jsx";
import { qs } from "../lib/api.js";
import { useApi } from "../lib/hooks.js";
import { C, DISPLAY_COLORS, dateShort, mins, num, pct } from "../lib/format.js";

const EMPTY = { airline: "", airport: "", status: "", from: "", to: "" };
const PIPE = { success: ["green", "Success"], partial: ["amber", "Partial"], empty: ["amber", "No new data"], failed: ["red", "Failed"] };
const BUCKET_COLORS = [C.green, "#FCD34D", C.amber, "#F97316", "#EA580C", C.red];

function Hero({ d }) {
  return (
    <section className="hero" aria-labelledby="dash-title">
      <svg className="hero-accent" viewBox="0 0 460 120" aria-hidden="true" preserveAspectRatio="xMaxYMid meet">
        <path d="M10 104 C120 104 210 30 430 22" fill="none" stroke="#93C5FD" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" />
        <circle cx="10" cy="104" r="4" fill="#BFDBFE" /><circle cx="430" cy="22" r="5" fill="#4FA9EE" />
        <g transform="translate(404 34) rotate(-10)"><path d="M0 0 12 -3 20 -13 23 -13 20 -2 32 0 33 2 20 5 23 15 20 15 12 6 0 4Z" fill="#1F5FD6" opacity=".9" transform="scale(.9) translate(-12 -2)" /></g>
        <circle cx="430" cy="22" r="22" fill="none" stroke="#BFDBFE" strokeWidth="1" opacity=".7" /><circle cx="430" cy="22" r="40" fill="none" stroke="#DBEAFE" strokeWidth="1" opacity=".7" />
      </svg>
      <div className="hero-in">
        <div style={{ flex: "1 1 360px", minWidth: 0 }}>
          <span className="eyebrow"><Icon name="radar" size={13} /> SkyLens overview</span>
          <h1 id="dash-title">Flight Analytics Dashboard</h1>
          <p>Explore flight operations, airline performance, airport activity, and aviation data insights.</p>
          <div style={{ marginTop: 10 }}><LastUpdated inline />{d?.scope && <span className="muted small"> · Data: stored AviationStack snapshots, {dateShort(d.scope.date_min)} – {dateShort(d.scope.date_max)} ({d.scope.dates} date{d.scope.dates > 1 ? "s" : ""}), not live status</span>}</div>
        </div>
        <div className="ph-actions" style={{ position: "relative" }}><RefreshButton primary /></div>
      </div>
    </section>
  );
}

export default function Overview() {
  const [f, setF] = useState(EMPTY);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const opts = useApi("/flights/options");
  const res = useApi(`/dashboard${qs(f)}`);
  const info = useApi("/data/info");
  const etl = useApi("/etl/overview");
  const [airMetric, setAirMetric] = useState("flights");
  const o = opts.data;
  const dates = o?.dates || [];
  const chips = useMemo(() => {
    const name = (k) => (k === "airline" ? o?.airlines.find((a) => a.value === f.airline)?.label : k === "from" || k === "to" ? `${k === "from" ? "From" : "To"} ${f[k]}` : f[k]);
    return Object.keys(EMPTY).filter((k) => f[k]).map((k) => ({ key: k, label: k === "status" ? `Status: ${f.status}` : k === "airport" ? `Airport: ${f.airport}` : name(k) }));
  }, [f, o]);
  const d = res.data;
  const loading = !d;
  const fade = res.loading && d ? { opacity: 0.55, transition: "opacity .2s" } : { transition: "opacity .2s" };

  return (
    <Page id="overview" hero={<Hero d={d && !d.empty ? d : null} />}>
      <div className="filter-bar" role="group" aria-label="Dashboard filters">
        <Field label="From date"><input type="date" value={f.from} min={dates[0]} max={dates[dates.length - 1]} onChange={(e) => set("from")(e.target.value)} /></Field>
        <Field label="To date"><input type="date" value={f.to} min={dates[0]} max={dates[dates.length - 1]} onChange={(e) => set("to")(e.target.value)} /></Field>
        <Field label="Airline"><Select value={f.airline} onChange={set("airline")} options={o?.airlines || []} placeholder="All airlines" /></Field>
        <Field label="Airport"><Select value={f.airport} onChange={set("airport")} options={o?.airports || []} placeholder="All airports" /></Field>
        <Field label="Flight status"><Select value={f.status} onChange={set("status")} options={o?.statuses || []} placeholder="All statuses" /></Field>
        <div className="fb-end">{chips.length > 0 && <Btn size="sm" icon="filter-x" onClick={() => setF(EMPTY)}>Reset</Btn>}</div>
      </div>
      {chips.length > 0 && <Chips items={chips} onRemove={(k) => set(k)("")} onClear={() => setF(EMPTY)} />}

      {d && !d.has_data ? (
        <Card><Empty title="No flight data yet" text="The database is empty. Open the Data Pipeline and run it (live API, or replay of archived real responses) to populate the dashboard." action={<a className="btn btn-primary" href="#/pipeline">Go to Data Pipeline</a>} /></Card>
      ) : d?.empty ? (
        <Card><Empty icon="search" title="No flights match these filters" text={`Nothing in the ${num(d.total_in_database)} stored flights matches this combination.`} action={<Btn kind="primary" onClick={() => setF(EMPTY)}>Clear filters</Btn>} /></Card>
      ) : (<>
        {res.error && !d && <Async res={res}>{() => null}</Async>}
        <KpiGrid d={d} info={info.data} loading={loading} />
        <div className="g12" style={fade}>
          <Card className="c8" icon="chart" title="Flight activity over time" sub={d ? `Flights per stored flight date. ${d.scope.dates} date(s) in this selection: the data is a set of API snapshots, not a continuous feed.` : undefined}>
            {loading ? <Skeleton h={250} /> : <LineChart area title="Flight activity over time" unit="Flights" xFormat={dateShort} series={[
              { name: "Flights", color: C.blue, points: d.activity.map((r) => ({ x: dateShort(r.date), y: r.flights })) },
              { name: "Delayed", color: C.amber, points: d.activity.map((r) => ({ x: dateShort(r.date), y: r.delay_values ? r.delayed : null })) }]} />}
          </Card>
          <Card className="c4" icon="gauge" title="Flight status distribution" sub="Display status of each stored flight">
            {loading ? <Skeleton h={190} /> : <Donut sub="flights" data={d.status.map((s) => ({ label: s.status, value: s.flights, color: DISPLAY_COLORS[s.status] || C.slate }))} />}
            {d && <p className="fig-note">“On time” and “Delayed” need a reported delay value; flights without one stay Scheduled / In air / Arrived.</p>}
          </Card>

          <Card className="c6" icon="users" title="Airline performance" sub="Top airlines in this selection"
            actions={<Segmented label="Metric" value={airMetric} onChange={setAirMetric} options={[{ value: "flights", label: "Flights" }, { value: "on_time_pct", label: "On-time %" }, { value: "avg_delay_min", label: "Avg delay" }]} />}>
            {loading ? <Skeleton h={250} /> : <AirlineBars rows={d.airlines} metric={airMetric} />}
          </Card>
          <Card className="c6" icon="airports" title="Airport traffic ranking" sub="Departures + arrivals per airport (busiest in this dataset)">
            {loading ? <Skeleton h={250} /> : <HBarChart unit="Flights" color={C.sky} labelW={120} title="Airport traffic ranking" data={d.airports.slice(0, 10).map((a) => ({ label: a.iata, value: a.total, sub: `${a.name || ""} · ${a.departures} dep / ${a.arrivals} arr` }))} />}
          </Card>

          <Card className="c6" icon="swap" title="Departures versus arrivals" sub="Top airports by traffic">
            {loading ? <Skeleton h={250} /> : <GroupedBarChart title="Departures versus arrivals" unit="Flights" categories={d.airports.slice(0, 8).map((a) => a.iata)}
              series={[{ name: "Departures", color: C.blue, values: d.airports.slice(0, 8).map((a) => a.departures) }, { name: "Arrivals", color: C.sky, values: d.airports.slice(0, 8).map((a) => a.arrivals) }]} />}
          </Card>
          <Card className="c6" icon="delays" title="Flight delay analysis" sub={d ? `Reported delay, ${num(d.coverage.delay_values)} of ${num(d.coverage.flights)} flights report one (${num(d.delay_unknown)} unknown, not counted)` : undefined}>
            {loading ? <Skeleton h={250} /> : <BarChart unit="Flights" title="Flight delay analysis" data={d.delay_buckets.map((b, i) => ({ label: b.label, value: b.flights, color: BUCKET_COLORS[i] }))} />}
          </Card>

          <Card className="c6" icon="route" title="Popular flight routes" sub="Most frequent origin → destination pairs">
            {loading ? <Skeleton h={250} /> : <HBarChart unit="Flights" color={C.navy} labelW={110} title="Popular flight routes" data={d.routes.map((r) => ({ label: r.route, value: r.flights, sub: `${r.airlines} airline(s)${r.avg_delay_min !== null ? ` · avg delay ${r.avg_delay_min} min` : ""}` }))} />}
          </Card>
          <Card className="c6" icon="clock" title="Hourly flight activity" sub="Flights by scheduled local departure hour">
            {loading ? <Skeleton h={250} /> : <LineChart area title="Hourly flight activity" unit="Flights" xFormat={(x) => `${x}h`} series={[{ name: "Flights", color: C.sky, points: d.hours.map((r) => ({ x: String(r.dep_local_hour).padStart(2, "0"), y: r.flights })) }]} />}
          </Card>

          <Card className="c6" icon="trend" title="On-time performance trend" sub="Share of flights with a reported delay of 0 min, per date">
            {loading ? <Skeleton h={250} /> : d.activity.some((r) => r.on_time_pct !== null)
              ? <LineChart title="On-time performance trend" unit="% on time" yMax={100} xFormat={dateShort} series={[{ name: "On time %", color: C.green, points: d.activity.map((r) => ({ x: dateShort(r.date), y: r.on_time_pct })) }]} />
              : <p className="muted">No flights in this selection report a delay value, so on-time performance cannot be computed.</p>}
          </Card>
          <Card className="c6" icon="etl" title="ETL pipeline monitoring" sub="Records per run from the run log" actions={<a className="btn btn-sm" href="#/pipeline">Open pipeline</a>}>
            <Async res={etl} fallback={<Skeleton h={250} />}>{(e) => <EtlChart e={e} />}</Async>
          </Card>
        </div>
      </>)}
    </Page>
  );
}

function AirlineBars({ rows, metric }) {
  const base = metric === "flights" ? rows : rows.filter((r) => r.delay_values >= 3);
  const key = { flights: "flights", on_time_pct: "on_time_pct", avg_delay_min: "avg_delay_min" }[metric];
  const data = base.filter((r) => r[key] !== null).sort((a, b) => (metric === "avg_delay_min" ? a[key] - b[key] : b[key] - a[key])).slice(0, 8).map((r) => ({
    label: r.airline_name || r.airline_iata, value: r[key], color: metric === "on_time_pct" ? (r[key] >= 80 ? C.green : r[key] >= 50 ? C.amber : C.red) : metric === "avg_delay_min" ? C.amber : C.blue,
    sub: `${num(r.flights)} flights · on time ${pct(r.on_time_pct)} · avg delay ${r.avg_delay_min === null ? "n/a" : mins(r.avg_delay_min)} (${r.delay_values} with delay data)`,
  }));
  return (<>
    <HBarChart title="Airline performance" labelW={150} unit={{ flights: "Flights", on_time_pct: "% of flights with delay data on time", avg_delay_min: "Mean delay (min), lower is better" }[metric]} data={data} fmt={metric === "on_time_pct" ? (v) => `${num(v, 0)}%` : undefined} />
    {metric !== "flights" && <p className="fig-note">Only airlines with at least 3 flights reporting a delay are shown; small samples are not reliable. See Airlines for sample sizes.</p>}
  </>);
}

function EtlChart({ e }) {
  const runs = [...e.runs].reverse().filter((r) => r.records_fetched > 0 || r.status === "failed").slice(-8);
  if (!runs.length) return <p className="muted">No ETL runs with records yet. Run the pipeline to see batches here.</p>;
  return (<>
    <GroupedBarChart title="ETL pipeline monitoring" unit="Records" categories={runs.map((r) => `#${r.id}`)} height={220}
      series={[{ name: "Inserted", color: C.blue, values: runs.map((r) => r.records_inserted) }, { name: "Updated", color: C.teal, values: runs.map((r) => r.records_updated) }, { name: "Rejected", color: C.red, values: runs.map((r) => r.records_rejected) }]} />
    <p className="fig-note">{num(e.kpis.runs)} runs logged · {e.kpis.failed_runs} failed · integrity checks {e.kpis.integrity ? "passed" : "FAILED"}.</p>
  </>);
}

function KpiGrid({ d, info, loading }) {
  const k = d?.kpis;
  const last = info?.last_attempt;
  const [ptone, ptext] = PIPE[last?.status] || ["slate", last?.status || "No runs"];
  return (<>
    <div className="kpi-row five">
      <Kpi loading={loading} icon="plane" tone="blue" title="Total flights" value={num(k?.flights)} sub={`of ${num(d?.total_in_database)} stored`} />
      <Kpi loading={loading} icon="calendar" tone="sky" title="Scheduled / active" value={num(k?.scheduled_or_active)} sub="upcoming or airborne" />
      <Kpi loading={loading} icon="clock" tone="amber" title="Delayed flights" value={k?.delay_values ? num(k.delayed) : "n/a"} sub={k?.delay_values ? `${pct(k.delayed_pct)} of ${num(k.delay_values)} reporting a delay` : "no delay values reported"} />
      <Kpi loading={loading} icon="airports" tone="navy" title="Airports covered" value={num(k?.airports)} sub="distinct origins and destinations" />
      <Kpi loading={loading} icon="timer" tone="amber" title="Average delay" value={k?.avg_delay_min !== null && k?.avg_delay_min !== undefined ? mins(k.avg_delay_min) : "n/a"} sub={k?.median_delay_min !== null && k?.median_delay_min !== undefined ? `median ${mins(k.median_delay_min)}` : "no delay data"} />
    </div>
    <div className="kpi-row five">
      <Kpi loading={loading} icon="ban" tone="red" title="Cancelled flights" value={num(k?.cancelled)} sub={`${pct(k?.cancel_rate_pct)} of flights`} />
      <Kpi loading={loading} icon="users" tone="blue" title="Airlines covered" value={num(k?.airlines)} sub="distinct carriers" />
      <Kpi loading={loading} icon="route" tone="teal" title="Total routes" value={num(k?.routes)} sub="distinct origin → destination" />
      <Kpi loading={loading} icon="ok" tone="green" title="On-time performance" value={k?.on_time_pct !== null && k?.on_time_pct !== undefined ? pct(k.on_time_pct) : "n/a"} sub={k?.delay_values ? `${num(k.on_time)} of ${num(k.delay_values)} flights with delay data` : "needs reported delay values"} />
      <Kpi loading={loading || !info} icon="etl" tone={ptone === "slate" ? "navy" : ptone} title="Data pipeline" value={ptext} sub={info ? `${info.verification.all_checks_passed ? "Integrity checks passed" : "Integrity check FAILED"}${info.info.last_success ? ` · last success ${info.info.last_success.slice(5, 16)}` : ""}` : ""} />
    </div>
  </>);
}
