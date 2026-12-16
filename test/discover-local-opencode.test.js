var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var opencode = require("../lib/yoke/discover-local-opencode");

var sqlite = null;
try { sqlite = require("node:sqlite"); } catch (error) {}
var skip = sqlite ? false : "node:sqlite is unavailable";

function sandbox(t) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-opencode-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var home = path.join(root, "home");
  var cwd = path.join(root, "project");
  var data = path.join(home, ".local", "share", "opencode");
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(cwd);
  return { root: root, home: home, cwd: cwd, data: data };
}

function v2(file) {
  var db = new sqlite.DatabaseSync(file);
  db.exec("CREATE TABLE session_v2 (id text PRIMARY KEY, project_id text, parent_id text, fork_session_id text, directory text NOT NULL, title text, " +
    "time_created integer NOT NULL, time_updated integer NOT NULL, time_archived integer);" +
    "CREATE TABLE session_message (id text PRIMARY KEY, session_id text NOT NULL, type text NOT NULL, seq integer NOT NULL, time_created integer, data text NOT NULL);" +
    "CREATE TABLE session_part (message_id text, session_id text, ordinal integer, type text, data text NOT NULL, PRIMARY KEY (message_id, ordinal));");
  return db;
}

function addV2(db, id, directory, extra, messages) {
  extra = extra || {};
  db.prepare("INSERT INTO session_v2 (id, project_id, parent_id, directory, title, time_created, time_updated, time_archived) VALUES (?, 'p', ?, ?, ?, ?, ?, ?)")
    .run(id, extra.parent || null, directory, extra.title === undefined ? null : extra.title, extra.created || 1000, extra.updated || 2000, extra.archived || null);
  (messages || [
    { type: "user", data: { text: "Refactor auth" } },
    { type: "assistant", data: { time: { completed: 3 }, content: [{ type: "text", text: "Inline answer" }] } },
    { type: "assistant", data: { time: {} }, parts: ["unfinished"] },
  ]).forEach(function (m, i) {
    var mid = id + "-m" + i;
    db.prepare("INSERT INTO session_message (id, session_id, type, seq, data) VALUES (?, ?, ?, ?, ?)").run(mid, id, m.type, i, JSON.stringify(m.data));
    (m.parts || []).forEach(function (text, j) {
      db.prepare("INSERT INTO session_part (message_id, session_id, ordinal, type, data) VALUES (?, ?, ?, 'text', ?)").run(mid, id, j, JSON.stringify({ text: text }));
    });
  });
}

test("OpenCode V2 lists exact-directory top-level sessions with previews", { skip: skip }, async function (t) {
  var box = sandbox(t);
  var db = v2(path.join(box.data, "opencode.db"));
  addV2(db, "ses_aaaaaaaaaaaa1", box.cwd, { title: "Auth refactor", updated: 5000 });
  addV2(db, "ses_aaaaaaaaaaaa2", box.cwd, { title: "New session - 2026-12-01T00:00:00.000Z" }, [
    { type: "user", data: { text: "Second task" } },
    { type: "assistant", data: { time: { completed: 1 } }, parts: ["Part ", "text"] },
  ]);
  addV2(db, "ses_aaaaaaaaaaaa3", box.cwd, { parent: "ses_aaaaaaaaaaaa1" });
  addV2(db, "ses_aaaaaaaaaaaa4", box.cwd, { archived: 9 });
  addV2(db, "ses_aaaaaaaaaaaa5", box.cwd + "/sub");
  addV2(db, "ses_aaaaaaaaaaaa6", box.cwd, {}, [{ type: "synthetic", data: { text: "x" } }]);
  addV2(db, "ses_aaaaaaaaaaaa7", box.cwd);
  addV2(db, "ses_aaaaaaaaaaaa8", box.cwd);
  db.close();
  var result = await opencode.listSessions({ cwd: box.cwd, home: box.home, env: {},
    known: new Set(["ses_aaaaaaaaaaaa7"]), deleted: new Set(["ses_aaaaaaaaaaaa8"]) });
  assert.deepEqual(result.map(function (s) { return s.id; }), ["ses_aaaaaaaaaaaa1", "ses_aaaaaaaaaaaa2"]);
  assert.equal(result[0].title, "Auth refactor");
  assert.equal(result[0].createdAt, 1000);
  assert.equal(result[0].lastActivity, 5000);
  assert.deepEqual(result[0].history, [{ type: "user_message", text: "Refactor auth" }, { type: "delta", text: "Inline answer" }]);
  assert.equal(result[1].title, "Second task");
  assert.deepEqual(result[1].history[1], { type: "delta", text: "Part text" });
});

