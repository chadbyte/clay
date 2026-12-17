// Real app/HTTP authentication/WS/project services, with isolated storage and
// provider transports fenced before any product imports. No fixture Git commits.
var fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
var root = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-pane-reuse-app-'));
os.homedir = function () { return root; };
process.env.CLAY_HOME = path.join(root, '.clay');
process.env.CLAY_CONFIG = path.join(root, '.clay/daemon.json');
process.env.CODEX_HOME = path.join(root, '.codex');
process.env.CLAUDE_CONFIG_DIR = path.join(root, '.claude');
process.env.CLAY_DEV = '';
fs.mkdirSync(process.env.CLAY_HOME, { recursive: true });
['execFile', 'execFileSync', 'spawn', 'spawnSync'].forEach(function (name) {
  var original = cp[name];
  cp[name] = function (command, args) {
    if (/^(claude|codex|copilot|opencode)$/.test(path.basename(String(command)))) throw new Error('Provider execution is forbidden in this fixture');
    if (process.env.CLAY_PANE_SESSION_FILTERS === '1' && path.basename(String(command)) === 'gh') throw new Error('GitHub execution is forbidden in the session search fixture');
    if (command === 'git' && (args || []).some(function (arg) { return ['commit', 'commit-tree', 'push', 'fetch', 'pull'].indexOf(arg) >= 0; })) throw new Error('Fixture commits and remote Git are forbidden');
    return original.apply(cp, arguments);
  };
});
// Opt-in in-process transport: a turn stays open until the fixture emits output.
// It never contacts a provider, process or network.
var syntheticHandles = [];
function syntheticQuery(options) {
  var waiting = null, ended = false, queue = [];
  function emit(event) { if (ended) return; if (waiting) { var resolve = waiting; waiting = null; resolve({ value: event, done: false }); } else queue.push(event); }
  function finish() { ended = true; if (waiting) { waiting({ done: true }); waiting = null; } }
  options.abortController.signal.addEventListener('abort', finish);
  var handle = { emit: emit,
    pushMessage: function () { if (ended) return false; emit({ yokeType: 'init', sessionId: 'fixture-synthetic-' + syntheticHandles.length }); return true; },
    abort: finish, close: function () {}, stopAndWait: function () { finish(); return Promise.resolve(); }, confirmStop: finish,
    [Symbol.asyncIterator]: function () { return { next: function () {
      if (queue.length) return Promise.resolve({ value: queue.shift(), done: false });
      if (ended) return Promise.resolve({ done: true });
      return new Promise(function (resolve) { waiting = resolve; });
    } }; } };
  if (process.env.CLAY_FIXTURE_STEER === '1') {
    handle.getSteerTarget = function () { return ended ? null : 'fixture-turn'; };
    handle.steerMessage = async function (target, text) {
      return target === handle.getSteerTarget() && text.indexOf('Queued message 1') >= 0;
    };
  }
  syntheticHandles.push(handle);
  return Promise.resolve(handle);
}
// Browser-link tests retain the real authenticated service and panel; navigation is inert.
if (process.env.CLAY_PANE_BROWSER === '1') {
  require('../../lib/shared-browser-runtime').createRuntime = function (options) {
    setImmediate(function () { options.onEvent({ type: 'ready' }); });
    return { control: function () {}, viewing: function () {}, close: function () {}, settle: function () { return Promise.resolve({ through: 1 }); },
      request: function (action, event) {
        if (event && event.url) {
          options.onEvent({ type: 'navigation', url: event.url });
          options.onEvent({ type: 'frame', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1cAAAAASUVORK5CYII=', width: 1280, height: 800 });
        }
        return Promise.resolve({ url: event && event.url || 'about:blank', width: 1280, height: 800 });
      } };
  };
}
var terminalStats = [], terminalEmitters = [];
if (process.env.CLAY_PANE_WORKBENCH === '1') {
  require('../../lib/terminal').createTerminal = function () {
    var data, exit, record = { writes: [], killed: false }; terminalStats.push(record);
    terminalEmitters.push(function (text) { if (data) data(text); });
    return { onData: function (fn) { data = fn; }, onExit: function (fn) { exit = fn; }, resize: function () {},
      write: function (text) { record.writes.push(text); if (data) data(text); },
      kill: function () { record.killed = true; if (exit) exit({ exitCode: 0 }); } };
  };
}
var yoke = require('../../lib/yoke');
yoke.createAdapters = function () {
  var adapters = {};
  ['claude', 'codex'].forEach(function (vendor) {
    adapters[vendor] = { vendor: vendor,
      init: async function () { return { models: [{ value: 'fixture', displayName: 'Fixture' }], slashCommands: [], capabilities: {} }; },
      createToolServer: function (value) { return value; }, shutdown: function () {},
      createQuery: process.env.CLAY_FIXTURE_SYNTHETIC_TURN === '1' ? syntheticQuery : function () { throw new Error('Provider execution is forbidden'); } };
  });
  return { adapters: adapters, auth: { claude: true, codex: true } };
};
yoke.completeOnce = function () { return Promise.reject(new Error('Live completion forbidden')); };
require('../../lib/updater').fetchVersion = function () { return Promise.resolve(null); };
require('../../lib/updater').fetchLatestVersion = function () { return Promise.resolve(null); };
require('../../lib/claude-hook-installer').installNotificationHook = function () { return { installed: [], errors: [] }; };
require('../../lib/claude-hook-installer').installAllowList = function () { return { installed: [], errors: [] }; };
var users = require('../../lib/users');
var fixtureAccounts = [{ id: 'owner', username: 'pane-owner', role: 'admin', pinHash: 'fixture-only' },
  { id: 'replacement-owner', username: 'replacement-owner', role: 'member', pinHash: 'fixture-only' }];
if (process.env.CLAY_PANE_DISCOVERY === '1') fixtureAccounts.pop();
users.saveUsers({ multiUser: true, users: fixtureAccounts, invites: [] });
fs.writeFileSync(path.join(process.env.CLAY_HOME, 'auth-tokens.json'), JSON.stringify({ 'pane-fixture-token': 'owner', 'pane-replacement-token': 'replacement-owner' }));
var access = { slug: 'reuse', ownerId: 'owner', visibility: 'private', allowedUsers: [] };
var browserService, browserModule = require('../../lib/project-shared-browser'), attachBrowser = browserModule.attachSharedBrowser;
browserModule.attachSharedBrowser = function (ctx) { var service = attachBrowser(ctx); if (ctx.slug === 'reuse') browserService = service; return service; };
var splitStore, splitModule = require('../../lib/session-split-groups'), attachSplit = splitModule.attachSplitGroups;
splitModule.attachSplitGroups = function (ctx) { var attached = attachSplit(ctx); splitStore = attached.store; return attached; };
var viewStore, viewModule = require('../../lib/project-split-views'), attachViews = viewModule.attachProjectSplitViews;
viewModule.attachProjectSplitViews = function (ctx) { var attached = attachViews(ctx); if (ctx.slug === 'reuse') viewStore = attached.store; return attached; };
// Opt-in Linear detail transport stays entirely inside this isolated fixture.
if (process.env.CLAY_PANE_LINEAR_DETAIL === '1') {
  var linearModule = require('../../lib/project-session-linear'), attachLinear = linearModule.attachSessionLinear;
  var fixtureLinear = require('../../lib/linear-store').attachLinearStore(path.join(root, 'linear-detail'));
  fixtureLinear.save('owner', 'fixture-only-key', { id: 'fixture', name: 'Fixture' });
  linearModule.attachSessionLinear = function (ctx) {
    if (ctx.projectSlug === 'reuse') {
      ctx.storage = fixtureLinear;
      ctx.query = async function () { return { issue: { id: 'fixture-issue', identifier: 'FIX-1', title: 'Fixture linked issue',
        url: 'https://linear.app/fixture/issue/FIX-1', state: { name: 'In Progress', type: 'started' },
        description: '## Requirements\n\nKeep the workbench compact.\n\n- [x] Shared window controls\n- [ ] Review comments\n\n```js\nvar ready = true;\n```',
        comments: { nodes: [{ id: 'fixture-comment', body: '**Verified** with the shared document styles.', createdAt: '2026-10-22T00:00:00Z', user: { name: 'Fixture author' } }], pageInfo: { hasNextPage: false, endCursor: null } } } }; };
    }
    return attachLinear(ctx);
  };
}
var relay = require('../../lib/server').createServer({ port: 0, onGetProjectAccess: function () { return access; } });
var cwd = path.join(root, 'reuse'); fs.mkdirSync(cwd); cwd = fs.realpathSync(cwd);
if (process.env.CLAY_PANE_FILES === '1') {
  fs.writeFileSync(path.join(cwd, 'a.md'), '# Alpha\n\nALPHA_FILE_CONTENT\n\n# Second slide\n\nSECOND_SLIDE\n');
  fs.writeFileSync(path.join(cwd, 'b.md'), '# Beta\n\nBETA_FILE_CONTENT\n');
  fs.writeFileSync(path.join(cwd, 'outline.md'), '# Outline\n\nCover text\n\nFirst topic\n-----------\n\nTopic one\n\n```md\n## Not a slide\n```\n\n## Second topic\n\nTopic two\n');
  fs.writeFileSync(path.join(cwd, 'plain.md'), 'A document without slide headings.');
  fs.writeFileSync(path.join(cwd, 'diagram.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="purple"/></svg>');
  fs.writeFileSync(path.join(cwd, 'diagram.puml'), '@startsalt\n{\n[Hello]\n}\n@endsalt');
  fs.writeFileSync(path.join(cwd, 'preview.html'), '<h1>Independent HTML</h1>');
}
if (process.env.CLAY_PANE_WORKBENCH === '1') fs.writeFileSync(path.join(cwd, 'workbench.md'), '# Docked file\n\nPERSISTENT_FILE_CONTENT\n');
relay.addProject(cwd, 'reuse', 'Pane reuse fixture', null, 'owner', null, { projectKnowledgeId: 'pane-reuse-fixture' });
var project;
relay.forEachProject(function (value, slug) { if (slug === 'reuse') project = value; });
var sm = project.getSessionManager(), sessions = [], groups = [], stopped = [], reviews = [], dialogs = [];
var provenance = require('../../lib/session-provenance');
var sessionHistory = require('../../lib/session-history');
var benchmark = process.env.CLAY_PANE_BENCH === 'long-turn' ? 'long-turn' : 'normal';
var pairCount = process.env.CLAY_PANE_BENCH ? 33 : 3;
var historySize = benchmark === 'long-turn' ? 2173 : 650;
function create(title) {
  var session = sm.createSessionRaw({ ownerId: 'owner', vendor: 'codex', model: 'fixture', effort: 'medium' });
  session.title = title;
  if (process.env.CLAY_PANE_LINEAR_LINKS === '1') session.linearLinks = [{ provider: 'linear', identifier: 'FIX-1', title: 'Fixture linked issue', stateName: 'In Progress', url: 'https://linear.app/fixture/issue/FIX-1' }];
  session.history = Array.from({ length: historySize }, function (_, index) {
    return { type: (benchmark === 'long-turn' ? index === 0 : index % 5 === 0) ? 'user_message' : 'delta', text: 'Saved ' + title + ' entry ' + index + '. ' };
  });
  if (process.env.CLAY_SKETCH_HISTORY === '1') [101, 621].forEach(function (index) { sessionHistory.update(session, index, function (draft) { draft.text = '\n```clay-sketch\n@startsalt\n{ [Sketch ' + index + '] }\n@endsalt\n```\n'; }); });
  session.history.push({ type: 'delta', text: 'EXACT_TRANSCRIPT_' + session.localId }, { type: 'done' });
  sm.saveSessionFile(session); sessions.push(session); return session;
}
for (var i = 0; i < pairCount; i++) {
  var driver = create('Driver ' + i), worker = create('Worker ' + i);
  provenance.markWorker(driver, worker, sm.sessions);
  if (process.env.CLAY_WORKER_ACTIVITY_ONLY === '1' && i === 1) worker.history = [];
  sm.saveSessionFile(worker);
  var result = splitStore.createOwned('owner', { members: [driver.localId, worker.localId], pair: { driverId: driver.localId, workerId: worker.localId } });
  if (!result.ok) throw new Error(JSON.stringify(result));
  groups.push(result.group);
}
var benchmarkViews = [];
if (process.env.CLAY_PANE_BENCH) {
  groups.forEach(function (group, index) {
    var driver = sm.sessions.get(group.pair.driverId), companion = create('Companion ' + index);
    var origins = [driver.sessionOriginId, companion.sessionOriginId];
    var result = viewStore.create('owner', null, { name: 'Benchmark view ' + index, layout: 'columns', expectedRevision: viewStore.state('owner', null).revision,
      sessionOrigins: origins, activeSessionOriginId: driver.sessionOriginId,
      tree: require('../../lib/split-view-layout').createPreset(origins, 'columns') },
      origins.map(function (origin) { return { originId: origin, ownerId: 'owner', linuxUser: null }; }));
    if (!result.ok) throw new Error(JSON.stringify(result));
    benchmarkViews.push({ id: result.view.id, members: [driver.localId, companion.localId],
      origins: origins, titles: [driver.title, companion.title], workerId: group.pair.workerId,
      workerOrigin: sm.sessions.get(group.pair.workerId).sessionOriginId });
  });
}
if (process.env.CLAY_PANE_FILES === '1') {
  sessions[0].history.push({ type: 'tool_executing', name: 'Edit', id: 'file-history-fixture', input: { file_path: path.join(cwd, 'a.md'), old_string: 'OLD_ALPHA', new_string: 'ALPHA_FILE_CONTENT' } });
  sessions[0].history.push({ type: 'tool_executing', name: 'Write', id: 'file-write-history-fixture', input: { file_path: path.join(cwd, 'b.md'), content: 'RECORDED_WRITE_CONTENT' } });
}
var standalone = create('Standalone');
var otherStandalone = [create('Other standalone'), create('Final standalone')];
if (process.env.CLAY_PANE_SESSION_FILTERS === '1') {
  access.allowedUsers = ['replacement-owner'];
  function createSearchSession(title, githubUrls, linearUrls, history, visibility) {
    var session = create(title);
    session.githubLinks = githubUrls.map(function (url) {
      var ref = require('../../lib/session-github').parseReference(url);
      return Object.assign(ref, { title: ref.repository + ' #' + ref.number, state: 'open', checkedAt: Date.now() });
    });
    session.linearLinks = linearUrls.map(function (url) {
      var ref = require('../../lib/linear-api').parseReference(url);
      return Object.assign(ref, { id: ref.identifier, provider: 'linear', kind: 'issue', title: ref.identifier, state: 'started', stateName: 'In Progress', checkedAt: Date.now() });
    });
    session.history = [{ type: 'user_message', text: history }];
    session.sessionVisibility = visibility || 'shared';
    sm.saveSessionFile(session);
  }
  createSearchSession('Linked app work 1067',
    ['https://github.com/Acme/App/pull/1067', 'https://github.com/Acme/More/pull/1067', 'https://github.com/Acme/App/pull/10670'],
    ['https://linear.app/acme/issue/TLE-1067', 'https://linear.app/acme/issue/ALT-1067', 'https://linear.app/acme/issue/TLE-10670'], 'Linked work with tools');
  createSearchSession('Linked tools work', ['https://github.com/Acme/Tools/issues/1067'],
    ['https://linear.app/acme/issue/ALT-1067'], 'Other repository');
  createSearchSession('Nearby links', ['https://github.com/Acme/App/pull/10670'],
    ['https://linear.app/acme/issue/TLE-10670'], 'Different work links');
  createSearchSession('Mention only', [], [], 'A transcript only phrase with pr:1067, issue:1067, and linear:TLE-1067.');
  createSearchSession('Private linked work 1067', ['https://github.com/Acme/App/pull/1067', 'https://github.com/Acme/App/issues/1067'],
    ['https://linear.app/acme/issue/TLE-1067'], 'Private tools transcript', 'private');
}
// Reproduce a lagging list projection while the exact child receives config_state.
if (process.env.CLAY_PANE_HEADER === '1') {
  var mapHeaderSessions = sm.mapSessionsForClient;
  sm.mapSessionsForClient = function () { return mapHeaderSessions.apply(sm, arguments).map(function (session) { return Object.assign({}, session, { model: null }); }); };
}
var restoreView = null;
if (process.env.CLAY_PANE_PRESENTATION === '1') {
  var restoreDriver = sm.sessions.get(groups[0].pair.driverId), companion = create('Restore companion');
  var origins = [restoreDriver.sessionOriginId, companion.sessionOriginId];
  if (process.env.CLAY_PANE_DRAG === '1') origins.push(standalone.sessionOriginId);
  var restored = viewStore.create('owner', null, { name: 'Restore view', layout: 'columns', expectedRevision: 0,
    sessionOrigins: origins, activeSessionOriginId: restoreDriver.sessionOriginId,
    tree: require('../../lib/split-view-layout').createPreset(origins, 'columns') },
    origins.map(function (origin) { return { originId: origin, ownerId: 'owner', linuxUser: null }; }));
  if (!restored.ok) throw new Error(JSON.stringify(restored));
  restoreView = { id: restored.view.id, members: [restoreDriver.localId, companion.localId], pair: { driverId: restoreDriver.localId }, workerId: groups[0].pair.workerId };
}
// Return to an intentionally visited recent Driver under ordinary project entry.
if (process.env.CLAY_ENTRY_POLICY !== '1') require('../../lib/user-presence').recordVisit('reuse', 'owner', sessions[0], Array.from(sm.sessions.values()));
var original = relay.server.listeners('request'); relay.server.removeAllListeners('request');
relay.server.on('request', function (req, res) {
  var url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/fixture/entry' && process.env.CLAY_ENTRY_POLICY === '1') {
    var presence = require('../../lib/user-presence'), entryNow = Date.now();
    if (url.searchParams.has('inspect')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ sessionCount: sm.sessions.size, stoppedAt: standalone.workStoppedAt, visits: presence.getVisits('reuse', 'owner', Array.from(sm.sessions.values())) })); return;
    }
    if (url.searchParams.has('share')) { access.allowedUsers = ['replacement-owner']; standalone.sessionVisibility = 'shared'; }
    presence.clearPresence('reuse', 'owner');
    sm.sessions.forEach(function (session) {
      session.createdAt = entryNow - 10 * 86400000; session.workStoppedAt = entryNow - 5 * 86400000;
      session.isProcessing = false; session._entryWorkActive = false;
    });
    var lastAge = Number(url.searchParams.get('age'));
    if (Number.isFinite(lastAge) && lastAge >= 0) standalone.workStoppedAt = entryNow - lastAge;
    var runningIds = (url.searchParams.get('running') || '').split(',').map(Number);
    runningIds.forEach(function (id) { var session = sm.sessions.get(id); if (session) session.isProcessing = true; });
    var ordered = (url.searchParams.get('visits') || '').split(',').map(Number).reverse();
    ordered.forEach(function (id) { var session = sm.sessions.get(id); if (session) presence.recordVisit('reuse', 'owner', session, Array.from(sm.sessions.values())); });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ sessionCount: sm.sessions.size, stoppedAt: standalone.workStoppedAt, visits: presence.getVisits('reuse', 'owner', Array.from(sm.sessions.values())) }));
    if (url.searchParams.has('notify')) sm.broadcastSessionList();
    return;
  }
  if (url.pathname === '/fixture/login') {
    var loginToken = url.searchParams.get('account') === 'replacement' ? 'pane-replacement-token' : 'pane-fixture-token';
    res.writeHead(302, { 'Set-Cookie': 'relay_auth_user=' + loginToken + '; Path=/; HttpOnly; SameSite=Strict', Location: '/p/reuse/' }); res.end(); return;
  }
  if (url.pathname.indexOf('/fixture/') !== 0) {
    if (url.pathname === '/p/reuse/' && req.headers.cookie && process.env.CLAY_PANE_HIDE_BENCHMARK !== '1') {
      var end = res.end;
      res.end = function (body) {
        if (typeof body === 'string' && body.indexOf('</body>') >= 0) body = body.replace('</body>', '<script type="module" src="/fixture/bench.js"></script></body>');
        return end.call(res, body);
      };
    }
    original.forEach(function (handler) { handler(req, res); }); return;
  }
  if (!String(req.headers.cookie || '').includes('relay_auth_user=pane-fixture-token')) { res.writeHead(403); res.end(); return; }
  if (process.env.CLAY_PANE_FILES === '1' && url.pathname === '/fixture/workspace-file' && req.method === 'POST') {
    var socket = Array.from(project.clients).find(function (ws) { return ws.readyState === 1 && ws._clayUser && ws._clayUser.id === 'owner' && !ws._clayPane; });
    var api = socket && project.getSplitViewControl(socket), state = api && api.state();
    var view = state && state.views.find(function (v) { return v.id === url.searchParams.get('view'); });
    if (!view) { res.writeHead(404); res.end(); return; }
    var value = JSON.parse(JSON.stringify(view.workspace)), id = url.searchParams.get('instance'), action = url.searchParams.get('action');
    var file = value.panes.find(function (p) { return p.instanceId === id && p.kind === 'file'; });
    if (!file || ['pin', 'follow', 'close', 'zero', 'one'].indexOf(action) < 0) { res.writeHead(400); res.end(); return; }
    var origins = view.sessions.map(function (session) { return session.sessionOriginId; }), sessionTree = view.tree, activeOrigin = view.activeSessionOriginId;
    if (action === 'zero' || action === 'one') {
      var keep = action === 'one' ? origins.slice(0, 1) : [];
      value.panes = value.panes.filter(function (pane) {
        if (pane.kind !== 'session' || keep.indexOf(pane.resource.originId) >= 0) return true;
        value.tree = require('../../lib/split-view-layout').removeLeaf(value.tree, pane.instanceId);
        sessionTree = require('../../lib/split-view-layout').removeLeaf(sessionTree, pane.resource.originId); return false;
      });
      origins = keep; activeOrigin = keep[0] || null; value.activePaneId = file.instanceId;
    } else if (action === 'close') {
      value.panes = value.panes.filter(function (p) { return p.instanceId !== id; });
      value.tree = require('../../lib/split-view-layout').removeLeaf(value.tree, id);
      if (value.activePaneId === id) value.activePaneId = value.panes.length ? value.panes[0].instanceId : null;
    } else file.resource.mode = action;
    var result = api.update({ accountId: 'owner', projectSlug: 'reuse', id: view.id, expectedRevision: state.revision, expectedViewRevision: view.revision, sessionOrigins: origins, tree: sessionTree, layout: view.layout, activeSessionOriginId: activeOrigin, workspace: value });
    if (result.ok) api.publish(); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(result)); return;
  }
  if (process.env.CLAY_PANE_FILES === '1' && url.pathname === '/fixture/file-update' && req.method === 'POST') {
    var target = url.searchParams.get('name');
    if (['a.md', 'b.md'].indexOf(target) < 0) { res.writeHead(400); res.end(); return; }
    fs.writeFileSync(path.join(cwd, target), '# Updated\n\n' + target + '_UPDATED'); res.end('ok'); return;
  }
  if (url.pathname === '/fixture/browser-tool' && req.method === 'POST') {
    var browserSession = sm.sessions.get(Number(url.searchParams.get('id')));
    var browserArgs = { action: url.searchParams.get('action') || 'status' };
    if (url.searchParams.has('url')) browserArgs.url = url.searchParams.get('url');
    browserService.getToolDefs(browserSession)[0].handler(browserArgs).then(function (result) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(result)); });
    return;
  }
  if (process.env.CLAY_BACKGROUND_TASKS === '1' && require('./background-task-fixture.cjs').handle(url, req, res, sm)) return;
  if (url.pathname === '/fixture/worker-proposal' && req.method === 'POST') {
    var proposalDriver = sm.sessions.get(Number(url.searchParams.get('id')));
    proposalDriver.permissionMode = url.searchParams.get('auto') === '1' ? 'bypassPermissions' : 'default';
    project.getMcpBridgeHandler(proposalDriver.localId, false).callTool('clay-sessions', 'propose_worker', {
      summary: 'Verify live Worker creation.', plan: '1. Preserve the workspace\n2. Verify the Worker',
      message: 'Wait for fixture output.', recommendedVendor: 'codex', recommendedModel: 'fixture', recommendedEffort: 'medium',
      recommendationRationale: 'The isolated fixture runtime provides a controlled Worker.'
    }).then(function (result) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(result)); }, function (error) { res.writeHead(500); res.end(error.message); });
    return;
  }
  if (url.pathname === '/fixture/bench.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(fs.readFileSync(path.join(__dirname, 'pane-reuse-bench.js'))); return; }
  if (url.pathname === '/fixture/terminal-output' && req.method === 'POST') terminalEmitters.forEach(function (emit) { emit('BACKGROUND_TERMINAL_OUTPUT'); });
  if (url.pathname === '/fixture/running' && req.method === 'POST') {
    var running = sm.sessions.get(Number(url.searchParams.get('id')));
    if (!running) { res.writeHead(404); res.end(); return; }
    running.isProcessing = true; running.abortController = new AbortController();
    running.abortController.signal.addEventListener('abort', function () { stopped.push(running.localId); running.isProcessing = false; });
  }
  if (url.pathname === '/fixture/review' && req.method === 'POST') {
    var reviewed = sm.sessions.get(Number(url.searchParams.get('id'))), reviewId = 'review-' + reviewed.localId;
    reviewed.pendingPermissions[reviewId] = { requestId: reviewId, toolName: 'Read', toolInput: { path: 'fixture.txt' }, resolve: function (decision) { reviews.push({ sessionId: reviewed.localId, decision: decision }); } };
    sm.permissionRequestIndex[reviewId] = reviewed.localId;
  }
  if (url.pathname === '/fixture/live-permission' && req.method === 'POST') {
    var permissionSession = sm.sessions.get(Number(url.searchParams.get('id')));
    if (!permissionSession) { res.writeHead(404); res.end(); return; }
    project.sdk.handleCanUseTool(permissionSession, 'Write', { file_path: '/fixture/approval.txt', content: 'No file is written.' }, { toolUseID: 'fixture-write' }).then(function (decision) {
      reviews.push({ sessionId: permissionSession.localId, decision: decision });
    });
  }
  if (url.pathname === '/fixture/switch' && req.method === 'POST') {
    var id = Number(url.searchParams.get('id'));
    project.clients.forEach(function (ws) {
      if (!ws._clayPane && ws._clayUser && ws._clayUser.id === 'owner') project.handleMessage(ws, { type: 'switch_session', id: id });
    });
  }
  if (url.pathname === '/fixture/dialog' && req.method === 'POST') {
    var dialogSession = sm.sessions.get(Number(url.searchParams.get('id'))), dialogId = 'dialog-' + dialogSession.localId;
    dialogSession.pendingUserDialogs = {};
    dialogSession.pendingUserDialogs[dialogId] = { request: { dialogKind: 'review', payload: { title: 'Exact fixture decision', message: 'Only this session may respond.' } },
      resolve: function (decision) { dialogs.push({ sessionId: dialogSession.localId, decision: decision }); } };
  }
  if (url.pathname === '/fixture/live' && req.method === 'POST') {
    // Synthetic provider output through the production recording/fan-out path.
    var liveTarget = sm.sessions.get(Number(url.searchParams.get('id')));
    if (!liveTarget || liveTarget.ownerId !== 'owner') { res.writeHead(404); res.end(); return; }
    var liveKind = url.searchParams.get('kind');
    if (liveKind === 'status') sm.sendToSession(liveTarget, { type: 'status', status: url.searchParams.get('status') || 'processing' });
    else {
      sm.sendAndRecord(liveTarget, { type: 'delta', text: url.searchParams.get('text') || 'LIVE_DELTA' });
      if (liveKind === 'turn') sm.sendAndRecord(liveTarget, { type: 'done' });
    }
  }
  if (url.pathname === '/fixture/synthetic' && req.method === 'POST') {
    syntheticHandles.forEach(function (handle) {
      if (url.searchParams.get('kind') === 'result') handle.emit({ yokeType: 'result', subtype: 'success', resultText: 'Fixture response', cost: 0, numTurns: 1 });
      else { handle.emit({ yokeType: 'text_start', blockId: 'answer' }); handle.emit({ yokeType: 'text_delta', blockId: 'answer', text: url.searchParams.get('text') || 'SYNTHETIC_OUTPUT ' }); }
    });
  }
  if (url.pathname === '/fixture/worker-activity' && req.method === 'POST') {
    var activityWorker = sm.sessions.get(Number(url.searchParams.get('id')));
    if (!activityWorker || activityWorker.ownerId !== 'owner' || !provenance.isWorker(activityWorker)) { res.writeHead(404); res.end(); return; }
    var count = Math.min(200, Math.max(1, Number(url.searchParams.get('count')) || 1));
    activityWorker.isProcessing = true;
    for (var activityIndex = 0; activityIndex < count; activityIndex++) sm.sendAndRecord(activityWorker, { type: 'tool_executing', id: 'fixture-tool', name: 'Bash', input: { command: 'PRIVATE_FIXTURE_ARGUMENT' } });
    sm.broadcastSessionList();
  }
  if (url.pathname === '/fixture/worker-chat' && req.method === 'POST') {
    var speaker = sm.sessions.get(Number(url.searchParams.get('id')));
    if (!speaker) { res.writeHead(404); res.end(); return; }
    sm.sendAndRecord(speaker, { type: 'delta', text: url.searchParams.get('text') || 'WORKER_LIVE_MESSAGE' });
    sm.sendAndRecord(speaker, { type: 'done' });
  }
  if (url.pathname === '/fixture/history' && req.method === 'POST') {
    var target = sm.sessions.get(Number(url.searchParams.get('id')));
    if (!target || target.ownerId !== 'owner') { res.writeHead(404); res.end(); return; }
    sm.sendAndRecord(target, { type: 'user_message', text: 'Fresh fixture question ' + target.history.length });
    sm.sendAndRecord(target, { type: 'delta', text: 'UNSEEN_' + target.localId + '_' + target.history.length });
    sm.sendAndRecord(target, { type: 'done' });
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ savedViews: viewStore.state('owner', null), benchmark: benchmark, historySize: historySize, groups: groups, benchmarkViews: benchmarkViews, restoreView: restoreView, sessions: sm.mapSessionsForClient(sessions, null, {}, 'owner'), standaloneId: standalone.localId, otherIds: otherStandalone.map(function (session) { return session.localId; }), stopped: stopped, reviews: reviews, dialogs: dialogs, terminalStats: terminalStats }));
});
async function stop() { await relay.destroyAll(); relay.server.close(); fs.rmSync(root, { recursive: true, force: true }); process.exit(0); }
process.on('SIGTERM', stop); process.on('SIGINT', stop);
relay.server.listen(Number(process.argv[2]) || 0, '127.0.0.1', function () {
  var info = { port: relay.server.address().port, root: root };
  console.log(JSON.stringify(info)); if (process.send) process.send(info);
});
