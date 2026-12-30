var test = require('node:test');
var assert = require('node:assert/strict');

test('timing samples retain exact decimal periods while scrubbing and replaying', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var sample of [
    {period: 100000000.00001, second: '100000000.00001', fourth: '300000000.00003', last: '9500000000.00095'},
    {period: 100000000.00002, second: '100000000.00002', fourth: '300000000.00006', last: '9500000000.0019'},
    {period: 0.1, second: '0.1', fourth: '0.3', last: '9.5'},
    {period: 1e-6, second: '0.000001', fourth: '0.000003', last: '0.000095'},
    {period: 1e9, second: '1000000000', fourth: '3000000000', last: '95000000000'}
  ]) {
    for (var pass = 0; pass < 2; pass++) {
      await page.evaluate(async function (period) {
        var root = document.querySelector('main');
        root.replaceChildren();
        (await import('/modules/engineering-circuits.js')).timing(root, {
          sampleNs: period, signals: [{name: 'CLK', bits: '01'.repeat(48)}]
        });
      }, sample.period);
      var cursor = page.getByRole('slider', {name: 'Sample', exact: true});
      assert.equal(await page.locator('main output').textContent(), '1 · 0 ns · CLK 0');
      await cursor.press('ArrowRight');
      assert.equal(await page.locator('main output').textContent(), '2 · ' + sample.second + ' ns · CLK 1');
      await cursor.press('ArrowRight');
      await cursor.press('ArrowRight');
      assert.equal(await page.locator('main output').textContent(), '4 · ' + sample.fourth + ' ns · CLK 1');
      await cursor.press('End');
      assert.equal(await page.locator('main output').textContent(), '96 · ' + sample.last + ' ns · CLK 1');
    }
  }
});
