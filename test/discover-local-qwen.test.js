var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var qwen = require("../lib/yoke/discover-local-qwen");

var n = 0;
function uuid() {
  n++;
  return ("00000000" + n.toString(16)).slice(-8) + "-1111-4111-8111-111111111111";
}

function sandbox(t) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-qwen-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var home = path.join(root, "home");
  var cwd = path.join(root, "my project");
  fs.mkdirSync(cwd, { recursive: true });
  var chats = path.join(home, ".qwen", "projects", qwen.sanitizeCwd(cwd), "chats");
  fs.mkdirSync(chats, { recursive: true });
  return { root: root, home: home, cwd: cwd, chats: chats };
}

function record(id, cwd, type, extra) {
  return Object.assign({ uuid: uuid(), parentUuid: null, sessionId: id, timestamp: "2026-12-01T00:00:00.000Z", type: type, cwd: cwd, version: "0.30.3" }, extra || {});
}

function writeSession(box, records, id) {
  id = id || uuid();
  var lines = typeof records === "function" ? records(id) : records;
  fs.writeFileSync(path.join(box.chats, id + ".jsonl"), lines.map(function (r) { return typeof r === "string" ? r : JSON.stringify(r); }).join("\n") + "\n");
  return id;
}

function conversation(box, extra) {
  return function (id) {
    return [
      record(id, box.cwd, "system", { subtype: "permission_context_snapshot", systemPayload: {} }),
      record(id, box.cwd, "user", { message: { role: "user", parts: [{ text: "Add tests" }] } }),
      record(id, box.cwd, "assistant", { timestamp: "2026-12-01T00:01:00.000Z", message: { role: "model", parts: [{ text: "hidden", thought: true }, { text: "Done." }, { functionCall: { name: "x" } }] } }),
      record(id, box.cwd, "tool_result", { timestamp: "2026-12-01T00:02:00.000Z" }),
    ].concat(extra ? extra(id) : []);
  };
}

test("Qwen lists exact-directory sessions with titles and a preview", async function (t) {
  var box = sandbox(t);
  var titled = writeSession(box, conversation(box, function (id) {
    return [
      record(id, box.cwd, "system", { subtype: "custom_title", timestamp: "2026-12-02T00:00:00.000Z", systemPayload: { customTitle: "Old", titleSource: "auto" } }),
      record(id, box.cwd, "system", { subtype: "custom_title", timestamp: "2026-12-03T00:00:00.000Z", systemPayload: { customTitle: "Test plan", titleSource: "manual" } }),
    ];
  }));
  var sidecar = writeSession(box, conversation(box));
  fs.writeFileSync(path.join(box.chats, sidecar + ".title.json"), JSON.stringify({ version: 1, displayName: "From sidecar", source: "auto" }));
  var plain = writeSession(box, conversation(box));
  var result = await qwen.listSessions({ cwd: box.cwd, home: box.home, env: {} });
  assert.equal(result[0].id, titled);
  assert.equal(result[0].title, "Test plan");
  assert.equal(result[0].createdAt, Date.parse("2026-12-01T00:00:00.000Z"));
  assert.equal(result[0].lastActivity, Date.parse("2026-12-03T00:00:00.000Z"));
  assert.deepEqual(result[0].history, [{ type: "user_message", text: "Add tests" }, { type: "delta", text: "Done." }]);
  var byId = {};
  result.forEach(function (s) { byId[s.id] = s.title; });
  assert.equal(byId[sidecar], "From sidecar");
  assert.equal(byId[plain], "Add tests");
});

test("Qwen skips subagents, daemon and sub-sessions, other directories and excluded ids", async function (t) {
  var box = sandbox(t);
  var keep = writeSession(box, conversation(box));
  writeSession(box, conversation(box, function (id) { return [record(id, box.cwd, "user", { isSidechain: true })]; }));
  writeSession(box, function (id) { return [record(id, box.cwd, "system", { subtype: "session_source", systemPayload: { sourceType: "scheduled_task" } })].concat(conversation(box)(id)); });
  writeSession(box, function (id) { return [record(id, box.cwd, "system", { subtype: "parent_session", systemPayload: { parentSessionId: "p" } })].concat(conversation(box)(id)); });
  writeSession(box, function (id) { return [record(id, box.cwd, "system", { subtype: "managed_session_header_v1" })].concat(conversation(box)(id)); });
  writeSession(box, function (id) { return conversation({ cwd: box.cwd + "-other" })(id); });
  writeSession(box, function (id) { return [record(id, box.cwd, "user", { subtype: "slash_command", message: { role: "user", parts: [{ text: "/init" }] } })]; });
  writeSession(box, function (id) { return conversation(box)("different-id"); });
  var known = writeSession(box, conversation(box));
  var deleted = writeSession(box, conversation(box));
  fs.mkdirSync(path.join(box.chats, "archive"));
  fs.writeFileSync(path.join(box.chats, "archive", uuid() + ".jsonl"), JSON.stringify(record("x", box.cwd, "user")) + "\n");
  var result = await qwen.listSessions({ cwd: box.cwd, home: box.home, env: {}, known: new Set([known]), deleted: new Set([deleted]) });
  assert.deepEqual(result.map(function (s) { return s.id; }), [keep]);
});

test("Qwen honours QWEN_HOME and QWEN_RUNTIME_DIR and rejects links and malformed files", async function (t) {
  var box = sandbox(t);
  var custom = path.join(box.root, "custom");
  var chats = path.join(custom, "projects", qwen.sanitizeCwd(box.cwd), "chats");
  fs.mkdirSync(chats, { recursive: true });
  var id = uuid();
  fs.writeFileSync(path.join(chats, id + ".jsonl"), conversation(box)(id).map(JSON.stringify).join("\n"));
  assert.deepEqual((await qwen.listSessions({ cwd: box.cwd, home: box.home, env: { QWEN_HOME: custom } })).map(function (s) { return s.id; }), [id]);
  assert.deepEqual((await qwen.listSessions({ cwd: box.cwd, home: box.home, env: { QWEN_RUNTIME_DIR: custom, QWEN_HOME: "/nowhere" } })).map(function (s) { return s.id; }), [id]);
  assert.equal((await qwen.listSessions({ cwd: box.cwd, home: box.home, env: { QWEN_HOME: "relative" } })).length, 0);
  var linked = uuid();
  fs.symlinkSync(path.join(chats, id + ".jsonl"), path.join(box.chats, linked + ".jsonl"));
  writeSession(box, ["{broken", "also broken"]);
  writeSession(box, []);
  assert.equal((await qwen.listSessions({ cwd: box.cwd, home: box.home, env: {} })).length, 0);
});