test("OpenCode reads V1 rows not migrated to V2 and honours OPENCODE_DB and XDG_DATA_HOME", { skip: skip }, async function (t) {
  var box = sandbox(t);
  var xdg = path.join(box.root, "xdg");
  fs.mkdirSync(path.join(xdg, "opencode"), { recursive: true });
  var db = v2(path.join(xdg, "opencode", "custom.db"));
  db.exec("CREATE TABLE session (id text PRIMARY KEY, parent_id text, directory text NOT NULL, title text NOT NULL, time_created integer, time_updated integer, time_archived integer);" +
    "CREATE TABLE message (id text PRIMARY KEY, session_id text, time_created integer, data text NOT NULL);" +
    "CREATE TABLE part (id text PRIMARY KEY, message_id text, session_id text, data text NOT NULL);");
  addV2(db, "ses_bbbbbbbbbbbb1", box.cwd, { title: "Migrated" });
  [["ses_bbbbbbbbbbbb1", "Migrated V1"], ["ses_bbbbbbbbbbbb2", "Child session - 2026-12-01T00:00:00.000Z"]].forEach(function (row) {
    db.prepare("INSERT INTO session VALUES (?, NULL, ?, ?, 10, 20, NULL)").run(row[0], box.cwd, row[1]);
  });
  db.prepare("INSERT INTO message VALUES ('msg_1', 'ses_bbbbbbbbbbbb2', 1, ?)").run(JSON.stringify({ role: "user" }));
  db.prepare("INSERT INTO part VALUES ('prt_1', 'msg_1', 'ses_bbbbbbbbbbbb2', ?)").run(JSON.stringify({ type: "text", text: "Synthetic", synthetic: true }));
  db.prepare("INSERT INTO part VALUES ('prt_2', 'msg_1', 'ses_bbbbbbbbbbbb2', ?)").run(JSON.stringify({ type: "text", text: "Old prompt" }));
  db.close();
  var result = await opencode.listSessions({ cwd: box.cwd, home: box.home, env: { XDG_DATA_HOME: xdg, OPENCODE_DB: "custom.db" } });
  assert.deepEqual(result.map(function (s) { return [s.id, s.title]; }), [["ses_bbbbbbbbbbbb1", "Migrated"], ["ses_bbbbbbbbbbbb2", "Old prompt"]]);
  assert.deepEqual(result[1].history, [{ type: "user_message", text: "Old prompt" }]);
  assert.equal((await opencode.listSessions({ cwd: box.cwd, home: box.home, env: { OPENCODE_DB: ":memory:" } })).length, 0);
});

test("OpenCode falls back to legacy JSON storage and rejects links and malformed files", async function (t) {
  var box = sandbox(t);
  var storage = path.join(box.data, "storage");
  function json(rel, value) {
    fs.mkdirSync(path.dirname(path.join(storage, rel)), { recursive: true });
    fs.writeFileSync(path.join(storage, rel), typeof value === "string" ? value : JSON.stringify(value));
  }
  function session(id, extra) {
    json("session/proj/" + id + ".json", Object.assign({ id: id, directory: box.cwd, title: "Legacy", time: { created: 100, updated: 200 } }, extra));
    json("message/" + id + "/msg_001.json", { id: "msg_001", role: "user" });
    json("part/msg_001/prt_001.json", { type: "text", text: "Legacy prompt" });
  }
  session("ses_cccccccccccc1");
  session("ses_cccccccccccc2", { parentID: "ses_cccccccccccc1" });
  session("ses_cccccccccccc3", { directory: "relative/dir" });
  session("ses_cccccccccccc4", { id: "ses_mismatch0000" });
  json("session/proj/ses_cccccccccccc5.json", "{broken");
  fs.symlinkSync(path.join(storage, "session/proj/ses_cccccccccccc1.json"), path.join(storage, "session/proj/ses_cccccccccccc6.json"));
  var result = await opencode.listSessions({ cwd: box.cwd, home: box.home, env: {} });
  assert.deepEqual(result.map(function (s) { return s.id; }), ["ses_cccccccccccc1"]);
  assert.deepEqual(result[0], { id: "ses_cccccccccccc1", title: "Legacy", createdAt: 100, lastActivity: 200,
    history: [{ type: "user_message", text: "Legacy prompt" }] });
  var controller = new AbortController();
  controller.abort();
  await assert.rejects(opencode.listSessions({ cwd: box.cwd, home: box.home, env: {}, signal: controller.signal }), { name: "AbortError" });
});
