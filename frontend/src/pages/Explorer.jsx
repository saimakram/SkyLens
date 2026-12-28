import { useState } from "react";
import { Async, Btn, Card, Chips, Empty, Field, Page, Pager, Select, Skeleton } from "../components/ui.jsx";
import { Airline, StatusBadge } from "../components/brand.jsx";
import { Icon } from "../components/icons.jsx";
import { useFlightDetail } from "../components/FlightDetail.jsx";
import { apiUrl, qs } from "../lib/api.js";
import { useApi, useDebounced } from "../lib/hooks.js";
import { dateShort, delayText, download, downloadCsv, hashParams, label, num, timeHM } from "../lib/format.js";

const COLS = [["flight_date", "Date"], ["flight_iata", "Flight"], ["airline_name", "Airline"], ["route", "Route"], ["dep_scheduled", "Departs (UTC)"], ["arr_scheduled", "Arrives (UTC)"], ["flight_status", "Status"], ["dep_delay_min", "Dep delay"], ["arr_delay_min", "Arr delay"]];
const SORT_KEY = { route: "route" };

export default function Explorer() {
  const init = hashParams();
  const [f, setF] = useState({ q: init.q || "", status: init.status || "", dep: init.dep || "", arr: init.arr || "", airline: "", delayed: false, sort: "flight_date", dir: "desc", page: 1, page_size: 25 });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v, page: 1 }));
  const dq = useDebounced(f.q, 300);
  const open = useFlightDetail();
  const opts = useApi("/flights/options");
  const res = useApi(`/flights${qs({ ...f, q: dq })}`);
  const sortBy = (c) => setF((x) => ({ ...x, sort: c, dir: x.sort === c && x.dir === "asc" ? "desc" : "asc", page: 1 }));
  const chips = [["q", `Search: ${f.q}`], ["status", `Status: ${f.status}`], ["dep", `From ${f.dep}`], ["arr", `To ${f.arr}`], ["delayed", "Delayed only"]].filter(([k]) => f[k]).map(([key, l]) => ({ key, label: l }));
  const clear = () => setF((x) => ({ ...x, q: "", status: "", dep: "", arr: "", delayed: false, page: 1 }));
  const d = res.data;
  return (
    <Page id="explorer" actions={d && <><Btn icon="download" onClick={() => downloadCsv("skylens_flights_page", d.rows, COLS.map(([key, l]) => ({ key, label: l })))}>Export this page</Btn><Btn icon="sheet" onClick={() => download(apiUrl("/reports/download?dataset=Flights%20(stored%20snapshots)&format=xlsx"))}>Export all (Excel)</Btn></>}>
      <div className="filter-bar" role="search">
        <Field label="Search"><div className="search-box" style={{ width: "100%", background: "#fff", borderColor: "var(--border-strong)" }}><Icon name="search" size={15} /><input type="search" placeholder="Flight, airline, airport" value={f.q} onChange={(e) => set("q")(e.target.value)} aria-label="Search flights" /></div></Field>
        <Field label="Status"><Select value={f.status} onChange={set("status")} options={opts.data?.statuses || []} placeholder="Any" /></Field>
        <Field label="Departure"><Select value={f.dep} onChange={set("dep")} options={opts.data?.airports || []} placeholder="Any" /></Field>
        <Field label="Arrival"><Select value={f.arr} onChange={set("arr")} options={opts.data?.airports || []} placeholder="Any" /></Field>
        <Field label="Rows per page"><Select value={f.page_size} onChange={(v) => setF((x) => ({ ...x, page_size: Number(v), page: 1 }))} options={[10, 25, 50, 100]} /></Field>
        <label className="check" style={{ paddingBottom: 8 }}><input type="checkbox" checked={f.delayed} onChange={(e) => set("delayed")(e.target.checked)} /> Delayed only</label>
      </div>
      <Chips items={chips} onRemove={(k) => set(k)(k === "delayed" ? false : "")} onClear={clear} />
      <Async res={res} fallback={<Card><Skeleton h={320} /></Card>}>{(d) => {
        const pages = Math.max(1, Math.ceil(d.matching / d.page_size));
        return (<Card title={`${num(d.matching)} flights`} sub={`of ${num(d.total_in_database)} stored · click a row for details · stored snapshots, not live`} icon="flights" style={{ opacity: res.loading ? 0.6 : 1 }}>
          {d.rows.length === 0 ? <Empty icon="search" title="No flights match" text="Try removing a filter." action={<Btn onClick={clear}>Clear filters</Btn>} /> : (
            <div className="table-wrap"><div className="table-scroll" tabIndex={0} role="region" aria-label="Flights table (scrollable)"><table className="table">
              <thead><tr>{COLS.map(([k, l]) => <th key={k} scope="col" aria-sort={f.sort === k ? (f.dir === "asc" ? "ascending" : "descending") : "none"}><button type="button" onClick={() => sortBy(k)}>{l}<Icon name={f.sort === k ? (f.dir === "asc" ? "up" : "down") : "swap"} size={12} className="sort" /></button></th>)}</tr></thead>
              <tbody>{d.rows.map((r, i) => (
                <tr key={i} className="click" tabIndex={0} onClick={() => open(r)} onKeyDown={(e) => e.key === "Enter" && open(r)}>
                  <td>{dateShort(r.flight_date)}</td><td className="strong">{r.flight_iata || "–"}</td>
                  <td><Airline code={r.airline_iata} name={r.airline_name} /></td>
                  <td><span className="route-cell">{r.dep_iata}<Icon name="arrow" size={12} />{r.arr_iata}</span></td>
                  <td>{timeHM(r.dep_scheduled)}</td><td>{timeHM(r.arr_scheduled)}</td>
                  <td><StatusBadge status={r.flight_status} /></td>
                  <td className={r.dep_delay_min > 0 ? "delay-bad" : r.dep_delay_min === 0 ? "delay-ok" : "delay-na"}>{delayText(r.dep_delay_min)}</td>
                  <td className={r.arr_delay_min > 0 ? "delay-bad" : r.arr_delay_min === 0 ? "delay-ok" : "delay-na"}>{delayText(r.arr_delay_min)}</td>
                </tr>))}</tbody></table></div>
              <Pager page={d.page - 1} pages={pages} total={d.matching} noun="flights" onPage={(p) => setF((x) => ({ ...x, page: p + 1 }))} /></div>)}
        </Card>);
      }}</Async>
    </Page>
  );
}
