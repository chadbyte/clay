var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var root = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "clay-send-now-"));
test.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
process.env.HOME = process.env.USERPROFILE = root;
process.env.CLAY_HOME = path.join(root, ".clay");
process.env.CLAY_CONFIG = path.join(root, ".clay/daemon.json");
delete process.env.SUDO_USER;
delete process.env.SUDO_HOME;
var queueModule = require("../lib/project-pending-message-queue");
var attach = require("../lib/project-user-message").attachUserMessage;
var bridge = require("../lib/sdk-bridge").createSDKBridge;
var tick = require("node:timers/promises").setImmediate;
function noop() {}

function fixture(vendor) {
  var cwd = fs.mkdtempSync(path.join(root, "project-"));
  var actor = { id: "owner" };
  var ws = { readyState: 1, _clayUser: actor };
  var notifications = [], results = [], pushed = [], recorded = [];
  var session = { vendor: vendor, localId: 3, ownerId: actor.id, sessionOriginId: "origin", isProcessing: true,
    _awaitingTurnResult: true, history: [], pendingMentionContexts: [], pendingShellContexts: [] };
  var handle = { pushMessage: function (text) { pushed.push(text); return true; } };
  if (vendor === "codex" || vendor === "muse") {
    handle.getSteerTarget = function () { return "turn-1"; };
    handle.steerMessage = async function (id, text) { pushed.push([id, text]); return true; };
  }
  session.queryInstance = handle;
  var queue = queueModule.createPendingMessageQueue({ cwd: cwd, slug: "project", filePath: path.join(cwd, "queue.json"),
    broadcast: function (session, msg) { notifications.push(msg); } });
  var sm = { sessions: new Map([[3, session]]), saveSessionFile: noop, broadcastSessionList: noop,
    appendToSessionFile: function (s, msg) { recorded.push(msg.text); } };
  var adapter = { vendor: vendor, createQuery: function () { assert.fail("unexpected new query"); } };
  var sdk = bridge({ cwd: cwd, adapter: adapter, sessionManager: sm, send: noop, onProcessingChanged: noop });
  var ctx = { _loop: { handleLoopMessage: noop }, cwd: cwd, slug: "project", sm: sm, sdk: sdk, opts: {}, clients: new Set([ws]), adapter: adapter,
    usersModule: { isMultiUser: function () { return false; }, findUserById: function () { return actor; } },
    sendTo: function (socket, msg) { if (msg.type === "pending_message_result") results.push(msg.result); },
    sendToSession: noop, sendToSessionOthers: noop, send: noop, hydrateImageRefs: function (msg) { return msg; },
    getSessionForWs: function () { return session; }, getLinuxUserForSession: noop, getOsUserInfoForWs: noop,
    browserState: { _browserTabList: {} }, loadContextSources: function () { return []; },
    pendingMessageQueue: queue, authorizePendingDispatch: function () { return true; } };
  var handler = attach(ctx);
  function add(text) { return queue.admit(session, { type: "message", text: text, clientMessageId: text }, actor).item; }
  add("first");
  var item = add("correction");
  add("last");
  var live = queue.hydrate(session, actor).sendNow;
  var request = { type: "pending_message_send_now", projectSlug: "project", sessionId: 3, revision: queue.getRevision(),
    id: item.id, target: live && live.id, requestId: "send" };
  return { drain: handler.consumePendingMessage, notifications: notifications, session: session, queue: queue, actor: actor, ws: ws, handle: handle, results: results, ctx: ctx,
    recorded: recorded, pushed: pushed, request: request, fire: function () { handler.handleUserMessage(ws, request); },
    states: function () { return queue.list(session, actor).map(function (row) { return row.state; }); } };
}

test("Claude streams one owned item with normal accounting and leaves the others in order", async function () {
  var f = fixture("claude");
  f.fire();
  await tick();
  assert.deepEqual(f.pushed, ["correction"]);
  assert.equal(f.session._queuedTurnCount, 1);
  assert.deepEqual(f.recorded, ["correction"]);
  assert.deepEqual(f.states(), ["pending", "consumed", "pending"]);
  assert.equal(f.results[0].ok, true);
  f.fire();
  assert.equal(f.results[1].ok, false);
  assert.equal(f.pushed.length, 1);
});

test("Codex records only acknowledged input without adding another turn", async function () {
  var f = fixture("codex"), finish;
  f.handle.steerMessage = function (id, text) {
    f.pushed.push([id, text]);
    return new Promise(function (resolve) { finish = resolve; });
  };
  f.fire();
  await tick();
  assert.deepEqual(f.recorded, []);
  assert.equal(f.states()[1], "claimed");
  assert.equal(f.queue.cancel(f.session, f.actor, f.request.id, f.queue.getRevision(), 3).ok, false);
  finish(true);
  await tick();
  assert.deepEqual(f.pushed, [["turn-1", "correction"]]);
  assert.deepEqual(f.recorded, ["correction"]);
  assert.equal(f.session._queuedTurnCount, undefined);
  assert.equal(f.results[0].ok, true);
});

