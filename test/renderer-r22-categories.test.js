var test = require('node:test');
var assert = require('node:assert/strict');

test('standalone category names distinguish repeated observations from ambiguous labels', async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) {
    return item.id === 'vega-lite';
  });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(x,other) {
    var chart = {title:'Data',mark:'bar',data:{values:[{x,y:1},{x:other,y:2}]},encoding:{
      x:{field:'x',type:'nominal'},y:{field:'y',type:'quantitative'}
    }};
    api.validateSource(JSON.stringify(chart),entry.schema,entry.constraints,entry.version);
  }
  check('A','A');
  check('A','B');
  assert.throws(function () { check('A',' A '); });
  assert.throws(function () { check(1,'1'); });
});
