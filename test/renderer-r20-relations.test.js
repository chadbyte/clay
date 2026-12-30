var test = require('node:test');
var assert = require('node:assert/strict');

test('catalogue checks data relationships before dispatching to domain renderers', async function () {
  var entries = (await require('../lib/answer-renderer-reference').reference('catalog')).entries;
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function entry(id) { return entries.find(function (item) { return item.id === id; }); }
  function check(id, spec) {
    var item = entry(id);
    api.validateSource(JSON.stringify(spec),item.schema,item.constraints,item.version);
  }
  function plot(kind, values) { check('clay-plot',{title:'Test',kind,values}); }
  for (var kind of ['contour','surface']) {
    plot(kind,[[1,2],[3,4]]);
    assert.throws(function () { plot(kind,[[1,2],[3,4,5]]); });
  }
  plot('interval',[['A',1,1]]);
  assert.throws(function () { plot('interval',[['A',2,1]]); });
  assert.throws(function () { plot('interval',[['A',1,2],[' A ',3,4]]); });
  assert.throws(function () { check('clay-plot',{title:'T',kind:'function',min:1,max:1,expression:'x'}); });
  if (!entry('clay-academic')) return;
  function maths(spec) { check('clay-academic',{kind:'math',...spec}); }
  maths({matrix:[[1,2]],operation:'transpose'});
  maths({matrix:[[1,2]],other:[[1],[2]],operation:'multiply'});
  maths({from:'ft',to:'km',value:2});
  for (var invalid of [
    {matrix:[[1,2],[3]],operation:'transpose'}, {matrix:[[1,2]],operation:'inv'},
    {matrix:[[1],[2]],operation:'det'}, {a:[[1,2]],b:[[1]]},
    {matrix:[[1,2]],other:[[1]],operation:'add'}, {matrix:[[1,2]],other:[[1]],operation:'multiply'},
    {matrix:[[1,2]],other:[[1],[2]],operation:'subtract'}, {from:'kg',to:'m',value:1}
  ]) assert.throws(function () { maths(invalid); });
  if (!entry('clay-engineering')) return;
  function planets(utc) { check('clay-engineering',{kind:'planets',utc,bodies:['Mars']}); }
  planets('2024-02-29T00:00:00Z');
  assert.throws(function () { planets('2025-02-29T00:00:00Z'); });
  assert.throws(function () { planets('2024-02-29T24:00:00Z'); });
  var object = {name:'A',ra:0,dec:0,mag:1};
  function sky(objects) { check('clay-engineering',{kind:'sky',epoch:'J2000',source:'Test',objects,lines:[[0,1]]}); }
  sky([object,object]);
  assert.throws(function () { sky([object]); });
});
