var test = require('node:test');
var assert = require('node:assert/strict');

test('rendered histogram distinguishes a tiny negative sample from zero', async function (t) {
  var app = await require('./fixtures/a2ui-server.cjs').start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var labels = await page.evaluate(async function () {
    var root = document.querySelector('main');
    root.replaceChildren();
    await (await import('/modules/answer-plot.js')).render(root,
      JSON.stringify({title:'Bins',kind:'histogram',values:[-1,-1e-15,0,1]}));
    return Array.from(root.querySelectorAll('.role-mark > [aria-label]'), function (el) {
      return el.getAttribute('aria-label');
    });
  });
  assert.equal(labels.length,4,labels.join('\n'));
  labels.forEach(function (label) { assert.match(label,/Count of Records: 1$/); });
});

test('decimal bin edges include their lower bound and the last includes the maximum', async function () {
  var histogram = (await import('../lib/public/modules/answer-histogram.js')).histogram;
  var buf = new ArrayBuffer(8), floats = new Float64Array(buf), bits = new BigUint64Array(buf);
  function adjacent(x,delta) {
    if (!x) return delta * Number.MIN_VALUE;
    floats[0] = x;
    bits[0] += BigInt(x < 0 ? -delta : delta);
    return floats[0];
  }
  for (var exponent = -290; exponent <= 7; exponent++) {
    for (var origin of [-10,-5,0,11]) {
      var values = [], edges = [];
      for (var i = 0; i <= 10; i++) {
        var edge = Number(String(origin+i)+'e'+exponent);
        edges.push(edge);
        if (i) values.push(adjacent(edge,-1));
        values.push(edge);
        if (i < 10) values.push(adjacent(edge,1));
      }
      var rows = histogram(values.reverse());
      var context = 'origin '+origin+' exponent '+exponent;
      assert.equal(rows.length,10,context);
      rows.forEach(function (row,index) {
        assert.deepEqual([row.x,row.end,row.count],[edges[index],edges[index+1],index===9 ? 4 : 3],context);
      });
    }
  }
});
