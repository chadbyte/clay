var test = require('node:test');
var assert = require('node:assert/strict');

function construction(points) {
  var objects = points.map(function (point, i) {
    return {id:'P'+i,type:i === points.length-1 ? 'freePoint' : 'point',x:point[0],y:point[1]};
  });
  objects.push({id:'Area',type:'measurement',measure:'area',points:objects.map(function (o) { return o.id; })});
  return {kind:'geometry',objects:objects};
}

test('construction areas preserve translated residuals, collinearity and recovery', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  var errors = [];
  page.on('pageerror',function (error) { errors.push(error.message); });
  await page.goto(app.url);
  async function show(points) {
    await page.evaluate(async function (spec) {
      var root = document.querySelector('main');
      root.replaceChildren();
      (await import('/modules/academic-geometry.js')).renderGeometry(root,spec);
    },construction(points));
    return page.getByLabel('Area measurement').textContent();
  }
  for (var pass = 0; pass < 2; pass++) {
    assert.equal(await show([[10,10],[10.00000001,10],[10,10.00000001]]),'5e-17');
    await page.getByLabel('Point y',{exact:true}).fill('10.00000002');
    await page.getByLabel('Point y',{exact:true}).press('Enter');
    assert.equal(await page.getByLabel('Area measurement').textContent(),'1e-16');
  }
  assert.equal(await show([[0,0],[0.1,0.3],[0.3,0.9]]),'0.000');
  assert.equal(await show([[0,0],[1e-200,0],[0,1e-200]]),'Undefined');
  await page.getByLabel('Point y',{exact:true}).fill('1');
  await page.getByLabel('Point y',{exact:true}).press('Enter');
  assert.equal(await page.getByLabel('Area measurement').textContent(),'5e-201');
  assert.deepEqual(errors,[]);
});

test('bounded exact polygon areas support every allowed vertex count and orientation', async function () {
  var area = (await import('../lib/public/modules/academic-linear.js')).polygonArea;
  assert.equal(typeof area,'function');
  for (var count = 3; count <= 20; count++) {
    var points = Array.from({length:count-1},function (_,i) { return [i,0]; });
    points.push([0,2]);
    assert.equal(area(points),count-2);
    assert.equal(area(points.slice().reverse()),count-2);
  }
  assert.equal(area([[0,0],[2,0],[2,2],[1,1],[0,2]]),3);
  assert.equal(area([[0,0],[0.1,0.3],[0.3,0.9]]),0);
  assert.equal(area([[10,10],[10.00000001,10],[10.00000001,10.00000001],[10,10.00000001]]),1e-16);
  assert.throws(function () { area([[0,0],[1,0]]); });
  assert.throws(function () { area(Array(21).fill([0,0])); });
  assert.throws(function () { area([[0,0],[1,0],[Infinity,1]]); });
  assert.throws(function () { area([[0,0],[1e-200,0],[0,1e-200]]); });
});
