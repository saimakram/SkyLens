// Interactive SVG charts. No chart library: each chart measures its container and draws at real pixel size, so type
// stays 11-12 px on phones (no scaled-down labels). All charts have hover/focus tooltips and respect reduced motion
// (the global rule in styles.css disables the entry animations).
import { useLayoutEffect, useRef, useState } from "react";
import { C, SERIES, num } from "../lib/format.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const compact = (v) => (Math.abs(v) >= 10000 ? `${num(v / 1000, 0)}k` : num(v, Math.abs(v) < 10 && v % 1 ? 1 : 0));

/** ~`n` round ticks covering [0, max]. */
function scale(max, n = 4) {
  if (!(max > 0)) return { max: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] };
  const raw = max / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  const top = Math.ceil(max / step - 1e-9) * step;
  return { max: top, step, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => +(i * step).toFixed(6)) };
}

function useChart() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  const [tip, setTip] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return undefined;
    setW(Math.floor(el.clientWidth));
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const at = (content) => ({
    onPointerMove: (e) => { const r = ref.current.getBoundingClientRect(); setTip({ x: e.clientX - r.left, y: e.clientY - r.top, content }); },
    onPointerLeave: () => setTip(null),
    onFocus: (e) => { const r = ref.current.getBoundingClientRect(), b = e.currentTarget.getBoundingClientRect(); setTip({ x: b.left + b.width / 2 - r.left, y: b.top - r.top, content }); },
    onBlur: () => setTip(null),
  });
  const tipEl = tip && <div className="tip" role="tooltip" style={{ left: clamp(tip.x, 70, Math.max(70, w - 70)), top: Math.max(tip.y, 34) }}>{tip.content}</div>;
  return { ref, w, at, tipEl, setTip };
}
const gid = (c) => "g" + String(c).replace(/[^a-z0-9]/gi, "");
/** Soft vertical gradient defs for bar fills (keeps the semantic colour, just adds depth). */
const Grads = ({ colors, dir = "v" }) => (
  <defs>{[...new Set(colors.filter(Boolean))].map((c) => <linearGradient key={c} id={gid(c) + dir} x1="0" y1={dir === "v" ? "0" : "0"} x2={dir === "v" ? "0" : "1"} y2={dir === "v" ? "1" : "0"}><stop offset="0" stopColor={c} stopOpacity="1" /><stop offset="1" stopColor={c} stopOpacity={dir === "v" ? ".72" : ".82"} /></linearGradient>)}</defs>
);
const gf = (c, dir = "v") => `url(#${gid(c)}${dir})`;
const rh = (w, h) => (w && w < 420 ? Math.round(h * 0.84) : h);
const smooth = (pts) => pts.map((p, i) => { if (!i) return `M${p[0]} ${p[1]}`; const q = pts[i - 1], mx = (q[0] + p[0]) / 2; return `C${mx} ${q[1]} ${mx} ${p[1]} ${p[0]} ${p[1]}`; }).join(" ");
const Row = ({ color, children }) => <div className="tr">{color && <i style={{ background: color }} />}{children}</div>;
export const ChartEmpty = ({ text = "No data for this selection." }) => <div className="chart-empty">{text}</div>;
const Svg = ({ w, h, title, desc, children }) => (
  <svg className="chart" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title || "Chart"}>{title && <title>{title}</title>}{desc && <desc>{desc}</desc>}{children}</svg>
);
const YGrid = ({ x, y, w, h, sc, unit, fmt = compact }) => (
  <g>{sc.ticks.map((v) => { const yy = y + h - (v / sc.max) * h; return (<g key={v}><line x1={x} x2={x + w} y1={yy} y2={yy} className={v === 0 ? "base" : "grid-line"} /><text x={x - 8} y={yy + 4} textAnchor="end" className="tick">{fmt(v)}</text></g>); })}
    {unit && <text transform={`translate(12 ${y + h / 2}) rotate(-90)`} textAnchor="middle" className="axis-title">{unit}</text>}</g>
);
/** Bar outlines with only the free end rounded, so bars sit flat on the axis. */
const rtop = (x, y, w, h, r) => { r = Math.max(0, Math.min(r, w / 2, h)); return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`; };
const rright = (x, y, w, h, r) => { r = Math.max(0, Math.min(r, h / 2, w)); return `M${x} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x}Z`; };
const trunc = (s, px, per = 6.4) => { const n = Math.max(3, Math.floor(px / per)); s = String(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

/** Vertical bars. data: [{label, value, color?}] */
export function BarChart({ data, unit, color = C.blue, height: height0 = 240, title, rotate, fmt = compact }) {
  const { ref, w, at, tipEl } = useChart();
  const height = rh(w, height0);
  const [hov, setHov] = useState(null);
  const ok = data?.length;
  const L = unit ? 50 : 40, R = 8, T = 14;
  const inner = Math.max(w - L - R, 10), bw = ok ? inner / data.length : 1;
  const rot = rotate ?? (ok && bw < 40 && data.some((d) => String(d.label).length > 3));
  const B = rot ? 58 : 30, h = height - B - T;
  const sc = scale(ok ? Math.max(...data.map((d) => d.value || 0)) : 0);
  return (
    <div className="chart-box" ref={ref}>
      {!ok ? <ChartEmpty /> : w > 0 && (
        <Svg w={w} h={height} title={title}>
          <Grads colors={[color, ...data.map((d) => d.color)]} />
          <YGrid x={L} y={T} w={inner} h={h} sc={sc} unit={unit} fmt={fmt} />
          {data.map((d, i) => {
            const bh = ((d.value || 0) / sc.max) * h, x = L + i * bw + bw * 0.19, ww = bw * 0.62;
            const show = bw >= 30 && data.length <= 16;
            return (
              <g key={i} className={hov !== null && hov !== i ? "dim" : ""} onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)}>
                <path className="bar focusable" d={rtop(x, T + h - Math.max(bh, d.value ? 2 : 0), ww, Math.max(bh, d.value ? 2 : 0), 6)} fill={gf(d.color || color)} tabIndex={data.length <= 14 ? 0 : undefined}
                  aria-label={`${d.label}: ${num(d.value, 1)}${unit ? " " + unit : ""}`} style={{ animationDelay: `${Math.min(i * 25, 400)}ms` }}
                  {...at(<><b>{d.label}</b><Row color={d.color || color}>{num(d.value, d.value % 1 ? 1 : 0)}{unit ? ` ${unit}` : ""}</Row></>)} />
                {show && d.value > 0 && <text x={x + ww / 2} y={T + h - bh - 5} textAnchor="middle" className="bar-val">{fmt(d.value)}</text>}
                {(data.length <= 24 || i % Math.ceil(data.length / 12) === 0) && (
                  <text x={x + ww / 2} y={T + h + 16} textAnchor={rot ? "end" : "middle"} className="tick" transform={rot ? `rotate(-38 ${x + ww / 2} ${T + h + 16})` : undefined}>{trunc(d.label, rot ? 70 : bw, 6)}</text>)}
              </g>);
          })}
        </Svg>)}
      {tipEl}
    </div>
  );
}

/** Grouped vertical bars: categories on x, one bar per series. series: [{name,color,values[]}] */
export function GroupedBarChart({ categories, series, unit, height: height0 = 260, title }) {
  const { ref, w, at, tipEl } = useChart();
  const height = rh(w, height0);
  const ok = categories?.length;
  const L = unit ? 50 : 40, R = 8, T = 14, B = 34, h = height - B - T, inner = Math.max(w - L - R, 10), gw = ok ? inner / categories.length : 1;
  const sc = scale(ok ? Math.max(...series.flatMap((s) => s.values.map((v) => v || 0))) : 0);
  return (
    <div className="chart-box" ref={ref}>
      <div className="legend-row">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
      {!ok ? <ChartEmpty /> : w > 0 && (
        <Svg w={w} h={height} title={title}>
          <Grads colors={series.map((s) => s.color)} />
          <YGrid x={L} y={T} w={inner} h={h} sc={sc} unit={unit} />
          {categories.map((cat, i) => {
            const bw = (gw * 0.74) / series.length, x0 = L + i * gw + gw * 0.13;
            return (
              <g key={cat}>
                {series.map((s, si) => { const v = s.values[i] || 0, bh = (v / sc.max) * h;
                  return <path key={s.name} className="bar focusable" d={rtop(x0 + si * bw + 1, T + h - Math.max(bh, v ? 2 : 0), Math.max(bw - 2, 2), Math.max(bh, v ? 2 : 0), 4)} fill={gf(s.color)} tabIndex={categories.length <= 10 ? 0 : undefined}
                    aria-label={`${cat} ${s.name}: ${num(v)}`} style={{ animationDelay: `${Math.min(i * 30, 400)}ms` }} {...at(<><b>{cat}</b><Row color={s.color}>{s.name}: {num(v)}</Row></>)} />; })}
                <text x={L + i * gw + gw / 2} y={T + h + 16} textAnchor="middle" className="tick">{trunc(cat, gw, 6.5)}</text>
              </g>);
          })}
        </Svg>)}
      {tipEl}
    </div>
  );
}

/** Horizontal bars with labels on the left. data: [{label, value, color?, sub?}] */
export function HBarChart({ data, unit, color = C.blue, title, rowH = 30, labelW = 176, fmt = compact, onSelect }) {
  const { ref, w, at, tipEl } = useChart();
  const ok = data?.length;
  const LW = Math.min(labelW, Math.max(70, w * 0.42)), R = 54, h = ok ? data.length * rowH + (unit ? 26 : 8) : 0;
  const sc = scale(ok ? Math.max(...data.map((d) => d.value || 0)) : 0, 4);
  const inner = Math.max(w - LW - R, 10);
  return (
    <div className="chart-box" ref={ref}>
      {!ok ? <ChartEmpty /> : w > 0 && (
        <Svg w={w} h={h} title={title}>
          <Grads dir="h" colors={[color, ...data.map((d) => d.color)]} />
          {sc.ticks.map((v) => <line key={v} x1={LW + (v / sc.max) * inner} x2={LW + (v / sc.max) * inner} y1={0} y2={data.length * rowH} className="grid-line" />)}
          {data.map((d, i) => { const bw = ((d.value || 0) / sc.max) * inner, y = i * rowH;
            return (
              <g key={i} onClick={onSelect ? () => onSelect(d) : undefined} style={onSelect ? { cursor: "pointer" } : undefined}>
                <text x={LW - 10} y={y + rowH / 2 + 4} textAnchor="end" className="tick" style={{ fill: "#334155" }}>{trunc(d.label, LW - 12)}</text>
                <path className="hbar focusable" d={rright(LW, y + 5, Math.max(bw, d.value ? 2 : 0), rowH - 10, 6)} fill={gf(d.color || color, "h")} tabIndex={data.length <= 14 ? 0 : undefined}
                  aria-label={`${d.label}: ${num(d.value, 1)}${unit ? " " + unit : ""}`} style={{ animationDelay: `${Math.min(i * 30, 400)}ms` }}
                  {...at(<><b>{d.label}</b><Row color={d.color || color}>{num(d.value, d.value % 1 ? 1 : 0)}{unit ? ` ${unit}` : ""}</Row>{d.sub && <div>{d.sub}</div>}</>)} />
                <text x={LW + bw + 7} y={y + rowH / 2 + 4} className="bar-val">{d.value === null || d.value === undefined ? "–" : fmt(d.value)}</text>
              </g>); })}
          {unit && <text x={LW + inner / 2} y={h - 6} textAnchor="middle" className="axis-title">{unit}</text>}
        </Svg>)}
      {tipEl}
    </div>
  );
}

export function Donut({ data, center, sub, size = 188 }) {
  const [hov, setHov] = useState(null);
  const rows = (data || []).filter((d) => d.value > 0);
  const total = rows.reduce((a, d) => a + d.value, 0);
  if (!total) return <ChartEmpty />;
  const cx = size / 2, R = size / 2 - 6, r = R * 0.62;
  let a0 = -Math.PI / 2;
  const arcs = rows.map((d, i) => {
    const frac = d.value / total, a1 = a0 + frac * Math.PI * 2 - (rows.length > 1 ? 0.012 : 0.0001), big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a, rr) => [cx + rr * Math.cos(a), cx + rr * Math.sin(a)];
    const [x0, y0] = p(a0, R), [x1, y1] = p(a1, R), [x2, y2] = p(a1, r), [x3, y3] = p(a0, r);
    const path = `M${x0} ${y0} A${R} ${R} 0 ${big} 1 ${x1} ${y1} L${x2} ${y2} A${r} ${r} 0 ${big} 0 ${x3} ${y3}Z`;
    a0 += frac * Math.PI * 2; return { ...d, path, i };
  });
  const h = hov !== null ? arcs[hov] : null;
  return (
    <div className="donut">
      <svg className="donut-svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Distribution: ${rows.map((d) => `${d.label} ${num(d.value)}`).join(", ")}`}>
        {arcs.map((a) => <path key={a.label} d={a.path} fill={a.color} opacity={hov === null || hov === a.i ? 1 : 0.35} tabIndex={0} aria-label={`${a.label}: ${num(a.value)} (${((a.value / total) * 100).toFixed(1)}%)`}
          onMouseEnter={() => setHov(a.i)} onMouseLeave={() => setHov(null)} onFocus={() => setHov(a.i)} onBlur={() => setHov(null)} style={hov === a.i ? { transform: "scale(1.035)" } : undefined}><title>{`${a.label}: ${num(a.value)} (${((a.value / total) * 100).toFixed(1)}%)`}</title></path>)}
        <text x={cx} y={cx + 2} textAnchor="middle" className="dn">{h ? num(h.value) : (center ?? num(total))}</text>
        <text x={cx} y={cx + 20} textAnchor="middle" className="tick">{h ? h.label : sub}</text>
      </svg>
      <ul className="legend">{arcs.map((a) => <li key={a.label} className={hov === a.i ? "hov" : ""} onMouseEnter={() => setHov(a.i)} onMouseLeave={() => setHov(null)}><i style={{ background: a.color }} />{a.label}<b>{num(a.value)}</b><span className="pc">{((a.value / total) * 100).toFixed(1)}%</span></li>)}</ul>
    </div>
  );
}

