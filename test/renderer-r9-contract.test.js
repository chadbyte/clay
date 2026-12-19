var test = require('node:test');
var assert = require('node:assert/strict');

test('renderer catalogue enforces measured inputs and encoded bounds', async function () {
  var catalog = await require('../lib/answer-renderer-reference').reference('catalog');
  var api = await import('../lib/public/modules/answer-registry/validate.js');
  function verify(id, spec, invalid) {
    var entry = catalog.entries.find(function (item) { return item.id === 'clay-' + id; });
    if (!entry) return;
    function validate(value) {
      api.validateSource(JSON.stringify(value),entry.schema,entry.constraints,entry.version);
    }
    validate(spec);
    invalid.forEach(function (value) { assert.throws(function () { validate(value); },id + ' ' + spec.kind); });
  }
  function measure(parents) {
    return {kind:'geometry',objects:[{type:'point',id:'A',x:0,y:0},{type:'point',id:'B',x:1,y:0},
      {type:'point',id:'C',x:0,y:5},Object.assign({type:'measurement',id:'d'},parents)]};
  }
  verify('academic',measure({first:'A',second:'B'}),[
    measure({first:'A',second:'B',points:['A','C']}),measure({points:['A','B'],measure:'angle'}),
    measure({points:['A','B'],measure:'area'}),measure({points:['A','B','C']})]);
  verify('academic',measure({points:['A','B','C'],measure:'angle'}),[]);
  verify('academic',{kind:'structure',atoms:[['C','-100000',0,0]]},[
    {kind:'structure',atoms:[['C','100001',0,0]]},{kind:'structure',atoms:[['C','-100000.1',0,0]]}]);
  function layer(type, points, extra) {
    return {kind:'gis',layers:[Object.assign({name:'Site',type,points},extra)]};
  }
  function geo(coordinates) {
    return {kind:'gis',geojson:{type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates}}]}};
  }
  verify('engineering',geo([0,0]),[geo([0,0,1]),geo([0,86])]);
  verify('engineering',layer('line',[[0,0],[1,1]]),[
    layer('line',[[0,0]]),layer('polygon',[[0,0],[1,1]]),layer('points',[[0,0]],{lines:[[0]]}),
    layer('points',[[0,0]],{polygons:[]})]);
  verify('engineering',Object.assign(layer('points',[[300000,1000000]]),{crs:'EPSG:32601'}),[
    layer('points',[[0,90]]),Object.assign(geo([0,0]),{crs:'EPSG:3857'}),
    Object.assign(layer('points',[[0,0]]),{crs:'EPSG:32601'})]);
  verify('specialised',{kind:'midi',smf:'A'.repeat(64000)},[{kind:'midi',smf:'A'.repeat(64004)}]);
});

test('academic preview retains exact angular offsets and refuses ambiguous measurement inputs', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function () {
    var maths = await import('/modules/academic-maths.js');
    var geometry = await import('/modules/academic-geometry.js');
    var readings = [];
    for (var expression of ['cos(abs(pi*10^16+1))','cos((pi*10^16+1)^1)']) {
      var root = document.createElement('div');
      await maths.render(root,{kind:'math',expression});
      readings.push(Number(root.textContent.split(' = ')[1]));
    }
    try {
      geometry.validateConstruction({objects:[
        {type:'point',id:'A',x:0,y:0},{type:'point',id:'B',x:1,y:0},{type:'point',id:'C',x:0,y:5},
        {type:'measurement',id:'d',first:'A',second:'B',points:['A','C']}
      ]});
    } catch (error) { readings.push(error.message); }
    return readings;
  });
  assert.ok(Math.abs(results[0] - Math.cos(1)) < 1e-12);
  assert.ok(Math.abs(results[1] - Math.cos(1)) < 1e-12);
  assert.match(results[2],/Conflicting measurement parents/);
});
