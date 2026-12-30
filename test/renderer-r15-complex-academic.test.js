var test = require('node:test');
var assert = require('node:assert/strict');

async function result(left, right, operator) {
  var compute = (await import('../lib/public/modules/academic-calculation.js')).compute;
  var output = await compute({complex:[left,right], operator:operator});
  var match = /= \(([^ ]+) ([+−]) ([^i]+)i\)$/.exec(output);
  assert.ok(match, output);
  return [Number(match[1]), Number(match[3]) * (match[2] === '−' ? -1 : 1)];
}

test('complex products and quotients retain cancellation residuals', async function () {
  assert.deepEqual(await result([100000001,100000000], [100000001,100000002], '*'), [1,20000000400000002]);
  var quotient = await result([100000001,100000000], [100000002,100000001], '/');
  var denominator = Number(100000002n ** 2n + 100000001n ** 2n);
  assert.ok(Math.abs(quotient[1] / (-1 / denominator) - 1) < 1e-15, String(quotient));
  assert.ok(Math.abs(quotient[0] - Number(20000000400000002n) / denominator) < 1e-15);
});

test('complex decimals, signs, tiny divisors and invalid inputs stay consistent', async function () {
  assert.deepEqual(await result([0.1,0.3], [0.2,-0.2], '+'), [0.3,0.1]);
  assert.deepEqual(await result([0.3,-0.3], [0.2,-0.2], '-'), [0.1,-0.1]);
  assert.deepEqual(await result([0.1,0.2], [0.3,0.4], '*'), [-0.05,0.1]);
  assert.deepEqual(await result([1,2], [3,4], '*'), [-5,10]);
  assert.deepEqual(await result([0.3,0.4], [0.1,0.2], '/'), [2.2,-0.4]);
  assert.deepEqual(await result([1e12,-1e12], [-1e12,1e12], '+'), [0,0]);
  assert.deepEqual(await result([1e-12,1e-12], [1e-12,-1e-12], '-'), [0,2e-12]);
  var smallProduct = await result([1e-12,0], [1e-12,0], '*');
  assert.ok(Math.abs(smallProduct[0] / 1e-24 - 1) <= Number.EPSILON);
  assert.equal(smallProduct[1], 0);
  await assert.rejects(result([1e-300,0], [1e-300,0], '*'), /Invalid complex values/);
  for (var tiny of [1e-13, -1e-13, 9.999999999999998e-13]) {
    await assert.rejects(result([tiny,0], [1,0], '+'), /Invalid complex values/);
    await assert.rejects(result([1,0], [0,tiny], '/'), /Invalid complex values/);
  }
  await assert.rejects(result([1e12,0], [1e-300,0], '/'), /Invalid complex values/);
  assert.deepEqual(await result([1e-12,1e-12], [1e-12,1e-12], '/'), [1,0]);
  assert.deepEqual(await result([0,0], [1e-12,0], '/'), [0,0]);
  assert.deepEqual(await result([1,0], [0,1], '/'), [0,-1]);
  await assert.rejects(result([1,2], [0,0], '/'));
  await assert.rejects(result([Infinity,2], [1,0], '+'));
  await assert.rejects(result([1e13,0], [1,0], '+'));
  await assert.rejects(result([1,0], [1,0], '^'));
});

test('complex worker previews preserve small nonzero results on replay', async function (t) {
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
      await renderer.render(root, {kind:'math', complex:[[100000001,100000000],[100000001,100000002]], operator:'*'});
      await renderer.render(root, {kind:'math', complex:[[100000001,100000000],[100000002,100000001]], operator:'/'});
    });
    var output = await page.locator('main output').allTextContents();
    assert.ok(output[0].endsWith('= (1 + ' + Number(20000000400000002n) + 'i)'));
    assert.match(output[1], / − [\d.]+e-17i\)$/);
  }
});
