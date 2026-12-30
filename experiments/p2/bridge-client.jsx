/* T2.2 prototype clients (ES3). */
var P2B = (function () {
  function now() { return new Date().getTime(); }
  function toBytes(s) { return unescape(encodeURIComponent(s)); }
  function fromBytes(b) { return decodeURIComponent(escape(b)); }
  /* mode "bin": BINARY socket, UTF-8 converted in script. mode "utf8": socket's own UTF-8 mode. */
  function http(port, path, text, timeoutMs, mode) {
    var s = new Socket(), t0 = now();
    var body = mode === "utf8" ? text : toBytes(text);
    var len = mode === "utf8" ? toBytes(text).length : body.length;
    s.timeout = 2;
    if (!s.open("127.0.0.1:" + port, mode === "utf8" ? "UTF-8" : "BINARY")) return { err: "connect", ms: now() - t0, detail: String(s.error) };
    s.write("POST " + path + " HTTP/1.0\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: " + len + "\r\nConnection: close\r\n\r\n" + body);
    /* Blocking reads time out on whole wall-clock seconds, so poll without blocking.
     * Reading s.eof blocks in this mode; rely on Content-Length and the deadline. */
    if (mode !== "utf8") s.timeout = 0;
    var buf = "", want = -1, head = -1, err = "", idle = 0;
    while (true) {
      var chunk = s.read(65536);
      if (chunk) { buf += chunk; idle = 0; } else idle++;
      if (head < 0) {
        var i = buf.indexOf("\r\n\r\n");
        if (i >= 0) { head = i + 4; var m = /content-length:\s*(\d+)/i.exec(buf.substr(0, i)); want = m ? parseInt(m[1], 10) : -1; }
      }
      if (head >= 0 && want >= 0 && mode !== "utf8" && buf.length - head >= want) break;
      if (now() - t0 >= timeoutMs) { err = "timeout"; break; }
      if (mode === "utf8") { if (s.eof || (!chunk && !s.connected)) break; }
      else if (idle > 3) $.sleep(1);
    }
    s.close();
    if (err) return { err: err, ms: now() - t0 };
    if (head < 0) return { err: "empty", ms: now() - t0 };
    var out = buf.substr(head);
    if (mode !== "utf8") {
      if (want >= 0 && out.length < want) return { err: "short", ms: now() - t0 };
      out = fromBytes(out);
    }
    return { body: out, ms: now() - t0 };
  }
  var seq = 0;
  function mail(dir, path, body, timeoutMs) {
    var t0 = now(), id = t0 + "-" + (++seq);
    var tmp = new File(dir + "/req/" + id + ".tmp");
    tmp.encoding = "UTF-8"; tmp.lineFeed = "Unix";
    tmp.open("w"); tmp.write(path + "\n" + body); tmp.close();
    if (!tmp.rename(id + ".req")) return { err: "rename", ms: now() - t0 };
    var res = new File(dir + "/res/" + id + ".res");
    while (true) {
      if (res.exists) {
        res.encoding = "UTF-8";
        if (res.open("r")) { var out = res.read(); res.close(); res.remove(); return { body: out, ms: now() - t0 }; }
      }
      if (now() - t0 >= timeoutMs) { var left = new File(dir + "/req/" + id + ".req"); if (left.exists) left.remove(); return { err: "timeout", ms: now() - t0 }; }
      $.sleep(5);
    }
  }
  return { http: http, mail: mail, now: now };
})();
