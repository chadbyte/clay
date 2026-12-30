var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function preview(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(4500);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(function () {
    var doc = structuredClone(window.sample);
    var surface = doc.messages[0].createSurface;
    surface.dataModel = {a:1};
    surface.components = [{id:'root',component:'Slider',label:'Shared',min:1,max:3,steps:2,value:{'@path':'/a'}}];
    var slot = {parameter:'a'};
    var rows = Array.from({length:22},function (_,i) { return ['Row '+i,i === 0 ? slot : i+5]; });
    doc.view = {language:'clay-group',path:'/a',parameter:'a',spec:{views:[
      {language:'clay-grid',spec:{title:'Values',columns:['Name','Amount'],rows:rows}},
      {language:'clay-specialised',spec:{kind:'candles',period:slot,rows:[
        ['A',1,1,1,1,10],['B',2,2,2,2,5],['C',3,3,3,3,15]
      ]}},
      {language:'clay-3d',spec:{title:'Shapes',objects:[
        {type:'box',size:[slot,2,1]}, {type:'sphere',position:[slot,1,0]}
      ]}}
    ]}};
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async function (s) { window.copied = JSON.parse(s); }}});
    window.render(doc);
  });
  await page.getByRole('cell',{name:'Row 0',exact:true}).waitFor();
  return page;
}

async function step(page, n) {
  await page.frameLocator('iframe').getByRole('slider').press('ArrowRight');
  await page.getByText('MA '+n+' = ',{exact:false}).first().waitFor();
}

async function copy(page, view) {
  await view.getByRole('button',{name:'More actions'}).click();
  await view.getByText('Copy source',{exact:true}).click();
  await page.keyboard.press('Escape');
  return page.evaluate(function () { return window.copied; });
}

test('bound grid keeps filtering, sort, hidden columns and page while showing updated values',async function (t) {
  var page = await preview(t);
  var grid = page.locator('[aria-label="Values"].answer-view');
  await grid.getByRole('button',{name:'Amount'}).click();
  await grid.getByRole('button',{name:'Amount'}).click();
  await grid.getByText('Columns',{exact:true}).click();
  await grid.getByRole('checkbox',{name:'Name'}).uncheck();
  await grid.getByRole('button',{name:'Next'}).click();
  await step(page,2);
  assert.equal(await grid.locator('tbody').innerText(),'6\n2');
  assert.equal(await grid.locator('th').last().getAttribute('aria-sort'),'descending');
  assert.equal(await grid.getByRole('checkbox',{name:'Name'}).isChecked(),false);
  await grid.getByRole('searchbox').fill('3');
  await step(page,3);
  assert.equal(await grid.getByRole('searchbox').inputValue(),'3');
  assert.equal(await grid.locator('tbody').innerText(),'23\n13\n3');
  assert.equal((await copy(page,grid)).rows[0][1],3);
  await grid.getByRole('button',{name:'Reset',exact:true}).click();
  await grid.getByRole('cell',{name:'Row 0',exact:true}).waitFor();
  assert.equal(await grid.getByRole('searchbox').inputValue(),'');
  assert.equal(await grid.locator('tbody tr').first().innerText(),'Row 0\t3');
});

test('bound candles retain the selected reading, zoom and row range across average changes',async function (t) {
  var page = await preview(t);
  var chart = page.locator('.answer-view[aria-label="Price and volume"]');
  await chart.getByLabel('Period').press('ArrowLeft');
  await chart.getByLabel('Zoom').press('ArrowRight');
  await step(page,2);
  assert.match(await chart.locator('output').innerText(),/^B .*MA 2 = 1.5$/);
  assert.equal(await chart.getByLabel('Last row').inputValue(),'2');
  await chart.getByLabel('First row').fill('2');
  await chart.getByLabel('First row').press('Tab');
  await step(page,3);
  assert.equal(await chart.getByLabel('Zoom').inputValue(),'2');
  assert.equal(await chart.getByLabel('First row').inputValue(),'2');
  assert.match(await chart.locator('output').innerText(),/^B .*MA 3 = Insufficient history$/);
  assert.equal((await copy(page,chart)).period,3);
  await chart.getByRole('button',{name:'Reset',exact:true}).click();
  await chart.getByText(/C .*MA 3 = 2$/).waitFor();
  assert.equal(await chart.getByLabel('Zoom').inputValue(),'0');
});

