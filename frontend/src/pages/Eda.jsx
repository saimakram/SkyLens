import { useState } from "react";
import { Async, Badge, Btn, Card, DataTable, Empty, Field, Grid, Kpi, KpiRow, Notice, Page, Select, Tabs } from "../components/ui.jsx";
import { BarChart, BoxPlot, Heatmap, Histogram, HBarChart, LineChart } from "../components/charts.jsx";
import { api, apiUrl, qs } from "../lib/api.js";
import { useApi } from "../lib/hooks.js";
import { download, num, pct, STATUS_COLORS } from "../lib/format.js";

const SECTIONS = [["overview", "Overview"], ["quality", "Data quality"], ["describe", "Descriptive statistics"], ["dist", "Distributions"], ["trends", "Trends"], ["corr", "Correlation"], ["outliers", "Outliers"], ["compare", "Comparisons"], ["findings", "Findings"], ["figures", "Chart gallery"]];

export default function Eda() {
  const [sec, setSec] = useState("overview");
  const [f, setF] = useState({ airline: "", status: "", dep: "", from: "", to: "" });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const q = qs(f);
  const opts = useApi("/eda/filters");
  const res = useApi(`/eda${q}`);
  const active = Object.values(f).some(Boolean);
  const o = opts.data;

  return (
    <Page id="eda" actions={<Btn icon="download" onClick={() => download(apiUrl(`/eda/report.md${q}`))}>Markdown report</Btn>}>
      <Notice>Every number below is computed with pandas from the <b>stored, validated</b> data in SQLite, not from the API response. Missing delay values are kept as unknown (never treated as zero or on time).</Notice>
      <Card title="Filters" sub="Applied to every section and chart on this page."
        actions={active && <Btn size="sm" onClick={() => setF({ airline: "", status: "", dep: "", from: "", to: "" })}>Clear filters</Btn>}>
        <div className="form-grid">
          <Field label="Airline"><Select value={f.airline} onChange={set("airline")} options={o?.airlines || []} placeholder="All airlines" /></Field>
          <Field label="Status"><Select value={f.status} onChange={set("status")} options={o?.statuses || []} placeholder="All statuses" /></Field>
          <Field label="Departure airport"><Select value={f.dep} onChange={set("dep")} options={o?.airports || []} placeholder="All airports" /></Field>
          <Field label="From date"><Select value={f.from} onChange={set("from")} options={o?.dates || []} placeholder="Earliest" /></Field>
          <Field label="To date"><Select value={f.to} onChange={set("to")} options={o?.dates || []} placeholder="Latest" /></Field>
        </div>
      </Card>
      <Async res={res}>{(d) => d.empty ? (
        <Card><Empty title={active ? "No flights match these filters" : "No data to analyse"} text={active ? "Clear or change the filters." : "Run the ETL pipeline first; EDA reads the loaded database."}
          action={active ? <Btn onClick={() => setF({ airline: "", status: "", dep: "", from: "", to: "" })}>Clear filters</Btn> : <a className="btn btn-primary" href="#/pipeline">Go to ETL Pipeline</a>} /></Card>) : (
        <>
          <Tabs value={sec} onChange={setSec} tabs={SECTIONS.map(([value, label]) => ({ value, label }))} />
          <p className="muted small">Analysing {num(d.meta.rows_analysed)} of {num(d.meta.rows_in_database)} stored flights • generated {d.meta.generated_at}</p>
          {sec === "overview" && <Overview d={d} />}
          {sec === "quality" && <Quality d={d} />}
          {sec === "describe" && <Describe d={d} />}
          {sec === "dist" && <Dist d={d} />}
          {sec === "trends" && <Trends d={d} />}
          {sec === "corr" && <Corr d={d} />}
          {sec === "outliers" && <Outliers d={d} />}
          {sec === "compare" && <Compare d={d} />}
          {sec === "findings" && <Findings d={d} />}
          {sec === "figures" && <Figures q={q} />}
        </>)}</Async>
    </Page>
  );
}

const Obs = ({ items, title }) => items?.length ? <Card title={title || "What this shows"}><ul className="obs">{items.map((t, i) => <li key={i}>{t}</li>)}</ul></Card> : null;

