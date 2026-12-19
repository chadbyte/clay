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

async function mount(page, min, max, steps, value, many) {
  var doc = structuredClone(fixture.sample);
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {a:value};
  surface.components = [{id:'root',component:'Slider',min,max,steps,label:'A',value:{'@path':'/a'}}];
  var binding = {path:'/a',parameter:'a'};
  doc.view = {...(many ? {inputs:[binding]} : binding), language:'clay-group',spec:{views:[
    {language:'clay-grid',spec:{title:'Values',columns:['Value'],rows:[[{parameter:'a'}]]}},
    {language:'clay-equation',spec:{expression:'1/a'}}
  ]}};
  await page.evaluate(function (doc) { window.render(doc); },doc);
  await page.locator('main td').waitFor();
  return page.frameLocator('iframe').getByRole('slider');
}

async function reading(page, slider, value) {
  var frame = page.frameLocator('iframe');
  await frame.locator('.a2ui-slider-value').filter({hasText:new RegExp('^' + String(value).replace(/[.+]/g,'\\$&') + '$')}).waitFor();
  await page.getByRole('cell',{name:String(value),exact:true}).waitFor();
  assert.equal(await slider.getAttribute('aria-valuetext'),String(value));
  if (value === 0) {
    assert.equal(await slider.inputValue(),'0');
    assert.equal(await page.locator('.answer-content output').count(),0);
    await page.getByText(/Preview unavailable/).waitFor();
  } else {
    // The evaluator takes the reciprocal of the slider's decimal spelling.
    var reciprocal = 1 / value;
    if (Math.abs(value) === 1/3) reciprocal = Math.sign(value) * 3.0000000000000004;
    if (Math.abs(value) === 2/3) reciprocal = Math.sign(value) * 1.5000000000000002;
    assert.equal(await page.locator('.answer-content output').textContent(),'1/a = ' + reciprocal);
  }
}

test('decimal slider midpoint is zero initially and after keyboard changes', async function (t) {
  var page = await openPage(t);
  var slider = await mount(page,-1,1,6,0,false);
  assert.equal(await page.locator('main td').textContent(),'0');
  await reading(page,slider,0);
  for (var [key,value] of [['ArrowLeft',-1/3],['ArrowRight',0],['End',1],['Home',-1],['ArrowRight',-2/3]]) {
    await slider.press(key);
    await reading(page,slider,value);
  }
  await slider.evaluate(function (input) {
    input.value = '0.29';
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await reading(page,slider,1/3);
  await slider.press('ArrowLeft');
  await reading(page,slider,0);
});

test('weighted thirds work in either direction and preserve tiny signed residuals', async function (t) {
  var page = await openPage(t);
  for (var [min,max,initial,next] of [
    [-0.1,0.2,0,0.1], [-0.2,0.1,-0.1,0], [0,1,1/3,2/3],
    [-1,2.0000000000000004,4e-16/3,1.0000000000000002],
    [-2.0000000000000004,1,-1.0000000000000002,-4e-16/3]
  ]) {
    var slider = await mount(page,min,max,3,initial,true);
    await reading(page,slider,initial);
    await slider.press('ArrowRight');
    await reading(page,slider,next);
    await slider.press('ArrowLeft');
    await reading(page,slider,initial);
  }
});
