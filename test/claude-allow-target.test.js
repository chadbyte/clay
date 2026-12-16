var test = require("node:test");
var assert = require("node:assert/strict");
var os = require("node:os");
var fs = require("node:fs");
var path = require("node:path");
var root = fs.mkdtempSync(path.join(os.tmpdir(), "clay-allow-"));
process.env.HOME = root;
process.env.CLAY_HOME = path.join(root, ".clay");
process.env.CLAY_INSTALL_CLAUDE_SETTINGS = "1";
test.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
var sessions = require("../lib/project-sessions");
var target = require("../lib/claude-allow-target");

test("allow rules use the live role and never fall back from an isolated account", function (t) {
  var user = { id: "a", role: "member" };
  var saves = 0;
  var homes = [];
  var reply;
  var users = {
    isMultiUser: function () { return true; },
    findUserById: function () { return user; },
    setClaudeUserAllowList: function (id, patterns) {
      saves++;
      return { ok: true, claudeUserAllowList: patterns };
    },
  };
  t.mock.method(require("../lib/yoke/claude-hook-installer"), "installAllowList", function (opts) {
    homes.push(opts.homeDirs);
    return { errors: [] };
  });
  function save(isolated) {
    var handler = sessions.attachSessions({
      cwd: root, sm: {}, sdk: {}, opts: {}, clients: new Set(), usersModule: users, osUsers: isolated,
      sendTo: function (ws, msg) { reply = msg; },
    });
    handler.handleSessionsMessage({ _clayUser: { id: "a", role: "admin", linuxUser: "stale" } },
      { type: "set_claude_user_allow_list", patterns: ["Read"] });
    return reply.ok;
  }
  assert.equal(save(false), false);
  assert.equal(save(true), false);
  user.linuxUser = "current";
  var mapped = null;
  t.mock.method(require("../lib/os-users"), "resolveOsUserInfo", function (name) {
    assert.equal(name, "current");
    return mapped;
  });
  assert.equal(save(true), false);
  assert.equal(saves, 0);
  mapped = { user: "current", home: path.join(root, "current") };
  assert.equal(save(true), true);
  user.role = "admin";
  assert.equal(save(false), true);
  user = null;
  assert.equal(save(false), false);
  assert.equal(saves, 2);
  assert.deepEqual(homes, [[mapped.home], [os.homedir()]]);
});

test("shared startup only reads administrator rules", function () {
  var admin = null;
  var users = {
    findAdmin: function () { return admin; },
    getClaudeUserAllowList: function (id) { assert.equal(id, "owner"); return ["Read"]; },
  };
  assert.deepEqual(target.sharedRules(users), []);
  admin = { id: "owner", role: "admin" };
  assert.deepEqual(target.sharedRules(users), ["Read"]);
});
