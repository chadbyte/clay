var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('repeated linked A2UI changes disconnect old previews and release resources', async function (t) {
  var running = await fixture.start(0, { auth: true, mate: false });
  t.after(function () { running.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport: { width: 900, height: 800 } });
  page.setDefaultTimeout(7000);
  await page.goto(running.url);
  await page.waitForFunction(function () { return !!window.render; });
  var doc = structuredClone(fixture.sample);
  doc.view = { language: 'clay-grid', path: '/choice', cases: ['pilot', 'all'].map(function (v) {
    return { value: v, spec: { title: 'Count', columns: ['Result'], rows: [[v]] } };
  }) };
  for (var i = 0; i < 8; i++) {
    await page.evaluate(function (d) { window.render(d); }, doc);
    await page.getByRole('cell', { name: 'pilot', exact: true }).waitFor();
    var old = await page.locator('.answer-content').elementHandle();
    await page.frameLocator('iframe').getByText('Everyone', { exact: true }).click();
    await page.getByRole('cell', { name: 'all', exact: true }).waitFor();
    assert.equal(await old.evaluate(function (e) { return e.isConnected; }), false);
    await old.dispose();
  }
  await page.evaluate(function () { document.querySelector('main').replaceChildren(); });
  var released = await page.evaluate(async function () {
    var resources = await import('/modules/answer-registry/resources.js');
    var limits = (await import('/modules/answer-registry/catalog.js')).hostLimits;
    var controller = new AbortController();
    var release = resources.reserve(controller.signal, limits.liveBytes, limits.liveElements);
    release(); controller.abort();
    return true;
  });
  assert.equal(released, true);
});
