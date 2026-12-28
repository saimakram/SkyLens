import { Async, Card, DataTable, Empty, Grid, Kpi, Page, Skeleton } from "../components/ui.jsx";
import { Airline } from "../components/brand.jsx";
import { BarChart, Donut, HBarChart } from "../components/charts.jsx";
import { useApi } from "../lib/hooks.js";
import { C, STATUS_COLORS, num, pct } from "../lib/format.js";

export default function Analytics() {
  const res = useApi("/flight-analytics");
  return (
    <Page id="analytics">
      <Async res={res} fallback={<Card><Skeleton h={300} /></Card>}>{(d) => !d.has_data ? (
        <Card><Empty title="No flight data" text="Run the Data Pipeline first." action={<a className="btn btn-primary" href="#/pipeline">Go to Data Pipeline</a>} /></Card>) : (<>
        <div className="kpi-row five">
          <Kpi icon="users" tone="blue" title="Airlines" value={num(d.unique.airlines)} sub="distinct" />
          <Kpi icon="route" tone="teal" title="Routes" value={num(d.unique.routes)} sub="distinct" />
          <Kpi icon="plane" tone="navy" title="Flight numbers" value={num(d.unique.flight_numbers)} sub="distinct" />
          <Kpi icon="swap" tone="amber" title="Codeshared" value={pct(d.codeshare.share_pct)} sub={`${num(d.codeshare.codeshared)} flights`} />
          <Kpi icon="radar" tone="sky" title="Live-tracked" value={num(d.live_tracked)} sub="have a stored position" />
        </div>
        <Grid min={420}>
          <Card icon="gauge" title="Status distribution"><Donut sub="flights" data={d.status.map((s) => ({ label: s.flight_status, value: s.flights, color: STATUS_COLORS[s.flight_status] || C.slate }))} /></Card>
          <Card icon="users" title="Top airlines"><HBarChart unit="Flights" labelW={160} data={d.top_airlines.map((r) => ({ label: r.airline, value: r.flights }))} /></Card>
          <Card icon="clock" title="Departures by local hour"><BarChart unit="Flights" data={d.departure_hours.map((r) => ({ label: String(r.hour), value: r.flights }))} /></Card>
        </Grid>
        <Card icon="radar" title="Live positions" sub="From the latest stored snapshot (not real time)"><DataTable dense pageSize={8} search exportName="skylens_positions" rows={d.live_positions.map((r) => ({ ...r, live_altitude: Math.round(r.live_altitude), live_speed_kmh: Math.round(r.live_speed_kmh), live_latitude: r.live_latitude.toFixed(2), live_longitude: r.live_longitude.toFixed(2) }))}
          columns={[{ key: "flight_iata", label: "Flight", render: (v) => <b className="strong">{v}</b> }, { key: "airline_name", label: "Airline", render: (v) => <Airline name={v} size={22} /> }, "dep_iata", "arr_iata", "live_latitude", "live_longitude", { key: "live_altitude", label: "Altitude (m)", align: "right" }, { key: "live_speed_kmh", label: "Speed (km/h)", align: "right" }]} /></Card>
      </>)}</Async>
    </Page>
  );
}
