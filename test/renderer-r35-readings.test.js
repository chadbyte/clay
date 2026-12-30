var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('tiny distances stay nonzero down to subnormal inputs',async function (t) {
  var page = await openPage(t);
  var readings = await page.evaluate(async function () {
    var gis = (await import('/modules/engineering-space.js')).gis;
    var root = document.createElement('div');
    await gis(root,{layers:[1e-200,Number.MIN_VALUE,0].map(function (x,i) {
      return {name:'Route '+i,type:'line',points:[[0,0],[x,0]]};
    })});
    return root.textContent;
  });
  assert.match(readings,/1\.11195e-198 km/);
  assert.match(readings,/5\.5e-322 km/);
  assert.match(readings,/0\.000 km/);
});

test('a small crystal displacement remains visible on the right Cartesian axis',async function (t) {
  var page = await openPage(t);
  var sites = await page.evaluate(async function () {
    var root = document.createElement('div');
    (await import('/modules/engineering-solid.js')).solid(root,{kind:'crystal',title:'Cell',cell:[1,1,1],
      atoms:[{xyz:[0.000001,0,0]},{xyz:[0,0.000001,0]}]});
    return root.querySelector('details').textContent;
  });
  assert.match(sites,/→ \(0\.000001, 0, 0\)/);
  assert.match(sites,/→ \(0, 0\.000001, 0\)/);
});
