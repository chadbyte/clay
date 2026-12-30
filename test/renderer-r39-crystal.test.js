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

test('crystal projections preserve small residuals and exact cancellation', async function (t) {
  var page = await openPage(t);
  var coordinates = await page.evaluate(async function () {
    var solid = await import('/modules/engineering-solid.js');
    var objects = solid.lattice({cell:[1,1,1],angles:[90,120,60],
      atoms:[{xyz:[1e-20,1,1]},{xyz:[0.1,0.4,0.6]}]});
    return objects.slice(12).map(function (obj) { return obj.position[0]; });
  });
  assert.deepEqual(coordinates,[1e-20,0]);
});
