import { useState } from "react";
import { Async, Btn, Card, DataTable, Field, Notice, Page, Select } from "../components/ui.jsx";
import { apiUrl, qs } from "../lib/api.js";
import { useApi } from "../lib/hooks.js";
import { download, num } from "../lib/format.js";

export default function Reports() {
  const ds = useApi("/reports/datasets");
  const [name, setName] = useState("Flights (stored snapshots)");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const q = qs({ dataset: name, from, to });
  const pv = useApi(`/reports/preview${q}`);
  return (
    <Page id="reports">
      <Card title="Choose a dataset">
        <div className="form-grid">
          <Field label="Dataset"><Select value={name} onChange={setName} options={ds.data?.datasets || [name]} /></Field>
          <Field label="From date"><Select value={from} onChange={setFrom} options={ds.data?.dates || []} placeholder="Earliest" /></Field>
          <Field label="To date"><Select value={to} onChange={setTo} options={ds.data?.dates || []} placeholder="Latest" /></Field>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          {["csv", "xlsx", "pdf"].map((f) => <Btn key={f} icon="download" onClick={() => download(apiUrl(`/reports/download${q}&format=${f}`))}>{f.toUpperCase()}</Btn>)}
          <Btn kind="primary" icon="download" onClick={() => download(apiUrl("/reports/workbook"))}>Full workbook (all datasets)</Btn>
        </div>
      </Card>
      <Async res={pv}>{(p) => (<>
        <Card title="Report metadata" sub="Included in every export"><dl className="dl"><dt>Title</dt><dd>{p.meta.title}</dd><dt>Rows</dt><dd>{num(p.meta.rows)}</dd><dt>Period</dt><dd>{p.meta.reporting_period}</dd><dt>Filters</dt><dd>{typeof p.meta.filters === "string" ? p.meta.filters : JSON.stringify(p.meta.filters)}</dd><dt>Sources</dt><dd>{p.meta.sources.join("; ")}</dd><dt>Generated</dt><dd>{p.meta.generated_utc} UTC</dd></dl>
          <ul className="obs">{p.meta.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul></Card>
        <Card title="Preview" sub={`First ${Math.min(500, p.rows)} of ${num(p.rows)} rows`}>{p.rows ? <DataTable rows={p.preview} pageSize={10} dense /> : <Notice>This dataset is empty for the selection.</Notice>}</Card></>)}</Async>
    </Page>
  );
}
