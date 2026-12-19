var test = require('node:test');
var assert = require('node:assert/strict');

test('catalogue restricts tree identifiers and validates nested function plots', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function validate(id, spec) {
    var entry = catalog.entries.find(function (item) { return item.id === id; });
    api.validateSource(JSON.stringify(spec),entry.schema,entry.constraints,entry.version);
  }
  for (var kind of ['syntax','genealogy']) {
    var tree = {kind,title:'Tests',nodes:[{id:'A-1_',label:'A'},{id:'b'.repeat(64),label:'B'}],edges:[['A-1_','b'.repeat(64)]]};
    validate('clay-tree',tree);
    for (var id of ['A B','a'.repeat(65),'C!']) {
      assert.throws(function () { validate('clay-tree',{...tree,nodes:[{id,label:'A'}],edges:[]}); });
      assert.throws(function () { validate('clay-tree',{...tree,edges:[['A-1_',id]]}); });
    }
  }
  if (!catalog.entries.some(function (item) { return item.id === 'clay-academic'; })) return;
  function link(options, parameter) {
    var plot = {kind:'function',title:'Slope',min:0,max:1,expression:'a*x',...options};
    validate('clay-academic',{kind:'geometry',objects:[{id:'A',type:'freePoint',x:1,y:0}],
      linkedPlot:{point:'A',axis:'x',parameter,plot}});
  }
  link({},'a');
  link({parameters:{b:1},expression:'a*x+b',rendererVersion:1},'a');
  for (var bad of [{values:[1]},{kind:'histogram'},{title:' '},{parameters:{pi:1}},{min:null},
    {rendererVersion:2},{title:'x'.repeat(121)},{expression:undefined}]) {
    assert.throws(function () { link(bad,'a'); });
  }
  for (var reserved of ['pi','e','x','prototype','constructor']) assert.throws(function () { link({},reserved); });
});
