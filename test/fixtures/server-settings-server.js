var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var fixtureHome = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "clay-settings-server-")));
process.env.CLAY_HOME = fixtureHome;
process.env.HOME = fixtureHome;
process.env.CODEX_HOME = path.join(fixtureHome, '.codex');
delete process.env.SUDO_USER; delete process.env.SUDO_HOME;
require('../helpers/yoke-no-provider-processes.cjs');
// Personal Integrations may inspect gh on mount; every settings fixture isolates it.
var githubTransport = require('./github-personal-transport.cjs');
var integrationTransports = process.argv.includes('--integration-editors') ? require('./personal-integration-transports.cjs') : null;
var realLoginManager = process.argv.includes('--login-viewport');
if (realLoginManager) {
  // Keep production ownership, attachment and resize handling. Replace only the PTY.
  require('../../lib/terminal').createTerminal = function () {
    var output;
    return {
      onData: function (fn) { output = fn; },
      onExit: function () {}, write: function () {}, kill: function () {},
      resize: function (cols, rows) {
        output('\r\n' + 'Remote sign-in '.repeat(5) + 'size ' + cols + 'x' + rows + '\r\n');
      }
    };
  };
}
var fixtureYoke = require('../../lib/yoke');
if (process.argv.includes('--providers')) {
  var fixtureTerminals = new Map(), fixtureNextTerminal = 1, fixtureLoginBrowserFailure = false;
  if (!realLoginManager) require('../../lib/terminal-manager').createTerminalManager = function () { return {
    create:function(cols,rows,identity,ws,options){ var terminal={id:fixtureNextTerminal++,identity:'fixture-install-'+fixtureNextTerminal,opts:options};fixtureTerminals.set(terminal.id,terminal);return terminal; },
    closeAndWait:async function(id,control){control.revalidate();fixtureTerminals.delete(id);return true;},has:function(id){return fixtureTerminals.has(id);},list:function(){return [];},close:function(id){fixtureTerminals.delete(id);},
    attach:function(){},detach:function(){},detachAll:function(){},getScrollback:function(){return '';},write:function(){},resize:function(){},inspect:function(){return null;},destroyAll:function(){fixtureTerminals.clear();},closeAll:function(){fixtureTerminals.clear();}
  }; };
  require('../../lib/vendor-login-browser').createLoginBrowser = function (options) { if(fixtureLoginBrowserFailure)throw new Error('Synthetic sign-in failure'); return {id:'fixture-browser',env:{},close:function(){},output:function(){},input:function(){},attach:function(ws){options.sendTo(ws,{type:'vendor_login_browser_status',vendor:options.vendor,browserId:'fixture-browser',phase:'ready',text:'Synthetic sign-in only. No provider or account is contacted.'});}}; };
}