/** Line / area chart. series: [{name, color, points:[{x (label), y}]}] sharing x labels. Null y breaks the line. */
export function LineChart({ series, unit, height: height0 = 250, title, yMax, area, xFormat = (x) => String(x).slice(-5), fmt = compact }) {
  const { ref, w, setTip, tipEl } = useChart();
  const height = rh(w, height0);
  const [hi, setHi] = useState(null);
  const pts = series?.[0]?.points, ok = pts?.length;
  const L = unit ? 52 : 42, R = 14, T = 14, B = 30, h = height - B - T, inner = Math.max(w - L - R, 10);
  const sc = scale(ok ? (yMax ?? Math.max(...series.flatMap((s) => s.points.map((p) => p.y ?? 0)))) : 0);
  const top = yMax ?? sc.max;
  const xs = (i) => L + (pts.length === 1 ? inner / 2 : (i / (pts.length - 1)) * inner);
  const ys = (v) => T + h - (v / top) * h;
  const step = ok ? Math.ceil(pts.length / Math.max(2, Math.floor(inner / 62))) : 1;
  const segs = (s) => { const out = []; let cur = []; s.points.forEach((p, i) => { if (p.y === null || p.y === undefined) { if (cur.length) out.push(cur); cur = []; } else cur.push([xs(i), ys(p.y)]); }); if (cur.length) out.push(cur); return out; };
  const move = (e) => {
    const r = ref.current.getBoundingClientRect(), px = e.clientX - r.left;
    const i = clamp(Math.round(((px - L) / inner) * (pts.length - 1)), 0, pts.length - 1); setHi(pts.length === 1 ? 0 : i);
    setTip({ x: xs(pts.length === 1 ? 0 : i), y: T + 6, content: <><b>{pts[i].x}</b>{series.map((s, si) => <Row key={s.name} color={s.color || SERIES[si]}>{s.name}: {s.points[i].y === null || s.points[i].y === undefined ? "no data" : num(s.points[i].y, 1)}</Row>)}</> });
  };
  return (
    <div className="chart-box" ref={ref}>
      {series?.length > 1 && <div className="legend-row">{series.map((s, i) => <span key={s.name}><i style={{ background: s.color || SERIES[i] }} />{s.name}</span>)}</div>}
      {!ok ? <ChartEmpty /> : w > 0 && (
        <Svg w={w} h={height} title={title}>
          <defs>{series.map((s, si) => <linearGradient key={si} id={`ar${title?.length || 0}${si}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={s.color || SERIES[si]} stopOpacity=".28" /><stop offset="1" stopColor={s.color || SERIES[si]} stopOpacity="0" /></linearGradient>)}</defs>
          <YGrid x={L} y={T} w={inner} h={h} sc={{ ...sc, max: top, ticks: yMax ? sc.ticks.filter((v) => v <= yMax) : sc.ticks }} unit={unit} fmt={fmt} />
          {series.map((s, si) => { const col = s.color || SERIES[si];
            return (<g key={s.name}>
              {area && segs(s).map((sg, j) => <path key={"a" + j} className="area" d={`M${sg[0][0]} ${T + h} L${sg[0][0]} ${sg[0][1]} ${smooth(sg).replace(/^M[^C]*/, "")} L${sg[sg.length - 1][0]} ${T + h}Z`} fill={`url(#ar${title?.length || 0}${si})`} />)}
              {segs(s).map((sg, j) => sg.length > 1 && <path key={j} className="draw" pathLength="1" d={smooth(sg)} fill="none" stroke={col} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />)}
              {s.points.map((p, i) => p.y !== null && p.y !== undefined && <circle key={i} cx={xs(i)} cy={ys(p.y)} r={hi === i ? 5.5 : pts.length > 40 ? 0 : 3.4} fill="#fff" stroke={col} strokeWidth="2.2" style={{ transition: "r .12s" }} />)}
            </g>); })}
          {hi !== null && <line x1={xs(hi)} x2={xs(hi)} y1={T} y2={T + h} stroke="#94A3B8" strokeDasharray="3 3" />}
          {pts.map((p, i) => i % step === 0 && <text key={i} x={xs(i)} y={T + h + 18} textAnchor="middle" className="tick">{xFormat(p.x)}</text>)}
          <rect x={L} y={T} width={inner} height={h} fill="transparent" onPointerMove={move} onPointerLeave={() => { setHi(null); setTip(null); }} />
        </Svg>)}
      {tipEl}
    </div>
  );
}
/** Histogram from bins [{x0,x1,count}] */
export function Histogram({ bins, xLabel, yLabel = "Flights", height: height0 = 240, color = C.blue, title }) {
  const { ref, w, at, tipEl } = useChart();
  const height = rh(w, height0);
  const ok = bins?.length;
  const L = 52, R = 8, T = 14, B = 44, h = height - B - T, inner = Math.max(w - L - R, 10);
  const sc = scale(ok ? Math.max(...bins.map((b) => b.count)) : 0);
  const lo = ok ? bins[0].x0 : 0, hi = ok ? bins[bins.length - 1].x1 : 1, sx = (v) => L + ((v - lo) / (hi - lo || 1)) * inner;
  return (
    <div className="chart-box" ref={ref}>
      {!ok ? <ChartEmpty /> : w > 0 && (
        <Svg w={w} h={height} title={title}>
          <Grads colors={[color]} />
          <YGrid x={L} y={T} w={inner} h={h} sc={sc} unit={yLabel} />
          {bins.map((b, i) => { const bh = (b.count / sc.max) * h;
            return <path key={i} className="bar" d={rtop(sx(b.x0) + 0.5, T + h - bh, Math.max(sx(b.x1) - sx(b.x0) - 1.5, 1), bh, 3)} fill={gf(color)} {...at(<><b>{num(b.x0, 1)} – {num(b.x1, 1)}</b><Row color={color}>{num(b.count)} flights</Row></>)} />; })}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => <text key={f} x={L + f * inner} y={T + h + 16} textAnchor="middle" className="tick">{num(lo + f * (hi - lo), hi - lo < 10 ? 1 : 0)}</text>)}
          <text x={L + inner / 2} y={height - 6} textAnchor="middle" className="axis-title">{xLabel}</text>
        </Svg>)}
      {tipEl}
    </div>
  );
}

