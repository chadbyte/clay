var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var discover = require("../lib/yoke/discover-codex");

function nativeId(n) { return "00000000-0000-4000-8000-" + String(n).padStart(12, "0"); }
function record(type, payload) { return { type: type, payload: payload }; }
function event(type, props) { return record("event_msg", Object.assign({ type: type }, props)); }
function user(text) { return event("user_message", { message: text }); }
function reply(text) { return event("agent_message", { message: text }); }

function fixture(t) {
  var home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-codex-")));
  t.after(function () { fs.rmSync(home, { recursive: true, force: true }); });
  var cwd = path.join(home, "src"), dataHome = path.join(home, "custom-codex");
  var now = new Date();
  fs.mkdirSync(cwd);
  function day(date) { return path.join(dataHome, "sessions", date.toISOString().slice(0, 10).split("-").join(path.sep)); }
  function file(n, date) {
    date = date || now;
    fs.mkdirSync(day(date), { recursive: true });
    return path.join(day(date), "rollout-" + date.toISOString().slice(0, 10) + "T12-00-00-" + nativeId(n) + ".jsonl");
  }
  function meta(n, extra) {
    return record("session_meta", Object.assign({ id: nativeId(n), cwd: cwd, timestamp: now.toISOString(),
      source: "cli", originator: "codex_cli_rs" }, extra));
  }
  function write(n, records, date) { fs.writeFileSync(file(n, date), records.map(JSON.stringify).join("\n") + "\n"); }
  return { home: home, cwd: cwd, dataHome: dataHome, file: file, meta: meta, write: write, now: now,
    options: { home: home, cwd: cwd, env: { CODEX_HOME: "custom-codex" }, known: new Set(), deleted: new Set(), adapter: null } };
}

test("Codex imports only the first legacy turn's user and assistant text", async function (t) {
  var f = fixture(t);
  f.write(1, [
    f.meta(1, { base_instructions: { text: "Private setup" } }),
    record("response_item", { role: "user", type: "message", content: [{ type: "input_text", text: "Context, not a user event" }] }),
    user("Review the changes"),
    event("tool_result", { message: "Tool output" }),
    reply("Two notes."),
    event("task_complete"),
    user("Second turn"),
    reply("Do not import later turns."),
  ]);
  f.write(2, [f.meta(2), user("Known")]);
  f.write(3, [f.meta(3), user("Deleted")]);
  f.options.known.add(nativeId(2));
  f.options.deleted.add(nativeId(3));
  // File timestamps can trail the session clock on a coarse filesystem.
  var earlier = new Date(f.now.getTime() - 2000);
  fs.utimesSync(f.file(1), earlier, earlier);
  assert.deepEqual(await discover.listSessions(f.options), [{
    id: nativeId(1), title: "Review the changes", createdAt: f.now.getTime(),
    lastActivity: f.now.getTime(),
    history: [{ type: "user_message", text: "Review the changes" }, { type: "delta", text: "Two notes." }],
  }]);
});

test("Codex paginated rollouts use completed text items bound to the native thread", async function (t) {
  var f = fixture(t);
  function item(n, type, parts, phase) {
    return event("item_completed", { thread_id: nativeId(n), turn_id: "fixture-turn",
      item: { type: type, phase: phase, content: parts } });
  }
  f.write(1, [f.meta(1, { history_mode: "paginated", originator: "codex-tui", session_id: nativeId(1) }),
    user("Ignore duplicate legacy data"),
    item(2, "UserMessage", [{ type: "text", text: "Foreign" }]),
    item(1, "UserMessage", [{ type: "text", text: "Explain café" }, { type: "image", image_url: "internal" }]),
    item(1, "AgentMessage", [{ type: "Text", text: "Draft commentary" }], "commentary"),
    item(1, "AgentMessage", [{ type: "Text", text: "Final reply" }], "final_answer"),
    event("task_complete"),
  ]);
  var rows = await discover.listSessions(f.options);
  assert.deepEqual(rows.map(function (row) { return row.title; }), ["Explain café"]);
  assert.deepEqual(rows[0].history, [
    { type: "user_message", text: "Explain café" }, { type: "delta", text: "Final reply" },
  ]);
});

test("Codex rejects other surfaces, dirs, malformed records and symlinked sources", async function (t) {
  var f = fixture(t);
  f.write(1, [f.meta(1), user("External prompt")]);
  f.write(2, [f.meta(2, { source: { subagent: "review" } }), user("Agent prompt")]);
  f.write(3, [f.meta(3, { originator: "clay" }), user("Clay prompt")]);
  f.write(4, [f.meta(4, { source: "exec" }), user("Headless prompt")]);
  f.write(5, [f.meta(5, { cwd: f.cwd + "-other" }), user("Wrong project")]);
  f.write(6, [f.meta(6, { private: true }), user("Private prompt")]);
  f.write(7, [f.meta(7, { source: "vscode" }), user("Editor prompt")]);
  f.write(8, [f.meta(9), user("Mismatched ID")]);
  f.write(9, [f.meta(9, { history_base: { thread_id: nativeId(1), ordinal: 1 } }), user("Forked prompt")]);
  fs.writeFileSync(f.file(10), JSON.stringify(f.meta(10)) + "\n{garbled}\n" + JSON.stringify(user("later")) + "\n");
  var linked = path.join(f.home, "foreign.jsonl");
  fs.writeFileSync(linked, [f.meta(11), user("Linked file")].map(JSON.stringify).join("\n") + "\n");
  fs.symlinkSync(linked, f.file(11));
  f.write(12, [f.meta(12), user("Old rollout")], new Date(f.now.getTime() - 36 * 24 * 60 * 60 * 1000));
  f.write(13, [f.meta(13, { account_scoped: true, creator_account_id: "private-fixture" }), user("Account-scoped prompt")]);
  f.write(14, [f.meta(14, { agent_role: "worker", session_id: nativeId(1) }), user("Child thread")]);
  assert.deepEqual((await discover.listSessions(f.options)).map(function (row) { return row.id; }), [nativeId(1)]);
  var root = path.join(f.home, "linked-codex");
  fs.symlinkSync(f.dataHome, root);
  assert.deepEqual(await discover.listSessions(Object.assign({}, f.options, { env: { CODEX_HOME: root } })), []);
});

