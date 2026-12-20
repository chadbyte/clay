var test = require('node:test');
var assert = require('node:assert/strict');

async function pageFor(t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('coordinate text refuses rounding, preserves position and recovers on replay', async function (t) {
  var page = await pageFor(t);
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(async function () {
      var root = document.querySelector('main');
      root.replaceChildren();
      (await import('/modules/academic-geometry.js')).renderGeometry(root, {kind: 'geometry', objects: [
        {id: 'A', type: 'point', x: 0, y: 0},
        {id: 'B', type: 'freePoint', x: 1, y: 0},
        {id: 'D', type: 'measurement', first: 'A', second: 'B'}
      ]});
    });
    for (var value of ['1e-325', '1.0000000000000001', '3e-324']) {
      await page.getByLabel('Point x', {exact: true}).fill(value);
      await page.getByLabel('Point x', {exact: true}).press('Enter');
      assert.equal(await page.getByLabel('D measurement').textContent(), '1.000');
      assert.match(await page.locator('main [aria-live="polite"]').textContent(), /precision/i);
    }
    for (var sample of [['5e-324', '5e-324'], ['1e-310', '1e-310'], ['1.0000e0', '1.000']]) {
      await page.getByLabel('Point x', {exact: true}).fill(sample[0]);
      await page.getByLabel('Point x', {exact: true}).press('Enter');
      assert.equal(await page.getByLabel('D measurement').textContent(), sample[1]);
      assert.equal(await page.locator('main [aria-live="polite"]').textContent(), '');
    }
  }
});

test('rational output rounds once for matrix, determinant and complex identities', async function () {
  var math = await import('../lib/public/modules/academic-linear.js');
  for (var value of [0.9999999999999999, 1.0000000000000002, -0.9999999999999999, 0.1, 5e-324, 1e-310, 1e12]) {
    assert.equal(math.matrixArithmetic([[value]], [[1]], 'multiply')[0][0], value);
    assert.equal(math.linear([[value]], false), value);
    assert.deepEqual(math.complexArithmetic([[value, 0], [1, 0]], '*'), [value, 0]);
  }
  assert.equal(math.matrixArithmetic([[1]], [[3]], 'multiply')[0][0], 3);
  assert.throws(function () { math.matrixArithmetic([[5e-324]], [[0.1]], 'multiply'); });
});

test('production polynomial and worker outputs preserve decimal coefficients', async function (t) {
  var page = await pageFor(t);
  var output = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var mod = await import('/modules/academic-maths.js');
    for (var spec of [
      {kind: 'math', polynomial: [0, 0, 0, 0.1]},
      {kind: 'math', matrix: [[0.9999999999999999]], operation: 'det'},
      {kind: 'math', complex: [[0.9999999999999999, 0], [1, 0]], operator: '*'}
    ]) await mod.render(root, spec);
    return Array.from(root.querySelectorAll('output'), function (el) { return el.textContent; });
  });
  assert.equal(output[0], 'f′(x) = 0.3x^2');
  assert.ok(output[1].includes('0.9999999999999999'), output[1]);
  assert.ok(output[2].endsWith('= (0.9999999999999999 + 0i)'), output[2]);
});