/** Horizontal box plot. box: {label, unit, min,q1,median,q3,max,whisker_low,whisker_high,outliers,n} */
export function BoxPlot({ box }) {
  const { ref, w, at, tipEl } = useChart();
  if (!box) return <ChartEmpty />;
  const L = 14, inner = Math.max(w - 28, 10), lo = Math.min(box.min, box.whisker_low), hi = box.max, sx = (v) => L + ((v - lo) / (hi - lo || 1)) * inner;
  return (
    <div className="chart-box" ref={ref}>
      {w > 0 && <Svg w={w} h={112} title={`${box.label} box plot`}>
        <line x1={sx(box.whisker_low)} x2={sx(box.q1)} y1="34" y2="34" stroke="#64748B" /><line x1={sx(box.q3)} x2={sx(box.whisker_high)} y1="34" y2="34" stroke="#64748B" />
        <line x1={sx(box.whisker_low)} x2={sx(box.whisker_low)} y1="24" y2="44" stroke="#64748B" /><line x1={sx(box.whisker_high)} x2={sx(box.whisker_high)} y1="24" y2="44" stroke="#64748B" />
        <rect x={sx(box.q1)} y="16" width={Math.max(sx(box.q3) - sx(box.q1), 2)} height="36" fill="#DBEAFE" stroke={C.blue} strokeWidth="1.6" rx="4" {...at(<><b>{box.label}</b><div>Q1 {num(box.q1, 1)} – Q3 {num(box.q3, 1)}</div></>)} />
        <line x1={sx(box.median)} x2={sx(box.median)} y1="16" y2="52" stroke={C.red} strokeWidth="2.4" />
        {box.outliers.map((o, i) => <circle key={i} cx={sx(o)} cy="34" r="3.4" fill="none" stroke={C.amber} strokeWidth="1.6" {...at(<>Outlier {num(o, 1)} {box.unit}</>)} />)}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => <text key={f} x={L + f * inner} y={78} textAnchor="middle" className="tick">{num(lo + f * (hi - lo), 0)}</text>)}
        <text x={w - 8} y="10" textAnchor="end" className="tick">{box.label} ({box.unit}) · median {num(box.median, 1)}</text>
      </Svg>}
      {tipEl}
    </div>
  );
}

