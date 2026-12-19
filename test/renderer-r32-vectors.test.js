var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('scaled vectors and abbreviated flow endpoints stay readable',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var result = await page.evaluate(async function () {
    var plot = await import('/modules/answer-plot.js');
    var root = document.querySelector('main');
    var lengths = [];
    for (var size of [1e-6,5e-324,0]) {
      root.replaceChildren();
      await plot.render(root,JSON.stringify({title:'Flow',kind:'vector',values:[[0,0,size,0]]}));
      lengths.push(root.querySelector('path[transform]').getBBox().width);
    }
    root.replaceChildren();
    await plot.render(root,JSON.stringify({title:'Sites',kind:'sankey',values:[['North Island site A','North Island site B',2]]}));
    return {lengths,labels:Array.from(root.querySelectorAll('svg text'),function (el) { return el.lastChild.textContent; }),
      details:root.querySelector('li').textContent};
  });
  assert.deepEqual(result.lengths,[150,150,0]);
  assert.equal(new Set(result.labels).size,2);
  assert.match(result.details,/1\. North Island site A.*2\. North Island site B/);
});
