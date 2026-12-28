import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.jsx";
import { cell, downloadCsv, label as humanLabel } from "../lib/format.js";

/** Page metadata: one source of truth for titles, subtitles and icons (nav, headers, document title). */
export const SECTION = {
  overview: { icon: "overview", img: "sky", title: "Flight Analytics Dashboard", nav: "Dashboard", sub: "Explore flight operations, airline performance, airport activity, and aviation data insights." },
  explorer: { icon: "flights", img: "terminal", title: "Flights", nav: "Flights", sub: "Search, filter, sort and inspect every stored flight." },
  delays: { icon: "delays", img: "storm", title: "Status & Delays", nav: "Status & Delays", sub: "Flight status mix and delay analytics over the stored snapshots, plus an on-demand live status lookup." },
  airports: { icon: "airports", img: "terminal", title: "Airport Analytics", nav: "Airports", sub: "Traffic, routes and airlines for the airports in the stored dataset." },
  airlines: { icon: "users", img: "cruise", title: "Airline Performance", nav: "Airlines", sub: "Compare carriers using the records actually stored. Sample sizes are always shown." },
  map: { icon: "route", img: "runway", title: "Routes & Flight Map", nav: "Routes", sub: "Great-circle routes between airports in the stored dataset." },
  weather: { icon: "weather", img: "storm", title: "Destination Weather", nav: "Weather", sub: "Forecast or recorded weather for an airport and date (Open-Meteo)." },
  analytics: { icon: "chart", img: "sky", title: "Flight Analytics", nav: "Analytics", sub: "Status mix, airline activity, scheduling patterns and tracked positions." },
  pipeline: { icon: "etl", img: "night", title: "Data Pipeline", nav: "Data Pipeline", sub: "Extract from the API, validate with Pydantic, transform with pandas, load into SQLite." },
  eda: { icon: "eda", img: "night", title: "Exploratory Data Analysis", nav: "EDA", sub: "Structured EDA computed with pandas on the data stored in the database." },
  reports: { icon: "report", img: "cruise", title: "Reports & Export", nav: "Reports", sub: "Export what is stored, with the filters and limitations stated in every file." },
  data: { icon: "data", img: "night", title: "Data Management", nav: "Data Management", sub: "Storage, integrity checks and raw exports." },
  settings: { icon: "settings", img: "runway", title: "Settings & API", nav: "Settings", sub: "API key status, weather location and connection tests." },
  about: { icon: "about", img: "cruise", title: "About SkyLens", nav: "About", sub: "What SkyLens is, how it works and where its data comes from." },
};

export function Page({ id, children, actions, hero }) {
  const s = SECTION[id];
  return (
    <div className="container page">
      {hero ? hero : (
        <header className="page-head" style={{ "--ph-img": `url(/images/${s.img}.webp)`, "--ph-img-sm": `url(/images/${s.img}-sm.webp)` }}><div className="ph-row">
          <div className="ph-icon"><Icon name={s.icon} size={22} /></div>
          <div className="ph-text"><h1>{s.title}</h1><p>{s.sub}</p></div>
          {actions && <div className="ph-actions">{actions}</div>}
        </div></header>)}
      <div className="page-body">{children}</div>
    </div>
  );
}

export const Card = ({ title, sub, actions, children, className = "", icon, style, as: Tag = "section" }) => (
  <Tag className={`card ${className}`} style={style}>
    {(title || actions) && (
      <div className="card-head">
        <div className="card-title">{icon && <span className="ci"><Icon name={icon} size={16} /></span>}<div><h2>{title}</h2>{sub && <p className="muted small">{sub}</p>}</div></div>
        {actions && <div className="card-actions">{actions}</div>}
      </div>
    )}
    {children}
  </Tag>
);