/** Correlation heatmap. */
export function Heatmap({ labels, matrix, n }) {
  const { ref, w } = useChart();
  const [hov, setHov] = useState(null);
  if (!labels?.length) return <ChartEmpty text="Correlation is not meaningful for this selection." />;
  const k = labels.length, L = Math.min(150, w * 0.3), T = 6, c = Math.max(24, Math.min(64, (w - L - 8) / k)), short = (s) => s.replace(/_min|_kmh/g, "").replace(/_/g, " ");
  const color = (v) => (v === null ? "#EDF0F4" : v >= 0 ? `rgba(37,99,235,${0.1 + 0.9 * Math.abs(v)})` : `rgba(239,68,68,${0.1 + 0.9 * Math.abs(v)})`);
  return (
    <div className="chart-box" ref={ref}>
      {w > 0 && <><Svg w={w} h={T + k * c + 70} title="Spearman correlation heatmap">
        {labels.map((l, i) => <text key={"r" + i} x={L - 8} y={T + i * c + c / 2 + 4} textAnchor="end" className="tick">{trunc(short(l), L - 10)}</text>)}
        {labels.map((l, i) => <text key={"c" + i} x={L + i * c + c / 2} y={T + k * c + 14} textAnchor="end" transform={`rotate(-35 ${L + i * c + c / 2} ${T + k * c + 14})`} className="tick">{short(l)}</text>)}
        {matrix.map((row, i) => row.map((v, j) => (<g key={i + "-" + j} onMouseEnter={() => setHov([i, j])} onMouseLeave={() => setHov(null)}>
          <rect x={L + j * c} y={T + i * c} width={c - 2} height={c - 2} rx="5" fill={color(v)} stroke={hov && hov[0] === i && hov[1] === j ? "#0A1D3B" : "none"} strokeWidth="2" />
          <text x={L + j * c + c / 2 - 1} y={T + i * c + c / 2 + 4} textAnchor="middle" className="heat-val" style={{ fill: Math.abs(v ?? 0) > 0.55 ? "#fff" : "#1E293B", fontSize: c < 40 ? 10 : 12 }}>{v === null ? "–" : v.toFixed(2)}</text></g>)))}
      </Svg>{hov && <p className="small muted">{labels[hov[0]]} vs {labels[hov[1]]}: rho = {matrix[hov[0]][hov[1]]?.toFixed(2) ?? "n/a"}, n = {n[hov[0]][hov[1]]} flights</p>}</>}
    </div>
  );
}

/** Grouped horizontal comparison of metrics (used by airline comparison). */
export function Dumbbell({ rows }) { return <HBarChart data={rows} />; }
