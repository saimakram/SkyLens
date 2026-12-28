import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "./api.js";

// A global "data version": bumped after a successful refresh so every mounted page re-fetches its (now newer) data.
let dataVersion = 0; const subs = new Set();
export const bumpData = () => { dataVersion += 1; subs.forEach((f) => f()); };
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const useDataVersion = () => useSyncExternalStore(subscribe, () => dataVersion);

/** GET `path` (null = skip). Re-fetches when `path` changes; keeps old data while loading. */
export function useApi(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: path !== null });
  const [tick, setTick] = useState(0);
  const dv = useDataVersion();
  useEffect(() => {
    if (path === null) { setState({ data: null, error: null, loading: false }); return; }
    const ctl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    api(path, { signal: ctl.signal })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => { if (error.name !== "AbortError") setState((s) => ({ data: s.data, error, loading: false })); });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, dv, ...deps]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function useHashRoute() {
  const read = () => (window.location.hash.replace(/^#\/?/, "").split("?")[0] || "overview");
  const readSearch = () => window.location.hash.split("?")[1] || "";
  const [state, setState] = useState({ route: read(), search: readSearch() });
  useEffect(() => {
    const on = () => setState({ route: read(), search: readSearch() });
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  // third value: the "?a=b" part of the hash, so pages can be re-mounted when only the params change
  return [state.route, (r) => { window.location.hash = "/" + r; }, state.search];
}

/** Live match for a CSS media query, e.g. useMedia("(min-width: 1500px)"). */
export function useMedia(query) {
  const get = () => typeof window !== "undefined" && window.matchMedia(query).matches;
  const [m, setM] = useState(get);
  useEffect(() => { const mq = window.matchMedia(query); const on = () => setM(mq.matches); on(); mq.addEventListener("change", on); return () => mq.removeEventListener("change", on); }, [query]);
  return m;
}
export const useReducedMotion = () => useMedia("(prefers-reduced-motion: reduce)");

export function useInterval(fn, ms, active = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms, active]);
}