// legacy hex colours (older pages) -> semantic tones
const TONE = { "#1F5FBF": "blue", "#0E8F9C": "teal", "#13315C": "navy", "#C48A1B": "amber", "#B8483D": "red", "#6F86A8": "sky", "#4F5BD5": "blue", "#1B7F4E": "green", "#B42318": "red" };
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Counts up to a formatted number string like "1,234", "27.5%" or "12.5 min"; anything else is shown as is. */
export function AnimatedValue({ value }) {
  const m = typeof value === "string" ? value.match(/^(-?[\d,]*\.?\d+)(.*)$/) : null;
  const target = m ? parseFloat(m[1].replace(/,/g, "")) : null;
  const dec = m && m[1].includes(".") ? m[1].split(".")[1].length : 0;
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (target === null || reduced()) { setShown(target); return undefined; }
    let raf, t0;
    const tick = (t) => { t0 ??= t; const k = Math.min(1, (t - t0) / 700); setShown(target * (1 - (1 - k) ** 3)); if (k < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  if (target === null) return value;
  return <>{Number(shown).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}{m[2]}</>;
}

export const Kpi = ({ title, value, sub, color, tone, icon = "activity", title: t, loading }) => (
  <div className={`kpi ${tone || TONE[color] || "blue"} ${loading ? "skeleton" : ""}`}>
    <div className="kpi-ic"><Icon name={icon} size={18} /></div>
    <div className="kpi-body">
      <div className="kpi-title" title={t}>{title}</div>
      <div className="kpi-value">{loading ? <span className="skel" style={{ width: 70, height: 24, marginTop: 4 }} /> : <AnimatedValue value={value} />}</div>
      <div className="kpi-sub">{loading ? <span className="skel" style={{ width: 110, height: 11, marginTop: 6 }} /> : sub}</div>
    </div>
  </div>
);
export const KpiRow = ({ children, five }) => <div className={`kpi-row ${five ? "five" : ""}`}>{children}</div>;
export const Grid = ({ min = 360, children, gap }) => <div className="grid" style={{ "--min": `${min}px`, gap }}>{children}</div>;

export const Badge = ({ kind = "neutral", children }) => <span className={`badge badge-${kind}`}>{children}</span>;

export const Skeleton = ({ h = 14, w = "100%", style }) => <span className="skel" style={{ height: h, width: w, ...style }} aria-hidden="true" />;
export const Spinner = ({ text = "Loading…" }) => (
  <div className="card" role="status" aria-live="polite"><div className="stack"><Skeleton h={16} w="35%" /><Skeleton h={12} /><Skeleton h={12} w="80%" /><Skeleton h={120} /></div><span className="sr-only">{text}</span></div>
);
export const Empty = ({ title, text, action, icon = "plane" }) => (<div className="empty"><div className="empty-art"><Icon name={icon} size={30} /></div><h3>{title}</h3><p className="muted">{text}</p>{action}</div>);
export const ErrorBox = ({ error, onRetry }) => (
  <div className="notice notice-error" role="alert"><Icon name="alert" /><div><strong>{error?.code === "network" ? "Server unreachable" : "Something went wrong"}</strong><div>{error?.message || String(error)}</div>
    {onRetry && <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={onRetry}>Try again</button>}</div></div>
);
export const Notice = ({ kind = "info", children }) => <div className={`notice notice-${kind}`}><Icon name={kind === "info" ? "about" : kind === "success" ? "ok" : "alert"} size={16} /><div>{children}</div></div>;

/** Wrap a useApi result: loading / error / empty states, then render children(data). */
export function Async({ res, children, empty, fallback }) {
  if (res.error && !res.data) return <ErrorBox error={res.error} onRetry={res.reload} />;
  if (!res.data) return fallback || <Spinner />;
  return (<>{res.error && <ErrorBox error={res.error} onRetry={res.reload} />}{empty && empty(res.data) ? empty(res.data) : children(res.data)}</>);
}

export const Btn = ({ kind = "plain", icon, busy, children, size, ...p }) => (
  <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={`btn btn-${kind} ${size ? "btn-" + size : ""} ${p.className || ""}`}>
    {busy ? <span className="spinner sm" aria-hidden="true" /> : icon ? <Icon name={icon} size={size === "sm" ? 14 : 16} /> : null}{children}
  </button>
);

export const Field = ({ label: l, hint, children }) => <label className="field"><span className="field-label">{l}</span>{children}{hint && <span className="muted small">{hint}</span>}</label>;
export const Select = ({ value, onChange, options, placeholder, ...p }) => (
  <select value={value ?? ""} onChange={(e) => onChange(e.target.value)} {...p}>
    {placeholder !== undefined && <option value="">{placeholder}</option>}
    {options.map((o) => (typeof o === "object" ? <option key={o.value} value={o.value}>{o.label}</option> : <option key={o} value={o}>{o}</option>))}
  </select>
);
export const SearchInput = ({ value, onChange, placeholder = "Search", label = "Search", style }) => (
  <div className="search-box" style={style} role="search"><Icon name="search" size={15} /><input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></div>
);

/** Row of removable chips for active filters. items: [{key,label}] */
export function Chips({ items, onRemove, onClear }) {
  if (!items.length) return null;
  return (<div className="chips" aria-label="Active filters">{items.map((i) => <span key={i.key} className="chip">{i.label}<button type="button" aria-label={`Remove filter ${i.label}`} onClick={() => onRemove(i.key)}><Icon name="x" size={12} /></button></span>)}
    {items.length > 1 && <button type="button" className="btn btn-sm" onClick={onClear}>Clear all</button>}</div>);
}

export function Modal({ title, onClose, children, wide }) {
  const box = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    box.current?.focus();
    const key = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = ""; prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1}>
        <div className="card-head"><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog"><Icon name="x" /></button></div>
        {children}
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return <div className="tabs" role="tablist">{tabs.map((t) => (
    <button key={t.value} type="button" role="tab" aria-selected={value === t.value} className={value === t.value ? "on" : ""} onClick={() => onChange(t.value)}>{t.label}</button>))}</div>;
}
export function Segmented({ options, value, onChange, label }) {
  return <div className="seg" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} className={value === o.value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}

const pageWindow = (cur, total) => { const out = []; const lo = Math.max(0, cur - 2), hi = Math.min(total - 1, cur + 2); if (lo > 0) out.push(0, "…a"); for (let i = lo; i <= hi; i++) out.push(i); if (hi < total - 1) out.push("…b", total - 1); return out; };
export function Pager({ page, pages, total, onPage, noun = "rows" }) {
  if (pages <= 1) return <div className="pager"><span className="muted small">{total.toLocaleString()} {noun}</span></div>;
  return (
    <nav className="pager" aria-label="Pagination"><span className="muted small">{total.toLocaleString()} {noun} · page {page + 1} of {pages}</span>
      <div className="pg">
        <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="Previous page"><Icon name="chev-l" size={16} /></button>
        {pageWindow(page, pages).map((p) => (typeof p === "string" ? <span key={p} className="muted">…</span> : <button key={p} type="button" className={p === page ? "on" : ""} aria-current={p === page ? "page" : undefined} onClick={() => onPage(p)}>{p + 1}</button>))}
        <button type="button" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} aria-label="Next page"><Icon name="chev-r" size={16} /></button>
      </div>
    </nav>
  );
}

