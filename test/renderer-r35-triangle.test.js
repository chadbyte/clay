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

test('triangle coordinate readings keep exact vertices through movement and reset',async function (t) {
  var page = await openPage(t);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    var next = 1.0000000000000002;
    await (await import('/modules/academic-maths.js')).render(root,{kind:'geometry',points:[[1,1],[next,1],[1,next]]});
  });
  var bx = page.getByRole('slider',{name:'Bx'});
  var session = await page.context().newCDPSession(page);
  async function reading(name) {
    var tree = await session.send('Accessibility.getFullAXTree');
    var slider = tree.nodes.find(function (item) { return item.role.value === 'slider' && item.name.value === name; });
    return slider.description.value;
  }
  assert.match(await reading('Bx'),/1\.0000000000000002/);
  await bx.press('End');
  assert.equal(await bx.getAttribute('aria-valuetext'),'100');
  assert.match(await reading('Cy'),/1\.0000000000000002/);
  await page.getByText('Reset triangle').click();
  assert.match(await reading('Bx'),/1\.0000000000000002/);
});
