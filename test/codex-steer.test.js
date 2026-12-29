var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var test = require("node:test");

var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-codex-steer-"));
process.env.HOME = root;
process.env.CLAY_HOME = path.join(root, "clay");
process.env.CLAY_CONFIG = path.join(root, "config.json");
process.env.CODEX_HOME = path.join(root, "codex");
test.after(function() { fs.rmSync(root, { recursive: true, force: true }); });

var createHandle = require("../lib/yoke/adapters/codex").contractTestKit.createQueryHandle;
var CodexAppServer = require("../lib/yoke/codex-app-server").CodexAppServer;

function tick() {
  return new Promise(function(resolve) { setImmediate(resolve); });
}

function fixture(t, options) {
  var requests = [];
  var server = new CodexAppServer("unused-test-executable");
  server.proc = { stdin: { write: function(line) { requests.push(JSON.parse(line)); } } };
  server.started = true;

  var handle = createHandle(server, Object.assign({
    cwd: root, model: "test-model", abortController: new AbortController(),
    systemPrompt: "Project setup", skipSkills: true,
  }, options));
  var events = [];
  var iterator = handle[Symbol.asyncIterator]();
  async function collect() {
    for (var event = await iterator.next(); !event.done; event = await iterator.next()) events.push(event.value);
  }
  var completed = collect();
  t.after(function() {
    handle.close();
    server._rejectAllPending(new Error("Fixture closed"));
    return completed;
  });

  function calls(method) {
    return requests.filter(function(request) { return request.method === method; });
  }

  function reply(method, result, error) {
    var matched = calls(method);
    assert.ok(matched.length, "Expected request " + method);
    server._handleMessage({ id: matched[matched.length - 1].id, result: result, error: error });
  }

  function emit(method, id, status, threadId) {
    server._handleMessage({ method: method, params: { threadId: threadId || "thread-a", turn: { id: id, status: status } } });
  }

  function complete(id) {
    emit("turn/completed", id, "completed");
    reply("thread/backgroundTerminals/list", []);
  }

  async function open() {
    assert.equal(handle.pushMessage("Initial prompt"), true);
    reply(options && options.resumeSessionId ? "thread/resume" : "thread/start", { thread: { id: "thread-a" } });
    await tick();
  }

  async function ready(id, status) {
    reply("turn/start", { turn: { id: id, items: [], status: status || "inProgress" } });
    await tick();
  }

  return { handle: handle, server: server, calls: calls, reply: reply, emit: emit,
    complete: complete, open: open, ready: ready, completed: completed, events: events };
}

test("turn/start sends uploaded images inline on initial and queued turns", async function(t) {
  var f = fixture(t);
  var png = { mediaType: "image/png", data: "aGVsbG8=" };
  var jpeg = { mediaType: "image/jpeg", data: "d29ybGQ=" };
  assert.equal(f.handle.pushMessage("Compare", [png, jpeg]), true);
  f.reply("thread/start", { thread: { id: "thread-a" } });
  await tick();
  assert.deepEqual(f.calls("turn/start")[0].params.input, [
    { type: "image", url: "data:image/png;base64,aGVsbG8=" },
    { type: "image", url: "data:image/jpeg;base64,d29ybGQ=" },
    { type: "text", text: "Project setup\n\nCompare" },
  ]);
  await f.ready("turn-1");
  assert.equal(f.handle.pushMessage("", [jpeg]), true);
  f.complete("turn-1");
  await tick();
  assert.deepEqual(f.calls("turn/start")[1].params.input, [
    { type: "image", url: "data:image/jpeg;base64,d29ybGQ=" },
  ]);
  await f.ready("turn-2");
  f.complete("turn-2");
  await tick();
  f.handle.endInput();
  await f.completed;
});

test("steers the exact active turn and preserves ordinary push, revision and completion", async function(t) {
  var f = fixture(t, { resumeSessionId: "thread-a" });
  assert.equal(f.handle.getSteerTarget(), null);
  await f.open();
  f.emit("turn/started", "turn-1", "inProgress");
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage("turn-1", "Too early"), false);

  await f.ready("turn-1");
  f.emit("turn/completed", "turn-1", "completed", "other-thread");
  f.emit("turn/completed", "previous-turn", "completed");
  assert.equal(f.handle.getSteerTarget(), "turn-1");
  assert.equal(await f.handle.steerMessage("previous-turn", "Stale"), false);
  assert.equal(await f.handle.steerMessage("turn-1", " ", []), false);
  assert.equal(await f.handle.steerMessage("turn-1", "With an image", [{}]), false);
  assert.equal(f.calls("turn/steer").length, 0);

  var delivery = f.handle.steerMessage("turn-1", "  New direction  ", []);
  assert.deepEqual(f.calls("turn/steer")[0].params, {
    threadId: "thread-a", expectedTurnId: "turn-1", input: [{ type: "text", text: "  New direction  " }],
  });
  f.reply("turn/steer", { turnId: "turn-1" });
  assert.equal(await delivery, true);
  assert.equal(f.calls("turn/start").length, 1);
  assert.deepEqual(f.calls("turn/start")[0].params.input, [{ type: "text", text: "Project setup\n\nInitial prompt" }]);

  assert.equal(f.handle.pushMessage("Ordinary next turn"), true);
  assert.equal(f.calls("turn/start").length, 1);
  f.complete("turn-1");
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage("turn-1", "Already completed"), false);
  await tick();
  assert.deepEqual(f.calls("turn/start")[1].params.input, [{ type: "text", text: "Ordinary next turn" }]);
  await f.ready("turn-2");
  f.emit("turn/started", "turn-2", "inProgress");
  assert.equal(f.handle.getSteerTarget(), "turn-2");
  f.complete("turn-2");
  await tick();
  assert.deepEqual(f.handle.getIdleRecoverySnapshot(), { threadId: "thread-a", revision: 2 });
  f.handle.endInput();
  await f.completed;
  assert.equal(f.events.filter(function(event) { return event.yokeType === "result"; }).length, 2);
  assert.equal(f.events.filter(function(event) { return event.yokeType === "turn_start"; }).length, 2);
  assert.equal(f.calls("turn/steer").length, 1);
});

