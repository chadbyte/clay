var test = require('node:test');
var assert = require('node:assert/strict');
var cp = require('node:child_process');
var once = require('node:events').once;
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var chromium = require('playwright').chromium;

function makePdf() {
  var drawing = '0 0 0 rg 12 16 36 30 re f';
  var objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 900] /Contents 5 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 140 900] /Contents 5 0 R >>',
    '<< /Length ' + drawing.length + ' >>\nstream\n' + drawing + '\nendstream',
  ];
  var pdf = '%PDF-1.4\n';
  var offsets = objects.map(function (object, i) {
    var offset = pdf.length;
    pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  var xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(pdf);
}

test('Files previews authenticated PDFs in classic and saved View panes', { timeout: 90000 }, async function (t) {
  var home = fs.mkdtempSync(path.join(os.tmpdir(), 'clay-file-pdf-'));
  var browser, child;
  t.after(async function () {
    try { if (browser) await browser.close(); }
    finally {
      if (child && child.pid && child.exitCode === null && child.signalCode === null) {
        var exited = once(child, 'exit');
        child.kill('SIGTERM');
        var deadline = setTimeout(function () { child.kill('SIGKILL'); }, 3000);
        try { await exited; } finally { clearTimeout(deadline); }
      }
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
  child = cp.fork(path.join(__dirname, 'fixtures/pane-reuse-server.cjs'), [], {
    env: Object.assign({}, process.env, {
      HOME: home, USERPROFILE: home, TMPDIR: home, TMP: home, TEMP: home, SUDO_USER: '', SUDO_HOME: '',
      CLAY_PANE_PRESENTATION: '1', CLAY_PANE_FILES: '1', CLAY_PANE_HIDE_BENCHMARK: '1', CLAY_PANE_BENCH: '',
    }),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  var diagnostics = '';
  child.stdout.resume();
  child.stderr.setEncoding('utf8').on('data', function (text) { diagnostics = (diagnostics + text).slice(-3000); });
  var info = await new Promise(function (resolve, reject) {
    child.once('message', resolve);
    child.once('error', reject);
    child.once('exit', function (code) { reject(new Error('Files fixture exited (' + code + ')\n' + diagnostics)); });
  });
  var base = 'http://127.0.0.1:' + info.port;
  var project = path.join(info.root, 'reuse'), bytes = makePdf();
  fs.writeFileSync(path.join(project, 'fixture.pdf'), bytes);
  fs.writeFileSync(path.join(project, 'bad.pdf'), '<!doctype html><title>This file is HTML</title>');
  var large = path.join(project, 'large.pdf');
  fs.writeFileSync(large, bytes);
  fs.truncateSync(large, 5 * 1024 * 1024 + 1);
  fs.writeFileSync(path.join(info.root, 'outside.pdf'), bytes);
  fs.symlinkSync(path.join(info.root, 'outside.pdf'), path.join(project, 'outside-link.pdf'));

  function previewUrl(name) { return base + '/p/reuse/api/file/pdf-preview?path=' + encodeURIComponent(name); }
  var unauthenticated = await fetch(previewUrl('fixture.pdf'), { redirect: 'manual' });
  assert.notEqual(unauthenticated.headers.get('content-type'), 'application/octet-stream');
  assert.notDeepEqual(Buffer.from(await unauthenticated.arrayBuffer()), bytes);
  var otherAccount = await fetch(previewUrl('fixture.pdf'), {
    redirect: 'manual', headers: { Cookie: 'relay_auth_user=pane-replacement-token' },
  });
  assert.ok([403, 404].includes(otherAccount.status));

  browser = await chromium.launch();
  var page = await browser.newPage({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  var errors = [];
  var pdfRequests = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  page.on('response', function (result) {
    if (/\/pdf-preview(?:-assets\/|\?)/.test(result.url())) pdfRequests.push(result.status() + ' ' + result.url());
  });
  await page.route('**/*', function (route) {
    var url = new URL(route.request().url());
    if (url.origin === base) {
      if (url.pathname === '/api/github-stars') return route.fulfill({ json: { stars: null } });
      return route.continue();
    }
    if (url.origin === 'https://cdn.jsdelivr.net' && route.request().method() === 'GET') return route.continue();
    return route.abort();
  });
  await require('./fixtures/source-module-runtime.cjs').install(page);
  await page.goto(base + '/fixture/login');
  var data = await (await page.request.get(base + '/fixture/state')).json();
  var response = await page.request.get(previewUrl('fixture.pdf'));
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.body(), bytes);
  assert.equal(response.headers()['content-type'], 'application/octet-stream');
  assert.equal(response.headers()['content-disposition'], 'attachment');
  assert.equal(response.headers()['x-content-type-options'], 'nosniff');
  assert.equal(response.headers()['cache-control'], 'no-store');
  assert.equal((await page.request.get(previewUrl('a.md'))).status(), 415);
  var mislabeled = await page.request.get(previewUrl('bad.pdf'));
  assert.equal(mislabeled.status(), 415);
  assert.match(mislabeled.headers()['content-type'], /^text\/plain/);
  assert.doesNotMatch(await mislabeled.text(), /<!doctype html>/i);
  assert.equal((await page.request.get(previewUrl('large.pdf'))).status(), 413);
  assert.equal((await page.request.get(previewUrl('outside-link.pdf'))).status(), 403);
  assert.equal((await page.request.get(previewUrl('../outside.pdf'))).status(), 403);
  var downloadResponse = await page.request.get(base + '/p/reuse/api/file/download?path=fixture.pdf');
  assert.deepEqual(await downloadResponse.body(), bytes);
  assert.match(downloadResponse.headers()['content-disposition'], /^attachment; filename="fixture\.pdf"/);

  await page.locator('.session-item[data-session-id="' + data.standaloneId + '"]').first().waitFor();
  // A standalone Worker stays in the classic shell, without a singleton View.
  await page.evaluate(async function (id) {
    (await import('/p/reuse/modules/split-view-presentations.js')).switchToStandalone(id);
  }, data.restoreView.workerId);
  await page.waitForFunction(async function (id) {
    var store = (await import('/p/reuse/modules/store.js')).store;
    return store.get('activeSessionId') === id && !store.get('projectSplitViewActiveId') && store.get('connected');
  }, data.restoreView.workerId);
  async function open(name) {
    await page.evaluate(async function (file) { (await import('/p/reuse/modules/filebrowser.js')).openFile(file); }, name);
  }
  async function rendered(panel, number, checkFit) {
    var id = await panel.getAttribute('id');
    try {
      await page.waitForFunction(function (expected) {
        var activePane = document.getElementById(expected.id);
        var body = activePane && activePane.querySelector('.file-viewer-body');
        var canvas = body && body.querySelector('canvas[aria-label="' + expected.label + '"]');
        // A resize can replace the canvas between frames. Check the current
        // pane, layout and pixels together on every retry.
        if (!canvas || !canvas.isConnected || !body.isConnected || !canvas.width || !canvas.height) return false;
        if (body.querySelector('.file-pdf-toolbar [aria-live]').textContent !== expected.label) return false;
        var bounds = canvas.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0 || getComputedStyle(canvas).visibility !== 'visible') return false;
        if (expected.checkFit && (!body.clientWidth || !body.clientHeight ||
            getComputedStyle(body).visibility !== 'visible' || bounds.width > body.clientWidth)) return false;
        var pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        for (var i = 0; i < pixels.length; i += 4) if (pixels[i + 3] && pixels[i] < 30) return true;
        return false;
      }, { id: id, label: 'Page ' + number + ' of 2', checkFit: !!checkFit });
    } catch (error) {
      assert.fail([error.message, await panel.locator('.file-viewer-body').allTextContents(), pdfRequests, errors].join('\n'));
    }
  }

  async function changePageAtScroll(panel, from, to) {
    var initial = await panel.locator('.file-viewer-body').evaluate(function (body, expected) {
      body.scrollTop = 120;
      var scrollTop = body.scrollTop;
      var toolbar = body.querySelector('.file-pdf-toolbar');
      toolbar.querySelectorAll('button')[expected.next ? 1 : 0].click();
      return {
        scrollTop: scrollTop,
        counter: toolbar.querySelector('[aria-live]').textContent,
        canvas: body.querySelector('canvas').getAttribute('aria-label'),
      };
    }, { next: to > from });
    assert.equal(initial.scrollTop, 120, 'source page is scrolled');
    assert.equal(initial.counter, 'Page ' + from + ' of 2');
    assert.equal(initial.counter, initial.canvas, 'counter still describes the visible canvas while the next page renders');
    await rendered(panel, to);
    var position = await panel.locator('.file-viewer-body').evaluate(function (body) {
      return { top: body.scrollTop, range: body.scrollHeight - body.clientHeight };
    });
    assert.ok(position.range >= 120, 'the destination is still tall enough to scroll');
    assert.equal(position.top, 0, 'page navigation resets the viewer to the top');
  }

  async function resizeAtScroll(panel, width, number) {
    var body = panel.locator('.file-viewer-body');
    var id = await panel.getAttribute('id');
    assert.equal(await body.evaluate(function (element) {
      element.querySelector('canvas').dataset.beforeResize = 'true';
      element.scrollTop = 120;
      return element.scrollTop;
    }), 120);
    await page.setViewportSize({ width: width, height: 780 });
    await page.waitForFunction(function (paneId) {
      var pane = document.getElementById(paneId);
      return !!(pane && pane.querySelector('canvas:not([data-before-resize])'));
    }, id);
    await rendered(panel, number, true);
    assert.equal(await body.evaluate(function (element) { return element.scrollTop; }), 120,
      'resizing and repainting the same page preserves scroll');
  }

  var classic = page.locator('#file-viewer');
  await open('fixture.pdf');
  await rendered(classic, 1);
  await changePageAtScroll(classic, 1, 2);
  await changePageAtScroll(classic, 2, 1);
  await resizeAtScroll(classic, 1000, 1);
  await classic.locator('#file-viewer-refresh').click();
  await rendered(classic, 1);
  await open('bad.pdf');
  await classic.getByText('This PDF could not be previewed.').waitFor();
  assert.equal(await classic.locator('.file-pdf-page canvas').count(), 0);
  var download = page.waitForEvent('download');
  await classic.getByRole('button', { name: 'Download PDF', exact: true }).click();
  assert.equal((await download).suggestedFilename(), 'bad.pdf');

  await page.setViewportSize({ width: 390, height: 780 });
  await open('fixture.pdf');
  await rendered(classic, 1, true);
  await classic.getByRole('button', { name: 'Next page' }).click();
  await rendered(classic, 2);

  await page.setViewportSize({ width: 1800, height: 1000 });
  await page.evaluate(async function () { (await import('/p/reuse/modules/filebrowser.js')).closeFileViewer(); });
  await page.locator('[data-split-view-id="' + data.restoreView.id + '"] .split-view-group-open').click();
  await page.locator('#split-host > .split-pane:not(.split-pane-cached) iframe').nth(1).waitFor();
  await open('fixture.pdf');
  var split = page.locator('.file-instance');
  await rendered(split, 1);
  await changePageAtScroll(split, 1, 2);
  await changePageAtScroll(split, 2, 1);
  await resizeAtScroll(split, 390, 1);
  await changePageAtScroll(split, 1, 2);
  await page.setViewportSize({ width: 1800, height: 1000 });
  await split.getByRole('button', { name: 'Source', exact: true }).click();
  await split.getByText('Binary file', { exact: true }).waitFor();
  await split.getByRole('button', { name: 'Preview', exact: true }).click();
  await rendered(split, 1);
  await open('a.md');
  await split.getByText('ALPHA_FILE_CONTENT', { exact: true }).waitFor();
  assert.equal(await split.locator('.file-pdf-preview').count(), 0);
  await open('fixture.pdf');
  await rendered(split, 1);
  await page.waitForFunction(async function () {
    var store = (await import('/p/reuse/modules/store.js')).store;
    var runtime = store.get('savedWorkspaceRuntime');
    var view = store.get('projectSplitViews').find(function (view) { return view.id === store.get('projectSplitViewActiveId'); });
    return runtime && !runtime.restoring && !runtime.desired && !runtime.inflight && view &&
      view.workspace.panes.some(function (pane) { return pane.kind === 'file' && pane.resource.path === 'fixture.pdf'; });
  });
  await page.reload();
  await rendered(split, 1);
  assert.deepEqual(errors, []);
});
