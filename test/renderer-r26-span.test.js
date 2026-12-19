var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('catalogue and projection compare the complete supplied span before conversion',async function (t) {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) {
    return item.id === 'clay-engineering';
  });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var [west,east,expected] of [[-177.3,2.7,true],[-177,3.000000000000001,false],[-90,91,false],[-180,5e-324,false]]) {
    var points = [[west,0],[east,1]];
    for (var spec of [
      {kind:'gis',layers:[{name:'Range',type:'points',points}]},
      {kind:'gis',geojson:{type:'FeatureCollection',features:points.map(function (coordinates) {
        return {type:'Feature',geometry:{type:'Point',coordinates}};
      })}}
    ]) {
      var rendered = await page.evaluate(async function (input) {
        var gis = (await import('/modules/engineering-space.js')).gis;
        try { await gis(document.createElement('div'),input); return true; }
        catch (error) { if (error.message !== 'Invalid engineering data') throw error; return false; }
      },spec);
      assert.equal(rendered,expected,JSON.stringify(spec));
      function validate() { api.validateSource(JSON.stringify(spec),entry.schema,entry.constraints,entry.version); }
      if (expected) validate();
      else assert.throws(validate);
    }
  }
});
