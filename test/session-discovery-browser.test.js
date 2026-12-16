var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var fork = require('node:child_process').fork;
var chromium = require('playwright').chromium;

test('new external CLI sessions appear without a reload or a focus change', { timeout: 60000 }, async function (t) {
  var home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'clay-discovery-ui-')));
  var child = fork(path.join(__dirname, 'fixtures/pane-reuse-server.cjs'), [], {
    env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, TMPDIR: home, SUDO_HOME: '', SUDO_USER: '',
      CLAY_INSTALL_CLAUDE_SETTINGS: '0', CLAY_PANE_DISCOVERY: '1', CLAY_PANE_HIDE_BENCHMARK: '1' }),
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  var diagnostics = '';
  child.stderr.on('data', function (data) { diagnostics = (diagnostics + data).slice(-1000); });
  t.after(async function () {
    if (child.exitCode === null && !child.signalCode) {
      var exited = require('node:events').once(child, 'exit');
      child.kill('SIGTERM');
      await exited;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  var info = await new Promise(function (resolve, reject) {
    child.once('message', resolve);
    child.once('error', reject);
    child.once('exit', function () { reject(new Error(diagnostics)); });
  });
  var cwd = path.join(info.root, 'reuse'), stamp = new Date().toISOString();
  var claude = path.join(info.root, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(claude, { recursive: true });
  var browser = await chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ serviceWorkers: 'block' });
  var base = 'http://127.0.0.1:' + info.port;
  await require('./fixtures/source-module-runtime.cjs').install(page);
  await page.goto(base + '/fixture/login');
  await page.locator('.session-item').first().waitFor();
  function active() {
    return page.evaluate(async function () { return (await import('/p/reuse/modules/store.js')).store.get('activeSessionId'); });
  }
  var selected = await active();
  assert.ok(selected != null);
  var id = '12345678-1234-4234-8234-123456789abc';
  fs.writeFileSync(path.join(claude, id + '.jsonl'), JSON.stringify({
    type: 'user', sessionId: id, entrypoint: 'cli', cwd: cwd, timestamp: stamp,
    message: { role: 'user', content: 'External Claude conversation' },
  }) + '\n');
  var day = stamp.slice(0, 10);
  var dir = path.join(info.root, '.codex', 'sessions', day.replace(/-/g, '/'));
  fs.mkdirSync(dir, { recursive: true });
  var codexId = '22345678-1234-4234-8234-123456789abc';
  fs.writeFileSync(path.join(dir, 'rollout-' + day + 'T12-00-00-' + codexId + '.jsonl'), [
    { type: 'session_meta', payload: { id: codexId, cwd: cwd, timestamp: stamp, source: 'cli', originator: 'codex_cli_rs' } },
    { type: 'event_msg', payload: { type: 'user_message', message: 'External Codex conversation' } },
  ].map(JSON.stringify).join('\n') + '\n');
  for (var name of ['Claude', 'Codex']) {
    var item = page.locator('.session-item').filter({ hasText: 'External ' + name + ' conversation' });
    await item.waitFor({ timeout: 23000 });
    assert.equal(await item.count(), 1);
  }
  assert.equal(await active(), selected);
});
