import { useMemo, useState } from "react";
import { Async, Btn, Card, DataTable, Empty, Field, Grid, Kpi, Modal, Notice, Page, SearchInput, Select, Skeleton, Spinner } from "../components/ui.jsx";
import { BarChart, GroupedBarChart, HBarChart } from "../components/charts.jsx";
import WorldMap from "../components/WorldMap.jsx";
import { StatusBadge } from "../components/brand.jsx";
import { Icon } from "../components/icons.jsx";
import { qs } from "../lib/api.js";
import { useApi, useDebounced } from "../lib/hooks.js";
import { C, DISPLAY_COLORS, STATUS_COLORS, hashParams, mins, num, pct } from "../lib/format.js";

export default function Airports() {
  const [q, setQ] = useState("");
  const [country, setCountry] = useState("");
  const dq = useDebounced(q, 250);
  const res = useApi(`/airports${qs({ q: dq })}`);
  const dl = useApi("/delays");
  const [sel, setSel] = useState(hashParams().open || null);
  const d = res.data;
  const countries = useMemo(() => [...new Set((d?.table || []).map((r) => r.country).filter(Boolean))].sort(), [d]);
  const rows = (d?.table || []).filter((r) => !country || r.country === country);
  const points = rows.filter((r) => r.latitude !== null && r.longitude !== null).map((r) => ({ iata: r.iata, name: r.name, lat: r.latitude, lon: r.longitude, flights: r.total }));
  return (
    <Page id="airports">
      <Async res={res} fallback={<Card><Skeleton h={300} /></Card>}>{(d) => !d.has_data ? (
        <Card><Empty title="No airport data" text="Run the Data Pipeline first." action={<a className="btn btn-primary" href="#/pipeline">Go to Data Pipeline</a>} /></Card>) : (<>
        <Notice>{d.scope}</Notice>
        <div className="kpi-row">
          <Kpi icon="airports" tone="blue" title="Airports" value={num(d.kpis.airports)} sub="seen in stored flights" />
          <Kpi icon="pin" tone="teal" title="Busiest in dataset" value={d.kpis.busiest} sub={`${d.kpis.busiest_total} flights · ${d.kpis.busiest_name || ""}`} />
          <Kpi icon="route" tone="navy" title="Routes" value={num(d.kpis.routes)} sub="distinct origin-destination" />
          <Kpi icon="plane" tone="sky" title="Flights" value={num(d.kpis.flights)} sub="stored" />
        </div>
        <Card icon="globe" title="Airport map" sub={`${points.length} of ${rows.length} airports have verified coordinates (OurAirports). Dot size = traffic. Click an airport for details.`}>
          {points.length ? <WorldMap airports={points} onAirport={(a) => setSel(a.iata)} /> : <Empty icon="pin" title="No coordinates available" text="None of the airports in this selection has reference coordinates, so the map is not drawn." />}
        </Card>
        <Grid min={440}>
          <Card icon="bars" title="Busiest airports in this dataset"><HBarChart unit="Flights" color={C.sky} data={d.chart.map((r) => ({ label: r.iata, value: r.total, sub: r.name }))} /></Card>
          <Card icon="swap" title="Departures versus arrivals" sub="Top 8 airports"><GroupedBarChart unit="Flights" categories={d.chart.slice(0, 8).map((r) => r.iata)} series={[{ name: "Departures", color: C.blue, values: d.chart.slice(0, 8).map((r) => r.departures) }, { name: "Arrivals", color: C.sky, values: d.chart.slice(0, 8).map((r) => r.arrivals) }]} /></Card>
          <Card icon="delays" title="Delay analysis by departure airport" sub="Mean reported delay; airports with enough delay values only">
            {dl.data?.has_data ? <HBarChart unit="Minutes" color={C.amber} data={dl.data.by_airport.slice(0, 10).map((r) => ({ label: r.dep_iata, value: r.avg_delay_min, sub: `${r.delay_values} flights with delay data, ${r.delayed_pct}% delayed` }))} /> : <Skeleton h={240} />}
          </Card>
        </Grid>
        <Card icon="table" title="All airports" sub={`${num(rows.length)} shown`}>
          <div className="form-grid" style={{ marginBottom: 12, maxWidth: 560 }}>
            <Field label="Search"><SearchInput value={q} onChange={setQ} placeholder="Code, name, city or country" label="Search airports" style={{ width: "100%", background: "#fff", border: "1px solid var(--border-strong)" }} /></Field>
            <Field label="Country"><Select value={country} onChange={setCountry} options={countries} placeholder="All countries" /></Field>
          </div>
          <DataTable rows={rows} rowKey="iata" onRowClick={(r) => setSel(r.iata)} selected={sel} pageSize={12} exportName="skylens_airports" empty="No airports match."
            columns={[{ key: "iata", label: "Code", render: (v) => <b className="strong">{v}</b> }, "name", "city", "country", { key: "departures", align: "right" }, { key: "arrivals", align: "right" }, { key: "total", align: "right" }, { key: "destinations", align: "right" }, { key: "airlines", align: "right" }]} /></Card>
      </>)}</Async>
      {sel && <Detail iata={sel} onClose={() => setSel(null)} />}
    </Page>
  );
}

function Detail({ iata, onClose }) {
  const res = useApi(`/airports/${iata}`);
  const d = res.data;
  return (
    <Modal title={d ? `${d.airport.iata} · ${d.airport.name}` : iata} onClose={onClose} wide>
      {res.error && !d ? <Notice kind="error">{res.error.message}</Notice> : !d ? <Spinner /> : (<div className="stack">
        <div className="dl-grid">
          <div><span>Location</span><b>{[d.airport.city, d.airport.country].filter(Boolean).join(", ") || "–"}</b></div>
          <div><span>Coordinates</span><b>{d.airport.latitude !== null ? `${d.airport.latitude.toFixed(3)}, ${d.airport.longitude.toFixed(3)}` : "Not available"}</b></div>
          <div><span>Departures / arrivals</span><b>{d.departures} / {d.arrivals}</b></div>
          <div><span>Delay data</span><b>{d.delay.values ? `${d.delay.values} flights · mean ${mins(d.delay.avg_delay_min)} · ${pct(d.delay.delayed_pct)} delayed` : "No delay values reported"}</b></div>
        </div>
        <Grid min={300}>
          {d.airlines.length > 0 && <div><h3>Airlines</h3><HBarChart unit="Flights" labelW={120} data={d.airlines.slice(0, 8).map((a) => ({ label: a.airline_name || a.airline_iata, value: a.flights }))} /></div>}
          {Object.keys(d.status).length > 0 && <div><h3>Status mix</h3><BarChart unit="Flights" height={200} data={Object.entries(d.status).map(([label, value]) => ({ label, value, color: STATUS_COLORS[label] }))} /></div>}
        </Grid>
        <Grid min={300}>
          {d.destinations.length > 0 && <div><h3>Top destinations</h3><DataTable dense pageSize={6} rows={d.destinations} /></div>}
          {d.origins.length > 0 && <div><h3>Top origins</h3><DataTable dense pageSize={6} rows={d.origins} /></div>}
        </Grid>
      </div>)}
    </Modal>
  );
}
