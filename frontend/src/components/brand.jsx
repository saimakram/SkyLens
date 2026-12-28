import { useState } from "react";
import { Icon } from "./icons.jsx";
import { initials, DISPLAY_COLORS } from "../lib/format.js";

/** SkyLens logo mark: an aircraft in a rounded blue tile. */
export const LogoMark = ({ size = 36 }) => (
  <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true"><Icon name="plane" size={Math.round(size * 0.56)} className="logo-plane" /></span>
);
export const Brand = ({ onClick }) => (
  <a className="brand" href="#/overview" onClick={onClick} aria-label="SkyLens Flight Analytics - home">
    <LogoMark /><span className="brand-text"><b>SkyLens</b><span>Flight Analytics</span></span>
  </a>
);

const hue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return 200 + (h % 40); };   // stays in the blue-teal range
/**
 * Airline identifier. Official logos are trademarks, so none are bundled or invented: a neutral monogram tile shows the
 * carrier's IATA code. If a permitted logo file is placed in frontend/public/airline-logos/<IATA>.svg|png it is used.
 */
export function AirlineMark({ code, name, size = 28 }) {
  const [src, setSrc] = useState(code ? [`/airline-logos/${code}.svg`, `/airline-logos/${code}.png`] : []);
  const label = name || code || "Unknown airline";
  return (
    <span className="amark" style={{ "--s": `${size}px`, "--h": hue(code || name) }} title={label} role="img" aria-label={`${label} (identifier tile)`}>
      {src.length ? <img src={src[0]} alt="" onError={() => setSrc((s) => s.slice(1))} /> : initials(name, code)}
    </span>
  );
}
export const Airline = ({ code, name, size = 26, bold, sub }) => (
  <span className="al"><AirlineMark code={code} name={name} size={size} /><span className="t">{bold ? <b>{name || code || "–"}</b> : (name || code || "–")}{sub && <span className="muted small"> {sub}</span>}</span></span>
);

const STATUS_STYLE = {
  "On time": ["b-green", "ok"], Delayed: ["b-amber", "clock"], Cancelled: ["b-red", "fail"], Scheduled: ["b-blue", "calendar"], "In air": ["b-sky", "plane"],
  Arrived: ["b-teal", "landing"], "Arrived (late)": ["b-amber", "landing"], Unknown: ["b-slate", "help"],
  scheduled: ["b-blue", "calendar"], active: ["b-sky", "plane"], landed: ["b-teal", "landing"], cancelled: ["b-red", "fail"], incident: ["b-amber", "warn"], diverted: ["b-slate", "route"],
  success: ["b-green", "ok"], failed: ["b-red", "fail"], running: ["b-blue", "loader"], pending: ["b-slate", "hourglass"], partial: ["b-amber", "warn"], empty: ["b-slate", "help"],
};
/** Status pill. Colour AND icon AND text, so status never relies on colour alone. */
export function StatusBadge({ status, children }) {
  const s = status || "Unknown";
  const [cls, icon] = STATUS_STYLE[s] || STATUS_STYLE.Unknown;
  return <span className={`badge ${cls}`}><Icon name={icon} size={12} className={s === "running" ? "spin" : ""} />{children || (typeof s === "string" ? s.charAt(0).toUpperCase() + s.slice(1) : s)}</span>;
}
export const statusColor = (s) => DISPLAY_COLORS[s];
