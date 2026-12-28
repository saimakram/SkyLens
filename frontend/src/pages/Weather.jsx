import { useState } from "react";
import { Async, Btn, Card, DataTable, Field, Grid, Notice, Page } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import { api, qs } from "../lib/api.js";
import { useApi, useDebounced, useToast } from "../lib/hooks.js";
import { useRefreshHandler } from "../lib/refresh.jsx";
import { label } from "../lib/format.js";

const icon = (c = "") => { const s = c.toLowerCase(); return /thunder|storm/.test(s) ? "storm" : /snow|sleet/.test(s) ? "snow" : /rain|drizzle|shower/.test(s) ? "rain" : /fog|mist/.test(s) ? "fog" : /clear|sun/.test(s) ? "sun" : /cloud|overcast/.test(s) ? "cloud" : "weather"; };
const METRICS = [["temperature_2m_max", "High", "thermo", "°C"], ["temperature_2m_min", "Low", "thermo", "°C"], ["wind_speed_10m_max", "Max wind", "wind", " km/h"], ["precipitation_sum", "Precipitation", "drop", " mm"], ["precipitation_probability_max", "Rain chance", "rain", "%"]];

export default function Weather() {
  const notify = useToast();
  const loc = useApi("/weather/location");
  const live = useApi("/weather/live-flights");
  const [text, setText] = useState("");
  const [iata, setIata] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState({});
  useRefreshHandler(async () => {
    const out = {};
    if (iata) out.res = await api(`/weather${qs({ iata, date, refresh: 1 })}`);
    out.loc = await api("/weather/location?refresh=1");
    out.live = await api("/weather/live-flights?refresh=1");
    const gotAny = !!out.res || (out.loc.configured && out.loc.weather) || out.live.flights.some((f) => f.weather);
    if (!gotAny) throw new Error(iata || out.loc.configured || out.live.flights.length ? "Open-Meteo returned no weather (it may be unreachable)." : "Nothing to refresh yet: choose an airport and press Get weather first.");
    if (out.res) setRes(out.res);
    setFresh(out);
    return `Weather refreshed from Open-Meteo${iata ? ` for ${iata}` : ""} (${(out.live.flights || []).length} live-flight point(s) re-checked).`;
  }, "weather");
  const dq = useDebounced(text, 250);
  const ac = useApi(dq.length >= 2 && dq.toUpperCase() !== iata ? `/airports/search?q=${encodeURIComponent(dq)}` : null);
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setRes(null);
    try { setRes(await api(`/weather${qs({ iata, date })}`)); } catch (err) { notify(err.message, "error"); } finally { setBusy(false); }
  };
  return (
    <Page id="weather">
      <Notice>Weather comes from <b>Open-Meteo</b> (no key) and is fetched on request: <b>forecast</b> for today/future dates, <b>recorded history</b> for past dates. SkyLens stores no weather and shows no simulated conditions. Weather is informational and never used to claim a delay cause. If the provider cannot be reached, “unavailable” is shown rather than guessed values.</Notice>
      <Card icon="weather" title="Airport weather" sub="Search an airport, pick a date, then Get weather.">
        <form onSubmit={go} className="stack">
          <div className="form-grid" style={{ maxWidth: 640 }}>
            <Field label="Airport" hint={iata ? `Selected: ${iata}` : "Type a city or code, then pick one"}>
              <div className="ac"><input value={text} onChange={(e) => { setText(e.target.value); setIata(""); }} placeholder="e.g. Dubai or DXB" autoComplete="off" />
                {ac.data?.results?.length > 0 && !iata && <ul className="ac-list">{ac.data.results.map((a) => <li key={a.iata}><button type="button" onClick={() => { setIata(a.iata); setText(`${a.iata} - ${a.name}`); }}><b>{a.iata}</b> {a.name}<span className="muted"> - {a.city}, {a.country}</span></button></li>)}</ul>}</div></Field>
            <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          <div><Btn kind="primary" type="submit" icon="weather" busy={busy} disabled={!iata}>Get weather</Btn></div>
        </form>
        {res && (<div className="stack" style={{ marginTop: 16 }}>
          {!res.available ? <Notice kind="warn"><b>Weather unavailable for {res.label || iata}.</b> {(res.notes || []).join(" ") || "No weather data for that date."}</Notice> : (<>
            <div className="wx-hero"><div className="wx-ic"><Icon name={icon(res.condition)} size={34} /></div>
              <div style={{ flex: 1, minWidth: 180 }}><div style={{ font: "700 20px var(--font-display)", color: "var(--navy)" }}>{res.label}</div><div className="muted">{res.condition} · {res.date}</div></div>
              <span className={`badge ${res.kind === "forecast" ? "b-blue" : "b-teal"}`}>{res.kind === "forecast" ? "Forecast" : res.kind === "history" || res.kind === "archive" ? "Recorded history" : res.kind}</span></div>
            <div className="wx-grid">{METRICS.filter(([k]) => res.daily?.[k] !== null && res.daily?.[k] !== undefined).map(([k, l, ic, u]) => <div className="wx-m" key={k}><div className="kpi-ic" style={{ background: "var(--blue-50)", color: "var(--blue)", width: 34, height: 34, borderRadius: 10, display: "grid", placeItems: "center" }}><Icon name={ic} size={17} /></div><div><span>{l}</span><b>{res.daily[k]}{u}</b></div></div>)}</div>
            {res.notes?.length > 0 && <p className="small muted">{res.notes.join(" ")}</p>}</>)}
          {res.attribution && <p className="small muted">{res.attribution}</p>}
          {res.retrieved_at && <p className="small muted">{res.cached ? "Served from a short-lived cache (under 10 min old)" : "Fetched live from Open-Meteo"} at {res.retrieved_at}.</p>}</div>)}
      </Card>
      <Grid min={420}>
        <Card icon="pin" title="Monitored location"><Async res={{ ...loc, data: fresh.loc || loc.data }}>{(l) => l.configured ? <p><b>{l.label}</b>: {l.summary || l.message}</p> : <p className="muted">{l.message} Set one on the Settings page.</p>}</Async></Card>
        <Card icon="radar" title="Weather near live-tracked flights" sub="Positions from stored flight records; weather fetched from Open-Meteo"><Async res={{ ...live, data: fresh.live || live.data }}>{(l) => l.flights.length ? <DataTable dense sortable={false} pageSize={6} rows={l.flights.map((f) => ({ flight: f.flight, latitude: f.latitude.toFixed(2), longitude: f.longitude.toFixed(2), weather: f.summary || "unavailable" }))} /> : <p className="muted">No stored flights have live positions.</p>}</Async></Card>
      </Grid>
    </Page>
  );
}
