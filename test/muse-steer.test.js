var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var PassThrough = require("node:stream").PassThrough;
var test = require("node:test");

var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-muse-steer-"));
process.env.HOME = root;
process.env.CLAY_HOME = path.join(root, "clay");
process.env.CLAY_CONFIG = path.join(root, "config.json");
process.env.MUSE_HOME = path.join(root, "muse");
process.env.CODEX_HOME = path.join(root, "codex");
test.after(function() { fs.rmSync(root, { recursive: true, force: true }); });

var createHandle = require("../lib/yoke/muse-query").createMuseQueryHandle;

async function until(predicate, label) {
  for (var i = 0; i < 75; i++) {
    var found = predicate();
    if (found) return found;
    await new Promise(function(resolve) { setImmediate(resolve); });
  }
  assert.fail("Did not observe " + label);
}

async function fixture(t, resumeTurnId) {
  var sdk = await import("@muse-code/sdk");
  var incoming = new PassThrough().setEncoding("utf8");
  var requests = [];
  var cursor = 0;
  var sessionId = "test-session";
  function wire(frame) {
    incoming.write(JSON.stringify(Object.assign({ jsonrpc: "2.0" }, frame)) + "\n");
  }
  function reply(request, result) {
    wire({ id: request.id, result: result });
  }
  function emit(method, fields) {
    cursor++;
    var source = { id: "record-" + cursor, sequence: cursor };
    wire({ method: method, params: Object.assign({
      sessionId: sessionId, viewCursor: String(cursor), sourceRange: { first: source, last: source }
    }, fields) });
  }
  var connection = new sdk.Connection({
    incoming: incoming,
    close: function() { incoming.end(); },
    write: async function(line) {
      var request = JSON.parse(line);
      requests.push(request);
      if (request.method === "session/start" || request.method === "session/resume") {
        var opening = { session: { sessionId: sessionId, activeTurnId: resumeTurnId || null }, viewCursor: "0", pendingRequests: [] };
        if (resumeTurnId) {
          opening.history = { mode: "snapshot", snapshot: {
            schemaVersion: 1, viewCursor: "0",
            state: { items: [], activeTurn: { turnId: resumeTurnId, commandId: resumeTurnId } }
          } };
        }
        reply(request, opening);
      }
      if (request.method === "session/setApprovalMode" || request.method === "turn/cancel") {
        reply(request, { commandId: request.params.commandId, status: "accepted" });
      }
    },
  });
  var adapter = {
    cwd: root, binaryPath: "unused-muse-test-executable", catalog: [], handles: new Set(), clients: new Set(),
    requestTimeoutMs: 2000,
    loadSdk: async function() {
      return Object.assign({}, sdk, { spawnMspConnection: function() {
        return {
          initialize: async function() { return { connection: connection, initializeResult: { sessionDurability: "durable" } }; },
          onNotification: connection.onNotification.bind(connection),
          onServerRequest: connection.onServerRequest.bind(connection),
          close: connection.close.bind(connection),
        };
      } });
    },
  };
  var handle = createHandle(adapter, { cwd: root, resumeSessionId: resumeTurnId ? sessionId : null, skipSkills: true });
  var events = [];
  var draining = (async function() {
    for await (var event of handle) events.push(event);
  })();
  t.after(async function() {
    await handle.close();
    await draining;
    assert.equal(adapter.handles.size, 0);
    assert.equal(adapter.clients.size, 0);
  });
  function calls(method) {
    return requests.filter(function(request) { return request.method === method; });
  }
  function next(method, index) {
    return until(function() { return calls(method)[index || 0]; }, method + " request");
  }
  function ack(request, overrides) {
    reply(request, Object.assign({
      commandId: request.params.commandId, status: "accepted", turnId: request.params.expectedTurnId || request.params.commandId
    }, overrides));
  }
  function start(id) {
    emit("turn/started", { turnId: id, commandId: id });
  }
  function complete(id) {
    emit("turn/completed", { turnId: id, terminal: "completed", usage: { inputTokens: 2, outputTokens: 1 } });
  }
  async function openTurn() {
    assert.equal(handle.pushMessage("Initial prompt"), true);
    var request = await next("turn/start");
    var id = request.params.commandId;
    ack(request, { disposition: "started", startedNewTurn: true });
    start(id);
    await until(function() { return handle.getSteerTarget() === id; }, "steer target");
    return id;
  }
  return { handle: handle, incoming: incoming, events: events, calls: calls, next: next, ack: ack, start: start,
    complete: complete, emit: emit, openTurn: openTurn, fail: function(request, code, kind) {
      wire({ id: request.id, error: { code: code, message: kind, data: { kind: kind } } });
    } };
}

