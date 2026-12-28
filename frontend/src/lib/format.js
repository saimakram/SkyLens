export const num = (v, d = 0) => (v === null || v === undefined || Number.isNaN(v) ? "–" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }));
export const pct = (v, d = 1) => (v === null || v === undefined ? "–" : `${Number(v).toFixed(d)}%`);
export const mins = (v) => (v === null || v === undefined ? "–" : `${Number(v).toFixed(v % 1 ? 1 : 0)} min`);
export const ts = (v) => (v ? String(v).replace("T", " ").replace(/(\.\d+)?(\+00:00|Z)?$/, "").slice(0, 16) + (String(v).length > 11 ? "" : "") : "–");
export const cell = (v) => {
  if (v === null || v === undefined || v === "") return "–";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return String(v);
};
export const label = (k) => String(k).replace(/_/g, " ").replace(/\b(iata|icao|utc|min|km|id)\b/gi, (m) => m.toUpperCase()).replace(/^./, (c) => c.toUpperCase());

// ---- design tokens mirrored in JS (charts need real colour values). Keep in sync with styles.css :root.
export const C = { blue: "#1F5FD6", sky: "#4FA9EE", navy: "#0A1D3B", teal: "#0D9488", green: "#16A34A", amber: "#F59E0B", red: "#EF4444", slate: "#94A3B8", ink: "#64748B" };
// raw `flight_status` values stored in the database
export const STATUS_COLORS = { scheduled: C.blue, active: C.sky, landed: C.teal, cancelled: C.red, incident: C.amber, diverted: C.slate };
// user-facing status (backend `display_status`)
export const DISPLAY_COLORS = { "On time": C.green, Delayed: C.amber, Cancelled: C.red, Scheduled: C.blue, "In air": C.sky, Arrived: C.teal, "Arrived (late)": C.amber, Unknown: C.slate };
export const SERIES = [C.blue, C.sky, C.navy, C.teal, C.amber, C.slate];

// ---- dates and delays (a missing delay is UNKNOWN, never zero)
export const dateShort = (v) => { if (!v) return "–"; const d = new Date(String(v).slice(0, 10) + "T00:00:00Z"); return Number.isNaN(d.getTime()) ? String(v).slice(0, 10) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };
export const timeHM = (v) => { if (!v) return "–"; const m = String(v).match(/T(\d{2}:\d{2})/); return m ? m[1] : String(v).slice(11, 16) || "–"; };
export const dateTime = (v) => (v ? `${dateShort(v)}, ${timeHM(v)} UTC` : "–");
export const delayText = (v) => (v === null || v === undefined ? "No data" : v > 0 ? `+${num(v, v % 1 ? 1 : 0)} min` : v === 0 ? "0 min" : `${num(v, 1)} min`);
export const initials = (name, code) => { const w = String(name || code || "?").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean); return (code && code.length <= 3 ? code : w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2)).toUpperCase(); };

export const download = (url) => { const a = document.createElement("a"); a.href = url; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove(); };
/** Client-side CSV of rows already on screen. `cols` = [{key,label}] */
export const rowsToCsv = (rows, cols) => {
  const esc = (v) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.map((c) => esc(c.label)).join(","), ...rows.map((r) => cols.map((c) => esc(r[c.key])).join(","))].join("\n");
};
export const downloadCsv = (name, rows, cols) => {
  const url = URL.createObjectURL(new Blob([rowsToCsv(rows, cols)], { type: "text/csv;charset=utf-8" }));
  download(url); setTimeout(() => URL.revokeObjectURL(url), 2000);
};
/** Query params after the route in the hash: "#/explorer?q=PK&dep=LHR" -> {q:"PK", dep:"LHR"} */
export const hashParams = () => { const h = window.location.hash.split("?")[1] || ""; return Object.fromEntries(new URLSearchParams(h)); };
