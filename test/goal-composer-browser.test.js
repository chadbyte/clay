var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var fixture = require("./fixtures/a2ui-server.cjs");
var runtime = require("./helpers/autonomous-run-fixture");
var attach = require("../lib/project-loop-interview").attachLoopInterview;

test("Goal composer preserves chat text, reviews edits, runs once and stops on a narrow pane", async function (t) {
  var host = await fixture.start(0);
  t.after(function () { host.server.close(); });
  var browser = await require("playwright").chromium.launch({ headless: true });
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport: { width: 360, height: 640 } });
  page.setDefaultTimeout(4000);
  var f = runtime.fixture();
  t.after(function () { return f.controller.finish(f.session, "stopped", "cleanup"); });
  var service = attach({
    sm: f.sm, autonomousRun: f.controller, getSessionForWs: function () { return f.session; },
    isDriverOperatedSession: function () { return false; },
    sendTo: function (ws, message) { f.messages.push({ message: message }); }
  });
  await page.exposeFunction("dispatchGoal", async function (msg) {
    if (!service.handleMessage({}, msg)) f.controller.handleMessage({}, msg);
    await runtime.tick();
    return f.messages.splice(0).map(function (entry) { return entry.message; });
  });
  var html = fs.readFileSync(path.resolve(__dirname, "../lib/public/index.html"), "utf8");
  var controls = html.slice(html.indexOf('<div id="autonomous-run-status"'), html.indexOf('<div id="input-row">')) +
    html.match(/<button id="loop-interview-btn".*?<\/button>/)[0] + '<textarea id="input">Repair export</textarea>';
  await page.goto(host.url);
  await page.addStyleTag({ url: "/css/base.css" });
  await page.addStyleTag({ url: "/css/input.css" });
  await page.evaluate(async function (markup) {
    document.body.innerHTML = markup;
    window.lucide = { createIcons: function () {} };
    var state = await import("/modules/store.js");
    state.createStore({ activeSessionId: 7, activeSessionMode: "gui", connected: true, goalInterviewId: null, loopInterviewBrief: null });
    var goal = await import("/modules/loop-interview.js");
    var run = await import("/modules/autonomous-run.js");
    window.receiveDraft = goal.handleLoopInterviewMessage;
    window.receiveState = run.handleAutonomousRunMessage;
    window.setChat = state.store.set;
    var socket = await import("/modules/ws-ref.js");
    socket.setWs({ readyState: 1, send: async function (data) {
      var messages = await window.dispatchGoal(JSON.parse(data));
      messages.forEach(function (msg) {
        goal.handleLoopInterviewMessage(msg);
        run.handleAutonomousRunMessage(msg);
        if (msg.type === "status") state.store.set({ processing: msg.status === "processing" });
      });
    } });
    goal.initLoopInterview();
    run.initAutonomousRun();
  }, controls);
  async function click(name) { await page.getByRole("button", { name: name, exact: true }).click(); }
  await page.evaluate(function () {
    window.receiveDraft({ type: "loop_interview_brief", sessionId: 7, sessionOriginId: "another", interviewId: "foreign", brief: null });
    if (document.querySelector("#loop-interview-card").innerText) throw new Error("Displayed another session's draft");
    window.setChat({ processing: true });
    window.receiveDraft({ type: "loop_interview_brief", sessionId: 7, interviewId: "draft", brief: null, goalInput: { objective: "Restored", successCriteria: ["Verified"], maxMinutes: 7, maxContinuations: 2 } });
  });
  var card = page.locator("#loop-interview-card");
  assert.equal(await card.innerText(), "Drafting goal");
  assert.equal(await card.locator("button:visible").count(), 0);
  await page.evaluate(function () { window.setChat({ processing: false }); });
  assert.equal(await card.locator("button:visible").count(), 2);
  await click("Write goal");
  assert.equal(await card.locator('[data-loop-action="assist"]').count(), 0);
  assert.deepEqual(await card.locator("textarea, input").evaluateAll(function (fields) {
    return fields.map(function (field) { return field.value; });
  }), ["Restored", "Verified", "2", "7"]);
  assert.equal(await card.locator("form").isVisible(), true);
  await page.evaluate(function () {
    window.receiveDraft({ type: "loop_interview_brief", sessionId: 7, interviewId: null, brief: null });
  });
  await click("Goal");
  assert.equal(await page.locator('[name="objective"]').inputValue(), "Repair export");
  await page.locator('[name="checks"]').fill("Empty input passes\nExisting tests pass");
  await page.locator('[name="minutes"]').fill("15");
  await click("Review goal");
  await click("Edit");
  await page.locator('[name="objective"]').fill("Repair CSV export");
  await click("Review goal");
  await page.getByText("Repair CSV export", { exact: true }).waitFor();
  assert.equal(f.sdkCalls.length, 0);
  assert.equal(f.session.loopInterviewBrief.version, 2);
  assert.equal(await page.evaluate(function () { return document.body.scrollWidth <= innerWidth; }), true);
  await click("Start goal");
  await click("Pause");
  await page.getByText("Goal · Paused", { exact: true }).waitFor();
  assert.equal(f.sdkCalls.length, 1);
  assert.equal(f.session.autonomousRun.maxMinutes, 15);
  assert.deepEqual(f.permissionCalls, []);
  assert.equal(await page.locator("#input").inputValue(), "Repair export");
  await click("Stop");
  await page.getByText("Goal · Stopped", { exact: true }).waitFor();
  assert.equal(f.session.autonomousRun.state, "stopped");

  f.session.isProcessing = false;
  f.session.taskStopRequested = false;
  await page.evaluate(function () { window.setChat({ processing: false }); });
  await page.setViewportSize({ width: 1024, height: 760 });
  await click("Goal");
  await page.locator('[name="checks"]').fill("Export passes");
  await click("Review goal");
  await click("Start goal");
  await page.getByText("Goal · Working", { exact: true }).waitFor();
  var run = f.session.autonomousRun;
  await f.controller.getToolDefs(f.session)[0].handler({
    runId: run.id, status: "completed", summary: "Export checked", evidence: ["Fixture output"],
    criteria: [{ criterion: "Export passes", met: true, evidence: "CSV fixture passed" }]
  });
  f.session.isProcessing = false;
  f.controller.onTurnDone(f.session);
  await runtime.tick();
  assert.equal(run.state, "completed");
  await page.evaluate(function (value) {
    window.receiveState({ type: "autonomous_run_state", sessionId: 7, run: value });
  }, f.controller.project(run));
  await click("Show run details");
  assert.match(await page.locator("#autonomous-run-detail").innerText(), /CSV fixture passed/);
  assert.match(await page.locator("#autonomous-run-state").innerText(), /Driver reports complete/);
  assert.equal(f.sdkCalls.length, 2);
});

