import { Icon } from "./icons.jsx";
import { formatStamp, useRefresh } from "../lib/refresh.jsx";

/** Refresh Data: runs the page's registered refresh (e.g. weather) or a live ETL. `compact` = icon + short label for the navbar. */
export default function RefreshButton({ compact, primary }) {
  const { busy, status, label, refresh } = useRefresh();
  const what = label ? `Fetches fresh ${label} data from its provider.` : "Runs a live AviationStack extract (1 API request), validates and loads it, then reloads every view.";
  return (
    <button type="button" className={`btn ${primary || (status !== "ok" && !compact) ? "btn-primary" : compact ? "" : "btn-soft"} ${compact ? "btn-sm" : ""}`} onClick={refresh} disabled={busy} aria-busy={busy} title={what} aria-label="Refresh data">
      <Icon name="refresh" size={compact ? 15 : 16} className={busy ? "spin" : ""} /><span className={compact ? "refresh-lbl" : ""}>{busy ? "Refreshing…" : "Refresh data"}</span>
    </button>
  );
}

/** "Last updated" text for the last successful ETL run (or page-specific refresh). Never claims freshness it does not have. */
export function LastUpdated({ inline }) {
  const { busy, status, stamp } = useRefresh();
  const text = formatStamp(stamp);
  const val = busy ? "Updating…" : status === "error" ? "Update failed" : text || "No run yet";
  return inline
    ? <span className="muted small" aria-live="polite"><Icon name="clock" size={13} /> Last updated: <b style={{ color: "var(--navy)", fontWeight: 600 }}>{val}</b></span>
    : <div className="updated" aria-live="polite"><span>Last updated</span><b>{val}</b></div>;
}
