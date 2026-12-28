import { createContext, useCallback, useContext, useState } from "react";
import { Modal, Notice, Spinner } from "./ui.jsx";
import { AirlineMark, StatusBadge } from "./brand.jsx";
import { Icon } from "./icons.jsx";
import { qs } from "../lib/api.js";
import { useApi } from "../lib/hooks.js";
import { cell, dateShort, dateTime, delayText, mins, num } from "../lib/format.js";

const Ctx = createContext(() => {});
export const useFlightDetail = () => useContext(Ctx);

export function FlightDetailProvider({ children }) {
  const [sel, setSel] = useState(null);
  const open = useCallback((f) => f?.flight_iata && setSel({ flight: f.flight_iata, date: String(f.flight_date || "").slice(0, 10), dep: f.dep_iata, arr: f.arr_iata }), []);
  return <Ctx.Provider value={open}>{children}{sel && <Detail sel={sel} onClose={() => setSel(null)} />}</Ctx.Provider>;
}

const Leg = ({ kind, r }) => {
  const p = kind === "dep" ? "dep_" : "arr_";
  const delay = r[p + "delay_min"];
  return (
    <div className="card" style={{ boxShadow: "none", background: "#F8FAFC" }}>
      <div className="row" style={{ marginBottom: 8 }}><Icon name={kind === "dep" ? "takeoff" : "landing"} size={18} /><b style={{ color: "var(--navy)" }}>{kind === "dep" ? "Departure" : "Arrival"}</b></div>
      <div style={{ font: "700 22px var(--font-display)", color: "var(--navy)" }}>{r[p + "iata"] || "–"}</div>
      <div className="muted small" style={{ marginBottom: 8 }}>{r[p + "airport"] || "Airport name not stored"}</div>
      <dl className="dl small">
        <dt>Scheduled</dt><dd>{dateTime(r[p + "scheduled"])}</dd>
        <dt>Estimated</dt><dd>{dateTime(r[p + "estimated"])}</dd>
        <dt>Actual</dt><dd>{dateTime(r[p + "actual"])}</dd>
        <dt>Delay</dt><dd>{delay === null || delay === undefined ? "Not reported" : delayText(delay)}</dd>
        <dt>Terminal / gate</dt><dd>{cell(r[p + "terminal"])} / {cell(r[p + "gate"])}</dd>
        {kind === "arr" && <><dt>Baggage</dt><dd>{cell(r.arr_baggage)}</dd></>}
      </dl>
    </div>
  );
};

function Detail({ sel, onClose }) {
  const res = useApi(`/flights/detail${qs({ flight: sel.flight, date: sel.date, dep: sel.dep, arr: sel.arr })}`);
  const r = res.data?.record;
  return (
    <Modal title={`Flight ${sel.flight}`} onClose={onClose} wide>
      {res.error && !r ? <Notice kind="error">{res.error.message}</Notice> : !r ? <Spinner /> : (
        <div className="stack">
          <div className="row" style={{ gap: 14 }}>
            <AirlineMark code={r.airline_iata} name={r.airline_name} size={44} />
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ font: "700 18px var(--font-display)", color: "var(--navy)" }}>{r.airline_name || r.airline_iata || "Airline not stored"}</div>
              <div className="muted small">{r.flight_iata}{r.flight_icao ? ` · ${r.flight_icao}` : ""} · {dateShort(r.flight_date)} · {r.dep_iata} → {r.arr_iata}{r.is_codeshared ? " · codeshare" : ""}</div>
            </div>
            <StatusBadge status={r.display_status} />
          </div>
          <Notice>Stored record from AviationStack (retrieved {r.retrieved_at || "unknown"}). This is a historical snapshot, <b>not live</b> flight status.</Notice>
          <div className="grid" style={{ "--min": "260px" }}><Leg kind="dep" r={r} /><Leg kind="arr" r={r} /></div>
          <div className="dl-grid">
            <div><span>Max reported delay</span><b>{r.max_delay_min === null ? "Not reported" : mins(r.max_delay_min)}</b></div>
            <div><span>Scheduled duration</span><b>{r.scheduled_duration_min ? `${num(r.scheduled_duration_min)} min` : "–"}</b></div>
            <div><span>Aircraft registration</span><b>{cell(r.aircraft_registration)}</b></div>
            <div><span>Live position</span><b>{r.live_latitude !== null && r.live_latitude !== undefined ? `${(+r.live_latitude).toFixed(2)}, ${(+r.live_longitude).toFixed(2)}` : "Not tracked"}</b></div>
            {r.live_altitude !== null && r.live_altitude !== undefined && <div><span>Altitude / speed</span><b>{num(r.live_altitude)} m · {num(r.live_speed_kmh)} km/h</b></div>}
          </div>
          {res.data.other_dates.length > 0 && <p className="small muted">Also stored for: {res.data.other_dates.map((o) => `${dateShort(o.flight_date)} (${o.display_status})`).join(", ")}.</p>}
        </div>)}
    </Modal>
  );
}
