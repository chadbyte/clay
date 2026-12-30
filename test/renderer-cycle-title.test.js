var test = require('node:test');
var assert = require('node:assert/strict');

test('plot title limits agree in discovery and validation', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-plot'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(size) {
    var spec = { title:'x'.repeat(size), kind:'histogram', values:[1,2] };
    api.validateSource(JSON.stringify(spec), entry.schema, entry.constraints, entry.version);
  }
  assert.equal(entry.schema.properties.title.maxLength, 120);
  check(120);
  assert.throws(function () { check(121); }, /length/);
});
