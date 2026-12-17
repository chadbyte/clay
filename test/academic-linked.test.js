var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('A2UI numeric slider updates grouped academic math and plot previews', async function (t) {
  var server = await fixture.start(0, { auth: true, mate: false });
  t.after(function () { server.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({ viewport: { width: 900, height: 800 } });
  page.setDefaultTimeout(6000);
  var errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  await page.goto(server.url);
  await page.waitForFunction(function () { return !!window.render; });
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = { scale: 2 };
  surface.components = [{ id: 'root', component: 'Slider', label: 'Scale', min: 1, max: 4, steps: 3, value: { '@path': '/scale' } }];
  doc.view = { language: 'clay-group', inputs: [{ parameter: 'a', path: '/scale' }], spec: { views: [
    { language: 'clay-academic', spec: { kind: 'math', expression: 'a*3', variables: { a: 2 } } },
    { language: 'clay-plot', spec: { title: 'Scaled line', kind: 'function', expression: 'a*x+x^2', parameters: { a: 2 }, min: -2, max: 2 } }
  ] } };
  await page.evaluate(function (value) { window.render(value); }, doc);
  await page.waitForFunction(function () {
    return Array.from(document.querySelectorAll('.answer-content output')).some(function (el) { return el.textContent.includes('6'); });
  });
  var plotPath = page.locator('.answer-content .role-mark path').first();
  var before = await plotPath.getAttribute('d');
  await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
  await page.waitForFunction(function () {
    return Array.from(document.querySelectorAll('.answer-content output')).some(function (el) { return /9/.test(el.textContent); });
  });
  await page.waitForFunction(function (initialPath) {
    var path = document.querySelector('.answer-content .role-mark path');
    return path && path.getAttribute('d') !== initialPath;
  }, before);
  assert.match(await page.locator('.answer-content output').allTextContents().then(function (texts) { return texts.join(' '); }), /9/);
  assert.deepEqual(errors, []);
});
