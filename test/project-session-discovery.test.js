var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var root = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'clay-discovery-')));
test.after(function () { fs.rmSync(root, { recursive: true, force: true }); });
process.env.HOME = process.env.USERPROFILE = root;
process.env.CLAY_HOME = path.join(root, '.clay');
process.env.CLAY_CONFIG = path.join(root, '.clay', 'daemon.json');
delete process.env.SUDO_USER;
delete process.env.SUDO_HOME;
var manager = require('../lib/sessions').createSessionManager;
var attach = require('../lib/project-session-discovery').attach;
var yoke = require('../lib/yoke');
var discovery = yoke.sessionDiscovery;
var native = require('../lib/yoke/discover-native');

function fixture(t) {
  var cwd = fs.mkdtempSync(path.join(root, 'project-'));
  var sent = [];
  function load() {
    return manager({ createInitialSession: false, cwd: cwd, sessionsBase: path.join(root, 'sessions'), send: function (msg) { sent.push(msg); } });
  }
  var sm = load();
  var ctx = { cwd: cwd, home: root, sm: sm, adapters: {}, clients: new Set([{ readyState: 1 }]),
    users: { isMultiUser: function () { return false; } } };
  var service = attach(ctx);
  t.after(service.destroy);
  return { ctx: ctx, load: load, sent: sent, service: service, sm: sm };
}
function row(vendor) {
  return { id: 'same-id', vendor: vendor, title: 'External', createdAt: 1234, lastActivity: 4567,
    history: [{ type: 'user_message', text: 'Question' }, { type: 'delta', text: 'Reply' }] };
}

test('every registered vendor explicitly declares a discovery transport', function () {
  assert.deepEqual(Object.keys(yoke.VENDOR_REGISTRY).sort(), yoke.DEFAULT_VENDOR_ORDER.slice().sort());
  for (var entry of Object.values(yoke.VENDOR_REGISTRY)) {
    assert.ok(['claude-files', 'codex-rollouts', 'acp', 'msp', 'local'].includes(entry.sessionDiscovery), entry.displayName);
  }
  assert.deepEqual(discovery.readSession({ history: [{ type: 'tool_start' }, { type: 'delta', text: 'OK', id: 'foreign' }] }),
    [{ type: 'delta', text: 'OK' }]);
});

test('native discovery filters workspace and child sessions and bounds ACP pagination', async function (t) {
  var f = fixture(t), cwd = f.ctx.cwd, requests = [];
  var connection = { started: true, send: async function (method, params) {
    requests.push([method, params]);
    return { sessions: [{ sessionId: 'a', title: 'First', cwd: cwd }, { sessionId: 'bad', title: 'Foreign', cwd: root },
      { sessionId: 'b', title: 'Child', cwd: cwd, parentSessionId: 'a' },
      { sessionId: '../unsafe', title: 'Bad ID', cwd: cwd }], nextCursor: 'same' };
  } };
  for (var vendor of ['grok', 'kimi', 'junie', 'kiro', 'opencode', 'qwen', 'copilot']) {
    var adapter = { vendor: vendor, listSessions: function (opts) { return native.listAcp(connection, cwd, opts); } };
    var opts = { adapter: adapter, cwd: cwd, home: root, env: {}, signal: new AbortController().signal, known: new Set(), deleted: new Set() };
    var rows = await discovery.listSessions(vendor, opts);
    assert.deepEqual(rows.map(function (r) { return r.id; }), ['a']);
    assert.equal(rows[0].vendor, vendor);
  }
  assert.equal(requests.length, 14);
  assert.deepEqual(requests[1], ['session/list', { cwd: cwd, cursor: 'same' }]);
  opts.adapter = { vendor: 'muse', binaryPath: 'fixture', sdkPromise: {}, listSessions: async function () {
    return [{ workspaceRoot: cwd, sessionId: 'm1', firstUserPrompt: 'Question' },
      { workspaceRoot: root, sessionId: 'm2', firstUserPrompt: 'Foreign' },
      { workspaceRoot: cwd, sessionId: 'm3', firstUserPrompt: 'Own', createdByClient: { name: 'clay' } }];
  } };
  assert.deepEqual((await discovery.listSessions('muse', opts)).map(function (r) { return r.id; }), ['m1']);
});

test('live imports stay private and inactive, survive restart and honour per-vendor deletion', function (t) {
  var f = fixture(t), sm = f.sm;
  var before = sm.getActiveSession();
  assert.equal(sm.adoptDiscovered('codex', [row('codex'), row('codex')], null), 1);
  assert.equal(sm.getActiveSession(), before);
  assert.equal(f.sent.filter(function (msg) { return msg.type === 'session_list'; }).length, 1);
  assert.equal(sm.adoptDiscovered('kiro', [row('kiro')], null), 1);
  sm = f.load();
  assert.equal(sm.sessions.size, 2);
  var first = Array.from(sm.sessions.values()).find(function (item) { return item.vendor === 'codex'; });
  assert.equal(first.mode, 'gui');
  assert.equal(first.sessionVisibility, 'private');
  assert.equal(first.history[1].text, 'Reply');
  sm.deleteSessionQuiet(first.localId);
  sm = f.load();
  assert.equal(sm.adoptDiscovered('codex', [row('codex')], null), 0);
  assert.equal(sm.sessions.size, 1);
  assert.ok(sm.discoveryState('kiro').known.has('same-id'));
  assert.ok(!sm.discoveryState('kiro').deleted.has('same-id'));
});

