var test = require('node:test');
var assert = require('node:assert/strict');
test('shared validation counts the JSON root and checks depth and lines on both sides', async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) { return item.id === 'clay-specialised'; });
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  function check(fields) {
    return validate(JSON.stringify({...fields,rendererVersion:entry.version}),entry.schema,entry.constraints,entry.version);
  }
  var value = null;
  for (var i=0;i<16;i++) value = {child:value};
  check({kind:'json',value});
  assert.throws(function () { check({kind:'json',value:[value]}); });
  check({kind:'json',value:Array(999).fill(null)});
  assert.throws(function () { check({kind:'json',value:Array(1000).fill(null)}); });
  var lines = 'x\n'.repeat(499);
  check({kind:'diff',before:lines,after:lines});
  for (var key of ['before','after']) {
    assert.throws(function () { check({kind:'diff',before:'',after:'',[key]:lines+'\n'}); });
  }
});
