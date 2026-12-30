var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t) {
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

async function mount(page) {
  await page.evaluate(function () {
    var doc = structuredClone(window.sample);
    var surface = doc.messages[0].createSurface;
    surface.dataModel = {a:2};
    surface.components = [{id:'root',component:'Slider',label:'Shared size',min:1,max:8,steps:7,value:{'@path':'/a'}}];
    var slot = {parameter:'a'};
    function model(title) {
      return {language:'clay-engineering',spec:{kind:'cad',title:title,parts:[
        {type:'box',size:[slot,2,2]}, {type:'box',size:[1,slot,2],position:[5,0,0]}
      ]}};
    }
    doc.view = {language:'clay-group',path:'/a',parameter:'a',spec:{views:[
      model('First'),model('Second'),
      {language:'clay-grid',spec:{title:'Widths',columns:['Size'],rows:[[slot]]}}
    ]}};
    window.render(doc);
  });
  await page.getByRole('cell',{name:'2',exact:true}).waitFor();
}

async function step(page, value) {
  await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
  await page.getByRole('cell',{name:String(value),exact:true}).waitFor();
}

test('linked CAD preserves independent dimensions, cameras and absolute or relative cuts', async function (t) {
  var page = await preview(t);
  await mount(page);
  var first = page.locator('.answer-view[aria-label="First"]');
  var second = page.locator('.answer-view[aria-label="Second"]');
  await first.getByLabel('Part 1 Y').press('ArrowRight');
  await first.getByLabel('Part 2 Z').press('ArrowRight');
  await first.getByLabel('Rotate').press('Home');
  await first.getByLabel('Tilt').press('Home');
  await first.getByLabel('Zoom').press('End');
  for (var model of [first,second]) await model.getByText('Horizontal section · XZ').press('Enter');
  await first.getByLabel('Cut at (mm)').fill('0.25');
  await first.getByLabel('Cut at (mm)').press('Tab');
  await second.getByLabel('Section Y').press('End');
  var before = await first.locator('details svg path').first().getAttribute('d');
  await step(page,3);
  assert.equal(await first.getByLabel('Part 1 X').inputValue(),'3');
  assert.equal(await first.getByLabel('Part 2 Y').inputValue(),'3');
  assert.equal(await first.getByLabel('Part 1 Y').inputValue(),'3');
  assert.equal(await first.getByLabel('Part 2 Z').inputValue(),'3');
  assert.equal(await first.getByLabel('Rotate').inputValue(),'-180');
  assert.equal(await first.getByLabel('Tilt').inputValue(),'-90');
  assert.equal(await first.getByLabel('Zoom').inputValue(),'250');
  assert.equal(await second.getByLabel('Part 1 Y').inputValue(),'2');
  assert.equal(await second.getByLabel('Rotate').inputValue(),'30');
  assert.equal(await first.getByLabel('Cut at (mm)').inputValue(),'0.25');
  assert.notEqual(await first.locator('details svg path').first().getAttribute('d'),before);
  assert.equal(await second.getByLabel('Cut at (mm)').inputValue(),'1.5');
  await first.getByText('Horizontal section · XZ').press('Enter');
  await step(page,4);
  assert.equal(await first.locator('details[open]').count(),0);
  await first.getByText('Horizontal section · XZ').press('Enter');
  assert.equal(await first.getByLabel('Cut at (mm)').inputValue(),'0.25');
  assert.equal(await second.getByLabel('Cut at (mm)').inputValue(),'2');
});

test('linked CAD reset uses the latest source and removal releases the live preview', async function (t) {
  var page = await preview(t);
  await mount(page);
  var first = page.locator('.answer-view[aria-label="First"]');
  await first.getByLabel('Part 1 Y').press('ArrowRight');
  await first.getByLabel('Rotate').press('Home');
  await step(page,3);
  assert.equal(await first.getByLabel('Part 1 Y').inputValue(),'3');
  await page.evaluate(function () {
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async function (s) { window.copied = JSON.parse(s); }}});
  });
  await first.getByRole('button',{name:'More actions'}).click();
  await first.getByText('Copy source').click();
  assert.deepEqual(await page.evaluate(function () { return window.copied.parts[0].size; }),[3,2,2]);
  await first.getByRole('button',{name:'Reset',exact:true}).click();
  await page.waitForFunction(function () { return document.querySelector('[aria-label="Part 1 Y (mm)"]').value === '2'; });
  assert.equal(await first.getByLabel('Rotate').inputValue(),'30');
  assert.equal(await first.getByLabel('Part 1 X').inputValue(),'3');
  await step(page,4);
  assert.equal(await first.getByLabel('Part 1 Y').inputValue(),'2');
  assert.equal(await first.getByLabel('Part 1 X').inputValue(),'4');
  var signal = await first.locator('clay-answer-content').evaluateHandle(function (root) { return root.previewController.signal; });
  await mount(page);
  assert.equal(await signal.evaluate(function (s) { return s.aborted; }),true);
  assert.equal(await first.getByLabel('Part 1 X').inputValue(),'2');
});

test('single CAD preview ignores superseded updates and keeps the live scene through expansion', async function (t) {
  var page = await preview(t);
  await page.evaluate(async function () {
    var api = await import('/modules/answer-renderers.js');
    var view = {language:'clay-engineering',parameter:'width',spec:{
      title:'Block',kind:'cad',parts:[{type:'box',size:[{parameter:'width'},2,2]}]
    }};
    var slots = await api.boundView(view,2);
    document.querySelector('main').replaceChildren(slots[0].element);
    window.updateWidth = async function (width, supersede) {
      var active = true;
      var next = await api.boundView(view,width,slots,function () {
        if (supersede) queueMicrotask(function () { active = false; });
        return active;
      });
      if (active) slots = next;
      return JSON.parse(slots[0].source).parts[0].size[0];
    };
  });
  var scene = await page.locator('main svg').elementHandle();
  await page.getByText('Expand',{exact:true}).click();
  await page.getByLabel('Part 1 Z').press('ArrowRight');
  var shape = await scene.innerHTML();
  assert.equal(await page.evaluate(function () { return window.updateWidth(5,true); }),2);
  assert.equal(await page.getByLabel('Part 1 X').inputValue(),'2');
  assert.equal(await page.evaluate(function () { return window.updateWidth(6,false); }),6);
  assert.equal(await page.getByLabel('Part 1 X').inputValue(),'6');
  assert.notEqual(await scene.innerHTML(),shape);
  await page.keyboard.press('Escape');
  await page.locator('dialog.answer-expanded').waitFor({state:'detached'});
  assert.equal(await page.getByLabel('Part 1 Z').inputValue(),'3');
  assert.equal(await scene.evaluate(function (svg) { return svg.isConnected; }),true);
});
