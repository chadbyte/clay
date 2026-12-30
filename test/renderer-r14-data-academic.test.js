var test = require('node:test');
var assert = require('node:assert/strict');

test('matrix arithmetic preserves exact dot products and decimal sums', async function () {
  var calculate = (await import('../lib/public/modules/academic-calculation.js')).calculate;
  var cases = [
    ['multiply', [[100000001,100000000]], [[100000001],[-100000002]], [[1]]],
    ['multiply', [[1e200,1e200,1]], [[1e200],[-1e200],[1]], [[1]]],
    ['multiply', [[0.1,0.2]], [[3],[1]], [[0.5]]],
    ['multiply', [[1e-200]], [[1e-100]], [[1e-300]]],
    ['add', [[0.1,1e16]], [[0.2,-1e16]], [[0.3,0]]],
    ['subtract', [[0.3,1e16]], [[0.2,1e16]], [[0.1,0]]]
  ];
  cases.forEach(function (item) {
    assert.deepEqual(JSON.parse(calculate({matrix:item[1], other:item[2], operation:item[0]})), item[3]);
  });
  assert.throws(function () {
    calculate({matrix:[[1e308]], other:[[1e308]], operation:'multiply'});
  });
});

test('both matrix formats render the same exact product on replay', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var pass = 0; pass < 2; pass++) {
    await page.evaluate(async function () {
      var root = document.querySelector('main');
      root.replaceChildren();
      var renderer = await import('/modules/academic-maths.js');
      var a = [[100000001,100000000]];
      var b = [[100000001],[-100000002]];
      await renderer.render(root, {kind:'math', a:a, b:b});
      await renderer.render(root, {kind:'math', matrix:a, other:b, operation:'multiply'});
    });
    assert.equal(await page.locator('main pre').textContent(), '1');
    assert.equal(await page.locator('main output').textContent(), '[[1]]');
  }
});

test('shared arithmetic respects bounds and exact cancellation before rounding', async function () {
  var arithmetic = (await import('../lib/public/modules/academic-linear.js')).matrixArithmetic;
  var matrix = Array.from({length:16}, function (_, i) {
    return Array.from({length:16}, function (_, j) { return i === j ? 0.1 : 0; });
  });
  var doubled = arithmetic(matrix, matrix, 'add');
  assert.deepEqual(arithmetic(doubled, matrix, 'subtract'), matrix);
  var squared = arithmetic(matrix, matrix, 'multiply');
  assert.equal(squared[15][15], 0.01);
  assert.equal(squared[0][15], 0);
  assert.throws(function () { arithmetic([[1]], [[1,2],[3,4]], 'add'); });
  assert.throws(function () { arithmetic([[Infinity]], [[1]], 'multiply'); });
  assert.throws(function () { arithmetic(Array.from({length:17}, function () { return [1]; }), [[1]], 'multiply'); });
  assert.throws(function () { arithmetic([[1e-300]], [[1e-300]], 'multiply'); }, /representable/);
  assert.deepEqual(arithmetic([[1e-300,1e-300]], [[1e-300],[-1e-300]], 'multiply'), [[0]]);
});
