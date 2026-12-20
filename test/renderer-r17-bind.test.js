var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

function chart() {
  return {title:'Counts',mark:'bar',data:{values:[{x:'A',url:{parameter:'a'}}]},
    encoding:{x:{field:'x',type:'nominal'},y:{field:'url',type:'quantitative'}}};
}

test('literal chart column slots are distinct from loader and expression fields', async function () {
  var api = await import('../lib/public/modules/answer-bindings.js');
  function bind(spec) {
    return api.parameterItems({language:'vega-lite',spec,parameter:'a'},3)[0].spec.data.values[0];
  }
  assert.equal(bind(chart()).url,3);
  for (var bad of [{parameter:'a',src:'bad'},{'@path':'/a'},{parameter:'b'}, {parameter:{url:'bad'}}]) {
    var invalid = chart();
    invalid.data.values[0].url = bad;
    assert.throws(function () { bind(invalid); });
  }
  var source = chart();
  source.data.url = {parameter:'a'};
  assert.throws(function () { bind(source); });
  var unused = chart();
  unused.encoding.y.field = 'n';
  unused.data.values[0].n = 1;
  assert.throws(function () { bind(unused); });
});

test('linked chart with a literal url column redraws from slider data', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:2};
  surface.components = [{id:'root',component:'Slider',min:0,max:10,steps:10,label:'A',value:{'@path':'/a'}}];
  doc.view = {language:'vega-lite',spec:chart(),path:'/a',parameter:'a'};
  await page.evaluate(function (doc) { window.render(doc); },doc);
  await page.locator('main svg [aria-label*="url: 2"]').first().waitFor({state:'attached',timeout:8000});
  await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
  await page.locator('main svg [aria-label*="url: 3"]').first().waitFor({state:'attached',timeout:8000});
});
