var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var home = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "goal-fixture-"));
process.env.HOME = home;
process.env.CLAY_HOME = path.join(home, "clay");
process.env.CLAY_CONFIG = path.join(home, "config.json");
test.after(function() { fs.rmSync(home, { recursive: true, force: true }); });

test("Claude labels local agents only", function() {
  var normalize = require("../lib/yoke/adapters/claude").contractTestKit.normalizeEvent;
  var event = normalize({ type: "system", subtype: "background_tasks_changed", tasks: [
    { task_type: "local_agent", description: "Find files", subagent_type: "Explore" },
    { task_type: "local_bash", description: "Run", subagent_type: "Ignore" }
  ] });
  assert.deepEqual(event.tasks.map(function(task) { return task.description; }), ["Explore · Find files", "Run"]);
});

async function call(result, format, approved, current) {
  var response;
  var handler = require("../lib/yoke/codex-approval-requests").create({
    state: { dynamicToolCatalog: require("../lib/yoke/codex-dynamic-tool-names").createCatalog([{ name: "read_fixture" }]) },
    canonicalDynamicPermissionToolName: function(name) { return name; },
    canUseTool: function() { return approved; },
    callDynamicTool: function() { assert.ok(approved && current); return result; }
  });
  handler({ id: 1, method: "item/tool/call", params: { tool: "read_fixture", supportedResultFormat: format } },
    { current: function() { return current; }, respond: function(id, value) { response = value; } });
  await new Promise(function(resolve) { setImmediate(resolve); });
  return response;
}

test("Codex negotiates structured results after permission and turn checks", async function() {
  var format = "structuredContent";
  var result = { structuredContent: { count: 1 }, content: [{ type: "text", text: "one" }] };
  assert.deepEqual(await call(result, format, true, true), { success: true, structuredContent: { count: 1 } });
  assert.equal((await call(result, null, true, true)).contentItems[0].text, "one");
  assert.equal((await call(result, format, false, true)).success, false);
  assert.equal(await call(result, format, true, false), undefined);
  result.isError = true;
  assert.equal((await call(result, format, true, true)).success, false);
  result.isError = false;
  result.content.push({ type: "image", data: "fixture" });
  assert.equal((await call(result, format, true, true)).contentItems.length, 2);
});
test("Muse journal failure stops the turn", { timeout: 7000 }, async function(t) {
  var sdk = await import("@muse-code/sdk");
  var host = path.join(__dirname, "fixtures/muse-msp-host.cjs");
  var adapter = require("../lib/yoke/adapters/muse").createMuseAdapter({
    cwd: home, _binaryPath: host, _shutdownTimeoutMs: 40,
    _sdk: Object.assign({}, sdk, { spawnMspConnection: function(options) {
      return sdk.spawnMspConnection(Object.assign({}, options, {
        command: process.execPath, args: [host], env: { HOME: home, MUSE_FIXTURE_MODE: "journal-error" }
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
  assert.match(events.find(function(e) { return e.yokeType === "error"; }).text, /could not save/);
  assert.equal(events.some(function(e) { return e.yokeType === "result" && !e.is_error; }), false);
});
