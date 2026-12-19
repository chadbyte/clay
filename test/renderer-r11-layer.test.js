var test = require('node:test');
var assert = require('node:assert/strict');

test('layer names are measured after trimming and non-text layers remain ungrouped',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'geojson'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function validate(layer, collection) {
    var item = {type:'Feature',geometry:{type:'Point',coordinates:[0,0]},properties:{layer}};
    api.validateSource(JSON.stringify(collection ? {type:'FeatureCollection',features:[item]} : item),
      entry.schema,entry.constraints,entry.version);
  }
  for (var collection of [true,false]) {
    validate(' ' + 'a'.repeat(64) + ' ',collection);
    validate(2,collection);
    validate(null,collection);
    assert.throws(function () { validate('   ',collection); });
    assert.throws(function () { validate('b'.repeat(65),collection); });
  }
});
