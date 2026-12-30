var test = require('node:test');
var assert = require('node:assert/strict');

test('standalone triangles use consistent exact angles during movement and replay', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  var errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  await page.goto(app.url);
  async function show(points) {
    await page.evaluate(async function (points) {
      var root = document.querySelector('main');
      root.replaceChildren();
      await (await import('/modules/academic-maths.js')).render(root, {kind: 'geometry', points: points});
    }, points);
    return page.locator('main output').textContent();
  }
  for (var pass = 0; pass < 2; pass++) {
    assert.equal(await show([[1, 1], [1.0000000000000002, 1], [1, 1.0000000000000002]]),
      'Area 2e-32 · A 90.0° · B 45.0° · C 45.0°');
    await page.getByLabel('Cy', {exact: true}).evaluate(function (input) {
      input.value = '2';
      input.dispatchEvent(new Event('input'));
    });
    assert.equal(await page.locator('main output').textContent(), 'Area 1e-16 · A 90.0° · B 90.0° · C <0.1°');
    await page.getByRole('button', {name: 'Reset triangle'}).click();
    assert.match(await page.locator('main output').textContent(), /B 45\.0° · C 45\.0°$/);
  }
  assert.equal(await show([[0, 0], [0.1, 0.3], [0.3, 0.9]]), 'Area 0 · Degenerate triangle');
  assert.equal(await show([[0, 0], [0, 0], [1, 1]]), 'Area 0 · Degenerate triangle');
  assert.equal(await show([[0, 0], [1e-200, 0], [0, 1e-200]]),
    'Area unavailable · A 90.0° · B 45.0° · C 45.0°');
  await page.getByLabel('Cy', {exact: true}).evaluate(function (input) {
    input.value = '1';
    input.dispatchEvent(new Event('input'));
  });
  assert.match(await page.locator('main output').textContent(), /^Area 5e-201/);
  assert.deepEqual(errors, []);
});
