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

test('linked bars and points retain quantitative readings in the accessibility tree', async function (t) {
  var page = await openPage(t);
  var cdp = await page.context().newCDPSession(page);
  for (var kind of ['bar', 'point']) {
    await page.evaluate(async function (kind) {
      var root = document.querySelector('main');
      root.replaceChildren();
      root.selectItem = function (index) { window.selected = index; };
      await (await import('/modules/answer-chart.js')).render(root, JSON.stringify({title:'Regions', mark:kind,
        data:{values:[{region:'North', value:17.24}, {region:'South', value:35.72}]},
        encoding:{x:{field:'region', type:'nominal'}, y:{field:'value', type:'quantitative'}}}));
    }, kind);
    var tree = await cdp.send('Accessibility.getFullAXTree');
    for (var pair of [['North', '17.24'], ['South', '35.72']]) {
      var entry = tree.nodes.find(function (item) { return item.name?.value === 'Select ' + pair[0]; });
      assert.ok(entry, pair[0]);
      assert.ok(entry.description?.value.includes(pair[1]), JSON.stringify(entry));
    }
    await page.getByRole('button', {name:'Select North', exact:true}).press('Enter');
    assert.equal(await page.evaluate(function () { return window.selected; }), 0);
  }
});
