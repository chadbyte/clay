var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('subdividing a projected edge preserves a thin triangle area',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function () {
    var api = await import('/modules/engineering-space.js');
    var d = Number.EPSILON;
    var points = [[0,-1],[2,1],[1+d,0]];
    var results = [];
    for (var ring of [points,points.slice().reverse(),[points[0],[1,0],points[1],points[2]]]) {
      var root = document.createElement('div');
      await api.gis(root,{layers:[{type:'polygon',name:'Band',points:ring}]});
      results.push(root.querySelector('label').textContent);
    }
    return results;
  });
  var rad = Math.PI/180;
  var expected = 6371.0088**2 * rad * (-2*Math.log(Math.cos(rad))/Math.asinh(Math.tan(rad))) * Number.EPSILON;
  for (var result of results) assert.ok(Math.abs(Number(result.match(/([.0-9e-]+) km/)[1])/expected-1)<0.00001,result);
});
