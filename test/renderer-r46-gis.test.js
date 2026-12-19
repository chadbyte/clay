var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('containment is independent of other layers and narrow borders retain their area',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var data = await page.evaluate(async function () {
    var api = await import('/modules/engineering-space.js');
    function square(a) { return [[a,a],[1-a,a],[1-a,1-a],[a,1-a],[a,a]]; }
    var layers = [{name:'Square',type:'polygon',points:square(0)},{name:'Sites',type:'points',points:[[-1e-13,0.5],[0,0.5]]}];
    var results = [];
    for (var i=0; i<2; i++) {
      var root = document.createElement('div');
      await api.gis(root,{layers});
      results.push(root.querySelector('output').textContent);
      layers.push({name:'Far',type:'points',points:[[179,80]]});
    }
    var ring = document.createElement('div');
    await api.gis(ring,{geojson:{type:'FeatureCollection',features:[
      {type:'Feature',geometry:{type:'Polygon',coordinates:[square(0),square(2**-51)]}}
    ]}});
    results.push(ring.querySelector('label').textContent);
    return results;
  });
  assert.match(data[0],/Sites inside or on boundary: 1\/2/);
  assert.ok(data[1].startsWith(data[0]),data[1]);
  var rad = Math.PI/180;
  var area = 6371.0088**2 * rad * 2**-51 * (2*Math.sin(rad)+rad*(1+Math.cos(rad)));
  assert.ok(Math.abs(Number(data[2].match(/([.0-9e-]+) km/)[1])/area-1)<1e-5,data[2]);
});
