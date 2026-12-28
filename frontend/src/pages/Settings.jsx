import { useState } from "react";
import { Async, Badge, Btn, Card, Field, Notice, Page } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { useApi, useToast } from "../lib/hooks.js";

export default function Settings() {
  const notify = useToast();
  const res = useApi("/settings");
  const [keys, setKeys] = useState({ aviationstack_key: "" });
  const [wx, setWx] = useState(null);
  const [tests, setTests] = useState({});
  const [busy, setBusy] = useState("");
  const save = async (body) => {
    setBusy("save");
    try { await api("/settings", { method: "PUT", body }); notify("Settings saved.", "success"); setKeys({ aviationstack_key: "" }); res.reload(); }
    catch (e) { notify(e.message, e.code === "admin_token_required" ? "warning" : "error"); }
    finally { setBusy(""); }
  };
  const test = async (which) => {
    setBusy(which);
    try { const r = await api("/settings/test", { method: "POST", body: { which } }); setTests((t) => ({ ...t, [which]: r })); }
    catch (e) { notify(e.message, "error"); } finally { setBusy(""); }
  };
  return (
    <Page id="settings">
      <Async res={res}>{(s) => {
        const w = wx || s.weather;
        const ro = !s.editable;
        return (<>
          {ro ? <Notice kind="warn">Production mode: settings are read-only. Set <code>AVIATIONSTACK_API_KEY</code> and the other variables in your host's environment instead. Keys are never sent to the browser.</Notice>
            : <Notice>Development mode: keys you enter are written to the server's <code>.env</code> file. They are never returned to the browser, only shown masked.</Notice>}
          <Card title="Data sources">
            <div className="stack">
              {[["aviationstack", "AviationStack (ETL source, live status)", "status"]].map(([k, title, which]) => (
                <div key={k} className="stack"><div className="row"><b>{title}</b><Badge kind={s[k].configured ? "success" : "warn"}>{s[k].configured ? "configured" : "not set"}</Badge><span className="muted small">{s[k].masked}</span></div>
                  {!ro && <div className="row"><Field label={`New ${s[k].env_var}`}><input type="password" autoComplete="off" value={keys[k + "_key"]} onChange={(e) => setKeys((x) => ({ ...x, [k + "_key"]: e.target.value }))} placeholder="Paste key" /></Field></div>}
                  <div className="row"><Btn size="sm" busy={busy === which} disabled={!s[k].configured} onClick={() => test(which)}>Test connection</Btn>{tests[which] && <Badge kind={tests[which].ok ? "success" : "error"}>{tests[which].message}</Badge>}</div></div>))}
              {!ro && <div><Btn kind="primary" busy={busy === "save"} onClick={() => save(keys)} disabled={!keys.aviationstack_key}>Save keys</Btn></div>}
              <p className="small muted">Request timeout {s.request.timeout_s}s, {s.request.max_retries} retries.</p>
            </div>
          </Card>
          <Card title="Weather location" sub="Optional monitored location (Open-Meteo, no key)">
            <div className="form-grid">
              <Field label="Label"><input disabled={ro} value={w.label} onChange={(e) => setWx({ ...w, label: e.target.value })} /></Field>
              <Field label="Latitude"><input disabled={ro} value={w.latitude} onChange={(e) => setWx({ ...w, latitude: e.target.value })} /></Field>
              <Field label="Longitude"><input disabled={ro} value={w.longitude} onChange={(e) => setWx({ ...w, longitude: e.target.value })} /></Field></div>
            {!ro && <div className="row" style={{ marginTop: 10 }}><Btn onClick={() => save({ weather: w })} busy={busy === "save"}>Save location</Btn></div>}
          </Card></>);
      }}</Async>
    </Page>
  );
}
