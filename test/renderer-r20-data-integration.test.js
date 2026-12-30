var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('numeric input round trips decimal significands and exponents without losing digits', async function () {
  var numericValue = (await import('../lib/a2ui/view-contract.mjs')).numericValue;
  ['3e-324', '-3e-324', '8e-324', '1.0000000000000001', '0.10000000000000001', '1e-325'].forEach(function (value) {
    assert.equal(numericValue(value), null, value);
  });
  ['5e-324', '50e-325', '5.000e-324', '1e-310', '10.00e-311', '0.1000', '001.00e-1', '-2.500e1', '1.0000', '0e999999999999999999', '-0.00e-99999999999'].forEach(function (value) {
    assert.ok(numericValue(value) === Number(value), value);
  });
});

test('linked numeric field clears rounded values and recovers exact decimal spellings on replay', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = { a: '5e-324' };
  surface.components = [{ id: 'root', component: 'TextField', variant: 'number', label: 'A', value: { '@path': '/a' } }];
  doc.view = { language: 'clay-group', path: '/a', parameter: 'a', spec: { views: [
    { language: 'clay-grid', spec: { title: 'Value', columns: ['A'], rows: [[{ parameter: 'a' }]] } },
    { language: 'clay-equation', spec: { expression: 'a*10^300*10^24' } }
  ] } };
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(function (source) { window.render(source); }, doc);
    await page.getByRole('cell', { name: '5e-324', exact: true }).waitFor();
    var input = page.frameLocator('iframe').getByRole('spinbutton');
    for (var invalid of ['3e-324', '1.0000000000000001']) {
      await input.fill(invalid);
      await page.getByText('Enter a number between', { exact: false }).waitFor({ timeout: 5000 });
      assert.equal(await page.getByRole('cell').count(), 0);
      assert.equal(await page.locator('.answer-content output').count(), 0);
      await input.fill('50e-325');
      await page.getByRole('cell', { name: '5e-324', exact: true }).waitFor();
    }
  }
});
