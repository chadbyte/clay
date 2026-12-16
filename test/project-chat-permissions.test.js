var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var home = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "clay-permissions-"));
process.env.HOME = home;
process.env.CLAY_HOME = path.join(home, ".clay");
delete process.env.SUDO_USER;
delete process.env.SUDO_HOME;
test.after(function () { fs.rmSync(home, { recursive: true, force: true }); });
var attach = require("../lib/project-sessions").attachSessions;

function fixture(slug, change) {
  var replies = [];
  var user = { id: "alice" };
  var ws = { _clayUser: user };
  var chat = { localId: 7, mode: "gui", vendor: "codex", ownerId: user.id, permissionMode: "default" };
  var sm = { sessions: new Map([[7, chat]]), defaultVendor: "codex", sendToSession: function () {} };
  var ctx = {
    slug: slug, cwd: "/" + slug, sm: sm, clients: new Set([ws]), sdk: {},
    getProjectAccess: function () { return { ownerId: "alice" }; },
    usersModule: {
      isMultiUser: function () { return true; },
      findUserById: function (id) { return id === "alice" || id === "bob" ? { id: id } : null; },
      canAccessProject: function () { return true; },
      canAccessSession: function (id, session) { return session.ownerId === id; },
    },
    opts: {
      canAccessProjectSlug: function (id, target) { return target === "second"; },
      onGetProjectAccess: function () { return { ownerId: "alice" }; },
      chatProjectDirectory: function (target) { return "/" + target; },
    },
    fullAccessService: { setMode: change || function (session, mode) { session.permissionMode = mode; } },
    sendTo: function (socket, msg) { replies.push(msg); },
  };
  var handler = attach(ctx);
  function request(preference, project, revision) {
    if (preference && revision === undefined) revision = request(null, project).revision;
    handler.handleSessionsMessage(ws, { type: preference ? "set_chat_permissions" : "get_chat_permissions",
      slug: project || slug, revision: revision, requestId: "read", preference: preference, userId: "bob" });
    return replies.pop();
  }
  async function select() {
    handler.handleSessionsMessage(ws, { type: "set_permission_mode", projectSlug: slug, sessionId: 7,
      mode: "bypassPermissions", chatPreferenceRevision: request().revision, requestId: "choose", chatPreference: { mode: "bypassPermissions", ask: false } });
    await new Promise(function (resolve) { setImmediate(resolve); });
    return replies.pop();
  }
  return { request: request, select: select, ctx: ctx, ws: ws, chat: chat, mode: function () { return handler.newChatPermissionMode(ws); } };
}

test("project settings follow the signed-in user, selected project and directory", function () {
  var first = fixture("first");
  assert.equal(first.request({ mode: "bypassPermissions", ask: false }, "second").ok, true);
  assert.equal(first.mode(), null);
  assert.equal(first.request({ mode: "bypassPermissions" }, "private").ok, false);
  var second = fixture("second");
  assert.equal(second.mode(), "bypassPermissions");
  assert.equal(second.chat.permissionMode, "default");
  second.ws._clayUser = { id: "bob" };
  assert.deepEqual(second.request().preference, { mode: "inherit", ask: true });
  second.ws._clayUser = { id: "alice" };
  assert.deepEqual(second.request({ mode: "default" }).preference, { mode: "default", ask: false });
  assert.deepEqual(second.request({ ask: true }).preference, { mode: "default", ask: true });
  second.ctx.cwd = "/different";
  assert.equal(second.mode(), null);
});

test("invalid, revoked and missing identities cannot grant a future permission", function () {
  var f = fixture("blocked");
  [ {}, { mode: "anything" }, { ask: "false" } ].forEach(function (bad) { assert.equal(f.request(bad).ok, false); });
  f.ctx.usersModule.canAccessProject = function () { return false; };
  assert.equal(f.request({ mode: "bypassPermissions" }).ok, false);
  f.ws._clayUser = null;
  assert.equal(f.mode(), null);
  assert.equal(f.request().ok, false);
});

test("a failed live change cannot save YOLO or suppress the next question", async function () {
  var f = fixture("failure", function () { throw new Error("declined"); });
  assert.equal((await f.select()).ok, false);
  assert.deepEqual(f.request().preference, { mode: "inherit", ask: true });
});

test("revocation during a live change reports a partial result without saving", async function () {
  var f = fixture("revoked", function (session, mode) {
    session.permissionMode = mode;
    f.ctx.usersModule.canAccessProject = function () { return false; };
  });
  var reply = await f.select();
  assert.equal(reply.ok, true);
  assert.match(reply.preferenceError, /could not be saved/);
  assert.equal(fixture("revoked").mode(), null);
});

test("single-user defaults survive reopening and never override a forced mode or Mate", async function () {
  var f = fixture("personal");
  f.chat.ownerId = null;
  f.ws._clayUser = null;
  f.ctx.usersModule.isMultiUser = function () { return false; };
  assert.equal((await f.select()).ok, true);
  var next = fixture("personal");
  next.ctx.usersModule.isMultiUser = function () { return false; };
  assert.equal(next.mode(), "bypassPermissions");
  next.ctx.dangerouslySkipPermissions = true;
  assert.equal(next.mode(), null);
  next.ctx.dangerouslySkipPermissions = false;
  next.ctx.isMate = true;
  assert.equal(next.mode(), null);
});

test("a delayed YOLO acknowledgement cannot undo a newer Ask reset to identical values", async function () {
  var release;
  var first = fixture("delayed", function (session, mode) {
    return new Promise(function (resolve) {
      release = function () { session.permissionMode = mode; resolve(); };
    });
  });
  var second = fixture("delayed");
  var saved = second.request({ mode: "default", ask: true });
  var pending = first.select();
  assert.equal(second.request({ mode: "default", ask: true }).ok, true);
  release();
  var reply = await pending;
  assert.equal(reply.ok, true);
  assert.match(reply.preferenceError, /could not be saved/);
  assert.equal(first.chat.permissionMode, "bypassPermissions");
  assert.equal(first.request({ ask: false }, null, saved.revision).ok, false);
  assert.deepEqual(second.request().preference, { mode: "default", ask: true });
});