test("Goal history labels belong to server events and leave ordinary text intact", async function (t) {
  var host = await fixture.start(0);
  t.after(function () { host.server.close(); });
  var browser = await require("playwright").chromium.launch({ headless: true });
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(host.url);
  await page.addScriptTag({ url: "/vendor/markdown/marked.min.js" });
  await page.addScriptTag({ url: "/vendor/markdown/purify.min.js" });
  var rows = await page.evaluate(async function () {
    window.lucide = { createIcons: function () {} };
    var state = await import("/modules/store.js");
    var cards = await import("/modules/app-message-cards.js");
    state.store.set({ replayingHistory: true, cachedAllUsers: [] });
    function row(text, source) {
      cards.addUserMessage(text, null, null, null, null, null, null, source);
      var el = document.getElementById("messages").lastElementChild;
      return [el.querySelector(".dm-bubble-name").textContent, el.querySelector(".bubble").textContent];
    }
    return [
      row("[Draft a goal]\nFix export", "loop_interview"),
      row("[Approved Goal started]\n\nFix export", "loop_interview_run"),
      row("[Draft a goal]\nFix export"),
      row("[Draft a goal]", "loop_interview")
    ];
  });
  assert.deepEqual(rows[0], ["Goal draft", "Fix export"]);
  assert.deepEqual(rows[1], ["Goal started", "Fix export"]);
  assert.equal(rows[2][1], "[Draft a goal]\nFix export");
  assert.equal(rows[3][0], "Goal draft");
});
