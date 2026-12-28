import { useEffect, useRef, useState } from "react";
import { Async, Badge, Btn, Card, DataTable, Empty, Field, Grid, Kpi, KpiRow, Modal, Notice, Page, Select, Spinner, Tabs } from "../components/ui.jsx";
import { GroupedBarChart, HBarChart } from "../components/charts.jsx";
import { api } from "../lib/api.js";
import { useApi, useInterval, useToast } from "../lib/hooks.js";
import { num, pct, ts } from "../lib/format.js";
import { StatusBadge } from "../components/brand.jsx";

const STATUS = ["scheduled", "active", "landed", "cancelled", "incident", "diverted"];
const stageText = (k, d) => {
  if (!d || !Object.keys(d).length) return "Waiting";
  if (d.error) return d.error;
  if (d.skipped) return "Nothing to do (empty response)";
  switch (k) {
    case "extract": return d.records !== undefined ? `${num(d.records)} records fetched` : "Calling API / reading archive…";
    case "validate": return d.accepted !== undefined ? `${num(d.accepted)} accepted, ${num(d.rejected)} rejected` : "Checking records…";
    case "transform": return d.rows_ready !== undefined ? `${num(d.rows_ready)} rows ready, ${num(d.duplicates_removed)} duplicates dropped, ${num(d.rejected)} rejected` : "Cleaning with pandas…";
    case "load": return d.inserted !== undefined ? `${num(d.inserted)} inserted, ${num(d.updated)} updated` : "Writing to SQLite…";
    case "verify": return d.passed !== undefined ? (d.passed ? "All integrity checks passed" : "Integrity check FAILED") : "Running SQL checks…";
    default: return "";
  }
};

