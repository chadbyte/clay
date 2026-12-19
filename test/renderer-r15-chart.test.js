var test = require('node:test');
var assert = require('node:assert/strict');

test('catalogue enforces the encoded fields only, including literal column names', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'vega-lite'; });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(row, type) {
    var chart = {title:'Bars',mark:'bar',data:{values:[row]},encoding:{
      x:{field:'a.b',type:type || 'nominal'}, y:{field:'constructor',type:'quantitative'}
    }};
    api.validateSource(JSON.stringify(chart), entry.schema, entry.constraints, entry.version);
  }
  check({'a.b':'x'.repeat(100),constructor:-1e100,other:{value:'y'.repeat(120)}});
  check({'a.b':1e100,constructor:1e100},'quantitative');
  for (var value of [1e101,-1e101,'1',null,{}]) {
    assert.throws(function () { check({'a.b':'A',constructor:value}); });
    assert.throws(function () { check({'a.b':value,constructor:1},'quantitative'); });
  }
  assert.throws(function () { check({'a.b':'x'.repeat(101),constructor:0},'ordinal'); });
  assert.throws(function () { check({'a.b':'A'}); });
  assert.throws(function () { check({a:{b:1},constructor:1}); });
  assert.equal(entry.schema.encodedValues.quantitative.maximum, 1e100);
  assert.equal(entry.schema.encodedValues.nominal.maxLength, 100);
});
