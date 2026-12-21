var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'login-viewport-'));
process.env.HOME = home;
process.env.CLAY_HOME = path.join(home, '.clay');
process.env.CODEX_HOME = path.join(home, '.codex');
require('./helpers/yoke-no-provider-processes.cjs');
test.after(function () { fs.rmSync(home, {recursive: true, force: true}); });

test('only the current authorised login modal can resize its exact terminal', function (t) {
  var sizes = [], direct = [], permitted = true;
  var terminal = require('../lib/terminal');
  t.mock.method(terminal, 'createTerminal', function () {
    return { onData: function () {}, onExit: function () {}, kill: function () {},
      resize: function (cols, rows) { sizes.push([cols, rows]); } };
  });
  function sendTo(ws, msg) { direct.push({ ws: ws, msg: msg }); }
  var tm = require('../lib/terminal-manager').createTerminalManager({ sendTo: sendTo, send: function () {} });
  var login = require('../lib/project-vendor-login').attachVendorLogin({
    tm: tm, slug: 'fixture', sm: { sessions: new Map() }, sendTo: sendTo, send: function () {},
    requestAccess: { canAccessProject: function () { return true; }, hasPermission: function () { return permitted; } }
  });
  t.after(function () { login.destroy(); tm.destroyAll(); });
  var owner = {_clayUser: {id: 'owner'}}, peer = {_clayUser: owner._clayUser};
  var other = {_clayUser: owner._clayUser}, foreign = {_clayUser: {id: 'other'}};
  function start() {
    login.handleVendorLoginMessage(owner, {type: 'vendor_login_start', vendor: 'claude', mode: 'terminal'});
    var ready = direct.filter(function (e) { return e.msg.type === 'vendor_login_ready'; }).pop();
    assert.equal(ready.ws, owner);
    assert.ok(ready.msg.loginAttachKey);
    assert.ok(!JSON.stringify(login.listFlows(owner)).includes(ready.msg.loginAttachKey));
    return ready.msg.loginAttachKey;
  }
  function attach(ws, key) {
    var handled = login.handleVendorLoginMessage(ws, {type: 'term_attach', id: 1, loginAttachKey: key});
    if (!handled) tm.attach(1, ws);
    return !handled;
  }
  function resize(ws, cols) {
    if (!login.handleVendorLoginMessage(ws, {type: 'term_resize', id: 1, cols: cols, rows: 18})) {
      tm.resize(1, cols, 18, ws);
    }
  }
  var first = start();
  assert.equal(attach(foreign, first), false);
  assert.equal(attach(peer, first), true);
  assert.equal(attach(other, first), false);
  resize(other, 40);
  resize(peer, 10000);
  resize(peer, 38);
  assert.equal(tm.inspect(1).cols, 38);
  var next = start();
  resize(peer, 70);
  assert.equal(attach(other, next), true);
  resize(other, 64);
  permitted = false;
  resize(other, 65);
  permitted = true;
  login.handleVendorLoginMessage(other, {type: 'term_detach', id: 1});
  resize(other, 66);
  login.handleVendorLoginMessage(owner, {type: 'vendor_login_cancel', vendor: 'claude'});
  assert.equal(attach(peer, first), false);
  assert.deepEqual(sizes, [[38, 18], [64, 18]]);
});
