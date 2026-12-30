var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('sorting and filtering keep a long cell expanded on its original row',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    var text = 'X'.repeat(101);
    (await import('/modules/answer-grid.js')).render(root,JSON.stringify({
      title:'Rows',columns:['ID','Text'],rows:[['B',text],['A',text]]
    }));
  });
  await page.locator('tbody summary').first().press('Enter');
  await page.getByRole('button',{name:'ID',exact:true}).click();
  await page.getByRole('searchbox').fill('A');
  assert.equal(await page.locator('tbody details[open]').count(),0);
  await page.getByRole('searchbox').fill('');
  assert.equal(await page.locator('tbody tr').last().locator('details[open]').count(),1);
});
