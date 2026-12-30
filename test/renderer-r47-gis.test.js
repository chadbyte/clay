var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('winding and starting vertex cannot move a nearby site across the boundary',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function () {
    var api = await import('/modules/engineering-space.js');
    var points = [[0,0],[1,0],[1,80],[0,80]];
    var results = [];
    for (var i=0; i<4; i++) {
      points.push(points.shift());
      for (var ring of [points,points.slice().reverse()]) {
        var root = document.createElement('div');
        await api.gis(root,{layers:[
          {name:'Tall',type:'polygon',points:ring},
          {name:'Outside',type:'points',points:[[0.5,-1e-14],[0.5,80.00000000000001],[-1e-16,40]]},
          {name:'Inside',type:'points',points:[[0.5,0],[0.5,80],[0.5,1e-14]]}
        ]});
        results.push(root.querySelector('output').textContent);
      }
    }
    return results;
  });
  for (var result of results) assert.match(result,/Outside inside or on boundary: 0\/3 · Inside inside or on boundary: 3\/3/);
});