test('disconnect, owner change and teardown discard late provider data', async function (t) {
  for (var scenario of ['disconnect', 'owner', 'destroy']) {
    var f = fixture(t), ctx = f.ctx, finish, started, calls = 0;
    var ready = new Promise(function (resolve) { started = resolve; });
    var result = new Promise(function (resolve) { finish = resolve; });
    ctx.discovery = {
      watchSessions: function () { return function () {}; },
      listSessions: function () { calls++; started(); return result; },
    };
    var service = attach(ctx);
    service.sync();
    service.sync();
    await Promise.race([ready, require('node:timers/promises').setTimeout(1000)]);
    assert.equal(calls, 1);
    if (scenario === 'disconnect') { ctx.clients.clear(); service.sync(); }
    if (scenario === 'owner') ctx.users.isMultiUser = function () { return true; };
    if (scenario === 'destroy') service.destroy();
    finish([row('claude')]);
    await require('node:timers/promises').setImmediate();
    assert.equal(f.sm.sessions.size, 0);
    service.destroy();
  }
});

test('no daemon home discovery for Mates, mapped accounts or shared installations', function (t) {
  var ctx = fixture(t).ctx;
  ctx.discovery = { watchSessions: function () { assert.fail('unexpected watcher'); } };
  var service = attach(ctx);
  ctx.isMate = true;
  service.sync();
  ctx.isMate = false;
  ctx.osUsers = true;
  service.sync();
  ctx.osUsers = false;
  ctx.users = { isMultiUser: function () { return true; }, getAllUsers: function () { return [{}, {}]; } };
  service.sync();
  service.destroy();
});

test('ACP listing uses the existing negotiated connection and never creates a session on failed resume', async function (t) {
  var make = require('../lib/yoke/adapters/acp').createAcpAdapter;
  var calls = [], enabled = true;
  function Manager() {}
  Manager.prototype.start = function () { this.started = true; };
  Manager.prototype.stop = function () { this.started = false; };
  Manager.prototype.addRequestHandler = function () {};
  Manager.prototype.send = async function (method, params) {
    calls.push(method);
    if (method === 'initialize') return { protocolVersion: 1,
      agentCapabilities: enabled ? { loadSession: true, sessionCapabilities: { list: {} } } : {} };
    assert.equal(method, 'session/list');
    assert.equal(params.cwd, root);
    return { sessions: [{ sessionId: 'external-id', title: 'External', cwd: root }] };
  };
  function create() {
    var adapter = make('junie', { _profile: { displayName: 'Fixture' }, _binaryPath: 'fixture',
      _AcpProcessManagerCtor: Manager, cwd: root });
    t.after(function () { return adapter.shutdown(); });
    return adapter;
  }
  var adapter = create();
  assert.deepEqual(await adapter.listSessions({ dir: root }), []);
  assert.deepEqual(calls, []);
  assert.equal((await adapter.init()).capabilities.sessionListing, true);
  assert.equal((await adapter.listSessions({ dir: root }))[0].sessionId, 'external-id');
  assert.deepEqual(await adapter.listSessions({ dir: path.dirname(root) }), []);
  enabled = false;
  var unsupported = create();
  assert.equal((await unsupported.init()).capabilities.sessionListing, false);
  assert.deepEqual(await unsupported.listSessions({ dir: root }), []);
  await assert.rejects(unsupported.createQuery({ resumeSessionId: 'external-id', requireExistingSession: true }), /cannot resume/);
  assert.deepEqual(calls, ['initialize', 'session/list', 'initialize']);
});

test('Codex asks only for CLI threads and checks each returned identity and directory', async function () {
  var sample = { id: 'thread', source: 'cli', cwd: root, preview: 'Hello', createdAt: 123, updatedAt: 128 };
  var server = { started: true, send: async function (method, params) {
    assert.equal(method, 'thread/list');
    assert.deepEqual(params.sourceKinds, ['cli']);
    assert.equal(params.cwd, root);
    return { data: [{}, { source: 'appServer' }, { parentThreadId: 'x' }, { cwd: '/' }, { ephemeral: true }]
      .map(function (extra) { return Object.assign({}, sample, extra); }) };
  } };
  assert.deepEqual(await native.listThreads(server, root, { dir: root }),
    [{ sessionId: 'thread', title: 'Hello', cwd: root, createdAt: 123000, updatedAt: 128000 }]);
});

