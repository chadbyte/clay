var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');
async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

test('line and area expose every supplied reading in folded data', async function (t) {
  var page = await openPage(t);
  for (var mark of ['line', 'area']) {
    await page.evaluate(async function (mark) {
      var root = document.querySelector('main');
      root.replaceChildren();
      await (await import('/modules/answer-chart.js')).render(root, JSON.stringify({title:'Readings', mark:mark,
        data:{values:[{x:'A',y:1},{x:'B',y:2.765}]},
        encoding:{x:{field:'x',type:'nominal'},y:{field:'y',type:'quantitative'}}}));
    }, mark);
    var summary = page.getByText('Chart data', {exact:true});
    await summary.waitFor({timeout:3000});
    await summary.press('Enter');
    assert.deepEqual(await page.locator('main details tbody tr').allTextContents(), ['A1','B2.765']);
  }
});

test('literal sort arrows cannot collide with dynamic grid button names', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/answer-grid.js')).render(root, JSON.stringify({title:'Arrows',columns:['A','A ↑','A ↓'],rows:[[2,4,6],[1,3,5]]}));
  });
  for (var i = 0; i < 3; i++) {
    await page.locator('main th button').first().click();
    var names = await page.locator('main th button').allTextContents();
    assert.equal(new Set(names).size, 3);
  }
});