test("Codex waits for the first complete user record and keeps metadata out of history", async function (t) {
  var f = fixture(t);
  var opening = [f.meta(1), record("response_item", { type: "message", role: "user", content: "Injected context" })]
    .map(JSON.stringify).join("\n") + "\n";
  var partial = JSON.stringify(user("A new CLI message"));
  fs.writeFileSync(f.file(1), opening + partial.slice(0, -4));
  assert.deepEqual(await discover.listSessions(f.options), []);
  fs.writeFileSync(f.file(1), opening + partial);
  assert.deepEqual(await discover.listSessions(f.options), []);
  fs.appendFileSync(f.file(1), "\n");
  assert.deepEqual((await discover.listSessions(f.options))[0].history, [{ type: "user_message", text: "A new CLI message" }]);
  assert.deepEqual(await discover.listSessions(Object.assign({}, f.options, { signal: AbortSignal.abort() })), []);
  var privateCwd = path.join(f.home, ".clay", "mates", "test");
  fs.mkdirSync(privateCwd, { recursive: true });
  f.write(1, [f.meta(1, { cwd: privateCwd }), user("Private workspace prompt")]);
  assert.deepEqual(await discover.listSessions(Object.assign({}, f.options, { cwd: privateCwd })), []);
});

test("Codex does not admit a prompt whose JSONL record extends beyond the read budget", async function (t) {
  var f = fixture(t);
  f.write(1, [f.meta(1), user("x".repeat(2 * 1024 * 1024))]);
  assert.deepEqual(await discover.listSessions(f.options), []);
});

test("Codex avoids reopening a foreign rollout and still sees late writes and same-size edits", async function (t) {
  var f = fixture(t), cache = new Map(), reads = new Map();
  var open = fs.promises.open;
  t.mock.method(fs.promises, "open", function (file) {
    reads.set(file, (reads.get(file) || 0) + 1);
    return open.apply(this, arguments);
  });
  var options = Object.assign({}, f.options, { cache: cache });
  var date = new Date("2026-01-05T12:00:00.000Z");
  f.write(1, [f.meta(1, { cwd: path.join(f.home, "alt") }), user("first")]);
  fs.utimesSync(f.file(1), date, date);
  var original = fs.statSync(f.file(1));
  fs.writeFileSync(f.file(2), JSON.stringify(f.meta(2)) + "\n" + JSON.stringify(user("late write")));
  assert.deepEqual(await discover.listSessions(options), []);
  assert.deepEqual(await discover.listSessions(options), []);
  assert.equal(reads.get(f.file(1)), 1);
  assert.equal(reads.get(f.file(2)), 2);
  assert.equal(cache.has(f.file(2)), false);

  f.write(1, [f.meta(1), user("first")]);
  fs.utimesSync(f.file(1), date, date);
  assert.equal(fs.statSync(f.file(1)).ino, original.ino);
  assert.equal(fs.statSync(f.file(1)).mtimeMs, original.mtimeMs);
  assert.equal(fs.statSync(f.file(1)).size, original.size);
  fs.appendFileSync(f.file(2), "\n");
  var listed = await discover.listSessions(options);
  assert.deepEqual(listed.map(function (row) { return row.title; }).sort(), ["first", "late write"]);
  assert.equal(reads.get(f.file(1)), 2);
});

test("Codex opens a newly created rollout before hitting the work cap in a busy date folder", async function (t) {
  var f = fixture(t), opened = [];
  for (var n = 1; n <= 260; n++) {
    f.write(n, [f.meta(n, { cwd: path.join(f.home, "alt") }), user("foreign project")]);
  }
  f.write(261, [f.meta(261), user("new external session")]);
  var recent = new Date(Date.now() + 10000);
  fs.utimesSync(f.file(261), recent, recent);
  var folder = path.dirname(f.file(261));
  var entries = fs.readdirSync(folder, { withFileTypes: true }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  var opendir = fs.promises.opendir;
  t.mock.method(fs.promises, "opendir", function (dir) {
    if (dir !== folder) return opendir.apply(this, arguments);
    return Promise.resolve((async function* () { yield* entries; })());
  });
  var open = fs.promises.open;
  t.mock.method(fs.promises, "open", function (file) {
    opened.push(file);
    return open.apply(this, arguments);
  });
  assert.deepEqual((await discover.listSessions(f.options)).map(function (row) { return row.id; }), [nativeId(261)]);
  assert.equal(opened[0], f.file(261));
  assert.equal(opened.length, 256);
});
