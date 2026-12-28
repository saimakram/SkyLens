import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.jsx";
import { useApi } from "../lib/hooks.js";
import { num } from "../lib/format.js";

const W = 1000, H = 500;
const px = (lon) => ((lon + 180) / 360) * W, py = (lat) => ((90 - lat) / 180) * H;
// Split a path where it crosses the antimeridian so no line streaks across the map.
const segs = (pts) => { const out = [[]]; pts.forEach((p, i) => { if (i && Math.abs(p[0] - pts[i - 1][0]) > 180) out.push([]); out[out.length - 1].push(p); }); return out; };
const d = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${px(p[0]).toFixed(1)} ${py(p[1]).toFixed(1)}`).join("");

/** viewBox that frames the given airports (real coordinates only), 2:1 aspect. */
function fit(airports) {
  const a = airports.filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
  if (a.length < 2) return { x: 0, y: 0, w: W, h: H };
  const xs = a.map((p) => px(p.lon)), ys = a.map((p) => py(p.lat));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let w = Math.max((x1 - x0) * 1.2, (y1 - y0) * 2.4, 140), h = w / 2;
  if (w >= W * 0.9) return { x: 0, y: 0, w: W, h: H };
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { x: Math.max(0, Math.min(W - w, cx - w / 2)), y: Math.max(0, Math.min(H - h, cy - h / 2)), w, h };
}

/**
 * Interactive world map (Natural Earth land + real OurAirports coordinates). Pan by dragging, zoom with the buttons.
 * routes: [{origin,destination,flights,path,...}]  airports: [{iata,lat,lon,flights}]
 */
export default function WorldMap({ routes = [], airports = [], onAirport, onRoute, tip, highlight, labelTop = 6 }) {
  const land = useApi("/geo/land");
  const full = { x: 0, y: 0, w: W, h: H };
  const home = useMemo(() => fit(airports), [airports]);
  const [view, setView] = useState(home);
  useEffect(() => setView(home), [home]);
  const [hover, setHover] = useState(null);
  const drag = useRef(null);
  const moved = useRef(false);
  const k = view.w / W;
  const zoom = (f) => setView((v) => { const w = Math.min(W, Math.max(60, v.w * f)), h = w / 2; return { x: Math.max(0, Math.min(W - w, v.x + (v.w - w) / 2)), y: Math.max(0, Math.min(H - h, v.y + (v.h - h) / 2)), w, h }; });
  const landPaths = useMemo(() => (land.data?.rings || []).map((r) => d(r) + "Z").join(""), [land.data]);
  const onDown = (e) => { moved.current = false; drag.current = { sx: e.clientX, sy: e.clientY, v: view }; e.currentTarget.setPointerCapture(e.pointerId); };
  const onMove = (e) => {
    const s = drag.current; if (!s) return;
    if (Math.abs(e.clientX - s.sx) + Math.abs(e.clientY - s.sy) > 3) moved.current = true;
    const kk = s.v.w / e.currentTarget.getBoundingClientRect().width;
    setView({ ...s.v, x: Math.max(0, Math.min(W - s.v.w, s.v.x - (e.clientX - s.sx) * kk)), y: Math.max(0, Math.min(H - s.v.h, s.v.y - (e.clientY - s.sy) * kk)) });
  };
  const top = useMemo(() => new Set([...airports].sort((a, b) => b.flights - a.flights).slice(0, labelTop).map((a) => a.iata)), [airports, labelTop]);
  const showAll = k < 0.35;
  const key = (e) => { if (e.key === "+" || e.key === "=") zoom(0.7); else if (e.key === "-") zoom(1.4); else if (e.key === "0") setView(home); };
  return (
    <div className="map-wrap">
      <svg className="map-svg" viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} role="img" tabIndex={0} onKeyDown={key}
        aria-label={`World map showing ${airports.length} airports and ${routes.length} routes. Drag to pan; plus and minus keys zoom.`}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
        <rect width={W} height={H} className="sea" />
        <path d={landPaths} className="land" />
        {routes.map((rt, i) => (
          <g key={i}>{segs(rt.path).map((s, j) => s.length > 1 && <path key={j} d={d(s)} className={`rt ${highlight && (rt.origin === highlight || rt.destination === highlight) ? "hl" : ""}`} strokeWidth={(0.7 + Math.min(rt.flights, 8) * 0.35) * k}
            onMouseEnter={() => setHover({ t: `${rt.origin} → ${rt.destination} · ${rt.flights} flight(s) · ${num(rt.distance_km)} km${rt.airline_list ? " · " + rt.airline_list : ""}`, rt })} onMouseLeave={() => setHover(null)}
            onClick={() => !moved.current && onRoute?.(rt)}><title>{`${rt.origin} to ${rt.destination}: ${rt.flights} flight(s), ${rt.distance_km} km`}</title></path>)}</g>))}
        {airports.filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lon)).map((a) => {
          const r = (2.6 + Math.min(Math.sqrt(a.flights), 7)) * Math.max(k, 0.28);
          return (<g key={a.iata}>
            <circle cx={px(a.lon)} cy={py(a.lat)} r={r} className={`ap ${highlight === a.iata ? "hl" : ""}`} onMouseEnter={() => setHover({ t: `${a.iata}${a.name ? " · " + a.name : ""} · ${num(a.flights)} flights` })} onMouseLeave={() => setHover(null)}
              onClick={() => !moved.current && onAirport?.(a)}><title>{`${a.iata}: ${a.flights} flights`}</title></circle>
            {(showAll || top.has(a.iata)) && <text className="apl" x={px(a.lon) + r + 2} y={py(a.lat) + 3} style={{ fontSize: 9 * Math.max(k, 0.4) + 3 }}>{a.iata}</text>}
          </g>);
        })}
      </svg>
      <div className="map-ctl">
        <button type="button" onClick={() => zoom(0.6)} aria-label="Zoom in"><span aria-hidden="true" style={{ font: "600 18px var(--font)" }}>+</span></button>
        <button type="button" onClick={() => zoom(1.6)} aria-label="Zoom out"><span aria-hidden="true" style={{ font: "600 18px var(--font)" }}>−</span></button>
        <button type="button" onClick={() => setView(home)} aria-label="Reset view" title="Fit to airports"><Icon name="globe" size={16} /></button>
        <button type="button" onClick={() => setView(full)} aria-label="Show whole world" title="Whole world"><Icon name="map" size={16} /></button>
      </div>
      <div className="map-tip" aria-live="polite" style={{ opacity: hover || tip ? 1 : 0.9 }}>{hover ? hover.t : tip || "Hover a route or airport for details"}</div>
    </div>
  );
}
