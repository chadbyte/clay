var test = require('node:test');
var assert = require('node:assert/strict');
test('converted multipart coordinates retain line and polygon ring boundaries', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var readings = await page.evaluate(async function () {
    var gis = (await import('/modules/engineering-space.js')).gis;
    var geometries = [
      {type:'MultiLineString',coordinates:[[[0,0],[1,0]],[[2,0],[3,0],[4,0]]]},
      {type:'MultiLineString',coordinates:[[[0,0],[1,0],[2,0]],[[3,0],[4,0]]]},
      {type:'Polygon',coordinates:[[[0,0],[4,0],[4,4],[0,4],[0,0]],[[1,1],[2,1],[2,2],[1,2],[1,1]]]}
    ];
    var results = [];
    for (var crs of ['EPSG:3857','EPSG:4326']) {
      for (var geometry of geometries) {
        var root = document.createElement('div');
        document.querySelector('main').append(root);
        await gis(root,{outputCrs:crs,geojson:{type:'FeatureCollection',features:[{type:'Feature',properties:{name:'Routes'},geometry:geometry}]}});
        results.push(root.querySelector('details pre').textContent);
      }
    }
    return results;
  });
  for (var offset of [0,3]) {
    assert.notEqual(readings[offset],readings[offset+1]);
    assert.match(readings[offset],/^Line 1\n[^\n]+\n[^\n]+\n\nLine 2\n/);
    assert.match(readings[offset+1],/^Line 1\n[^\n]+\n[^\n]+\n[^\n]+\n\nLine 2\n/);
    assert.match(readings[offset+2],/Polygon 1 · Outer ring/);
    assert.match(readings[offset+2],/Polygon 1 · Hole 1/);
  }
});
