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

test('inverse Mercator refuses misleading distances but retains resolvable routes',async function (t) {
  var page = await openPage(t);
  var label = await page.evaluate(async function () {
    var root = document.createElement('div');
    var gis = (await import('/modules/engineering-space.js')).gis;
    try {
      await gis(root,{crs:'EPSG:3857',outputCrs:'EPSG:4326',layers:[
      {name:'Short',type:'line',points:[[15000000,0],[15000000.000000002,0]]}
      ]});
      throw Error('Expected imprecise conversion to be refused');
    } catch (error) {
      if (error.message !== 'Invalid engineering data') throw error;
    }
    await gis(root,{crs:'EPSG:3857',outputCrs:'EPSG:4326',layers:[
      {name:'Short',type:'line',points:[[15000000,0],[15000000.001,0.0001]]}
    ]});
    return root.textContent;
  });
  var km = Number(label.match(/([.0-9e-]+) km/)[1]);
  assert.ok(km > 9e-7 && km < 1.1e-6,label);
});
