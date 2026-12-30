var test = require('node:test');
var assert = require('node:assert/strict');

test('circle preserves supplied radius through initial rendering and reset, including linked values', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var radius of [1.0000000000000002, 99.99999999999999, 1, 100, 2.5]) {
    for (var linked of [false, true]) {
      await page.evaluate(async function (data) {
        var root = document.querySelector('main');
        root.replaceChildren();
        root.boundRadius = data.linked;
        await (await import('/modules/academic-maths.js')).render(root, {kind: 'geometry', radius: data.radius});
      }, {radius: radius, linked: linked});
      var input = page.getByRole('slider');
      assert.ok((await page.locator('output').textContent()).startsWith('r = ' + radius + ' ·'));
      assert.equal(await input.getAttribute('aria-valuetext'), String(radius));
      assert.equal(await input.isDisabled(), linked);
      if (!linked) {
        await input.press(radius > 50 ? 'ArrowLeft' : 'ArrowRight');
        assert.notEqual(await input.getAttribute('aria-valuetext'), String(radius));
        await page.getByRole('button', {name: 'Reset circle', exact: true}).click();
        assert.ok((await page.locator('output').textContent()).startsWith('r = ' + radius + ' ·'));
        assert.equal(await input.getAttribute('aria-valuetext'), String(radius));
      }
    }
  }
});
