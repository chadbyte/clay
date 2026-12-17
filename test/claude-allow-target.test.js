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
  t.mock.method(target, "install", function (destination) {
    homes.push(destination.home);
    return { effective: true };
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
  mapped = { user: "current", uid: 101, gid: 102, home: path.join(root, "current") };
  assert.equal(save(true), true);
  user.role = "admin";
  assert.equal(save(false), true);
  user = null;
  assert.equal(save(false), false);
  assert.equal(saves, 2);
  assert.deepEqual(homes, [mapped.home, os.homedir()]);
});

test("two administrators edit one shared list and restart installs the latest save", function () {
  var data = { users: [
    { id: "member", role: "user", claudeUserAllowList: ["Member"] },
    { id: "first", role: "admin", claudeUserAllowList: ["Legacy"] },
    { id: "second", role: "admin" },
  ] };
  function reload() {
    return require("../lib/users-preferences").attachPreferences({
      loadUsers: function () { return structuredClone(data); },
      saveUsers: function (next) { data = next; },
    });
  }
  var users = reload();
  users.findUserById = function (id) { return data.users.find(function (user) { return user.id === id; }); };
  users.isMultiUser = function () { return true; };
  var reply;
  var handler = sessions.attachSessions({
    cwd: root, sm: {}, sdk: {}, opts: {}, clients: new Set(), usersModule: users, osUsers: false,
    sendTo: function (ws, msg) { reply = msg; },
  });
  function dispatch(id, type, patterns) {
    handler.handleSessionsMessage({ _clayUser: { id: id } }, { type: type, patterns: patterns });
    return reply;
  }
  assert.deepEqual(users.getSharedClaudeAllowList(), ["Legacy"]);
  assert.equal(dispatch("second", "set_claude_user_allow_list", ["Example", "Example"]).effective, true);
  assert.deepEqual(dispatch("first", "get_claude_allow_list").user, ["Example"]);
  assert.deepEqual(dispatch("member", "get_claude_allow_list").user, []);
  assert.ok(users.setClaudeUserAllowList("member", ["Member"], true).error);
  assert.deepEqual(reload().getClaudeUserAllowList("first"), ["Legacy"]);
  var file = path.join(root, ".claude", "settings.json");
  fs.unlinkSync(file);
  var result = target.installStartup(reload(), false, "http://127.0.0.1:2633/api/tui-notify");
  assert.equal(result.errors, 0);
  var allow = JSON.parse(fs.readFileSync(file, "utf8")).permissions.allow;
  assert.ok(allow.includes("Example"));
  assert.ok(!allow.includes("Legacy") && !allow.includes("Member"));
  assert.equal(dispatch("first", "set_claude_user_allow_list", []).effective, true);
  assert.deepEqual(reload().getSharedClaudeAllowList(), []);
});

test("isolated startup skips missing and invalid mappings without touching the daemon home", function (t) {
  var file = path.join(root, ".claude", "settings.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "{}");
  t.mock.method(require("../lib/os-users"), "resolveOsUserInfo", function (name) {
    if (name === "missing") throw new Error("unknown user");
    return { uid: 0, gid: 0, user: name, home: root };
  });
  var users = { getAllUsers: function () { return [{}, { linuxUser: "missing" }, { linuxUser: "root" }]; } };
  assert.deepEqual(target.installStartup(users, true, "http://127.0.0.1:2633/api/tui-notify"),
    { hooks: 0, rules: 0, errors: 0 });
  assert.equal(fs.readFileSync(file, "utf8"), "{}");
});

test("mapped installer runs under the requested uid and gid with private new files", function (t) {
  if (!process.getuid) return t.skip("POSIX identities unavailable");
  var uid = process.getuid() || 65534;
  var gid = process.getgid() || 65534;
  var home = fs.mkdtempSync(path.join(os.tmpdir(), "clay-mapped-"));
  t.after(function () { fs.rmSync(home, { recursive: true, force: true }); });
  if (process.getuid() === 0) fs.chownSync(home, uid, gid);
  var result = target.install({ uid: uid, gid: gid, home: home }, ["Example"], "http://127.0.0.1:2633/api/tui-notify");
  assert.equal(result.effective, true);
  assert.equal(result.hooks, 1);
  var stat = fs.statSync(path.join(home, ".claude", "settings.json"));
  assert.equal(stat.uid, uid);
  assert.equal(stat.mode & 0o077, 0);
});
