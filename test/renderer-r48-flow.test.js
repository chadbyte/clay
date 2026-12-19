var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('Sankey captions stay inside the viewport without overlapping',async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.setViewportSize({width:390,height:810});
  await page.goto(app.url);
  var results = await page.evaluate(async function () {
    var api = await import('/modules/answer-plot.js');
    var root = document.querySelector('main');
    var many = Array.from({length:39},function (_,i) { return ['Stage '+i,'End',1]; });
    var chain = many.map(function (_,i) { return ['Stage '+i,'Stage '+(i+1),1]; });
    var results = [];
    for (var values of [[['Stage 1','End',1],['Stage 2','End',1],['Stage 3','End',1000]],many,chain]) {
      root.replaceChildren();
      await api.render(root,JSON.stringify({kind:'sankey',title:'Flows',values}));
      var view = root.querySelector('svg').viewBox.baseVal;
      var boxes = Array.from(root.querySelectorAll('svg text'),function (item) { return item.getBBox(); });
      results.push(boxes.length === values.length+1 && boxes.every(function (b,i) {
        return b.x>=0 && b.y>=0 && b.x+b.width<=view.width && b.y+b.height<=view.height &&
          boxes.slice(0,i).every(function (a) {
            return a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y;
          });
      }));
    }
    return results;
  });
  assert.deepEqual(results,[true,true,true]);
});
