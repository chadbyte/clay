var test = require("node:test");
var assert = require("node:assert/strict");
var helper = require("./helpers/autonomous-run-fixture");
var record = require("../lib/autonomous-run-record");
test("Goal preserves Ask permissions through start, continuation, Stop and restart", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, { goal: true, id: "goal", version: 1, objective: "Check", successCriteria: ["Test passes"], maxMinutes: 1, maxContinuations: 2 }, "start", function () { return true; });
  assert.equal(f.session.autonomousRun.goal, true);
  assert.equal(f.controller.project(f.session.autonomousRun).goal, true);
  f.session.isProcessing = false;
  f.controller.onTurnDone(f.session);
  await helper.timerTick();
  assert.equal(f.session.permissionMode, "default");
  assert.equal(f.permissionCalls.length, 0);
  var restored = record.restore(f.session.autonomousRun);
  await f.controller.finish(f.session, "stopped", "Stop");
  assert.equal(f.permissionCalls.length, 0);
  var second = helper.fixture(restored);
  await helper.tick();
  assert.equal(second.session.autonomousRun.state, "paused");
  assert.equal(second.permissionCalls.length, 0);
  await second.controller.finish(second.session, "stopped", "cleanup");
});
test("Goal rejects duplicate checks and pauses repeated unchanged assessments", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, { goal: true, id: "g", version: 1, objective: "Check", successCriteria: ["Test"], maxMinutes: 1 }, "s", function () { return true; });
  var tool = f.controller.getToolDefs(f.session)[0];
  var args = { runId: f.session.autonomousRun.id, status: "continue", summary: "Fail", evidence: ["exit 1"], criteria: [{ criterion: "Test", met: false, evidence: "exit 1" }] };
  await tool.handler(Object.assign({}, args, { criteria: args.criteria.concat(args.criteria) })).then(function (result) { assert.equal(JSON.parse(result.content[0].text).status, "rejected"); });
  await tool.handler(args); await tool.handler(args); await tool.handler(args);
  assert.equal(f.session.autonomousRun.state, "paused");
  await f.controller.finish(f.session, "stopped", "cleanup");
});
function brief() { return { goal: true, id: "reviewed", version: 1, objective: "Check", successCriteria: ["Exact approved check"], maxMinutes: 1 }; }
test("duplicate Goal start dispatches once and leaves the active run intact", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, brief(), "same", function () { return true; });
  var run = f.session.autonomousRun;
  await f.controller.startApprovedBrief({}, f.session, brief(), "same", function () { return true; });
  assert.equal(f.session.autonomousRun, run);
  assert.equal(run.state, "running");
  assert.equal(f.sdkCalls.length, 1);
  await assert.rejects(f.controller.startApprovedBrief({}, f.session, brief(), "different", function () { return true; }), /Goal/);
  assert.equal(run.state, "running");
  await f.controller.finish(f.session, "stopped", "cleanup");
});
test("failed arm cannot stop a run installed after the initial start check", async function () {
  var f = helper.fixture();
  var existing = { id: "existing", state: "running", goal: true };
  f.sm.saveSessionFile = function () { f.session.autonomousRun = existing; };
  assert.equal(await f.controller.startApprovedBrief({}, f.session, brief(), "new", function () { return true; }), false);
  assert.equal(f.session.autonomousRun, existing);
  assert.equal(existing.state, "running");
  assert.equal(f.pairStops(), 0);
  assert.equal(f.sdkCalls.length, 0);
});
test("Goal cancellation and SDK failure use Goal copy", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, brief(), "cancel", function () { return false; });
  var failure = f.messages.map(function (item) { return item.message; }).filter(function (item) { return item.ok === false; }).pop();
  assert.match(failure.error, /Goal/); assert.doesNotMatch(failure.error, /Loop/);
  assert.match(f.session.autonomousRun.terminalReason, /Goal/);
  var broken = helper.fixture(null, null, null, { throw: new Error("provider unavailable") });
  await broken.controller.startApprovedBrief({}, broken.session, brief(), "broken", function () { return true; });
  assert.match(broken.session.autonomousRun.terminalReason, /Goal/);
  assert.doesNotMatch(broken.session.autonomousRun.terminalReason, /Loop/);
});
test("Goal initial and continuation prompts require exact criteria and observed evidence", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, brief(), "prompt", function () { return true; });
  assert.match(f.controller.getSystemPrompt(f.session), /exact approved wording/);
  assert.match(f.controller.getSystemPrompt(f.session), /real observed evidence/);
  f.session.isProcessing = false;
  f.controller.onTurnDone(f.session); await helper.timerTick();
  assert.match(f.sdkCalls[1].text, /Exact approved check/);
  assert.match(f.sdkCalls[1].text, /real observed evidence/);
  await f.controller.finish(f.session, "stopped", "cleanup");
});
async function action(f, type, overrides) {
  f.controller.handleMessage({}, Object.assign({ type: type, sessionId: f.session.localId, runId: f.session.autonomousRun.id }, overrides || {}));
  await helper.tick(); await helper.tick();
  return f.messages.map(function (item) { return item.message; }).filter(function (item) { return item.type === "autonomous_run_action_result"; }).pop();
}
test("Goal Pause leaves active query finishing, rejects late reports and busy Resume", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, brief(), "pause", function () { return true; });
  var run = f.session.autonomousRun; var deadline = run.deadlineAt;
  var tool = f.controller.getToolDefs(f.session)[0];
  assert.equal((await action(f, "autonomous_run_pause", { sessionId: 99 })).ok, false);
  assert.equal((await action(f, "autonomous_run_pause", { runId: "stale" })).ok, false);
  assert.equal(run.state, "running");
  assert.equal((await action(f, "autonomous_run_pause")).ok, true);
  assert.equal(run.state, "paused"); assert.equal(run.deadlineAt, deadline);
  assert.equal(f.session.isProcessing, true); assert.equal(f.pairStops(), 0);
  var result = await tool.handler({ runId: run.id, status: "completed", summary: "Done", evidence: ["observed"], criteria: [{ criterion: "Exact approved check", met: true, evidence: "observed" }] });
  assert.equal(JSON.parse(result.content[0].text).status, "rejected");
  assert.equal((await action(f, "autonomous_run_resume")).ok, false);
  f.session.isProcessing = false;
  f.controller.onTurnDone(f.session); await helper.timerTick();
  assert.equal(f.sdkCalls.length, 1);
  assert.equal((await action(f, "autonomous_run_resume")).ok, true);
  await helper.timerTick();
  assert.equal(run.state, "running"); assert.equal(run.continuationCount, 1);
  assert.equal(f.permissionCalls.length, 0);
  await f.controller.finish(f.session, "stopped", "cleanup");
});
test("Goal Pause cancels a queued continuation and preserves deadline expiry", async function () {
  var fs = require("fs"); var os = require("os"); var path = require("path");
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "goal-pause-"));
  var clock = Date.now();
  var scheduler = require("../lib/durable-scheduler").attachDurableScheduler({ storageDir: dir, namespace: "pause", now: function () { return clock; }, setTimer: function () { return { unref: function () {} }; }, clearTimer: function () {} });
  scheduler.start();
  var f = helper.fixture(null, null, null, null, null, { durableScheduler: scheduler });
  try {
    await f.controller.startApprovedBrief({}, f.session, brief(), "queued", function () { return true; });
    var run = f.session.autonomousRun;
    f.session.isProcessing = false; f.controller.onTurnDone(f.session);
    assert.equal(run.continuationPending, true);
    await action(f, "autonomous_run_pause");
    assert.equal(run.continuationPending, false);
    assert.equal(scheduler.listJobs().filter(function (job) { return job.state === "queued" && job.payload.kind === "continuation"; }).length, 0);
    scheduler.tick(); await helper.tick(); assert.equal(f.sdkCalls.length, 1);
    clock = run.deadlineAt + 1; scheduler.tick(); await helper.tick(); await helper.tick();
    assert.equal(run.state, "limit"); assert.equal(f.sdkCalls.length, 1);
  } finally { await f.controller.finish(f.session, "stopped", "cleanup"); f.controller.shutdown(); await scheduler.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test("Pause rejects legacy runs and Stop remains available after Goal Pause", async function () {
  var legacy = helper.fixture(); await helper.startRun(legacy);
  assert.equal((await action(legacy, "autonomous_run_pause")).ok, false);
  assert.equal(legacy.session.autonomousRun.state, "running");
  await legacy.controller.finish(legacy.session, "stopped", "cleanup");
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, brief(), "stop", function () { return true; });
  await action(f, "autonomous_run_pause"); await action(f, "autonomous_run_stop");
  assert.equal(f.session.autonomousRun.state, "stopped"); assert.equal(f.pairStops(), 1);
});
test("paused Goal Stop and expiry do not abort a later ordinary query", async function () {
  for (var state of ["stopped", "limit"]) {
    var f = helper.fixture();
    await f.controller.startApprovedBrief({}, f.session, brief(), state, function () { return true; });
    await action(f, "autonomous_run_pause");
    f.session._queryGeneration += 1;
    var aborted = false;
    f.session.abortController = { abort: function () { aborted = true; } };
    f.session.taskStopRequested = false;
    await f.controller.finish(f.session, state, "test");
    assert.equal(aborted, false); assert.equal(f.session.taskStopRequested, false); assert.equal(f.pairStops(), 0);
  }
});
test("paused Goal Stop still aborts its original finishing query", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, brief(), "owned", function () { return true; });
  await action(f, "autonomous_run_pause");
  var aborted = false;
  f.session.abortController = { abort: function () { aborted = true; } };
  await action(f, "autonomous_run_stop");
  assert.equal(aborted, true); assert.equal(f.session.taskStopRequested, true);
});
test("restart and Resume discard pending Goal completion until a fresh assessment", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, brief(), "old", function () { return true; });
  var stored = record.restore(Object.assign({}, f.session.autonomousRun, { completionRequested: true, outcome: { assessment: "completed", summary: "stale" } }));
  await f.controller.finish(f.session, "stopped", "cleanup");
  var next = helper.fixture(stored); await helper.tick();
  assert.equal(stored.completionRequested, false); assert.equal(stored.outcome, null);
  await action(next, "autonomous_run_resume"); await helper.timerTick();
  next.session.isProcessing = false; next.controller.onTurnDone(next.session); await helper.tick();
  assert.notEqual(stored.state, "completed");
  await next.controller.finish(next.session, "stopped", "cleanup");
});
test("Goal validates raw assessments and captured handlers cannot target replacement runs", async function () {
  var f = helper.fixture();
  await f.controller.startApprovedBrief({}, f.session, brief(), "raw", function () { return true; });
  var tool = f.controller.getToolDefs(f.session)[0];
  var valid = { criterion: "Exact approved check", met: true, evidence: "exit 0" };
  var invalid = [[valid, null], [valid, valid], [Object.assign({}, valid, { met: undefined })], [Object.assign({}, valid, { met: "true" })], [Object.assign({}, valid, { evidence: " " })], [Object.assign({}, valid, { criterion: " Exact approved check" })], [Object.assign({}, valid, { extra: true })], [Object.assign({}, valid, { evidence: "x".repeat(2001) })], []];
  for (var criteria of invalid) {
    var result = await tool.handler({ runId: f.session.autonomousRun.id, status: "completed", summary: "Done", evidence: ["exit 0"], criteria: criteria });
    assert.equal(JSON.parse(result.content[0].text).status, "rejected");
  }
  await f.controller.finish(f.session, "stopped", "cleanup"); f.session.isProcessing = false;
  await f.controller.startApprovedBrief({}, f.session, brief(), "replacement", function () { return true; });
  var stale = await tool.handler({ runId: f.session.autonomousRun.id, status: "completed", summary: "Done", evidence: ["exit 0"], criteria: [valid] });
  assert.equal(JSON.parse(stale.content[0].text).status, "rejected");
  await f.controller.finish(f.session, "stopped", "cleanup");
});
test("approved Goal start never broadcasts an armed Goal or exposes its arm token", async function () {
  var f = helper.fixture(); var projected = [];
  f.sm.saveSessionFile = function () { if (f.session.autonomousRun) projected.push(record.project(f.session.autonomousRun)); };
  await f.controller.startApprovedBrief({}, f.session, brief(), "hidden", function () { return true; });
  assert.equal(projected.some(function (run) { return run && (run.state === "armed" || run.armToken); }), false);
  assert.equal(f.messages.some(function (item) { return item.message.run && (item.message.run.state === "armed" || item.message.run.armToken); }), false);
  await f.controller.finish(f.session, "stopped", "cleanup");
});
test("explicit false initial and continuation delivery ends idle without retries", async function () {
  var initial = helper.fixture(null, null, null, Promise.resolve(false));
  await initial.controller.startApprovedBrief({}, initial.session, brief(), "false-initial", function () { return true; });
  await helper.tick(); await helper.tick();
  assert.equal(initial.session.autonomousRun.state, "error");
  assert.equal(initial.session.isProcessing, false); assert.equal(initial.session._queryStarting, false);
  assert.match(initial.session.autonomousRun.terminalReason, /did not accept delivery/);
  initial.controller.onTurnDone(initial.session); await helper.timerTick(); assert.equal(initial.sdkCalls.length, 1);
  var f = helper.fixture(null, null, null, Promise.resolve(false));
  await helper.startRun(f);
  f.session.autonomousRun.goal = true;
  f.controller.onTurnDone(f.session); await helper.timerTick(); await helper.tick();
  assert.equal(f.session.autonomousRun.state, "error"); assert.equal(f.session.isProcessing, false);
  var count = f.sdkCalls.length;
  f.controller.onTurnDone(f.session); await helper.timerTick(); assert.equal(f.sdkCalls.length, count);
});
test("late false delivery cannot mutate a newer query and pending delivery does not block Stop", async function () {
  var release;
  var pending = new Promise(function (resolve) { release = resolve; });
  var f = helper.fixture(null, null, null, pending);
  await f.controller.startApprovedBrief({}, f.session, brief(), "pending", function () { return true; });
  f.session._queryGeneration += 1;
  release(false); await helper.tick(); await helper.tick();
  assert.equal(f.session.autonomousRun.state, "running"); assert.equal(f.session.isProcessing, true);
  await action(f, "autonomous_run_stop");
  var resolveStopped;
  var stopped = helper.fixture(null, null, null, new Promise(function (resolve) { resolveStopped = resolve; }));
  await stopped.controller.startApprovedBrief({}, stopped.session, brief(), "stop-pending", function () { return true; });
  await action(stopped, "autonomous_run_stop");
  assert.equal(stopped.session.autonomousRun.state, "stopped");
  resolveStopped(false); await helper.tick(); await helper.tick();
  assert.equal(stopped.session.autonomousRun.state, "stopped");
});
test("finished paused Goal releases ownership before same-generation ordinary chat", async function () {
  for (var state of ["limit", "stopped"]) {
    var f = helper.fixture();
    await f.controller.startApprovedBrief({}, f.session, brief(), "reuse-" + state, function () { return true; });
    await action(f, "autonomous_run_pause");
    var generation = f.session._queryGeneration;
    f.session.isProcessing = false; f.controller.onTurnDone(f.session);
    f.controller.onHumanMessage(f.session); f.session.isProcessing = true;
    assert.equal(f.session._queryGeneration, generation);
    assert.equal(f.controller.getSystemPrompt(f.session), "");
    var aborted = false;
    f.session.abortController = { abort: function () { aborted = true; } };
    await f.controller.finish(f.session, state, "test");
    assert.equal(aborted, false); assert.notEqual(f.session.taskStopRequested, true); assert.equal(f.pairStops(), 0);
  }
});
test("unrelated busy query routes Goal Worker cancellation through scoped callback", async function () {
  var session = { localId: 17, mode: "gui", isProcessing: false, history: [], pendingPush: [] };
  var pairStops = 0, workerStops = 0, aborted = false;
  var sm = { sessions: new Map([[17, session]]), saveSessionFile: function () {}, appendToSessionFile: function () {}, sendToSession: function () {}, broadcastSessionList: function () {} };
  var controller = require("../lib/project-autonomous-run").attachAutonomousRun({
    sm: sm, sendTo: function () {}, fullAccess: {}, getSessionForWs: function () { return session; }, canAccess: function () { return true; },
    getSdk: function () { return { startQuery: function () { session._queryGeneration = 1; return Promise.resolve(); } }; },
    ensureProjectAccessForSession: function () { return null; }, onProcessingChanged: function () {}, allowInMemoryTimers: true,
    stopPair: function () { pairStops++; }, stopGoalWorkers: function (target) { assert.equal(target, session); workerStops++; },
  });
  await controller.startApprovedBrief({}, session, brief(), "worker-scope", function () { return true; });
  controller.handleMessage({}, { type: "autonomous_run_pause", sessionId: 17, runId: session.autonomousRun.id });
  await helper.tick(); await helper.tick();
  session.isProcessing = false; controller.onTurnDone(session); controller.onHumanMessage(session); session.isProcessing = true;
  session.abortController = { abort: function () { aborted = true; } };
  await controller.finish(session, "limit", "deadline");
  assert.equal(workerStops, 1); assert.equal(pairStops, 0); assert.equal(aborted, false);
  controller.shutdown();
});
test("idle human message releases ownership after automatic or between-turn Goal Pause", async function () {
  for (var automatic of [true, false]) {
    var f = helper.fixture();
    await f.controller.startApprovedBrief({}, f.session, brief(), "idle-" + automatic, function () { return true; });
    f.session.isProcessing = false;
    if (automatic) {
      f.controller.onTurnDone(f.session); await helper.timerTick();
      f.session.isProcessing = false;
      f.controller.onTurnDone(f.session);
    } else {
      await action(f, "autonomous_run_pause");
    }
    assert.equal(f.session.autonomousRun.state, "paused");
    assert.ok(f.session._goalQueryOwner);
    var generation = f.session._queryGeneration;
    f.controller.onHumanMessage(f.session);
    assert.equal(f.session._goalQueryOwner, undefined);
    f.session.isProcessing = true;
    var aborted = false;
    f.session.abortController = { abort: function () { aborted = true; } };
    await f.controller.finish(f.session, "limit", "deadline");
    assert.equal(f.session._queryGeneration, generation);
    assert.equal(aborted, false); assert.notEqual(f.session.taskStopRequested, true); assert.equal(f.pairStops(), 0);
  }
});
test("human message while paused Goal query is processing or starting retains ownership", async function () {
  for (var starting of [true, false]) {
    var f = helper.fixture();
    await f.controller.startApprovedBrief({}, f.session, brief(), "busy-" + starting, function () { return true; });
    await action(f, "autonomous_run_pause");
    f.session.isProcessing = !starting; f.session._queryStarting = starting;
    var owner = f.session._goalQueryOwner;
    f.controller.onHumanMessage(f.session);
    assert.equal(f.session._goalQueryOwner, owner);
    var aborted = false;
    f.session.abortController = { abort: function () { aborted = true; } };
    await f.controller.finish(f.session, "stopped", "Stop");
    assert.equal(aborted, true);
  }
});
