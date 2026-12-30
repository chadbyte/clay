var test = require('node:test');
var assert = require('node:assert/strict');

test('catalogue validates related labels, flow topology and aligned lengths', async function () {
  var entries = (await require('../lib/answer-renderer-reference').reference('catalog')).entries;
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function entry(id) { return entries.find(function (item) { return item.id === id; }); }
  function check(id, spec) {
    var item = entry(id);
    api.validateSource(JSON.stringify(spec),item.schema,item.constraints,item.version);
  }
  function plot(kind, values) { check('clay-plot',{title:'Test',kind,values}); }
  plot('box',[['a',1],['a',2]]);
  plot('heatmap',[['a','b',1],['b','a',2]]);
  plot('sankey',[['x','y',1],['y','z',1],['x','z',1]]);
  assert.throws(function () { plot('box',[['a',1],[' a',2]]); });
  assert.throws(function () { plot('heatmap',[['a','b',1],['a','b',2]]); });
  assert.throws(function () { plot('heatmap',[['a','b',1],['c',' b ',2]]); });
  assert.throws(function () { plot('sankey',[['x','x',1]]); });
  assert.throws(function () { plot('sankey',[['x','y',1],['y','z',1],['z','x',1]]); });
  assert.throws(function () { plot('sankey',[['x','y',1],[' y','z',1]]); });
  assert.throws(function () { plot('sankey',Array.from({length:40},function (_,i) { return ['x','n'+i,1]; })); });
  if (!entry('clay-academic')) return;
  function sequence(value) {
    check('clay-academic',{kind:'sequence',rows:[{name:'A',sequence:'A-'},{name:'B',sequence:value}]});
  }
  sequence('AA');
  assert.throws(function () { sequence('A'); });
  if (!entry('clay-engineering')) return;
  function signals(bits) {
    check('clay-engineering',{kind:'timing',signals:[{name:'A',bits},{name:'B',bus:['x','y']}]});
  }
  signals('10');
  assert.throws(function () { signals('1'); });
});