test("stale, foreign, paused, unsupported and blocked sends never take an item", async function () {
  for (var key of ["projectSlug", "sessionId", "revision", "target", "id", "actor", "paused", "unsupported", "stopped", "rate", "starting", "image", "scheduled"]) {
    var f = fixture(key === "unsupported" ? "kiro" : "codex");
    if (key === "actor") f.ws._clayUser = { id: "other" };
    else if (key === "paused") { f.queue.pause(f.session, f.actor); f.request.revision = f.queue.getRevision(); }
    else if (key === "unsupported") f.request.target = "forged";
    else if (key === "stopped") f.session.taskStopRequested = true;
    else if (key === "starting") f.session._queryStarting = true;
    else if (key === "rate") f.session.rateLimitResetsAt = Date.now() + 10000;
    else if (key === "scheduled") {
      f.request.id = f.queue.upsertScheduled(f.session, { type: "message", text: "later" }, f.actor,
        { jobId: "job", revision: "1", notBefore: 123, ready: true }).item.id;
      f.request.revision = f.queue.getRevision();
    } else if (key === "image") {
      f.queue.edit(f.session, f.actor, f.request.id, f.request.revision, 3, { text: "image", images: [{ mediaType: "image/png", data: "abc" }] });
      f.request.revision = f.queue.getRevision();
    } else f.request[key] = "stale";
    f.fire();
    await tick();
    assert.equal(f.results[0].ok, false, key);
    assert.equal(f.pushed.length, 0, key);
    assert.ok(f.states().every(function (s) { return s === "pending"; }), key);
  }
});

test("late changes before dispatch release the claim without fallback or a user bubble", async function () {
  for (var cause of ["stop", "replacement", "revocation", "turn", "disconnect"]) {
    var f = fixture("codex");
    f.fire();
    if (cause === "stop") f.session.taskStopRequested = true;
    if (cause === "replacement") f.session.queryInstance = Object.assign({}, f.handle);
    if (cause === "revocation") f.ctx.authorizePendingDispatch = function () { return false; };
    if (cause === "turn") f.handle.getSteerTarget = function () { return "new"; };
    if (cause === "disconnect") f.ws.readyState = 3;
    await tick();
    assert.equal(f.pushed.length, 0, cause);
    assert.equal(f.recorded.length, 0, cause);
    assert.equal(f.states()[1], "pending", cause);
  }
});

test("refused input waits in place and uncertain delivery cannot replay automatically", async function () {
  for (var uncertain of [false, true]) {
    var f = fixture("codex");
    f.handle.steerMessage = async function () { if (uncertain) throw new Error("timeout"); return false; };
    f.fire();
    await tick();
    assert.equal(f.states()[1], uncertain ? "failed" : "pending");
    assert.equal(f.recorded.length, 0);
    assert.equal(f.results[0].ok, false);
  }
});

test("readiness changes refresh the action without editing the queue", function () {
  var f = fixture("codex");
  f.handle.getSteerTarget = function () { return null; };
  f.queue.refreshTarget(f.session);
  assert.equal(f.notifications.at(-1).sendNow, null);
  f.handle.getSteerTarget = function () { return "turn-2"; };
  f.queue.refreshTarget(f.session);
  var update = f.notifications.at(-1);
  assert.equal(update.type, "pending_message_state");
  assert.equal(update.revision, f.request.revision);
  assert.notEqual(update.sendNow.id, f.request.target);
  f.fire();
  assert.equal(f.results[0].ok, false);
  assert.equal(f.pushed.length, 0);
});

test("Stop during handoff prevents retry even if acknowledgement arrives later", async function () {
  var f = fixture("codex"), finish;
  f.handle.steerMessage = function () { return new Promise(function (resolve) { finish = resolve; }); };
  f.fire();
  await tick();
  f.queue.pause(f.session, f.actor);
  finish(true);
  await tick();
  assert.equal(f.states()[1], "failed");
  assert.equal(f.results[0].ok, false);
  assert.equal(f.queue.isPaused(f.session), true);
  assert.deepEqual(f.recorded, []);
});

test("Muse resumes ordinary queue drain when foreground admission overlaps a steer acknowledgement", async function () {
  var f = fixture("muse"), finish;
  var foreground = require("../lib/sdk-foreground-admission");
  f.handle.steerMessage = function (id, text) {
    f.pushed.push([id, text]);
    return new Promise(function (resolve) { finish = resolve; });
  };
  f.fire();
  await tick();
  assert.deepEqual(f.states(), ["pending", "claimed", "pending"]);
  f.handle.getSteerTarget = function () { return null; };
  assert.equal(foreground.offer(f.session), true);
  assert.equal(f.drain(f.session), false, "the admission callback arrives while the steer holds the claim");

  finish(true);
  await tick();
  await tick();
  assert.equal(f.results[0].ok, true);
  assert.deepEqual(f.pushed, [["turn-1", "correction"], "first"]);
  assert.deepEqual(f.recorded, ["correction", "first"]);
  assert.deepEqual(f.states(), ["consumed", "consumed", "pending"]);
  assert.equal(f.session.isProcessing, true, "the background turn still owns its completion");
  assert.equal(foreground.available(f.session), false, "ordinary delivery uses the foreground credit once");
});

test("authorised hydration tracks readiness for a restored pending queue", function () {
  var f = fixture("codex"), notifications = [];
  var restored = queueModule.createPendingMessageQueue({
    slug: "project", filePath: f.queue.filePath,
    authorize: function (session, actor) { return actor && actor.id === session.ownerId; },
    broadcast: function (session, msg) { notifications.push(msg); },
  });
  var session = { localId: 3, sessionOriginId: "origin", vendor: "codex", ownerId: f.actor.id,
    isProcessing: false, queryInstance: f.handle };

  var foreign = restored.hydrate(session, { id: "foreign" });
  assert.deepEqual(foreign.items, []);
  assert.equal(foreign.sendNow, null);
  session.isProcessing = true;
  restored.refreshTarget(session);
  assert.deepEqual(notifications, []);

  session.isProcessing = false;
  var loaded = restored.hydrate(session, f.actor);
  assert.equal(loaded.items.length, 3);
  assert.equal(loaded.sendNow, null);
  session.isProcessing = true;
  restored.refreshTarget(session);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].revision, loaded.revision);
  assert.deepEqual(notifications[0].items, loaded.items);
  assert.equal(typeof notifications[0].sendNow.id, "string");
});
