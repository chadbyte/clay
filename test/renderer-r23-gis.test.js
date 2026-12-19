var test = require('node:test');
var assert = require('node:assert/strict');

test('GIS counts points across parts and excludes each repeated closing position', async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) {
    return item.id === 'clay-engineering';
  });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(type,coordinates) {
    var feature = {type:'Feature',geometry:{type,coordinates}};
    var source = JSON.stringify({kind:'gis',geojson:{type:'FeatureCollection',features:[feature]}});
    api.validateSource(source,entry.schema,entry.constraints,entry.version);
  }
  var line = Array.from({length:299},function (_,i) { return [i/100,1]; });
  var triangle = [[0,0],[1,0],[0,1],[0,0]];
  check('Polygon',[triangle]);
  check('MultiLineString',[line.slice(1),line.slice(0,2)]);
  assert.throws(function () { check('MultiLineString',[line,line.slice(0,2)]); });
  assert.throws(function () { check('Polygon',[[[0,0],[1,0],[1,1],[0,1]]]); });
  function polygon(n) {
    var ring = line.slice(0,n);
    return [ring.concat([[0,0],ring[0]])];
  }
  check('MultiPolygon',[polygon(296),[triangle]]);
  assert.throws(function () { check('MultiPolygon',[polygon(297),[triangle]]); });
});
