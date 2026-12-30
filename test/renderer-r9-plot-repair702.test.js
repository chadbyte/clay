var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('nominal and ordinal charts reject ambiguous visible categories', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var results = await page.evaluate(async function () {
    var render = (await import('/modules/answer-chart.js')).render;
    var results = [];
    for (var mark of ['bar', 'point', 'line', 'area']) {
      for (var type of ['nominal', 'ordinal']) {
        for (var names of [['A', ' A '], ['Site A', 'Site  A'], [1, '1'], ['A', 'A'], [1, 2]]) {
          var root = document.createElement('div');
          document.querySelector('main').append(root);
          try {
            await render(root, JSON.stringify({
              title: 'Categories', mark: mark,
              data: { values: names.map(function (name, index) { return { x: name, y: index + 1 }; }) },
              encoding: { x: { field: 'x', type: type }, y: { field: 'y', type: 'quantitative' } }
            }));
            results.push('rendered');
          } catch (error) {
            results.push('rejected');
          }
          root.remove();
        }
      }
    }
    return results;
  });
  var expected = [];
  for (var i = 0; i < 8; i++) {
    expected.push('rejected', 'rejected', 'rejected', 'rendered', 'rendered');
  }
  assert.deepEqual(results, expected);
});
