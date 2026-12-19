var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('arrows inside flow names do not hide which side owns a label',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var result = await page.evaluate(async function () {
    var root = document.querySelector('main');
    var plot = await import('/modules/answer-plot.js');
    await plot.render(root,JSON.stringify({kind:'sankey',title:'Paths',values:[['A → B','C',3],['A','B → C',3]]}));
    return ['details li','path title'].map(function (selector) {
      return Array.from(root.querySelectorAll(selector),function (el) { return el.textContent; });
    });
  });
  for (var names of result) {
    assert.equal(new Set(names).size,2);
    assert.match(names[0],/Source "A → B".*destination "C"/);
  }
});
