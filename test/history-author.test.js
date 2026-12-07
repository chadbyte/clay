var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var author = require("../lib/history-author");
var createSessionManager = require("../lib/sessions").createSessionManager;

var users = { findUserById: function (id) { return id === "alice" ? { id: "alice", displayName: "Alice" } : null; } };

test("prompts without a sender are attributed to the session owner", function () {
  var prompt = { type: "user_message", text: "started in a terminal" };
  assert.deepEqual(author.stamp(prompt, { ownerId: "alice" }, users),
    { type: "user_message", text: "started in a terminal", from: "alice", fromName: "Alice" });
  assert.deepEqual(prompt, { type: "user_message", text: "started in a terminal" });
  assert.equal(author.stamp(prompt, { ownerId: "gone" }, users).fromName, "");
});

test("authored prompts, other entries and ownerless sessions are left alone", function () {
  var authored = { type: "user_message", text: "hi", from: "bob", fromName: "Bob" };
  var reply = { type: "assistant", text: "hello" };
  var prompt = { type: "user_message", text: "hi" };
  assert.strictEqual(author.stamp(authored, { ownerId: "alice" }, users), authored);
  assert.strictEqual(author.stamp(reply, { ownerId: "alice" }, users), reply);
  assert.strictEqual(author.stamp(prompt, { ownerId: null }, users), prompt);
  assert.strictEqual(author.stamp(prompt, null, users), prompt);
});

test("history replay sends the owner as the author of unsigned prompts", function (t) {
  var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-history-author-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var sent = [];
  var sm = createSessionManager({ cwd: root, sessionsBase: path.join(root, "sessions"), cliSessionsDir: path.join(root, "cli"),
    send: function () {}, sendTo: function (ws, message) { sent.push(message); } });
  var session = sm.createSessionRaw({ ownerId: "alice" });
  session.history.push({ type: "user_message", text: "started in a terminal" }, { type: "user_message", text: "hi", from: "bob", fromName: "Bob" });
  sm.replayHistory(session, 0, {});
  var prompts = sent.filter(function (message) { return message.type === "user_message"; });
  assert.deepEqual(prompts.map(function (message) { return message.from; }), ["alice", "bob"]);
  assert.equal(session.history[0].from, undefined);
});
