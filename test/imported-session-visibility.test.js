var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var test = require("node:test");

var home = fs.mkdtempSync(path.join(os.tmpdir(), "clay-import-visibility-"));
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAY_HOME = path.join(home, "clay");
process.env.CLAY_CONFIG = path.join(home, "clay", "daemon.json");
delete process.env.SUDO_USER;
delete process.env.SUDO_HOME;
test.after(function () { fs.rmSync(home, { recursive: true, force: true }); });

var createSessionManager = require("../lib/sessions").createSessionManager;
var permissions = require("../lib/users-permissions").attachPermissions({
  findUserById: function (id) { return ["owner", "member"].includes(id) ? { id: id, role: "member" } : null; },
});

function access(overrides) {
  return Object.assign({
    ownerId: "owner", importedSessionVisibility: "inherit", sessionVisibilityDefault: "shared",
  }, overrides);
}

function fixture(t, opts) {
  var cwd = fs.realpathSync(fs.mkdtempSync(path.join(home, "project-")));
  t.after(function () { fs.rmSync(cwd, { recursive: true, force: true }); });
  var cli = path.join(cwd, "native");
  fs.mkdirSync(cli);
  return {
    load: function () {
      return createSessionManager(Object.assign({
        cwd: cwd, sessionsBase: path.join(cwd, "sessions"), cliSessionsDir: cli,
        createInitialSession: false, send: function () {},
      }, opts));
    },
    cwd: cwd,
    writeStartup: function (id, overrides) {
      fs.writeFileSync(path.join(cli, id + ".jsonl"), [
        Object.assign({ type: "user", cwd: cwd, entrypoint: "cli", sessionId: id, timestamp: "2026-12-01T01:00:00Z", message: { role: "user", content: "Inspect visibility settings" } }, overrides),
        { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Done" }] } },
      ].map(JSON.stringify).join("\n") + "\n");
    },
  };
}

function row(vendor, id, title) {
  var when = Date.now() - 2000;
  return {
    vendor: vendor, id: id, title: title || "External session", createdAt: when, lastActivity: when,
    history: [{ type: "user_message", text: "External input" }],
  };
}

function find(sm, id) {
  var session = Array.from(sm.sessions.values()).find(function (candidate) { return candidate.cliSessionId === id; });
  assert.ok(session, "Missing imported session " + id);
  return session;
}

function record(sm, session) {
  return fs.readFileSync(path.join(sm.sessionsDir, (session._sessionRecordId || session.cliSessionId) + ".jsonl"), "utf8");
}

function verify(sm, id, expected) {
  var session = find(sm, id);
  assert.equal(session.adopted, true);
  assert.equal(session.sessionVisibility, expected);
  var meta = JSON.parse(record(sm, session).split("\n")[0]);
  assert.equal(meta.sessionVisibility, expected);
  assert.equal(meta.sessionVisibilityExplicit, expected === "shared" ? true : undefined);
  assert.equal(permissions.canAccessSession("member", session, { visibility: "public" }), expected === "shared");
  return session;
}

test("legacy startup and live imports persist independently and reload without changing earlier visibility", function (t) {
  var current = access();
  var f = fixture(t, { adoptOwnerId: "owner", getImportAccess: function () { return current; } });
  var external = "11111111-2222-4333-8444-555555555555";
  f.writeStartup(external);
  var sm = f.load();
  var startup = verify(sm, external, "shared");
  assert.equal(startup.ownerId, "owner");
  var startupBefore = record(sm, startup);

  assert.equal(sm.adoptDiscovered("codex", [row("codex", "codex-shared")], "owner"), 1);
  var codex = verify(sm, "codex-shared", "shared");
  assert.equal(codex.history[0].text, "External input");
  var codexBefore = record(sm, codex);

  current = access({ importedSessionVisibility: "private" });
  assert.equal(sm.adoptDiscovered("kiro", [row("kiro", "kiro-private")], "owner"), 1);
  verify(sm, "kiro-private", "private");
  current = access({ sessionVisibilityDefault: "private" });
  assert.equal(sm.adoptDiscovered("muse", [row("muse", "muse-private")], "owner"), 1);
  verify(sm, "muse-private", "private");
  assert.equal(record(sm, startup), startupBefore);
  assert.equal(record(sm, codex), codexBefore);

  var reloaded = f.load();
  assert.equal(reloaded.sessions.size, 4);
  assert.equal(verify(reloaded, external, "shared").ownerId, "owner");
  assert.equal(verify(reloaded, "codex-shared", "shared").history[0].text, "External input");
  verify(reloaded, "kiro-private", "private");
  verify(reloaded, "muse-private", "private");
});

test("each new adoption resolves fresh access even inside one vendor batch", function (t) {
  var reads = 0;
  var f = fixture(t, { getImportAccess: function () {
    reads++;
    return reads === 1 ? access() : access({ ownerId: "new-owner" });
  } });
  var sm = f.load();
  assert.equal(sm.adoptDiscovered("codex", [row("codex", "one"), row("codex", "two")], "owner"), 2);
  assert.equal(reads, 2);
  verify(sm, "one", "shared");
  assert.equal(verify(sm, "two", "private").ownerId, "owner");
});

test("worktree imports use the effective inherited settings and honour a paused worktree", function (t) {
  var inherited = access({ slug: "parent--topic", isWorktree: true, parentSlug: "parent" });
  var f = fixture(t, { getImportAccess: function () { return inherited; } });
  var sm = f.load();
  assert.equal(sm.adoptDiscovered("opencode", [row("opencode", "before-pause")], "owner"), 1);
  verify(sm, "before-pause", "shared");
  inherited = Object.assign({}, inherited, { lifecycleExecutionPaused: true });
  assert.equal(sm.adoptDiscovered("opencode", [row("opencode", "while-paused")], "owner"), 1);
  verify(sm, "while-paused", "private");
});

test("both paths fail private when access is unavailable, untrusted or lacks explicit opt-in", function (t) {
  var startup = "aaaaaaaa-2222-4333-8444-555555555555";
  var scenarios = [
    { name: "missing provider" },
    { name: "unavailable access", get: function () { return null; } },
    { name: "throwing access", get: function () { throw new Error("Unavailable"); } },
    { name: "unknown access owner", get: function () { return access({ ownerId: null }); } },
    { name: "owner mismatch", get: function () { return access({ ownerId: "different" }); } },
    { name: "unknown adopted owner", owner: null, get: access },
    { name: "blank owner", owner: " ", get: function () { return access({ ownerId: " " }); } },
    { name: "recovery", get: function () { return access({ ownershipRecovery: "required" }); } },
    { name: "paused", get: function () { return access({ lifecycleExecutionPaused: true }); } },
    { name: "access error", get: function () { return access({ error: "Unavailable" }); } },
    { name: "Mate access", get: function () { return access({ isMate: true }); } },
    { name: "omitted import preference", get: function () { return access({ importedSessionVisibility: undefined }); } },
    { name: "explicit opt-out", get: function () { return access({ importedSessionVisibility: "private" }); } },
  ];
  scenarios.forEach(function (scenario) {
    var owner = scenario.owner === undefined ? "owner" : scenario.owner;
    var f = fixture(t, { adoptOwnerId: owner, getImportAccess: scenario.get });
    f.writeStartup(startup);
    var sm = f.load();
    assert.equal(sm.adoptDiscovered("codex", [row("codex", "new")], owner), 1, scenario.name);
    assert.equal(find(sm, startup).sessionVisibility, "private", scenario.name + " startup");
    assert.equal(find(sm, "new").sessionVisibility, "private", scenario.name + " live");
    verify(sm, startup, "private");
    verify(sm, "new", "private");
  });
});

test("Mate managers keep startup imports private and decline live imports", function (t) {
  var f = fixture(t, { isMate: true, adoptOwnerId: "owner", getImportAccess: access });
  var startup = "bbbbbbbb-2222-4333-8444-555555555555";
  f.writeStartup(startup);
  var sm = f.load();
  assert.equal(verify(sm, startup, "private").ownerId, null);
  assert.equal(sm.adoptDiscovered("codex", [row("codex", "new")], "owner"), 0);
});

test("incomplete session loading cannot grant new visibility", function (t) {
  var f = fixture(t, { adoptOwnerId: "owner", getImportAccess: access });
  var startup = "cccccccc-2222-4333-8444-555555555555";
  fs.writeFileSync(path.join(f.load().sessionsDir, "bad.jsonl"), "{");
  f.writeStartup(startup);
  var sm = f.load();
  assert.equal(sm.sessionLoadUncertain(), true);
  verify(sm, startup, "private");
  assert.equal(sm.adoptDiscovered("codex", [row("codex", "new")], "owner"), 1);
  verify(sm, "new", "private");
});

test("startup skips foreign and private transcripts and keeps unverified legacy imports private", function (t) {
  var f = fixture(t, { adoptOwnerId: "owner", getImportAccess: access });
  var id = "12345678-2222-4333-8444-555555555555";
  var other = f.cwd.replace("project-", "project_");
  assert.equal(require("../lib/utils").encodeCwd(other), require("../lib/utils").encodeCwd(f.cwd));
  [{ cwd: other }, { private: true }, { isSidechain: true }, { entrypoint: "sdk" },
    { sessionId: "other" }, { source: "clay" }].forEach(function (overrides) {
    f.writeStartup(id, overrides);
    assert.equal(f.load().sessions.size, 0);
  });
  f.writeStartup(id, { cwd: undefined, entrypoint: undefined });
  verify(f.load(), id, "private");
});

test("colliding project folders cannot reload each other's shared imports", function (t) {
  var f = fixture(t, { adoptOwnerId: "owner", getImportAccess: access });
  var other = f.cwd.replace("project-", "project_");
  fs.mkdirSync(other);
  var id = "12345678-2222-4333-8444-555555555555";
  f.writeStartup(id);
  var sm = f.load();
  verify(sm, id, "shared");
  sm.adoptDiscovered("codex", [row("codex", "live")], "owner");
  var sibling = createSessionManager({
    cwd: other, sessionsBase: path.join(f.cwd, "sessions"), cliSessionsDir: path.join(f.cwd, "native"),
    createInitialSession: false, send: function () {}, adoptOwnerId: "owner", getImportAccess: access,
  });
  assert.equal(sibling.sessionsDir, sm.sessionsDir);
  assert.equal(sibling.sessions.size, 0);
  assert.equal(f.load().sessions.size, 2);
});
