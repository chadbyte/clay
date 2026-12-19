var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('curve disclosure follows only the same live parameter template', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var result = await page.evaluate(async function () {
    var boundView = (await import('/modules/answer-renderers.js')).boundView;
    var root = document.querySelector('main');
    var view = {
      language: 'clay-plot', parameter: 'a',
      spec: { title: 'Curve', kind: 'function', expression: 'a*x', min: 0, max: 1,
        parameters: { a: { parameter: 'a' } } }
    };
    function disclosure(slots) {
      return slots[0].element.querySelector('table[aria-label^="Curve readings"]').closest('details');
    }
    function show(slots) {
      root.replaceChildren(slots[0].element);
    }
    var first = await boundView(view, 1);
    show(first);
    disclosure(first).open = true;
    var second = await boundView(view, 2, first);
    show(second);
    var retained = disclosure(second).open;
    var reading = disclosure(second).querySelector('tbody tr:last-child').textContent;
    disclosure(second).open = false;
    var third = await boundView(view, 3, second);
    show(third);
    var closed = !disclosure(third).open;
    disclosure(third).open = true;
    var unrelated = await boundView(JSON.parse(JSON.stringify(view)), 3, third);
    var isolated = !disclosure(unrelated).open;
    var replay = await boundView(view, 3);
    var fresh = !disclosure(replay).open;
    var cases = { language: 'clay-plot', cases: [
      { spec: { title: 'Curve', kind: 'function', expression: 'a*x', min: 0, max: 1, parameters: { a: 3 } } },
      { spec: { title: 'Curve', kind: 'function', expression: 'a*x', min: 0, max: 1, parameters: { a: 4 } } }
    ] };
    var switched = await boundView(cases, 0, third);
    var caseClosed = !disclosure(switched).open;
    disclosure(switched).open = true;
    var otherCase = await boundView(cases, 1, switched);
    var otherClosed = !disclosure(otherCase).open;
    var cancelled = await boundView(view, 4, third, function () { return false; });
    var unmodified = disclosure(third).open;
    view.spec.expression = 'a*x^2';
    var changed = await boundView(view, 3, third);
    var changedClosed = !disclosure(changed).open;
    return { retained: retained, reading: reading, closed: closed, isolated: isolated,
      fresh: fresh, caseClosed: caseClosed, otherClosed: otherClosed,
      cancelled: cancelled.length, unmodified: unmodified, changedClosed: changedClosed };
  });
  assert.equal(result.retained, true);
  assert.equal(result.reading, '12');
  ['closed', 'isolated', 'fresh', 'caseClosed', 'otherClosed', 'unmodified', 'changedClosed'].forEach(function (key) {
    assert.equal(result[key], true, key);
  });
  assert.equal(result.cancelled, 0);
});
