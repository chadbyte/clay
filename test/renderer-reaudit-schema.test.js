var test = require('node:test');
var assert = require('node:assert/strict');

async function validator(id) {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === id; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  return function (spec) { return api.validateSource(JSON.stringify(spec),entry.schema,entry.constraints,entry.version); };
}

test('all declared variants expose their required inputs and enforce their own limits', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  for (var entry of catalog.entries) {
    if (!entry.schema.kinds) continue;
    assert.deepEqual(Object.keys(entry.schema.variants).sort(),entry.schema.kinds.slice().sort());
  }
  var plot = await validator('clay-plot');
  plot({kind:'function',title:'Line',min:0,max:1,expression:'x'});
  assert.throws(function () { plot({kind:'function',title:'Line'}); });
  assert.throws(function () { plot({kind:'interval',title:'Bad',values:[['A',2]]}); });
  assert.throws(function () { plot({kind:'heatmap',title:'Bad',values:[['A',2,3]]}); });
  assert.throws(function () { plot({kind:'vector',title:'Bad',values:Array(401).fill([0,1,2,3])}); });
  for (var pair of [['clay-academic','structure'],['clay-engineering','fits'],['clay-specialised','musicxml']]) {
    if (!catalog.entries.some(function (item) { return item.id === pair[0]; })) continue;
    var check = await validator(pair[0]);
    assert.throws(function () { check({kind:pair[1]}); });
  }
});
