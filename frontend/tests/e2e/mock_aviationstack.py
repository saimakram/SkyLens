import http.server, json, time, sys, urllib.parse
PAY=json.load(open("../../../data/raw/flights_raw_20261024_070635.json"))
state={"mode":"ok","hits":0}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        u=urllib.parse.urlparse(self.path); q=urllib.parse.parse_qs(u.query)
        if u.path=="/__mode": state["mode"]=q["m"][0]; return self._j({"mode":state["mode"]})
        if u.path=="/__hits": return self._j(state)
        state["hits"]+=1
        m=state["mode"]
        if m=="slow": time.sleep(6)
        if m=="auth": return self._j({"error":{"code":"invalid_access_key","message":"bad key"}},401)
        if m=="limit": return self._j({"error":{"code":"usage_limit_reached","message":"limit"}},429)
        if m=="garbage": return self._raw(b"<html>nope</html>")
        return self._j(PAY)
    def _j(self,o,c=200): self._raw(json.dumps(o).encode(),c)
    def _raw(self,b,c=200): self.send_response(c); self.send_header("Content-Type","application/json"); self.send_header("Content-Length",str(len(b))); self.end_headers(); self.wfile.write(b)
http.server.ThreadingHTTPServer(("127.0.0.1",5099),H).serve_forever()
