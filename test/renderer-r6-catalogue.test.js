var test = require('node:test');
var assert = require('node:assert/strict');

test('the public catalogue distinguishes supported fields from malformed alternatives',async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function check(id,good,bad) {
    var entry = catalog.entries.find(function (item) { return item.id === id; });
    if (!entry) return;
    function validate(spec) {
      api.validateSource(JSON.stringify(spec),entry.schema,entry.constraints,entry.version);
    }
    validate(good);
    assert.throws(function () { validate(Object.assign({},good,bad)); },id);
  }
  check('clay-timeline',{title:'Events',events:[{label:'A',start:'2026-01-01'}]},
    {events:[{label:1,start:'2026-01-01'}]});
  check('clay-3d',{title:'Scene',objects:[{type:'box',size:[1,2,3]}]},
    {objects:[{type:'box',size:[1,2]}]});
  var x = {field:'a',type:'nominal'};
  check('vega-lite',{title:'Chart',mark:'bar',data:{values:[{a:'X',b:1}]},encoding:{x:x,y:{field:'b',type:'quantitative'}}},
    {encoding:{x:x,y:{field:'b',type:'nominal'}}});
  check('clay-equation',{expression:'a',variables:{a:1}},{variables:{a:'bad'}});
  check('clay-academic',{kind:'math',expression:'a',variables:{a:1}},{variables:{a:'bad'}});
  check('clay-academic',{kind:'reaction',reactants:[{formula:'C'}],products:[{formula:'C'}]},
    {reactants:[{formula:'C',smiles:3}]});
  var gis = {kind:'gis',layers:[{type:'points',name:'Sites',points:[[0,0]]}]};
  check('clay-engineering',gis,{geojson:{}});
  check('clay-engineering',gis,{layers:[{type:'river',name:'Sites',points:[[0,0]]}]});
  check('clay-engineering',{kind:'circuit',parts:[{type:'and',x:80,y:90}],wires:[[0,90,50,90]]},
    {parts:[{type:'unknown',x:80,y:90}]});
  check('clay-specialised',{kind:'midi',events:[[60,0,1]]},{timeUnit:'seconds'});
  check('clay-specialised',{kind:'tab',instrument:'bass',frets:[[0,1,null,3]]},{frets:[[0,1,null,3,4,5]]});
});
