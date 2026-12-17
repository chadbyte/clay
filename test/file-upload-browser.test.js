var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var fork = require('node:child_process').fork;
var chromium = require('playwright').chromium;

test('File browser uploads files and nested folders to the selected destination', { timeout: 60000 }, async function (t) {
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-browser-upload-'));
  var child = fork(path.join(__dirname, 'fixtures/pane-reuse-server.cjs'), [], {
    env: Object.assign({}, process.env, { CLAY_PANE_HIDE_BENCHMARK: '1', CLAY_PANE_FILES: '1', HOME: home, TMPDIR: home }),
    stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
  child.stderr.resume();
  t.after(async function () {
    if (child.exitCode === null && child.signalCode === null) {
      var exited = require('node:events').once(child, 'exit');
      child.kill('SIGTERM');
      await exited;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  var info = await new Promise(function (resolve, reject) {
    child.once('message', resolve);
    child.once('error', reject);
    child.once('exit', function () { reject(new Error('Fixture exited')); });
  });
  var base = 'http://127.0.0.1:' + info.port;
  var project = path.join(info.root, 'reuse');
  fs.mkdirSync(path.join(project, 'dest'));
  var nested = path.join(home, 'Photos', 'raw');
  fs.mkdirSync(nested, { recursive: true });
  fs.writeFileSync(path.join(nested, 'sample.bin'), Buffer.from([0, 1, 255]));
  var browser = await chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  var errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  await page.route('**/*', function (route) {
    var origin = new URL(route.request().url()).origin;
    return origin === base || origin === 'https://cdn.jsdelivr.net' ? route.continue() : route.abort();
  });
  await page.goto(base + '/fixture/login');
  await page.locator('#file-browser-btn').click();
  async function pick(label, files) {
    var chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    await (await chooser).setFiles(files);
  }
  await page.locator('#file-panel-upload').click();
  await pick('Upload files', [
    { name: 'root.txt', mimeType: 'text/plain', buffer: Buffer.from('root') },
    { name: 'a.md', mimeType: 'text/plain', buffer: Buffer.from('wrong') }
  ]);
  await page.locator('#file-upload-status').filter({ hasText: 'already exists' }).waitFor();
  assert.equal(fs.readFileSync(path.join(project, 'root.txt'), 'utf8'), 'root');
  assert.match(fs.readFileSync(path.join(project, 'a.md'), 'utf8'), /ALPHA_FILE_CONTENT/);
  await page.locator('.file-tree-item[data-path="root.txt"]').waitFor();
  var row = page.locator('.file-tree-item[data-path="dest"]');
  await row.click();
  await row.hover();
  await row.locator('.file-folder-upload').click();
  await pick('Upload folder', path.join(home, 'Photos'));
  await page.locator('.file-tree-item[data-path="dest/Photos"]').waitFor();
  assert.deepEqual(fs.readFileSync(path.join(project, 'dest/Photos/raw/sample.bin')), Buffer.from([0, 1, 255]));
  await row.click({ button: 'right' });
  await page.getByRole('menu', { name: 'Upload to dest' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#file-tree-context-menu').waitFor({ state: 'detached' });
  assert.equal(await page.locator('#file-tree').isVisible(), true);
  assert.deepEqual(errors, []);
});
