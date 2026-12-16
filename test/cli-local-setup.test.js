var test = require("node:test");
var assert = require("node:assert/strict");
var http = require("node:http");
var setup = require("../lib/cli-local-setup");

test("setup respects bind address, URL syntax and certificate coverage", function () {
  function url(host, builtin) {
    return setup.setupAddress({ host: host, port: 2633, builtinCert: builtin, tls: true });
  }
  assert.equal(url("::1"), "https://[::1]:2633");
  assert.equal(url("::"), "https://[::1]:2633");
  assert.equal(url("localhost"), "https://localhost:2633");
  assert.equal(url("127.0.0.2"), "https://127.0.0.2:2633");
  assert.equal(url("0.0.0.0", true), "https://127-0-0-1.d.clay.studio:2633");
  assert.equal(url("::1", true), null);
  assert.equal(url("192.0.2.2"), null);
  assert.equal(url("127.example.org"), null);
  assert.match(setup.setupMessage({ host: "192.0.2.2" }), /--shutdown.*--host 127\.0\.0\.1/);
});

["127.0.0.1", "::1"].forEach(function (host) {
  test("printed setup URL reaches a listener bound to " + host, async function (t) {
    var server = http.createServer(function (req, res) { res.end("setup"); });
    t.after(function () { server.close(); });
    try {
      await new Promise(function (resolve, reject) {
        server.once("error", reject);
        server.listen(0, host, resolve);
      });
    } catch (error) {
      if (host === "::1" && ["EADDRNOTAVAIL", "EAFNOSUPPORT"].includes(error.code)) return t.skip("IPv6 unavailable");
      throw error;
    }
    var response = await fetch(setup.setupAddress({ host: host, port: server.address().port }));
    assert.equal(await response.text(), "setup");
  });
});