fixtureYoke.createAdapters = function () { return {adapters:{claude:{vendor:'claude',shared:true,createToolServer:function(){return {};},init:function(){return Promise.resolve({models:[],slashCommands:[]});},createQuery:function(){throw new Error('Provider execution is disabled in the settings fixture.');}}},auth:{claude:true}}; };
fixtureYoke.completeOnce = function () { return Promise.reject(new Error('External completions are disabled in the settings fixture.')); };
fixtureYoke.checkAuth = function () { return {}; };
fixtureYoke.checkInstalled = function () { return {claude:true,codex:true}; };
Object.keys(fixtureYoke.VENDOR_REGISTRY).forEach(function (id) { fixtureYoke.VENDOR_REGISTRY[id].resolveExecutable = function () { return (id !== 'claude' || !process.argv.includes('--install-providers')) && ['claude','codex','muse'].indexOf(id) >= 0 ? '/fixture/' + id : null; }; });
// --solo: single-user server (no account registry), the owner is the administrator.
var solo = process.argv.includes('--solo');
if (!solo) fs.writeFileSync(path.join(fixtureHome, "users.json"), JSON.stringify({
  multiUser: true,
  users: [
    { id: "admin", username: "admin", displayName: "Admin", role: "admin", pinHash: "set", createdAt: "2026-10-01T00:00:00.000Z" },
    { id: "member", username: "member", displayName: "Member", role: "user", pinHash: "set", createdAt: "2026-10-01T00:00:00.000Z" },
  ], invites: [],
}));
if (!solo && process.argv.includes('--personal-drafts')) {
  process.env.CLAY_INSTALL_CLAUDE_SETTINGS = '1';
  var seeded = JSON.parse(fs.readFileSync(path.join(fixtureHome, 'users.json'), 'utf8'));
  seeded.users[0].profile = {name:'Alex Fixture',lang:'en-US',avatarStyle:'imprint',avatarSeed:'settings-fixture'};
  seeded.users[0].terminalFont = {family:'ui-monospace, monospace',size:16};
  fs.writeFileSync(path.join(fixtureHome, 'users.json'), JSON.stringify(seeded));
}
var fixtureDev = !!process.env.CLAY_DEV;
var fixtureTokens = { 'network-admin': 'admin', 'network-member': 'member' };
if (process.argv.includes('--earlier-sessions')) {
  for (var earlier = 0; earlier < 5; earlier++) fixtureTokens['earlier-' + earlier] = 'admin';
}
if (!solo) fs.writeFileSync(path.join(fixtureHome, fixtureDev ? "auth-tokens-dev.json" : "auth-tokens.json"), JSON.stringify(fixtureTokens));
var fixtureViews = {}, viewModule = require('../../lib/project-split-views'), attachViews = viewModule.attachProjectSplitViews;
viewModule.attachProjectSplitViews = function (ctx) { var attached = attachViews(ctx); fixtureViews[ctx.slug] = attached.store; return attached; };
var configModule = require("../../lib/config");
var saveAllowedOrigins = require("../../lib/network-origins").saveAllowedOrigins;
var config = { port: 0, hostname: "clay-test", platform: "linux", osUsers: true, imageRetentionDays: 7, sharedEnv: "export EXAMPLE_KEY=example-value", allowedOrigins: [], unrelatedSetting: "retained" };
var failSave = false;
var appearanceLoadFailure = process.argv.includes('--appearance-load-error');
var profileSaveFailure = false;
function saveSetting(key, value) { if (failSave) throw new Error("Simulated disk failure. Your draft is retained."); config[key] = value; configModule.saveConfig(config); return { ok: true }; }
configModule.saveConfig(config);
if (process.argv.includes('--operator-recovery')) config.osUsers = false;
var treeFixture = process.argv.includes('--project-tree'), mappingVerified = false;
if (treeFixture) {
  var seededAccounts = JSON.parse(fs.readFileSync(path.join(fixtureHome, 'users.json'), 'utf8'));
  if (!process.argv.includes('--operator-recovery')) seededAccounts.users[0].linuxUser = 'fixture-owner';
  fs.writeFileSync(path.join(fixtureHome, 'users.json'), JSON.stringify(seededAccounts));
  config.projects = [{ slug: 'orphan', path: path.join(fixtureHome, 'orphan'), visibility: 'private', ownerId: 'removed', ownershipRecovery: 'required' }];
  fs.mkdirSync(config.projects[0].path);
}
var recovery = require('../../lib/project-ownership-recovery').createRecoveryService({
  getConfig: function () { return config; }, getAccounts: require('../../lib/users').getAllUsers,
  resolveIdentity: function () { if (!mappingVerified) throw new Error('Fixture mapping not verified'); return { uid: fs.statSync(fixtureHome).uid, home: fixtureHome }; },
  persist: function (next) { if (failSave) throw new Error('Simulated disk failure'); configModule.saveConfig(next); },
  publish: function (next, slug, owner) { config = next; relay.forEachProject(function (project, id) { if (id === slug) project.setProjectOwner(owner); }); relay.refreshProjectAccess(); }
});
var relay = require("../../lib/server").createServer({
  ownershipRecovery: recovery,
  port: 0,
  onGetDaemonConfig: function () { return config; },
  onGetProjectEnv: function (slug) { return { envrc: (config.projectEnv || {})[slug] || '' }; },
  onSetProjectEnv: function (slug, value) { var values = Object.assign({}, config.projectEnv || {}); values[slug] = value; return saveSetting('projectEnv', values); },
  onSetProjectTitle: function (slug, title) { var values = Object.assign({}, config.projectTitles || {}); values[slug] = title; return saveSetting('projectTitles', values); },
  onSetProjectIcon: function (slug, icon) { var values = Object.assign({}, config.projectIcons || {}); values[slug] = icon; saveSetting('projectIcons', values); return { ok: true }; },
  onSetImportedSessionVisibility: function (slug, value) {
    var values = Object.assign({}, config.importVisibility || {});
    values[slug] = value;
    saveSetting('importVisibility', values);
    relay.broadcastAll({ type: 'projects_updated' });
    return { ok: true, visibility: value };
  },
  onSetProjectSessionVisibilityDefault: function (slug, value) { var values = Object.assign({}, config.projectSessionVisibility || {}); values[slug] = value; saveSetting('projectSessionVisibility', values); return { ok: true, visibility: value }; },
  onGetSharedEnv: function () { return { envrc: config.sharedEnv }; },
  onSetSharedEnv: function (value) { return saveSetting('sharedEnv', value); },
  onSetPin: function (value) { saveSetting('pinEnabled', !!value); return { ok: true, pinEnabled: !!value }; },
  onSetKeepAwake: function (value) { saveSetting('keepAwake', value); return { ok: true, keepAwake: value }; },
  onSetImageRetention: function (value) { saveSetting('imageRetentionDays', value); return { ok: true, days: value }; },
  onSetUpdateChannel: function (value) { return saveSetting('updateChannel', value); },
  onRestart: function () { config.restartRequested = true; },
  onShutdown: function () { config.shutdownRequested = true; },
  onSetProjectVisibility: function (slug, visibility) { var access = Object.assign({}, config.projectAccess || {}); access[slug] = Object.assign({}, access[slug], { visibility: visibility }); return saveSetting('projectAccess', access); },
  onSetProjectAllowedUsers: function (slug, allowedUsers) { var access = Object.assign({}, config.projectAccess || {}); access[slug] = Object.assign({}, access[slug], { allowedUsers: allowedUsers }); return saveSetting('projectAccess', access); },
  onGetProjectAccess: function (slug) {
    if (treeFixture && slug === 'orphan') return require('../../lib/daemon-project-access').getProjectAccess(config, slug, false);
    if (slug.startsWith('sample--')) return { slug: slug, isWorktree: true, parentSlug: 'sample', visibility: 'private', ownerId: 'admin', allowedUsers: ['member'], parentAllowedUsers: ['member'], worktreeAllowedUsers: [] };
    if (slug === "private-admin") return { slug: slug, visibility: "private", ownerId: "admin", allowedUsers: [] };
    return Object.assign({ slug: slug, sessionVisibilityDefault: (config.projectSessionVisibility || {})[slug], importedSessionVisibility: (config.importVisibility || {})[slug], visibility: slug === "public-sample" ? "public" : "private", ownerId: "admin", allowedUsers: ["member"] }, (config.projectAccess || {})[slug]);
  },
  onGetAllowedOrigins: function () { return config.allowedOrigins; },
  onSetAllowedOrigins: function (values) { saveAllowedOrigins(config, values, configModule.saveConfig); },
  onOriginRejectedLog: function (line) { if (process.send) process.send({ originRejectedLog: line }); },
});
var requestHandler = relay.server.listeners('request')[0];
relay.server.removeAllListeners('request');
relay.server.on('request', function (req, res) {
  if (githubTransport && githubTransport.handle(req,res)) return;
  if (integrationTransports && integrationTransports.handle(req,res)) return;
  if (settingsBundle && serveSettingsBundle(req, res)) return;
  if (req.url === '/__fixture/verify-mapping') { mappingVerified = true; res.end('ok'); return; }
  if (req.url === '/__fixture/login-browser-failure') {fixtureLoginBrowserFailure=true;res.end('ok');return;}
  if (req.url === '/__fixture/login-success') {fixtureTerminals.forEach(function(terminal){if(!terminal.opts.providerInstall && terminal.opts.onData)terminal.opts.onData('Successfully logged in');});res.end('ok');return;}
  if (req.url === '/__fixture/install-finish') {fixtureTerminals.forEach(function(terminal){if(terminal.opts.providerInstall && terminal.opts.onExit)terminal.opts.onExit({exitCode:0});});res.end('ok');return;}
  if (req.url === '/__fixture/appearance-load-error') {appearanceLoadFailure = true;res.end('ok');return;}
  if (req.url === '/__fixture/profile-save-error') {profileSaveFailure = true;res.end('ok');return;}
  if (req.url === '/__fixture/profile-save-recover') {profileSaveFailure = false;res.end('ok');return;}
  if (req.url === '/api/user/appearance' && req.method === 'GET' && appearanceLoadFailure || req.url === '/api/profile' && req.method === 'PUT' && profileSaveFailure) {
    res.writeHead(503, {'Content-Type':'application/json'});res.end(JSON.stringify({error:'Fixture storage unavailable'}));return;
  }
  if (req.url === '/__fixture/admin' || req.url === '/__fixture/member') {
    var identity = req.url.endsWith('/admin') ? 'network-admin' : 'network-member';
    res.writeHead(302, { 'Set-Cookie': (fixtureDev ? 'relay_auth_user_dev=' : 'relay_auth_user=') + identity + '; Path=/; HttpOnly; SameSite=Strict', Location: process.argv.includes('--only-orphan') ? '/p/orphan/' : '/p/sample/' }); res.end(); return;
  }
  if (req.url === '/__fixture/fail' || req.url === '/__fixture/recover') { failSave = req.url.endsWith('/fail'); res.end('ok'); return; }
  if (req.url === '/__fixture/mac') { config.platform = 'darwin'; config.osUsers = false; res.end('ok'); return; }
  if (req.url === '/__fixture/state') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(config)); return; }
  requestHandler(req, res);
});
var projectDir = path.join(fixtureHome, "project");
fs.mkdirSync(projectDir);
if (!process.argv.includes("--only-orphan")) relay.addProject(projectDir, "sample", "Sample", null, "admin");
var publicProjectDir = path.join(fixtureHome, "public-project");
fs.mkdirSync(publicProjectDir);
if (!process.argv.includes("--only-orphan")) relay.addProject(publicProjectDir, "public-sample", "Public sample", null, "admin");
// --private-project: a project only the administrator may access.
if (process.argv.includes("--private-project")) {
  var privateDir = path.join(fixtureHome, "private-project");
  fs.mkdirSync(privateDir);
  relay.addProject(privateDir, "private-admin", "Private admin", null, "admin");
}
if (treeFixture) {
  if (!process.argv.includes('--only-orphan')) ['one', 'two'].forEach(function (name) { var dir = path.join(fixtureHome, name); fs.mkdirSync(dir); relay.addProject(dir, 'sample--' + name, name, null, 'admin', { parentSlug: 'sample' }); });
  relay.addProject(config.projects[0].path, 'orphan', 'Needs recovery', null, 'removed');
}
// Give settings/composer regressions an explicit saved workspace, rather than
// depending on migration of the initially empty canvas.
relay.forEachProject(function (project, slug) {
  if (slug !== 'sample') return;
  var sm = project.getSessionManager();
  (solo ? [null] : ['admin','member']).forEach(function (id) {
    var session = sm.createSessionRaw({ownerId:id,vendor:'claude'});session.title='Settings fixture';sm.saveSessionFile(session);
    var origin = session.sessionOriginId;
    var result = fixtureViews[slug].create(id, null, {projectSlug:slug,accountId:id,active:true,layout:'columns',name:'Settings fixture',expectedRevision:0,sessionOrigins:[origin],activeSessionOriginId:origin,tree:require('../../lib/split-view-layout').createPreset([origin],'columns')}, [{originId:origin,ownerId:id,linuxUser:null}]);
    if (!result.ok) throw new Error(JSON.stringify(result));
  });
});
function close() {
  Promise.resolve(relay.destroyAll()).finally(function () {
    relay.server.close(function () {
      fs.rmSync(fixtureHome, { recursive: true, force: true });
      process.exit(0);
    });
  });
  setTimeout(function () { process.exit(0); }, 2000).unref();
}
process.on("message", function (message) {
  if (message && message.cmd === 'approve-recovery') process.send(recovery.approve('orphan', 'admin'));
  if (message === "close") close();
  if (message === "reload") {
    config = configModule.loadConfig();
    if (process.send) process.send({ reloaded: true, config: config });
  }
});
process.on("SIGTERM", close);
// A clean CI checkout has no prepacked chunks. Build in this fixture's
// temporary home so parallel source tests never see a different entry point.
var settingsBundle;
var publicRoot = path.join(fixtureHome, 'public');
function serveSettingsBundle(req, res) {
  var match = /^\/p\/[^/]+\/(app\.js|pane-assets\/[^/?]+\.js)(?:\?|$)/.exec(req.url);
  if (!match) return false;
  var name = match[1];
  if (name !== 'app.js' && !Object.hasOwn(settingsBundle.outputs, name)) return false;
  res.setHeader('Content-Type', 'text/javascript');
  if (name === 'app.js') res.end('import "./' + settingsBundle.js + '";');
  else res.end(fs.readFileSync(path.join(publicRoot, name)));
  return true;
}
async function listen() {
  if (process.argv.includes('--built-settings')) {
    var source = path.resolve(__dirname, '../../lib/public');
    fs.cpSync(source, publicRoot, { recursive: true, filter: function (file) {
      return file !== path.join(source, 'pane-assets');
    } });
    settingsBundle = await require('../../scripts/build-pane-assets').buildPaneAssets(publicRoot);
  }
  relay.server.listen(0, "127.0.0.1", function () {
    var port = relay.server.address().port;
    if (process.send) process.send({ port: port });
    else console.log("Settings fixture: http://127.0.0.1:" + port);
  });
}
listen().catch(function (error) { console.error(error); process.exit(1); });
