import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { bumpData } from "./hooks.js";

export const RefreshCtx = createContext({ busy: false, stamp: null, status: "idle", refresh: () => {}, register: () => () => {} });
export const useRefresh = () => useContext(RefreshCtx);

/** A page registers how ITS data is refreshed (e.g. re-check the weather). Without one, Refresh runs the live ETL. */
export function useRefreshHandler(fn, label) {
  const { register } = useRefresh();
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => register(() => ref.current(), label), [register, label]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const parseUtc = (s) => (s ? new Date(String(s).replace(" UTC", "Z").replace(" ", "T")) : null);

export function formatStamp(d) {
  if (!d || Number.isNaN(d.getTime())) return null;
  const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${t}`;
}

export function useRefreshController({ meta, notify }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("idle");          // idle | ok | error
  const [etlStamp, setEtlStamp] = useState(null);        // last successful ETL run (from the server's run log)
  const [localStamp, setLocalStamp] = useState({});      // last successful page-specific refresh
  const [scope, setScope] = useState("data");
  const [label, setLabel] = useState(null);
  const handler = useRef(null);
  const running = useRef(false);

  const loadServerStamp = useCallback(() => api("/data/info").then((d) => setEtlStamp(parseUtc(d.info.last_success))).catch(() => {}), []);
  useEffect(() => { loadServerStamp(); }, [loadServerStamp]);

  const register = useCallback((fn, lbl) => { handler.current = { fn, label: lbl }; setScope(lbl || "data"); setLabel(lbl || null); setStatus("idle");
    return () => { handler.current = null; setScope("data"); setLabel(null); }; }, []);

  const runEtl = async () => {
    let job;
    try { job = await api("/etl/run", { method: "POST", body: { limit: meta?.limits.default_limit || 100, pages: 1 } }); }
    catch (e) {
      if (e.code !== "busy") throw e;
      job = (await api("/etl/status")).running;            // somebody already started a run: follow it instead of failing
      if (!job) throw e;
    }
    const emit = (j) => window.dispatchEvent(new CustomEvent("skylens:job", { detail: j }));
    emit(job);
    const t0 = Date.now();
    while (job.status === "running") {
      await sleep(700);
      if (Date.now() - t0 > 180000) throw new Error("The refresh is taking longer than 3 minutes. It may still finish; check the ETL Pipeline page.");
      job = await api(`/etl/jobs/${job.id}`); emit(job);
    }
    if (job.status !== "success") throw new Error(job.error?.message || "The refresh failed.");
    const runs = job.runs || [];
    const sum = (k) => runs.reduce((a, r) => a + (r[k] || 0), 0);
    bumpData(); await loadServerStamp();
    return `Data refreshed from AviationStack: ${sum("inserted")} new, ${sum("updated")} updated, ${sum("rejected_total")} rejected by validation.`;
  };

  const refresh = useCallback(async () => {
    if (running.current) return;                           // ignore repeated clicks while a request is in flight
    running.current = true; setBusy(true);
    const h = handler.current;
    try {
      const msg = h ? await h.fn() : await runEtl();
      if (h) setLocalStamp((s) => ({ ...s, [h.label || "page"]: new Date() }));
      setStatus("ok"); notify(msg || "Updated.", "success");
    } catch (e) {
      setStatus("error");
      notify(e.code === "admin_token_required" ? "Admin token needed to refresh data." : `Refresh failed: ${e.message} Previous data is still shown.`, e.code === "admin_token_required" ? "warning" : "error");
    } finally { running.current = false; setBusy(false); }
  }, [meta, notify]);   // eslint-disable-line react-hooks/exhaustive-deps

  const stamp = label ? localStamp[label] || null : etlStamp;
  return { busy, status, stamp, scope, label, refresh, register };
}
