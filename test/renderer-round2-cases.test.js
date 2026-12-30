var test = require('node:test');
var assert = require('node:assert/strict');

test('decimal case sliders cross zero without merging small distinct steps', async function () {
  var api = await import('../lib/a2ui/view-contract.mjs');
  var values = [-0.1,0,0.1,0.2];
  var surface = {dataModel:{a:0},components:[{component:'Slider',min:-0.1,max:0.2,steps:3,value:{'@path':'/a'}}]};
  var view = {language:'clay-grid',path:'/a',cases:values.map(function (value) {
    return {value:value,spec:{title:'Case',columns:['A'],rows:[[value]]}};
  })};
  api.validateView(surface,view);
  assert.equal(api.caseIndex(view.cases, 1.3877787807814457e-17),1);
  assert.equal(api.caseIndex([{value:0},{value:1e-18}],1e-18),1);
  assert.equal(api.caseIndex(view.cases,0.01),-1);
});

test('a discrete range selects all supplied decimal cases including the default',async function (t) {
  var fixture = require('./fixtures/a2ui-server.cjs');
  var doc = structuredClone(fixture.sample);
  doc.view = {language:'clay-grid'};
  var surface = doc.messages[0].createSurface;
  surface.dataModel = {level:0};
  surface.components = [{id:'root',component:'Slider',min:-0.1,max:0.2,steps:3,label:'Level',value:{'@path':'/level'}}];
  doc.view.path = '/level';
  doc.view.cases = [-0.1,0,0.1,0.2].map(function (n) {
    return {value:n,spec:{title:'Levels',columns:['Level'],rows:[[String(n)]]}};
  });
  var app = await fixture.start(0,{auth:true});
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(function (doc) { window.render(doc); },doc);
  var slider = page.frameLocator('iframe').getByRole('slider');
  await page.getByRole('cell',{name:'0',exact:true}).waitFor();
  await slider.press('Home');
  for (var item of doc.view.cases) {
    await page.getByRole('cell',{name:String(item.value),exact:true}).waitFor();
    await slider.press('ArrowRight');
  }
  for (var steps = 1; steps < 20; steps++) {
    Object.assign(surface.components[0], {min:0,max:1,steps:steps});
    doc.view.cases = Array.from({length:steps+1}, function (_, index) {
      return {value:index/steps,spec:{title:'Levels',columns:['Level'],rows:[[steps+' / '+index]]}};
    });
    await page.evaluate(function (doc) { window.render(doc); },doc);
    await page.getByRole('cell',{name:steps+' / 0',exact:true}).waitFor();
    await slider.press('End');
    await page.getByRole('cell',{name:steps+' / '+steps,exact:true}).waitFor();
  }
});
