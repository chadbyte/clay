var test = require('node:test');
var assert = require('node:assert/strict');

test('construction references use unique prior objects of the right type', async function () {
  var entry = (await require('../lib/answer-renderer-reference').reference('catalog')).entries.find(function (item) {
    return item.id === 'clay-academic';
  });
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  for (var spec of [{radius:50},{points:[[10,10],[90,10],[50,80]]}]) {
    api.validateSource(JSON.stringify({kind:'geometry',...spec}),entry.schema,entry.constraints,entry.version);
  }
  function check(objects) {
    api.validateSource(JSON.stringify({kind:'geometry',objects}),entry.schema,entry.constraints,entry.version);
  }
  var a = {id:'A',type:'point',x:0,y:0};
  var b = {id:'B',type:'freePoint',x:1,y:1};
  var line = {id:'L',type:'line',points:['A','B']};
  var measure = {id:'M',type:'measurement',first:'A',second:'B'};
  check([a,b,line,measure]);
  assert.throws(function () { check([a,a]); });
  assert.throws(function () { check([line]); });
  assert.throws(function () { check([a,line,b]); });
  assert.throws(function () { check([a,b,line,{...measure,second:'L'}]); });
  assert.throws(function () { check([a,b,line,{id:'P',type:'perpendicular',point:'A',line:'B'}]); });
});
