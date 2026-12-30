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

test('small projected routes remain distinct or retain source when precision is exhausted',async function (t) {
  var page = await openPage(t);
  var readings = await page.evaluate(async function () {
    var gis = (await import('/modules/engineering-space.js')).gis;
    var results = [];
    for (var route of [
      ['EPSG:4326','EPSG:3857',[[0,0],[0,1e-15]]],
      ['EPSG:3857','EPSG:4326',[[0,0],[0,1e-10]]],
      ['EPSG:32631','EPSG:4326',[[500000,0],[500000,Number.MIN_VALUE]]]
    ]) {
      var root = document.createElement('div');
      try {
        await gis(root,{crs:route[0],outputCrs:route[1],layers:[{name:'Route',type:'line',points:route[2]}]});
        results.push(root.querySelector('pre').textContent.split('\n').map(function (pair) {return Number(pair.split(', ')[1]);}));
      } catch (error) {
        if (error.message !== 'Invalid engineering data') throw error;
        results.push(null);
      }
    }
    return results;
  });
  assert.ok(Math.abs(readings[0][1]-1.1131949079327358e-10)<1e-24);
  assert.ok(Math.abs(readings[1][1]-8.983152841195215e-16)<1e-29);
  assert.equal(readings[2],null);
});
