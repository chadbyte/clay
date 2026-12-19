var test = require('node:test');
var assert = require('node:assert/strict');

test('function plots keep sampled x separate from supplied parameters', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var entry = catalog.entries.find(function (item) { return item.id === 'clay-plot'; });
  var validate = (await import('../lib/public/modules/answer-registry/validate.js')).validateSource;
  var bind = (await import('../lib/public/modules/answer-bindings.js')).parameterItems;
  var compute = (await import('../lib/public/modules/answer-chart-data.js')).compute;
  var spec = {title:'Slope',kind:'function',expression:'a*x',parameters:{a:2},min:0,max:1};
  var view = {language:'clay-plot',parameter:'a',spec:spec};
  validate(JSON.stringify(spec),entry.schema,entry.constraints,entry.version);
  assert.equal(bind(view,3)[0].spec.parameters.a,3);
  for (var key of ['x','pi','e']) {
    spec.parameters = {a:2,[key]:9};
    assert.throws(function () { validate(JSON.stringify(spec),entry.schema,entry.constraints,entry.version); });
    assert.throws(function () { bind(view,3); },/Reserved plot parameter/);
    assert.throws(function () { compute({rows:spec,options:{mark:'line'}}); },/Reserved plot parameter/);
  }
});
