var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var junie = require("../lib/yoke/discover-local-junie");

function sandbox(t) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-junie-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var home = path.join(root, "home");
  var cwd = path.join(root, "project");
  var sessions = path.join(home, ".junie", "sessions");
  fs.mkdirSync(sessions, { recursive: true });
  fs.mkdirSync(cwd);
  return { root: root, home: home, cwd: cwd, sessions: sessions, index: [] };
}

var n = 0;
function addSession(box, summary, events) {
  n++;
  var id = summary.sessionId || "session-261201-1000" + (n < 10 ? "0" + n : n) + "-a" + n.toString(36) + "z";
  box.index.push(Object.assign({ sessionId: id, createdAt: 1000 + n, updatedAt: 5000 + n, projectDir: box.cwd, status: "Done" }, summary, { sessionId: id }));
  if (events !== null) {
    fs.mkdirSync(path.join(box.sessions, id), { recursive: true });
    fs.writeFileSync(path.join(box.sessions, id, "events.jsonl"), (events || [
      { kind: "SessionModeSetEvent", mode: "code", timestampMs: 1 },
      { kind: "UserPromptEvent", requestId: "r1", prompt: "raw prompt", presentablePrompt: "Fix the flaky test", channel: "Cli", timestampMs: 2 },
      { kind: "UserPromptEvent", requestId: "r2", prompt: "And document it", timestampMs: 3 },
    ]).map(JSON.stringify).join("\n") + "\n");
  }
  return id;
}

function flush(box) {
  fs.writeFileSync(path.join(box.sessions, "index.jsonl"), box.index.map(JSON.stringify).join("\n") + "\n");
}

test("Junie lists indexed sessions for the exact project with titles and prompt previews", async function (t) {
  var box = sandbox(t);
  var named = addSession(box, { taskName: "Flaky test", updatedAt: 9000 });
  var retitled = addSession(box, {}, [
    { kind: "UserPromptEvent", prompt: "Start here", timestampMs: 1 },
    { kind: "SessionTitleSetEvent", name: "Old title", timestampMs: 2 },
    { kind: "SessionTitleSetEvent", name: "Better title", timestampMs: 3 },
  ]);
  var plain = addSession(box, {});
  flush(box);
  var result = await junie.listSessions({ cwd: box.cwd, home: box.home, env: {} });
  assert.deepEqual(result.map(function (s) { return [s.id, s.title]; }), [
    [named, "Flaky test"], [plain, "Fix the flaky test"], [retitled, "Better title"],
  ]);
  assert.equal(result[0].createdAt, 1001);
  assert.equal(result[0].lastActivity, 9000);
  assert.deepEqual(result[1].history, [
    { type: "user_message", text: "Fix the flaky test" }, { type: "user_message", text: "And document it" },
  ]);
});

test("Junie skips other projects, non-CLI channels, missing events, excluded and unsafe ids", async function (t) {
  var box = sandbox(t);
  var keep = addSession(box, {});
  addSession(box, { projectDir: box.cwd + "/nested" });
  addSession(box, { projectDir: "project" });
  addSession(box, {}, [{ kind: "UserPromptEvent", prompt: "From Slack", channel: "Slack" }]);
  addSession(box, {}, null);
  addSession(box, {}, [{ kind: "SessionModeSetEvent" }]);
  addSession(box, { createdAt: "yesterday" });
  addSession(box, { sessionId: "../escape" });
  var known = addSession(box, {});
  var deleted = addSession(box, {});
  flush(box);
  fs.appendFileSync(path.join(box.sessions, "index.jsonl"), "{not json\n");
  var result = await junie.listSessions({ cwd: box.cwd + "/", home: box.home, env: {}, known: new Set([known]), deleted: new Set([deleted]) });
  assert.deepEqual(result.map(function (s) { return s.id; }), [keep]);
});

test("Junie honours absolute JUNIE_HOME, the latest index entry, and refuses links", async function (t) {
  var box = sandbox(t);
  var id = addSession(box, { taskName: "First" });
  box.index.push(Object.assign({}, box.index[0], { taskName: "Second", updatedAt: 7777 }));
  flush(box);
  var custom = path.join(box.root, "custom");
  fs.cpSync(path.join(box.home, ".junie"), custom, { recursive: true });
  var result = await junie.listSessions({ cwd: box.cwd, home: path.join(box.root, "nobody"), env: { JUNIE_HOME: custom } });
  assert.deepEqual(result.map(function (s) { return [s.id, s.title, s.lastActivity]; }), [[id, "Second", 7777]]);
  assert.equal((await junie.listSessions({ cwd: box.cwd, home: box.home, env: { JUNIE_HOME: "relative" } })).length, 0);
  fs.renameSync(path.join(box.sessions, id), path.join(box.root, "moved"));
  fs.symlinkSync(path.join(box.root, "moved"), path.join(box.sessions, id));
  assert.equal((await junie.listSessions({ cwd: box.cwd, home: box.home, env: {} })).length, 0);
  var controller = new AbortController();
  controller.abort();
  await assert.rejects(junie.listSessions({ cwd: box.cwd, home: box.home, env: {}, signal: controller.signal }), { name: "AbortError" });
});
