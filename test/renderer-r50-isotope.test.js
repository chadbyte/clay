var test = require('node:test');
var assert = require('node:assert/strict');

test('integer field validation accepts isotopes and enforces type and bounds',async function () {
  var validateFields = (await import('../lib/public/modules/answer-registry/fields.js')).validateFields;
  var rule = {type:'integer',minimum:1,maximum:999};
  [1,18,999].forEach(function (value) {
    assert.doesNotThrow(function () { validateFields(value,rule); });
  });
  ['18',18.5,0,1000,NaN,Infinity,null,true].forEach(function (value) {
    assert.throws(function () { validateFields(value,rule); },undefined,String(value));
  });
});

test('reaction catalogue accepts integer isotopes in current and versioned history',async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) {
    return item.id === 'clay-academic';
  });
  var validateSource = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  for (var version of [undefined,1]) {
    function validate(isotope) {
      var spec = {kind:'reaction',rendererVersion:version,reactants:[{formula:'O2',isotope:isotope}],products:[{formula:'O'}]};
      validateSource(JSON.stringify(spec),entry.schema,entry.constraints,entry.version);
    }
    [1,18,999].forEach(validate);
    ['18',18.5,0,1000].forEach(function (value) {
      assert.throws(function () { validate(value); });
    });
  }
});
