var test = require('node:test');
var assert = require('node:assert/strict');

test('nested format rules match renderer inputs',async function () {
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
  check('geojson',{type:'LineString',coordinates:[[0,1],[1,2]]},{coordinates:[[0,0]]});
  check('geojson',{type:'Feature',geometry:{type:'Point',coordinates:[0,1]}},
    {geometry:{type:'Point',coordinates:[0,100]}});
  check('clay-academic',{kind:'math',matrix:[[1]],operation:'add',other:[[1]]},{other:undefined});
  check('clay-academic',{kind:'text',rows:[{original:'Ave',translation:'Hi'}]},{rows:[{original:3}]});
  check('clay-academic',{kind:'text',rows:[{original:'Ave'}]},{rows:[{original:'Ave',translation:'Hi',translations:[]}]});
  check('clay-academic',{kind:'sequence',rows:[{name:'A',sequence:'A-C'}]},{rows:[{name:'A',sequence:'A!'}]});
  check('clay-academic',{kind:'structure',atoms:[['C',0,1,2]]},{atoms:[['C',null,0,0]]});
  check('clay-academic',{kind:'geometry',objects:[{type:'point',id:'A',x:0,y:0}]},{objects:[{id:'A',type:'banana'}]});
  check('clay-engineering',{kind:'cad',title:'Example',parts:[{type:'box',size:[1,2,3]}]},
    {parts:[{type:'box',size:[1,2,3],position:[1,2]}]});
  check('clay-engineering',{kind:'crystal',title:'Crystal',cell:[1,1,1],atoms:[{xyz:[0,0,0]}]},
    {atoms:[{xyz:[0,0,0],label:3}]});

  check('clay-plot',{kind:'function',title:'Plot',expression:'x',min:0,max:1},{parameters:{pi:1}});
});
