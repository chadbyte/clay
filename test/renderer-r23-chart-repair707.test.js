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

for (var linked of [false, true]) testReadings(linked);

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

test('histograms retain source for collapsed bins and render ordinary and constant series', async function (t) {
  var page = await open(t);
  var series = [[1,1.0000000000000002],[-1.0000000000000002,-1],[0,3e-323],[0,5e-324],[5e-324,5e-324],[4,4.1,8],[1,1,1],[1e-30,2e-30]];
  var sources = series.map(function (values) { return JSON.stringify({title:'Bins',kind:'histogram',values}); });
  await page.evaluate(async function (sources) {
    var root = document.querySelector('main');
    root.replaceChildren();
    sources.forEach(function (source) {
      var row = document.createElement('div');
      row.className = 'msg-assistant';
      root.append(row);
      var pre = document.createElement('pre'), code = document.createElement('code');
      code.className = 'language-clay-plot';
      code.textContent = source;
      pre.append(code);
      row.append(pre);
    });
    (await import('/modules/answer-renderers.js')).renderAnswerBlocks(root);
  }, sources);
  await page.waitForFunction(function (count) {
    return document.querySelectorAll('main .answer-content svg,main pre[data-answer="unavailable"]').length === count;
  }, sources.length, {timeout:15000});
  assert.deepEqual(await page.locator('main pre[data-answer="unavailable"] code').allTextContents(), sources.slice(0,-3));
  var labels = await page.locator('.role-mark > [aria-label]').evaluateAll(function (nodes) {
    return nodes.map(function (el) { return el.getAttribute('aria-label'); });
  });
  assert.ok(labels.some(function (label) { return label.includes('4 – 4.5; Count of Records: 2'); }));
  assert.ok(labels.some(function (label) { return label.includes('Count of Records: 3'); }));
});
