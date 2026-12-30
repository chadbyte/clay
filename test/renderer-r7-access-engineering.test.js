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

test('CAD part readings retain type and position while dimensions change', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    (await import('/modules/engineering-solid.js')).solid(root, {kind:'cad', title:'Assembly', parts:[
      {type:'box', size:[2,3,4], position:[-3,0,0]},
      {type:'sphere', size:[2,2,2], position:[3,0,0]}
    ]});
  });
  assert.match(await page.locator('main').textContent(), /Part 1 · box · Position: -3, 0, 0/);
  assert.match(await page.locator('main').textContent(), /Part 2 · sphere · Position: 3, 0, 0/);
  await page.getByLabel('Part 1 X (mm)', {exact:true}).press('ArrowRight');
  assert.equal(await page.getByLabel('Part 1 X (mm)', {exact:true}).inputValue(), '3');
  assert.match(await page.locator('main').textContent(), /Part 1 · box · Position: -3, 0, 0/);
});