export default function Pipeline({ meta }) {
  const notify = useToast();
  const overview = useApi("/etl/overview");
  const archive = useApi("/etl/archive");
  const [tab, setTab] = useState("runs");
  const [job, setJob] = useState(null);
  const [detail, setDetail] = useState(null);
  const [mode, setMode] = useState("live");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ limit: 100, pages: 1, status: "", dep: "", arr: "", airline: "", flight: "" });
  const [rebuild, setRebuild] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const finished = useRef(null);
  const owned = useRef(new Set());   // jobs started by the global Refresh button: it reports their result itself
  useEffect(() => {
    const on = (e) => { const j = e.detail; owned.current.add(j.id); setJob(j);
      if (j.status !== "running" && finished.current !== j.id) { finished.current = j.id; overview.reload(); archive.reload(); } };
    window.addEventListener("skylens:job", on); return () => window.removeEventListener("skylens:job", on);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // Resume a job that is already running (page reload / another tab).
  useEffect(() => { api("/etl/status").then((s) => s.running && setJob(s.running)).catch(() => {}); }, []);
  useInterval(() => {
    if (!job) return;
    api(`/etl/jobs/${job.id}`).then((j) => {
      setJob(j);
      if (j.status !== "running" && finished.current !== j.id) {
        finished.current = j.id; overview.reload(); archive.reload();
        if (!owned.current.has(j.id)) j.status === "success" ? notify(`ETL ${j.kind} finished.`, "success") : notify(`ETL failed: ${j.error?.message}`, "error");
      }
    }).catch(() => {});
  }, 600, job?.status === "running");

  const start = async (path, body) => {
    setBusy(true);
    try { const j = await api(path, { method: "POST", body }); finished.current = null; setJob(j); }
    catch (e) { notify(e.message, e.code === "admin_token_required" ? "warning" : "error"); }
    finally { setBusy(false); }
  };
  const running = job?.status === "running";
  const keyOk = meta?.sources.aviationstack.configured;

  return (
    <Page id="pipeline">
      <Notice>
        <b>How the data flows:</b> AviationStack API &rarr; <b>Extract</b> (timeouts, retries, error mapping) &rarr; <b>Validate</b> (Pydantic gate 1) &rarr; <b>Transform</b> (pandas cleaning, UTC conversion, derived fields, Pydantic gate 2) &rarr; <b>Load</b> (SQLite upsert in one transaction) &rarr; <b>Verify</b> (SQL integrity checks) &rarr; <a href="#/eda">EDA on the stored data</a>.
      </Notice>
      <Card title="Run the pipeline" sub="One run at a time. Rejected records are never loaded, and re-running never duplicates rows (natural-key upsert).">
        <Tabs value={mode} onChange={setMode} tabs={[{ value: "live", label: "Live API run" }, { value: "replay", label: "Replay archived real responses" }]} />
        {mode === "live" ? (
          <div className="stack" style={{ marginTop: 14 }}>
            {!keyOk && <Notice kind="warn">No AviationStack API key is configured on the server (<code>AVIATIONSTACK_API_KEY</code>). The live run is unavailable; use <b>Replay</b> to run the same pipeline on saved real API responses.</Notice>}
            <div className="form-grid">
              <Field label={`Records (1-${meta?.limits.max_record_limit ?? 1000})`} hint="Free plans: up to 100 per request"><input type="number" min="1" max={meta?.limits.max_record_limit} value={form.limit} onChange={(e) => set("limit")(e.target.value)} /></Field>
              <Field label="API requests (pages)" hint="Each page uses quota"><input type="number" min="1" max="5" value={form.pages} onChange={(e) => set("pages")(e.target.value)} /></Field>
              <Field label="Status"><Select value={form.status} onChange={set("status")} options={STATUS} placeholder="Any status" /></Field>
              <Field label="Departure (IATA)"><input maxLength={3} placeholder="LHR" value={form.dep} onChange={(e) => set("dep")(e.target.value.toUpperCase())} /></Field>
              <Field label="Arrival (IATA)"><input maxLength={3} placeholder="JFK" value={form.arr} onChange={(e) => set("arr")(e.target.value.toUpperCase())} /></Field>
              <Field label="Airline name"><input placeholder="Emirates" value={form.airline} onChange={(e) => set("airline")(e.target.value)} /></Field>
              <Field label="Flight number"><input placeholder="201" maxLength={8} value={form.flight} onChange={(e) => set("flight")(e.target.value)} /></Field>
            </div>
            <div className="row"><Btn kind="primary" icon="play" busy={busy || running} disabled={!keyOk} onClick={() => start("/etl/run", { ...form, limit: Number(form.limit), pages: Number(form.pages) })}>{running ? "Running…" : "Run live ETL"}</Btn>
              <span className="muted small">{meta?.limits.etl_min_interval_s ? `Minimum ${meta.limits.etl_min_interval_s}s between live runs.` : ""}</span></div>
          </div>) : (
          <div className="stack" style={{ marginTop: 14 }}>
            <Async res={archive}>{(a) => (<>
              <p className="muted">These are untouched JSON responses saved from earlier <b>real</b> AviationStack calls. Replaying them re-runs validate, transform and load without using any API quota.</p>
              <DataTable rows={a.files} columns={["file", "records", { key: "size_kb", label: "Size (KB)", align: "right" }]} pageSize={6} empty="No archived responses." />
              <label className="check"><input type="checkbox" checked={rebuild} onChange={(e) => setRebuild(e.target.checked)} /> Rebuild first (empty the flights and airports tables; run history is kept)</label>
              <div className="row"><Btn kind="primary" icon="play" busy={busy || running} disabled={!a.files.length} onClick={() => start("/etl/replay", { rebuild })}>Replay {a.files.length} file(s) — {num(a.total_records)} records</Btn></div></>)}</Async>
          </div>)}
      </Card>

      {job && <JobCard job={job} onDetail={(id) => setDetail(id)} />}

      <Async res={overview}>{(o) => (<>
        <KpiRow>
          <Kpi title="ETL runs logged" value={num(o.kpis.runs)} sub={`${o.kpis.failed_runs} failed`} color="#4F5BD5" />
          <Kpi title="Last successful run" value={o.kpis.last_success ? ts(o.kpis.last_success).slice(5) : "–"} sub="UTC" color="#0D9488" />
          <Kpi title="Rows loaded" value={num(o.kpis.records_loaded)} sub={`${num(o.kpis.records_inserted)} new + ${num(o.kpis.records_updated)} refreshed`} color="#F59E0B" />
          <Kpi title="Rejected by validation" value={num(o.kpis.records_rejected)} sub="never loaded" color="#EF4444" />
          <Kpi title="Database integrity" value={o.kpis.integrity ? "Passed" : "FAILED"} sub="SQL integrity checks" color={o.kpis.integrity ? "#1B7F4E" : "#B42318"} />
        </KpiRow>
        <Grid min={420}>
          <Card title="Records per run" sub="Inserted, refreshed and rejected counts from the run log">
            {(() => { const rs = [...o.runs].reverse().filter((r) => r.records_fetched > 0 || r.status === "failed").slice(-12); return <GroupedBarChart title="Records per run" unit="Records" categories={rs.map((r) => `#${r.id}`)} series={[{ name: "Inserted", color: "#1F5FD6", values: rs.map((r) => r.records_inserted) }, { name: "Updated", color: "#0D9488", values: rs.map((r) => r.records_updated) }, { name: "Rejected", color: "#EF4444", values: rs.map((r) => r.records_rejected) }]} />; })()}
            </Card>
          <Card title="Data quality of stored flights" sub="Computed with SQL on the flights table">
            <HBarChart title="Data quality" unit="% of flights" data={[{ label: "Missing delay value", value: o.quality.flights_missing_delay_pct ?? 0 }, { label: "Missing airline", value: o.quality.flights_missing_airline_pct ?? 0 }, { label: "Missing scheduled time", value: o.quality.flights_missing_times_pct ?? 0 }]} />
            <p className="small muted">{num(o.quality.flights)} flights • duplicate natural keys: {o.quality.duplicate_flight_keys} • airports without coordinates: {o.quality.airports_without_coordinates} • rejected archived: {o.quality.rejected_records}</p></Card>
        </Grid>
        <Card>
          <Tabs value={tab} onChange={setTab} tabs={[{ value: "runs", label: "Run history" }, { value: "rejected", label: "Rejected records" }, { value: "schema", label: "Schemas & rules" }, { value: "log", label: "Application log" }]} />
          <div style={{ marginTop: 14 }}>
            {tab === "runs" && <><p className="muted small">Select a run to see its stage-by-stage accounting, rejected records and raw-vs-transformed samples.</p>
              <DataTable rows={o.runs} rowKey="id" onRowClick={(r) => setDetail(r.id)} pageSize={10} empty="No runs recorded yet - run the pipeline above."
                columns={["id", { key: "refreshed_at", render: ts }, "pipeline", "source", "data_origin", { key: "status", render: (s) => <StatusBadge status={s} /> }, "records_fetched", "records_valid", "records_rejected", "records_inserted", "records_updated", "duration_s"]} /></>}
            {tab === "rejected" && <Rejected reasons={o.reasons} />}
            {tab === "schema" && <Schemas />}
            {tab === "log" && <Log />}
          </div>
        </Card>
      </>)}</Async>
      {detail !== null && <RunDetail id={detail} onClose={() => setDetail(null)} />}
    </Page>
  );
}

function JobCard({ job, onDetail }) {
  const ORDER = ["extract", "validate", "transform", "load", "verify"];
  const stages = ORDER.filter((k) => job.stages[k]).map((k) => [k, job.stages[k]]);
  const runs = job.runs || [];
  const last = runs[runs.length - 1];
  return (
    <Card title={`${job.kind === "live" ? "Live run" : "Replay"} ${job.status === "running" ? "in progress" : job.status}`}
      sub={`Started ${ts(job.started_at)} UTC${job.finished_at ? ` • finished ${ts(job.finished_at)}` : ""}${job.params?.files ? ` • ${job.params.files.length} file(s)` : ""}`}
      actions={<StatusBadge status={job.status} />}>
      <div className="stages" aria-live="polite">{stages.map(([k, s]) => (
        <div key={k} className={`stage ${s.state}`}><div className="st-title"><span className="dot" />{s.label}</div><div className="st-body">{stageText(k, s.detail)}</div></div>))}</div>
      {job.error && <div className="notice notice-error" style={{ marginTop: 12 }}><div><b>{job.error.type}</b>: {job.error.message}
        {job.error.code === "auth_failed" && <div>Check <code>AVIATIONSTACK_API_KEY</code> on the server.</div>}
        {job.error.code === "rate_limited" && <div>The provider's usage limit was reached; wait for the quota to reset.</div>}</div></div>}
      {job.status === "success" && runs.length > 0 && (<div style={{ marginTop: 14 }}>
        <div className="recon">
          <div><span className="muted small">Fetched</span><b>{num(runs.reduce((a, r) => a + r.extracted, 0))}</b></div>
          <div><span className="muted small">Accepted (Pydantic)</span><b>{num(runs.reduce((a, r) => a + r.accepted, 0))}</b></div>
          <div className="no"><span className="muted small">Rejected (not loaded)</span><b>{num(runs.reduce((a, r) => a + r.rejected_total, 0))}</b></div>
          <div><span className="muted small">Duplicates dropped</span><b>{num(runs.reduce((a, r) => a + r.duplicates_removed, 0))}</b></div>
          <div className="ok"><span className="muted small">Inserted</span><b>{num(runs.reduce((a, r) => a + r.inserted, 0))}</b></div>
          <div><span className="muted small">Updated</span><b>{num(runs.reduce((a, r) => a + r.updated, 0))}</b></div>
          <div><span className="muted small">Flights in database</span><b>{num(last.flights_in_database)}</b></div>
        </div>
        <div className="row" style={{ marginTop: 10 }}>{runs.map((r) => r.run_id && <Btn key={r.run_id} size="sm" onClick={() => onDetail(r.run_id)}>Inspect run #{r.run_id}</Btn>)}</div></div>)}
    </Card>
  );
}

function Rejected({ reasons }) {
  const rej = useApi("/etl/rejected");
  return <Async res={rej}>{(d) => (<div className="stack">
    <p className="muted small">Records that failed validation are never silently repaired or loaded. {num(d.total)} archived.</p>
    <DataTable rows={reasons} columns={["field", "stage", "pipeline", "rejected"]} pageSize={6} empty="No rejected records." />
    <DataTable rows={d.rejected} columns={["run_id", "stage", "identifier", "error_fields", "error_messages", { key: "rejected_at", render: ts }]} pageSize={8} empty="No rejected records." /></div>)}</Async>;
}

function Log() {
  const l = useApi("/etl/log?lines=150");
  return <Async res={l}>{(d) => <pre className="scroll-log" tabIndex={0}>{d.lines.length ? d.lines.join("\n") : "The log is empty."}</pre>}</Async>;
}

function ModelTable({ m }) {
  return (<div className="stack"><h3>{m.name}</h3><p className="muted small">{m.doc} {m.validators.length ? `Custom validators: ${m.validators.join(", ")}.` : ""}</p>
    <DataTable dense sortable={false} pageSize={30} rows={m.fields.map((f) => ({ ...f, constraints: f.constraints.join("; ") || "–", required: f.required ? "required" : "optional" }))} columns={["field", "type", "required", "constraints"]} /></div>);
}

function Schemas() {
  const s = useApi("/etl/schema");
  const [open, setOpen] = useState("g1");
  return <Async res={s}>{(d) => (<div className="stack">
    <Tabs value={open} onChange={setOpen} tabs={[{ value: "g1", label: "Pydantic gate 1 (API record)" }, { value: "g2", label: "Pydantic gate 2 (transformed row)" }, { value: "tx", label: "pandas transform decisions" }, { value: "db", label: "Database schema" }]} />
    {open === "g1" && <><p className="muted">{d.gate1.title}. Valid statuses: {d.valid_statuses.join(", ")}. Delays above {d.max_plausible_delay_min} min are rejected as implausible.</p><ModelTable m={d.gate1.model} />{d.gate1.nested.map((m) => <ModelTable key={m.name} m={m} />)}</>}
    {open === "g2" && <><p className="muted">{d.gate2.title}: guards the invariants the database relies on, so a transformation bug can never write a malformed row.</p><ModelTable m={d.gate2.model} /></>}
    {open === "tx" && <DataTable rows={d.transform_decisions} columns={["step", "action", "reason"]} sortable={false} pageSize={20} />}
    {open === "db" && <div className="stack"><p className="muted">Natural unique key: <code>{d.unique_key.join(", ")}</code> (enforced by a UNIQUE constraint; loads use <code>INSERT … ON CONFLICT DO UPDATE</code>).</p>
      {Object.entries(d.database).map(([t, cols]) => (<details key={t}><summary><b>{t}</b> ({cols.length} columns)</summary><p className="small">{cols.map((c) => `${c.name}${c.primary_key ? "*" : ""} ${c.type}`).join(", ")}</p></details>))}<p className="small muted">* = primary key</p></div>}
  </div>)}</Async>;
}

function RunDetail({ id, onClose }) {
  const res = useApi(`/etl/runs/${id}`);
  return (
    <Modal title={`Pipeline run #${id}`} onClose={onClose}>
      {!res.data ? (res.error ? <Notice kind="error">{res.error.message}</Notice> : <Spinner />) : (() => {
        const { run, report, rejected, raw_sample, processed_sample, reconciliation: rc } = res.data;
        return (<div className="stack">
          <dl className="dl"><dt>Source</dt><dd>{run.source}</dd><dt>When</dt><dd>{ts(run.refreshed_at)} UTC</dd><dt>Status</dt><dd>{run.status} — {run.message}</dd><dt>Duration</dt><dd>{run.duration_s}s</dd></dl>
          {rc ? (<><h3>Stage accounting</h3><div className="recon">
            <div className={rc.extract_balanced ? "ok" : "no"}><span className="muted small">Extract → validate</span><b>{rc.extracted} = {rc.accepted} + {rc.rejected_extract}</b><span className="small">fetched = accepted + rejected</span></div>
            <div className={rc.transform_balanced ? "ok" : "no"}><span className="muted small">Transform</span><b>{rc.transform_in} = {rc.rows_ready} + {rc.duplicates_removed} + {rc.rejected_transform}</b><span className="small">in = ready + duplicates + rejected</span></div>
            <div className={rc.load_balanced ? "ok" : "no"}><span className="muted small">Load</span><b>{rc.rows_ready} = {rc.inserted} + {rc.updated}</b><span className="small">ready = inserted + updated</span></div></div>
            <p className="small muted">{rc.skipped_rejected_not_loaded} rejected record(s) were NOT loaded. Integrity checks: {report?.verification?.all_checks_passed ? "passed" : "see report"}. {report && report.acceptance_rate_pct !== undefined ? `Acceptance rate ${pct(report.acceptance_rate_pct)}.` : ""}</p></>)
            : <Notice kind="warn">No detailed report file exists for this run (older run or failure). Counts: fetched {run.records_fetched}, valid {run.records_valid}, rejected {run.records_rejected}.</Notice>}
          {report?.rejection_breakdown && Object.keys(report.rejection_breakdown).length > 0 && <><h3>Rejection reasons by field</h3><HBarChart data={Object.entries(report.rejection_breakdown).map(([label, value]) => ({ label, value, color: "#EF4444" }))} labelW={170} /></>}
          <h3>Rejected records ({rejected.length})</h3>
          {rejected.length ? rejected.map((r) => (<details key={r.id}><summary><b>{r.identifier}</b> — {r.error_fields} <span className="muted">({r.stage} stage)</span></summary><p className="small">{r.error_messages}</p>{r.raw && <pre className="code">{JSON.stringify(r.raw, null, 2)}</pre>}</details>)) : <p className="muted">None.</p>}
          {raw_sample.length > 0 && <><h3>Raw API record (first {raw_sample.length})</h3><pre className="code">{JSON.stringify(raw_sample[0], null, 2)}</pre></>}
          {processed_sample.length > 0 && <><h3>Transformed rows (pandas output)</h3><DataTable rows={processed_sample} pageSize={5} sortable={false} dense /></>}
        </div>);
      })()}
    </Modal>
  );
}
