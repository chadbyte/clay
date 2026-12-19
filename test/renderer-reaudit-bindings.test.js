var test = require('node:test');
var assert = require('node:assert/strict');

test('a radius parameter must control a circle, never a construction', async function () {
  var bind = (await import('../lib/public/modules/answer-bindings.js')).parameterItems;
  var view = {language:'clay-academic',parameter:'r',spec:{kind:'geometry',radius:{parameter:'r'}}};
  assert.equal(bind(view, 2)[0].spec.radius, 2);
  view.spec.objects = [{id:'A',type:'freePoint',x:1,y:2}];
  assert.throws(function () { bind(view, 50); }, /radius|Unused/i);
});
