import { useState } from "react";
import { Async, Btn, Card, DataTable, Empty, Field, Grid, Modal, Notice, Page, SearchInput, Segmented, Select, Skeleton, Spinner } from "../components/ui.jsx";
import { Airline, AirlineMark, StatusBadge } from "../components/brand.jsx";
import { BarChart, Donut, HBarChart } from "../components/charts.jsx";
import { Icon } from "../components/icons.jsx";
import { qs } from "../lib/api.js";
import { useApi, useDebounced } from "../lib/hooks.js";
import { C, DISPLAY_COLORS, hashParams, label, mins, num, pct } from "../lib/format.js";

const tone = (v) => (v === null || v === undefined ? ["var(--slate-bg)", "No data"] : v >= 80 ? [C.green, "Good"] : v >= 50 ? [C.amber, "Fair"] : [C.red, "Poor"]);
const BUCKET = [C.green, "#FCD34D", C.amber, "#F97316", "#EA580C", C.red];

export default function Airlines() {
  const [f, setF] = useState({ q: "", min_flights: 1, rank: "flights" });
  const dq = useDebounced(f.q, 250);
  const res = useApi(`/airlines${qs({ ...f, q: dq })}`);
  const [picked, setPicked] = useState([]);
  const [open, setOpen] = useState(hashParams().open || null);
  const [view, setView] = useState("cards");
  const cmp = useApi(picked.length >= 2 ? `/airlines/compare?codes=${picked.join(",")}` : null);
  const toggle = (c) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : p.length < 4 ? [...p, c] : p));
  return (
    <Page id="airlines">
      <div className="filter-bar" role="search">
        <Field label="Search airline"><SearchInput value={f.q} onChange={(v) => setF((x) => ({ ...x, q: v }))} placeholder="Name or IATA code" label="Search airlines" style={{ width: "100%", background: "#fff", border: "1px solid var(--border-strong)" }} /></Field>
        <Field label="Rank by"><Select value={f.rank} onChange={(v) => setF((x) => ({ ...x, rank: v }))} options={[{ value: "flights", label: "Flight records" }, { value: "avg_delay", label: "Lowest mean delay" }, { value: "delayed_pct", label: "Lowest delayed share" }]} /></Field>
        <Field label="Minimum flights"><Select value={f.min_flights} onChange={(v) => setF((x) => ({ ...x, min_flights: v }))} options={[1, 5, 10, 20].map((n) => ({ value: n, label: `${n}+` }))} /></Field>
        <div className="fb-end"><Segmented label="View" value={view} onChange={setView} options={[{ value: "cards", label: "Cards" }, { value: "table", label: "Table" }]} /></div>
      </div>
      <Async res={res} fallback={<Card><Skeleton h={300} /></Card>}>{(d) => !d.has_data ? (
        <Card><Empty title="No airline data" text="Run the Data Pipeline first." action={<a className="btn btn-primary" href="#/pipeline">Go to Data Pipeline</a>} /></Card>) : (<>
        <Notice>{d.note} {d.period}. Rates need at least {d.min_flights_rule} flights and {d.min_delay_values_rule} delay values; smaller samples are flagged “small sample”.</Notice>
        <Card icon="bars" title="Airlines by stored flight records"><HBarChart unit="Flight records" labelW={170} data={d.table.slice(0, 10).map((r) => ({ label: r.airline_name, value: r.flights, sub: `${r.routes} routes · on-time basis ${r.delay_values} flights` }))} /></Card>
        {picked.length > 0 && <Card icon="swap" title="Compare airlines" sub={picked.length < 2 ? `${picked.length} selected: choose at least two (max 4).` : `Comparing ${picked.join(", ")}`} actions={<Btn size="sm" onClick={() => setPicked([])}>Clear selection</Btn>}>
          {picked.length >= 2 && <Async res={cmp} fallback={<Skeleton h={200} />}>{(c) => (<Grid min={320}>{c.metrics.map((m) => (
            <div key={m.metric} title={d.definitions[m.metric]}><h3>{label(m.metric)}</h3><HBarChart labelW={110} data={c.airlines.map((a) => ({ label: a, value: m.values[a] ?? 0 }))} />{d.definitions[m.metric] && <p className="small muted">{d.definitions[m.metric]}</p>}</div>))}</Grid>)}</Async>}
        </Card>}
        {view === "cards" ? (
          <div className="grid" style={{ "--min": "290px" }}>{d.table.slice(0, 60).map((r) => { const ot = r.delay_values ? 100 - r.delayed_pct : null; const [col, word] = tone(ot); return (
            <div key={r.airline_iata} style={{ position: "relative" }}>
              <button type="button" className={`ac-card ${picked.includes(r.airline_iata) ? "sel" : ""}`} onClick={() => setOpen(r.airline_iata)} aria-label={`${r.airline_name}: ${r.flights} flights. Open details.`}>
                <span className="ac-top"><AirlineMark code={r.airline_iata} name={r.airline_name} size={42} /><span style={{ minWidth: 0 }}><b>{r.airline_name}</b><span className="muted small">{r.airline_iata} · {r.routes} routes</span></span></span>
                <span className="ac-stats"><span><span>Flights</span><b>{num(r.flights)}</b></span><span><span>Avg delay</span><b>{r.avg_delay_min === null ? "n/a" : mins(r.avg_delay_min)}</b></span><span><span>Cancelled</span><b>{pct(r.cancel_rate_pct)}</b></span></span>
                <span><span className="row" style={{ justifyContent: "space-between", fontSize: 12 }}><span className="muted">On-time (of {r.delay_values} with delay data)</span><b style={{ color: "var(--navy)" }}>{ot === null ? "n/a" : pct(ot)} · {word}</b></span>
                  <span className="pbar" style={{ display: "block", marginTop: 5 }} role="img" aria-label={`On-time ${ot === null ? "not available" : pct(ot)}`}><i style={{ width: `${ot ?? 0}%`, background: col }} /></span></span>
                {r.small_sample && <span className="badge b-amber" style={{ alignSelf: "flex-start" }}><Icon name="warn" size={12} />Small sample</span>}
              </button>
              <label className="check" style={{ position: "absolute", top: 12, right: 12, background: "#fff", padding: "2px 6px", borderRadius: 8, fontSize: 12 }}><input type="checkbox" checked={picked.includes(r.airline_iata)} onChange={() => toggle(r.airline_iata)} aria-label={`Compare ${r.airline_name}`} />Compare</label>
            </div>); })}</div>
        ) : (
          <Card icon="table" title="Airline ranking" sub={`${d.table.length} airlines · click a row for details`}>
            <DataTable rows={d.table} rowKey="airline_iata" pageSize={12} search exportName="skylens_airlines" onRowClick={(r) => setOpen(r.airline_iata)}
              columns={[{ key: "airline_name", label: "Airline", render: (v, r) => <Airline code={r.airline_iata} name={v} sub={r.airline_iata} /> }, { key: "flights", align: "right" }, { key: "routes", align: "right" },
                { key: "avg_delay_min", label: "Mean delay", align: "right", render: (v) => (v === null ? <span className="delay-na">n/a</span> : mins(v)) }, { key: "delayed_pct", label: "Delayed %", align: "right", render: (v) => (v === null ? "n/a" : pct(v)) },
                { key: "cancel_rate_pct", label: "Cancel %", align: "right", render: (v) => pct(v) }, { key: "small_sample", label: "Sample", render: (v) => <span className={`badge ${v ? "b-amber" : "b-green"}`}>{v ? "small" : "ok"}</span> },
                { key: "airline_iata", label: "Compare", render: (v) => <Btn size="sm" kind={picked.includes(v) ? "soft" : "plain"} onClick={(e) => { e.stopPropagation(); toggle(v); }}>{picked.includes(v) ? "Selected" : "Select"}</Btn> }]} /></Card>)}
      </>)}</Async>
      {open && <Detail code={open} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function Detail({ code, onClose }) {
  const res = useApi(`/airlines/${code}`);
  const d = res.data;
  return (
    <Modal title={d ? `${d.airline.airline_name} (${code})` : code} onClose={onClose} wide>
      {res.error && !d ? <Notice kind="error">{res.error.message}</Notice> : !d ? <Spinner /> : (<div className="stack">
        <div className="row" style={{ gap: 14 }}><AirlineMark code={code} name={d.airline.airline_name} size={48} />
          <div className="dl-grid" style={{ flex: 1 }}><div><span>Flights</span><b>{num(d.airline.flights)}</b></div><div><span>Routes</span><b>{num(d.airline.routes)}</b></div><div><span>Mean delay</span><b>{d.airline.avg_delay_min === null ? "n/a" : mins(d.airline.avg_delay_min)}</b></div><div><span>Cancelled</span><b>{pct(d.airline.cancel_rate_pct)}</b></div></div></div>
        {d.airline.small_sample && <Notice kind="warn">Small sample: fewer than {10} flights or {5} delay values. Treat these figures with caution.</Notice>}
        <Grid min={300}>
          <div><h3>Status mix</h3><Donut sub="flights" size={150} data={d.status.map((s) => ({ label: s.status, value: s.flights, color: DISPLAY_COLORS[s.status] || C.slate }))} /></div>
          <div><h3>Delay buckets</h3><BarChart height={200} data={d.delay_buckets.map((b, i) => ({ label: b.label, value: b.flights, color: BUCKET[i] }))} /><p className="small muted">{d.delay_unknown} flights have no delay value (unknown).</p></div>
        </Grid>
        <Grid min={300}><div><h3>Top routes</h3><DataTable dense pageSize={6} rows={d.routes} /></div><div><h3>Busiest airports</h3><HBarChart labelW={60} data={d.airports.slice(0, 8).map((a) => ({ label: a.iata, value: a.flights }))} /></div></Grid>
      </div>)}
    </Modal>
  );
}
