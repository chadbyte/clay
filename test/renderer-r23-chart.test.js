var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function open(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

testReadings(false);

function testReadings(linked) {
  test((linked ? 'Linked' : 'Standalone') + ' charts keep both readings for equal axis titles', async function (t) {
    var page = await open(t);
    var session = await page.context().newCDPSession(page);
    for (var mark of linked ? ['bar','point'] : ['bar','point','area','line']) {
      await page.evaluate(async function (args) {
        var root = document.querySelector('main');
        root.replaceChildren();
        window.selected = null;
        root.selectItem = args.linked ? function (i) { window.selected = i; } : undefined;
        await (await import('/modules/answer-chart.js')).render(root, JSON.stringify({
          title:'Quantities', mark:args.mark, data:{values:[{x:'A',y:100000000.00001},{x:'B',y:9}]},
          encoding:{x:{field:'x',type:'nominal',title:'Value'},y:{field:'y',type:'quantitative',title:'Value'}}
        }));
      }, {linked,mark});
      var tree = await session.send('Accessibility.getFullAXTree');
      assert.ok(tree.nodes.some(function (item) {
        var text = linked ? item.description?.value : item.name?.value;
        return (!linked || item.name?.value === 'Select A') && text?.includes('Value: A') && text.includes('Value: 100000000.00001');
      }), mark);
      if (linked) {
        await page.getByRole('button',{name:'Select B',exact:true}).press('Enter');
        assert.equal(await page.evaluate(function () { return window.selected; }), 1);
      } else if (mark === 'line' || mark === 'area') {
        var headers = await page.locator('th').allTextContents();
        assert.equal(new Set(headers).size, 2);
      }
    }
  });
}
