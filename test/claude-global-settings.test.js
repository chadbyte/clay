var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var home = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "clay-global-"));
process.env.HOME = home;
process.env.CLAY_HOME = path.join(home, ".clay");
test.after(function () { fs.rmSync(home, { recursive: true, force: true }); });
var installer = require("../lib/yoke/claude-hook-installer");

test("global Claude settings require explicit operator opt-in, including after restart", function () {
  var file = path.join(home, ".claude", "settings.json");
  var opts = { homeDirs: [home], notifyUrl: "http://127.0.0.1:2633/api/tui-notify" };
  function install() {
    installer.installNotificationHook(opts);
    installer.installAllowList(opts);
  }
  delete process.env.CLAY_INSTALL_CLAUDE_SETTINGS;
  install();
  assert.equal(fs.existsSync(file), false);
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, '{"theme":"dark"}');
  process.env.CLAY_INSTALL_CLAUDE_SETTINGS = "0";
  install();
  assert.equal(fs.readFileSync(file, "utf8"), '{"theme":"dark"}');
  process.env.CLAY_INSTALL_CLAUDE_SETTINGS = "1";
  install();
  var saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(saved.theme, "dark");
  assert.ok(saved.hooks.Notification.length);
  assert.ok(saved.permissions.allow.length);
  delete process.env.CLAY_INSTALL_CLAUDE_SETTINGS;
  fs.writeFileSync(file, "{}");
  install();
  assert.equal(fs.readFileSync(file, "utf8"), "{}");
});

test("a settings message cannot opt the operator in or persist rules", function () {
  delete process.env.CLAY_INSTALL_CLAUDE_SETTINGS;
  var reply;
  var handler = require("../lib/project-sessions").attachSessions({
    cwd: home, sm: {}, sdk: {}, opts: {}, clients: new Set(),
    usersModule: { isMultiUser: function () { return true; } },
    sendTo: function (ws, msg) { reply = msg; },
  });
  handler.handleSessionsMessage({ _clayUser: { id: "a" } },
    { type: "set_claude_user_allow_list", enabled: true, patterns: ["Read"] });
  assert.equal(reply.ok, false);
  assert.match(reply.error, /server operator/);
});
