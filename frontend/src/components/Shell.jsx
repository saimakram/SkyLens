import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.jsx";
import { AirlineMark, Brand, LogoMark, StatusBadge } from "./brand.jsx";
import RefreshButton, { LastUpdated } from "./RefreshButton.jsx";
import { SECTION } from "./ui.jsx";
import { useFlightDetail } from "./FlightDetail.jsx";
import { api, qs } from "../lib/api.js";
import { useApi, useDebounced, useInterval, useMedia, useReducedMotion } from "../lib/hooks.js";
import { timeHM } from "../lib/format.js";

/* ------------------------------------------------------------------ navigation model */
export const PRIMARY = ["overview", "explorer", "delays", "airports", "airlines", "map"];
export const GROUPS = [
  { label: "Analytics", icon: "chart", items: ["analytics", "weather", "eda"] },
  { label: "Data", icon: "data", items: ["pipeline", "reports", "data"] },
];
const BLURB = {
  analytics: "Status mix, airline activity, hourly patterns", weather: "Airport forecast and recorded weather", eda: "Statistics, distributions, correlations",
  pipeline: "Run ETL, monitor batches and quality", reports: "CSV, Excel and PDF exports", data: "Storage and integrity checks",
};
const GROUP_OF = Object.fromEntries(GROUPS.flatMap((g) => g.items.map((i) => [i, g.label])));
const label = (id) => SECTION[id].nav || SECTION[id].title;

function useOutside(ref, on) {
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) on(); };
    const k = (e) => e.key === "Escape" && on();
    document.addEventListener("pointerdown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); document.removeEventListener("keydown", k); };
  }, [ref, on]);
}

function Dropdown({ trigger, active, children, right, icon, name }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useOutside(ref, close);
  return (
    <li className="dd" ref={ref}>
      <button type="button" className={`nav-trigger ${active ? "on" : ""}`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)} aria-label={name}>
        {icon && <Icon name={icon} size={16} />}{trigger}<Icon name="chev" size={14} className="chev" />
      </button>
      {open && <div className={`dd-menu ${right ? "right" : ""}`} onClick={close}>{children}</div>}
    </li>
  );
}
const MenuLink = ({ id, route }) => (
  <a className={`dd-item ${route === id ? "on" : ""}`} href={`#/${id}`} aria-current={route === id ? "page" : undefined}>
    <span className="di"><Icon name={SECTION[id].icon} size={16} /></span><span><b>{label(id)}</b><span className="s">{BLURB[id]}</span></span>
  </a>
);

