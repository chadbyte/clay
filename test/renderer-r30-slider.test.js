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

function slider(path, min, max, steps) {
  return {id:'slider', component:'Slider', label:'A', min, max, steps, value:{'@path':path}};
}

test('only existing own numeric leaves are aligned, including signed zero and array indices', async function () {
  var align = (await import('../lib/a2ui/slider-ranges.mjs')).alignSliders;
  var inherited = {a:1.6};
  var model = Object.create({inherited:inherited});
  model.o = Object.create(inherited);
  model.values = [1.6, -0, -0.02, '1.6'];
  var controls = ['/inherited/a','/o/a','/missing/a','/values/0','/values/length','/values/3','/values/4'].map(function (path) {
    return slider(path, 0, 3, 3);
  });
  controls.push(slider('/values/1', -1, 1, 6), slider('/values/2', -1, 1, 6));
  align({dataModel:model, components:controls});
  assert.equal(inherited.a, 1.6);
  assert.equal(Object.hasOwn(model.o,'a'), false);
  assert.equal(Object.hasOwn(model,'missing'), false);
  assert.deepEqual(model.values,[2,0,0,'1.6']);
});

test('nested model defaults agree with the thumb and lookup before and after keyboard movement', async function (t) {
  var page = await openPage(t);
  for (var path of ['/o/a','/o/inner/deep/a','/o/items/0/a','/o/values/1']) {
    var doc = structuredClone(fixture.sample);
    var surface = doc.messages[0].createSurface;
    surface.dataModel = {o:{a:1.6,inner:{deep:{a:1.6}},items:[{a:1.6}],values:[4,1.6]}};
    surface.components = [
      {id:'root',component:'Column',children:['slider','result']},
      slider(path,0,5,path === '/o/a' ? 5 : undefined),
      {id:'result',component:'Text',text:{'@call':'lookup',args:{
        keys:[{'@path':path}],table:{2:'Two',3:'Three'},fallback:'Other'
      }}}
    ];
    await page.evaluate(function (doc) { window.render(doc); },doc);
    var frame = page.frameLocator('iframe');
    var input = frame.getByRole('slider');
    assert.equal(await input.inputValue(),'2',path);
    assert.equal(await frame.locator('.a2ui-slider-value').textContent(),'2',path);
    await frame.getByText('Two',{exact:true}).waitFor();
    await input.press('ArrowRight');
    await frame.getByText('Three',{exact:true}).waitFor();
    await input.press('ArrowLeft');
    await frame.getByText('Two',{exact:true}).waitFor();
  }
});
