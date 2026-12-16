var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var url = require("node:url");
var antigravity = require("../lib/yoke/discover-local-antigravity");
var map = require("../lib/yoke/discover-local");

var sqlite = null;
try { sqlite = require("node:sqlite"); } catch (error) {}
var skip = sqlite ? false : "node:sqlite is unavailable";

// Mirrors the conversation_summaries schema written by agy.
var SCHEMA = "CREATE TABLE `conversation_summaries` (`conversation_id` text,`title` text NOT NULL DEFAULT \"\",`preview` text NOT NULL DEFAULT \"\"," +
  "`step_count` integer NOT NULL DEFAULT 0,`last_modified_time` datetime NOT NULL,`workspace_uris` text NOT NULL,`status` text NOT NULL DEFAULT \"\"," +
  "`source` text NOT NULL DEFAULT \"\",`project_id` text NOT NULL DEFAULT \"\",`agent_name` text NOT NULL DEFAULT \"\",`parent_conversation_id` text NOT NULL DEFAULT \"\"," +
  "`nesting_depth` integer NOT NULL DEFAULT 0,`battle_id` text NOT NULL DEFAULT \"\",`winning_conversation_id` text NOT NULL DEFAULT \"\"," +
  "`not_fully_idle` numeric NOT NULL DEFAULT false,`killed` numeric NOT NULL DEFAULT false,`last_user_input_time` datetime NOT NULL," +
  "`last_user_input_step_index` integer NOT NULL DEFAULT -1,`app_data_dir` text NOT NULL DEFAULT \"\",`raw_summary` blob,`group_id` text NOT NULL DEFAULT \"\"," +
  "PRIMARY KEY (`conversation_id`))";

var n = 0;
function uuid() { n++; return ("00000000" + n.toString(16)).slice(-8) + "-2222-4222-8222-222222222222"; }

function sandbox(t) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-agy-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var home = path.join(root, "home");
  var cwd = path.join(root, "my app");
  var app = path.join(home, ".gemini", "antigravity-cli");
  fs.mkdirSync(app, { recursive: true });
  fs.mkdirSync(cwd);
  var db = new sqlite.DatabaseSync(path.join(app, "conversation_summaries.db"));
  db.exec(SCHEMA);
  return { root: root, home: home, cwd: cwd, app: app, db: db };
}

function add(box, row) {
  var id = row.id || uuid();
  box.db.prepare("INSERT INTO conversation_summaries (conversation_id, title, preview, last_modified_time, workspace_uris, parent_conversation_id, " +
    "nesting_depth, battle_id, app_data_dir, last_user_input_time) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, row.title === undefined ? "Fix build" : row.title, row.preview || "", row.modified || "2026-12-02 10:00:00.123456+13:00",
      row.workspace === undefined ? JSON.stringify([url.pathToFileURL(box.cwd).href]) : row.workspace, row.parent || "", row.depth || 0,
      row.battle || "", row.app === undefined ? "" : row.app, row.input || "2026-12-01 09:00:00+13:00");
  return id;
}

test("Antigravity lists top-level conversations for the exact workspace", { skip: skip }, async function (t) {
  var box = sandbox(t);
  var first = add(box, {});
  var plain = add(box, { workspace: box.cwd, title: "", preview: "Preview title", modified: "2026-12-03T00:00:00Z", input: "2026-11-30T00:00:00Z", app: box.app });
  add(box, { parent: first });
  add(box, { depth: 1 });
  add(box, { battle: "b1" });
  add(box, { app: "/elsewhere/app" });
  add(box, { workspace: JSON.stringify([box.cwd, box.root]) });
  add(box, { workspace: box.cwd + "/nested" });
  add(box, { workspace: "relative/path" });
  add(box, { modified: "not a time" });
  add(box, { title: "", preview: "" });
  add(box, { id: "not-a-uuid" });
  var known = add(box, {});
  box.db.close();
  var result = await antigravity.listSessions({ cwd: box.cwd, home: box.home, env: {}, known: new Set([known]) });
  assert.deepEqual(result, [
    { id: plain, title: "Preview title", createdAt: Date.parse("2026-11-30T00:00:00Z"), lastActivity: Date.parse("2026-12-03T00:00:00Z") },
    { id: first, title: "Fix build", createdAt: Date.parse("2026-12-01T09:00:00+13:00"), lastActivity: Date.parse("2026-12-02T10:00:00.123+13:00") },
  ]);
  assert.equal((await antigravity.listSessions({ cwd: box.cwd, home: box.home, env: { JETSKI_APP_DATA_DIR: box.app } })).length, 0);
});

test("Antigravity tolerates a missing, foreign or linked database", { skip: skip }, async function (t) {
  var box = sandbox(t);
  add(box, {});
  box.db.close();
  var linkedHome = path.join(box.root, "linked");
  fs.mkdirSync(path.join(linkedHome, ".gemini"), { recursive: true });
  fs.symlinkSync(box.app, path.join(linkedHome, ".gemini", "antigravity-cli"));
  assert.equal((await antigravity.listSessions({ cwd: box.cwd, home: linkedHome, env: {} })).length, 0);
  fs.renameSync(path.join(box.app, "conversation_summaries.db"), path.join(box.root, "real.db"));
  fs.symlinkSync(path.join(box.root, "real.db"), path.join(box.app, "conversation_summaries.db"));
  assert.equal((await antigravity.listSessions({ cwd: box.cwd, home: box.home, env: {} })).length, 0);
  fs.rmSync(path.join(box.app, "conversation_summaries.db"));
  var other = new sqlite.DatabaseSync(path.join(box.app, "conversation_summaries.db"));
  other.exec("CREATE TABLE conversation_summaries (conversation_id text)");
  other.close();
  assert.equal((await antigravity.listSessions({ cwd: box.cwd, home: box.home, env: {} })).length, 0);
});

test("Antigravity parsing accepts only unambiguous workspace and time forms", function () {
  assert.equal(antigravity.workspaceOf('["file:///tmp/a%20b"]'), "/tmp/a b");
  assert.equal(antigravity.workspaceOf("/tmp/a/"), "/tmp/a");
  assert.equal(antigravity.workspaceOf('["/tmp/a","/tmp/b"]'), null);
  assert.equal(antigravity.workspaceOf("[broken"), null);
  assert.equal(antigravity.timeOf("2026-12-01 00:00:00Z"), Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(antigravity.timeOf("2026-12-01 00:00:00.5-0500"), Date.parse("2026-12-01T05:00:00.5Z"));
  assert.equal(antigravity.timeOf(1764547200), 1764547200000);
  assert.equal(antigravity.timeOf("2026-12-01 00:00:00 +0000 UTC m=+1.0"), null);
});

test("the discovery map exposes only implemented providers", function () {
  assert.deepEqual(Object.keys(map).sort(), ["antigravity", "grok", "junie", "kimi", "kiro", "opencode", "qwen"]);
  Object.keys(map).forEach(function (vendor) { assert.equal(typeof map[vendor].listSessions, "function"); });
});
