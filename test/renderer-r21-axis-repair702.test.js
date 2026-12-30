var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function axes(t, cases) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page.evaluate(async function (cases) {
    var chart = await import('/modules/answer-chart.js');
    var root = document.querySelector('main');
    var results = [];
    for (var values of cases) {
      root.replaceChildren();
      var y = { field: 'y', type: 'quantitative' };
      if (values.length === 1) {
        await chart.render(root, JSON.stringify({
          title: 'Size', mark: 'bar', data: { values: [{ x: 'A', y: values[0] }] },
          encoding: { x: { field: 'x', type: 'nominal' }, y: y }
        }));
      } else {
        // Same projected rows and zero exclusion as a sampled function plot.
        var rows = values.map(function (x) { return { x: x, y: x }; });
        await chart.drawChart(root, 'Identity', rows, { mark: 'line', encoding: {
          x: { field: 'x', type: 'quantitative', scale: { zero: false } }, y: y
        } });
      }
      results.push(Array.from(root.querySelectorAll('.role-axis-label'), function (axis) {
        return Array.from(axis.querySelectorAll('text')).filter(function (el) {
          return getComputedStyle(el).opacity !== '0';
        }).map(function (el) {
          return [el.textContent, el.__data__.datum.value];
        });
      }));
    }
    return results;
  }, cases);
}

function precise(ticks) {
  assert.ok(ticks.length >= 2, JSON.stringify(ticks));
  assert.equal(new Set(ticks.map(function (tick) { return tick[0]; })).size, ticks.length, JSON.stringify(ticks));
  ticks.forEach(function (tick) {
    var label = tick[0].replace(/−/g, '-').replace(/,/g, '');
    assert.equal(Number(label), tick[1] || 0, tick[0]);
  });
}

test('quantitative bar ticks remain distinct at extreme magnitudes and ordinary labels stay readable', async function (t) {
  var results = await axes(t, [[1e-12], [-1e-100], [1e100], [10], [1e-310], [-5e-324], [1e18]]);
  results.forEach(function (pair) {
    assert.equal(pair[0][0][0], 'A');
    precise(pair[1]);
  });
  assert.deepEqual(results[3][1].map(function (tick) { return tick[0]; }), ['0','2','4','6','8','10']);
});

test('both axes preserve tiny ranges and closely spaced ticks at a large offset', async function (t) {
  var results = await axes(t, [[0, 1e-12], [0, 1e-310], [999999999, 999999999.001], [-100000000, -99999999.99999]]);
  results.forEach(function (pair) {
    assert.equal(pair.length, 2);
    pair.forEach(precise);
  });
});
