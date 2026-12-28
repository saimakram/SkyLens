import { useState } from "react";
import { Async, Btn, Card, DataTable, Empty, Field, Kpi, Notice, Page, Select, Skeleton } from "../components/ui.jsx";
import { HBarChart } from "../components/charts.jsx";
import WorldMap from "../components/WorldMap.jsx";
import { Icon } from "../components/icons.jsx";
import { qs } from "../lib/api.js";
import { useApi } from "../lib/hooks.js";
import { C, hashParams, num } from "../lib/format.js";

export default function RouteMap() {
  const h = hashParams();
  const [f, setF] = useState({ origin: h.origin || "", destination: h.destination || "", min_flights: 1 });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const res = useApi(`/routes${qs(f)}`);
  const [sel, setSel] = useState(null);
  return (
    <Page id="map">
      <Async res={res} fallback={<Card><Skeleton h={360} /></Card>}>{(r) => !r.has_data ? (
        <Card><Empty title="No route data" text="Run the Data Pipeline first." action={<a className="btn btn-primary" href="#/pipeline">Go to Data Pipeline</a>} /></Card>) : (<>
        <div className="kpi-row">
          <Kpi icon="route" tone="blue" title="Routes" value={num(r.kpis.routes)} sub={r.truncated ? "first 600 shown" : "shown"} />
          <Kpi icon="airports" tone="teal" title="Airports" value={num(r.kpis.airports)} sub="on the map" />
          <Kpi icon="plane" tone="navy" title="Flights" value={num(r.kpis.flights)} sub="on these routes" />
          <Kpi icon="globe" tone="amber" title="Longest route" value={r.kpis.longest || "–"} sub={r.kpis.longest_km ? `${num(r.kpis.longest_km)} km` : ""} />
        </div>
        {r.dropped_no_coordinates > 0 && <Notice kind="warn">{r.dropped_no_coordinates} route(s) are not drawn because an airport has no known coordinates; they remain in the table counts only if coordinates exist.</Notice>}
        <div className="filter-bar">
          <Field label="Origin"><Select value={f.origin} onChange={set("origin")} options={r.filters.origins} placeholder="Any" /></Field>
          <Field label="Destination"><Select value={f.destination} onChange={set("destination")} options={r.filters.destinations} placeholder="Any" /></Field>
          <Field label="Min flights per route"><input type="number" min="1" value={f.min_flights} onChange={(e) => set("min_flights")(e.target.value || 1)} /></Field>
          {(f.origin || f.destination || f.min_flights > 1) && <div className="fb-end"><Btn size="sm" icon="filter-x" onClick={() => setF({ origin: "", destination: "", min_flights: 1 })}>Reset</Btn></div>}
        </div>
        <Card icon="map" title="Route map" sub="Great-circle paths between real airport coordinates (Natural Earth land, OurAirports). Drag to pan; use + / − to zoom. Line width = flight count.">
          <WorldMap routes={r.routes} airports={r.airports.map((a) => ({ iata: a.iata, lat: a.lat, lon: a.lon, flights: a.flights }))} highlight={sel?.origin} onRoute={setSel} onAirport={(a) => set("origin")(a.iata)} />
          {sel && <p className="small" aria-live="polite" style={{ marginTop: 10 }}><b>{sel.origin} → {sel.destination}</b>: {sel.flights} flight(s), {num(sel.distance_km)} km, {sel.airlines} airline(s) ({sel.airline_list})</p>}
        </Card>
        <div className="grid" style={{ "--min": "440px" }}>
          <Card icon="bars" title="Most frequent routes"><HBarChart unit="Flights" color={C.navy} labelW={110} data={r.routes.slice(0, 10).map((x) => ({ label: `${x.origin} → ${x.destination}`, value: x.flights, sub: `${num(x.distance_km)} km · ${x.airline_list}` }))} /></Card>
          <Card icon="table" title="Routes table" sub="Click a row to highlight it on the map">
            <DataTable dense pageSize={8} search exportName="skylens_routes" rowKey="route_id" onRowClick={setSel}
              rows={r.routes.map(({ path, ...x }) => ({ ...x, route_id: x.origin + x.destination }))} selected={sel ? sel.origin + sel.destination : undefined}
              columns={[{ key: "origin", render: (v, x) => <span className="route-cell">{v}<Icon name="arrow" size={12} />{x.destination}</span>, label: "Route" }, { key: "flights", align: "right" }, { key: "airlines", align: "right" }, { key: "distance_km", label: "Distance (km)", align: "right" }, "airline_list"]} /></Card>
        </div>
      </>)}</Async>
    </Page>
  );
}
