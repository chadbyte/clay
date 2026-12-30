var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

function documentFor(min, max, value, steps) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:value};
  surface.components = [{id:'root',component:'Slider',label:'A',min,max,steps,value:{'@path':'/a'}}];
  return doc;
}

test('standalone explicit steps return to the exact zero lookup and snap initial values',async function (t) {
  var page = await openPage(t);
  var doc = documentFor(-1,1,0,6);
  var surface = doc.messages[0].createSurface;
  surface.components[0].id = 'slider';
  surface.components.push({id:'root',component:'Column',children:['slider','result']},
    {id:'result',component:'Text',text:{'@call':'lookup',args:{keys:[{'@path':'/a'}],table:{0:'Zero'},fallback:'Other'}}});
  await page.evaluate(function (doc) { window.render(doc); },doc);
  var frame = page.frameLocator('iframe');
  var slider = frame.getByRole('slider');
  await frame.getByText('Zero',{exact:true}).waitFor();
  await slider.press('ArrowRight');
  await frame.getByText('Other',{exact:true}).waitFor();
  await slider.press('ArrowLeft');
  assert.equal(await slider.inputValue(),'0');
  await frame.getByText('Zero',{exact:true}).waitFor();
  await page.evaluate(function (doc) { window.render(doc); },documentFor(0,5,1.6,5));
  assert.equal(await slider.inputValue(),'2');
  assert.equal(await frame.locator('.a2ui-slider-value').textContent(),'2');
});

function integerRange(language,spec) {
  test(spec.kind + ' rejects fractional slider ranges before displaying the linked preview',async function (t) {
    var validate = (await import('../lib/a2ui/contract.mjs')).validateResponse;
    var doc = documentFor(1,1.5,1);
    doc.view = {language,spec,path:'/a',parameter:'a'};
    assert.throws(function () { validate(JSON.stringify(doc)); },/incompatible/);
    var page = await openPage(t);
    await page.evaluate(function (doc) { window.render(doc); },doc);
    await page.getByText(/Interactive view unavailable/).waitFor();
    assert.equal(await page.locator('main .answer-content').count(),0);
    var slider = doc.messages[0].createSurface.components[0];
    slider.max = 2;
    assert.doesNotThrow(function () { validate(JSON.stringify(doc)); });
    slider.steps = 2;
    assert.throws(function () { validate(JSON.stringify(doc)); },/incompatible/);
    slider.steps = 1;
    doc.view = {language,spec,inputs:[{path:'/a',parameter:'a'}]};
    assert.doesNotThrow(function () { validate(JSON.stringify(doc)); });
  });
}

integerRange('clay-engineering',{kind:'cad',title:'Box',parts:[{type:'box',size:[{parameter:'a'},2,2]}]});
integerRange('clay-specialised',{kind:'candles',period:{parameter:'a'},rows:[['A',2,2,2,2,0],['B',3,3,3,3,0]]});
