var assert = require("node:assert/strict");
var crypto = require("node:crypto");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var test = require("node:test");
var kimi = require("../lib/yoke/discover-local-kimi");

var CREATED = 1796083200000;
var UPDATED = CREATED + 1000;

function fixture(t) {
  var root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "clay-discover-kimi-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var home = path.join(root, "home");
  var cwd = path.join(root, "Project Notes");
  var env = {};
  fs.mkdirSync(cwd);
  var hash = crypto.createHash("sha256").update(cwd).digest("hex").substring(0, 12);
  var group = "wd_project-notes_" + hash;
  var bucket = path.join(home, ".kimi-code", "sessions", group);
  return { root: root, home: home, cwd: cwd, env: env, bucket: bucket, group: group };
}

function writeState(box, patch) {
  var id = "session_" + crypto.randomUUID();
  var dir = path.join(box.bucket, id);
  fs.mkdirSync(dir, { recursive: true });
  var file = path.join(dir, "state.json");
  var state = Object.assign({
    version: 2, id: id, clientKind: "cli", visibility: ["cli"], cwd: box.cwd,
    createdAt: CREATED, updatedAt: UPDATED, archived: false, lastPrompt: "Fix the login bug",
  }, patch);
  fs.writeFileSync(file, JSON.stringify(state));
  return { id: id, dir: dir, file: file, state: state };
}

test("Kimi lists CLI metadata in the exact workspace without reading session history", async function (t) {
  var box = fixture(t);
  var plain = writeState(box, { title: "New Session" });
  var named = writeState(box, { title: "Login fix", updatedAt: UPDATED + 1000, environmentId: "local", environmentCwd: box.cwd });
  var wire = path.join(named.dir, "agents", "main");
  fs.mkdirSync(wire, { recursive: true });
  fs.writeFileSync(path.join(wire, "wire.jsonl"), '{"type":"tool","content":"never include this"}\n');

  var result = await kimi.listSessions(Object.assign({}, box, { cwd: box.cwd + "/" }));
  assert.deepEqual(result, [
    { id: named.id, title: "Login fix", createdAt: CREATED, lastActivity: UPDATED + 1000 },
    { id: plain.id, title: "Fix the login bug", createdAt: CREATED, lastActivity: UPDATED },
  ]);
});

test("Kimi skips ambiguous, foreign, child, forked, imported and already tracked sessions", async function (t) {
  var box = fixture(t);
  var keep = writeState(box);
  var known = writeState(box);
  var deleted = writeState(box);
  [
    { clientKind: "acp" },
    { clientKind: "cli/web" },
    { clientKind: undefined },
    { cwd: path.join(box.cwd, "child") },
    { cwd: path.join(box.root, "Project Notes Extra") },
    { environmentCwd: box.home },
    { environmentId: "remote" },
    { custom: { parent_session_id: keep.id } },
    { custom: { child_session_kind: "child" } },
    { custom: { imported_from: "codex" } },
    { forkedFrom: keep.id },
    { archived: true },
    { id: "session_different" },
    { createdAt: "invalid" },
    { updatedAt: CREATED - 1 },
    { lastPrompt: " " },
  ].forEach(function (patch) { writeState(box, patch); });

  var result = await kimi.listSessions(Object.assign(box, {
    known: new Set([known.id]), deleted: new Set([deleted.id]),
  }));
  assert.deepEqual(result.map(function (row) { return row.id; }), [keep.id]);
});

test("Kimi retries incomplete metadata and refuses symlinks and oversized files", async function (t) {
  var box = fixture(t);
  var late = writeState(box);
  fs.writeFileSync(late.file, "{");
  writeState(box, { snapshot: { payload: "x".repeat(300 * 1024) } });
  var linked = writeState(box);
  var outside = path.join(box.root, "outside");
  fs.renameSync(linked.file, outside);
  fs.symlinkSync(outside, linked.file);
  var moved = writeState(box);
  var movedDir = path.join(box.root, "moved");
  fs.renameSync(moved.dir, movedDir);
  fs.symlinkSync(movedDir, moved.dir);

  assert.deepEqual(await kimi.listSessions(box), []);
  fs.writeFileSync(late.file, JSON.stringify(late.state));
  assert.deepEqual((await kimi.listSessions(box)).map(function (row) { return row.id; }), [late.id]);
});

test("Kimi handles an absolute data directory override and cancellation", async function (t) {
  var box = fixture(t);
  var relocated = path.join(box.root, "relocated");
  var created = writeState(Object.assign({}, box, { bucket: path.join(relocated, "sessions", box.group) }));
  var link = path.join(box.root, "linked");
  fs.symlinkSync(relocated, link);
  assert.deepEqual(await kimi.listSessions(box), []);
  assert.deepEqual(await kimi.listSessions(Object.assign({}, box, { env: { KIMI_CODE_HOME: "relative" } })), []);
  assert.deepEqual(await kimi.listSessions(Object.assign({}, box, { env: { KIMI_CODE_HOME: link } })), []);
  assert.deepEqual((await kimi.listSessions(Object.assign({}, box, {
    env: { KIMI_CODE_HOME: relocated },
  }))).map(function (row) { return row.id; }), [created.id]);

  var controller = new AbortController();
  controller.abort();
  await assert.rejects(kimi.listSessions(Object.assign({}, box, { signal: controller.signal })), { name: "AbortError" });
});

test("Kimi returns at most the 200 most recent discovered sessions", async function (t) {
  var box = fixture(t);
  var earliest = writeState(box);
  var latest;
  for (var i = 0; i < 201; i++) latest = writeState(box, { updatedAt: UPDATED + i + 1 });
  var result = await kimi.listSessions(box);
  assert.equal(result.length, 200);
  assert.equal(result[0].id, latest.id);
  assert.equal(result.some(function (row) { return row.id === earliest.id; }), false);
});