test('resuming an adopted session requires the original provider and exact native ID', async function () {
  var calls = [];
  var adapter = { vendor: 'codex', createQuery: function (opts) { calls.push(opts); } };
  var session = { vendor: 'codex', cliSessionId: 'a' };
  await assert.rejects(discovery.resumeSession(adapter, session, { resumeSessionId: 'b' }));
  await assert.rejects(discovery.resumeSession({ vendor: 'kiro' }, session, { resumeSessionId: 'a' }));
  await discovery.resumeSession(adapter, session, { resumeSessionId: 'a' });
  assert.deepEqual(calls, [{ resumeSessionId: 'a', requireExistingSession: true }]);
});

test('late CLI titles update only untouched imports', function (t) {
  var f = fixture(t), item = row('claude');
  item.lastActivity = Date.now();
  f.sm.adoptDiscovered('claude', [item], null);
  var session = Array.from(f.sm.sessions.values())[0];
  item.title = 'Saved title';
  f.sm.adoptDiscovered('claude', [item], null);
  assert.equal(session.title, 'Saved title');
  session.title = 'My own title';
  item.title = 'Another title';
  f.sm.adoptDiscovered('claude', [item], null);
  assert.equal(session.title, 'My own title');
  assert.equal(f.sm.sessions.size, 1);
});

test('the shared discovery service reads a Kiro conversation off the main thread', async function (t) {
  var cwd = fixture(t).ctx.cwd;
  var id = 'sess_12345678-1234-4234-8234-123456789abc';
  var bucket = require('../lib/yoke/discover-local-kiro').bucketFor(cwd);
  var dir = path.join(root, '.kiro', 'sessions', bucket, id);
  var stamp = new Date().toISOString();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify({
    schemaVersion: '1.0.0', id: id, title: 'New Session', agentMode: 'vibe',
    workspacePaths: [cwd], createdAt: stamp, lastModifiedAt: stamp,
  }));
  fs.writeFileSync(path.join(dir, 'messages.jsonl'), JSON.stringify({
    id: 'm1', timestamp: stamp, payload: { type: 'user', content: 'Inspect the layout', source: 'chat' },
  }) + '\n');
  var rows = await discovery.listSessions('kiro', {
    cwd: cwd, home: root, env: {}, signal: new AbortController().signal, known: new Set(), deleted: new Set(),
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, id);
  assert.equal(rows[0].title, 'Inspect the layout');
  assert.deepEqual(rows[0].history, [{ type: 'user_message', text: 'Inspect the layout' }]);
});

test('old deletions stay hidden and new deletions affect just the original vendor', function () {
  var imports = require('../lib/session-import');
  var service = imports.attach({ sessions: new Map(), deleted: new Set(['legacy-id', imports.key('claude', 'same-id')]) });
  assert.deepEqual(Array.from(service.state('claude').deleted), ['legacy-id', 'same-id']);
  assert.deepEqual(Array.from(service.state('codex').deleted), ['legacy-id']);
});

test('custom Claude transcripts survive live adoption, restart and temporary storage loss', async function (t) {
  var previous = process.env.CLAUDE_CONFIG_DIR;
  t.after(function () {
    if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = previous;
  });
  process.env.CLAUDE_CONFIG_DIR = 'custom-config';
  var f = fixture(t), cwd = f.ctx.cwd;
  var id = 'ab123456-1234-4567-8901-234567890123';
  var dir = path.join(root, 'custom-config', 'projects', require('../lib/utils').encodeCwd(cwd));
  fs.mkdirSync(dir, { recursive: true });
  var file = path.join(dir, id + '.jsonl');
  fs.writeFileSync(file, JSON.stringify({ type: 'user', entrypoint: 'cli', sessionId: id, cwd: cwd,
    timestamp: new Date().toISOString(), message: { role: 'user', content: 'Find my report' } }) + '\n');
  var rows = await discovery.listSessions('claude', { cwd: cwd, home: root, env: process.env, signal: new AbortController().signal, known: new Set(), deleted: new Set() });
  assert.equal(f.sm.adoptDiscovered('claude', rows, null), 1);
  assert.equal(f.load().sessions.size, 1);
  assert.equal(require('../lib/yoke/claude-jsonl-watcher').jsonlPathFor(root, cwd, id), file);
  assert.equal(require('../lib/yoke/tui-transcript-index').transcriptFilePath(root, cwd, id), file);
  var cli = require('../lib/yoke/cli-sessions');
  assert.equal(cli.readCliSessionHistorySync(root, cwd, id)[0].text, 'Find my report');
  assert.deepEqual(await cli.readCliSessionHistory(root, cwd, id), cli.readCliSessionHistorySync(root, cwd, id));
  assert.ok(cli.cliSessionFileMtime(root, cwd, id));
  assert.equal(require('../lib/yoke/legacy-sessions').directory('/other', cwd), path.join('/other', '.claude', 'projects', path.basename(dir)));
  fs.renameSync(dir, dir + '-offline');
  var offline = f.load();
  assert.equal(offline.sessions.size, 1);
  assert.equal(offline.discoveryState('claude').deleted.has(id), false);
});
