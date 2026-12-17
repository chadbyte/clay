var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var vm = require('node:vm');

function isolate(test) {
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-muse-test-home-'));
  process.env.HOME = process.env.USERPROFILE = home;
  process.env.CLAY_HOME = path.join(home, 'clay');
  process.env.CLAY_CONFIG = path.join(home, 'clay', 'daemon.json');
  process.env.MUSE_HOME = path.join(home, 'muse');
  delete process.env.SUDO_USER;
  delete process.env.SUDO_HOME;
  test.after(function () { fs.rmSync(home, { recursive: true, force: true }); });
}

function createClient(options) {
  var client = require('./project-stream-client.cjs').create(options);
  // The partial client loads the renderer without its ES module imports.
  // Supply the real plain-text preparation path before rendering any message.
  var source = fs.readFileSync(path.join(__dirname, '../../lib/public/modules/a2ui-chat.js'), 'utf8');
  vm.runInContext(source.replace(/^import .*;\n/gm, '').replace(/^export /gm, ''), client.context, { filename: 'a2ui-chat.js' });
  return client;
}

module.exports = { isolate: isolate, createClient: createClient };
