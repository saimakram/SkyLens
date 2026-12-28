import { Card, Grid, Notice, Page } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

const STEPS = [["Extract", "download", "HTTP client with timeouts, retries and clear error mapping; raw responses archived."], ["Validate", "shield", "Pydantic gate on every API record; failures are stored with the reason and never loaded."], ["Transform", "layers", "pandas cleaning, UTC conversion, derived fields, deduplication, second Pydantic gate."], ["Load", "data", "Transactional natural-key upsert; reruns never duplicate."], ["Verify", "ok", "SQL integrity checks after every load."], ["EDA", "eda", "pandas analysis of the database with charts and written findings."]];
export default function About({ meta }) {
  const m = meta || {};
  return (
    <Page id="about">
      <Card icon="plane" title={`SkyLens ${m.version || ""}`} sub="Flight analytics and data engineering platform">
        <p>SkyLens extracts real flight records from the AviationStack API, validates them with Pydantic, cleans and transforms them with pandas, loads them into a relational SQLite database, and runs structured exploratory data analysis on the stored data. Everything is operated from this web interface.</p>
        <div className="grid" style={{ "--min": "250px", marginTop: 14 }}>{STEPS.map(([t, ic, s]) => <div key={t} className="wx-m" style={{ alignItems: "flex-start" }}><div className="kpi-ic" style={{ background: "var(--blue-50)", color: "var(--blue)", width: 34, height: 34, borderRadius: 10, display: "grid", placeItems: "center", flex: "none" }}><Icon name={ic} size={17} /></div><div><b>{t}</b><span style={{ fontSize: 12.5 }}>{s}</span></div></div>)}</div>
      </Card>
      <Grid min={420}>
        <Card icon="globe" title="Data sources">
          <ul className="obs"><li><b>AviationStack</b>: flights and live status (key required).</li><li><b>Open-Meteo</b>: weather (no key).</li><li><b>OurAirports</b> reference airports and <b>Natural Earth</b> land outlines (public domain) for maps.</li></ul>
          <Notice kind="warn">Stored flights are historical snapshots, not live status. Delays are shown only as the API reports them; missing values stay unknown. Airline logos are not bundled: carriers are shown as neutral identifier tiles (see <code>public/airline-logos/README.md</code>).</Notice></Card>
        <Card icon="server" title="Environment"><dl className="dl"><dt>Environment</dt><dd>{m.environment}</dd><dt>Admin protection</dt><dd>{m.auth?.mode}</dd><dt>Persistent storage</dt><dd>{m.persistent_storage ? "yes" : "not guaranteed"}</dd></dl></Card>
      </Grid>
    </Page>
  );
}
