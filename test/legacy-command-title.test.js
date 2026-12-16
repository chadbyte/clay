var test = require("node:test");
var assert = require("node:assert/strict");
var legacy = require("../lib/yoke/legacy-sessions");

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
  assert.equal(legacy.metadata([user("hi")], __filename), null);
});

test("explicit Claude titles take precedence over generated titles and prompts", function () {
  var events = [user("Question"), { type: "ai-title", aiTitle: "Generated" }];
  assert.equal(title(events), "Generated");
  events.push({ type: "custom-title", customTitle: "Chosen" }, { type: "ai-title", aiTitle: "Later" });
  assert.equal(title(events), "Chosen");
});
