var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

async function mount(page, min, max, value) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:value};
  surface.components = [{id:'root',component:'Slider',min,max,label:'A',value:{'@path':'/a'}}];
  doc.view = {path:'/a',parameter:'a',language:'clay-grid',
    spec:{title:'Values',columns:['Value'],rows:[[{parameter:'a'}]]}};
  await page.evaluate(function (doc) { window.render(doc); },doc);
  await page.locator('main td').waitFor();
  return page.frameLocator('iframe').getByRole('slider');
}

async function reading(page, slider, value) {
  assert.equal(await slider.inputValue(),String(value));
  await page.getByRole('cell',{name:String(value),exact:true}).waitFor();
  assert.equal(await page.frameLocator('iframe').locator('.a2ui-slider-value').textContent(),String(value));
}

test('omitted steps keep fractional slider defaults and both endpoints in sync with the grid',async function (t) {
  var page = await openPage(t);
  for (var [min,max,value] of [[0,0.5,0.5],[0,2.5,1.25],[0.1,1.5,0.7],[-0.3,0.2,0]]) {
    var slider = await mount(page,min,max,value);
    await reading(page,slider,value);
    await slider.press('Home');
    await reading(page,slider,min);
    await slider.press('ArrowRight');
    var next = Number(await slider.inputValue());
    assert.ok(next > min && next <= max);
    await reading(page,slider,next);
    await slider.press('End');
    await reading(page,slider,max);
  }
});

test('omitted steps retain unit increments on integral spans',async function (t) {
  var page = await openPage(t);
  // The decimal span is one even though JS subtraction gives 0.9999999999999999.
  var offset = await mount(page,0.4,1.4,0.4);
  await offset.press('ArrowRight');
  await reading(page,offset,1.4);
  for (var min of [0,0.25]) {
    var slider = await mount(page,min,min+3,min+1);
    await reading(page,slider,min+1);
    await slider.press('ArrowRight');
    await reading(page,slider,min+2);
  }
});
