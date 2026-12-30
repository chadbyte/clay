var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('small but representable polygon areas survive the final unit conversion',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var rows = await page.evaluate(async function () {
    var api = await import('/modules/engineering-space.js');
    var out = [];
    for (var size of [1e-153,1e-159,1e-161]) {
      function ring(a,b) {
        a *= size; b *= size;
        return [[a,a],[b,a],[b,b],[a,b],[a,a]];
      }
      for (var hole of [false,true]) {
        var root = document.createElement('div');
        var coordinates = [ring(0,1)];
        if (hole) coordinates.push(ring(.25,.75));
        await api.gis(root,{geojson:{type:'FeatureCollection',features:[
          {type:'Feature',geometry:{type:'Polygon',coordinates}}
        ]}});
        out.push([size,hole,root.querySelector('label').textContent]);
      }
    }
    return out;
  });
  for (var [size,hole,label] of rows) {
    var expected = (size*6371.0088*Math.PI/180)**2*(hole ? 0.75 : 1);
    assert.ok(Math.abs(Number(label.match(/([.0-9e-]+) km/)[1])/expected-1)<1e-5,label);
  }
});
