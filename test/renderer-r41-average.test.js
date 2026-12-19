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

test('a single visible moving average is drawn at its closing row',async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function () {
    var root = document.createElement('div');
    var api = await import('/modules/specialised-index.js');
    var rows = [0,10,20].map(function (v,i) { return [String(i),v,v,v,v,1]; });
    await api.render(root,JSON.stringify({kind:'candles',rows,period:2}));
    var end = root.querySelector('[aria-label="Last row"]');
    end.value = '2';
    end.dispatchEvent(new Event('change'));
    return [root.querySelector('output').textContent,Array.from(root.querySelector('canvas').getContext('2d').getImageData(540,115,1,1).data)];
  });
  assert.match(result[0],/MA 2 = 5$/);
  assert.deepEqual(result[1],[112,137,236,255]);
});