function Overview({ d }) {
  const p = d.profile, c = d.delay_coverage;
  return (<>
    <KpiRow>
      <Kpi title="Rows" value={num(p.rows)} sub={`${p.columns} columns`} color="#1F5FD6" />
      <Kpi title="Date range" value={p.date_min ? p.date_min.slice(5) : "–"} sub={p.date_max ? `to ${p.date_max.slice(5)} (${p.capture_dates} dates)` : ""} color="#0D9488" />
      <Kpi title="Delay reported" value={pct(c.delay_reported_pct)} sub={`${num(c.delay_reported)} of ${num(c.flights)} flights`} color="#F59E0B" />
      <Kpi title="Delayed (of reported)" value={pct(c.delayed_pct_of_reported)} sub={`${num(c.delayed)} flights`} color="#EF4444" />
      <Kpi title="Duplicates" value={num(d.duplicates.natural_key_duplicates)} sub="natural-key duplicates" color="#0A1D3B" />
    </KpiRow>
    <Grid min={420}>
      <Card title="Flight status"><HBarChart unit="Flights" data={d.status.map((s) => ({ label: s.flight_status, value: s.flights, color: STATUS_COLORS[s.flight_status] }))} /></Card>
      <Card title="Top airlines"><HBarChart unit="Flights" data={d.top_airlines.map((r) => ({ label: r.airline, value: r.flights }))} /></Card>
      <Card title="Top departure airports"><HBarChart unit="Flights" data={d.top_dep_airports.map((r) => ({ label: r.iata, value: r.flights }))} color="#0D9488" /></Card>
      <Card title="Top routes"><HBarChart unit="Flights" data={d.top_routes.map((r) => ({ label: r.route, value: r.flights }))} color="#0A1D3B" /></Card>
    </Grid>
  </>);
}

function Quality({ d }) {
  return (<>
    <Obs items={d.observations.quality} />
    <Grid min={420}>
      <Card title="Missing values by column" sub="Share of rows with no value (top 15)"><HBarChart unit="% missing" labelW={170} data={d.missing.slice(0, 15).map((r) => ({ label: r.column, value: r.missing_pct, color: r.missing_pct > 50 ? "#EF4444" : "#F59E0B" }))} /></Card>
      <Card title="Duplicates and constant columns">
        <dl className="dl"><dt>Exact duplicate rows</dt><dd>{d.duplicates.exact_duplicate_rows}</dd><dt>Natural-key duplicates</dt><dd>{d.duplicates.natural_key_duplicates}</dd><dt>Unique flight codes</dt><dd>{d.duplicates.unique_flight_codes}</dd>
          <dt>Constant columns</dt><dd>{d.constant_columns.length ? d.constant_columns.join(", ") : "none"}</dd></dl></Card>
    </Grid>
    <Card title="Column types and completeness"><DataTable dense pageSize={12} rows={d.dtypes} columns={["column", "dtype", "non_null", { key: "missing_pct", label: "Missing %", align: "right" }, "unique"]} /></Card>
  </>);
}

function Describe({ d }) {
  return (<>
    <Card title="Numeric columns" sub="count, mean, spread, quartiles and skew"><DataTable dense sortable={false} rows={d.numeric} columns={["column", "count", "mean", "std", "min", "25%", "median", "75%", "max", "skew"]} /></Card>
    <Card title="Categorical columns"><DataTable dense sortable={false} rows={d.categorical} columns={["column", "unique", "top_value", "top_count", { key: "top_share_pct", label: "Top share %", align: "right" }]} /></Card>
  </>);
}

function Dist({ d }) {
  const h = d.delay_hist;
  return (<>
    <Obs items={d.observations.distributions} />
    <Grid min={440}>
      <Card title="Delay distribution (delayed flights)" sub={`${num(h.zero)} flights on time (0 min) and ${num(h.missing)} with no delay value are not in the bars.`}><Histogram bins={h.bins} xLabel="Departure delay (minutes)" /></Card>
      <Card title="Scheduled duration"><Histogram bins={d.duration_hist} xLabel="Minutes" color="#0D9488" /></Card>
    </Grid>
    <Card title="Box plots" sub="Box = Q1-Q3, red line = median, whiskers = 1.5 x IQR, circles = outliers">
      <div className="stack">{d.boxplots.map((b) => <BoxPlot key={b.label} box={b} />)}</div></Card>
  </>);
}

function Trends({ d }) {
  const t = d.trend_by_date, hr = d.hourly;
  return (<>
    <Obs items={d.observations.trends} />
    <Grid min={440}>
      <Card title="Flights per capture date"><BarChart data={t.map((r) => ({ label: r.date.slice(5), value: r.flights }))} unit="Flights" /></Card>
      <Card title="Mean delay by date (min)" sub="Dates with no delay data are skipped"><LineChart unit="Minutes" series={[{ name: "Mean delay", color: "#EF4444", points: t.map((r) => ({ x: r.date, y: r.mean_delay_min })) }]} /></Card>
      <Card title="Flights by local departure hour"><BarChart data={hr.map((r) => ({ label: String(r.dep_hour_local), value: r.flights }))} unit="Flights" /></Card>
      <Card title="Delayed share by hour (%)" sub="Of flights with a reported delay"><LineChart unit="% delayed" yMax={100} series={[{ name: "Delayed %", color: "#F59E0B", points: hr.map((r) => ({ x: String(r.dep_hour_local).padStart(2, "0"), y: r.delayed_pct_of_reported })) }]} /></Card>
    </Grid>
  </>);
}

