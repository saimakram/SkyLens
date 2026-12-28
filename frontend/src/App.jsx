import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Icon } from "./components/icons.jsx";
import { Btn, Field, Modal, SECTION, Spinner } from "./components/ui.jsx";
import { Footer, Navbar, Ticker } from "./components/Shell.jsx";
import { FlightDetailProvider } from "./components/FlightDetail.jsx";
import { ToastCtx, useApi, useHashRoute } from "./lib/hooks.js";
import { getToken, setToken } from "./lib/api.js";
import { RefreshCtx, useRefreshController } from "./lib/refresh.jsx";

const pages = {
  overview: lazy(() => import("./pages/Overview.jsx")),
  pipeline: lazy(() => import("./pages/Pipeline.jsx")),
  eda: lazy(() => import("./pages/Eda.jsx")),
  delays: lazy(() => import("./pages/Delays.jsx")),
  airports: lazy(() => import("./pages/Airports.jsx")),
  airlines: lazy(() => import("./pages/Airlines.jsx")),
  map: lazy(() => import("./pages/RouteMap.jsx")),
  weather: lazy(() => import("./pages/Weather.jsx")),
  analytics: lazy(() => import("./pages/Analytics.jsx")),
  explorer: lazy(() => import("./pages/Explorer.jsx")),
  reports: lazy(() => import("./pages/Reports.jsx")),
  data: lazy(() => import("./pages/Data.jsx")),
  settings: lazy(() => import("./pages/Settings.jsx")),
  about: lazy(() => import("./pages/About.jsx")),
};
const NO_REFRESH = new Set(["settings", "about"]);
const TOAST_ICON = { success: "ok", error: "fail", warning: "alert", info: "about" };

export default function App() {
  const [route, go, search] = useHashRoute();
  const [toasts, setToasts] = useState([]);
  const [needToken, setNeedToken] = useState(false);
  const meta = useApi("/meta");
  const key = pages[route] ? route : "overview";
  const Page = pages[key];

  const notify = useCallback((text, kind = "info") => {
    const id = Math.random();
    setToasts((t) => [...t, { id, text, kind }].slice(-3));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 8000 : 4500);
  }, []);
  useEffect(() => { const on = () => setNeedToken(true); window.addEventListener("skylens:need-token", on); return () => window.removeEventListener("skylens:need-token", on); }, []);
  useEffect(() => { document.title = `${SECTION[key].title} - SkyLens`; window.scrollTo(0, 0); }, [key]);

  const m = meta.data;
  const rc = useRefreshController({ meta: m, notify });
  return (
    <ToastCtx.Provider value={notify}>
     <RefreshCtx.Provider value={rc}>
      <FlightDetailProvider>
        <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
        <div className="app">
          <Navbar route={key} meta={m} onToken={() => setNeedToken(true)} />
          <Ticker />
          <main id="main" className="main" tabIndex={-1} style={{ outline: "none" }}>
            {meta.error && !m && <div className="container"><div className="page-body"><div className="notice notice-error" role="alert"><Icon name="alert" />{meta.error.message}</div></div></div>}
            <Suspense fallback={<div className="container"><div className="page-body"><Spinner /></div></div>}><Page key={`${key}?${search}`} meta={m} go={go} noRefresh={NO_REFRESH.has(key)} /></Suspense>
          </main>
          <Footer meta={m} />
        </div>
      </FlightDetailProvider>
      <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}><Icon name={TOAST_ICON[t.kind] || "about"} size={16} /><span>{t.text}</span></div>)}</div>
      {needToken && <TokenModal mode={m?.auth.mode} onClose={() => setNeedToken(false)} notify={notify} />}
     </RefreshCtx.Provider>
    </ToastCtx.Provider>
  );
}

function TokenModal({ mode, onClose, notify }) {
  const [v, setV] = useState(getToken());
  return (
    <Modal title="Admin access" onClose={onClose}>
      <div className="stack">
        {mode === "locked"
          ? <p>This server runs in <b>production</b> without an <code>ADMIN_TOKEN</code>, so actions that change data or spend API quota are disabled. Set <code>ADMIN_TOKEN</code> on the host to enable them.</p>
          : <p>Actions that change data or spend API quota (run ETL, replay archive, live lookups, settings) need the server's admin token. It is kept only in this tab's session storage.</p>}
        <Field label="Admin token"><input type="password" value={v} onChange={(e) => setV(e.target.value)} autoComplete="off" /></Field>
        <div className="row"><Btn kind="primary" onClick={() => { setToken(v.trim()); notify(v.trim() ? "Admin token saved for this tab." : "Admin token cleared.", "success"); onClose(); }}>Save</Btn><Btn onClick={onClose}>Cancel</Btn></div>
      </div>
    </Modal>
  );
}
