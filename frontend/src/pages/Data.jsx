import { Async, Badge, Btn, Card, DataTable, Grid, Notice, Page } from "../components/ui.jsx";
import { apiUrl } from "../lib/api.js";
import { useApi } from "../lib/hooks.js";
import { download, label, num, ts } from "../lib/format.js";

export default function Data() {
  const res = useApi("/data/info");
  return (
    <Page id="data">
      <Async res={res}>{(d) => (<>
        <Card title="Database" sub="SQLite file used by the pipeline and every page">
          <dl className="dl"><dt>File</dt><dd>{d.info.path} ({d.info.size_kb} KB)</dd><dt>Last successful run</dt><dd>{d.info.last_success || "never"}</dd><dt>Last attempt</dt><dd>{d.last_attempt ? `${d.last_attempt.status}: ${d.last_attempt.message}` : "none"}</dd></dl>
        </Card>
        <Grid min={380}>
          <Card title="Table sizes"><DataTable dense sortable={false} rows={Object.entries(d.tables).map(([table, rows]) => ({ table, rows: num(rows) }))} /></Card>
          <Card title="Integrity checks" actions={<Badge kind={d.verification.all_checks_passed ? "success" : "error"}>{d.verification.all_checks_passed ? "all passed" : "FAILED"}</Badge>}>
            <dl className="dl">{Object.entries(d.verification).filter(([k]) => k !== "all_checks_passed").map(([k, v]) => [<dt key={k + "k"}>{label(k)}</dt>, <dd key={k}>{String(v)}</dd>])}</dl></Card>
        </Grid>
        <Card title="Export stored data" sub="Straight from the database">
          <div className="row">{[["flights", "csv"], ["flights", "json"], ["airports", "csv"], ["airports", "json"]].map(([t, f]) => <Btn key={t + f} icon="download" onClick={() => download(apiUrl(`/data/export?table=${t}&format=${f}`))}>{t} ({f.toUpperCase()})</Btn>)}
            <Btn icon="download" onClick={() => download(apiUrl("/data/summary"))}>Analytics summary (JSON)</Btn></div></Card>
        <Notice>To add or refresh data, use the <a href="#/pipeline">ETL Pipeline</a> page. Records are upserted by natural key, so repeated runs never create duplicates.</Notice>
      </>)}</Async>
    </Page>
  );
}