function Corr({ d }) {
  const c = d.correlation;
  return (<>
    <Obs items={d.observations.relationships} />
    <Card title={c.method || "Correlation"} sub="Hover a cell for the sample size. Correlation does not imply causation.">
      {c.available ? <Heatmap labels={c.labels} matrix={c.matrix} n={c.n} /> : <Notice kind="warn">Not enough paired numeric data for a meaningful correlation.</Notice>}</Card>
    {c.available && <Card title="Strongest pairs"><DataTable dense sortable={false} pageSize={10} rows={c.pairs} columns={["a", "b", { key: "rho", label: "Spearman rho", align: "right" }, { key: "n", label: "n", align: "right" }]} /></Card>}
  </>);
}

function Outliers({ d }) {
  const entries = Object.entries(d.outliers || {});
  return (<>
    <Notice>Outliers are flagged with the 1.5 x IQR rule and <b>kept</b> in the data: a 68 minute delay is real, not an error.</Notice>
    {entries.map(([k, o]) => (
      <Card key={k} title={k.replace(/_/g, " ")} sub={`${o.outliers} outlier(s) of ${o.n} values (${pct(o.outlier_pct)}) • fences ${num(o.lower_fence, 1)} to ${num(o.upper_fence, 1)} • median ${num(o.median, 1)}`}>
        {o.rows?.length ? <DataTable dense sortable={false} rows={o.rows.map((r) => ({ ...r, flight_date: String(r.flight_date || "").slice(0, 10) }))} pageSize={8} /> : <p className="muted">No flagged rows.</p>}
      </Card>))}
  </>);
}

function Compare({ d }) {
  const cs = d.codeshare_vs_delay;
  const g = cs?.groups || {};
  return (<>
    <Grid min={440}>
      <Card title="Delay by airline" sub="Mean delay, airlines with delay data"><HBarChart unit="Mean delay (min)" labelW={160} data={d.delay_by_airline.map((r) => ({ label: r.airline_name, value: r.mean_delay_min }))} /></Card>
      <Card title="Delay by departure airport"><HBarChart unit="Mean delay (min)" color="#0D9488" data={d.delay_by_dep_airport.map((r) => ({ label: r.dep_iata, value: r.mean_delay_min }))} /></Card>
    </Grid>
    <Card title="Status vs delay"><DataTable dense sortable={false} rows={d.status_vs_delay} /></Card>
    {cs && Object.keys(g).length > 0 && <Card title="Codeshare vs operated flights: two-proportion z-test" sub="Is the delayed share different?">
      <dl className="dl">{Object.entries(g).map(([k, v]) => [<dt key={k + "t"}>{k}</dt>, <dd key={k}>{v.delayed} delayed of {v.n} ({pct((100 * v.delayed) / v.n)})</dd>])}
        {cs.test && <><dt>z / p-value</dt><dd>{cs.test.z} / {cs.test.p_value} {cs.test.p_value < 0.05 ? <Badge kind="warn">significant at 5%</Badge> : <Badge>not significant</Badge>}</dd></>}</dl>
      <p className="small muted">A snapshot of live flights is not a random sample, so treat the p-value as descriptive.</p></Card>}
  </>);
}

function Findings({ d }) {
  return (<><Card title="Key findings"><ul className="obs">{d.findings.map((t, i) => <li key={i}>{t}</li>)}</ul></Card>
    <Notice kind="warn"><b>Limits:</b> arrival times and most live-tracking fields are mostly empty in the API, delay is only reported for some flights, and the data is a small snapshot, so conclusions describe this snapshot, not the whole industry.</Notice></>);
}

function Figures({ q }) {
  const figs = useApi("/eda/figures");
  return <Async res={figs}>{(r) => (<Grid min={460}>{r.figures.map((fg) => (
    <Card key={fg.name} title={fg.title} actions={<Btn size="sm" icon="download" onClick={() => download(apiUrl(`/eda/figures/${fg.name}${q}`))}>PNG</Btn>}>
      <img className="fig" loading="lazy" alt={fg.title} src={apiUrl(`/eda/figures/${fg.name}${q}`)} /></Card>))}</Grid>)}</Async>;
}
