var test = require('node:test');
var assert = require('node:assert/strict');

test('registry rejects mixed geometry and invalid numeric shapes before dispatch', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function invalid(spec) {
    var entry = catalog.entries.find(function (item) { return item.schema.kinds?.includes(spec.kind); });
    if (entry) assert.throws(function () { api.validateSource(JSON.stringify(spec),entry.schema,entry.constraints,entry.version); });
  }
  invalid({kind:'geometry',radius:2,derivative:'x^2'});
  invalid({kind:'math',expression:'x',radius:2});
  invalid({kind:'cad',title:'Test',parts:[{type:'box',size:[1.5,1,1]}]});
  invalid({kind:'audio',rate:8000,samples:[0]});
  invalid({kind:'audio',rate:8000.5,samples:Array(64).fill(0)});
  invalid({kind:'midi',events:[[]]});
  invalid({kind:'midi',events:[[60.5,0,1]]});
  invalid({kind:'fits',source:'Image',base64:'AA==',hdu:0.5});
  invalid({kind:'fits',source:'Image',base64:'AA==',hdu:16});
  invalid({kind:'candles',rows:[['A',1,1,1,1,0]],period:1.5});
  invalid({kind:'tab',frets:[[1,2,3]]});
  invalid({kind:'tab',frets:[[1,2,3,4,5,25]]});
  invalid({kind:'tab',frets:[[1,2,3,4,5,0.5]]});
  invalid({kind:'geometry',radius:3,points:[[0,0],[0,1],[1,0]]});
  invalid({kind:'geometry',radius:3,linkedPlot:{}});
  invalid({kind:'geometry',points:[[0,0],[0,101],[1,0]]});
  invalid({kind:'text',tei:'<p>A</p>',rows:[{original:'B'}]});
  invalid({kind:'math',polynomial:[1000000001]});
  invalid({kind:'timing',signals:[{}]});
  invalid({kind:'timing',signals:[{name:'A',bits:'102'}]});
  invalid({kind:'sky',epoch:'J2000',source:'Example',objects:[{}]});
  invalid({kind:'citation',bibtex:'@book{a,title={First}}',csl:[{title:'Second'}]});
  invalid({kind:'citation',csl:[{title:'First'}],doi:'10.1234/test'});
  invalid({kind:'citation',csl:[{}]});
  invalid({kind:'reaction',reactants:[{}],products:[{formula:'B'}]});
  invalid({kind:'math',variable:'e',derivative:'e'});
  invalid({kind:'math',complex:[[1e13,0],[1,1]],operator:'+'});
  invalid({kind:'math',complex:[[1e-13,0],[1,1]],operator:'+'});
  invalid({kind:'crystal',title:'Cell',cell:[1,1,1],atoms:[{xyz:[2,0,0]}]});
  invalid({kind:'planets',utc:'2024-01-01T00:00:00Z',bodies:['Earth']});
  invalid({kind:'candles',rows:[['A',1,1,1,1,-1]]});
  invalid({kind:'sgf',sgf:'(;SZ[9])',variations:[false]});
  var bind = (await import('../lib/public/modules/answer-bindings.js')).parameterItems;
  var spec = {kind:'geometry',radius:{parameter:'a'},derivative:'x^2'};
  assert.throws(function () { bind({language:'clay-academic',parameter:'a',spec:spec},2); });
});
