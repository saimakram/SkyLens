import { useState } from "react";
import { Async, Btn, Card, Chips, DataTable, Empty, Field, Grid, Kpi, Notice, Page, Select, Skeleton } from "../components/ui.jsx";
import { Airline, StatusBadge } from "../components/brand.jsx";
import { BarChart, Donut, HBarChart, Histogram } from "../components/charts.jsx";
import { useFlightDetail } from "../components/FlightDetail.jsx";
import { api, qs } from "../lib/api.js";
import { useApi, useToast } from "../lib/hooks.js";
import { C, DISPLAY_COLORS, dateShort, delayText, mins, num, pct, timeHM } from "../lib/format.js";

const EMPTY = { airline: "", airport: "", status: "", from: "", to: "" };
const BUCKET = [C.green, "#FCD34D", C.amber, "#F97316", "#EA580C", C.red];

export default function Delays({ meta }) {
  const notify = useToast();
  const open = useFlightDetail();
  const [f, setF] = useState(EMPTY);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const opts = useApi("/flights/options");
  const res = useApi(`/delays${qs(f)}`);
  const dash = useApi(`/dashboard${qs(f)}`);
  const obs = useApi("/status/observations");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(null);
  const lookup = async (e) => {
    e.preventDefault(); setBusy(true); setLive(null);
    try { const r = await api("/status/live", { method: "POST", body: { flight: code } }); setLive(r); obs.reload(); }
    catch (err) { notify(err.message, err.code === "admin_token_required" ? "warning" : "error"); }
    finally { setBusy(false); }
  };
  const keyOk = meta?.sources.aviationstack.configured;
  const o = opts.data;
  const chips = Object.keys(EMPTY).filter((k) => f[k]).map((k) => ({ key: k, label: k === "airline" ? o?.airlines.find((a) => a.value === f.airline)?.label : k === "from" ? `From ${f.from}` : k === "to" ? `To ${f.to}` : `${k === "status" ? "Status" : "Airport"}: ${f[k]}` }));
  const dates = o?.dates || [];
  return (
    <Page id="delays">
      <div className="filter-bar" role="group" aria-label="Status and delay filters">
        <Field label="From date"><input type="date" value={f.from} min={dates[0]} max={dates[dates.length - 1]} onChange={(e) => set("from")(e.target.value)} /></Field>
        <Field label="To date"><input type="date" value={f.to} min={dates[0]} max={dates[dates.length - 1]} onChange={(e) => set("to")(e.target.value)} /></Field>
        <Field label="Airline"><Select value={f.airline} onChange={set("airline")} options={o?.airlines || []} placeholder="All airlines" /></Field>
        <Field label="Airport"><Select value={f.airport} onChange={set("airport")} options={o?.airports || []} placeholder="All airports" /></Field>
        <Field label="Status"><Select value={f.status} onChange={set("status")} options={o?.statuses || []} placeholder="All statuses" /></Field>
      </div>
      <Chips items={chips} onRemove={(k) => set(k)("")} onClear={() => setF(EMPTY)} />
      <Async res={res} fallback={<Card><Skeleton h={300} /></Card>}>{(d) => !d.has_data ? (
        <Card><Empty title="No stored flights" text="Run the Data Pipeline to populate delay analytics." action={<a className="btn btn-primary" href="#/pipeline">Go to Data Pipeline</a>} /></Card>) : d.kpis.shown === 0 ? (
        <Card><Empty icon="search" title="No flights match these filters" text="Change or clear the filters." action={<Btn onClick={() => setF(EMPTY)}>Clear filters</Btn>} /></Card>) : (<>
        <div className="kpi-row">
          <Kpi icon="plane" tone="blue" title="Flights analysed" value={num(d.kpis.shown)} sub={`${num(d.kpis.with_delay_data)} report a delay value`} />
          <Kpi icon="clock" tone="amber" title="Delayed share" value={pct(d.kpis.delayed_share_pct)} sub="of flights with delay data" />
          <Kpi icon="timer" tone="amber" title="Mean delay" value={mins(d.kpis.avg_delay_min)} sub={`median ${mins(d.kpis.median_delay_min)}`} />
          <Kpi icon="ban" tone="red" title="Cancelled" value={num(d.kpis.cancelled)} sub={`${pct(d.kpis.cancel_rate_pct)} of flights`} />
          <Kpi icon="calendar" tone="navy" title="Period" value={d.scope.date_min ? dateShort(d.scope.date_min) : "–"} sub={d.scope.date_max ? `to ${dateShort(d.scope.date_max)}` : ""} />
        </div>
        <Notice>A flight with <b>no reported delay is unknown, not on time</b>; “No data” in the table differs from “0 min”. Rates use only flights that report a delay value.</Notice>
        <Grid min={420}>
          <Card icon="gauge" title="Status distribution" sub="Same definitions as the dashboard">{dash.data && !dash.data.empty ? <Donut sub="flights" data={dash.data.status.map((s) => ({ label: s.status, value: s.flights, color: DISPLAY_COLORS[s.status] || C.slate }))} /> : <Skeleton h={190} />}</Card>
          <Card icon="delays" title="Delay buckets" sub={dash.data?.delay_unknown !== undefined ? `${num(dash.data.delay_unknown)} flights have no delay value and are not shown` : undefined}>{dash.data && !dash.data.empty ? <BarChart unit="Flights" data={dash.data.delay_buckets.map((b, i) => ({ label: b.label, value: b.flights, color: BUCKET[i] }))} /> : <Skeleton h={240} />}</Card>
          <Card icon="bars" title="Delay distribution" sub={`${num(d.distribution.zero)} flights reported 0 min and are not shown`}><Histogram bins={d.distribution.bins} xLabel="Delay (minutes)" color={C.amber} /></Card>
          <Card icon="clock" title="Mean delay by departure hour (UTC)"><BarChart unit="Minutes" color={C.amber} data={d.by_hour.map((r) => ({ label: String(r.hour), value: r.avg_delay_min }))} /></Card>
          <Card icon="users" title="Airlines by mean delay" sub="Airlines with enough delay values"><HBarChart unit="Minutes" labelW={160} color={C.amber} data={d.by_airline.slice(0, 10).map((r) => ({ label: r.airline_name, value: r.avg_delay_min, sub: `${r.delay_values} flights with delay data, ${r.delayed_pct}% delayed` }))} /></Card>
          <Card icon="airports" title="Departure airports by mean delay"><HBarChart unit="Minutes" color={C.sky} data={d.by_airport.slice(0, 10).map((r) => ({ label: r.dep_iata, value: r.avg_delay_min, sub: `${r.delay_values} flights with delay data` }))} /></Card>
        </Grid>
        <Card icon="table" title="Flight status and delay detail" sub={d.table_truncated ? `Showing the first ${d.table.length} of ${num(d.kpis.shown)} · click a row for details` : "Click a row for details"}>
          <DataTable rows={d.table} pageSize={12} search exportName="skylens_status_delays" onRowClick={open} sortable
            columns={[{ key: "flight_date", label: "Date", render: dateShort }, { key: "flight_iata", label: "Flight", render: (v) => <b className="strong">{v}</b> },
              { key: "airline_name", label: "Airline", render: (v, r) => <Airline code={r.airline_iata} name={v} /> }, { key: "display_status", label: "Status", render: (v) => <StatusBadge status={v} /> },
              { key: "dep_iata", label: "From" }, { key: "arr_iata", label: "To" }, { key: "dep_scheduled", label: "Dep (UTC)", render: timeHM }, { key: "arr_scheduled", label: "Arr (UTC)", render: timeHM },
              { key: "max_delay_min", label: "Delay", align: "right", render: (v) => <span className={v > 0 ? "delay-bad" : v === 0 ? "delay-ok" : "delay-na"}>{delayText(v)}</span> }]} /></Card></>)}</Async>
      <Card icon="radar" title="Live flight status lookup" sub="Looks the flight up in AviationStack right now (uses one API request).">
        {!keyOk && <Notice kind="warn">No AviationStack key is configured on the server, so live lookups are unavailable. Everything above uses stored data.</Notice>}
        <form className="row" onSubmit={lookup} style={{ alignItems: "flex-end", marginTop: 8 }}>
          <Field label="Flight number"><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="PK301" maxLength={8} required /></Field>
          <Btn kind="primary" type="submit" icon="search" busy={busy} disabled={!keyOk}>Look up</Btn>
        </form>
        {live && (live.records.length ? (<><p className="muted small">{live.message}</p><DataTable rows={live.records} pageSize={5} dense /></>) : <Notice>{live.message}</Notice>)}
      </Card>
      {obs.data?.rows?.length > 0 && <Card icon="data" title="Live lookups you ran" sub="Saved observations"><DataTable rows={obs.data.rows} pageSize={6} dense /></Card>}
    </Page>
  );
}
