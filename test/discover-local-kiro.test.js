var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var kiro = require("../lib/yoke/discover-local-kiro");

function sandbox(t) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-kiro-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var home = path.join(root, "home");
  var cwd = path.join(root, "project");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  return { root: root, home: home, cwd: cwd, bucket: path.join(home, ".kiro", "sessions", kiro.bucketFor(cwd)) };
}

var n = 0;
function uuid() {
  n++;
  var hex = ("00000000" + n.toString(16)).slice(-8);
  return hex + "-0000-4000-8000-000000000000";
}

function writeSession(box, meta, messages) {
  var id = meta.id || "sess_" + uuid();
  var dir = path.join(box.bucket, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify(Object.assign({
    schemaVersion: "1.0.0", id: id, title: "New Session", agentMode: "vibe",
    workspacePaths: [box.cwd], createdAt: "2026-12-01T00:00:00.000Z", lastModifiedAt: "2026-12-02T00:00:00.000Z",
  }, meta, { id: id })));
  if (messages !== null) {
    fs.writeFileSync(path.join(dir, "messages.jsonl"), (messages || [
      { id: "m1", timestamp: "2026-12-01T00:00:01.000Z", payload: { type: "user", content: "Fix the login bug", source: "chat" } },
      { id: "m2", timestamp: "2026-12-01T00:00:02.000Z", payload: { type: "assistant", content: "Thinking", operationType: "Reasoning" } },
      { id: "m3", timestamp: "2026-12-01T00:00:03.000Z", payload: { type: "assistant", content: "I found it.", operationType: "Say" } },
      { id: "m4", timestamp: "2026-12-01T00:00:04.000Z", payload: { type: "tool_call", toolCallId: "t", toolName: "read", args: {}, status: "completed" } },
    ]).map(JSON.stringify).join("\n") + "\n");
  }
  return id;
}

test("Kiro lists genuine sessions in the exact directory with a small preview", async function (t) {
  var box = sandbox(t);
  var named = writeSession(box, { title: "Login fix", lastModifiedAt: "2026-12-03T00:00:00.000Z" });
  var untitled = writeSession(box, {});
  var result = await kiro.listSessions({ cwd: box.cwd, home: box.home, env: {} });
  assert.deepEqual(result.map(function (s) { return s.id; }), [named, untitled]);
  assert.equal(result[0].title, "Login fix");
  assert.equal(result[1].title, "Fix the login bug");
  assert.equal(result[0].createdAt, Date.parse("2026-12-01T00:00:00.000Z"));
  assert.equal(result[0].lastActivity, Date.parse("2026-12-03T00:00:00.000Z"));
  assert.deepEqual(result[0].history, [
    { type: "user_message", text: "Fix the login bug" },
    { type: "delta", text: "I found it." },
  ]);
});

test("Kiro skips subagents, forks, other directories, known, deleted and empty sessions", async function (t) {
  var box = sandbox(t);
  var keep = writeSession(box, {});
  writeSession(box, { createdReason: "subagent" });
  writeSession(box, { createdReason: "tangent" });
  writeSession(box, { parentSessionId: "sess_parent" });
  writeSession(box, { workspacePaths: [box.cwd + "/nested"] });
  writeSession(box, { workspacePaths: [box.cwd, box.root] });
  writeSession(box, { executionTarget: { kind: "cloud-sandbox" } });
  writeSession(box, {}, null);
  writeSession(box, {}, [{ id: "h", timestamp: "x", payload: { type: "user", content: "hook", source: "hook" } }]);
  var known = writeSession(box, {});
  var deleted = writeSession(box, {});
  var result = await kiro.listSessions({
    cwd: box.cwd + "/", home: box.home, env: {}, known: new Set([known]), deleted: new Set([deleted]),
  });
  assert.deepEqual(result.map(function (s) { return s.id; }), [keep]);
});

test("Kiro rejects symlinks, malformed metadata and mismatched ids", async function (t) {
  var box = sandbox(t);
  var keep = writeSession(box, {});
  var outside = path.join(box.root, "outside", "sess_" + uuid());
  fs.mkdirSync(outside, { recursive: true });
  fs.symlinkSync(outside, path.join(box.bucket, "sess_" + uuid()));
  var linkedMeta = writeSession(box, {});
  fs.rmSync(path.join(box.bucket, linkedMeta, "session.json"));
  fs.writeFileSync(path.join(outside, "session.json"), "{}");
  fs.symlinkSync(path.join(outside, "session.json"), path.join(box.bucket, linkedMeta, "session.json"));
  var broken = writeSession(box, {});
  fs.writeFileSync(path.join(box.bucket, broken, "session.json"), "{not json");
  var wrongId = writeSession(box, {});
  var meta = JSON.parse(fs.readFileSync(path.join(box.bucket, wrongId, "session.json"), "utf8"));
  meta.id = "sess_other";
  fs.writeFileSync(path.join(box.bucket, wrongId, "session.json"), JSON.stringify(meta));
  fs.mkdirSync(path.join(box.bucket, "not-a-session"));
  var result = await kiro.listSessions({ cwd: box.cwd, home: box.home, env: {} });
  assert.deepEqual(result.map(function (s) { return s.id; }), [keep]);
});

test("Kiro refuses a linked session root, KIRO_HOME relocation, relative paths and cancellation", async function (t) {
  var box = sandbox(t);
  writeSession(box, {});
  assert.equal((await kiro.listSessions({ cwd: box.cwd, home: box.home, env: { KIRO_HOME: box.home } })).length, 0);
  assert.equal((await kiro.listSessions({ cwd: "project", home: box.home, env: {} })).length, 0);
  assert.equal((await kiro.listSessions({ cwd: box.cwd, home: "home", env: {} })).length, 0);
  var controller = new AbortController();
  controller.abort();
  await assert.rejects(kiro.listSessions({ cwd: box.cwd, home: box.home, env: {}, signal: controller.signal }), { name: "AbortError" });
  var linkedHome = path.join(box.root, "linked-home");
  fs.mkdirSync(linkedHome);
  fs.symlinkSync(path.join(box.home, ".kiro"), path.join(linkedHome, ".kiro"));
  assert.equal((await kiro.listSessions({ cwd: box.cwd, home: linkedHome, env: {} })).length, 0);
});