test("a completion buffered during startup cannot leave a steer target", async function(t) {
  var f = fixture(t);
  await f.open();
  f.emit("turn/completed", "turn-1", "completed");
  await f.ready("turn-1");
  f.reply("thread/backgroundTerminals/list", []);
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage("turn-1", "Too late"), false);
  assert.equal(f.calls("turn/steer").length, 0);
  f.handle.endInput();
  await f.completed;
});

test("Stop immediately withdraws the target while an earlier steer keeps its own receipt", async function(t) {
  var f = fixture(t);
  await f.open();
  await f.ready("turn-1");
  var sent = f.handle.steerMessage("turn-1", "Sent before Stop");
  var stopped = f.handle.abort();
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage("turn-1", "After Stop"), false);
  assert.equal(f.calls("turn/steer").length, 1);
  f.reply("turn/steer", { turnId: "turn-1" });
  assert.equal(await sent, true);
  f.reply("turn/interrupt", {});
  await stopped;
  await f.completed;
});

test("a definite JSON-RPC refusal returns false without sending another request", async function(t) {
  var f = fixture(t);
  await f.open();
  await f.ready("turn-1");
  var cases = [
    { code: -32600, message: "no active turn to steer" },
    { code: -32600, message: "expected active turn id turn-1 but found turn-2" },
    { code: -32601, message: "Method not found" },
    { code: -32602, message: "Invalid params" },
  ];
  for (var i = 0; i < cases.length; i++) {
    var delivery = f.handle.steerMessage("turn-1", "New direction");
    f.reply("turn/steer", undefined, cases[i]);
    assert.equal(await delivery, false);
    assert.equal(f.calls("turn/steer").length, i + 1);
  }
  assert.equal(f.calls("turn/start").length, 1);
  f.complete("turn-1");
});

test("uncertain replies, timeout and transport loss reject without retry", async function(t) {
  var f = fixture(t);
  await f.open();
  await f.ready("turn-1");
  t.mock.timers.enable({ apis: ["setTimeout"] });

  var failed = f.handle.steerMessage("turn-1", "New direction");
  f.reply("turn/steer", undefined, { code: -32603, message: "Internal error" });
  await assert.rejects(failed, /Internal error/);

  var wrongTurn = f.handle.steerMessage("turn-1", "New direction");
  f.reply("turn/steer", { turnId: "turn-2" });
  await assert.rejects(wrongTurn, /did not confirm/);

  var timeout = f.handle.steerMessage("turn-1", "New direction");
  var timedOut = assert.rejects(timeout, /Request timeout: turn\/steer/);
  t.mock.timers.tick(5000);
  await timedOut;

  var disconnected = f.handle.steerMessage("turn-1", "New direction");
  f.server.started = false;
  f.server._rejectAllPending(new Error("Connection lost"));
  await assert.rejects(disconnected, /Connection lost/);
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage("turn-1", "Disconnected"), false);
  assert.equal(f.calls("turn/steer").length, 4);
  assert.equal(f.calls("turn/start").length, 1);
});

test("only an in-progress start response exposes a target, and a turn failure withdraws it", async function(t) {
  var f = fixture(t);
  await f.open();
  await f.ready("turn-1", "completed");
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage("turn-1", "Completed"), false);
  f.complete("turn-1");

  assert.equal(f.handle.pushMessage("Try again"), true);
  await tick();
  await f.ready("turn-2");
  assert.equal(f.handle.getSteerTarget(), "turn-2");
  f.emit("turn/failed", "turn-2", "failed");
  f.reply("thread/backgroundTerminals/list", []);
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage("turn-2", "Failed"), false);
  assert.equal(f.calls("turn/steer").length, 0);
  f.handle.endInput();
  await f.completed;
});

test("steer and ordinary turns encode explicit native skill references the same way", async function(t) {
  var skillPath = path.join(root, "fixture-skill", "SKILL.md");
  var skillDiscovery = require("../lib/yoke/skill-discovery");
  t.mock.method(skillDiscovery, "discoverSkills", function() {
    return [{ name: "fixture-skill", path: skillPath }];
  });
  var f = fixture(t, { skipSkills: false, systemPrompt: "" });
  var prompt = "Use $fixture-skill twice: $fixture-skill.";
  assert.equal(f.handle.pushMessage(prompt), true);
  f.reply("thread/start", { thread: { id: "thread-a" } });
  await tick();
  await f.ready("turn-1");

  var input = [
    { type: "text", text: prompt },
    { type: "skill", name: "fixture-skill", path: skillPath },
  ];
  var delivery = f.handle.steerMessage("turn-1", prompt);
  assert.deepEqual(f.calls("turn/start")[0].params.input, input);
  assert.deepEqual(f.calls("turn/steer")[0].params.input, input);
  f.reply("turn/steer", { turnId: "turn-1" });
  assert.equal(await delivery, true);
  f.complete("turn-1");
});
