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

test('interval and heatmap categories reject whitespace-equivalent spellings', async function (t) {
  var page = await openPage(t);
  var results = await page.evaluate(async function () {
    var render = (await import('/modules/answer-plot.js')).render;
    var specs = [
      {kind:'interval',values:[['A',-1,2],[' A ',0,1]]},
      {kind:'heatmap',values:[['X','R',1],[' X ','S',2]]},
      {kind:'heatmap',values:[['X','R',1],['Y',' R ',2]]},
      {kind:'heatmap',values:[['X','R',1],['X','S',2]]}
    ];
    var results = [];
    for (var spec of specs) {
      var root = document.createElement('div');
      document.querySelector('main').appendChild(root);
      try {
        await render(root, JSON.stringify(Object.assign({title:'Categories'},spec)));
        results.push('rendered');
      } catch (error) { results.push('rejected'); }
      root.remove();
    }
    return results;
  });
  assert.deepEqual(results,['rejected','rejected','rejected','rendered']);
});