/* ------------------------------------------------------------------ global search */
const go = (hash) => { window.location.hash = hash; };
export function GlobalSearch({ variant = "bar", onDone }) {
  const wide = useMedia("(min-width: 700px)");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(-1);
  const dq = useDebounced(q.trim(), 250);
  const flights = useApi(dq.length >= 2 ? `/flights${qs({ q: dq, page_size: 5, sort: "flight_date", dir: "desc" })}` : null);
  const airports = useApi(dq.length >= 2 ? `/airports/search?q=${encodeURIComponent(dq)}` : null);
  const opts = useApi("/flights/options");
  const openFlight = useFlightDetail();
  const box = useRef(null), input = useRef(null);
  const close = useCallback(() => { setOpen(false); setIdx(-1); }, []);
  useOutside(box, close);
  useEffect(() => {
    const k = (e) => { if ((e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) { e.preventDefault(); setOpen(true); setTimeout(() => input.current?.focus(), 30); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);

  const items = useMemo(() => {
    if (dq.length < 2) return [];
    const out = [];
    const route = dq.toUpperCase().match(/^([A-Z]{3})\s*(?:-|>|→|TO|\s)\s*([A-Z]{3})$/);
    if (route) out.push({ group: "Routes", icon: "route", text: `${route[1]} → ${route[2]}`, sub: "Open matching flights", run: () => go(`/explorer?dep=${route[1]}&arr=${route[2]}`) });
    (flights.data?.rows || []).forEach((r) => out.push({ group: "Flights", airline: r, text: `${r.flight_iata || "–"}  ${r.dep_iata} → ${r.arr_iata}`, sub: `${r.airline_name || ""} · ${String(r.flight_date).slice(0, 10)}`, run: () => openFlight(r) }));
    (airports.data?.results || []).slice(0, 4).forEach((a) => out.push({ group: "Airports", icon: "airports", text: `${a.iata} · ${a.name}`, sub: [a.city, a.country].filter(Boolean).join(", "), run: () => go(`/airports?open=${a.iata}`) }));
    const lq = dq.toLowerCase();
    (opts.data?.airlines || []).filter((a) => a.label.toLowerCase().includes(lq)).slice(0, 4).forEach((a) => out.push({ group: "Airlines", airlineCode: a.value, text: a.label, sub: "Airline performance", run: () => go(`/airlines?open=${a.value}`) }));
    return out;
  }, [dq, flights.data, airports.data, opts.data, openFlight]);

  const choose = (it) => { it.run(); close(); setQ(""); onDone?.(); };
  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(items.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(-1, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (items[idx]) choose(items[idx]); else if (q.trim()) { go(`/explorer?q=${encodeURIComponent(q.trim())}`); close(); setQ(""); onDone?.(); } }
  };
  const field = (
    <div className={`search-box ${variant === "bar" && wide ? "full" : ""}`} style={variant === "panel" || !wide ? { width: "100%" } : undefined}>
      <Icon name="search" size={15} />
      <input ref={input} type="search" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setIdx(-1); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
        placeholder="Flight, airline, airport, route" aria-label="Search flights, airlines, airports and routes" role="combobox" aria-expanded={open && dq.length >= 2} aria-controls="search-results" autoComplete="off" />
      {variant === "bar" && wide && <kbd aria-hidden="true">/</kbd>}
    </div>
  );
  const results = open && dq.length >= 2 && (
    <div className={variant === "panel" ? "" : "search-pop"} id="search-results" role="listbox" style={variant === "panel" ? { marginTop: 6 } : undefined}>
      {(flights.loading || airports.loading) && !items.length ? <div className="none">Searching…</div> : !items.length ? <div className="none">No flights, airports, airlines or routes match “{dq}”. Press Enter to search the flight table.</div> :
        ["Routes", "Flights", "Airports", "Airlines"].map((g) => { const rows = items.filter((i) => i.group === g); return rows.length ? (
          <div key={g}><h4>{g}</h4>{rows.map((it) => { const i = items.indexOf(it); return (
            <button key={g + it.text} type="button" role="option" aria-selected={i === idx} className={`dd-item ${i === idx ? "on" : ""}`} onClick={() => choose(it)}>
              <span className="di">{it.airline ? <AirlineMark code={it.airline.airline_iata} name={it.airline.airline_name} size={30} /> : it.airlineCode ? <AirlineMark code={it.airlineCode} name={it.text} size={30} /> : <Icon name={it.icon} size={16} />}</span>
              <span><b>{it.text}</b><span className="s">{it.sub}</span></span></button>); })}</div>) : null; })}
    </div>
  );
  if (variant === "panel") return <div ref={box}>{field}{results}</div>;
  return (
    <div className="search" ref={box}>
      {wide ? <>{field}{results}</> : <>
        <button type="button" className="icon-btn" aria-label="Search" title="Search ( / )" onClick={() => { setOpen((o) => !o); setTimeout(() => input.current?.focus(), 30); }}><Icon name="search" size={18} /></button>
        {open && <div className="search-pop" style={{ padding: 8 }}>{field}{results && <div style={{ marginTop: 6 }}>{results.props.children}</div>}</div>}</>}
    </div>
  );
}

/* ------------------------------------------------------------------ navbar */
function SystemBadge() {
  const health = useApi("/health");
  const meta = useApi("/meta");
  useInterval(() => health.reload(), 60000);
  let cls = "wait", text = "Checking", tip = "Checking server and database…";
  if (health.error && !health.data) { cls = "bad"; text = "Offline"; tip = "The SkyLens server cannot be reached."; }
  else if (health.data) {
    if (health.data.status !== "ok") { cls = "bad"; text = "Degraded"; tip = "The database is not reachable."; }
    else if (meta.data && !meta.data.sources.aviationstack.configured) { cls = "warn"; text = "API key missing"; tip = "Server and database are healthy. No AviationStack key is set, so live ETL runs are unavailable (replay still works)."; }
    else { cls = "ok"; text = "API connected"; tip = "Server and database are healthy" + (meta.data ? "; AviationStack key configured. Open Settings to test the connection." : "."); }
  }
  return <a href="#/settings" className={`sys ${cls}`} title={tip} aria-label={`API connection status: ${text}. Open settings.`}><i aria-hidden="true" /><span className="sys-t">{text}</span></a>;
}

export function Navbar({ route, meta, onToken }) {
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); }, [route]);
  const needsToken = meta && meta.auth.mode !== "open";
  return (
    <>
      <header className="nav-main" aria-label="Site header">
        <div className="container navbar-in">
          <button type="button" className="icon-btn menu-btn" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu}><Icon name="menu" size={22} /></button>
          <Brand />
          <nav aria-label="Main navigation" className="nav-wrap">
            <ul className="nav-links">
              {PRIMARY.map((id) => (
                <li key={id}><a className={`nav-link ${route === id ? "on" : ""}`} href={`#/${id}`} aria-current={route === id ? "page" : undefined}><Icon name={SECTION[id].icon} size={16} />{label(id)}</a></li>))}
              {GROUPS.map((g) => (
                <Dropdown key={g.label} trigger={g.label} icon={g.icon} name={`${g.label} menu`} active={GROUP_OF[route] === g.label}>{g.items.map((id) => <MenuLink key={id} id={id} route={route} />)}</Dropdown>))}
            </ul>
          </nav>
        </div>
      </header>
      <div className="nav-util" role="toolbar" aria-label="Search and system tools">
        <div className="container util-in">
          <GlobalSearch />
          <div className="util-right">
            <LastUpdated />
            <SystemBadge />
            <RefreshButton compact />
            <Dropdown trigger="" name="Settings menu" right icon="settings">
              <a className="dd-item" href="#/settings"><span className="di"><Icon name="settings" size={16} /></span><span><b>Settings & API</b><span className="s">Keys, weather location, connection tests</span></span></a>
              <a className="dd-item" href="#/data"><span className="di"><Icon name="data" size={16} /></span><span><b>Data Management</b><span className="s">Storage and integrity checks</span></span></a>
              <a className="dd-item" href="#/about"><span className="di"><Icon name="about" size={16} /></span><span><b>About SkyLens</b><span className="s">Version {meta?.version || ""}, data sources</span></span></a>
              {needsToken && <><div className="dd-sep" /><button type="button" className="dd-item" onClick={onToken}><span className="di"><Icon name="lock" size={16} /></span><span><b>Admin token</b><span className="s">Needed for ETL runs and settings</span></span></button></>}
            </Dropdown>
          </div>
        </div>
      </div>
      {menu && <><div className="scrim" onClick={() => setMenu(false)} /><aside className="mobile-panel" aria-label="Menu">
        <div className="mp-head"><Brand onClick={() => setMenu(false)} /><button type="button" className="icon-btn" onClick={() => setMenu(false)} aria-label="Close menu"><Icon name="x" /></button></div>
        <GlobalSearch variant="panel" onDone={() => setMenu(false)} />
        <h4>Explore</h4>{PRIMARY.map((id) => <a key={id} className={`dd-item ${route === id ? "on" : ""}`} href={`#/${id}`} onClick={() => setMenu(false)}><span className="di"><Icon name={SECTION[id].icon} size={16} /></span><span><b>{label(id)}</b></span></a>)}
        {GROUPS.map((g) => <div key={g.label}><h4>{g.label}</h4>{g.items.map((id) => <a key={id} className={`dd-item ${route === id ? "on" : ""}`} href={`#/${id}`} onClick={() => setMenu(false)}><span className="di"><Icon name={SECTION[id].icon} size={16} /></span><span><b>{label(id)}</b></span></a>)}</div>)}
        <h4>System</h4>
        <div style={{ padding: "4px 10px 8px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><SystemBadge /><RefreshButton compact /></div>
        <div style={{ padding: "0 10px 8px" }}><LastUpdated inline /></div>
        {["settings", "about"].map((id) => <a key={id} className="dd-item" href={`#/${id}`} onClick={() => setMenu(false)}><span className="di"><Icon name={SECTION[id].icon} size={16} /></span><span><b>{label(id)}</b></span></a>)}
        {needsToken && <button type="button" className="dd-item" onClick={() => { setMenu(false); onToken(); }}><span className="di"><Icon name="lock" size={16} /></span><span><b>Admin token</b></span></button>}
      </aside></>}
    </>
  );
}

/* ------------------------------------------------------------------ flight ticker */
export function Ticker() {
  const res = useApi("/ticker?limit=40");
  const openFlight = useFlightDetail();
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const items = res.data?.items || [];
  const dur = Math.max(40, items.length * 4.2);
  const list = (suffix, hidden) => items.map((f, i) => (
    <button key={suffix + i} type="button" className="t-item" tabIndex={hidden ? -1 : 0} aria-hidden={hidden || undefined} onClick={() => openFlight(f)}
      aria-label={`Flight ${f.flight_iata}, ${f.dep_iata} to ${f.arr_iata}, status ${f.display_status}. Open details.`}>
      <AirlineMark code={f.airline_iata} name={f.airline_name} size={22} />
      <span className="fn">{f.flight_iata}</span>
      <span className="rt">{f.dep_iata}<Icon name="arrow" size={12} />{f.arr_iata}</span>
      <span className="tm" title="Scheduled departure / arrival (UTC)"><time>{timeHM(f.dep_scheduled)}</time> → <time>{timeHM(f.arr_scheduled)}</time></span>
      <StatusBadge status={f.display_status} />
    </button>));
  return (
    <section className={`ticker ${paused ? "paused" : ""} ${reduced ? "reduced" : ""}`} aria-label="Flight information ticker (stored AviationStack records, not live)">
      <div className="container" style={{ padding: 0 }}>
        <div className="ticker-in">
          <div className="ticker-tag" title={res.data?.label || "Stored flight records"}><span className="pulse" aria-hidden="true" /><Icon name="radar" size={15} /><span><span className="tt-long">Stored flights</span> <small>· not live</small></span>
            {items.length > 0 && !reduced && <button type="button" className="ticker-btn" onClick={() => setPaused((p) => !p)} aria-pressed={paused} aria-label={paused ? "Resume ticker" : "Pause ticker"}><Icon name={paused ? "play" : "pause"} size={14} /></button>}</div>
          {res.error && !res.data ? <div className="ticker-empty"><Icon name="alert" size={14} />&nbsp;Flight data is unavailable right now.</div>
            : !res.data ? <div className="ticker-empty">Loading stored flights…</div>
            : !items.length ? <div className="ticker-empty">No stored flights yet. Run the&nbsp;<a href="#/pipeline">Data Pipeline</a>&nbsp;to load records.</div>
            : (<div className="ticker-view" role="region" aria-label="Scrolling flights" tabIndex={reduced ? 0 : undefined}><div className="ticker-track" style={{ "--dur": `${dur}s` }}>{list("a", false)}{!reduced && list("b", true)}</div></div>)}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ footer */
const F = ({ id, text, icon }) => <li><a href={`#/${id}`}><Icon name={icon || SECTION[id].icon} size={14} />{text || label(id)}</a></li>;
export function Footer({ meta }) {
  const year = new Date().getFullYear();
  return (
    <footer className="footer" aria-label="Site footer">
      <div className="container">
        <div className="footer-grid">
          <div className="f-brand">
            <Brand />
            <p>SkyLens is a flight analytics and data engineering platform for exploring aviation activity, airline performance, airport traffic, and flight operations.</p>
            <div className="f-meta"><span className="badge b-blue">v{meta?.version || "…"}</span><span className="badge b-slate">Stored AviationStack data</span></div>
          </div>
          <div><h4>Navigation</h4><ul><F id="overview" text="Dashboard" /><F id="explorer" text="Flights" /><F id="airlines" text="Airlines" /><F id="airports" text="Airports" /><F id="map" text="Routes" /><F id="analytics" text="Analytics" /></ul></div>
          <div><h4>Analytics &amp; Operations</h4><ul><F id="delays" text="Flight status" /><F id="delays" text="Delay analysis" icon="clock" /><F id="airports" text="Airport analytics" icon="airports" /><F id="airlines" text="Airline performance" icon="gauge" /><F id="weather" text="Weather" /></ul></div>
          <div><h4>Data Engineering</h4><ul><F id="pipeline" text="ETL pipeline" /><F id="eda" text="EDA" /><F id="pipeline" text="Batch monitoring" icon="activity" /><F id="data" text="System health" icon="shield" /><F id="reports" text="Reports" /></ul></div>
          <div><h4>Project Information</h4><ul><F id="about" text="About SkyLens" /><F id="settings" text="Settings & API" /><F id="about" text="Data sources & limits" icon="book" /><li className="static"><Icon name="layers" size={14} />Version {meta?.version || "…"}</li></ul></div>
        </div>
        <div className="footer-bottom">© {year} SkyLens · Flight Analytics &amp; Data Engineering project. Flight data: AviationStack (stored snapshots). Weather: Open-Meteo.</div>
      </div>
    </footer>
  );
}
