var test = require('node:test');
var assert = require('node:assert/strict');

test('tiny construction distances and angles survive movement and replay with unique names', async function (t) {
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
      var objects = points.map(function (point, i) {
        return {id: 'ABC'[i], type: i === 1 ? 'freePoint' : 'point', x: point[0], y: point[1]};
      });
      objects.push({id: 'AB', label: 'D', type: 'measurement', first: 'A', second: 'B'});
      objects.push({id: 'AC', label: 'D', type: 'measurement', first: 'A', second: 'C'});
      objects.push({id: 'Angle', type: 'measurement', measure: 'angle', points: ['B', 'A', 'C']});
      (await import('/modules/academic-geometry.js')).renderGeometry(root, {kind: 'geometry', objects: objects});
    }, points);
  }
  for (var pass = 0; pass < 2; pass++) {
    await show([[0, 0], [1e-200, 0], [0, 1e-200]]);
    assert.equal(await page.getByLabel('Angle measurement', {exact: true}).textContent(), '90.00°');
    assert.equal(await page.getByLabel('D (AB) measurement', {exact: true}).textContent(), '1e-200');
    assert.equal(await page.getByLabel('D (AC) measurement', {exact: true}).textContent(), '1e-200');
    await page.getByLabel('Point x', {exact: true}).fill('1e-160');
    await page.getByLabel('Point x', {exact: true}).press('Enter');
    assert.equal(await page.getByLabel('D (AB) measurement', {exact: true}).textContent(), '1e-160');
    await page.getByLabel('Point x', {exact: true}).fill('0');
    await page.getByLabel('Point x', {exact: true}).press('Enter');
    assert.equal(await page.getByLabel('Angle measurement', {exact: true}).textContent(), 'Undefined angle');
  }
  await show([[0, 0], [0.1, 0.3], [0.3, 0.9]]);
  assert.equal(await page.getByLabel('Angle measurement', {exact: true}).textContent(), '0.00°');
  await show([[0.1, 0.3], [0, 0], [0.3, 0.9]]);
  assert.equal(await page.getByLabel('Angle measurement', {exact: true}).textContent(), '180.00°');
  assert.deepEqual(errors, []);
});

test('exact vector measurements retain scale, decimal cancellation and valid neighbours', async function () {
  var math = await import('../lib/public/modules/academic-linear.js');
  assert.equal(math.pointDistance([[10, 10], [10.00000001, 10]]), 1e-8);
  assert.equal(math.pointDistance([[0, 0], [3e-200, 4e-200]]), 5e-200);
  assert.equal(math.pointDistance([[0, 0], [5e-324, 0]]), 5e-324);
  assert.equal(math.pointDistance([[1, 2], [1, 2]]), 0);
  assert.equal(math.pointDistance([[0, 0], [3, 4]]), 5);
  assert.equal(math.pointAngle([[1e-200, 0], [0, 0], [0, 1e-200]]), 90);
  assert.equal(math.pointAngle([[5e-324, 0], [0, 0], [0, 5e-324]]), 90);
  assert.equal(math.pointAngle([[0.1, 0.3], [0, 0], [0.3, 0.9]]), 0);
  assert.throws(function () { math.pointAngle([[100, 0], [0, 0], [100, 5e-324]]); });
  assert.equal(math.pointAngle([[0, 0], [0.1, 0.3], [0.3, 0.9]]), 180);
  assert.ok(math.pointAngle([[0.1, 0.3], [0, 0], [0.3, 0.9000000000000001]]) > 0);
  assert.throws(function () { math.pointAngle([[0, 0], [0, 0], [1, 1]]); });
  assert.throws(function () { math.pointDistance([[0, 0], [Infinity, 0]]); });
});
