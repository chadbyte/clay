var test = require('node:test');
var assert = require('node:assert/strict');
var cp = require('node:child_process');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var chromium = require('playwright').chromium;

test('desktop sidebar pointer interactions', { timeout: 45000 }, async function (t) {
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-sidebar-test-'));
  var child = cp.fork(path.join(__dirname, 'fixtures/pane-reuse-server.cjs'), [], {
    env: Object.assign({}, process.env, {
      HOME: home, TMPDIR: home, CLAY_HOME: path.join(home, '.clay'),
      CLAY_CONFIG: path.join(home, '.clay', 'daemon.json'),
      CLAY_PANE_PRESENTATION: '1', CLAY_PANE_HIDE_BENCHMARK: '1',
    }),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  var exited = new Promise(function (resolve) { child.once('close', resolve); });
  t.after(async function () {
    child.kill('SIGTERM');
    await exited;
    fs.rmSync(home, { recursive: true, force: true });
  });
  child.stdout.resume();
  child.stderr.resume();
  var info = await new Promise(function (resolve, reject) {
    child.once('message', resolve);
    child.once('error', reject);
    child.once('exit', function (code) { reject(new Error('Fixture exited with code ' + code)); });
  });
  var browser = await chromium.launch();
  t.after(function () { return browser.close(); });
  var origin = 'http://127.0.0.1:' + info.port;

  async function openPage(t) {
    var context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
    t.after(function () { return context.close(); });
    await require('./fixtures/offline-cdn-routes.cjs').install(context);
    var page = await context.newPage();
    page.setDefaultTimeout(5000);
    await require('./fixtures/source-module-runtime.cjs').install(page);
    await page.route(/\/pane-assets\/style-[^/]+\.css(?:\?.*)?$/, function (route) {
      var url = new URL(route.request().url());
      var stylesheet = url.pathname.replace(/pane-assets\/[^/]+$/, 'style.css');
      return route.fulfill({ contentType: 'text/css', body: '@import url(' + JSON.stringify(stylesheet) + ');' });
    });
    await page.goto(origin + '/fixture/login');
    return page;
  }

  await t.test('one fast move and release across a live session iframe resizes to 310px', async function (t) {
    var page = await openPage(t);
    var response = await page.request.get(origin + '/fixture/state');
    assert.equal(response.status(), 200);
    var fixture = await response.json();
    await page.locator('[data-split-view-id="' + fixture.restoreView.id + '"] .split-view-group-open').click();
    await page.waitForFunction(function () {
      var frames = Array.from(document.querySelectorAll('#split-host .split-pane:not(.split-pane-cached) iframe'));
      return frames.length === 2 && frames.every(function (frame) {
        var identity = frame.clayPane && frame.clayPane.identity();
        return identity && identity.ready;
      });
    });
    var sidebar = page.locator('#sidebar-column');
    var handle = page.locator('#sidebar-resize-handle');
    var initial = await sidebar.boundingBox();
    var grip = await handle.boundingBox();
    var start = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
    var end = { x: Math.round(start.x + 310 - initial.width), y: start.y };
    assert.ok(end.x > initial.x + initial.width);
    assert.equal(await page.evaluate(function (point) {
      var hit = document.elementFromPoint(point.x, point.y);
      return !!hit && hit.matches('#split-host .split-pane:not(.split-pane-cached) iframe');
    }, end), true, 'destination initially hits a live session iframe');

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y);
    var during = (await sidebar.boundingBox()).width;
    await page.mouse.up();
    await page.mouse.move(end.x + 50, end.y);
    var after = (await sidebar.boundingBox()).width;
    var dragging = await handle.evaluate(function (element) { return element.classList.contains('dragging'); });
    assert.deepEqual([Math.round(during), Math.round(after), dragging], [310, 310, false],
      'the first move resizes the sidebar and release ends the drag');
  });

  await t.test('the folder create button stays hovered at both edges with full motion', async function (t) {
    var page = await openPage(t);
    await page.waitForFunction(async function () {
      var store = (await import('/p/reuse/modules/store.js')).store;
      return store.get('connected') && store.get('projectSplitViewHydrated') &&
        store.get('sessionFoldersSlug') === 'reuse';
    });
    var sidebar = page.locator('#sidebar-column');
    // Isolate hover from the separate splitter regression.
    await sidebar.evaluate(function (element) { element.style.width = '192px'; });
    await page.waitForFunction(function () {
      return document.getElementById('sidebar-column').getBoundingClientRect().width === 192;
    });
    await page.getByRole('button', { name: 'New folder', exact: true }).click();
    var name = 'Folder with a long label in a narrow sidebar';
    await page.getByPlaceholder('New folder', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Create folder', exact: true }).click();
    var button = sidebar.locator('.session-folder-header').filter({
      has: page.getByRole('button', { name: new RegExp('^(Expand|Collapse) ' + name + '\\.') }),
    }).locator('.session-folder-new-btn');
    assert.equal(await page.evaluate(function () { return matchMedia('(prefers-reduced-motion: no-preference)').matches; }), true);
    await button.waitFor();
    var rest = await button.evaluate(function (element) { return element.getBoundingClientRect().toJSON(); });
    var y = Math.round(rest.y + rest.height / 2);
    var edges = [Math.ceil(rest.x) + 1, Math.floor(rest.x + rest.width) - 2];
    for (var x of edges) {
      await page.mouse.move(x, y);
      var hover = await button.evaluate(async function (element, point) {
        var folderId = element.dataset.newSessionButton;
        var deadline = performance.now() + 300;
        var misses = 0;
        var hit;
        do {
          await new Promise(requestAnimationFrame);
          var target = document.elementFromPoint(point.x, point.y);
          hit = target && target.closest('#sidebar-column .session-folder-new-btn');
          // A server refresh may replace the row while the mouse stays still.
          if (!hit || hit.dataset.newSessionButton !== folderId) misses++;
        } while (performance.now() < deadline);
        var label = hit && hit.querySelector('.session-folder-new-label');
        return { misses: misses, hovered: !!hit && hit.matches(':hover'),
          opacity: label && Number(getComputedStyle(label).opacity),
          textWidth: label && label.getBoundingClientRect().width };
      }, { x: x, y: y });
      assert.equal(hover.misses, 0, 'the button retains the pointer throughout expansion at x=' + x);
      assert.equal(hover.hovered, true);
      assert.equal(hover.opacity, 1);
      assert.ok(hover.textWidth > 0, 'the New session label expands');
      await page.mouse.move(10, y);
      await page.waitForFunction(function (value) {
        var label = Array.from(document.querySelectorAll('#sidebar-column .session-folder-new-btn')).find(function (candidate) {
          return candidate.dataset.folderLabel === value;
        });
        var text = label && label.querySelector('.session-folder-new-label');
        return text && Number(getComputedStyle(text).opacity) === 0 && text.getBoundingClientRect().width === 0;
      }, name);
    }
  });
});