test("Muse steers one exact foreground turn without starting another turn", async function(t) {
  var f = await fixture(t);
  assert.equal(f.handle.getSteerTarget(), null);
  var id = await f.openTurn();
  assert.equal(await f.handle.steerMessage("stale", "Do not send"), false);
  assert.equal(await f.handle.steerMessage(id, "  "), false);
  assert.equal(await f.handle.steerMessage(id, "With image", [{}]), false);
  assert.equal(f.calls("turn/steer").length, 0);

  var delivery = f.handle.steerMessage(id, "  Revise the summary  ", []);
  var request = await f.next("turn/steer");
  assert.deepEqual(request.params, {
    sessionId: "test-session", expectedTurnId: id, commandId: request.params.commandId,
    input: [{ type: "text", text: "  Revise the summary  " }],
  });
  assert.match(request.params.commandId, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(request.params.commandId, id);
  f.ack(request);
  assert.equal(await delivery, true);
  f.emit("item/completed", { item: {
    itemId: "steered-message", turnId: id, kind: "userMessage", steered: true, status: "completed", revision: 1, text: "Revise the summary"
  } });
  f.complete(id);
  var result = await until(function() { return f.events.find(function(event) { return event.yokeType === "result"; }); }, "turn result");
  assert.equal(result.usage.input_tokens, 2);
  assert.equal(f.events.filter(function(event) { return event.yokeType === "turn_start"; }).length, 1);
  assert.equal(f.events.filter(function(event) { return event.yokeType === "result"; }).length, 1);
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage(id, "Finished"), false);
  assert.equal(f.calls("turn/start").length, 1);
  assert.equal(f.calls("turn/steer").length, 1);
});

test("Muse refuses background turns and waits for a queued turn's observed start", async function(t) {
  var f = await fixture(t);
  var old = await f.openTurn();
  assert.equal(f.handle.pushMessage("ordinary follow-up"), true);
  f.emit("turn/foregroundCompleted", { turnId: old, blockingAgents: ["reminder-1"] });
  var request = await f.next("turn/start", 1);
  var next = request.params.commandId;
  f.ack(request, { disposition: "queued", startedNewTurn: false });
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage(old, "Background"), false);
  assert.equal(await f.handle.steerMessage(next, "Still queued"), false);
  f.start(next);
  await until(function() { return f.handle.getSteerTarget() === next; }, "next foreground");
  f.complete(old);
  await until(function() { return f.events.some(function(event) { return event.backgroundOnly; }); }, "old terminal");
  assert.equal(f.handle.getSteerTarget(), next);
  assert.equal(await f.handle.steerMessage(old, "Stale"), false);
  assert.equal(f.calls("turn/steer").length, 0);
  f.complete(next);
});

test("Muse can steer a resumed foreground turn and Stop immediately retires it", async function(t) {
  var id = "de305d54-75b4-431b-adb2-eb6b9e546014";
  var f = await fixture(t, id);
  assert.equal(f.handle.pushMessage("Follow-up"), true);
  await until(function() { return f.handle.getSteerTarget() === id; }, "resumed foreground");
  var delivery = f.handle.steerMessage(id, "Change direction");
  var request = await f.next("turn/steer");
  var uncertain = assert.rejects(delivery, { name: "AbortError" });
  var stopped = f.handle.abort();
  assert.equal(f.handle.getSteerTarget(), null);
  assert.equal(await f.handle.steerMessage(id, "After Stop"), false);
  await stopped;
  await uncertain;
  assert.equal(request.params.expectedTurnId, id);
  assert.equal(f.calls("turn/start").length, 0);
  assert.equal(f.calls("turn/steer").length, 1);
});

test("Muse returns false for explicit refusal and SDK backpressure without retries", async function(t) {
  var f = await fixture(t);
  var id = await f.openTurn();
  var cases = [[-32030, "commandRejected"], [-32602, "invalidParams"], [-32031, "backpressured"], [-32001, "overloaded"]];
  for (var i = 0; i < cases.length; i++) {
    var operation = f.handle.steerMessage(id, "Change direction");
    f.fail(await f.next("turn/steer", i), cases[i][0], cases[i][1]);
    assert.equal(await operation, false);
    assert.equal(f.calls("turn/steer").length, i + 1);
  }
  assert.equal(f.calls("turn/start").length, 1);
  f.complete(id);
});

test("Muse rejects uncertain acknowledgements, timeout and transport loss", async function(t) {
  var f = await fixture(t);
  var id = await f.openTurn();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  var wrong = f.handle.steerMessage(id, "Wrong turn");
  f.ack(await f.next("turn/steer"), { turnId: "another-turn" });
  await assert.rejects(wrong, /did not confirm/);
  var omitsId = f.handle.steerMessage(id, "Missing receipt ID");
  f.ack(await f.next("turn/steer", 1), { commandId: undefined });
  await assert.rejects(omitsId, /did not confirm/);
  var unknown = f.handle.steerMessage(id, "Unknown receipt");
  f.ack(await f.next("turn/steer", 2), { status: "future-status" });
  await assert.rejects(unknown, /did not confirm/);
  var internal = f.handle.steerMessage(id, "Internal error");
  f.fail(await f.next("turn/steer", 3), -32603, "internal");
  await assert.rejects(internal, /internal/);

  var timeout = assert.rejects(f.handle.steerMessage(id, "Timed out"), /timed out/);
  await f.next("turn/steer", 4);
  t.mock.timers.tick(5000);
  await timeout;

  var disconnected = assert.rejects(f.handle.steerMessage(id, "Disconnected"));
  await f.next("turn/steer", 5);
  f.incoming.end();
  await disconnected;
  await until(function() { return f.handle.getSteerTarget() === null; }, "transport retirement");
  assert.equal(f.calls("turn/steer").length, 6);
  assert.equal(f.calls("turn/start").length, 1);
});
