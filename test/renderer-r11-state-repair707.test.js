var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('grid disclosures follow original cells through linked edits, sorting, filters, columns, pages and Reset', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  await page.evaluate(function () {
    var doc = structuredClone(window.sample);
    var surface = doc.messages[0].createSurface;
    surface.dataModel = {a:1};
    surface.components = [{id:'root',component:'Slider',label:'Value',min:1,max:3,steps:2,value:{'@path':'/a'}}];
    var text = 'a'.repeat(101);
    var rows = Array.from({length:21},function (_,i) {
      return ['R'+i,text,text,i ? 2 : {parameter:'a'}];
    });
    doc.view = {language:'clay-grid',path:'/a',parameter:'a',spec:{
      title:'Rows',columns:['ID','First','Second','Value'],rows:rows
    }};
    window.render(doc);
  });
  var row = page.getByRole('row').filter({has:page.getByRole('cell',{name:'R0',exact:true})});
  var open = page.locator('tbody details[open]');
  async function checkCell() {
    assert.equal(await open.count(),1);
    assert.equal(await row.locator('td').nth(2).locator('details[open]').count(),1);
  }
  await row.locator('summary').last().press('Enter');
  await checkCell();
  var slider = page.frameLocator('iframe').getByRole('slider');
  await slider.press('ArrowRight');
  await row.getByRole('cell',{name:'2',exact:true}).waitFor();
  await checkCell();
  await page.getByRole('button',{name:'Value',exact:true}).click();
  await slider.press('ArrowRight');
  await row.waitFor({state:'detached'});
  assert.equal(await open.count(),0);
  await page.getByRole('button',{name:'Next'}).click();
  await checkCell();
  await page.getByRole('searchbox').fill('R1');
  assert.equal(await open.count(),0);
  await page.getByRole('searchbox').fill('R0');
  await checkCell();
  await page.getByText('Columns',{exact:true}).click();
  var column = page.getByRole('checkbox',{name:'Second'});
  await column.uncheck();
  assert.equal(await open.count(),0);
  await column.check();
  await checkCell();
  await row.locator('summary').last().press('Enter');
  await slider.press('ArrowLeft');
  await row.getByRole('cell',{name:'2',exact:true}).waitFor();
  assert.equal(await open.count(),0);
  await row.locator('summary').first().press('Enter');
  await page.getByRole('button',{name:'Reset',exact:true}).click();
  await page.getByRole('cell',{name:'R1',exact:true}).waitFor();
  assert.equal(await open.count(),0);
  assert.equal(await row.locator('td').last().innerText(),'2');
});
