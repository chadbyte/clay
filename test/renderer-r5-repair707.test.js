var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('overlapping chart points have independent touch choices at mobile width', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage({viewport:{width:390,height:800}, hasTouch:true});
  await page.goto(app.url);
  await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    root.selectItem = function (index) {
      window.selected = index;
      root.querySelectorAll('[data-answer-index]').forEach(function (el) {
        el.setAttribute('aria-pressed', String(Number(el.dataset.answerIndex) === index));
      });
    };
    root.previewController = new AbortController();
    await (await import('/modules/answer-chart.js')).render(root, JSON.stringify({title:'Close points', mark:'point',
      data:{values:[{x:1,y:1}, {x:1.001,y:1}, {x:100,y:1}]},
      encoding:{x:{field:'x',type:'quantitative'}, y:{field:'y',type:'quantitative'}}}));
  });
  var summary = page.getByText('Select overlapping data', {exact:true});
  await summary.waitFor({timeout:3000});
  await summary.tap();
  var choices = page.locator('main details button');
  assert.equal(await choices.count(), 2);
  for (var index of [1, 0]) {
    var button = choices.nth(index);
    var box = await button.boundingBox();
    assert.ok(box.height >= 44);
    await button.tap();
    assert.equal(await page.evaluate(function () { return window.selected; }), index);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
  }
  await page.locator('main svg [data-answer-index="1"]').press('Enter');
  assert.equal(await page.evaluate(function () { return window.selected; }), 1);
  await page.evaluate(function () { document.querySelector('main').previewController.abort(); });
  await choices.first().tap();
  assert.equal(await page.evaluate(function () { return window.selected; }), 1);
});
