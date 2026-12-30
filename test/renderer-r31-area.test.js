var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('a high-latitude diagonal hole subtracts less area than its projected shell in both windings',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var values = await page.evaluate(async function () {
    var api = await import('/modules/engineering-index.js');
    var shell = [[0,0],[30,0],[30,70],[0,0]];
    var hole = [[0.5,0.5],[15,34],[29.5,68],[29.5,0.5],[0.5,0.5]];
    var values = [];
    for (var coordinates of [[shell],[shell,hole],[shell.slice().reverse(),hole.slice().reverse()]]) {
      var feature = {type:'Feature',geometry:{type:'Polygon',coordinates}};
      var root = document.createElement('div');
      await api.render(root,JSON.stringify({kind:'gis',geojson:{type:'FeatureCollection',features:[feature]}}));
      values.push(root.querySelector('label').textContent);
    }
    return values;
  });
  // Independent integral of tanh(y) along each edge using log(cosh(y)).
  assert.match(values[0],/ · 13139083\.697 km²/);
  assert.match(values[1],/ · 2118117\.127 km²/);
  assert.equal(values[1],values[2]);
});