/** Sortable, paginated table. `columns`: array of keys or {key,label,render,align,csv}. Rows are plain objects. */
export function DataTable({ rows, columns, empty = "No rows.", pageSize = 15, onRowClick, selected, rowKey, sortable = true, dense, search, exportName, toolbar, maxHeight, loading }) {
  const cols = useMemo(() => (columns || Object.keys(rows[0] || {})).map((c) => {
    const o = typeof c === "string" ? { key: c } : c;
    const first = rows.find((r) => r[o.key] !== null && r[o.key] !== undefined);
    return { label: humanLabel(o.key), align: typeof first?.[o.key] === "number" ? "right" : undefined, ...o };
  }), [columns, rows]);
  const [sort, setSort] = useState(null);
  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? rows.filter((r) => cols.some((c) => String(r[c.key] ?? "").toLowerCase().includes(s))) : rows;
  }, [rows, q, cols]);
  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const { key, dir } = sort;
    return [...filtered].sort((a, b) => {
      const x = a[key], y = b[key];
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir;
    });
  }, [filtered, sort]);
  useEffect(() => setPage(0), [rows.length, q]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const view = sorted.slice(cur * pageSize, (cur + 1) * pageSize);
  if (loading) return <div className="stack"><Skeleton h={34} />{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={26} />)}</div>;
  if (!rows.length) return <div className="table-empty">{empty}</div>;
  const dirOf = (c) => (sort?.key === c.key ? (sort.dir > 0 ? "ascending" : "descending") : "none");
  return (
    <div className="table-wrap">
      {(search || exportName || toolbar) && (
        <div className="table-tools">
          {search ? <SearchInput value={q} onChange={setQ} placeholder="Filter rows" label="Filter table rows" /> : <span />}
          <div className="row">{toolbar}{exportName && <Btn size="sm" icon="download" onClick={() => downloadCsv(exportName, sorted, cols.map((c) => ({ key: c.key, label: c.label })))}>CSV</Btn>}</div>
        </div>)}
      <div className="table-scroll" style={maxHeight ? { "--tmax": maxHeight } : undefined} tabIndex={0} role="region" aria-label="Data table (scrollable)">
        <table className={`table ${dense ? "dense" : ""}`}>
          <thead><tr>{cols.map((c) => (
            <th key={c.key} className={c.align === "right" ? "r" : ""} aria-sort={dirOf(c)} scope="col">
              {sortable ? <button type="button" onClick={() => setSort(sort?.key === c.key ? { key: c.key, dir: -sort.dir } : { key: c.key, dir: 1 })}>{c.label}<Icon name={sort?.key === c.key ? (sort.dir > 0 ? "up" : "down") : "swap"} size={12} className="sort" /></button> : <span>{c.label}</span>}
            </th>))}</tr></thead>
          <tbody>{view.map((r, i) => (
            <tr key={rowKey ? r[rowKey] : i} className={`${onRowClick ? "click" : ""} ${selected !== undefined && rowKey && selected === r[rowKey] ? "sel" : ""}`}
                onClick={onRowClick ? () => onRowClick(r) : undefined} tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={onRowClick ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onRowClick(r)) : undefined}>
              {cols.map((c) => <td key={c.key} className={c.align === "right" ? "r" : ""}>{c.render ? c.render(r[c.key], r) : cell(r[c.key])}</td>)}
            </tr>))}</tbody>
        </table>
      </div>
      {q && !sorted.length && <div className="table-empty" style={{ border: 0 }}>No rows match “{q}”.</div>}
      <Pager page={cur} pages={pages} total={sorted.length} onPage={setPage} />
    </div>
  );
}
