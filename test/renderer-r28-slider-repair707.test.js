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

async function mount(page, min, max, value, view) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:value};
  surface.components = [{id:'root',component:'Slider',label:'A',min,max,value:{'@path':'/a'}}];
  doc.view = view;
  await page.evaluate(function (doc) { window.render(doc); },doc);
  var frame = page.frameLocator('iframe');
  var slider = frame.getByRole('slider');
  async function check(expected) {
    assert.equal(await slider.inputValue(),String(expected));
    assert.equal(await frame.locator('.a2ui-slider-value').textContent(),String(expected));
    if (view) await page.getByRole('cell',{name:String(expected),exact:true}).waitFor();
  }
  await check(value);
  return async function press(key,expected) {
    await slider.press(key);
    if (expected === undefined) {
      expected = Number(await slider.inputValue());
      assert.ok(expected > min && expected < max);
    }
    await check(expected);
  };
}

test('standalone sliders without steps preserve fractional defaults and keyboard endpoints',async function (t) {
  var page = await openPage(t);
  for (var [min,max,value] of [[0,0.5,0.5],[-0.2,0.3,0.1],[0,2.5,1.25]]) {
    var press = await mount(page,min,max,value);
    await press('Home',min);
    await press('ArrowRight');
    await press('End',max);
  }
  var unit = await mount(page,1,4,2);
  await unit('ArrowRight',3);
});

test('case sliders use decimal unit spans and match the grid at every stop',async function (t) {
  var page = await openPage(t);
  for (var values of [[0.4,1.4],[-0.6,0.4,1.4],[0.1,1.1,2.1,3.1]]) {
    var cases = values.map(function (value) {
      return {value,spec:{title:'Cases',columns:['A'],rows:[[value]]}};
    });
    var press = await mount(page,values[0],values.at(-1),values[0],{path:'/a',language:'clay-grid',cases});
    for (var value of values.slice(1)) await press('ArrowRight',value);
    await press('Home',values[0]);
  }
});
