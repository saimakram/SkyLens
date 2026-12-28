// Thin fetch wrapper for the SkyLens JSON API. No secret ever lives here: the optional admin token is typed by the
// user and kept in sessionStorage only for the tab's lifetime.
const BASE = typeof __API_BASE__ === "string" ? __API_BASE__ : "";
const TOKEN_KEY = "skylens_admin_token";

export const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; } };
export const setToken = (t) => { try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ } };

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; this.extra = extra; }
}

export async function api(path, { method = "GET", body, signal } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers["X-Admin-Token"] = token;
  let res;
  try {
    res = await fetch(BASE + "/api" + path, { method, headers, signal, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new ApiError(0, "network", "Cannot reach the SkyLens server. Is the backend running?");
  }
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  if (!res.ok) {
    const err = data && data.error ? data.error : {};
    const e = new ApiError(res.status, err.code || "http_" + res.status, err.message || `Request failed (HTTP ${res.status}).`, err);
    if (e.code === "admin_token_required") window.dispatchEvent(new CustomEvent("skylens:need-token"));
    throw e;
  }
  return data;
}

export const qs = (obj) => {
  const p = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "" && v !== false) p.set(k, v === true ? "1" : v); });
  const s = p.toString();
  return s ? "?" + s : "";
};
export const apiUrl = (path) => BASE + "/api" + path;
