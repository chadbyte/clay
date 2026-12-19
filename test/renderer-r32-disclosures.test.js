var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

async function openPage(t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(app.url);
  await page.waitForFunction(function () { return !!window.render; });
  return page;
}

function chart(mark) {
  return {
    language: 'vega-lite', parameter: 'a', path: '/a',
    spec: {
      title: 'Chart', mark: mark, data: { values: [{ x: 0, y: 0 }, { x: 1, y: { parameter: 'a' } }] },
      encoding: { x: { field: 'x', type: 'quantitative' }, y: { field: 'y', type: 'quantitative' } }
    }
  };
}

async function checkReading(page, value, open) {
  await page.waitForFunction(function (expected) {
    return document.querySelector('main table tbody tr:last-child td:last-child')?.textContent === String(expected);
  }, value);
  assert.equal(await page.locator('main table').evaluate(function (table) {
    return table.closest('details').open;
  }), open);
}

['line', 'area'].forEach(function (mark) {
  test(mark + ' chart retains the disclosure while slider readings change', async function (t) {
    var page = await openPage(t);
    var doc = structuredClone(fixture.sample);
    var surface = doc.messages[0].createSurface;
    surface.dataModel = { a: 1 };
    surface.components = [{ id: 'root', component: 'Slider', label: 'A', min: 1, max: 4, steps: 3, value: { '@path': '/a' } }];
    doc.view = chart(mark);
    await page.evaluate(function (doc) { window.render(doc); }, doc);
    var range = page.frameLocator('iframe').getByRole('slider');
    var summary = page.getByText('Chart data', { exact: true });
    await checkReading(page, 1, false);
    await summary.click();
    await range.press('ArrowRight');
    await checkReading(page, 2, true);
    await summary.click();
    await range.press('ArrowRight');
    await checkReading(page, 3, false);
  });
});

test('chart disclosure stays local to one live parameter template', async function (t) {
  var page = await openPage(t);
  var result = await page.evaluate(async function (view) {
    var boundView = (await import('/modules/answer-renderers.js')).boundView;
    function details(slots) { return slots[0].element.querySelector('table').closest('details'); }
    var first = await boundView(view, 1);
    document.querySelector('main').replaceChildren(first[0].element);
    details(first).open = true;
    var cancelled = await boundView(view, 2, first, function () { return false; });
    var unrelated = await boundView(structuredClone(view), 1, first);
    var replay = await boundView(view, 1);
    var spec = JSON.parse(first[0].source);
    var cases = { language: view.language, cases: [{ spec: spec }, { spec: structuredClone(spec) }] };
    var switched = await boundView(cases, 0, first);
    var fresh = !details(switched).open;
    details(switched).open = true;
    var other = await boundView(cases, 1, switched);
    return [cancelled.length, details(first).open, details(unrelated).open, details(replay).open, fresh, details(other).open];
  }, chart('line'));
  assert.deepEqual(result, [0, true, false, false, true, false]);
});

async function preview(page, language, spec) {
  await page.evaluate(async function (args) {
    var api = await import('/modules/answer-view.js');
    var catalog = await import('/modules/answer-registry/catalog.js');
    var entry = catalog.languages.get(args.language);
    document.querySelector('main').replaceChildren(await api.buildAnswerView(entry, JSON.stringify(args.spec), true));
  }, {language, spec});
}

test('geometry updates retain curve disclosure through superseded point moves and reset on replay', async function (t) {
  var page = await openPage(t);
  var spec = {
    kind: 'geometry', objects: [{ id: 'A', type: 'freePoint', x: 1, y: 0 }],
    linkedPlot: { point: 'A', axis: 'x', parameter: 'a',
      plot: { kind: 'function', title: 'Slope', min: 0, max: 1, expression: 'a*x' } }
  };
  await preview(page, 'clay-academic', spec);
  await checkReading(page, 1, false);
  var summary = page.getByText('Curve readings');
  await summary.click();
  var x = page.getByLabel('Point x');
  await x.evaluate(function (input) {
    ['2', '3'].forEach(function (value) {
      input.value = value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
  await checkReading(page, 3, true);
  await summary.click();
  await x.fill('4');
  await x.press('Enter');
  await checkReading(page, 4, false);
  await summary.click();
  await preview(page, 'clay-academic', spec);
  await checkReading(page, 1, false);
});
