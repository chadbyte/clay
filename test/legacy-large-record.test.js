var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");

var testHome = fs.mkdtempSync(path.join(os.tmpdir(), "clay-legacy-record-home-"));
test.after(function () { fs.rmSync(testHome, { recursive: true, force: true }); });
process.env.HOME = testHome;
process.env.USERPROFILE = testHome;
process.env.CLAY_HOME = path.join(testHome, ".clay");
process.env.CLAY_CONFIG = path.join(process.env.CLAY_HOME, "daemon.json");
// Clay's config loader otherwise prefers the original user's home under sudo.
delete process.env.SUDO_USER;
delete process.env.SUDO_HOME;

var legacy = require("../lib/yoke/legacy-sessions");
var createSessionManager = require("../lib/sessions").createSessionManager;

test("adoption reads complete large records without scanning the entire conversation", function (t) {
  var dir = fs.mkdtempSync(path.join(testHome, "clay-large-"));
  t.after(function () { fs.rmSync(dir, { recursive: true, force: true }); });
  var file = path.join(dir, "large.jsonl");
  var content = [{ type: "image", source: { data: "A".repeat(180000) } }, { type: "text", text: "Review café" }];
  var prompt = JSON.stringify({ type: "user", message: { role: "user", content: content } });
  fs.writeFileSync(file, prompt);
  assert.equal(legacy.candidates(dir, new Set(), new Set())[0].title, "Review café");
  assert.equal(legacy.candidates(dir, new Set(["large"]), new Set()).length, 0);
  assert.equal(legacy.candidates(dir, new Set(), new Set(["large"])).length, 0);
  var prefix = JSON.stringify({ type: "summary", text: "x".repeat(90000) });
  fs.writeFileSync(file, prefix + "\ninvalid\n" + prompt + "\n" + prefix + "\n");
  assert.deepEqual(legacy.readHead(file).map(function (event) { return event.type; }), ["user"]);
  fs.writeFileSync(file, prompt.slice(0, -2));
  assert.deepEqual(legacy.candidates(dir, new Set(), new Set()), []);
  fs.writeFileSync(file, '{"type":"user","message":{"role":"user","content":"hi"}}\n');
  assert.deepEqual(legacy.candidates(dir, new Set(), new Set()), []);
});

function project(t) {
  var root = fs.mkdtempSync(path.join(testHome, "clay-import-warmup-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var cli = path.join(root, "cli");
  fs.mkdirSync(cli);
  var id = "3746a4f4-4f7d-41b7-9878-e7c812e83851";
  return {
    file: path.join(cli, id + ".jsonl"),
    load: function () {
      var manager = createSessionManager({
        cwd: path.join(root, "project"),
        cliSessionsDir: cli,
        sessionsBase: path.join(root, "sessions"),
        send: function () {},
      });
      return Array.from(manager.sessions.values()).find(function (session) {
        return session.cliSessionId === id;
      });
    },
  };
}

var greeting = '{"type":"user","message":{"role":"user","content":"hi"}}\n';
var reply = '{"type":"assistant","message":{"role":"assistant","content":"Hello"}}\n';

test("a greeting with a later reply survives import and reload across chunk boundaries", function (t) {
  var fixture = project(t);
  var prefix = JSON.stringify({ type: "summary", text: "x".repeat(130 * 1024) }) + "\n";
  var gap = JSON.stringify({ type: "summary", text: "y".repeat(100 * 1024) }) + "\n";
  fs.writeFileSync(fixture.file, prefix + greeting + gap + reply);
  var first = fixture.load();
  assert.equal(first.title, "hi");
  assert.equal(fixture.load().localId, first.localId);
  assert.equal(fs.existsSync(fixture.file), true);
});

test("malformed and unfinished records cannot erase or suppress a greeting", function (t) {
  var fixture = project(t);
  fs.writeFileSync(fixture.file, greeting + "invalid\n" + reply);
  var first = fixture.load();
  assert.equal(first.title, "hi");
  fs.writeFileSync(fixture.file, greeting + reply.slice(0, -5));
  assert.equal(fixture.load().localId, first.localId);
  fs.writeFileSync(fixture.file, greeting + reply);
  assert.equal(fixture.load().localId, first.localId);
});

test("a greeting stays imported when the rest of its transcript exceeds the scan limit", function (t) {
  var fixture = project(t);
  var opening = JSON.stringify({ type: "summary", text: "x".repeat(96 * 1024) }) + "\n";
  var fd = fs.openSync(fixture.file, "w");
  try {
    fs.writeSync(fd, opening + greeting + '{"type":"summary","text":"');
    var middle = Buffer.alloc(1024 * 1024, "x");
    for (var i = 0; i < 32; i++) fs.writeSync(fd, middle);
    fs.writeSync(fd, '"}\n' + reply);
  } finally {
    fs.closeSync(fd);
  }
  var first = fixture.load();
  assert.equal(first.title, "hi");
  assert.equal(fixture.load().localId, first.localId);
  assert.equal(fs.existsSync(fixture.file), true);
});

test("a first user record beyond the import limit can be retried later", function (t) {
  var fixture = project(t);
  var fd = fs.openSync(fixture.file, "w");
  try {
    var records = Buffer.from("\n" + greeting + reply);
    fs.writeSync(fd, records, 0, records.length, 32 * 1024 * 1024);
  } finally {
    fs.closeSync(fd);
  }
  assert.equal(fixture.load(), undefined);
  assert.equal(fs.existsSync(fixture.file), true);
  fs.writeFileSync(fixture.file, greeting + reply);
  assert.equal(fixture.load().title, "hi");
});

test("daemon cleanup removes only a complete warmup and keeps uncertain source files", function (t) {
  var home = fs.mkdtempSync(path.join(testHome, "clay-daemon-warmup-"));
  t.after(function () { fs.rmSync(home, { recursive: true, force: true }); });
  var dir = path.join(home, ".claude", "projects", "fixture");
  fs.mkdirSync(dir, { recursive: true });
  var old = new Date(Date.now() - 120000);
  function write(name, transcript) {
    var file = path.join(dir, name + ".jsonl");
    fs.writeFileSync(file, transcript);
    fs.utimesSync(file, old, old);
    return file;
  }
  var probe = write("probe", greeting);
  var partial = write("partial", greeting + reply.slice(0, -5));
  var titled = write("titled", greeting + '{"type":"custom-title","customTitle":"Saved greeting"}\n');
  require("../lib/yoke/claude-maintenance").cleanup(home);
  assert.equal(fs.existsSync(probe), false);
  assert.equal(fs.existsSync(partial), true);
  assert.equal(fs.existsSync(titled), true);
});
