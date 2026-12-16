var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var home = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "goal-fixture-"));
process.env.HOME = home;
process.env.CLAY_HOME = path.join(home, "clay");
process.env.CLAY_CONFIG = path.join(home, "config.json");
test.after(function() { fs.rmSync(home, { recursive: true, force: true }); });
var yoke = require("../lib/yoke");
var claude = require("../lib/yoke/adapters/claude").contractTestKit.normalizeEvent;
var codex = require("../lib/yoke/adapters/codex").contractTestKit.normalizeEvent;

test("all registered adapters report only observed session capabilities", function() {
  Object.keys(yoke.VENDOR_REGISTRY).forEach(function(vendor) {
    var features = yoke.sessionFeatures(vendor, { sessionResume: true });
    assert.equal(features.resume, true);
    assert.equal(features.fork, false);
    assert.equal(features.steerCurrentTurn, false);
    assert.equal(features.nativeGoalEvents, ["claude", "codex", "muse"].includes(vendor));
    assert.equal(features.mcp, yoke.sessionTools.capability(vendor).kind);
  });
  var handle = { getSteerTarget: function() { return "active"; }, steerMessage: function() { assert.fail(); } };
  assert.equal(yoke.sessionFeatures("codex", {}, handle).steerCurrentTurn, true);
  handle.getSteerTarget = function() { throw new Error("closed"); };
  assert.equal(yoke.sessionFeatures("codex", {}, handle).steerCurrentTurn, false);
});

test("Claude goals do not change the Clay goal, session identity or processing state", function() {
  var sent = [];
  var session = { vendor: "claude", cliSessionId: "a", goal: "local", isProcessing: true };
  var processor = require("../lib/sdk-message-processor").attachMessageProcessor({
    sm: { sendAndRecord: function(s, entry) { sent.push(entry); } }
  });
  function apply(id, value) {
    processor.processSDKMessage(session, claude({ type: "active_goal", session_id: id, value: value }));
  }
  apply("foreign", { condition: "private" });
  apply("a", { condition: "Test", iterations: 1 });
  apply("a", { condition: "Test", iterations: 2 });
  apply("a", null);
  assert.deepEqual(sent.map(function(e) { return e.content; }), ["Provider goal active · Test", "Provider goal cleared."]);
  assert.deepEqual(session, { vendor: "claude", cliSessionId: "a", goal: "local", isProcessing: true });
});

test("Codex updates and clears must belong to the current thread", function() {
  var state = { threadId: "a" };
  var params = { threadId: "a", goal: { threadId: "a", objective: "Ship", status: "paused" } };
  function read(method) { return codex({ method: "thread/goal/" + method, params: params }, state); }
  assert.equal(read("updated")[0].goal.status, "paused");
  params.goal.threadId = "b";
  assert.deepEqual(read("updated"), []);
  delete params.goal;
  assert.deepEqual(read("updated"), []);
  assert.equal(read("cleared")[0].goal, null);
  params.threadId = "foreign";
  assert.deepEqual(read("cleared"), []);
});

test("Muse SDK reports a goal and clear without settling the turn early", { timeout: 7000 }, async function(t) {
  var sdk = await import("@muse-code/sdk");
  var host = path.join(__dirname, "fixtures/muse-msp-host.cjs");
  var adapter = require("../lib/yoke/adapters/muse").createMuseAdapter({
    cwd: home, _binaryPath: host, _shutdownTimeoutMs: 40,
    _sdk: Object.assign({}, sdk, { spawnMspConnection: function(options) {
      return sdk.spawnMspConnection(Object.assign({}, options, {
        command: process.execPath, args: [host], env: { HOME: home, MUSE_FIXTURE_MODE: "native-goal" }
      }));
    } })
  });
  t.after(function() { return adapter.shutdown(); });
  await adapter.init();
  var query = await adapter.createQuery({ model: "wonder-1" });
  query.pushMessage("run");
  query.endInput();
  var events = [];
  for await (var event of query) events.push(event);
  var goals = events.filter(function(e) { return e.yokeType === "native_goal"; });
  assert.deepEqual(goals.map(function(e) { return e.goal; }), [{ objective: "Check changes", status: "active" }, null]);
  assert.equal(events.at(-1).yokeType, "result");
});
