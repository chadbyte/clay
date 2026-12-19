var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('GIS catalogue validates only the selected GeoJSON layer label, matching the renderer', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-engineering'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  var cases = [
    [undefined,'Layer 1'], [null,'Layer 1'], [{},'Layer 1'],
    [{name:'Site'},'Site'], [{layer:' A ',name:42},'A'],
    [{layer:'a'.repeat(60)},'a'.repeat(60)], [{name:'b'.repeat(60)},'b'.repeat(60)]
  ];
  for (var empty of ['',false,null,0]) {
    cases.push([{layer:empty,name:'Site'},'Site'], [{layer:empty,name:empty},'Layer 1']);
  }
  for (var invalid of [' ', 'a'.repeat(61), ' ' + 'b'.repeat(60), 1, true, [], {}]) {
    cases.push([{layer:invalid,name:'Site'},null], [{layer:'',name:invalid},null]);
  }
  var sources = cases.map(function (item) {
    var feature = {type:'Feature',geometry:{type:'Point',coordinates:[0,0]},properties:item[0]};
    return JSON.stringify({kind:'gis',geojson:{type:'FeatureCollection',features:[feature]}});
  });
  var labels = await page.evaluate(async function (sources) {
    var renderer = await import('/modules/engineering-index.js');
    var result = [];
    for (var source of sources) {
      var root = document.createElement('div');
      try {
        await renderer.render(root,source);
      } catch (error) {
        if (error.message !== 'Invalid engineering data') throw error;
        result.push(null);
        continue;
      }
      result.push(root.querySelector('input[type=checkbox]').parentNode.textContent);
    }
    return result;
  },sources);
  assert.deepEqual(labels,cases.map(function (item) { return item[1]; }));
  sources.forEach(function (source,index) {
    function validate() {
      api.validateSource(source,entry.schema,entry.constraints,entry.version);
    }
    if (labels[index] === null) assert.throws(validate, Error, source);
    else assert.doesNotThrow(validate, source);
  });
});
