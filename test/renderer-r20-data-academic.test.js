var test = require('node:test');
var assert = require('node:assert/strict');

test('decimal triangle collinearity is exact across replay, control edits and reset', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var pass = 0; pass < 2; pass++) {
    var text = await page.evaluate(async function () {
      var root = document.querySelector('main');
      root.replaceChildren();
      await (await import('/modules/academic-maths.js')).render(root, { kind: 'geometry', points: [[0, 0], [0.1, 0.3], [0.3, 0.9]] });
      return root.querySelector('output').textContent;
    });
    assert.equal(text, 'Area 0 · Degenerate triangle');
    await page.getByLabel('Cy', { exact: true }).evaluate(function (input) {
      input.value = '0.900001';
      input.dispatchEvent(new Event('input'));
    });
    assert.match(await page.locator('main output').textContent(), /^Area 5e-8 · A <0\.1° · B >179\.9° · C <0\.1°$/);
    await page.getByRole('button', { name: 'Reset triangle' }).click();
    assert.match(await page.locator('main output').textContent(), /Degenerate/);
  }
});


test('exact area distinguishes permuted and scaled collinearity from tiny nonzero areas', async function () {
  var area = (await import('../lib/public/modules/academic-linear.js')).triangleArea;
  var collinear = [[0, 0], [0.1, 0.3], [0.3, 0.9]];
  assert.equal(area(collinear), 0);
  assert.equal(area([collinear[2], collinear[0], collinear[1]]), 0);
  assert.equal(area([[1, 2], [1.1, 2.3], [1.3, 2.9]]), 0);
  assert.equal(area([[0, 0], [10, 30], [30, 90]]), 0);
  assert.ok(area([[0, 0], [0.1, 0.3], [0.3, 0.9000000000000001]]) > 0);
  assert.equal(area([[0, 0], [0.1, 0], [0, 0.3]]), 0.015);
  assert.ok(Math.abs(area([[0, 0], [1e-100, 0], [0, 1e-100]]) / 5e-201 - 1) < 1e-14);
});

test('a supplied one-ULP neighbour stays nondegenerate in the production view', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var reading = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    await (await import('/modules/academic-maths.js')).render(root, { kind: 'geometry', points: [[0, 0], [0.1, 0.3], [0.3, 0.9000000000000001]] });
    return root.querySelector('output').textContent;
  });
  assert.doesNotMatch(reading, /Degenerate/);
  assert.match(reading, /^Area 5e-18 · A <0\.1° · B >179\.9° · C <0\.1°$/);
});
