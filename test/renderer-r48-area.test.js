var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('tiny rectangles retain their border area with holes',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function () {
    var api = await import('/modules/engineering-space.js');
    var out = [];
    for (var h of [8e-76,1e-130,1e-230]) {
      function ring(a,b) { return [[a,a*h],[b,a*h],[b,b*h],[a,b*h],[a,a*h]]; }
      var root = document.createElement('div');
      await api.gis(root,{geojson:{type:'FeatureCollection',features:[
        {type:'Feature',geometry:{type:'Polygon',coordinates:[ring(0,1),ring(.25,.75)]}}
      ]}});
      out.push([h,root.querySelector('label').textContent]);
    }
    return out;
  });
  for (var [h,result] of results) {
    var expected = 0.75*h*(6371.0088*Math.PI/180)**2;
    assert.ok(Math.abs(Number(result.match(/([.0-9e-]+) km/)[1])/expected-1)<1e-5,result);
  }
});
