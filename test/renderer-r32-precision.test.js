var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./fixtures/a2ui-server.cjs');

test('continuous sliders preserve precise endpoints and synchronise peer accessible readings', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var settings of [[0, 1.0000000000000002, 1], [1.0000000000000002, 2.5, 1.5], [0, 1.0000000000000002, 1.0000000000000002]]) {
    var min = settings[0], max = settings[1];
    var doc = structuredClone(fixture.sample);
    var surface = doc.messages[0].createSurface;
    surface.dataModel = {a: settings[2]};
    surface.components = [
      {id: 'root', component: 'Column', children: ['one', 'two', 'reading']},
      {id: 'one', component: 'Slider', label: 'One', min: min, max: max, value: {'@path': '/a'}},
      {id: 'two', component: 'Slider', label: 'Two', min: min, max: max, value: {'@path': '/a'}},
      {id: 'reading', component: 'Text', text: {'@call': 'lookup', args: {
        keys: [{'@path': '/a'}], table: {[min]: 'Minimum', [max]: 'Maximum'}, fallback: 'Interior'
      }}}
    ];
    await page.evaluate(function (doc) { window.render(doc); }, doc);
    var frame = page.frameLocator('iframe');
    var sliders = frame.getByRole('slider');
    await sliders.first().waitFor();
    async function check(value) {
      await page.waitForTimeout(50);
      assert.deepEqual(await frame.locator('.a2ui-slider-value').allTextContents(), [String(value), String(value)]);
      assert.deepEqual(await sliders.evaluateAll(function (inputs) {
        return inputs.map(function (input) { return input.getAttribute('aria-valuetext'); });
      }), [String(value), String(value)]);
    }
    await check(settings[2]);
    await frame.getByText(settings[2] === max ? 'Maximum' : 'Interior', {exact: true}).waitFor();
    await sliders.first().press('End');
    await check(max);
    await frame.getByText('Maximum', {exact: true}).waitFor();
    await sliders.last().press('Home');
    await check(min);
    await frame.getByText('Minimum', {exact: true}).waitFor();
    await sliders.first().press('ArrowRight');
    var interior = Number(await frame.locator('.a2ui-slider-value').first().textContent());
    assert.ok(interior > min && interior < max);
    await check(interior);
    await sliders.first().scrollIntoViewIfNeeded();
    var box = await sliders.first().boundingBox();
    await sliders.first().click({position: {x: box.width - 1, y: box.height / 2}});
    await check(max);
    box = await sliders.first().boundingBox();
    await sliders.first().click({position: {x: 1, y: box.height / 2}});
    await check(min);
    box = await sliders.first().boundingBox();
    await sliders.first().click({position: {x: box.width / 2, y: box.height / 2}});
    var pointerInterior = Number(await frame.locator('.a2ui-slider-value').first().textContent());
    assert.ok(pointerInterior > min && pointerInterior < max);
    await check(pointerInterior);
    await frame.getByText('Interior', {exact: true}).waitFor();
  }
});

test('fractional discrete peers update aria-valuetext together', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  var doc = structuredClone(fixture.sample);
  doc.messages[0].createSurface.dataModel = {a: 0};
  doc.messages[0].createSurface.components = [
    {id: 'root', component: 'Column', children: ['one', 'two']},
    {id: 'one', component: 'Slider', label: 'One', min: 0, max: 1, steps: 2, value: {'@path': '/a'}},
    {id: 'two', component: 'Slider', label: 'Two', min: 0, max: 1, steps: 2, value: {'@path': '/a'}}
  ];
  await page.evaluate(function (doc) { window.render(doc); }, doc);
  var sliders = page.frameLocator('iframe').getByRole('slider');
  await sliders.first().press('ArrowRight');
  await page.waitForTimeout(50);
  assert.deepEqual(await sliders.evaluateAll(function (inputs) {
    return inputs.map(function (input) { return input.getAttribute('aria-valuetext'); });
  }), ['0.5', '0.5']);
});

test('continuous and explicit endpoints feed the same precise linked grid and reciprocal', async function (t) {
  var app = await fixture.start(0);
  t.after(function () { app.server.close(); });
  var browser = await require('playwright').chromium.launch();
  t.after(function () { return browser.close(); });
  var page = await browser.newPage();
  await page.goto(app.url);
  for (var steps of [undefined, 2]) {
    var doc = structuredClone(fixture.sample);
    var surface = doc.messages[0].createSurface;
    surface.dataModel = {a: 0};
    var control = {id: 'root', component: 'Slider', label: 'A', min: 0, max: 1.0000000000000002, value: {'@path': '/a'}};
    if (steps !== undefined) control.steps = steps;
    surface.components = [control];
    doc.view = {path: '/a', parameter: 'a', language: 'clay-group', spec: {views: [
      {language: 'clay-grid', spec: {title: 'A', columns: ['a'], rows: [[{parameter: 'a'}]]}},
      {language: 'clay-equation', spec: {expression: '1/(a-1)'}}
    ]}};
    await page.evaluate(function (doc) { window.render(doc); }, doc);
    var slider = page.frameLocator('iframe').getByRole('slider');
    await page.getByRole('cell', {name: '0', exact: true}).waitFor();
    await slider.press('End');
    await page.getByRole('cell', {name: '1.0000000000000002', exact: true}).waitFor();
    await page.getByText('1/(a-1) = 5000000000000000', {exact: true}).waitFor();
    assert.equal(await slider.getAttribute('aria-valuetext'), '1.0000000000000002');
  }
});
