var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var grok = require("../lib/yoke/discover-local-grok");

function sandbox(t) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-discover-grok-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var home = path.join(root, "home");
  var cwd = path.join(root, "my project");
  var sessions = path.join(home, ".grok", "sessions");
  fs.mkdirSync(sessions, { recursive: true });
  fs.mkdirSync(cwd);
  return { root: root, home: home, cwd: cwd, sessions: sessions, group: path.join(sessions, encodeURIComponent(cwd)) };
}

var n = 0;
function uuid() { n++; return "019b0000-0000-7000-8000-" + ("000000000000" + n.toString(16)).slice(-12); }

function update(id, kind, text) {
  return { timestamp: 1, method: "session/update", params: { sessionId: id, update: { sessionUpdate: kind, content: { type: "text", text: text } } } };
}

function addSession(box, summary, lines, group) {
  var id = summary.id || uuid();
  var dir = path.join(group || box.group, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify(Object.assign({
    info: { session_id: id, cwd: box.cwd }, generated_title: "", title_is_manual: false,
    created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z", num_messages: 4,
  }, summary)));
  fs.writeFileSync(path.join(dir, "updates.jsonl"), (lines || [
    update(id, "user_message_chunk", "Explain "), update(id, "user_message_chunk", "the build"),
    update(id, "agent_thought_chunk", "hidden"), update(id, "agent_message_chunk", "It uses "),
    update(id, "agent_message_chunk", "cargo."), { method: "_x.ai/session/update", params: { sessionId: id, update: {} } },
  ]).map(JSON.stringify).join("\n") + "\n");
  return id;
}

test("Grok lists exact-directory sessions with titles and merged chunk previews", async function (t) {
  var box = sandbox(t);
  var titled = addSession(box, { generated_title: "Build walkthrough", last_active_at: "2026-12-05T00:00:00Z" });
  var untitled = addSession(box, {});
  var result = await grok.listSessions({ cwd: box.cwd, home: box.home, env: {} });
  assert.deepEqual(result.map(function (s) { return [s.id, s.title]; }), [[titled, "Build walkthrough"], [untitled, "Explain the build"]]);
  assert.equal(result[0].createdAt, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(result[0].lastActivity, Date.parse("2026-12-05T00:00:00Z"));
  assert.deepEqual(result[1].history, [{ type: "user_message", text: "Explain the build" }, { type: "delta", text: "It uses cargo." }]);
});

test("Grok skips subagents, forks, hidden, foreign info, other groups and excluded ids", async function (t) {
  var box = sandbox(t);
  var parent = addSession(box, {});
  var child = addSession(box, {});
  fs.mkdirSync(path.join(box.group, parent, "subagents", "sub-1"), { recursive: true });
  fs.writeFileSync(path.join(box.group, parent, "subagents", "sub-1", "meta.json"), JSON.stringify({ childSessionId: child }));
  addSession(box, { parent_session_id: parent });
  addSession(box, { session_kind: "subagent:explore" });
  addSession(box, { hidden: true });
  addSession(box, { info: { session_id: "other", cwd: box.cwd } });
  addSession(box, { info: { session_id: "x", cwd: box.cwd + "/nested" } });
  addSession(box, { created_at: { secs: 1 } });
  addSession(box, {}, [update("someone-else", "user_message_chunk", "x")]);
  addSession(box, {}, [], path.join(box.sessions, encodeURIComponent(box.cwd + "-other")));
  var known = addSession(box, {});
  var result = await grok.listSessions({ cwd: box.cwd, home: box.home, env: {}, known: new Set([known]) });
  assert.deepEqual(result.map(function (s) { return s.id; }), [parent]);
});

test("Grok reads long-path groups through .cwd, honours GROK_HOME and refuses links", async function (t) {
  var box = sandbox(t);
  var slug = path.join(box.sessions, "my-project-0123abcd");
  fs.mkdirSync(slug);
  fs.writeFileSync(path.join(slug, ".cwd"), box.cwd + "\n");
  var viaSlug = addSession(box, { generated_title: "Long path" }, null, slug);
  assert.deepEqual((await grok.listSessions({ cwd: box.cwd, home: box.home, env: {} })).map(function (s) { return s.id; }), [viaSlug]);
  var custom = path.join(box.root, "custom");
  fs.cpSync(path.join(box.home, ".grok"), custom, { recursive: true });
  assert.equal((await grok.listSessions({ cwd: box.cwd, home: path.join(box.root, "nobody"), env: { GROK_HOME: custom } })).length, 1);
  assert.equal((await grok.listSessions({ cwd: box.cwd, home: box.home, env: { GROK_HOME: "relative" } })).length, 0);
  fs.renameSync(path.join(slug, viaSlug), path.join(box.root, "moved"));
  fs.symlinkSync(path.join(box.root, "moved"), path.join(slug, viaSlug));
  fs.mkdirSync(box.group);
  fs.symlinkSync(path.join(box.root, "moved"), path.join(box.group, uuid()));
  assert.equal((await grok.listSessions({ cwd: box.cwd, home: box.home, env: {} })).length, 0);
  var controller = new AbortController();
  controller.abort();
  await assert.rejects(grok.listSessions({ cwd: box.cwd, home: box.home, env: {}, signal: controller.signal }), { name: "AbortError" });
});
