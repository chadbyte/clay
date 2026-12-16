var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var util = require("../lib/yoke/discover-local-util");

function sandbox(t) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-util-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  return root;
}

test("listDir inspects at most the limit, counts links, skips them and closes the handle", function (t) {
  var root = sandbox(t);
  for (var i = 0; i < 30; i++) fs.writeFileSync(path.join(root, "f" + i), "x");
  var opened = 0;
  var closed = 0;
  var open = fs.opendirSync;
  t.mock.method(fs, "opendirSync", function (dir) {
    opened++;
    var handle = open.call(fs, dir);
    var close = handle.closeSync.bind(handle);
    handle.closeSync = function () { closed++; return close(); };
    return handle;
  });
  assert.equal(util.listDir(root, 5).length, 5);
  assert.equal(util.listDir(root).length, 30);
  assert.equal(opened, 2);
  assert.equal(closed, 2);
  var linked = path.join(root, "links");
  fs.mkdirSync(linked);
  for (var j = 0; j < 4; j++) fs.symlinkSync(path.join(root, "f" + j), path.join(linked, "l" + j));
  assert.equal(util.listDir(linked, 4).length, 0); // links use up the inspection budget
  assert.deepEqual(util.listDir(path.join(root, "missing")), []);
  assert.equal(closed, 3); // the opened link directory was closed; the missing one never opened
});

test("regularFile and readers reject hard-linked files", function (t) {
  var root = sandbox(t);
  var file = path.join(root, "meta.json");
  fs.writeFileSync(file, JSON.stringify({ ok: true }));
  assert.ok(util.regularFile(file));
  assert.deepEqual(util.readJson(file), { ok: true });
  var outside = path.join(root, "outside.json");
  fs.linkSync(file, outside);
  assert.equal(util.regularFile(file), null);
  assert.equal(util.regularFile(outside), null);
  assert.equal(util.readJson(file), null);
  assert.equal(util.readJsonLines(file), null);
  assert.equal(util.readJsonTail(file), null);
});

test("node:sqlite is used only where readOnly is honoured", function () {
  ["22.5.0", "22.11.9", "23.0.0", "20.20.2", "21.9.0", "", "x"].forEach(function (version) {
    assert.equal(util.sqliteReadOnlySupported(version), false, version);
  });
  ["22.12.0", "v22.22.1", "23.1.0", "24.0.0", "25.2.1"].forEach(function (version) {
    assert.equal(util.sqliteReadOnlySupported(version), true, version);
  });
});
