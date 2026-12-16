var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");

var testHome = fs.mkdtempSync(path.join(os.tmpdir(), "clay-legacy-title-home-"));
test.after(function () { fs.rmSync(testHome, { recursive: true, force: true }); });
process.env.HOME = testHome;
process.env.USERPROFILE = testHome;
process.env.CLAY_HOME = path.join(testHome, ".clay");
process.env.CLAY_CONFIG = path.join(process.env.CLAY_HOME, "daemon.json");
// Clay's config loader otherwise prefers the original user's home under sudo.
delete process.env.SUDO_USER;
delete process.env.SUDO_HOME;

var legacy = require("../lib/yoke/legacy-sessions");
var createSessionManager = require("../lib/sessions").createSessionManager;

function user(content, isMeta) {
  return { type: "user", isMeta: isMeta, message: { role: "user", content: content } };
}
function title(events) { return legacy.metadata(events, __filename).title; }

test("imported command titles skip bookkeeping and preserve user arguments", function () {
  var command = "<command-name>/plan</command-name> <command-message>plan</command-message>\n" +
    "<command-args>review\n changes</command-args>";
  var notice = user("<local-command-caveat>ignore</local-command-caveat>");
  notice.timestamp = "2026-01-01T00:00:00Z";
  var events = [notice, user("generated", true), user([{ type: "text", text: command }])];
  assert.equal(title(events), "/plan review changes");
  assert.equal(legacy.metadata(events, __filename).createdAt, Date.parse(notice.timestamp));
  assert.equal(title([notice, user("Please explain <div>")]), "Please explain <div>");
  assert.equal(title([user("<command-name>/help</command-name>")]), "/help");
  assert.equal(title([notice]), "Imported CLI session");
  assert.equal(title([user("x".repeat(61))]), "x".repeat(57) + "...");
});

test("explicit Claude titles take precedence over generated titles and prompts", function () {
  var events = [user("Question"), { type: "ai-title", aiTitle: "Generated" }];
  assert.equal(title(events), "Generated");
  events.push({ type: "custom-title", customTitle: "Chosen" }, { type: "ai-title", aiTitle: "Later" });
  assert.equal(title(events), "Chosen");
});

function importedTitle(t, events) {
  var root = fs.mkdtempSync(path.join(testHome, "clay-import-title-"));
  t.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
  var cli = path.join(root, "cli");
  fs.mkdirSync(cli);
  var id = "30440eec-6986-4af9-b2fa-672035e30da9";
  fs.writeFileSync(path.join(cli, id + ".jsonl"), events.map(JSON.stringify).join("\n"));
  var manager = createSessionManager({
    cwd: path.join(root, "project"),
    sessionsBase: path.join(root, "sessions"),
    cliSessionsDir: cli,
    send: function () {},
  });
  var session = Array.from(manager.sessions.values()).find(function (entry) { return entry.cliSessionId === id; });
  return session && session.title;
}

test("import searches beyond the opening chunk for the first meaningful prompt", function (t) {
  assert.equal(importedTitle(t, [
    user("<local-command-caveat>notice</local-command-caveat>"),
    user("[Request interrupted by user]"),
    { type: "summary", text: "x".repeat(100 * 1024) },
    user("<local-command-stdout>ignored</local-command-stdout>"),
    user([{ type: "image" }, { type: "text", text: "<command-name>/plan</command-name><command-args>café changes</command-args>" }]),
    user("Later prompt"),
  ]), "/plan café changes");
});

test("saved title lookup reaches the transcript tail and prefers the latest custom title", function (t) {
  var filler = { type: "summary", text: "x".repeat(300 * 1024) };
  assert.equal(importedTitle(t, [
    user("First prompt"),
    { type: "custom-title", customTitle: "Old custom title" },
    filler,
    { type: "custom-title", customTitle: "Outside both title windows" },
    filler,
    { type: "custom-title", customTitle: "New custom title" },
    { type: "ai-title", aiTitle: "Newer generated title" },
  ]), "New custom title");
  assert.equal(importedTitle(t, [
    user("First prompt"), filler, { type: "ai-title", aiTitle: "Title at end of file" },
  ]), "Title at end of file");
  assert.equal(importedTitle(t, [
    user("First prompt"), filler, { type: "custom-title", customTitle: "Outside both title windows" }, filler,
  ]), "First prompt");
});

test("a complete SDK warmup is still skipped on import", function (t) {
  assert.equal(importedTitle(t, [user("hi"), user("[Request interrupted by user]")]), undefined);
});
