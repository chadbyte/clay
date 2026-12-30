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

test('measured GIS layer names cannot imitate another layer', async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    await (await import('/modules/engineering-space.js')).gis(root, {kind:'gis',outputCrs:'EPSG:3857',layers:[
      {type:'line',name:'A',points:[[0,0],[0,1]]},
      {type:'points',name:'A · 111.195 km',points:[[1,1]]},
      {type:'polygon',name:'Area',points:[[0,0],[2,0],[2,2],[0,2]]}
    ]});
  });
  var cdp = await page.context().newCDPSession(page);
  var tree = await cdp.send('Accessibility.getFullAXTree');
  var names = tree.nodes.filter(function (item) { return item.role?.value === 'checkbox'; }).map(function (item) { return item.name.value; });
  assert.equal(names.length,3);
  assert.equal(new Set(names).size,3);
  assert.match(await page.locator('main output').textContent(), /Layer 2: A · 111.195 km inside or on boundary: 1\/1/);
  assert.ok((await page.locator('main details summary').allTextContents()).includes('Layer 2: A · 111.195 km · EPSG:3857'));
  await page.getByRole('checkbox',{name:names[0],exact:true}).uncheck();
  assert.equal(await page.getByRole('checkbox',{name:names[1],exact:true}).isChecked(),true);
});