test('bound scene keeps its camera and disclosure while position and size change',async function (t) {
  var page = await preview(t);
  var scene = page.locator('.answer-view[aria-label="Shapes"]');
  await scene.getByLabel('Rotate').press('Home');
  await scene.getByLabel('Tilt').press('End');
  await scene.getByLabel('Zoom').press('End');
  await scene.getByText('Scene data').click();
  var before = await scene.locator('svg').innerHTML();
  await step(page,2);
  assert.equal(await scene.getByLabel('Rotate').inputValue(),'-180');
  assert.equal(await scene.getByLabel('Tilt').inputValue(),'90');
  assert.equal(await scene.getByLabel('Zoom').inputValue(),'250');
  assert.equal(await scene.locator('details[open]').count(),1);
  assert.match(await scene.innerText(),/Size: 2, 2, 1/);
  assert.match(await scene.innerText(),/Position: 2, 1, 0/);
  assert.ok(before !== await scene.locator('svg').innerHTML());
  assert.deepEqual((await copy(page,scene)).objects[0].size,[2,2,1]);
  await scene.getByRole('button',{name:'Reset',exact:true}).click();
  await page.waitForFunction(function () { return document.querySelector('[aria-label="Shapes"] input').value === '30'; });
  await step(page,3);
  assert.match(await scene.locator('details').textContent(),/Position: 3, 1, 0/);
});

test('superseded updates leave independent grids intact and filtered pages stay in range',async function (t) {
  var page = await preview(t);
  await page.evaluate(async function () {
    var api = await import('/modules/answer-renderers.js');
    function grid(title, parameter) {
      var rows = Array.from({length:20},function () { return ['10']; });
      rows.push([{parameter:parameter}]);
      return {language:'clay-grid',spec:{title:title,columns:['Value'],rows:rows}};
    }
    var view = {language:'clay-group',inputs:[{parameter:'a'},{parameter:'b'}],
      spec:{views:[grid('First','a'),grid('Second','b')]}};
    var slots = await api.boundView(view,[1,1]);
    document.querySelector('main').replaceChildren(slots[0].element,slots[1].element);
    window.updateGrids = async function (values, supersede) {
      var current = true;
      var next = await api.boundView(view,values,slots,function () {
        if (supersede) queueMicrotask(function () { current = false; });
        return current;
      });
      if (current) slots = next;
      return slots.map(function (slot) { return JSON.parse(slot.source).rows[20][0]; });
    };
  });
  var first = page.locator('.answer-view[aria-label="First"]');
  var second = page.locator('.answer-view[aria-label="Second"]');
  await first.getByRole('searchbox').fill('1');
  await first.getByRole('button',{name:'Next'}).click();
  await second.getByRole('button',{name:'Next'}).click();
  assert.deepEqual(await page.evaluate(function () { return window.updateGrids([2,99],true); }),[1,1]);
  assert.equal(await first.locator('tbody').innerText(),'1');
  assert.equal(await second.locator('tbody').innerText(),'1');
  assert.deepEqual(await page.evaluate(function () { return window.updateGrids([1,123],false); }),[1,123]);
  assert.equal(await first.locator('tbody').innerText(),'1');
  assert.equal(await second.locator('tbody').innerText(),'123');
  await page.evaluate(function () { return window.updateGrids([2,123],false); });
  assert.equal(await first.locator('tbody tr').count(),20);
  assert.equal(await first.getByRole('searchbox').inputValue(),'1');
  assert.equal(await second.locator('tbody').innerText(),'123');
});
